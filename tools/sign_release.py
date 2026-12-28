# -*- coding: utf-8 -*-
"""GitHub Actions 自动签名发布：从 unsigned base APK + 最新网页生成 v1+v2 双签正式包与同签名 ADV 空包。

私钥绝不入仓库：由 GitHub Secrets (SIGNING_KEY_PEM / SIGNING_CERT_PEM) 注入。
签名沿用固定证书 CN=BrainLink Local，包名 com.yuanbao.brainlink，保证覆盖安装与 ADV 指纹一致。
"""
import argparse
import base64
import hashlib
import io
import os
import struct
import sys
import zipfile
import zlib

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.serialization import pkcs7

CHUNK = 1 << 20
V2_BLOCK_ID = 0x7109871A
V2_MAGIC = b"APK Sig Block 42"
# AOSP v2 算法表：0x0101=RSASSA-PSS SHA2-256；0x0103=RSASSA-PKCS1-v1_5 SHA2-256
# 本脚本用 PKCS1v15 签名，故必须 0x0103（内容摘要 CHUNKED_SHA256）
SIG_RSA_PKCS1_SHA256 = 0x0103
PACKAGE = "com.yuanbao.brainlink"
ADV_BLANK_PACKAGE = "com.vivo.unsign"


def b64(data):
    return base64.b64encode(data).decode("ascii")


def lp32(data):
    return struct.pack("<I", len(data)) + data


def fix_dex(data):
    assert data[:4] == b"dex\n"
    d = bytearray(data)
    d[12:32] = hashlib.sha1(d[32:]).digest()
    struct.pack_into("<I", d, 8, zlib.crc32(d[12:]) & 0xFFFFFFFF)
    return bytes(d)


def apk_digest(sections):
    chunk_digests = []
    for sec in sections:
        for i in range(0, len(sec), CHUNK):
            c = sec[i:i + CHUNK]
            chunk_digests.append(hashlib.sha256(b"\xa5" + struct.pack("<I", len(c)) + c).digest())
    return hashlib.sha256(b"\x5a" + struct.pack("<I", len(chunk_digests)) + b"".join(chunk_digests)).digest()


def build_v2_block(digest, cert, key):
    """AOSP v2 层级（每层只包一次长度前缀）：
    v2_value = lp32(signer); signer = lp32(signed_data)+lp32(signatures)+lp32(pub_der)
    signed_data = lp32(digests)+lp32(certs)+lp32(attrs)
    digests = lp32(alg + lp32(digest)); certs = lp32(cert_der); attrs = b""
    """
    digests = lp32(struct.pack("<I", SIG_RSA_PKCS1_SHA256) + lp32(digest))
    certs = lp32(cert.public_bytes(serialization.Encoding.DER))
    attrs = b""
    signed_data = lp32(digests) + lp32(certs) + lp32(attrs)
    signature = key.sign(signed_data, padding.PKCS1v15(), hashes.SHA256())
    signatures = lp32(struct.pack("<I", SIG_RSA_PKCS1_SHA256) + lp32(signature))
    pub_der = key.public_key().public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    signer = lp32(signed_data) + lp32(signatures) + lp32(pub_der)
    v2_value = lp32(signer)
    pair = struct.pack("<Q", 4 + len(v2_value)) + struct.pack("<I", V2_BLOCK_ID) + v2_value
    block_size = len(pair) + 8 + len(V2_MAGIC)
    return struct.pack("<Q", block_size) + pair + struct.pack("<Q", block_size) + V2_MAGIC


