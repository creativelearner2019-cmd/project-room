"""Pilot run: what the host AI does with scd-source-extraction and scd-gap-analysis, through the real server tools.

Source: Consolidated_Fulfillment_Requirements_Cleaned.pdf (20 pages, text tables + Draw.io screenshots).
"""
import asyncio, json, os, pathlib, re, sys, tempfile

REPO = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "plugin" / "server"))
ROOMS = pathlib.Path(tempfile.mkdtemp())
os.environ.update(SCD_ROOMS_DIR=str(ROOMS), SCD_USER="architect")
os.environ.pop("SCD_ROOM", None)
from scd_studio import server as S  # noqa: E402

# the pilot's source document; the sections below were read from it by the host AI
PILOT = pathlib.Path(os.environ.get("SCD_PILOT_DIR", "/home/claude/pilot"))  # holds req.pdf, vsdx.json and vsdx_in/patterns.vsdx
PDF = str(PILOT / "req.pdf")
OUT = pathlib.Path(os.environ.get("SCD_PILOT_OUT", REPO / "data" / "room-pilot.json"))
SEC = {  # loc -> short verbatim excerpt
    "p4 §2 PS to Fulfillment Pattern Mapping": "Provide visual SCD UI to create, view, edit, and publish PS-to-fulfillment-pattern mappings.",
    "p4 §2 Capability Cartridge Framework": "Create modular reusable cartridges that encapsulate fulfillment functions, systems, patterns, and decomposition granularity.",
    "p4 §2 Downstream System Orchestration": "Coordinate provisioning, billing, FMS/logistics, and digital/cloud partner systems through reusable downstream cartridges.",
    "p4 §2 Dynamic Routing and Topologies": "Allow SCD to define multiple low-code/no-code topologies and select topology at runtime using routing rules.",
    "p5 §2 Dependency and Parallel Execution": "Model dependencies across fulfillment functions and execute independent functions in parallel safely.",
    "p5 §2 Configuration Driven Orchestration Engine": "Allow pattern, dependency, topology, and execution configuration without code changes.",
    "p5 §2 Observability & Monitoring": "Provide logs, dashboards, task status, error tracking, alerts, and replay capability.",
    "p3 Fulfillment patterns diagram": "Draw.io screenshot of 14 fulfillment patterns built from Provisioning, Shipping, WFMS, Digital Partner, Manual Handle and Billing; Manual Handling marked Not recommended in RS.",
    "p10 §4.3 Fulfillment Pattern Sequences": "Simple Service: Provisioning -> Billing; Shipped Service: Shipping -> Provisioning -> Billing; Shipped and Provisioned: Shipping -> Provisioning -> Billing; Composite Service: Shipping -> WFMS -> Provisioning -> Billing.",
    "p9 §4.1 Predefined Orchestration Functions": "Initiate Billing (optional or early), Fulfill Billing, Provisioning, Workforce Management (WFM/WFMS/WOM/FMS), Shipping, Digital Partner Integration.",
    "p10 §5 PS to Fulfillment Pattern Mapping": "Shared product specs such as VoIP PS, Digital TV PS, Internet Media PS, Offer Discount PS, Allowance Sharing PS, and TBO Discount PS require LOB/context disambiguation during implementation.",
    "p10 §5 BroadBand rows": "Broadband Modem PS: Shipped & Provisioned; Broadband Router PS: Shipped Product; High-Speed Internet Installation Class: Installation Service; Internet Media PS: Simple Service.",
    "p11 §5 Mobile rows": "VoIP Phone PS: Simple Product; Internet Media PS: Simple Product; Digital TV PS: Shipped Product; SIM Card PS: Shipped & Provisioned.",
    "p11 §5 Home Phone rows": "VoIP Phone PS: Shipped & Provisioned; VoIP Adaptor PS: Shipped & Provisioned; VoIP Soft Phone PS: Shipped Product.",
    "p11 §5 Digital TV and OTT rows": "Digital TV Installation PS: Simple Service; Digital TV PS: Simple Service; Digital TV Music PS: Shipped Product; Digital TV channels PS?: Shipped Product; OTT Digital TV PS: Subscription Service.",
    "p4 Order decomposition swimlane": "Siebel CRM order capture; COM OSM validate and accept, decompose and orchestrate; Provisioning TMF 641, WOM TMF 697, Shipping TMF 700, Digital Partner TMF 622/REST; Initiate Billing (optional) and Fulfill Billing TMF 637 to BRM.",
    "p12 §6.3 Create Trouble Ticket": "Diagram marks REST API / Product Order Event as a question for ticket creation.",
    "p12 §6.3 ProductOrder Event Service": "Publishes order events/status updates through Kafka topic.",
    "p12 §6.1 Routing Rule Mapping": "Topology selected dynamically based on product type, region, or other order item properties.",
    "p12 §6.1 Topology Validation": "Errors or missing configuration prevent publication and warnings are shown.",
    "p12 §6.2 Circular Dependency Detection": "Source marks this requirement struck through; still recorded as a validation consideration/open scope item.",
    "p12 §6.2 Parallel Execution Enablement": "Functions without direct/indirect dependencies start in parallel; transaction safety avoids contention and locking.",
    "p13 §7 Billing Systems": "Single-phase billing after fulfillment confirmation; two-phase initiate billing then fulfill billing.",
    "p13 §7 Digital & Cloud Partner": "Partner orchestration only after relevant order items are provisioned.",
    "p13 §7 Error Handling & Monitoring": "Exponential backoff; replay failed transactions without full order reprocessing.",
    "p13 §8 CFS Data Model": "CFS data models: Broadband_Internet_Access_CFS, Email_CFS, Internet_Media_CFS, SIM CFS, Voice CFS, Text CFS, Wireless Data CFS, Handset CFS, VoIP_Access_CFS, Web_Conferencing_CFS, IP_Fax_CFS, IPTV_CFS.",
    "p13 §8 Broadband_Internet_Access_CFS": "Technology: Default,DSL,CABLE,FIBRE,VDSL, default Default. UploadSpeed default 2048Kbps. DownloadSpeed 8Mbps..2450Mbps, default 15Mbps.",
    "p14 §9.1 Broadband Bandwidth PS": "Access Technology default FIBER: source default conflicts with CFS default Default; needs confirmation. Download Speed 50,75,150,2450Mbps default 50Mbps; Upload Speed default 50Mbps.",
    "p14 §9.1 Broadband Router PS": "Fulfillment Pattern: Shipped Provisioned Products. Router rows mirror modem CPE fields.",
    "p13 §8 Attribute defaults": "Email_CFS EmailStorage 2gb,5gb,10gb default 2gb; Voice CFS voiceTechnology default 5G LTE; Web_Conferencing_CFS accounts Integer default 1; Wireless Data CFS dataQuota Number Bytes default 0.",
    "p15 §9.2 Mapping defaults": "Voice PS Technology default 5G; Wireless Data Bandwidth PS Monthly Quota String default 1073741824; Text Features PS maps outgoing text to textIncomingText, needs confirmation.",
    "p16 §9.3 Mapping defaults": "Web Conferencing PS Max Number of Accounts String default 5; VoIP Phone PS and VoIP_Adaptor_PS also mapped to IP_Fax_CFS.",
    "p15 §9.2 Specs only in CFS mapping": "Text Roaming PS and Wireless Vola Handset PS are mapped to Text CFS and Handset CFS.",
    "p17 §9.4 IPTV mapping": "IPTV PS, IPTV STB PS, IPTV Music PS, IPTV Local PS and IPTV Sports PS map to IPTV_CFS. Digital TV PS: source mapping leaves it unmapped.",
    "p17 §10.1 Digital TV Bundle PS": "Digital TV Bundle PS: source table has no defined attributes.",
    "p18 §10.2 Supremo TV Offer": "Supremo TV Bundle uses IPTV Bundle PS; Supremo TV Set Top Box uses IPTV STB PS, one time 14.99 USD.",
    "p18 §11 Backlog": "VoIP_Soft_Phone_PS Partial; VoIP_Fax_Service_PS Partial; Digital TV PS Partial/NA; Broadband Charge PS and Broadband Installation PS NA.",
    "p19 §12.1 Performance": "Process large orders such as 1000+ line items within defined SLA.",
    "p19 §12.2 Order acceptance dependency": "Order acceptance, acknowledgement, and event generation: Open. Must be completed before starting this initiative.",
    "p19 §12.2 Launch and SCD Integration": "Launch must sync all products to SCD; SCD must define CFS specs and topology. Open.",
    "p19 §12.3 TMF API contracts": "Confirm TMF API contracts for 637, 641, 697, 700, and 622/REST partner calls.",
}
E = lambda *locs: [f"S1#{l}" for l in locs]  # noqa: E731
slug = lambda t: "PS-" + re.sub(r"[^A-Za-z0-9]+", "-", t.replace("?", "")).strip("-").upper()[:30]  # noqa: E731

