"""Design Studio workspace reader: inventories an existing Oracle Communications Design Studio workspace
(OSM COM/SOM, UIM, Network Inventory, ASAP) so a project can start from it for incremental updates.

Read-only. Follows the workspace contract in the cartridge generator's references: flat workspace,
required root files, builder order, and the native entity families (.cmnProduct, .custSrvc, .productSpec,
.orderComponentSpec under FUNCTION/SYSTEM/GRANULARITY, .srvcSpec, ...). Each entity is mapped to an
SCD ontology class where one exists.
"""
from __future__ import annotations

import hashlib
import json
import os
import pathlib
import re
import xml.etree.ElementTree as ET

ROOT_FILES = [".project", ".classpath", ".studio", ".buildNumber"]
DESCRIPTORS = {".ddCartridge": "data dictionary", ".osmCartridge": "OSM cartridge", ".osmCompositeCartridge": "composite cartridge"}
BUILDERS = ["com.mslv.studio.core.builder.generator", "org.eclipse.jdt.core.javabuilder", "com.mslv.studio.core.builder"]
SUPPORT_DIRS = {"docs", "reports", "p2", "eclipse-configuration", "scripts", "template", "tools", "validation", "dist", "build", ".metadata", ".git"}
# native extension -> (ontology class or None, Design Studio entity name)
NATIVE = {
    ".cmnDomain": ("domain", "Domain"), ".cmnProduct": ("product_spec", "Product"), ".custSrvc": ("cfs", "Customer Facing Service"),
    ".productSpec": ("fulfillment_pattern", "Executable Fulfillment Pattern"), ".procPtrnType": ("fulfillment_pattern", "Conceptual Fulfillment Pattern"),
    ".srvcSpec": ("rfs", "Service Specification"), ".serviceSpec": ("rfs", "Service Specification"), ".resourceSpec": ("resource_logical", "Resource Specification"),
    ".deviceSpec": ("resource_physical", "Device Specification"), ".equipmentSpec": ("resource_physical", "Equipment Specification"),
    ".order": (None, "Order"), ".orderItemSpec": (None, "Order Item"), ".orchestrationProcess": (None, "Orchestration Process"),
    ".orchestrationSequence": (None, "Orchestration Sequence"), ".orchestrationStage": (None, "Orchestration Stage"), ".manualTask": (None, "Manual Task"),
    ".automationTask": (None, "Automation Task"), ".process": (None, "Process"), ".compositeCartridgeView": (None, "Composite View"),
    ".mappingRule": (None, "Mapping Rule"), ".decompositionRule": (None, "Decomposition Rule"), ".orderItemParameterBinding": (None, "Order Item Parameter Binding"),
    ".transformationSequence": (None, "Transformation Sequence"), ".hostedSpecification": (None, "Hosted Specification"), ".fulfillmentMode": (None, "Fulfillment Mode"),
    ".dataStructDef": (None, "Data Structure Definition"), ".actionType": (None, "Action Type"), ".funcArea": (None, "Functional Area"),
    ".relType": (None, "Relationship Type"), ".provFunc": (None, "Provider Function"), ".rolePermissions": (None, "Role Permissions"),
    ".fulfillmentStateMap": (None, "Fulfillment State Map"), ".orderRecognitionRule": (None, "Recognition Rule"), ".orderPolicy": (None, "Order Policy"),
}
COMPONENT = {"FUNCTION": ("fulfillment_step", "Function"), "SYSTEM": ("system", "System"), "GRANULARITY": ("granularity", "Granularity")}
NATIVE[".xquery"] = (None, "XQuery")
for _ext in (".orderCompositionRuleSet", ".orderItemCompositionRuleSet", ".transformedCompositionRuleSet"):
    NATIVE[_ext] = (None, "Fulfillment State Rule")


def _ontology_classes() -> None:
    """The ontology decides which class a native file type belongs to (".ext" or ".ext@FOLDER")."""
    from .model import ONTOLOGY
    for c in ONTOLOGY["classes"]:
        for nat in c.get("native", []):
            ext, _, folder = nat.partition("@")
            if folder:
                COMPONENT[folder] = (c["id"], COMPONENT.get(folder, (None, folder.title()))[1])
            elif ext in NATIVE:
                NATIVE[ext] = (c["id"], NATIVE[ext][1])
            else:
                NATIVE[ext] = (c["id"], c["label"])


