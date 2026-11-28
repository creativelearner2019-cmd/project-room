"""Local document parser: text with location anchors (page, section, slide and shape, sheet and row,
diagram element) from PDF, Word, Excel, PowerPoint, Visio, draw.io, Markdown, HTML, CSV, JSON and YAML.

Office and Visio files are read with the standard library (they are zipped XML). PDF uses pypdf when
it is installed, else the pdftotext command, else it tells the caller to let the host AI read it.
Nothing here sends a file anywhere.
"""
from __future__ import annotations

import base64
import csv
import html
import io
import json
import pathlib
import re
import shutil
import subprocess
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile
import zlib

MAX_SECTION = 1500
MAX_SECTIONS = 2000
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
P = "{http://schemas.openxmlformats.org/presentationml/2006/main}"
S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
RID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
V = "{http://schemas.microsoft.com/office/visio/2012/main}"
IMAGE = {".png", ".jpg", ".jpeg", ".gif", ".svg"}


def _clip(t: str) -> str:
    t = re.sub(r"[ \t]+", " ", t).strip()
    return t if len(t) <= MAX_SECTION else t[:MAX_SECTION - 1] + "…"


class Out:
    def __init__(self, kind: str):
        self.kind, self.sections, self.warnings, self.links = kind, [], [], []

    def add(self, loc: str, text: str) -> None:
        """Long text is split into numbered parts at line breaks, never cut off."""
        text = re.sub(r"[ \t]+", " ", text or "").strip()
        parts, cur = [], ""
        for line in text.splitlines() or [""]:
            if cur and len(cur) + len(line) + 1 > MAX_SECTION:
                parts.append(cur); cur = ""
            cur = (cur + "\n" + line) if cur else line
        if cur.strip():
            parts.append(cur)
        for i, part in enumerate(parts, 1):
            if len(self.sections) >= MAX_SECTIONS:
                if not self.warnings or "Stopped" not in self.warnings[-1]:
                    self.warnings.append(f"Stopped after {MAX_SECTIONS} sections.")
                return
            self.sections.append({"loc": loc + (f" (part {i})" if len(parts) > 1 else ""), "text": _clip(part)})

    def done(self) -> dict:
        return {"type": self.kind, "sections": self.sections, "links": self.links, "warnings": self.warnings}


def parse(path: str | pathlib.Path) -> dict:
    f = pathlib.Path(path)
    ext = f.suffix.lower()
    fn = {".docx": _docx, ".xlsx": _xlsx, ".pptx": _pptx, ".vsdx": _vsdx, ".drawio": _drawio, ".pdf": _pdf, ".md": _md,
          ".txt": _txt, ".csv": _csv, ".json": _json, ".yaml": _yaml, ".yml": _yaml, ".html": _html, ".htm": _html, ".xml": _xml}.get(ext)
    if ext in IMAGE:
        o = Out("Image"); o.warnings.append("Images are read by the host AI's vision; no text is extracted locally."); return o.done()
    if not fn:
        o = Out(ext or "unknown"); o.warnings.append(f"{ext or 'This file type'} is not supported by the local parser."); return o.done()
    try:
        return fn(f)
    except (zipfile.BadZipFile, ET.ParseError, KeyError, UnicodeDecodeError, ValueError) as e:
        o = Out(ext[1:]); o.warnings.append(f"Could not read the file: {e.__class__.__name__}: {e}"); return o.done()


# ---------------------------------------------------------------- Word
def _docx(f) -> dict:
    o = Out("Word")
    z = zipfile.ZipFile(f)
    body = ET.fromstring(z.read("word/document.xml")).find(f"{W}body")
    head, buf, n = "Start", [], 0
    def flush():
        if buf:
            o.add(head, "\n".join(buf)); buf.clear()
    for el in list(body):
        if el.tag == f"{W}p":
            txt = "".join(t.text or "" for t in el.iter(f"{W}t")).strip()
            st = el.find(f"{W}pPr/{W}pStyle")
            style = st.get(f"{W}val") if st is not None else ""
            if txt and re.match(r"(?i)^(heading|title|berschrift|titre)", style or ""):
                flush(); n += 1; head = f"§{n} {txt[:80]}"
            elif txt:
                buf.append(txt)
        elif el.tag == f"{W}tbl":
            for i, row in enumerate(el.iter(f"{W}tr"), 1):
                cells = ["".join(t.text or "" for t in c.iter(f"{W}t")).strip() for c in row.iter(f"{W}tc")]
                if any(cells):
                    buf.append(" | ".join(cells))
    flush()
    if not n:
        o.warnings.append("No headings found; the document is one section. Use heading styles for finer evidence anchors.")
    return o.done()