# ---- requirements, assumption, decision
items = [
    ("REQ-1", "requirement", "Visual SCD UI to create, edit and publish PS-to-pattern mappings", E("p4 §2 PS to Fulfillment Pattern Mapping"), 0.97),
    ("REQ-2", "requirement", "Reusable capability cartridges: functions, systems, patterns, granularity", E("p4 §2 Capability Cartridge Framework"), 0.96),
    ("REQ-3", "requirement", "Reusable downstream cartridges for provisioning, billing, FMS and partners", E("p4 §2 Downstream System Orchestration"), 0.95),
    ("REQ-4", "requirement", "Low-code topologies selected at runtime by routing rules", E("p4 §2 Dynamic Routing and Topologies", "p12 §6.1 Routing Rule Mapping"), 0.95),
    ("REQ-5", "requirement", "Independent functions run in parallel with transaction safety", E("p5 §2 Dependency and Parallel Execution", "p12 §6.2 Parallel Execution Enablement"), 0.94),
    ("REQ-6", "requirement", "Patterns, dependencies and topology changed by configuration only", E("p5 §2 Configuration Driven Orchestration Engine"), 0.93),
    ("REQ-7", "requirement", "Logs, dashboards, alerts and replay for orchestration", E("p5 §2 Observability & Monitoring"), 0.92),
    ("REQ-8", "requirement", "Topology validation blocks publication on errors", E("p12 §6.1 Topology Validation"), 0.93),
    ("REQ-9", "requirement", "Support single-phase and two-phase billing", E("p13 §7 Billing Systems"), 0.9),
    ("REQ-10", "requirement", "Partner activation only after items are provisioned", E("p13 §7 Digital & Cloud Partner"), 0.9),
    ("REQ-11", "requirement", "Retry with backoff; replay without reprocessing the order", E("p13 §7 Error Handling & Monitoring"), 0.9),
    ("REQ-12", "requirement", "Orders of 1000+ line items within SLA", E("p19 §12.1 Performance"), 0.75),
    ("ASM-1", "assumption", "Circular-dependency detection is out of scope", E("p12 §6.2 Circular Dependency Detection"), 0.55),
    ("DEC-1", "decision", "Manual Handling pattern is not recommended", E("p3 Fulfillment patterns diagram"), 0.9),
]
# ---- order flow and fulfillment functions
steps = [
    ("FL-CAP", "Order capture (Siebel CRM)", "intake"), ("FL-VAL", "Validate and accept order", "validation"), ("FL-DEC", "Decompose and orchestrate", "decomposition"),
    ("FN-IB", "Initiate Billing (optional)", "orchestration"), ("FN-PROV", "Provisioning", "orchestration"), ("FN-SHIP", "Shipping", "orchestration"),
    ("FN-WFM", "Workforce management (WFMS)", "orchestration"), ("FN-DP", "Digital Partner", "activation"), ("FN-FB", "Fulfill Billing", "completion"),
    ("FL-FALL", "Manage fallout", "exception"), ("FN-MAN", "Manual Handle", "exception"),
]
systems = [("SYS-CRM", "Siebel CRM"), ("SYS-COM", "OSM COM"), ("SYS-SOM", "SOM provisioning"), ("SYS-WOM", "WOM / WFMS"), ("SYS-SHIP", "Shipping platform"),
           ("SYS-BRM", "BRM billing"), ("SYS-DP", "Digital partner (OTT)"), ("SYS-EVT", "Product order event service (Kafka)")]
