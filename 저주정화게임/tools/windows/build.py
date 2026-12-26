"""Build the solo game or invitation server for Windows x64."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
NODE = "node-v24.22.3-win-x64"
# https://nodejs.org/dist/v24.22.3/SHASUMS256.txt
CHECKSUM = "e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f"
# Official cloudflare/cloudflared 2026.12.2 Windows AMD64 release and license.
TUNNEL = {
    "cloudflared-windows-amd64.exe": "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264",
    "cloudflared-LICENSE": "58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd",
}
APP = "local.js server.js game.js access.js backup.js rules.js arena.js markets.js beta.js rentals.js ads.js package.json".split()
PUBLIC = [
    "index.html", "style.css", "app.js", "art.js", "portrait.js", "chart.js", "feedback.js",
    "locale.js", "indonesia.css", "fantasy.css", "rentals.js", "ads.js",
    "rhythm.js", "sound.js", "altar.webp", "pond.webp",
    *(f"music/{i}.mp3" for i in range(10)),
    *(f"{side}{i}.webp" for side in ("red", "blue") for i in range(3)),
    *(f"cord-{side}-{end}.webp" for side in ("red", "blue") for end in ("left", "right")),
]


def put(archive, name, data):
    entry = zipfile.ZipInfo(name)  # Fixed timestamps and permissions for reproducible builds.
    entry.create_system = 3
    entry.external_attr = 0o100600 << 16
    entry.comment = hashlib.sha256(data).hexdigest().encode("ascii")
    archive.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)


def demo_files(beta=False):
    """Allowlist only runtime files. Never package developer DBs or secrets."""
    yield from ["demo.js", "watch.js", "saves.js", "start.html", "package.json"]
    if beta:
        yield from ["beta.js", "beta.html", "저주정화게임/tunnel.js"]
    for item in [*APP, *("public/" + path for path in PUBLIC)]:
        yield f"저주정화게임/{item}"
    for item in ("server.js", "service.js", "publisher.js", "migration.sql", "house.wav",
                 "package.json", "public/index.html", "public/style.css", "public/app.js"):
        yield f"독립오디오광고플랫폼/{item}"
    for item in ("server.js", "game.js", "schema.sql", "package.json", "public/index.html",
                 "public/style.css", "public/ads.js", "public/app.js", "public/art.js", "public/voice.js",
                 "public/baloo.woff2", "public/baloo-LICENSE.txt"):
        yield f"음성광고게임/{item}"
    clips = "welcome correct wrong skip retry offer offer-any prize decline nofill pending cancel".split()
    clips.extend(f"score{i}" for i in range(6))
    for pack in ("alam", "dasar"):
        name = f"음성광고게임/content/{pack}.json"
        yield name
        for item in json.loads((REPO.parent / name).read_text(encoding="utf-8")):
            code = item["code"]
            if not code.isascii() or not code.isalnum():
                raise ValueError("Invalid content code")
            clips.extend([code + "-a", code + "-q"])
    for clip in clips:
        yield f"음성광고게임/speech/{clip}.mp3"


def make_payload(runtime, payload, server=None, demo=False, beta=None):
    with runtime.open("rb") as src:
        if hashlib.file_digest(src, "sha256").hexdigest() != CHECKSUM:
            raise ValueError(f"Expected official {NODE}.zip (SHA-256 mismatch)")
        src.seek(0)
        with zipfile.ZipFile(src) as node, zipfile.ZipFile(payload, "w") as archive:
            for name in ("node.exe", "LICENSE"):
                put(archive, "runtime/" + name, node.read(f"{NODE}/{name}"))
            scripts = APP
            if server or beta:
                scripts = ["desktop.js", "tunnel.js", "admin.js", *APP[1:]]
                prefix = "저주정화게임/runtime/" if beta else "runtime/"
                put(archive, prefix + "quick.yml", b"{}\n")
                for name, digest in TUNNEL.items():
                    data = ((server or beta) / name).read_bytes()
                    if hashlib.sha256(data).hexdigest() != digest:
                        raise ValueError(f"Expected cloudflared 2026.12.2 ({name} mismatch)")
                    put(archive, prefix + name, data)
            names = demo_files(bool(beta)) if demo or beta else [*scripts, *("public/" + item for item in PUBLIC)]
            for name in names:
                path = (REPO.parent if demo or beta else REPO) / name
                if path.resolve() != path:
                    raise ValueError(f"Unexpected symlink: {path}")
                put(archive, name, path.read_bytes())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("node_zip", type=Path, help=f"Official {NODE}.zip")
    parser.add_argument("output", type=Path, help="Output .exe outside the source tree")
    edition = parser.add_mutually_exclusive_group()
    edition.add_argument("--demo", action="store_true", help="Build all three local TEST services")
    edition.add_argument("--beta", type=Path, help="Build both invitation games using this cloudflared directory")
    edition.add_argument("--server", type=Path, help="Build the invitation server using this cloudflared directory")
    args = parser.parse_args()
    target = args.output.resolve()
    if target.suffix.lower() != ".exe" or target.is_relative_to(REPO.parent if args.demo or args.beta else REPO):
        parser.error("Choose an .exe path outside this repository")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as directory:
        work = Path(directory)
        payload = work / "payload.zip"
        make_payload(args.node_zip, payload, args.server, args.demo, args.beta)
        for name in ("main.go", "cache.go"):
            shutil.copyfile(HERE / name, work / name)
        # No build-time downloads or native runtime dependencies.
        env = dict(os.environ, GOOS="windows", GOARCH="amd64", CGO_ENABLED="0",
                   GOTOOLCHAIN="local", GOPROXY="off", GOWORK="off", GOFLAGS="")
        flags = "-s -w -buildid=" + (" -X main.edition=server" if args.server else "")
        if args.beta:
            flags += " -X main.edition=beta"
        if args.demo:
            flags += " -X main.edition=demo"
        subprocess.run(["go", "build", "-trimpath", "-buildvcs=false", "-ldflags=" + flags,
                        "-o", "Inyeon.exe", "main.go", "cache.go"], cwd=work, env=env, check=True)
        (work / "Inyeon.exe").replace(target)
    with target.open("rb") as exe:
        print(hashlib.file_digest(exe, "sha256").hexdigest(), target)


if __name__ == "__main__":
    main()