# ---------------------------------------------------------------- Excel
def _col(ref: str) -> str:
    return re.match(r"[A-Z]+", ref).group(0)


def _xlsx(f) -> dict:
    o = Out("Excel")
    z = zipfile.ZipFile(f)
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        shared = ["".join(t.text or "" for t in si.iter(f"{S}t")) for si in ET.fromstring(z.read("xl/sharedStrings.xml")).iter(f"{S}si")]
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    for sh in wb.iter(f"{S}sheet"):
        target = rels[sh.get(RID)].lstrip("/")
        target = target if target.startswith("xl/") else "xl/" + target
        root = ET.fromstring(z.read(target))
        header = None
        for row in root.iter(f"{S}row"):
            vals = []
            for c in row.iter(f"{S}c"):
                v = c.find(f"{S}v"); isv = c.find(f"{S}is")
                val = "".join(t.text or "" for t in isv.iter(f"{S}t")) if isv is not None else (v.text if v is not None else "")
                if c.get("t") == "s" and val:
                    val = shared[int(val)]
                vals.append(val.strip())
            if not any(vals):
                continue
            if header is None:
                header = vals; o.add(f"{sh.get('name')}!R{row.get('r')} (header)", " | ".join(vals)); continue
            pairs = [f"{h}: {v}" if h else v for h, v in zip(header + [""] * len(vals), vals) if v]
            o.add(f"{sh.get('name')}!R{row.get('r')}", " | ".join(pairs))
    return o.done()


# ---------------------------------------------------------------- PowerPoint
def _pptx(f) -> dict:
    o = Out("PowerPoint")
    z = zipfile.ZipFile(f)
    pres = ET.fromstring(z.read("ppt/presentation.xml"))
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("ppt/_rels/presentation.xml.rels"))}
    order = [rels[s.get(RID)] for s in pres.iter(f"{P}sldId")]
    for i, target in enumerate(order, 1):
        root = ET.fromstring(z.read("ppt/" + target.lstrip("/").removeprefix("ppt/")))
        for k, sp in enumerate(root.iter(f"{P}sp"), 1):
            nv = sp.find(f"{P}nvSpPr/{P}cNvPr")
            paras = ["".join(t.text or "" for t in p.iter(f"{A}t")) for p in sp.iter(f"{A}p")]
            txt = "\n".join(x for x in paras if x.strip())
            if txt:
                o.add(f"Slide {i} · shape {k}" + (f" ({nv.get('name')})" if nv is not None and nv.get("name") else ""), txt)
        for k, fr in enumerate(root.iter(f"{P}graphicFrame"), 1):
            rows = [" | ".join("".join(t.text or "" for t in tc.iter(f"{A}t")) for tc in tr.iter(f"{A}tc")) for tr in fr.iter(f"{A}tr")]
            if any(r.strip(" |") for r in rows):
                o.add(f"Slide {i} · table {k}", "\n".join(rows))
        notes = target.replace("slides/slide", "notesSlides/notesSlide")
        np = "ppt/" + notes.lstrip("/").removeprefix("ppt/")
        if np in z.namelist():
            txt = " ".join(t.text or "" for t in ET.fromstring(z.read(np)).iter(f"{A}t")).strip()
            if txt and not txt.isdigit():
                o.add(f"Slide {i} · notes", txt)
    return o.done()