patterns = {"SS": ("Simple Service", ["FN-PROV", "FN-FB"]), "SP": ("Simple Product", ["FN-PROV", "FN-FB"]), "SHP": ("Shipped Product", ["FN-SHIP", "FN-FB"]),
            "SHS": ("Shipped Service", ["FN-SHIP", "FN-PROV", "FN-FB"]), "SNP": ("Shipped & Provisioned", ["FN-SHIP", "FN-PROV", "FN-FB"]),
            "IS": ("Installation Service", ["FN-WFM"]), "IP": ("Installation Product", ["FN-WFM", "FN-FB"]), "SUB": ("Subscription Service", ["FN-DP", "FN-FB"]),
            "DIG": ("Digital Service", ["FN-DP", "FN-FB"]), "HYB": ("Hybrid Service", ["FN-PROV", "FN-DP", "FN-FB"]), "BO": ("Billing Only", ["FN-FB"]),
            "CLD": ("Cloud Service", ["FN-PROV", "FN-DP", "FN-FB"]), "CMP": ("Composite Service", ["FN-SHIP", "FN-WFM", "FN-PROV", "FN-FB"]), "MAN": ("Manual Handling", ["FN-MAN", "FN-FB"])}
cfs = ["Broadband_Internet_Access_CFS", "Email_CFS", "Internet_Media_CFS", "SIM CFS", "Voice CFS", "Text CFS", "Wireless Data CFS", "Handset CFS",
       "VoIP_Access_CFS", "Web_Conferencing_CFS", "IP_Fax_CFS", "IPTV_CFS"]
