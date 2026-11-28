"""Read a .vsdx: page names, shape texts with ids, and connector links (from Connect elements)."""
import sys, zipfile, re, json
import xml.etree.ElementTree as ET
NS = {"v": "http://schemas.microsoft.com/office/visio/2012/main", "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}
z = zipfile.ZipFile(sys.argv[1])
pages = ET.fromstring(z.read("visio/pages/pages.xml"))
rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("visio/pages/_rels/pages.xml.rels"))}
out = []
for pg in pages.findall("v:Page", NS):
    rid = pg.find("v:Rel", NS).get("{%s}id" % NS["r"])
    root = ET.fromstring(z.read("visio/pages/" + rels[rid]))
    shapes = {}
    for sh in root.iter("{%s}Shape" % NS["v"]):
        t = sh.find("v:Text", NS)
        text = "".join(t.itertext()).strip() if t is not None else ""
        cells = {c.get("N"): c.get("V") for c in sh.findall("v:Cell", NS)}
        shapes[sh.get("ID")] = {"text": text, "name": sh.get("NameU") or sh.get("Name") or "", "x": cells.get("PinX"), "y": cells.get("PinY"), "fill": cells.get("FillForegnd")}
    conns = {}
    for c in root.iter("{%s}Connect" % NS["v"]):
        conns.setdefault(c.get("FromSheet"), {})[c.get("FromCell")] = c.get("ToSheet")
    links = [(shapes.get(v.get("BeginX"), {}).get("text"), shapes.get(v.get("EndX"), {}).get("text"), k) for k, v in conns.items()]
    out.append({"page": pg.get("NameU") or pg.get("Name"), "shapes": {k: v for k, v in shapes.items() if v["text"]}, "links": links})
print(json.dumps(out, indent=1))
