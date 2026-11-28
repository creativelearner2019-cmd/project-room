"""docparse with the document libraries (python-docx, openpyxl, python-pptx, pdfplumber, lxml) gives the same section
anchors as the standard-library readers it replaced, with richer tables; the standard-library readers remain the
fallback when a library is missing or cannot open a file. Fixtures in tests/fixtures (the PDF was made from the
Word file with LibreOffice)."""
import builtins
import importlib
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "plugin" / "server"))
from scd_studio import docparse as D  # noqa: E402

F = ROOT / "tests" / "fixtures"
locs = lambda out: [s["loc"] for s in out["sections"]]  # noqa: E731
text = lambda out, loc: next(s["text"] for s in out["sections"] if s["loc"] == loc)  # noqa: E731


def main():
    for name, std in [("requirements.docx", D._docx_std), ("catalog.xlsx", D._xlsx_std), ("design.pptx", D._pptx_std)]:
        lib = D.parse(F / name)
        assert locs(lib) == locs(std(F / name)), (name, locs(lib), locs(std(F / name)))
    pdf = D.parse(F / "requirements.pdf")
    assert [x for x in locs(pdf) if "· table" not in x] == locs(D._pdf_plain(F / "requirements.pdf")) == ["p.1 §1 Scope", "p.1 §2 Service fulfillment flow", "p.1 §3 Router ownership"]
    print("same anchors as the standard-library readers: Word, Excel, PowerPoint, PDF")

    # richer tables and values
    w = text(D.parse(F / "requirements.docx"), "§2 2 Service fulfillment flow")
    assert "Step: Provision access | System: UIM | Owner: Network" in w and "Step: Configure router | System: ASAP | Owner: Network" in w, w
    x = D.parse(F / "catalog.xlsx")
    assert text(x, "Products!R2") == "Product: Business Internet 100 | Launch: 2026-12-01 | Bandwidth (Mbps): 100 | Managed: TRUE"
    assert text(x, "Products!R4") == "Product: Business Internet 1G | Launch: 2027-03-15 | Bandwidth (Mbps): 1000 | Managed: FALSE"
    p = D.parse(F / "design.pptx")
    assert text(p, "Slide 1 · table 1") == "Ownership | Action\nOwnership: Provider | Action: Configure\nOwnership: Customer | Action: Skip"
    assert text(p, "Slide 1 · notes") == "Confirm the exception path with the network team."
    t = text(pdf, "p.1 · table 1")
    assert t.startswith("Step | System | Owner\nStep: Provision access | System: UIM"), t
    print("richer tables: header-labelled rows, merged cells once, dates and booleans as values, PDF tables")

    # fallback: with the libraries missing, the standard-library readers run
    real = builtins.__import__
    blocked = {"docx", "openpyxl", "pptx", "pdfplumber", "lxml"}

    def fake(name, *a, **k):
        if name.split(".")[0] in blocked:
            raise ImportError(name)
        return real(name, *a, **k)
    builtins.__import__ = fake
    try:
        Dx = importlib.reload(D)
        assert Dx.ET.ParseError == (Dx._StdET.ParseError,)  # the standard-library XML parser
        for name, std in [("requirements.docx", Dx._docx_std), ("catalog.xlsx", Dx._xlsx_std), ("design.pptx", Dx._pptx_std)]:
            assert Dx.parse(F / name) == std(F / name)
        assert locs(Dx.parse(F / "requirements.pdf")) == locs(Dx._pdf_plain(F / "requirements.pdf"))
    finally:
        builtins.__import__ = real
        importlib.reload(D)
    print("without the libraries: the standard-library readers give the same anchors")

    # lxml is hardened: no entity expansion
    evil = F.parent / "_xxe.xml"
    evil.write_text('<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><r><a>&x;</a><b>ok</b></r>')
    try:
        out = D.parse(evil)
        assert "root:" not in str(out), out
    finally:
        evil.unlink()
    print("XML entities are not expanded")


if __name__ == "__main__":
    main()
    print("PASS")
