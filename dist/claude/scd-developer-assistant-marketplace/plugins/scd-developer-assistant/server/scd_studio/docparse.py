"""Local document parser: text with location anchors (page, section, slide and shape, sheet and row,
diagram element) from PDF, Word, Excel, PowerPoint, Visio, draw.io, Markdown, HTML, CSV, JSON and YAML.

Libraries, when installed (they are the server's dependencies):
  Word python-docx · Excel openpyxl · PowerPoint python-pptx · PDF pdfplumber · XML lxml (no entities, no network)
They give the same section anchors as before and richer tables (rows read against their header row, merged
cells once, dates and numbers as values). When a library is missing, the standard-library reader below it is
used instead (Office and Visio files are zipped XML; PDF falls back to pypdf, then the pdftotext command).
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
import xml.etree.ElementTree as _StdET
import zipfile
import zlib

try:  # lxml parses faster and survives more real-world files; hardened: no entity expansion, no DTDs, no network
    from lxml import etree as _LX
    _PARSER = _LX.XMLParser(resolve_entities=False, no_network=True, load_dtd=False, huge_tree=False, remove_comments=True, remove_pis=True)

    class ET:  # the small part of the ElementTree API used here
        ParseError = (_LX.XMLSyntaxError, _StdET.ParseError)

        @staticmethod
        def fromstring(data):
            return _LX.fromstring(data.encode() if isinstance(data, str) else data, _PARSER)
except ImportError:  # standard library
    class ET:  # type: ignore[no-redef]
        ParseError = (_StdET.ParseError,)
        fromstring = staticmethod(_StdET.fromstring)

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
        if fn in _STD:
            try:
                return fn(f)
            except Exception:  # noqa: BLE001 — a library that cannot open the file: read it with the standard library
                return _STD[fn](f)
        return fn(f)
    except (zipfile.BadZipFile, *ET.ParseError, KeyError, UnicodeDecodeError, ValueError) as e:
        o = Out(ext[1:]); o.warnings.append(f"Could not read the file: {e.__class__.__name__}: {e}"); return o.done()


# ---------------------------------------------------------------- tables, read against their header row
def _table_lines(rows: list[list[str]]) -> list[str]:
    """First non-empty row is the header; later rows become 'Header: value | …'. Repeated cells of a merged range appear once."""
    out, header = [], None
    for cells in rows:
        cells = [re.sub(r"\s+", " ", c or "").strip() for c in cells]
        dedup = [c for i, c in enumerate(cells) if i == 0 or c != cells[i - 1] or not c]
        if not any(dedup):
            continue
        if header is None:
            header = cells; out.append(" | ".join(dedup)); continue
        pairs = [f"{h}: {v}" if h and h != v else v for h, v in zip(header + [""] * len(cells), cells) if v]
        out.append(" | ".join(dict.fromkeys(pairs)))
    return out


# ---------------------------------------------------------------- Word
def _docx(f) -> dict:
    try:
        import docx  # python-docx
    except ImportError:
        return _docx_std(f)
    from docx.table import Table
    o = Out("Word")
    d = docx.Document(str(f))
    head, buf, n = "Start", [], 0
    def flush():
        if buf:
            o.add(head, "\n".join(buf)); buf.clear()
    for el in d.element.body.iterchildren():
        if el.tag == f"{W}p":
            txt = "".join(t.text or "" for t in el.iter(f"{W}t")).strip()
            style = el.pPr.pStyle.val if el.pPr is not None and el.pPr.pStyle is not None else ""
            if txt and re.match(r"(?i)^(heading|title|berschrift|titre)", style or ""):
                flush(); n += 1; head = f"§{n} {txt[:80]}"
            elif txt:
                buf.append(txt)
        elif el.tag == f"{W}tbl":
            t = Table(el, d)
            buf += _table_lines([[c.text for c in row.cells] for row in t.rows])
    flush()
    if not n:
        o.warnings.append("No headings found; the document is one section. Use heading styles for finer evidence anchors.")
    return o.done()


def _docx_std(f) -> dict:
    o = Out("Word")
    z = zipfile.ZipFile(f)
    body = ET.fromstring(z.read("word/document.xml")).find(f"{W}body")
    head, buf, n = "Start", [], 0
    def flush():
        if buf:
            o.add(head, "\n".join(buf)); buf.clear()
    for el in [c for c in body if isinstance(c.tag, str)]:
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


def _cell(v) -> str:
    import datetime as dt
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, dt.datetime):
        return v.date().isoformat() if v.time() == dt.time() else v.isoformat(sep=" ")
    if isinstance(v, (dt.date, dt.time)):
        return v.isoformat()
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def _xlsx(f) -> dict:
    try:
        import openpyxl
    except ImportError:
        return _xlsx_std(f)
    o = Out("Excel")
    wb = openpyxl.load_workbook(str(f), read_only=True, data_only=True)  # data_only: the values Excel last calculated
    try:
        for ws in wb.worksheets:
            header = None
            for row in ws.iter_rows():
                cells = [c for c in row if getattr(c, "row", None) is not None]
                vals = [_cell(c.value).strip() for c in cells]
                if not any(vals):
                    continue
                r = cells[0].row
                if header is None:
                    header = vals; o.add(f"{ws.title}!R{r} (header)", " | ".join(vals)); continue
                pairs = [f"{h}: {v}" if h else v for h, v in zip(header + [""] * len(vals), vals) if v]
                o.add(f"{ws.title}!R{r}", " | ".join(pairs))
    finally:
        wb.close()
    return o.done()


def _xlsx_std(f) -> dict:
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
    try:
        import pptx  # python-pptx
    except ImportError:
        return _pptx_std(f)
    o = Out("PowerPoint")
    prs = pptx.Presentation(str(f))
    for i, slide in enumerate(prs.slides, 1):
        root = slide._element  # numbering follows the slide's XML, as before: every p:sp, every p:graphicFrame
        shapes = {sh.shape_id: sh for sh in _all_shapes(slide.shapes)}
        for k, sp in enumerate(root.iter(f"{P}sp"), 1):
            nv = sp.find(f"{P}nvSpPr/{P}cNvPr")
            sh = shapes.get(int(nv.get("id"))) if nv is not None and (nv.get("id") or "").isdigit() else None
            if sh is not None and sh.has_text_frame:
                paras = [p.text.replace("\v", " ") for p in sh.text_frame.paragraphs]
            else:
                paras = ["".join(t.text or "" for t in p.iter(f"{A}t")) for p in sp.iter(f"{A}p")]
            txt = "\n".join(x for x in paras if x.strip())
            if txt:
                o.add(f"Slide {i} · shape {k}" + (f" ({nv.get('name')})" if nv is not None and nv.get("name") else ""), txt)
        for k, fr in enumerate(root.iter(f"{P}graphicFrame"), 1):
            nv = fr.find(f"{P}nvGraphicFramePr/{P}cNvPr")
            sh = shapes.get(int(nv.get("id"))) if nv is not None and (nv.get("id") or "").isdigit() else None
            if sh is not None and getattr(sh, "has_table", False):
                lines = _table_lines([[c.text for c in row.cells] for row in sh.table.rows])
            else:
                lines = [" | ".join("".join(t.text or "" for t in tc.iter(f"{A}t")) for tc in tr.iter(f"{A}tc")) for tr in fr.iter(f"{A}tr")]
            if any(r.strip(" |") for r in lines):
                o.add(f"Slide {i} · table {k}", "\n".join(lines))
        if slide.has_notes_slide:
            tf = slide.notes_slide.notes_text_frame
            txt = " ".join(p.text for p in tf.paragraphs).strip() if tf is not None else ""
            if txt and not txt.isdigit():
                o.add(f"Slide {i} · notes", txt)
    return o.done()


def _all_shapes(shapes):
    for sh in shapes:
        yield sh
        if sh.shape_type is not None and hasattr(sh, "shapes"):  # a group
            yield from _all_shapes(sh.shapes)


def _pptx_std(f) -> dict:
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
    tables: list[list[list[list[str]]]] = []
    try:
        import pdfplumber
        with pdfplumber.open(str(f)) as pdf:
            for pg in pdf.pages:
                pages.append(pg.extract_text() or "")
                tables.append(pg.extract_tables() or [])
    except ImportError:
        pages = _pdf_std(f, o)
        if pages is None:
            return o.done()
    _pdf_sections(o, pages, tables)
    return o.done()


def _pdf_plain(f) -> dict:
    o = Out("PDF"); pages = _pdf_std(f, o)
    if pages is not None:
        _pdf_sections(o, pages, [])
    return o.done()


def _pdf_std(f, o: "Out") -> list[str] | None:
    pages: list[str] = []
    try:
        import pypdf  # optional
        pages = [p.extract_text() or "" for p in pypdf.PdfReader(str(f)).pages]
    except ImportError:
        if shutil.which("pdftotext"):
            res = subprocess.run(["pdftotext", "-layout", str(f), "-"], capture_output=True, timeout=120)
            pages = res.stdout.decode("utf-8", "replace").split("\f")
        else:
            o.warnings.append("No local PDF reader (install pdfplumber, pypdf or poppler's pdftotext); let the host AI read this PDF.")
            return None
    return pages


def _pdf_sections(o: "Out", pages: list[str], tables: list) -> None:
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
        for k, t in enumerate(tables[i - 1] if i - 1 < len(tables) else [], 1):  # tables found by pdfplumber: rows against their header
            lines = _table_lines([[c or "" for c in row] for row in t])
            if len(lines) > 1:
                o.add(f"p.{i} · table {k}", "\n".join(lines))
    if pages and not any(p.strip() for p in pages):
        o.warnings.append("No text layer: this looks like a scanned PDF. Let the host AI read the page images.")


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
    for i, child in enumerate([c for c in root if isinstance(c.tag, str)], 1):
        o.add(f"/{root.tag.split('}')[-1]}/{child.tag.split('}')[-1]}[{i}]", " ".join(t.strip() for t in child.itertext() if t.strip()))
    return o.done()


_STD = {_docx: _docx_std, _xlsx: _xlsx_std, _pptx: _pptx_std, _pdf: _pdf_plain}
