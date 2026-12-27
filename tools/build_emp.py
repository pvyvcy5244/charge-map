#!/usr/bin/env python3
"""e-Mobility Power の「充電スポット一覧」から、50kW以上のCHAdeMOを stations.json に入れる。

出典: 株式会社e-Mobility Power ウェブサイト
      https://www.evcharger.e-mobipower.co.jp/ia-eweb/em/charger_spot_list/
      （利用規約は同ページに掲載。出典の明記と、提供先への規約の周知が必要）
使い方: python3 tools/build_emp.py [取得したHTMLを置くフォルダー]
  フォルダーに保存済みのページは取得し直さない。最新にするときは空のフォルダーを使う。

一覧に緯度経度はないので、国土地理院の住所検索で求める。町名までしか分からない場所などは、
tools/positions.json の座標を優先する（[緯度, 経度]、おおよその位置なら末尾に 1）。
"""
import hashlib, html, json, re, sys, tempfile, time, unicodedata
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent
PREFS = {"25": "滋賀県", "26": "京都府", "27": "大阪府", "28": "兵庫県", "29": "奈良県", "30": "和歌山県"}
LIST = "https://www.evcharger.e-mobipower.co.jp/ia-eweb/em/charger_spot_list/?"
GSI = "https://msearch.gsi.go.jp/address-search/AddressSearch?q="
MIN_KW = 50


def get(url):
    for wait in (2, 5, 0):
        try:
            with urlopen(Request(url, headers={"User-Agent": "charge-map"}), timeout=60) as r:
                return r.read().decode("utf-8")
        except OSError:
            if not wait:
                raise
            time.sleep(wait)


def text(s):
    s = unicodedata.normalize("NFKC", html.unescape(re.sub(r"<[^>]+>", "", s)))
    return re.sub(r"\s+", " ", s).strip()


def pages(code, folder):
    page = 1
    while True:
        f = folder / f"{code}-{page}.html"
        if not f.exists():
            f.write_text(get(LIST + urlencode({"state__state_code": code, "charger__charger_standard": 1,
                                               "cap_of_out": MIN_KW, "check_qc_contained": "on", "page": page})))
            time.sleep(1)  # 相手のサーバーに負荷をかけない
        body = f.read_text()
        yield body, date.fromtimestamp(f.stat().st_mtime)
        m = re.search(r"～(\d+)件目\s*\(\s*(\d+)件中", body)
        if not m:
            sys.exit(f"{f}: 件数を読み取れません。ページの形式が変わった可能性があります")
        if int(m[1]) >= int(m[2]):
            return
        page += 1


def spots(body):
    for box in body.split('<div class="recordbox">')[1:]:
        plain = html.unescape(box)
        field = lambda k: text((re.search(rf"【{k}\s*】([^<]*)<", plain) or ["", ""])[1])
        quick = box.split("■急速充電器", 1)[-1].split("■普通充電器")[0]
        plugs, hours, metered = [], [], False
        for k, v in re.findall(r"<th>(.*?)</th>\s*<td>(.*?)</td>", quick, re.S):
            k, v = text(k), text(v)
            if k == "稼働時間":
                hours.append(v)
            elif k == "従量制課金区分":
                metered |= v == "従量制課金対応"
            elif k == "出力容量":
                plugs.append([float(v.removesuffix("kW")), ""])
            elif k == "充電規格":
                plugs[-1][1] = v
        yield {"name": text(re.search(r"<b>(.*?)</b>", box, re.S)[1]), "address": field("所在地"), "category": field("施設カテゴリー"),
               "kw": [kw for kw, kind in plugs if kind == "CHAdeMO" and kw >= MIN_KW], "hours": hours, "metered": metered}


def locate(address):
    found = json.loads(get(GSI + quote(address)))
    return [round(v, 6) for v in reversed(found[0]["geometry"]["coordinates"])] if found else None


def main():
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp())
    folder.mkdir(parents=True, exist_ok=True)
    merged, seen = {}, None
    for code in PREFS:
        for body, day in pages(code, folder):
            seen = min(seen or day, day)
            for s in spots(body):
                if not s["kw"]:
                    continue
                key = s["name"] + "|" + s["address"]
                if key in merged:  # 同じ施設が充電器ごとに分かれている
                    for k in ("kw", "hours"):
                        merged[key][k] += s[k]
                    merged[key]["metered"] |= s["metered"]
                else:
                    merged[key] = s

    known = json.loads((ROOT / "tools/positions.json").read_text())
    todo = [k for k in merged if k not in known]
    with ThreadPoolExecutor(4) as pool:
        found = dict(zip(todo, pool.map(lambda k: locate(merged[k]["address"]), todo)))

    places, missing = {}, []
    for key, s in merged.items():
        pos = known.get(key) or found.get(key)
        if not pos:
            missing.append(key)
        elif same := places.get((s["name"], *pos[:2])):  # 住所の書き方だけが違う同じ施設
            same["kw"] += s["kw"]
            same["hours"] += s["hours"]
            same["metered"] |= s["metered"]
        else:
            places[(s["name"], *pos[:2])] = {**s, "key": key, "pos": pos}

    added = []
    for s in places.values():
        key, pos = s["key"], s["pos"]
        kws = Counter(round(kw) for kw in s["kw"])
        notes = ["施設: " + s["category"]] if s["category"] != "その他" else []
        if len(kws) > 1:
            notes.append("内訳: " + "、".join(f"{kw}kW × {n}" for kw, n in sorted(kws.items(), reverse=True)))
        if s["metered"]:
            notes.append("従量制（kWh）課金に対応")
        if len(pos) > 2:
            notes.append("ピンはおおよその位置です。住所で確認してください")
        notes.append(f"出典: 株式会社e-Mobility Power ウェブサイト（{seen:%Y/%m/%d} 取得）")
        hours = list(dict.fromkeys(h for h in s["hours"] if h not in ("", "-")))
        added.append({"id": "emp-" + hashlib.sha1(key.encode()).hexdigest()[:10], "network": "chademo", "name": s["name"],
                      "address": s["address"], "coordinate": {"latitude": pos[0], "longitude": pos[1]}, "powerKW": max(kws),
                      "stalls": sum(kws.values()), "connectors": ["CHAdeMO"], **({"hours": " / ".join(hours)} if hours else {}), "notes": notes})

    path = ROOT / "stations.json"
    # この一覧で扱う府県は、Open Charge Map 由来のものと重複させない
    keep = [s for s in json.loads(path.read_text()) if not s["id"].startswith("emp-")
            and not (s["id"].startswith("ocm-") and s["address"].startswith(tuple(PREFS.values())))]
    path.write_text("[\n" + ",\n".join(json.dumps(s, ensure_ascii=False) for s in keep + added) + "\n]\n")
    print(f"e-Mobility Power {len(added)}件", dict(Counter(re.match(r"..府|..県|...県", a["address"])[0] for a in added)))
    if missing:
        print("座標が分からず載せていないもの:", missing)


main()
