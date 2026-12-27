#!/usr/bin/env python3
"""Open Charge Map の公開データから、出力50kW以上のCHAdeMOを stations.json に入れる。

関西は tools/build_emp.py の公式データを使うので、ここでは入れない。
準備: git clone --depth 1 https://github.com/openchargemap/ocm-export
使い方: python3 tools/build_chademo.py <ocm-export のフォルダー>
"""
import json, re, sys
from math import cos, hypot, radians
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1]) / "data"
SINCE = "2024"  # これより前にしか確認されていない情報は、撤去の恐れがあるため載せない
OCM_CONTRIBUTORS = 1  # CC BY 4.0 で配布されているデータだけを使う
CHADEMO = 2

ref = json.loads((SRC / "referencedata.json").read_text())
types = {t["ID"]: t["Title"] for t in ref["ConnectionTypes"]}
operators = {o["ID"]: re.sub(r"\s*\(JP\)$", "", o["Title"]) for o in ref["Operators"] if o["ID"] > 1}
operational = {t["ID"] for t in ref["StatusTypes"] if t.get("IsOperational")}
stations = [s for s in json.loads((ROOT / "stations.json").read_text()) if not s["id"].startswith("ocm-")]
EMP = ("滋賀県", "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県")
flash = [s["coordinate"] for s in stations if s["network"] == "flash"]


def is_flash(lat, lng):
    return any(hypot(lat - f["latitude"], (lng - f["longitude"]) * cos(radians(lat))) * 111_000 < 150 for f in flash)


def convert(p):
    plugs = [c for c in p.get("Connections") or [] if c.get("ConnectionTypeID") == CHADEMO and (c.get("PowerKW") or 0) >= 50]
    a, checked = p["AddressInfo"], (p.get("DateLastVerified") or "")[:10]
    if (not plugs or p.get("DataProviderID") != OCM_CONTRIBUTORS or checked < SINCE or p.get("StatusTypeID") not in operational
            or is_flash(a["Latitude"], a["Longitude"])):
        return None
    clean = lambda k: (a.get(k) or "").strip()
    name, lines = clean("Title"), [clean("AddressLine1"), clean("AddressLine2")]
    if re.search(r"充電スタンド$|ビジター", name) and lines[0]:  # 題名が施設名でないもの
        name, lines = lines[0], lines[1:]
    notes = [f"{checked.replace('-', '/')} に確認された情報です"]
    if p.get("OperatorID") in operators:
        notes.insert(0, "運営: " + operators[p["OperatorID"]])
    if cost := (p.get("UsageCost") or "").strip():
        notes.insert(1, "支払い: " + cost)
    s = {"id": f"ocm-{p['ID']}", "network": "chademo", "name": name,
         "address": "".join([clean("StateOrProvince"), clean("Town"), *lines]),
         "coordinate": {"latitude": round(a["Latitude"], 6), "longitude": round(a["Longitude"], 6)},
         "powerKW": round(max(c["PowerKW"] for c in plugs)),
         "connectors": sorted({types.get(c["ConnectionTypeID"], "").replace("NACS / Tesla Supercharger", "NACS")
                               for c in p["Connections"]} - {"", "Unknown"}), "notes": notes}
    if all(c.get("Quantity") for c in plugs):
        s["stalls"] = sum(c["Quantity"] for c in plugs)
    return s


added = [s for f in sorted((SRC / "JP").glob("*.json")) if (s := convert(json.loads(f.read_text()))) and not s["address"].startswith(EMP)]
(ROOT / "stations.json").write_text("[\n" + ",\n".join(json.dumps(s, ensure_ascii=False) for s in stations + added) + "\n]\n")
print(f"CHAdeMO {len(added)}件")
