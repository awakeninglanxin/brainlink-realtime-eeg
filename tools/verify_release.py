# -*- coding: utf-8 -*-
"""按 AOSP v1+v2 规范独立反向验收已签名 APK（参数化，供 CI 与本机共用）。"""
import argparse
import base64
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
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.serialization import pkcs7

CHUNK = 1 << 20
V2_BLOCK_ID = 0x7109871A
V2_MAGIC = b"APK Sig Block 42"


def take_lp32(b, o):
    n = struct.unpack_from("<I", b, o)[0]
    return b[o + 4:o + 4 + n], o + 4 + n


def parse_lp_items(b):
    """b 是 length-prefixed 字段的内容（拼接的 lp32 项），逐项拆出。"""
    o, end = 0, len(b)
    out = []
    while o < end:
        item, o = take_lp32(b, o)
        out.append(item)
    assert o == end
    return out


def content_digest(apk):
    eocd = apk.rfind(b"PK\x05\x06")
    assert eocd >= 0 and eocd + 22 <= len(apk)
    comment_len = struct.unpack_from("<H", apk, eocd + 20)[0]
    assert eocd + 22 + comment_len == len(apk)
    final_cd = struct.unpack_from("<I", apk, eocd + 16)[0]
    assert apk[final_cd - 16:final_cd] == V2_MAGIC
    block_size = struct.unpack_from("<Q", apk, final_cd - 24)[0]
    sb_off = final_cd - block_size - 8
    assert struct.unpack_from("<Q", apk, sb_off)[0] == block_size
    eocd_for_digest = bytearray(apk[eocd:eocd + 22 + comment_len])
    struct.pack_into("<I", eocd_for_digest, 16, sb_off)
    sections = [apk[:sb_off], apk[final_cd:eocd], bytes(eocd_for_digest)]
    chunk_hashes = []
    for sec in sections:
        for i in range(0, len(sec), CHUNK):
            c = sec[i:i + CHUNK]
            chunk_hashes.append(hashlib.sha256(b"\xa5" + struct.pack("<I", len(c)) + c).digest())
    return hashlib.sha256(b"\x5a" + struct.pack("<I", len(chunk_hashes)) + b"".join(chunk_hashes)).digest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apk", required=True)
    ap.add_argument("--cert-sha256", default=None)
    ap.add_argument("--blank", action="store_true", help="验收 ADV 同签名空包（仅 2 个条目）")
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
        ck("dex_crc32", struct.unpack_from("<I", dex, 8)[0] == (zlib.crc32(dex[12:]) & 0xFFFFFFFF))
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
    sb_body = sb_off + 8
    ck("v2_block_size_pair", block_size >= 24 and struct.unpack_from("<Q", raw, sb_off)[0] == block_size ==
       struct.unpack_from("<Q", raw, cd_off - 24)[0], block_size)
    pair_len = struct.unpack_from("<Q", raw, sb_body)[0]
    pair_id = struct.unpack_from("<I", raw, sb_body + 8)[0]
    ck("v2_block_id", pair_id == V2_BLOCK_ID and pair_len + 32 == block_size,
       (hex(pair_id), pair_len, block_size))
    v2_value = raw[sb_body + 12:sb_body + 8 + pair_len]
    signer, o_signer = take_lp32(v2_value, 0)
    ck("v2_one_signer", o_signer == len(v2_value))

    signed_data, o = take_lp32(signer, 0)
    sigs_field, o = take_lp32(signer, o)
    sigs = parse_lp_items(sigs_field)
    pub_der, o = take_lp32(signer, o)
    assert o == len(signer)

    digests_field, o = take_lp32(signed_data, 0)
    digests = parse_lp_items(digests_field)
    certs_field, o = take_lp32(signed_data, o)
    cert_items = parse_lp_items(certs_field)
    assert len(cert_items) == 1 and cert_items[0][:2] == b"\x30\x82"
    cert_der = cert_items[0]
    attrs_field, o = take_lp32(signed_data, o)
    attrs = parse_lp_items(attrs_field)
    assert o == len(signed_data)

    ck("v2_attrs_empty", len(attrs) == 0)
    ck("v2_alg_ids_match", len(digests) == 1 and len(sigs) == 1 and
       digests[0][:4] == sigs[0][:4] == struct.pack("<I", 0x0103))
    digest, _ = take_lp32(digests[0], 4)
    ck("v2_content_digest", digest == content_digest(raw), digest.hex())
    cert = x509.load_der_x509_certificate(cert_der)
    ck("v2_cert_matches_pubkey", cert.public_key().public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo) == pub_der)
    signature, _ = take_lp32(sigs[0], 4)
    cert.public_key().verify(signature, signed_data, padding.PKCS1v15(), hashes.SHA256())
    ck("v2_signature_valid", True, cert.subject.rfc4514_string())
    fp = hashlib.sha256(cert_der).hexdigest()
    if args.cert_sha256:
        ck("cert_sha256_matches_fixed", fp == args.cert_sha256, fp)

    man = z.read("META-INF/MANIFEST.MF")
    sf = z.read("META-INF/CERT.SF")
    rsa = z.read("META-INF/CERT.RSA")
    c_v1 = pkcs7.load_der_pkcs7_certificates(rsa)[0]
    ck("v1_same_cert", c_v1 == cert)
    ck("v1_rollback_attr", b"X-Android-APK-Signed: 2" in sf)
    ck("v1_sf_digest_manifest",
       ("SHA-256-Digest-Manifest: " + base64.b64encode(hashlib.sha256(man).digest()).decode()).encode() in sf)
    with tempfile.TemporaryDirectory() as td:
        sf_f, sg_f = os.path.join(td, "sf"), os.path.join(td, "sg")
        open(sf_f, "wb").write(sf)
        open(sg_f, "wb").write(rsa)
        r = subprocess.run(["openssl", "smime", "-verify", "-noverify", "-content", sf_f,
                            "-in", sg_f, "-inform", "DER", "-out", os.devnull], capture_output=True, text=True)
        ck("v1_pkcs7_verify", r.returncode == 0, r.stderr.strip())
    man_ok = True
    for sec in man.split(b"\r\n\r\n")[1:]:
        ls = sec.decode().splitlines()
        if len(ls) >= 2 and ls[0].startswith("Name: "):
            fn, dg = ls[0][6:], ls[1].split(": ")[1]
            man_ok &= base64.b64encode(hashlib.sha256(z.read(fn)).digest()).decode() == dg
    ck("v1_manifest_entries", man_ok)

    if not args.blank:
        html = z.read("assets/brainlink.html").decode("utf-8")
        feats = ["protoCheck", "caCard", "wdCard", "pfCard", "caPromptOpenBtn", "caSavePath",
                 "window.__blLauncher", "blHome", "blConnectBtn"]
        ck("features_present", all(f in html for f in feats), len(html))
        ck("dex_insecure_rfcomm", b"createInsecureRfcommSocketToServiceRecord" in dex)
        ck("nine_icons", all(('data-bl-app="%s"' % a) in html for a in
            ["device", "monitor", "guidance", "zenart", "cosmic", "weave", "prefrontal", "training", "mindmesh"]))

    passed = sum(ok)
    print("RESULT %d/%d %s" % (passed, len(ok), "PASS" if passed == len(ok) else "FAIL"))
    sys.exit(0 if passed == len(ok) else 1)


if __name__ == "__main__":
    main()
