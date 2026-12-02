"""What the assistant receives: every tool result carries a status line and a JSON block of facts (the screens'
structured content is unchanged). Uploaded documents are read into sections automatically, and the sections reach
the assistant, except the text of documents classified Restricted."""
import base64
import json
import os
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
SERVER = ROOT / "plugin" / "server"


class Server:
    def __init__(self, rooms: str):
        self.p = subprocess.Popen([sys.executable, "-m", "scd_studio.server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                  text=True, encoding="utf-8", cwd=SERVER,
                                  env={**{k: v for k, v in os.environ.items() if not k.startswith("SCD_")}, "SCD_ROOMS_DIR": rooms})  # your login maps to the sample's first person, as in real use
        self.n = 0
        self.send({"jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}}, wait=0)
        self.p.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n"); self.p.stdin.flush()

    def send(self, msg: dict, wait: int):
        self.p.stdin.write(json.dumps(msg) + "\n"); self.p.stdin.flush()
        for line in self.p.stdout:
            m = json.loads(line)
            if m.get("id") == wait:
                return m
        raise AssertionError(self.p.stderr.read()[-2000:])

    def tool(self, name: str, args: dict) -> tuple[str, dict, dict]:
        self.n += 1
        m = self.send({"jsonrpc": "2.0", "id": self.n, "method": "tools/call", "params": {"name": name, "arguments": args}}, wait=self.n)["result"]
        texts = [c["text"] for c in m["content"] if c["type"] == "text"]
        assert len(texts) == 2, f"{name}: expected a status line and a facts block, got {len(texts)}"
        return texts[0], json.loads(texts[1].split(" … [cut here")[0]) if "[cut here" not in texts[1] else {"cut": True}, m["structuredContent"]

    def close(self):
        self.p.stdin.close(); self.p.kill(); self.p.wait(timeout=20)


def upload(s: Server, name: str, text: str, classification="Internal"):
    return s.tool("upload_source", {"filename": name, "content_base64": base64.b64encode(text.encode()).decode(), "classification": classification})


def main():
    with tempfile.TemporaryDirectory() as rooms:
        s = Server(rooms)
        try:
            line, facts, structured = s.tool("get_room", {})
            assert line.startswith("OK: ") and "(room status:" in line
            assert facts["room"]["name"] == "Northstar Systems" and facts["you"]["name"] and isinstance(facts["you"]["roles"], list)
            assert facts["sources"] and all({"id", "title", "status", "path", "sections"} <= set(x) for x in facts["sources"])
            assert facts["items"]["total"] == len(structured["room"]["nodes"])
            assert "nodes" in structured["room"] and "sections" in structured["room"]["sources"][0], "screens' structured content unchanged"

            # an uploaded document with text is read automatically, and its sections come back to the assistant
            line, facts, _ = upload(s, "ordering-notes.md", "# Ordering\n\nOrders are validated within 5 minutes.\n\n# Activation\n\nActivate on the RFS.\n")
            assert "Read 2 sections automatically" in line, line
            sid = facts["result"]["sourceId"]
            src = next(x for x in facts["sources"] if x["id"] == sid)
            assert src["status"] == "extracted" and src["sections"] == 2 and pathlib.Path(src["path"]).is_file()
            assert [x["ref"] for x in facts["sections"]] == [f"{sid}#§Ordering", f"{sid}#§Activation"]
            assert "5 minutes" in facts["sections"][0]["text"]

            # extract_sections on an already-read document succeeds and returns the sections
            line, facts, _ = s.tool("extract_sections", {"source_id": sid})
            assert line.startswith("OK: ") and "already read" in line and len(facts["sections"]) == 2

            # a Restricted document is read too, but its text is not given to the assistant
            line, facts, _ = upload(s, "pricing.md", "# Price\n\nSecret discount 40%.\n", classification="Restricted")
            assert "Restricted" in facts["sections"] and "40%" not in json.dumps(facts)

            # search results reach the assistant
            line, facts, _ = s.tool("search_room", {"query": "validated", "kinds": ["section"]})
            assert facts["result"], facts.keys()

            # screens poll room_stamp (a few bytes) and reload only when the room changed
            def stamp():
                s.n += 1
                return s.send({"jsonrpc": "2.0", "id": s.n, "method": "tools/call", "params": {"name": "room_stamp", "arguments": {}}}, wait=s.n)["result"]["structuredContent"]["stamp"]
            a = stamp(); assert a == stamp(), "no change, same stamp"

            # the screen button's short request: start_processing shows the run at once and hands back the steps
            line, facts, structured = s.tool("start_processing", {})
            assert line.startswith("OK: Started processing ") and sid in line and "propose_items" in line and "finish_progress" in line, line
            p = structured["room"]["progress"]
            assert p["status"] == "running" and p["kind"] == "extracting" and p["total"] == 4 and p["steps"][0]["state"] == "active"
            assert stamp() != a, "a change by the assistant moves the stamp, so open screens reload"
            line, _, _ = s.tool("start_processing", {"source_ids": ["S99"]})
            assert line.startswith("Refused") or "Unknown" in line, line

            # the review queue decides several items at once; refusals are named, the rest are saved
            ids = [n["id"] for n in structured["room"]["nodes"] if n["status"] in ("proposed", "inferred", "incomplete")][:3]
            line, _, st = s.tool("review_items", {"item_ids": ids, "decision": "reject"})
            assert "0 items rejected" in line and "needs a rationale" in line, line
            line, _, st = s.tool("review_items", {"item_ids": ids, "decision": "reject", "rationale": "Out of scope"})
            assert line.startswith("OK: 3 items rejected."), line
            assert all(n["status"] == "rejected" for n in st["room"]["nodes"] if n["id"] in ids)
        finally:
            s.close()
    print("test_ai_results: PASS")


if __name__ == "__main__":
    main()
