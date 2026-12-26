"""Build the TEST-only Kuis Kicau APK with the local JDK and Android SDK."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT.parent / "public"
FILES = ("index.html", "style.css", "app.js", "ads.js", "art.js", "voice.js", "baloo.woff2", "baloo-LICENSE.txt")


def run(*args):
    subprocess.run([str(a) for a in args], check=True)


def build():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "build" / "BenarSalah-test.apk")
    out = parser.parse_args().out.resolve()
    sdk = os.getenv("ANDROID_HOME") or os.getenv("ANDROID_SDK_ROOT")
    if not sdk:
        raise SystemExit("Set ANDROID_HOME to the Android SDK directory")
    jar = Path(sdk) / "platforms" / "android-35" / "android.jar"
    tools = Path(sdk) / "build-tools" / "35.0.0"
    if not jar.is_file() or not tools.is_dir():
        raise SystemExit("Install platforms;android-35 and build-tools;35.0.0")
    native = ".exe" if os.name == "nt" else ""
    batch = ".bat" if os.name == "nt" else ""
    aapt = tools / ("aapt2" + native)
    signer = tools / ("apksigner" + batch)
    javac = ["javac"] if shutil.which("javac") else ["java", "-m", "jdk.compiler/com.sun.tools.javac.Main"]
    key = Path(os.getenv("ANDROID_USER_HOME") or Path.home() / ".android") / "kicau-test.keystore"
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as work:
        tmp = Path(work)
        assets, classes, dex = tmp / "assets", tmp / "classes", tmp / "dex"
        for folder in [assets, classes, dex]:
            folder.mkdir()
        for name in FILES:
            shutil.copyfile(PUBLIC / name, assets / name)
        run(aapt, "compile", "--dir", ROOT / "res", "-o", tmp / "res.zip")
        run(aapt, "link", "--manifest", ROOT / "AndroidManifest.xml", "-I", jar,
            "-A", assets, "-o", tmp / "base.apk", tmp / "res.zip")
        run(*javac, "-encoding", "UTF-8", "-source", "8", "-target", "8", "-bootclasspath",
            str(jar) + os.pathsep + str(tools / "core-lambda-stubs.jar"),
            "-d", classes, *sorted((ROOT / "src").glob("*.java")))
        run(tools / ("d8" + batch), "--lib", jar, "--min-api", "26", "--output", dex,
            *sorted(classes.rglob("*.class")))
        with ZipFile(tmp / "base.apk", "a") as apk:
            apk.write(dex / "classes.dex", "classes.dex", ZIP_DEFLATED)
        run(tools / ("zipalign" + native), "4", tmp / "base.apk", tmp / "aligned.apk")
        # Separate per-developer test key. Never use this keystore for a release.
        if not key.exists():
            key.parent.mkdir(parents=True, exist_ok=True)
            run("keytool", "-genkeypair", "-keystore", key, "-alias", "androiddebugkey",
                "-dname", "CN=Kuis Kicau TEST", "-keyalg", "RSA", "-keysize", "2048",
                "-storepass", "android", "-keypass", "android", "-validity", "3650")
        signed = tmp / "test.apk"
        run(signer, "sign", "--ks", key, "--ks-key-alias", "androiddebugkey",
            "--ks-pass", "pass:android", "--key-pass", "pass:android",
            "--v4-signing-enabled", "false", "--out", signed, tmp / "aligned.apk")
        run(signer, "verify", "--verbose", signed)
        with ZipFile(signed) as apk:
            if apk.testzip() or any(apk.read("assets/" + f) != (PUBLIC / f).read_bytes() for f in FILES):
                raise SystemExit("Damaged APK or game files changed during build")
        shutil.copyfile(signed, out)
    print("SHA-256", hashlib.sha256(out.read_bytes()).hexdigest(), out)


if __name__ == "__main__":
    build()