cid = lambda c: "CFS-" + re.sub(r"[^A-Za-z0-9]+", "-", c.replace("_CFS", "").replace(" CFS", "")).strip("-").upper()  # noqa: E731
rows = """BroadBand|Broadband PS|SS;BroadBand|Broadband Bandwidth PS|SS;BroadBand|Broadband Modem PS|SNP;BroadBand|Pricing Event Class|BO;BroadBand|Broadband Offer Charge Class|BO;BroadBand|Broadband Router PS|SHP;BroadBand|High-Speed Internet Installation Class|IS;BroadBand|Firewall PS|SS;BroadBand|Email Service PS|SS;BroadBand|Internet Media PS|SS;Mobile|Voice PS|SS;Mobile|Voice Talktime PS|SP;Mobile|Voice Roaming PS|SP;Mobile|VoIP PS|SS;Mobile|VoIP Offer Charge Class|BO;Mobile|VoIP Pricing Event Billing Validation Class|BO;Mobile|VoIP Adaptor PS|SNP;Mobile|VoIP Phone PS|SP;Mobile|Wireless Data PS|SS;Mobile|Wireless Data Bandwidth PS|SS;Mobile|Wireless Mustang Handset PS|SHP;Mobile|Wireless Accessory PS|SHP;Mobile|Wireless Data CPE PS|SP;Mobile|Text PS|SS;Mobile|Text Features PS|SS;Mobile|Internet Media PS|SP;Mobile|Data Roaming PS|SP;Mobile|Digital TV PS|SHP;Mobile|SIM Card PS|SNP;Mobile|Offer Discount PS|BO;Mobile|Bundled Offering PS|BO;Mobile|TBO Discount PS|BO;Mobile|Allowance Sharing PS|BO;Home Phone|VoIP PS|SS;Home Phone|Value Added Features PS|SP;Home Phone|VoIP Voicemail PS|SS;Home Phone|VoIP Visual Voicemail PS|SS;Home Phone|VoIP Fax Service PS|SS;Home Phone|Special Rating PS|BO;Home Phone|Web Conferencing PS|SS;Home Phone|VoIP Soft Phone PS|SHP;Home Phone|VoIP Adaptor PS|SNP;Home Phone|VoIP Phone PS|SNP;Home Phone|Allowance Sharing PS|BO;Home Phone|Offer Discount PS|BO;Home Phone|TBO Discount PS|BO;Digital TV|Digital TV Installation PS|SS;Digital TV|Digital TV STB PS|SNP;Digital TV|Digital TV Sports PS|SP;Digital TV|Digital TV PS|SS;Digital TV|Digital TV Music PS|SHP;Digital TV|Digital TV channels PS?|SHP;Digital TV|Pricing Event Class|BO;OTT|Digital TV PS|SUB"""
lob_sec = {"BroadBand": "p10 §5 BroadBand rows", "Mobile": "p11 §5 Mobile rows", "Home Phone": "p11 §5 Home Phone rows", "Digital TV": "p11 §5 Digital TV and OTT rows", "OTT": "p11 §5 Digital TV and OTT rows"}
ps_cfs = {"Broadband PS": "Broadband_Internet_Access_CFS", "Broadband Bandwidth PS": "Broadband_Internet_Access_CFS", "Broadband Modem PS": "Broadband_Internet_Access_CFS",
          "Broadband Router PS": "Broadband_Internet_Access_CFS", "Firewall PS": "Broadband_Internet_Access_CFS", "Email Service PS": "Email_CFS", "Internet Media PS": "Internet_Media_CFS",
          "Voice PS": "Voice CFS", "Voice Talktime PS": "Voice CFS", "Voice Roaming PS": "Voice CFS", "Wireless Data PS": "Wireless Data CFS", "Wireless Data Bandwidth PS": "Wireless Data CFS",
          "Data Roaming PS": "Wireless Data CFS", "SIM Card PS": "SIM CFS", "Text PS": "Text CFS", "Text Features PS": "Text CFS", "Text Roaming PS": "Text CFS",
          "Wireless Mustang Handset PS": "Handset CFS", "Wireless Vola Handset PS": "Handset CFS", "VoIP PS": "VoIP_Access_CFS", "Value Added Features PS": "VoIP_Access_CFS",
          "VoIP Voicemail PS": "VoIP_Access_CFS", "VoIP Visual Voicemail PS": "VoIP_Access_CFS", "VoIP Phone PS": "VoIP_Access_CFS", "VoIP Adaptor PS": "VoIP_Access_CFS",
          "VoIP Soft Phone PS": "VoIP_Access_CFS", "Web Conferencing PS": "Web_Conferencing_CFS", "VoIP Fax Service PS": "IP_Fax_CFS",
          "IPTV PS": "IPTV_CFS", "IPTV STB PS": "IPTV_CFS", "IPTV Music PS": "IPTV_CFS", "IPTV Local PS": "IPTV_CFS", "IPTV Sports PS": "IPTV_CFS"}
extra_cfs = [("VoIP Phone PS", "IP_Fax_CFS"), ("VoIP Adaptor PS", "IP_Fax_CFS")]

ps_ev, ps_fp = {}, []
for r in rows.split(";"):
    lob, ps, fp = r.split("|")
    ps_ev.setdefault(ps, set()).add(lob_sec[lob]); ps_fp.append((ps, fp, lob))
for ps in ps_cfs:
    if ps not in ps_ev:
        ps_ev[ps] = {"p17 §9.4 IPTV mapping"} if ps.startswith("IPTV") else {"p15 §9.2 Specs only in CFS mapping"}

node_items = [{"id": i, "type": t, "label": l, "ev": ev, "confidence": c, "rationale": "Stated in the business requirement baseline." if t == "requirement" else ""} for i, t, l, ev, c in items]
node_items += [{"id": i, "type": "fulfillment_step", "label": l, "stage": st, "ev": E("p4 Order decomposition swimlane") if i.startswith("FL") or i == "FN-IB" else E("p9 §4.1 Predefined Orchestration Functions"), "confidence": 0.9} for i, l, st in steps]
node_items += [{"id": i, "type": "system", "label": l, "ev": E("p4 Order decomposition swimlane") if i != "SYS-EVT" else E("p12 §6.3 ProductOrder Event Service"), "confidence": 0.85} for i, l in systems]
node_items += [{"id": f"FP-{k}", "type": "fulfillment_pattern", "label": v[0], "ev": E("p10 §4.3 Fulfillment Pattern Sequences", "p3 Fulfillment patterns diagram"), "confidence": 0.93} for k, v in patterns.items()]
node_items += [{"id": cid(c), "type": "cfs", "label": c, "ev": E("p13 §8 CFS Data Model"), "confidence": 0.95} for c in cfs]
node_items += [{"id": slug(ps), "type": "product_spec", "label": ps, "ev": [f"S1#{l}" for l in sorted(ev)], "confidence": 0.6 if "?" in ps else 0.9} for ps, ev in ps_ev.items()]

edges = [{"from": "FL-CAP", "to": "FL-VAL", "type": "next"}, {"from": "FL-VAL", "to": "FL-DEC", "type": "next"}, {"from": "FL-DEC", "to": "FN-IB", "type": "next"},
         {"from": "FN-DP", "to": "FN-FB", "type": "next"}, {"from": "FL-DEC", "to": "FL-FALL", "type": "on failure"}]
