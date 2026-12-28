# -*- coding: utf-8 -*-
"""官方 apksigner 硬判据 + 静态结构/功能验收（参数化，供 CI 与本机共用）。

A38/N304：自写签名验算器自洽不能作为装机证据；必须以 Google 官方 apksigner
verify（真机同款 v2/v3 验证逻辑）为硬门槛，DEX checksum 必须为 Adler32。
"""
import argparse
import hashlib
import io
import os
import struct
import subprocess
import sys
import zipfile
import zlib

from cryptography import x509
from cryptography.hazmat.primitives import serialization

V2_MAGIC = b"APK Sig Block 42"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apk", required=True)
    ap.add_argument("--cert-sha256", default=None)
    ap.add_argument("--blank", action="store_true", help="验收 ADV 同签名空包（仅 2 个条目）")
    ap.add_argument("--java", default=os.path.join(os.environ.get("JAVA_HOME", ""), "bin", "java"))
    ap.add_argument("--apksigner-jar", default=os.environ.get("APKSIGNER_JAR", ""))
    args = ap.parse_args()

    ok = []
    def ck(name, cond, info=""):
        ok.append(bool(cond))
        print(("PASS " if cond else "FAIL ") + name + ((" | " + str(info)) if info else ""))

    raw = open(args.apk, "rb").read()
    z = zipfile.ZipFile(io.BytesIO(raw))
    ck("zip_integrity", z.testzip() is None, len(raw))
    names = [i.filename for i in z.infolist()]
    if args.blank:
        ck("blank_entries_5", len(names) == 5 and "AndroidManifest.xml" in names, names)
        ax = z.read("AndroidManifest.xml")
        o = 8
        n = struct.unpack_from("<I", ax, o + 8)[0]
        ss = struct.unpack_from("<I", ax, o + 20)[0]
        offs = [struct.unpack_from("<I", ax, o + 28 + 4 * i)[0] for i in range(n)]
        strs = [ax[o + ss + x + 2:o + ss + x + 2 + struct.unpack_from("<H", ax, o + ss + x)[0] * 2]
                .decode("utf-16le") for x in offs]
        ck("blank_package_unsign", "com.vivo.unsign" in strs and "com.yuanbao.brainlink" not in strs,
           [s for s in strs if s.startswith("com.")])
    else:
        ck("entries_7", len(names) == 7 and "classes.dex" in names and "assets/brainlink.html" in names, names)
        dex = z.read("classes.dex")
        ck("dex_magic", dex[:4] == b"dex\n")
        ck("dex_adler32", struct.unpack_from("<I", dex, 8)[0] == (zlib.adler32(dex[12:]) & 0xFFFFFFFF))
        ck("dex_sha1", dex[12:32] == hashlib.sha1(dex[32:]).digest())
    for info in z.infolist():
        if info.filename == "resources.arsc":
            off = info.header_offset + 30 + len(info.filename.encode()) + len(info.extra)
            ck("resources_arsc_stored_aligned", info.compress_type == 0 and off % 4 == 0, off)

    eocd = raw.rfind(b"PK\x05\x06")
    cd_off = struct.unpack_from("<I", raw, eocd + 16)[0]
    ck("v2_signing_block_magic", raw[cd_off - 16:cd_off] == V2_MAGIC)
    block_size = struct.unpack_from("<Q", raw, cd_off - 24)[0]
    sb_off = cd_off - block_size - 8
    ck("v2_block_size_pair", block_size >= 24 and struct.unpack_from("<Q", raw, sb_off)[0] == block_size,
       block_size)

    # 官方 apksigner 硬判据：与 Android 真机同一套 v1/v2/v3 验证代码
    if not args.apksigner_jar or not os.path.isfile(args.apksigner_jar):
        ck("official_apksigner_available", False, args.apksigner_jar)
    elif not os.path.isfile(args.java):
        ck("official_java_available", False, args.java)
    else:
        r = subprocess.run([args.java, "-jar", args.apksigner_jar,
                            "verify", "--verbose", "--print-certs",
                            "--min-sdk-version", "23", args.apk],
                           check=False, text=True, capture_output=True)
        out = (r.stdout + "\n" + r.stderr).strip()
        ck("official_apksigner_verifies",
           r.returncode == 0 and "Verifies" in out and
           "Verified using v1 scheme (JAR signing): true" in out and
           "Verified using v2 scheme (APK Signature Scheme v2): true" in out,
           out.replace("\n", " | ")[:400])
        fp_cli = None
        for line in out.splitlines():
            if "certificate SHA-256 digest:" in line:
                fp_cli = line.split(":", 1)[1].strip()
                break
        if args.cert_sha256:
            ck("cert_sha256_matches_fixed", fp_cli == args.cert_sha256, fp_cli)

    if not args.blank:
        html = z.read("assets/brainlink.html").decode("utf-8")
        feats = ["protoCheck", "caCard", "wdCard", "pfCard", "caPromptOpenBtn", "caSavePath",
                 "window.__blLauncher", "blHome", "blConnectBtn"]
        ck("features_present", all(f in html for f in feats), len(html))
        ck("nine_icons", all(('data-bl-app="%s"' % a) in html for a in
            ["device", "monitor", "guidance", "zenart", "cosmic", "weave", "prefrontal", "training", "mindmesh"]))

    passed = sum(ok)
    print("RESULT %d/%d %s" % (passed, len(ok), "PASS" if passed == len(ok) else "FAIL"))
    sys.exit(0 if passed == len(ok) else 1)


if __name__ == "__main__":
    main()