# ---------------------------------------------------------------- Visio
def _vsdx(f) -> dict:
    o = Out("Visio")
    z = zipfile.ZipFile(f)
    pages = ET.fromstring(z.read("visio/pages/pages.xml"))
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("visio/pages/_rels/pages.xml.rels"))}
    for pg in pages.iter(f"{V}Page"):
        name = pg.get("NameU") or pg.get("Name") or "Page"
        rel = pg.find(f"{V}Rel")
        root = ET.fromstring(z.read("visio/pages/" + rels[rel.get(RID)]))
        shapes = {}
        for sh in root.iter(f"{V}Shape"):
            t = sh.find(f"{V}Text")
            txt = re.sub(r"\s+", " ", "".join(t.itertext())).strip() if t is not None else ""
            shapes[sh.get("ID")] = txt
            if txt:
                o.add(f"{name} · shape {sh.get('ID')}", txt)
        ends: dict[str, dict] = {}
        for c in root.iter(f"{V}Connect"):
            ends.setdefault(c.get("FromSheet"), {})[c.get("FromCell")] = c.get("ToSheet")
        for cid, e in ends.items():
            a, b = shapes.get(e.get("BeginX", ""), ""), shapes.get(e.get("EndX", ""), "")
            if a and b:
                label = shapes.get(cid, "")
                o.links.append({"from": a, "to": b, "label": label, "loc": f"{name} · connector {cid}"})
                o.add(f"{name} · connector {cid}", f"{a} → {b}" + (f" ({label})" if label else ""))
    return o.done()