edges += [{"from": f, "to": "FL-DEC", "type": "follows"} for f in []]
edges += [{"from": a, "to": b, "type": t} for a, b, t in [("FL-CAP", "SYS-CRM", "fulfilled by"), ("FL-VAL", "SYS-COM", "fulfilled by"), ("FL-DEC", "SYS-COM", "fulfilled by"),
          ("FN-PROV", "SYS-SOM", "fulfilled by (TMF 641)"), ("FN-WFM", "SYS-WOM", "fulfilled by (TMF 697)"), ("FN-SHIP", "SYS-SHIP", "fulfilled by (TMF 700)"),
          ("FN-DP", "SYS-DP", "fulfilled by (TMF 622/REST)"), ("FN-IB", "SYS-BRM", "fulfilled by (TMF 637)"), ("FN-FB", "SYS-BRM", "fulfilled by (TMF 637)"),
          ("FL-DEC", "SYS-EVT", "publishes events")]]
for k, (_, seq) in patterns.items():
    edges += [{"from": f"FP-{k}", "to": s, "type": f"step {i + 1}"} for i, s in enumerate(seq)]
edges += [{"from": slug(ps), "to": f"FP-{fp}", "type": f"uses pattern ({lob})"} for ps, fp, lob in ps_fp]
edges += [{"from": slug(ps), "to": cid(c), "type": "maps to"} for ps, c in list(ps_cfs.items()) + extra_cfs]
edges += [{"from": "REQ-10", "to": "FN-DP", "type": "constrains"}, {"from": "REQ-9", "to": "FN-IB", "type": "constrains"}, {"from": "REQ-5", "to": "FL-DEC", "type": "constrains"},
          {"from": "DEC-1", "to": "FP-MAN", "type": "governs"}, {"from": "REQ-1", "to": "FP-SS", "type": "constrains"}]

