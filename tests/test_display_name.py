"""New rooms name the local person from SCD_USER_NAME (the extension's "Your name"), else the OS account's full
name, else the login; the sample room's first person becomes that name throughout; sync commits use it."""
import json
import os
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
SERVER = ROOT / "plugin" / "server"


def call(rooms: str, env: dict, tool: str, args: dict) -> None:
    msgs = [{"jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}},
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
            {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool, "arguments": args}}]
    p = subprocess.Popen([sys.executable, "-m", "scd_studio.server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         text=True, encoding="utf-8", cwd=SERVER,
                         env={**{k: v for k, v in os.environ.items() if not k.startswith("SCD_")}, "SCD_ROOMS_DIR": rooms, **env})
    try:
        p.stdin.write("\n".join(json.dumps(m) for m in msgs) + "\n"); p.stdin.flush()
        for line in p.stdout:
            m = json.loads(line)
            if m.get("id") == 1:
                assert not m["result"].get("isError"), m
                return
    finally:
        p.stdin.close(); p.kill(); p.wait(timeout=20)
    raise AssertionError(p.stderr.read()[-2000:])


def main():
    name = "Bhavana Batchu"
    with tempfile.TemporaryDirectory() as rooms:
        call(rooms, {"SCD_USER_NAME": name}, "get_room", {})  # first start seeds the sample room
        r = json.loads((pathlib.Path(rooms) / "northstar" / "room.json").read_text(encoding="utf-8"))
        first = r["people"][0]
        assert first["name"] == name and r["room"]["owner"] == name, (first, r["room"]["owner"])
        assert "Maya Devlin" not in json.dumps(r), "the sample still names the old persona"
        assert first["logins"], "the local login is mapped to the first person"
        call(rooms, {"SCD_USER_NAME": name}, "create_room", {"name": "Fibre rollout", "purpose": "p", "scope": ["OSM"]})
        n = json.loads((pathlib.Path(rooms) / "fibre-rollout" / "room.json").read_text(encoding="utf-8"))
        assert n["people"][0]["name"] == name and n["room"]["owner"] == name, n["people"]
    with tempfile.TemporaryDirectory() as rooms:  # tests and fixed identities (SCD_USER) keep the sample unchanged
        call(rooms, {"SCD_USER": "maya.devlin", "SCD_USER_NAME": name}, "get_room", {})
        r = json.loads((pathlib.Path(rooms) / "northstar" / "room.json").read_text(encoding="utf-8"))
        assert r["people"][0]["name"] == "Maya Devlin"
    print("test_display_name: PASS")


if __name__ == "__main__":
    main()