# ---------------------------------------------------------------- draw.io
def _drawio_text(v: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", v or ""))).strip()


def _drawio(f) -> dict:
    o = Out("draw.io")
    root = ET.fromstring(f.read_bytes())
    diagrams = root.findall("diagram") if root.tag == "mxfile" else [root]
    for i, d in enumerate(diagrams, 1):
        model = d.find("mxGraphModel") if d.tag == "diagram" else d
        if model is None and d.tag == "diagram" and (d.text or "").strip():
            raw = zlib.decompress(base64.b64decode(d.text.strip()), -15).decode()
            model = ET.fromstring(urllib.parse.unquote(raw))
        if model is None:
            continue
        name = d.get("name") or f"Page {i}"
        cells = {c.get("id"): c for c in model.iter("mxCell")}
        for c in model.iter("UserObject"):
            inner = c.find("mxCell")
            if inner is not None:
                inner.set("value", c.get("label", "")); cells[c.get("id")] = inner; inner.set("id", c.get("id"))
        label = {k: _drawio_text(c.get("value", "")) for k, c in cells.items()}
        for k, c in cells.items():
            if c.get("edge") == "1":
                a, b = label.get(c.get("source"), ""), label.get(c.get("target"), "")
                if a and b:
                    o.links.append({"from": a, "to": b, "label": label[k], "loc": f"{name} · edge {k}"})
                    o.add(f"{name} · edge {k}", f"{a} → {b}" + (f" ({label[k]})" if label[k] else ""))
            elif label[k]:
                o.add(f"{name} · cell {k}", label[k])
    return o.done()


# ---------------------------------------------------------------- PDF
def _pdf(f) -> dict:
    o = Out("PDF")
    pages: list[str] = []
    try:
        import pypdf  # optional
        pages = [p.extract_text() or "" for p in pypdf.PdfReader(str(f)).pages]
    except ImportError:
        if shutil.which("pdftotext"):
            res = subprocess.run(["pdftotext", "-layout", str(f), "-"], capture_output=True, timeout=120)
            pages = res.stdout.decode("utf-8", "replace").split("\f")
        else:
            o.warnings.append("No local PDF reader (install pypdf or poppler's pdftotext); let the host AI read this PDF.")
            return o.done()
    head = re.compile(r"(?m)^\s*(\d+(?:\.\d+)*)\.?\s+([A-Z][^\n]{2,80})$")
    for i, txt in enumerate(pages, 1):
        cuts = [m for m in head.finditer(txt)]
        if not cuts:
            o.add(f"p.{i}", txt); continue
        if txt[:cuts[0].start()].strip():
            o.add(f"p.{i}", txt[:cuts[0].start()])
        for j, m in enumerate(cuts):
            end = cuts[j + 1].start() if j + 1 < len(cuts) else len(txt)
            o.add(f"p.{i} §{m.group(1)} {m.group(2).strip()[:60]}", txt[m.start():end])
    if pages and not any(p.strip() for p in pages):
        o.warnings.append("No text layer: this looks like a scanned PDF. Let the host AI read the page images.")
    return o.done()


# ---------------------------------------------------------------- text formats
def _md(f) -> dict:
    o = Out("Markdown")
    head, buf = "Start", []
    for line in f.read_text(encoding="utf-8", errors="replace").splitlines():
        m = re.match(r"^(#{1,4})\s+(.*)", line)
        if m:
            if "".join(buf).strip():
                o.add(head, "\n".join(buf))
            head, buf = f"§{m.group(2).strip()[:80]}", []
        else:
            buf.append(line)
    if "".join(buf).strip():
        o.add(head, "\n".join(buf))
    return o.done()


def _txt(f) -> dict:
    o = Out("Text")
    for i, para in enumerate(re.split(r"\n\s*\n", f.read_text(encoding="utf-8", errors="replace")), 1):
        o.add(f"¶{i}", para)
    return o.done()


def _csv(f) -> dict:
    o = Out("CSV")
    rows = list(csv.reader(io.StringIO(f.read_text(encoding="utf-8-sig", errors="replace"))))
    if not rows:
        return o.done()
    header = rows[0]
    o.add("Row 1 (header)", " | ".join(header))
    for i, r in enumerate(rows[1:], 2):
        o.add(f"Row {i}", " | ".join(f"{h}: {v}" for h, v in zip(header, r) if v))
    return o.done()


def _flatten(x, path=""):
    if isinstance(x, dict):
        for k, v in x.items():
            yield from _flatten(v, f"{path}.{k}" if path else str(k))
    elif isinstance(x, list):
        for i, v in enumerate(x):
            yield from _flatten(v, f"{path}[{i}]")
    else:
        yield path, x


def _json(f) -> dict:
    o = Out("JSON")
    data = json.loads(f.read_text(encoding="utf-8"))
    groups: dict[str, list[str]] = {}
    for p, v in _flatten(data):
        groups.setdefault(re.split(r"[.\[]", p)[0] or "$", []).append(f"{p}: {v}")
    for k, lines in groups.items():
        for j in range(0, len(lines), 40):
            o.add(f"{k}" + (f" ({j // 40 + 1})" if len(lines) > 40 else ""), "\n".join(lines[j:j + 40]))
    return o.done()


def _yaml(f) -> dict:
    o = Out("YAML")
    head, buf = "Start", []
    for line in f.read_text(encoding="utf-8", errors="replace").splitlines():
        m = re.match(r"^([A-Za-z0-9_\-]+):", line)
        if m:
            if buf:
                o.add(head, "\n".join(buf))
            head, buf = m.group(1), [line]
        elif line.strip():
            buf.append(line)
    if buf:
        o.add(head, "\n".join(buf))
    return o.done()


def _html(f) -> dict:
    o = Out("HTML")
    src = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", f.read_text(encoding="utf-8", errors="replace"))
    parts = re.split(r"(?is)<h[1-3][^>]*>(.*?)</h[1-3]>", src)
    if parts[0].strip():
        o.add("Start", html.unescape(re.sub(r"<[^>]+>", " ", parts[0])))
    for i in range(1, len(parts) - 1, 2):
        o.add("§" + html.unescape(re.sub(r"<[^>]+>", "", parts[i])).strip()[:80], html.unescape(re.sub(r"<[^>]+>", " ", parts[i + 1])))
    return o.done()


def _xml(f) -> dict:
    data = f.read_bytes()
    if b"<mxfile" in data[:500] or b"<mxGraphModel" in data[:500]:
        return _drawio(f)
    o = Out("XML")
    root = ET.fromstring(data)
    for i, child in enumerate(list(root), 1):
        o.add(f"/{root.tag.split('}')[-1]}/{child.tag.split('}')[-1]}[{i}]", " ".join(t.strip() for t in child.itertext() if t.strip()))
    return o.done()
