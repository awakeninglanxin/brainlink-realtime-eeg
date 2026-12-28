# -*- coding: utf-8 -*-
"""用官方 Android apksigner 生成 v1+v2+v3 签名的正式包与同签名 ADV 空包。

根因修复（A38/N304 修订）：
- DEX checksum 是 Adler32（不是 CRC32），signature 是 SHA1；
- 禁止就地改写 DEX 字符串池（会破坏 string_data_item 顺序与 4 字节对齐，真机报
  "Non-zero padding ... before section of type 8196"）；base_unsigned.apk 内放官方原始 classes.dex；
- v1/v2/v3 签名一律由 Google 官方 apksigner 完成，不再自写签名块。

私钥绝不入仓库：由 GitHub Secrets (SIGNING_KEY_PEM / SIGNING_CERT_PEM) 注入。
"""
import argparse
import hashlib
import io
import os
import struct
import subprocess
import sys
import tempfile
import zipfile
import zlib

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.serialization import pkcs12

PACKAGE = "com.yuanbao.brainlink"
ADV_BLANK_PACKAGE = "com.vivo.unsign"
KS_PASS = b"brainlink2026"
KS_ALIAS = b"brainlink"


def u16(b, o):
    return struct.unpack_from("<H", b, o)[0]


def u32(b, o):
    return struct.unpack_from("<I", b, o)[0]


def fix_dex(data):
    """仅重算 DEX 校验（Adler32 + SHA1），不改动任何 DEX 内容/字符串池。"""
    assert data[:4] == b"dex\n", "not a dex file"
    d = bytearray(data)
    d[12:32] = hashlib.sha1(d[32:]).digest()
    struct.pack_into("<I", d, 8, zlib.adler32(d[12:]) & 0xFFFFFFFF)
    return bytes(d)


def rebuild_axml(ax, old_pkg, new_pkg):
    """只替换 AndroidManifest.xml 字符串池中的包名，其余 chunk 与索引逐字节不变。"""
    assert u16(ax, 0) == 0x0003
    o = 8
    assert u16(ax, o) == 0x0001 and u16(ax, o + 2) == 28
    pool_size = u32(ax, o + 4)
    n_str = u32(ax, o + 8)
    flags = u32(ax, o + 16)
    assert flags == 0
    strings_start = u32(ax, o + 20)
    offs = [u32(ax, o + 28 + 4 * i) for i in range(n_str)]

    def read_str(i):
        q = o + strings_start + offs[i]
        ln = u16(ax, q)
        return ax[q + 2:q + 2 + ln * 2].decode("utf-16le")

    strs = [read_str(i) for i in range(n_str)]
    assert strs.count(old_pkg) == 1, "package string not found"
    strs[strs.index(old_pkg)] = new_pkg

    blob = bytearray()
    new_offs = []
    for s in strs:
        new_offs.append(len(blob))
        blob += struct.pack("<H", len(s)) + s.encode("utf-16le")
    while len(blob) % 4:
        blob += b"\x00"
    new_strings_start = 28 + 4 * n_str
    pool = struct.pack("<HHIIIIII", 0x0001, 28, new_strings_start + len(blob),
                       n_str, 0, flags, new_strings_start, 0)
    pool += b"".join(struct.pack("<I", x) for x in new_offs) + bytes(blob)
    assert len(pool) == new_strings_start + len(blob)
    rest = ax[8 + pool_size:]
    return struct.pack("<HHI", 0x0003, 8, 8 + len(pool) + len(rest)) + pool + rest


def write_unsigned(entries, payload, out):
    """写未签名 APK；STORED 条目（resources.arsc）数据偏移强制 4 字节对齐。"""
    pads = {name: 0 for name, ctype, *_ in entries if ctype == zipfile.ZIP_STORED}
    for _ in range(4):
        with zipfile.ZipFile(out, "w") as z:
            for name, ctype, dt, extra, attr in entries:
                zi = zipfile.ZipInfo(name, date_time=dt)
                zi.compress_type = ctype
                zi.external_attr = attr
                zi.extra = extra + b"\x00" * pads.get(name, 0)
                z.writestr(zi, payload[name])
        with zipfile.ZipFile(out) as z:
            bad = [(i.filename, (i.header_offset + 30 + len(i.filename.encode()) + len(i.extra)) % 4)
                   for i in z.infolist() if i.filename in pads and
                   (i.header_offset + 30 + len(i.filename.encode()) + len(i.extra)) % 4]
        if not bad:
            break
        for name, rem in bad:
            pads[name] += (4 - rem) % 4
    assert not bad, "alignment failed: %r" % (bad,)


def apksigner(java, jar, args):
    cmd = [java, "-jar", jar] + args
    r = subprocess.run(cmd, check=False, text=True, capture_output=True)
    if r.stdout.strip():
        print(r.stdout.strip())
    if r.returncode != 0:
        print(r.stderr.strip(), file=sys.stderr)
        sys.exit(r.returncode)
    return r.stdout


