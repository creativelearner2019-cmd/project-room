"""The Claude plugin's scd-studio steps aside inside Claude Desktop when the extension is installed."""
import json
import os
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "plugin" / "server"))
from scd_studio import coexist  # noqa: E402


def fake_desktop(base: pathlib.Path, name="scd-developer-assistant", enabled=None, folder="ant.dir.local.telecom"):
    ext = base / "Claude Extensions" / folder
    ext.mkdir(parents=True)
    (ext / "manifest.json").write_text(json.dumps({"name": name, "version": "0.1.0"}), encoding="utf-8")
    if enabled is not None:
        (base / "Claude Extensions Settings").mkdir(exist_ok=True)
        (base / "Claude Extensions Settings" / f"{folder}.json").write_text(json.dumps({"isEnabled": enabled}), encoding="utf-8")
    return base


def test_extension_detection():
    with tempfile.TemporaryDirectory() as d:
        d = pathlib.Path(d)
        assert coexist.extension_installed([fake_desktop(d / "a")])                       # installed, no settings file
        assert coexist.extension_installed([fake_desktop(d / "b", enabled=True)])         # installed and enabled
        assert not coexist.extension_installed([fake_desktop(d / "c", enabled=False)])    # switched off
        assert not coexist.extension_installed([fake_desktop(d / "e", name="something-else")])
        (d / "f" / "Claude Extensions").mkdir(parents=True)
        assert not coexist.extension_installed([d / "f"])                                 # no extensions at all
        broken = fake_desktop(d / "g")
        next((broken / "Claude Extensions").glob("*/manifest.json")).write_text("{not json", encoding="utf-8")
        assert not coexist.extension_installed([broken])


def test_desktop_ancestry():
    yes = [
        ["uv", "uvx", "/Applications/Claude.app/Contents/Frameworks/Claude Helper.app/Contents/MacOS/Claude Helper"],
        ["/Applications/Claude.app/Contents/MacOS/Claude"],
        [r"C:\Users\a\AppData\Local\AnthropicClaude\app-1.2\claude.exe"],
        [r"C:\Program Files\WindowsApps\Claude_1.2.0_x64__pzs8sxrjxfjjc\app\claude.exe"],
        ["/usr/lib/claude-desktop/claude-desktop"],
    ]
    no = [
        ["uv", "uvx", "node", "/Users/a/.local/bin/claude", "-zsh", "/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal"],
        [r"C:\Users\a\.local\bin\claude.exe", r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"],
        ["codex", "bash"],
        [],
    ]
    assert all(coexist.started_by_claude_desktop(c) for c in yes)
    assert not any(coexist.started_by_claude_desktop(c) for c in no)
    assert isinstance(coexist.ancestors(), list)  # works on this OS without raising


def test_decision(monkeypatch_env):
    set_env, real = monkeypatch_env
    coexist.extension_installed = lambda bases=None: True
    coexist.started_by_claude_desktop = lambda chain=None: True
    set_env(SCD_LAUNCHER="claude-plugin")
    assert coexist.should_step_aside()[0]
    set_env(SCD_LAUNCHER="claude-plugin", SCD_PLUGIN_SERVER="on")
    assert not coexist.should_step_aside()[0]
    set_env()  # Codex, the Agent Plugin, uvx by hand: never steps aside
    assert not coexist.should_step_aside()[0]
    set_env(SCD_LAUNCHER="claude-plugin")
    coexist.started_by_claude_desktop = lambda chain=None: False  # Claude Code in a terminal
    assert not coexist.should_step_aside()[0]
    coexist.started_by_claude_desktop = lambda chain=None: True
    coexist.extension_installed = lambda bases=None: False
    assert not coexist.should_step_aside()[0]
    set_env(SCD_LAUNCHER="claude-plugin", SCD_PLUGIN_SERVER="off")
    assert coexist.should_step_aside()[0]
    real()


def tools_listed(env: dict) -> int:
    msgs = [{"jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}},
            {"jsonrpc": "2.0", "method": "notifications/initialized"}, {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}]
    with tempfile.TemporaryDirectory() as rooms:
        proc = subprocess.Popen([sys.executable, "-m", "scd_studio.server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, text=True, encoding="utf-8", cwd=ROOT / "plugin" / "server",
                                env={**{k: v for k, v in os.environ.items() if not k.startswith("SCD_")}, "SCD_ROOMS_DIR": rooms, **env})
        try:
            proc.stdin.write("\n".join(json.dumps(m) for m in msgs) + "\n"); proc.stdin.flush()
            for line in proc.stdout:  # keep stdin open until the answer arrives, as a client does
                m = json.loads(line)
                if m.get("id") == 1:
                    return len(m["result"]["tools"])
        finally:
            proc.stdin.close(); proc.kill(); proc.wait(timeout=20)
    raise AssertionError(proc.stderr.read()[-2000:])


def test_end_to_end():
    assert tools_listed({"SCD_LAUNCHER": "claude-plugin", "SCD_PLUGIN_SERVER": "off"}) == 0   # steps aside: no tools
    assert tools_listed({"SCD_LAUNCHER": "claude-plugin", "SCD_PLUGIN_SERVER": "on"}) == 58
    assert tools_listed({}) == 58


def test_exports():
    claude = json.loads((ROOT / "dist/claude/scd-developer-assistant-marketplace/plugins/scd-developer-assistant/.mcp.json").read_text(encoding="utf-8"))
    assert claude["mcpServers"]["scd-studio"]["env"]["SCD_LAUNCHER"] == "claude-plugin"
    assert "SCD_LAUNCHER" not in json.dumps(claude["mcpServers"]["scd-docparse"]) + json.dumps(claude["mcpServers"]["scd-workspace"])
    agent = (ROOT / "dist/agent-plugin").rglob("mcp.json")
    assert all("SCD_LAUNCHER" not in p.read_text(encoding="utf-8") for p in agent)  # Codex and other apps: unchanged


def _env_patcher():
    saved = {k: os.environ.get(k) for k in ("SCD_LAUNCHER", "SCD_PLUGIN_SERVER")}
    orig = (coexist.extension_installed, coexist.started_by_claude_desktop)

    def set_env(**kw):
        for k in saved:
            os.environ.pop(k, None)
        os.environ.update(kw)

    def restore():
        for k, v in saved.items():
            os.environ.pop(k, None)
            if v is not None:
                os.environ[k] = v
        coexist.extension_installed, coexist.started_by_claude_desktop = orig
    return set_env, restore


if __name__ == "__main__":
    test_extension_detection()
    test_desktop_ancestry()
    test_decision(_env_patcher())
    test_end_to_end()
    test_exports()
    print("test_coexist: PASS")
