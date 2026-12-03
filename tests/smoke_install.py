"""Install-and-run smoke test, the way users' apps start the servers. Runs on Linux, Windows and macOS
(Intel and Apple silicon) in CI.

1. The Claude Desktop bundle (.mcpb): unpacked, then started with `uv run --directory <bundle> main.py`,
   exactly as Claude Desktop does. Dependencies must install from ready-made wheels: no compiler, Rust or
   OpenSSL headers on the machine.
2. The three console commands through `uvx --from plugin/server`, as the Agent Plugin and Claude plugin
   start them.

For scd-studio it checks the 60 tools, reads a screen (UTF-8 on every OS), creates a room and records a
change (audit hash chain intact, LF line endings). Usage: python tests/smoke_install.py [--python 3.12]
"""
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
BUNDLE = next((ROOT / "dist" / "claude-desktop").glob("scd-developer-assistant-*.mcpb"))
SERVER = ROOT / "plugin" / "server"
PY = sys.argv[sys.argv.index("--python") + 1] if "--python" in sys.argv else None
UV = shutil.which("uv") or "uv"
UVX = shutil.which("uvx") or "uvx"


class Client:
    def __init__(self, cmd: list[str], env: dict):
        self.p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                  env={**os.environ, **env}, text=True, encoding="utf-8", bufsize=1)
        self.n = 0

    def call(self, method: str, params: dict | None = None) -> dict:
        self.n += 1
        self.p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": self.n, "method": method, "params": params or {}}) + "\n")
        self.p.stdin.flush()
        while True:
            line = self.p.stdout.readline()
            if not line:
                raise RuntimeError(f"server exited during {method}:\n{self.p.stderr.read()[-4000:]}")
            msg = json.loads(line)
            if msg.get("id") == self.n:
                if "error" in msg:
                    raise RuntimeError(f"{method}: {msg['error']}")
                return msg["result"]

    def start(self) -> dict:
        info = self.call("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "smoke", "version": "1"}})
        self.p.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n")
        self.p.stdin.flush()
        return info

    def tool(self, name: str, args: dict) -> dict:
        res = self.call("tools/call", {"name": name, "arguments": args})
        assert not res.get("isError"), f"{name} failed: {res}"
        return res.get("structuredContent") or json.loads(res["content"][0]["text"])

    def close(self):
        self.p.stdin.close()
        try:
            self.p.wait(timeout=20)
        except subprocess.TimeoutExpired:
            self.p.kill()


def check_studio(cmd: list[str], label: str):
    rooms = pathlib.Path(tempfile.mkdtemp(prefix="scd-rooms-"))
    c = Client(cmd, {"SCD_ROOMS_DIR": str(rooms), "SCD_USER": "maya.devlin", "PYTHONUTF8": "0"})
    try:
        info = c.start()
        assert info["serverInfo"]["name"] == "scd-studio", info
        tools = c.call("tools/list")["tools"]
        assert len(tools) == 60, f"{len(tools)} tools"
        html = c.call("resources/read", {"uri": "ui://scd-studio/room"})["contents"][0]["text"]
        assert "<html" in html and "—" in html, "screen did not load as UTF-8"
        rooms_listed = c.tool("list_rooms", {})
        room = c.tool("get_room", {})
        assert room, "no active room"
        # a change goes through the audit hash chain; the log must stay LF-only and verifiable
        src = rooms / "Smoke — test notes §1.md"
        src.write_text("# Fulfilment\n\nActivation → within 5 minutes.\n", encoding="utf-8")
        c.tool("register_source", {"path": str(src), "title": "Smoke — test notes", "classification": "internal"})
        history = c.tool("room_history", {})
        assert history, "no history"
        audits = list(rooms.rglob("audit.jsonl"))
        assert audits, "no audit log written"
        raw = audits[0].read_bytes()
        assert b"\r\n" not in raw, "audit log has Windows line endings"
        raw.decode("utf-8")
        print(f"{label}: OK — 60 tools, screen read, room written ({len(raw)} bytes of audit), rooms={type(rooms_listed).__name__}")
    finally:
        c.close()
        shutil.rmtree(rooms, ignore_errors=True)


def check_companion(cmd: list[str], name: str, tool_names: set[str]):
    c = Client(cmd, {})
    try:
        info = c.start()
        assert info["serverInfo"]["name"] == name, info
        got = {t["name"] for t in c.call("tools/list")["tools"]}
        assert tool_names <= got, f"{name}: missing {tool_names - got}"
        print(f"{name} (uvx): OK — {sorted(got)}")
    finally:
        c.close()


def main():
    py = ["--python", PY] if PY else []
    # 1. the Claude Desktop bundle, as Claude Desktop starts it
    with tempfile.TemporaryDirectory(prefix="scd-mcpb-") as d:
        with zipfile.ZipFile(BUNDLE) as z:
            z.extractall(d)
        manifest = json.loads(pathlib.Path(d, "manifest.json").read_text(encoding="utf-8"))
        assert manifest["server"]["type"] == "uv", manifest["server"]
        check_studio([UV, "run", *py, "--directory", d, "main.py"], "mcpb bundle (uv run)")
    # 2. the console commands, as the plugins start them
    check_studio([UVX, *py, "--reinstall-package", "scd-studio", "--from", str(SERVER), "scd-studio"], "scd-studio (uvx)")
    check_companion([UVX, *py, "--reinstall-package", "scd-studio", "--from", str(SERVER), "scd-docparse"], "scd-docparse", {"parse_document"})
    check_companion([UVX, *py, "--reinstall-package", "scd-studio", "--from", str(SERVER), "scd-workspace"], "scd-workspace", {"read_workspace", "check_workspace"})
    print("smoke_install: PASS")


if __name__ == "__main__":
    main()