def cert_sha256(cert):
    return hashlib.sha256(cert.public_bytes(serialization.Encoding.DER)).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True, help="unsigned base APK（仅原始条目，不含 META-INF）")
    ap.add_argument("--html", default=None, help="可选：替换 assets/brainlink.html 的最新网页")
    ap.add_argument("--key", required=True, help="PEM 私钥路径（Secrets 注入）")
    ap.add_argument("--cert", required=True, help="PEM 证书路径")
    ap.add_argument("--out", required=True, help="正式 APK 输出路径")
    ap.add_argument("--blank-out", default=None, help="同签名 ADV 空包输出路径")
    ap.add_argument("--manifest", default=None, help="SHA256SUMS 清单输出路径")
    ap.add_argument("--java", default=os.path.join(os.environ.get("JAVA_HOME", ""), "bin", "java"))
    ap.add_argument("--apksigner-jar", default=os.environ.get("APKSIGNER_JAR", ""))
    args = ap.parse_args()

    if not args.apksigner_jar or not os.path.isfile(args.apksigner_jar):
        sys.exit("ERROR: --apksigner-jar (or APKSIGNER_JAR) must point to official apksigner.jar")
    if not os.path.isfile(args.java):
        sys.exit("ERROR: JAVA_HOME/bin/java not found: %s" % args.java)
    java, jar = args.java, args.apksigner_jar
    sign_args = ["sign", "--v1-signing-enabled", "true", "--v2-signing-enabled", "true",
                 "--v3-signing-enabled", "true", "--min-sdk-version", "23"]

    key = serialization.load_pem_private_key(open(args.key, "rb").read(), password=None)
    cert = x509.load_pem_x509_certificate(open(args.cert, "rb").read())
    fp = cert_sha256(cert)

    with tempfile.TemporaryDirectory() as td:
        p12 = os.path.join(td, "signing.p12")
        open(p12, "wb").write(pkcs12.serialize_key_and_certificates(
            KS_ALIAS, key, cert, None, serialization.BestAvailableEncryption(KS_PASS)))
        common = ["--ks", p12, "--ks-key-alias", KS_ALIAS.decode(),
                  "--ks-pass", "pass:" + KS_PASS.decode()]

        with zipfile.ZipFile(args.base) as z:
            assert z.testzip() is None
            entries, payload = [], {}
            for info in z.infolist():
                if info.filename.startswith("META-INF/"):
                    continue
                data = z.read(info.filename)
                if info.filename == "classes.dex":
                    data = fix_dex(data)
                if info.filename == "assets/brainlink.html" and args.html:
                    data = open(args.html, "rb").read()
                entries.append((info.filename, info.compress_type, info.date_time,
                                info.extra, info.external_attr))
                payload[info.filename] = data
        assert "assets/brainlink.html" in payload and "classes.dex" in payload
        assert "AndroidManifest.xml" in payload and "resources.arsc" in payload
        assert PACKAGE.encode("utf-16le") in payload["AndroidManifest.xml"], "unexpected package name"

        unsigned = os.path.join(td, "unsigned.apk")
        write_unsigned(entries, payload, unsigned)
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        apksigner(java, jar, sign_args + common + ["--out", args.out, unsigned])
        final = open(args.out, "rb").read()
        assert zipfile.ZipFile(io.BytesIO(final)).read("assets/brainlink.html") == payload["assets/brainlink.html"]
        print("SIGNED", args.out, len(final), "sha256", hashlib.sha256(final).hexdigest())
        print("CERT_SHA256", fp)

        lines = ["# BrainLink release checksums",
                 "package=%s" % PACKAGE,
                 "cert_sha256=%s" % fp,
                 "%s  %s" % (hashlib.sha256(final).hexdigest(), os.path.basename(args.out)),
                 "%s  assets/brainlink.html" % hashlib.sha256(payload["assets/brainlink.html"]).hexdigest()]

        if args.blank_out:
            ax = rebuild_axml(payload["AndroidManifest.xml"], PACKAGE, ADV_BLANK_PACKAGE)
            res = payload["resources.arsc"]
            b_entries = [("AndroidManifest.xml", zipfile.ZIP_DEFLATED, (1980, 1, 1, 0, 0, 0), b"", 0o644 << 16),
                         ("resources.arsc", zipfile.ZIP_STORED, (1980, 1, 1, 0, 0, 0), b"", 0o644 << 16)]
            b_unsigned = os.path.join(td, "blank_unsigned.apk")
            write_unsigned(b_entries, {"AndroidManifest.xml": ax, "resources.arsc": res}, b_unsigned)
            os.makedirs(os.path.dirname(os.path.abspath(args.blank_out)), exist_ok=True)
            apksigner(java, jar, sign_args + common + ["--out", args.blank_out, b_unsigned])
            blank = open(args.blank_out, "rb").read()
            lines.append("%s  %s" % (hashlib.sha256(blank).hexdigest(), os.path.basename(args.blank_out)))
            print("BLANK", args.blank_out, len(blank), "cert_sha256", fp)
            verifier = os.path.join(os.path.dirname(os.path.abspath(__file__)), "verify_release.py")
            rb = subprocess.run([sys.executable, verifier, "--apk", args.blank_out,
                                 "--cert-sha256", fp, "--blank", "--java", java,
                                 "--apksigner-jar", jar], check=False)
            if rb.returncode != 0:
                sys.exit(rb.returncode)

        if args.manifest:
            with open(args.manifest, "w", encoding="utf-8") as f:
                f.write("\n".join(lines) + "\n")

        verifier = os.path.join(os.path.dirname(os.path.abspath(__file__)), "verify_release.py")
        r = subprocess.run([sys.executable, verifier, "--apk", args.out,
                            "--cert-sha256", fp, "--java", java,
                            "--apksigner-jar", jar], check=False)
        sys.exit(r.returncode)


if __name__ == "__main__":
    main()
