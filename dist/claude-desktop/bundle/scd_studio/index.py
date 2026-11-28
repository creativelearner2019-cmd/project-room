"""Optional SQLite index for large rooms: rebuilt from room.json whenever room.json changes, never the master copy.

Tables: items, links, sources, sections, findings, and an FTS5 full-text table over item labels and rationale,
source sections and findings (falls back to LIKE when this SQLite build has no FTS5). Lives in the room folder
as .index.sqlite, which git ignores. Standard library only.
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import sqlite3

FILE = ".index.sqlite"
SCHEMA = """
create table meta(key text primary key, value text);
create table items(id text primary key, type text, label text, status text, rationale text, props text, evidence text);
create table links(src text, dst text, rel text, qualifier text, status text, type text);
create table sources(id text primary key, title text, version text, status text, checksum text);
create table sections(source text, loc text, text text);
create table findings(id text primary key, title text, status text, severity text, explanation text, answer text);
create index links_src on links(src); create index links_dst on links(dst); create index items_type on items(type);
"""


def _fts(con: sqlite3.Connection) -> bool:
    try:
        con.execute("create virtual table search using fts5(kind unindexed, ref unindexed, title, body, tokenize='porter unicode61')")
        return True
    except sqlite3.OperationalError:
        con.execute("create table search(kind text, ref text, title text, body text)")
        return False


def fingerprint(folder: pathlib.Path) -> str:
    return hashlib.sha256((folder / "room.json").read_bytes()).hexdigest()[:16]


def build(folder: pathlib.Path, r: dict) -> pathlib.Path:
    path = folder / FILE
    tmp = folder / (FILE + ".tmp")
    tmp.unlink(missing_ok=True)
    con = sqlite3.connect(tmp)
    con.executescript(SCHEMA)
    fts = _fts(con)
    con.executemany("insert into items values (?,?,?,?,?,?,?)", [(n["id"], n["type"], n["label"], n["status"], n.get("rationale", ""), json.dumps(n.get("props") or {}), json.dumps(n["ev"])) for n in r["nodes"]])
    con.executemany("insert into links values (?,?,?,?,?,?)", [(e["from"], e["to"], e.get("rel"), e.get("qualifier"), e.get("status"), e.get("type")) for e in r["edges"]])
    con.executemany("insert into sources values (?,?,?,?,?)", [(s["id"], s["title"], s["version"], s["status"], s["checksum"]) for s in r["sources"]])
    con.executemany("insert into sections values (?,?,?)", [(s["id"], x["loc"], x["text"]) for s in r["sources"] for x in s["sections"]])
    con.executemany("insert into findings values (?,?,?,?,?,?)", [(f["id"], f["title"], f["status"], f["severity"], f["explanation"], f.get("answer") or "") for f in r["findings"]])
    rows = [("item", n["id"], n["label"], f"{n['type']} {n.get('rationale', '')} {' '.join(str(v) for v in (n.get('props') or {}).values())}") for n in r["nodes"]]
    rows += [("section", f"{s['id']}#{x['loc']}", f"{s['title']} {x['loc']}", x["text"]) for s in r["sources"] for x in s["sections"]]
    rows += [("finding", f["id"], f["title"], f"{f['explanation']} {f.get('question', '')} {f.get('answer') or ''}") for f in r["findings"]]
    con.executemany("insert into search values (?,?,?,?)", rows)
    con.executemany("insert into meta values (?,?)", [("fingerprint", fingerprint(folder)), ("fts", "1" if fts else "0"), ("format", "scd-index/1.0")])
    con.commit(); con.close()
    tmp.replace(path)
    return path


def ensure(folder: pathlib.Path, r: dict) -> sqlite3.Connection:
    path = folder / FILE
    if path.exists():
        try:
            con = sqlite3.connect(path)
            if con.execute("select value from meta where key='fingerprint'").fetchone() == (fingerprint(folder),):
                return con
            con.close()
        except sqlite3.DatabaseError:
            pass
    build(folder, r)
    return sqlite3.connect(path)


def search(folder: pathlib.Path, r: dict, query: str, kinds: list[str] | None = None, limit: int = 20) -> list[dict]:
    con = ensure(folder, r)
    fts = con.execute("select value from meta where key='fts'").fetchone() == ("1",)
    kinds = [k for k in (kinds or []) if k in ("item", "section", "finding")]
    where = f" and kind in ({','.join('?' * len(kinds))})" if kinds else ""
    if fts:
        terms = " ".join('"' + t.replace('"', "") + '"' for t in query.split() if t.strip())
        if not terms:
            return []
        sql = f"select kind, ref, title, snippet(search, -1, '[', ']', '…', 12), bm25(search) from search where search match ?{where} order by bm25(search) limit ?"
        rows = con.execute(sql, [terms, *kinds, limit]).fetchall()
    else:
        like = f"%{query}%"
        rows = con.execute(f"select kind, ref, title, substr(body, 1, 160), 0 from search where (title like ? or body like ?){where} limit ?", [like, like, *kinds, limit]).fetchall()
    con.close()
    return [{"kind": k, "ref": ref, "title": t, "snippet": s, "score": round(-sc, 3) if sc else None} for k, ref, t, s, sc in rows]
