"""Uploaded documents stay with the person who uploaded them: a room's sync never commits sources/, and an upload
committed by an earlier version stops being shared (the file stays on disk). The room itself, with each document's
record and extracted sections, is shared."""
import base64
import json
import os
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "plugin" / "server"))


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, encoding="utf-8", check=True).stdout


def main():
    with tempfile.TemporaryDirectory() as d:
        repo = pathlib.Path(d)
        git(repo, "init", "-q", "-b", "main")
        git(repo, "config", "user.name", "Test"); git(repo, "config", "user.email", "t@example.com")
        os.environ["SCD_ROOMS_DIR"] = str(repo); os.environ.pop("SCD_USER", None)
        from scd_studio import server as S, gitsync as G
        room = S._room()
        me = room.r["people"][0]

        # an upload written by an earlier version and committed: it must stop being shared
        old = room.folder / "sources" / "abc-old.md"; old.parent.mkdir(exist_ok=True); old.write_text("# Old\n\nold text\n", encoding="utf-8")
        git(repo, "add", "-A"); git(repo, "commit", "-qm", "earlier version committed an upload")
        assert "northstar/sources/abc-old.md" in git(repo, "ls-files")

        res = room.apply("upload_source", {"filename": "ordering.md", "classification": "Internal",
                                           "content_base64": base64.b64encode(b"# Ordering\n\nValidate within 5 minutes.\n").decode()})
        assert res["ok"], res["message"]
        G.commit(room.folder, "Room changes", me)

        tracked = git(repo, "ls-files").splitlines()
        assert not [t for t in tracked if "/sources/" in t], f"uploads are shared: {tracked}"
        assert old.is_file() and any((room.folder / "sources").glob("*ordering.md")), "uploaded files stay on this computer"
        assert "sources/" in (room.folder / ".gitignore").read_text(encoding="utf-8")
        shared = json.loads(git(repo, "show", "HEAD:northstar/room.json"))
        src = next(s for s in shared["sources"] if s["title"] == "ordering.md")
        assert src["sections"] and src["checksum"].startswith("sha256:"), "the document's record and sections are shared"
    print("test_uploads_not_shared: PASS")


if __name__ == "__main__":
    main()
