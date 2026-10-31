"""Create release archives from a clean Git commit and its Windows build."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import zipfile


def main():
    root = Path(__file__).resolve().parents[1]
    os.chdir(root)

    def git(*args):
        return subprocess.check_output(["git", *args], text=True).strip()

    commit = git("rev-parse", "HEAD")
    if git("status", "--porcelain", "--untracked-files=normal"):
        raise SystemExit("Commit or remove unpublished changes before making a release.")

    version = json.loads(Path("package.json").read_text(encoding="utf-8"))["version"]
    build = Path("work/build/CraftDownload-win32-x64")
    info = json.loads((build / "BUILD_INFO.json").read_text(encoding="utf-8"))
    if info["sourceCommit"] != commit or info["sourceDirty"] or info["version"] != version:
        raise SystemExit("Run npm run package:win from this clean commit before making a release.")
    for required in ["CraftDownload.exe", "resources/app.asar", "LICENSE.electron.txt", "LICENSES.chromium.html"]:
        if not (build / required).is_file():
            raise SystemExit(f"Incomplete Windows build: {required}")

    output = root / "outputs/release"
    output.mkdir(parents=True, exist_ok=True)
    binary = output / f"CraftDownload-{version}-win-x64.zip"
    source = output / f"CraftDownload-{version}-source.zip"
    with zipfile.ZipFile(binary, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for file in sorted(build.rglob("*")):
            if file.is_symlink():
                raise SystemExit(f"Unexpected symlink in Windows build: {file.name}")
            if file.is_file():
                archive.write(file, Path("CraftDownload") / file.relative_to(build))
    subprocess.run(["git", "archive", "--format=zip", "--prefix=craft-download-source/",
                    f"--output={source}", commit], check=True)
    checksums = []
    for artifact in [binary, source]:
        with zipfile.ZipFile(artifact) as archive:
            broken = archive.testzip()
            if broken:
                raise SystemExit(f"ZIP verification failed: {broken}")
        with artifact.open("rb") as file:
            digest = hashlib.file_digest(file, "sha256").hexdigest()
        checksums.append(f"{digest}  {artifact.name}\n")
        print(f"{artifact.name}: {artifact.stat().st_size:,} bytes")
    (output / "SHA256SUMS.txt").write_text("".join(checksums), encoding="utf-8")
    print(f"Source commit: {commit}\nArtifacts: {output}")


if __name__ == "__main__":
    main()