def sign_entries(entries, payload, key, cert):
    """entries: [(name, compress_type, date_time, extra, external_attr)]；payload: {name: bytes}。"""
    lines = ["Manifest-Version: 1.0", "Created-By: 1.0 (Android)", ""]
    sections = {}
    for name, *_ in entries:
        dg = b64(hashlib.sha256(payload[name]).digest())
        sections[name] = "Name: %s\r\nSHA-256-Digest: %s\r\n\r\n" % (name, dg)
        lines += ["Name: %s" % name, "SHA-256-Digest: %s" % dg, ""]
    manifest = ("\r\n".join(lines) + "\r\n").encode("ascii")

    sf_lines = [
        "Signature-Version: 1.0",
        "Created-By: 1.0 (Android)",
        "SHA-256-Digest-Manifest: %s" % b64(hashlib.sha256(manifest).digest()),
        "X-Android-APK-Signed: 2",
        "",
    ]
    for name, *_ in entries:
        sf_lines += ["Name: %s" % name,
                     "SHA-256-Digest: %s" % b64(hashlib.sha256(sections[name].encode("ascii")).digest()), ""]
    sf = ("\r\n".join(sf_lines) + "\r\n").encode("ascii")
    sig = pkcs7.PKCS7SignatureBuilder().set_data(sf).add_signer(
        cert, key, hashes.SHA256()).sign(serialization.Encoding.DER, [pkcs7.PKCS7Options.DetachedSignature])

    # Android 要求 resources.arsc STORED 且 4 字节对齐；试打包→测真实偏移→补 extra→重打包
    pads = {name: 0 for name, ctype, *_ in entries if ctype == zipfile.ZIP_STORED}
    for _ in range(3):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            for name, ctype, dt, extra, attr in entries:
                zi = zipfile.ZipInfo(name, date_time=dt)
                zi.compress_type = ctype
                zi.external_attr = attr
                zi.extra = extra + b"\x00" * pads.get(name, 0)
                z.writestr(zi, payload[name])
            for name, data in (("META-INF/MANIFEST.MF", manifest),
                               ("META-INF/CERT.SF", sf),
                               ("META-INF/CERT.RSA", sig)):
                zi = zipfile.ZipInfo(name, date_time=(2026, 12, 28, 21, 30, 0))
                zi.compress_type = zipfile.ZIP_DEFLATED
                zi.external_attr = 0o644 << 16
                z.writestr(zi, data)
        base = buf.getvalue()
        with zipfile.ZipFile(io.BytesIO(base)) as z:
            bad = [(i.filename, (i.header_offset + 30 + len(i.filename.encode()) + len(i.extra)) % 4)
                   for i in z.infolist() if i.filename in pads and
                   (i.header_offset + 30 + len(i.filename.encode()) + len(i.extra)) % 4]
        if not bad:
            break
        for name, rem in bad:
            pads[name] += (4 - rem) % 4
    assert not bad, "alignment failed: %r" % (bad,)
    eocd = base.rfind(b"PK\x05\x06")
    cd_off = struct.unpack_from("<I", base, eocd + 16)[0]
    comment_len = struct.unpack_from("<H", base, eocd + 20)[0]
    assert cd_off > 32 and eocd + 22 + comment_len == len(base)

    digest = apk_digest([base[:cd_off], base[cd_off:eocd], base[eocd:]])
    v2_block = build_v2_block(digest, cert, key)
    eocd_new = bytearray(base[eocd:])
    struct.pack_into("<I", eocd_new, 16, cd_off + len(v2_block))
    return base[:cd_off] + v2_block + base[cd_off:eocd] + bytes(eocd_new), digest


def u16(b, o):
    return struct.unpack_from("<H", b, o)[0]


def u32(b, o):
    return struct.unpack_from("<I", b, o)[0]


def rebuild_axml(ax, old_pkg, new_pkg):
    """只替换 AndroidManifest.xml 字符串池中的包名，其余 chunk 与索引逐字节不变。"""
    assert u16(ax, 0) == 0x0003
    o = 8
    assert u16(ax, o) == 0x0001
    assert u16(ax, o + 2) == 28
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


def cert_sha256(cert):
    return hashlib.sha256(cert.public_bytes(serialization.Encoding.DER)).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True, help="unsigned base APK（仅 4 个原始条目，不含 META-INF）")
    ap.add_argument("--html", default=None, help="可选：替换 assets/brainlink.html 的最新网页")
    ap.add_argument("--key", required=True, help="PEM 私钥路径（Secrets 注入）")
    ap.add_argument("--cert", required=True, help="PEM 证书路径")
    ap.add_argument("--out", required=True, help="正式 APK 输出路径")
    ap.add_argument("--blank-out", default=None, help="同签名 ADV 空包输出路径")
    ap.add_argument("--manifest", default=None, help="SHA256SUMS 清单输出路径")
    args = ap.parse_args()
    import subprocess
    verifier = os.path.join(os.path.dirname(os.path.abspath(__file__)), "verify_release.py")

    key = serialization.load_pem_private_key(open(args.key, "rb").read(), password=None)
    cert = x509.load_pem_x509_certificate(open(args.cert, "rb").read())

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

    final, digest = sign_entries(entries, payload, key, cert)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "wb") as f:
        f.write(final)
    assert zipfile.ZipFile(io.BytesIO(final)).read("assets/brainlink.html") == payload["assets/brainlink.html"]
    fp = cert_sha256(cert)
    print("SIGNED", args.out, len(final), "sha256", hashlib.sha256(final).hexdigest())
    print("CERT_SHA256", fp, "V2_DIGEST", digest.hex())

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
        blank, _ = sign_entries(b_entries,
                                {"AndroidManifest.xml": ax, "resources.arsc": res}, key, cert)
        with open(args.blank_out, "wb") as f:
            f.write(blank)
        lines.append("%s  %s" % (hashlib.sha256(blank).hexdigest(), os.path.basename(args.blank_out)))
        print("BLANK", args.blank_out, len(blank), "cert_sha256", fp)
        rb = subprocess.run([sys.executable, verifier, "--apk", args.blank_out,
                             "--cert-sha256", fp, "--blank"], check=False)
        if rb.returncode != 0:
            sys.exit(rb.returncode)

    if args.manifest:
        with open(args.manifest, "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")

    r = subprocess.run([sys.executable, verifier, "--apk", args.out, "--cert-sha256", fp],
                       check=False)
    sys.exit(r.returncode)


if __name__ == "__main__":
    main()
