"""Secret scan with the same rules as .gitleaks.toml (for machines without gitleaks). Scans tracked-looking text
files under the repository, skipping build output. Exit code 1 when a secret-like value is found.

Allow a known false positive by adding 'scd-allow-secret' on that line, or its fingerprint to .secretsallow.
"""
from __future__ import annotations

import hashlib
import pathlib
import re
import sys
import tomllib

ROOT = pathlib.Path(__file__).resolve().parents[2]
SKIP_DIRS = {".git", "node_modules", "dist", "build", "__pycache__", ".trash"}
SKIP_EXT = {".png", ".jpg", ".jpeg", ".gif", ".pdf", ".zip", ".mcpb", ".vsdx", ".docx", ".xlsx", ".pptx", ".sqlite", ".ico", ".woff", ".woff2"}


def rules() -> list[tuple[str, re.Pattern]]:
    cfg = tomllib.loads((ROOT / ".gitleaks.toml").read_text())
    return [(r["id"], re.compile(r["regex"])) for r in cfg["rules"]]


def main() -> int:
    allow = set((ROOT / ".secretsallow").read_text().split()) if (ROOT / ".secretsallow").exists() else set()
    rs = rules(); found = 0; scanned = 0
    for f in ROOT.rglob("*"):
        if not f.is_file() or f.suffix.lower() in SKIP_EXT or any(p in SKIP_DIRS for p in f.relative_to(ROOT).parts) or f.stat().st_size > 2_000_000:
            continue
        try:
            text = f.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        scanned += 1
        for i, line in enumerate(text.splitlines(), 1):
            if "scd-allow-secret" in line:
                continue
            for rid, rx in rs:
                m = rx.search(line)
                if m:
                    fp = hashlib.sha256(f"{f.relative_to(ROOT)}:{rid}:{m.group(0)}".encode()).hexdigest()[:16]
                    if fp in allow:
                        continue
                    found += 1
                    print(f"{f.relative_to(ROOT)}:{i}: {rid} (fingerprint {fp})")
    print(f"Secret scan: {scanned} files, {found} finding(s).")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
