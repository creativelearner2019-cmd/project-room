"""The plugin's listing page (extensions."com.openai".interface) and its README say the same things."""
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "plugin"


def main() -> None:
    m = json.loads((PLUGIN / "plugin.json").read_text())
    ui = m["extensions"]["com.openai"]["interface"]
    readme = (PLUGIN / "README.md").read_text()

    assert ui["displayName"] == "SCD Developer Assistant"
    assert 1 <= len(ui["defaultPrompt"]) <= 3 and all(0 < len(p) <= 128 for p in ui["defaultPrompt"])
    for heading in ("## How it works", "## What you can do", "## What's included"):
        assert heading in readme, heading
    flat = " ".join(readme.split())
    for prompt in ui["defaultPrompt"]:
        assert prompt in flat, f"README is missing the example prompt: {prompt}"
    for skill in sorted(p.name for p in (PLUGIN / "skills").iterdir() if (p / "SKILL.md").is_file()):
        assert f"`{skill}`" in readme, f"README does not list the skill {skill}"
    for path in [ui["composerIcon"], ui["logo"], *ui.get("screenshots", [])]:
        assert (PLUGIN / path).is_file(), path
    assert m.get("homepage") and ui.get("websiteURL") == m["homepage"]

    # the validator checks the same block
    out = subprocess.run([sys.executable, str(ROOT / "tools" / "validate_plugin.py"), str(PLUGIN)], capture_output=True, text=True)
    assert out.returncode == 0 and "listing: 3 example prompts" in out.stdout, out.stdout + out.stderr
    print("test_listing: PASS")


if __name__ == "__main__":
    main()