P = slug
OWN = {"cat": "Product catalog owner", "arch": "Solution architect", "bill": "Billing lead", "int": "Integration lead", "tv": "Digital TV product owner"}
findings = [
    dict(id="FD-1", title="Broadband technology default is not an allowed value", category="Conflict", severity="high", blocks="plan", owner=OWN["cat"],
         explanation="The Broadband Bandwidth PS defaults Access Technology to FIBER, but the CFS only allows Default, DSL, CABLE, FIBRE or VDSL and defaults to Default. Publishing would fail or silently pick the wrong value.",
         question="What is the correct default access technology, and is the value spelled FIBRE or FIBER?", sample="Use FIBRE (the CFS spelling) and make it the default for new broadband orders.",
         ev=E("p14 §9.1 Broadband Bandwidth PS", "p13 §8 Broadband_Internet_Access_CFS"), affects=[P("Broadband Bandwidth PS"), cid("Broadband_Internet_Access_CFS")]),
    dict(id="FD-2", title="Broadband speed defaults and values disagree with the CFS", category="Conflict", severity="high", blocks="plan", owner=OWN["cat"],
         explanation="Upload speed defaults to 50Mbps in the mapping but 2048Kbps in the CFS; download defaults to 50Mbps versus 15Mbps; 150Mbps is offered but is not in the CFS value list.",
         question="Which defaults and speed values are correct for broadband orders?", sample="Use the mapping values (50Mbps up and down) and add 150Mbps to the CFS list.",
         ev=E("p14 §9.1 Broadband Bandwidth PS", "p13 §8 Broadband_Internet_Access_CFS"), affects=[P("Broadband Bandwidth PS"), cid("Broadband_Internet_Access_CFS")]),
    dict(id="FD-3", title="Shared product specs use different patterns by line of business", category="Ambiguity", severity="high", blocks="plan", owner=OWN["arch"],
         explanation="VoIP Phone PS is Simple Product in Mobile but Shipped & Provisioned in Home Phone; Internet Media PS is Simple Service or Simple Product; Digital TV PS is Shipped Product, Simple Service or Subscription Service. Routing cannot choose a pattern without a rule.",
         question="Should these be split into separate specs per line of business, or should routing pick the pattern by line of business?", sample="Route by line of business: add LOB as a routing key and keep one spec per product.",
         ev=E("p10 §5 PS to Fulfillment Pattern Mapping", "p11 §5 Mobile rows", "p11 §5 Home Phone rows", "p11 §5 Digital TV and OTT rows"),
         affects=[P("VoIP Phone PS"), P("Internet Media PS"), P("Digital TV PS"), "FP-SP", "FP-SNP", "FP-SUB"]),
    dict(id="FD-4", title="Broadband Router PS has two different patterns", category="Conflict", severity="medium", blocks="plan", owner=OWN["cat"],
         explanation="The pattern table says Shipped Product (ship, then bill) but the CFS mapping says Shipped & Provisioned (ship, provision, then bill). One skips provisioning.",
         question="Is the router provisioned after shipping?", sample="Yes: use Shipped & Provisioned, like the modem.",
         ev=E("p10 §5 BroadBand rows", "p14 §9.1 Broadband Router PS"), affects=[P("Broadband Router PS"), "FP-SHP", "FP-SNP"]),
    dict(id="FD-5", title="Four pairs of patterns have identical task sequences", category="Ambiguity", severity="medium", blocks="plan", owner=OWN["arch"],
         explanation="Simple Service and Simple Product, Shipped Service and Shipped & Provisioned, Subscription and Digital Service, Hybrid and Cloud Service run the same steps. The document asks to lock pattern IDs first, so each pair needs a distinguishing rule or a merge.",
         question="Do these pairs differ (for example in granularity or billing phase), or should they be merged?", sample="Keep them separate; they differ by decomposition granularity, recorded in the capability cartridge.",
         ev=E("p10 §4.3 Fulfillment Pattern Sequences", "p3 Fulfillment patterns diagram"), affects=["FP-SS", "FP-SP", "FP-SHS", "FP-SNP", "FP-SUB", "FP-DIG", "FP-HYB", "FP-CLD"]),
    dict(id="FD-6", title="Installation patterns are used inconsistently", category="Ambiguity", severity="medium", blocks="handoff", owner=OWN["arch"],
         explanation="Installation Service has no billing step, and Digital TV Installation PS uses Simple Service (provisioning) instead of an installation pattern.",
         question="Should installation always bill, and which pattern should Digital TV installation use?", sample="Installation Service bills on completion; Digital TV installation uses Installation Product.",
         ev=E("p3 Fulfillment patterns diagram", "p11 §5 Digital TV and OTT rows"), affects=["FP-IS", P("Digital TV Installation PS")]),
    dict(id="FD-7", title="Digital TV content packs are mapped as shipped products", category="Conflict", severity="medium", blocks="handoff", owner=OWN["tv"],
         explanation="Digital TV Music PS and 'Digital TV channels PS?' use Shipped Product, but they are content entitlements, and the second name still carries a question mark.",
         question="Which pattern do music and channel packs use, and what is the final name of the channels spec?", sample="Simple Service (entitlement provisioning); rename to Digital TV Channels PS.",
         ev=E("p11 §5 Digital TV and OTT rows"), affects=[P("Digital TV Music PS"), P("Digital TV channels PS?")]),
    dict(id="FD-8", title="Digital TV and IPTV spec names don't match", category="Ambiguity", severity="medium", blocks="handoff", owner=OWN["tv"],
         explanation="The pattern table and definitions use Digital TV ... PS, while the CFS mapping and Supremo offer use IPTV ... PS; IPTV Bundle PS has no definition and Digital TV Bundle PS has no attributes.",
         question="Which names are final, and which bundle spec does the Supremo offer use?", sample="Use the IPTV names everywhere; IPTV Bundle PS replaces Digital TV Bundle PS.",
         ev=E("p17 §9.4 IPTV mapping", "p17 §10.1 Digital TV Bundle PS", "p18 §10.2 Supremo TV Offer"), affects=[P("IPTV PS"), P("IPTV STB PS"), P("Digital TV STB PS"), P("Digital TV PS")]),
    dict(id="FD-9", title="Specs mapped to a CFS have no fulfillment pattern", category="Incomplete mapping", severity="medium", blocks="handoff", owner=OWN["cat"],
         explanation="Wireless Vola Handset PS, Text Roaming PS and the IPTV ... PS specs appear in the CFS mapping but not in the pattern table, so routing has no pattern for them.",
         question="Which pattern does each of these specs use?", sample="Vola Handset: Shipped & Provisioned; Text Roaming: Simple Product; IPTV specs: Simple Service.",
         ev=E("p15 §9.2 Specs only in CFS mapping", "p17 §9.4 IPTV mapping"), affects=[P("Wireless Vola Handset PS"), P("Text Roaming PS"), P("IPTV Music PS"), P("IPTV Local PS"), P("IPTV Sports PS")]),
    dict(id="FD-10", title="Partial and NA mappings need confirming", category="Incomplete mapping", severity="medium", blocks="handoff", owner=OWN["cat"],
         explanation="VoIP Soft Phone and VoIP Fax Service have a pattern but no attributes; Digital TV PS has no CFS mapping. The document asks to confirm whether they are intentionally non-CFS.",
         question="Are these intentionally non-CFS, or are attributes missing?", sample="Soft Phone and Fax need attributes; Digital TV PS is intentionally non-CFS (IPTV specs carry it).",
         ev=E("p18 §11 Backlog"), affects=[P("VoIP Soft Phone PS"), P("VoIP Fax Service PS"), P("Digital TV PS")]),
    dict(id="FD-11", title="VoIP phone and adaptor also mapped to the fax CFS", category="Conflict", severity="medium", blocks="handoff", owner=OWN["cat"],
         explanation="VoIP Phone PS and VoIP Adaptor PS map to both VoIP_Access_CFS and IP_Fax_CFS, which would create fax service instances for every VoIP phone.",
         question="Should VoIP phones and adaptors create IP fax services?", sample="No: remove the IP_Fax_CFS rows; only VoIP Fax Service PS maps to IP_Fax_CFS.",
         ev=E("p16 §9.3 Mapping defaults"), affects=[P("VoIP Phone PS"), P("VoIP Adaptor PS"), cid("IP_Fax_CFS")]),
    dict(id="FD-12", title="Five attribute defaults or types disagree with the CFS", category="Conflict", severity="medium", blocks="handoff", owner=OWN["cat"],
         explanation="Email storage case (2gb vs 2Gb); voice technology default (5G vs 5G LTE); web-conferencing accounts (default 5 vs 1, String vs Integer); wireless data quota (String vs Number, default 1 GB vs 0); Text Features maps outgoing texts to the incoming attribute.",
         question="Which side is correct for each of the five?", sample="The CFS model is the master for types and value lists; the product mapping sets defaults; fix the Text Features target.",
         ev=E("p13 §8 Attribute defaults", "p15 §9.2 Mapping defaults", "p16 §9.3 Mapping defaults"),
         affects=[cid("Email_CFS"), cid("Voice CFS"), cid("Web_Conferencing_CFS"), cid("Wireless Data CFS"), P("Text Features PS")]),
    dict(id="FD-13", title="Order acceptance and event generation not delivered", category="Unverified dependency", severity="high", blocks="plan", owner=OWN["int"],
         explanation="The document says order acceptance, acknowledgement and event generation must be completed before this initiative starts, and marks it open.",
         question="When will order acceptance and event generation be available?", sample="Delivered in the previous release; confirm in the target environment.",
         ev=E("p19 §12.2 Order acceptance dependency"), affects=["FL-VAL", "SYS-EVT"]),
    dict(id="FD-14", title="TMF interface contracts not confirmed", category="Unverified dependency", severity="medium", blocks="handoff", owner=OWN["int"],
         explanation="Provisioning (TMF 641), WOM (697), shipping (700), partners (622/REST) and billing (637) are named in the swimlane, but the contracts are not confirmed.",
         question="Are the TMF 637, 641, 697, 700 and 622 contracts agreed with each system owner?", sample="Use the standard TMF specifications; partner calls use REST adapters.",
         ev=E("p19 §12.3 TMF API contracts", "p4 Order decomposition swimlane"), affects=["FN-PROV", "FN-WFM", "FN-SHIP", "FN-DP", "FN-FB"]),
    dict(id="FD-15", title="Trouble-ticket creation path undecided", category="Ambiguity", severity="medium", blocks="handoff", owner=OWN["arch"],
         explanation="Fallout can create a trouble ticket, but the diagram leaves open whether that uses a REST API or the product order event.",
         question="How does fallout create a trouble ticket?", sample="Through the product order event on Kafka; Siebel creates the ticket.",
         ev=E("p12 §6.3 Create Trouble Ticket"), affects=["FL-FALL"]),
    dict(id="FD-16", title="Performance SLA is not defined", category="Missing mandatory information", severity="medium", blocks="handoff", owner=OWN["arch"],
         explanation="Large orders of 1000+ line items must complete 'within defined SLA', but no SLA value is given, so the requirement cannot be tested.",
         question="What is the decomposition and dispatch SLA for a 1000-line order?", sample="Decomposed and dispatched within 60 seconds.",
         ev=E("p19 §12.1 Performance"), affects=["REQ-12"]),
    dict(id="FD-17", title="Circular-dependency detection in or out of scope?", category="Ambiguity", severity="low", blocks="handoff", owner=OWN["arch"],
         explanation="The requirement is struck through in the source but still listed as an open consideration.",
         question="Is circular-dependency detection in scope?", sample="In scope as a publish-time validation in Solution Designer.",
         ev=E("p12 §6.2 Circular Dependency Detection"), affects=["ASM-1"]),
    dict(id="FD-18", title="Launch-to-SCD product sync not in place", category="Unverified dependency", severity="medium", blocks="handoff", owner=OWN["int"],
         explanation="Launch must sync all products to SCD and SCD must define CFS specs and topology; this dependency is open.",
         question="When does the Launch-to-SCD sync go live?", sample="Before the first pattern mapping is published.", ev=E("p19 §12.2 Launch and SCD Integration"), affects=["REQ-1"]),
]
interp = dict(source_id="S1", headline="Orders decompose into parallel provisioning, shipping, field work and partner tasks before billing.",
              subline="Billing mode, fallout handling and the interface contracts still need decisions.",
              steps=[{"label": "Order capture", "sub": "Siebel CRM", "state": "ok"}, {"label": "Validate and accept", "sub": "OSM COM", "state": "ok"},
                     {"label": "Decompose and route", "sub": "Pattern + granularity", "state": "ok"}, {"label": "Parallel tasks", "sub": "Prov · WOM · Ship · Partner", "state": "warn"},
                     {"label": "Fulfill billing", "sub": "BRM, TMF 637", "state": "accent"}],
              fields=[{"key": "Work sequence", "value": "Validate and accept, decompose, run independent tasks in parallel, then fulfill billing.", "state": "ok"},
                      {"key": "Billing mode", "value": "Single-phase by default; Initiate Billing (optional) for two-phase — which products need it is not stated.", "state": "warn"},
                      {"key": "Fallout handling", "value": "Manage Fallout may raise a trouble ticket; REST API or product order event is undecided.", "state": "warn"},
                      {"key": "Interfaces", "value": "TMF 641, 697, 700, 622/REST and 637 named; contracts not confirmed.", "state": "warn"}],
              context="Swimlane on page 4: Siebel CRM, COM OSM, emulator and BRM lanes; order events published through Kafka.")
