#!/usr/bin/env python3
"""stations.json の各スポットに、わかる範囲で駐車料金の情報（parking）を付ける。ほかの build_*.py のあとに実行する。

準備: supercharge.info の allSites を JSON で保存し、tools/highway/1_download.py park で osm/park.parquet を作る（要 pyarrow, shapely）
使い方: python3 tools/build_parking.py <allSites.json> <osm/park.parquet>
fee は free=無料、part=一定時間や条件つきで無料、paid=有料。from は情報の出どころ。
"""
import json, re, sys, collections
from pathlib import Path
import pyarrow.parquet as pq, shapely

ROOT = Path(__file__).resolve().parent.parent
stations = json.loads((ROOT / "stations.json").read_text())
sites = json.loads(Path(sys.argv[1]).read_text())
SC = {1: ("free", None), 2: ("part", "施設の利用で一定時間無料"), 3: ("part", "最初の一定時間は無料"), 4: ("part", "混雑時間帯のほかは無料")}
gps = [(s["gps"]["latitude"], s["gps"]["longitude"], s["parkingId"]) for s in sites if s.get("parkingId") in SC and s["address"].get("country") == "Japan"]

lots = []
for r in pq.read_table(sys.argv[2], columns=["class", "source_tags", "geometry"]).to_pylist():
    t = dict(r["source_tags"] or [])
    if r["class"] != "parking" or not t.get("fee") or t.get("access") in ("private", "no"):
        continue
    fee = "free" if t["fee"] in ("no", "無料") else "paid" if t["fee"] == "yes" or re.search(r"\d", t["fee"]) else None
    g = shapely.from_wkb(r["geometry"])
    if fee and g.geom_type in ("Polygon", "MultiPolygon"):
        if t.get("fee:conditional"):
            fee = "part"
        lots.append((g, fee, t.get("charge") or t.get("fee:conditional")))
tree = shapely.STRtree([l[0] for l in lots])


def parking(s):
    c, notes = s["coordinate"], s.get("notes") or []
    for n in notes:  # 充電会社の公式の記載を最優先
        if "駐車料金が必要" in n:
            return {"fee": "paid", "from": "official", **({"detail": m[1].strip()} if (m := re.search(r"[(（](.+)[)）]", n)) else {})}
        if "コインパーキング" in n:
            return {"fee": "part", "from": "official", "detail": n}
    if s["network"] == "supercharger":
        for lat, lng, i in gps:
            if abs(lat - c["latitude"]) < 1e-4 and abs(lng - c["longitude"]) < 1e-4:
                fee, detail = SC[i]
                return {"fee": fee, "from": "sc", **({"detail": detail} if detail else {})}
    if "施設: SA/PA" in notes or re.search(r"[SP]A(上り|下り| ?\(|$)", s["name"]):
        return {"fee": "free", "from": "road"}
    if "施設: 道の駅" in notes or s["name"].startswith("道の駅"):
        return {"fee": "free", "from": "road"}
    if any("おおよその位置" in n for n in notes):
        return None
    p = shapely.Point(c["longitude"], c["latitude"])
    hit = [lots[i] for i in tree.query(p, predicate="within")]
    if hit:
        g, fee, detail = min(hit, key=lambda l: l[0].area)
        return {"fee": fee, "from": "osm", **({"detail": detail} if detail and fee != "free" else {})}
    return None


for s in stations:
    s.pop("parking", None)
    if p := parking(s):
        s["parking"] = p
(ROOT / "stations.json").write_text("[\n" + ",\n".join(json.dumps(s, ensure_ascii=False) for s in stations) + "\n]\n")
print(collections.Counter((s["network"], s.get("parking", {}).get("fee"), s.get("parking", {}).get("from")) for s in stations))
