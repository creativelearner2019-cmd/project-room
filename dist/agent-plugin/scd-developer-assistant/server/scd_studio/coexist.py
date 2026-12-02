"""Should the plugin's copy of scd-studio step aside for the Claude Desktop extension?

The same server ships two ways for Claude: the Claude plugin (started with uvx) and the Claude Desktop
extension (.mcpb). Inside Claude Desktop both would run, with the same tools and different room folders. So
the plugin's copy steps aside, serving no tools, when all of these hold:

- it was started as the Claude plugin's server (SCD_LAUNCHER=claude-plugin, set in the plugin's .mcp.json);
- the SCD Developer Assistant extension is installed and enabled in Claude Desktop;
- the process was started by Claude Desktop (an ancestor process is the Claude desktop app), not by
  Claude Code in a terminal, which does not run Desktop extensions.

When any of this can't be determined, it keeps running. SCD_PLUGIN_SERVER=on always runs it; =off always
steps aside. The companion servers (scd-docparse, scd-workspace) are not in the extension and never step aside.
"""
from __future__ import annotations

import json
import os
import pathlib
import subprocess
import sys

EXTENSION_NAME = "scd-developer-assistant"


def extension_dirs() -> list[pathlib.Path]:
    """Where Claude Desktop keeps unpacked extensions on this OS."""
    home = pathlib.Path.home()
    if sys.platform == "darwin":
        bases = [home / "Library" / "Application Support" / "Claude"]
    elif sys.platform == "win32":
        bases = []
        if os.environ.get("APPDATA"):
            bases.append(pathlib.Path(os.environ["APPDATA"]) / "Claude")
        if os.environ.get("LOCALAPPDATA"):  # Microsoft Store (MSIX) build
            bases += sorted((pathlib.Path(os.environ["LOCALAPPDATA"]) / "Packages").glob("Claude_*/LocalCache/Roaming/Claude"))
    else:
        bases = [pathlib.Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config") / "Claude"]
    return [b for b in bases if (b / "Claude Extensions").is_dir()]


def extension_installed(bases: list[pathlib.Path] | None = None) -> bool:
    """True when an enabled extension named scd-developer-assistant is unpacked in Claude Desktop."""
    for base in extension_dirs() if bases is None else bases:
        for manifest in (base / "Claude Extensions").glob("*/manifest.json"):
            try:
                if json.loads(manifest.read_text(encoding="utf-8")).get("name") != EXTENSION_NAME:
                    continue
            except (OSError, ValueError):
                continue
            settings = base / "Claude Extensions Settings" / f"{manifest.parent.name}.json"
            try:
                if json.loads(settings.read_text(encoding="utf-8")).get("isEnabled") is False:
                    continue  # installed but switched off: the plugin's copy is the one to use
            except (OSError, ValueError):
                pass
            return True
    return False


def _ancestors_posix(pid: int, limit: int = 12) -> list[str]:
    out = []
    for _ in range(limit):
        try:
            res = subprocess.run(["ps", "-o", "ppid=", "-o", "comm=", "-p", str(pid)], capture_output=True,
                                 text=True, encoding="utf-8", errors="replace", timeout=5)
        except (OSError, subprocess.SubprocessError):
            break
        line = res.stdout.strip()
        if not line:
            break
        ppid, _, comm = line.partition(" ")
        out.append(comm.strip())
        pid = int(ppid)
        if pid <= 1:
            break
    return out


def _ancestors_windows(pid: int, limit: int = 12) -> list[str]:
    import ctypes
    from ctypes import wintypes

    class PROCESSENTRY32W(ctypes.Structure):
        _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                    ("th32DefaultHeapID", ctypes.c_void_p), ("th32ModuleID", wintypes.DWORD), ("cntThreads", wintypes.DWORD),
                    ("th32ParentProcessID", wintypes.DWORD), ("pcPriClassBase", ctypes.c_long), ("dwFlags", wintypes.DWORD),
                    ("szExeFile", ctypes.c_wchar * 260)]

    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    snap = k32.CreateToolhelp32Snapshot(0x2, 0)
    parents: dict[int, int] = {}
    try:
        e = PROCESSENTRY32W(); e.dwSize = ctypes.sizeof(e)
        ok = k32.Process32FirstW(snap, ctypes.byref(e))
        while ok:
            parents[e.th32ProcessID] = e.th32ParentProcessID
            ok = k32.Process32NextW(snap, ctypes.byref(e))
    finally:
        k32.CloseHandle(snap)
    out = []
    for _ in range(limit):
        pid = parents.get(pid, 0)
        if not pid:
            break
        h = k32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if h:
            buf = ctypes.create_unicode_buffer(1024); n = wintypes.DWORD(1024)
            if k32.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(n)):
                out.append(buf.value)
            k32.CloseHandle(h)
    return out


def ancestors() -> list[str]:
    """Executable names or paths of this process's ancestors, nearest first; empty if unknown."""
    try:
        return _ancestors_windows(os.getpid()) if sys.platform == "win32" else _ancestors_posix(os.getppid())
    except Exception:  # never let detection stop the server
        return []


def started_by_claude_desktop(chain: list[str] | None = None) -> bool:
    """True when an ancestor is the Claude desktop app (not the `claude` command-line tool)."""
    for p in ancestors() if chain is None else chain:
        norm = p.replace("\\", "/")
        if "/Claude.app/" in norm or norm.endswith("/Claude.app"):  # macOS app bundle (and its helpers)
            return True
        low = norm.lower()
        if low.endswith("/claude.exe") and ("/anthropicclaude/" in low or "/windowsapps/claude_" in low or "/programs/claude/" in low):
            return True  # Windows desktop app (installer or Microsoft Store), not the CLI's claude.exe
        if low.endswith("/claude-desktop") or "/claude-desktop/" in low:
            return True  # Linux desktop builds
    return False


def should_step_aside() -> tuple[bool, str]:
    mode = os.environ.get("SCD_PLUGIN_SERVER", "").strip().lower()
    if mode in ("on", "1", "true"):
        return False, "SCD_PLUGIN_SERVER=on"
    if os.environ.get("SCD_LAUNCHER") != "claude-plugin":
        return False, "not started as the Claude plugin's server"
    if mode in ("off", "0", "false"):
        return True, "SCD_PLUGIN_SERVER=off"
    if not extension_installed():
        return False, "the SCD Developer Assistant extension is not installed in Claude Desktop"
    if not started_by_claude_desktop():
        return False, "not started by Claude Desktop (for example Claude Code in a terminal)"
    return True, "the SCD Developer Assistant extension is installed in Claude Desktop and serves this session"