plan = dict(goal="Prepare the OSM COM cartridge handoff for the consolidated fulfillment orchestration solution.", tasks=[
    {"id": "T1", "title": "Apply answered findings to the mappings", "capability": "scd-preparation", "blockers": ["FD-1", "FD-2", "FD-3", "FD-4", "FD-5", "FD-13"], "detail": "Apply confirmed defaults, LOB routing and pattern IDs."},
    {"id": "T2", "title": "Check mapping inputs against the CFS model", "capability": "scd-validate-inputs", "deps": ["T1"], "blockers": ["FD-12"], "detail": "Value lists, defaults, types and units."},
    {"id": "T3", "title": "Map product specs, patterns and CFS", "capability": "scd-service-modelling", "deps": ["T1"], "blockers": ["FD-8", "FD-9", "FD-10", "FD-11"], "detail": "One pattern per spec and LOB; CFS per spec."},
    {"id": "T4", "title": "Assemble the capability cartridge package", "capability": "scd-package", "deps": ["T2", "T3"], "detail": "Functions, systems, 14 patterns, granularity levels."},
    {"id": "T5", "title": "Build and validate spec.json", "capability": "scd-spec-handoff", "deps": ["T4"], "blockers": ["FD-14", "FD-16"], "detail": "Validate against the cartridge generator schema."}])


