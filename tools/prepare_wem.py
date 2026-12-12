"""Build the local converter. Needs rustc >=1.84, py7zr and a linker.

Only the codebook is used from 66hh/1999decrypt. The four Rust modules
are from xRopers/audscan (GPL-2.0-or-later), adapted for standalone use.
Upstream Windows executables and batch scripts are not executed.
"""
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
STORE = ROOT / ".deps/bundle-audio"
BASE = "https://raw.githubusercontent.com/"
BOOK = "packed_codebooks_aoTuV_603.bin"
CODE_HASH = "00a93eab267d281401b1efd54e888a2e183299b9e6c446c48d09f701a89d9d27"
RUST = {
    "bits": "7555f3c0041b46bb3df449f9b939634d05401e4f71778389f456d8b92728cd2c",
    "ogg_out": "6e463e3384845239f8c9532dac5ff678aebcb2c1c5c2173f61ca411ad8ecd122",
    "vorbis": "8844b5394e3bb3404b9247e793f63bf4024c60f86ab22e7fe53561706aee2f26",
    "wem": "9427d9786b3718943d92ba7ebc551e2d7b38e9676fa60f0811f37348163aa514",
}


def fetch(url):
    with urlopen(BASE + url, timeout=60) as response:
        return response.read()


def check(data, digest):
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("Dependency changed. Review upstream before rebuilding.")


def setup():
    codebook = STORE / "audscan/data" / BOOK
    codebook.parent.mkdir(exist_ok=True, parents=True)
    if not codebook.exists():
        import py7zr
        archive = STORE / "decoder.7z"
        if not archive.exists():
            archive.write_bytes(fetch("66hh/1999decrypt/main/%E9%9F%B3%E9%A2%91%E8%A7%A3%E7%A0%81.7z"))
        check(archive.read_bytes(), "6521971fab40f3e2acdfc849bbe2455c312ae48adde5b8666caba1d47b8f163e")
        with tempfile.TemporaryDirectory(dir=STORE) as folder, py7zr.SevenZipFile(archive) as z:
            z.extract(folder, targets=["Tools/" + BOOK])
            codebook.write_bytes((Path(folder) / "Tools" / BOOK).read_bytes())
    check(codebook.read_bytes(), CODE_HASH)
    src = STORE / "audscan/src/convert"
    src.mkdir(exist_ok=True, parents=True)
    changes = [
        ("crc32fast::hash", "crate::crc32fast::hash"),
        ("as_chunks::<4>().0.iter().map(|&c| u32::from_le_bytes(c)",
         "chunks_exact(4).map(|c| u32::from_le_bytes(c.try_into().unwrap())"),
    ]
    for module, sha in RUST.items():
        f = src / (module + ".rs")
        if f.exists():
            text = f.read_text("utf-8")
            for old, new in changes:
                text = text.replace(new, old)
        else:
            text = fetch("xRopers/audscan/master/crates/audscan-core/src/convert/" + f.name).decode()
        text = text.replace("\r\n", "\n").strip()
        check(text.encode(), sha)
        for old, new in changes:
            text = text.replace(old, new)
        f.write_text(text + "\n", encoding="utf-8")
    binary = STORE / ("wem_stream.exe" if os.name == "nt" else "wem_stream")
    subprocess.run(["rustc", "--edition", "2021", "-O", str(ROOT / "tools/wem_stream.rs"), "-o", str(binary)], check=True)
    print(binary)


if __name__ == "__main__":
    setup()
