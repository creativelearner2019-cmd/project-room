"""Check that the server installs from ready-made wheels on every supported machine, with no compiler.

Resolves plugin/server/pyproject.toml with uv for each platform and Python version, allowing binary wheels
only. A dependency that would have to be compiled from source on some machine (as cryptography 49+ would be
on Intel Macs) fails the check and names the machine. Needs uv; runs on any OS.

Usage: python tools/check_wheels.py
"""
import pathlib
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
PYPROJECT = ROOT / "plugin" / "server" / "pyproject.toml"
PLATFORMS = {
    "macOS, Intel": "x86_64-apple-darwin",
    "macOS, Apple silicon": "aarch64-apple-darwin",
    "Windows, x64": "x86_64-pc-windows-msvc",
    "Windows, Arm": "aarch64-pc-windows-msvc",
    "Linux, x64": "x86_64-unknown-linux-gnu",
    "Linux, Arm": "aarch64-unknown-linux-gnu",
}
PYTHONS = ["3.11", "3.12", "3.13", "3.14"]


def main() -> int:
    uv = shutil.which("uv")
    if not uv:
        print("check_wheels: uv is required (pip install uv)")
        return 2
    bad = []
    with tempfile.TemporaryDirectory() as d:
        for label, triple in PLATFORMS.items():
            for py in PYTHONS:
                out = pathlib.Path(d, f"{triple}-{py}.txt")
                r = subprocess.run([uv, "pip", "compile", str(PYPROJECT), "--quiet", "--only-binary", ":all:",
                                    "--python-version", py, "--python-platform", triple, "-o", str(out)],
                                   capture_output=True, text=True, encoding="utf-8", cwd=PYPROJECT.parent)
                if r.returncode:
                    bad.append(f"{label} (Python {py}): {r.stderr.strip().splitlines()[-1] if r.stderr.strip() else 'resolution failed'}")
                else:
                    pins = [l for l in out.read_text(encoding="utf-8").splitlines() if l and not l.startswith((" ", "#"))]
                    print(f"{label:22} Python {py}: {len(pins)} packages, all wheels")
    if bad:
        print("\nNeeds a source build (no wheel) on:\n  " + "\n  ".join(bad))
        return 1
    print(f"check_wheels: every dependency installs from wheels on {len(PLATFORMS)} platforms × Python {', '.join(PYTHONS)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