async def main():
    async def call(_tool, **a):
        r = (await S.server.call_tool(_tool, a)).structured_content
        print(("OK " if r["ok"] else "NO ") + _tool + ": " + r["message"][:180]); return r
    await call("create_room", name="Consolidated Fulfillment Orchestration", purpose="Consolidated end-to-end fulfillment orchestration: capability cartridges, PS-to-pattern mapping, routing, dependencies and downstream orchestration.", scope=["OSM COM", "OSM SOM", "UIM"])
    await call("register_source", path=PDF, title="Consolidated_Fulfillment_Requirements_Cleaned.pdf", classification="Internal", sections=[{"loc": k, "text": v} for k, v in SEC.items()])
    r = await call("propose_items", items=node_items, edges=edges)
    r = await call("propose_items", findings=findings)
    await call("propose_interpretation", **interp)
    await call("propose_plan", **plan)
    # ---- second source: the Visio file. Same 14 patterns, read from shapes and connectors.
    vs = json.loads((PILOT / "vsdx.json").read_text())
    vsec, page_of = [], {}
    for i, pg in enumerate(vs, 1):
        steps = [t["text"] for k, t in sorted(pg["shapes"].items(), key=lambda kv: float(kv[1]["x"] or 0)) if k.isdigit() and 10 <= int(k) < 30]
        loc = f"Page {i} · {pg['page']}"
        vsec.append({"loc": loc, "text": " -> ".join(steps) + (f" (connectors {', '.join(l[2] for l in pg['links'])})" if pg["links"] else " (single task)")})
        page_of[pg["page"]] = loc
    reg = await call("register_source", path=str(PILOT / "vsdx_in" / "patterns.vsdx"), title="Fulfillment_Patterns.vsdx", classification="Internal", sections=vsec)
    sid = reg["sourceId"]
    name_to_fp = {v[0]: f"FP-{k}" for k, v in patterns.items()}
    name_to_fp["Shipped and Provisioned"] = "FP-SNP"
    for name, loc in page_of.items():
        await call("add_evidence", item_id=name_to_fp[name], refs=[f"{sid}#{loc}"])
    await call("add_evidence", item_id="FD-5", refs=[f"{sid}#{page_of[n]}" for n in ("Simple Service", "Simple Product", "Subscription Service", "Digital Service", "Hybrid Service", "Cloud Service")])
    await call("add_evidence", item_id="FD-6", refs=[f"{sid}#{page_of['Installation Service']}"])
    await call("propose_items", findings=[dict(id="FD-19", title="Pattern names differ between the Visio file and the PDF", category="Ambiguity", severity="low", blocks="handoff", owner=OWN["arch"],
        explanation="The Visio page is named 'Shipped and Provisioned'; the PDF pattern table uses 'Shipped & Provisioned' and the CFS mapping 'Shipped & Provisioned Products'. Pattern IDs must be locked before mapping is published.",
        question="What is the locked name and ID of this pattern?", sample="SHIPPED_AND_PROVISIONED, display name 'Shipped and Provisioned'.",
        ev=[f"{sid}#{page_of['Shipped and Provisioned']}", "S1#p10 §5 BroadBand rows"], affects=["FP-SNP"])])
    room = (await call("get_room"))["room"]
    folder = pathlib.Path((ROOMS / ".active").read_text())
    data = json.loads((folder / "room.json").read_text())
    data["people"] = [{"id": "u-architect", "name": "Solution Architect", "logins": ["architect"], "roles": ["reviewer", "approver"]},
                      {"id": "u-lead", "name": "Technical Lead", "roles": ["technical_lead", "reviewer"]},
                      {"id": "u-release", "name": "Release Authority", "roles": ["release_authority"]}]
    data["room"]["owner"] = "Solution Architect"
    data["portfolio"] = [{"id": data["room"]["id"], "name": data["room"]["name"], "status": room["room"]["status"], "updated": room["room"]["updated"][:10]}]
    data["artifacts"] = [{"name": "Approved specification (spec.json)", "status": "Draft", "summary": "Built from approved items only."},
                         {"name": "Evidence manifest", "status": "Draft", "summary": "Page and section references for every included element."},
                         {"name": "Validation report", "status": "Not run", "summary": "Schema, cross-reference and mandatory-field checks."},
                         {"name": "Generation summary", "status": "Draft", "summary": "Scope, included and excluded items, assumptions, warnings."},
                         {"name": "COM workspace", "status": "Not generated", "summary": "Produced by the cartridge generator from the released bundle."}]
    OUT.write_text(json.dumps(data, indent=2))
    n = data["nodes"]; print("\nnodes", len(n), {t: sum(1 for x in n if x["type"] == t) for t in sorted({x["type"] for x in n})})
    print("edges", len(data["edges"]), "findings", len(data["findings"]), "status", room["room"]["status"], "audit", len(data["audit"]))

asyncio.run(main())