_ontology_classes()
MAX_FILES = 50000
MAX_XML = 2 * 1024 * 1024


def _local(tag: str) -> str:
    return tag.split("}")[-1]


def _sha(p: pathlib.Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()[:16]


def _domain_from_project(project: str) -> str | None:
    m = re.match(r"^([A-Za-z0-9]+?)(Product|Service|DataModel)$", project)
    return m.group(1) if m else None


def find_workspace(path: str | pathlib.Path) -> pathlib.Path:
    """Accept the output root (with workspace/), the workspace folder, or a single project folder."""
    p = pathlib.Path(path).expanduser().resolve()
    if (p / "workspace").is_dir():
        return p / "workspace"
    return p


def _projects(ws: pathlib.Path) -> tuple[list[pathlib.Path], list[str]]:
    if (ws / ".project").exists():
        return [ws], []
    found, problems = [], []
    for d in sorted(x for x in ws.iterdir() if x.is_dir()):
        if (d / ".project").exists():
            found.append(d)
        elif d.name not in SUPPORT_DIRS:
            nested = [x for x in d.rglob(".project")][:3]
            if nested:
                problems.append(f"{d.name}/ groups projects ({', '.join(x.parent.name for x in nested)}); the workspace must be flat.")
        elif d.name in SUPPORT_DIRS and d.name not in (".metadata", ".git"):
            problems.append(f"{d.name}/ is a support folder inside workspace/; it belongs beside it.")
    return found, problems


def _project_info(d: pathlib.Path) -> tuple[dict, list[str]]:
    problems = [f"{d.name}: missing {f}" for f in ROOT_FILES if not (d / f).exists()]
    desc = [f for f in d.iterdir() if f.is_file() and f.suffix in DESCRIPTORS]
    if not desc:
        problems.append(f"{d.name}: no cartridge descriptor (.ddCartridge, .osmCartridge or .osmCompositeCartridge)")
    refs, natures, builders, name = [], [], [], d.name
    try:
        pr = ET.parse(d / ".project").getroot()
        name = (pr.findtext("name") or d.name).strip()
        refs = [x.text.strip() for x in pr.iter("project") if x.text and x.text.strip()]
        natures = [x.text.strip() for x in pr.iter("nature") if x.text]
        builders = [x.findtext("name").strip() for x in pr.iter("buildCommand") if x.findtext("name")]
    except (ET.ParseError, FileNotFoundError):
        problems.append(f"{d.name}: .project cannot be read")
    order = [b for b in builders if b in BUILDERS]
    if order and order != BUILDERS:
        problems.append(f"{d.name}: builder order is {', '.join(order)}; expected {', '.join(BUILDERS)}")
    deps = []
    for f in desc:
        try:
            root = ET.parse(f).getroot()
            for el in root.iter():
                if "dependenc" in _local(el.tag).lower():
                    deps += [x.text.strip() for x in el.iter() if x is not el and x.text and x.text.strip() and _local(x.tag) in ("name", "projectName", "cartridgeName", "dependency")]
        except ET.ParseError:
            problems.append(f"{d.name}: {f.name} is not valid XML")
    if desc and desc[0].suffix == ".ddCartridge":
        xsd = list((d / "dataDictionary").glob("*.xsd")) if (d / "dataDictionary").is_dir() else []
        for x in xsd:
            if not (x.with_name(x.stem + "_companion.xsdc")).exists():
                problems.append(f"{d.name}: {x.name} has no _companion.xsdc (schema bundle incomplete)")
    missing_refs = sorted(set(deps) - set(refs)) if deps else []
    if missing_refs:
        problems.append(f"{d.name}: descriptor dependencies {', '.join(missing_refs)} are not referenced in .project")
    kind = DESCRIPTORS[desc[0].suffix] if desc else "unknown"
    family = ("UIM" if name.startswith("UIM_") else "ASAP" if name.startswith("ASAP_") else "Network Inventory" if name.startswith("NI_")
              else "OSM SOM" if re.match(r"^(TMF_)?SO_", name) else "OSM COM" if re.match(r"^(TMF_)?PO_", name) else "Shared")
    return {"name": name, "folder": d.name, "kind": kind, "family": family, "descriptor": desc[0].name if desc else None,
            "dependencies": sorted(set(deps) | set(refs)), "natures": natures, "domain": _domain_from_project(name)}, problems


def _entity(f: pathlib.Path, ws: pathlib.Path, project: dict) -> dict | None:
    ext = f.suffix
    if ext == ".orderComponentSpec":
        cls, native = COMPONENT.get(f.parent.name.upper(), (None, "Order Component"))
    elif ext in NATIVE:
        cls, native = NATIVE[ext]
    else:
        return None
    e = {"name": f.stem, "class": cls, "native": native, "extension": ext, "project": project["name"],
         "path": f.relative_to(ws).as_posix(), "sha": _sha(f)}
    if f.stat().st_size <= MAX_XML:
        try:
            root = ET.parse(f).getroot()
            e["name"] = root.get("name") or f.stem
            dn = next((x.text.strip() for x in root.iter() if _local(x.tag) == "displayName" and x.text and x.text.strip()), None)
            if dn:
                e["displayName"] = dn
            xt = root.get("{http://www.w3.org/2001/XMLSchema-instance}type")
            if xt:
                e["xsiType"] = xt
            refs = sorted({x.text.strip() for x in root.iter() if _local(x.tag) in ("entity", "entityName", "ref", "reference") and x.text and x.text.strip()})
            if refs:
                e["refs"] = refs[:50]
        except ET.ParseError:
            e["unreadable"] = True
    if ext in (".srvcSpec", ".serviceSpec"):  # UIM keeps CFS and RFS as service specifications
        n = e["name"].upper()
        e["class"] = "cfs" if n.endswith("CFS") else "rfs"
        e["classifiedBy"] = "name suffix" if n.endswith(("CFS", "RFS")) else "default (RFS)"
    if e["class"] in ("product_spec", "cfs", "domain") and project.get("domain"):
        e["domain"] = project["domain"]
    return e


def read_workspace(path: str | pathlib.Path) -> dict:
    ws = find_workspace(path)
    if not ws.is_dir():
        raise FileNotFoundError(f"{ws} is not a folder")
    projects, problems = _projects(ws)
    if not projects:
        raise ValueError(f"No Design Studio projects (folders with a .project file) under {ws}")
    infos, entities, count = [], [], 0
    for d in projects:
        info, probs = _project_info(d)
        problems += probs
        infos.append(info)
        roots = [x for x in (d / "model", d / "resources") if x.is_dir()]
        for root, dirs, files in (w for r in roots for w in os.walk(r)):
            for fn in files:
                count += 1
                if count > MAX_FILES:
                    problems.append(f"Stopped after {MAX_FILES} files.")
                    break
                e = _entity(pathlib.Path(root) / fn, ws, info)
                if e:
                    entities.append(e)
    names = {e["name"] for e in entities}
    for e in entities:  # keep only references that resolve to another entity in the workspace
        if "refs" in e:
            e["refs"] = [x for x in e["refs"] if x in names and x != e["name"]]
            if not e["refs"]:
                e.pop("refs")
    entities.sort(key=lambda e: (e["project"], e["path"]))
    fp = hashlib.sha256(json.dumps([(e["path"], e["sha"]) for e in entities] + [(p["name"], p["descriptor"]) for p in infos]).encode()).hexdigest()[:16]
    by_native: dict[str, int] = {}
    for e in entities:
        by_native[e["native"]] = by_native.get(e["native"], 0) + 1
    by_class: dict[str, int] = {}
    for e in entities:
        if e["class"]:
            by_class[e["class"]] = by_class.get(e["class"], 0) + 1
    return {"format": "scd-workspace-inventory/1.0", "path": str(ws), "fingerprint": "sha256:" + fp,
            "families": sorted({p["family"] for p in infos}), "projects": infos, "entities": entities, "problems": problems,
            "counts": {"projects": len(infos), "entities": len(entities), "byNative": dict(sorted(by_native.items())), "byClass": dict(sorted(by_class.items()))}}
