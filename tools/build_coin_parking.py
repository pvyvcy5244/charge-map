# 関西のコインパーキング（coin_parking.json）を Overture Maps から作る。
# 使い方: build_coin_parking.py park.parquet places.json 出力 住所一覧.csv
#   park.parquet … tools/highway/1_download.py park の出力（OpenStreetMap contributors, ODbL）
#   places.json … Overture places の関西分。1件 = [検索用の名前, 名前, 地域, 住所, 緯度, 経度, 電話, 確からしさ, …]
#   住所一覧.csv … geolonia/japanese-addresses の latest.csv（CC BY 4.0）。タイムズの駐車場がどの市区町村かを決める
import csv, sys, json, re, struct, math, collections, unicodedata
import pyarrow.parquet as pq
inside = lambda y, x: 33.4 < y < 35.8 and 134.25 < x < 136.45
def center(w):  # WKB の点・線・面（最初の輪）の、外接する四角形の中心
    e = '<' if w[0] else '>'; t = struct.unpack(e + 'I', w[1:5])[0] & 255; o = 5
    if t == 1: x, y = struct.unpack(e + '2d', w[5:21]); return y, x
    if t == 6: o += 9
    if t in (3, 6): o += 4
    n = struct.unpack(e + 'I', w[o:o + 4])[0]; v = struct.unpack(e + f'{2 * n}d', w[o + 4:o + 4 + 16 * n])
    return (min(v[1::2]) + max(v[1::2])) / 2, (min(v[::2]) + max(v[::2])) / 2
BRAND = [(r'タイムズ|times|パーク24', 'タイムズ'), (r'リパーク|repark|三井不動産リアルティ', '三井のリパーク'), (r'パラカ|paraca', 'パラカ'), (r'エコロ|ecolo', 'エコロパーク'), (r'ナビパーク', 'ナビパーク'), (r'名鉄協商', '名鉄協商パーキング'), (r'キョウテク', 'キョウテクパーキング'), (r'コンセプト', 'コンセプトパーキング'), (r'gs ?(park|パーク)', 'GSパーク'), (r'd-?parking', 'D-Parking'), (r'one ?park|ワンパーク', 'ワンパーク'), (r'npc', 'NPC24Hパーキング'), (r'p\.?zone', 'P.ZONE'), (r'tomo', 'TOMOパーキング')]
brand = lambda s: next((n for r, n in BRAND if re.search(r, s, re.I)), '')
def yen(s):  # 料金の書き方を日本語にそろえる
    s = unicodedata.normalize('NFKC', s.replace('\\', '¥')).strip()
    if 'kWh' in s or not s: return ''
    s = re.sub(r'¥ ?(\d+)円?', r'\1円', re.sub(r'(\d) ?jpy', r'\1円', s, flags=re.I)); s = re.sub(r'^\d+$', r'\g<0>円', s)
    for a, b in ((r' ?/ ?(1 )?days?', '/1日'), (r' ?/ ?(\d+) ?hours?', r'/\1時間'), (r' ?/ ?hour', '/1時間'), (r' ?/ ?(\d+) ?min(ute)?s?\.?', r'/\1分'), (r', free out of season', '（時期により無料）'), (r'(\d)h\b', r'\1時間'), (r' ?[;,] ?', '、')): s = re.sub(a, b, s, flags=re.I)
    return s
def hours(s):
    if s in ('24/7', '00:00-24:00'): return '24時間'
    m = re.fullmatch(r'(?:Mo-Su |Mo-Su,PH )?(\d\d:\d\d)-(\d\d:\d\d)', s); return f'{m[1]}〜{m[2]}' if m else ''
out = []
for r in pq.read_table(sys.argv[1]).to_pylist():
    y, x = center(r['geometry'])
    if not inside(y, x): continue
    t = dict(r['source_tags'] or []); who = unicodedata.normalize('NFKC', t.get('brand:ja') or t.get('brand') or t.get('operator') or ''); b = brand(who)
    fee = t.get('fee', '')
    if t.get('access', 'yes') not in ('yes', 'permissive', 'unknown', 'destination'): continue
    if re.search('月極|monthly|予約|自転車|バイク', ' '.join(t.values()), re.I) or fee == 'no' or not (fee or b): continue
    price = t.get('charge') or (fee if re.search(r'\d.*(円|¥|\\)|[¥\\]', fee) else '')
    cap = t.get('capacity', '')
    out.append([b or who[:24], round(y, 5), round(x, 5), int(cap) if cap.isdigit() and int(cap) > 1 else 0, hours(t.get('opening_hours', '')), yen(price), t.get('maxheight', '')])
grid = collections.defaultdict(list)
far = lambda a, y, x: math.hypot((a[1] - y) * 111000, (a[2] - x) * 91000)
near = lambda y, x, m: min((a for i in (-1, 0, 1) for j in (-1, 0, 1) for a in grid[round(y * 1000) + i, round(x * 1000) + j] if far(a, y, x) < m), key=lambda a: far(a, y, x), default=None)
put = lambda a: grid[round(a[1] * 1000), round(a[2] * 1000)].append(a)
print('OSM', len(out)); keep = []
for a in out:  # 同じ駐車場が二重にあるものは1つにする
    if not near(a[1], a[2], 12): keep.append(a); put(a)
print('重なりを除く', len(keep))
COIN = r'^(天然)?(タイムズ(?!スクエア|スパ|カー|プレイス)|times ?\d|三井のリパーク|リパーク|パラカ|エコロパーク|ナビパーク|コインパ|coin ?park|gsパーク|キョウテク|コンセプト ?.*パーキング|トラストパーク|パークステーション|ザ・?パーク[ 　]?\S|tomoパーキング|名鉄協商|d-?parking|p\.?zone)'
for p in json.load(open(sys.argv[2])):
    n = unicodedata.normalize('NFKC', p[1]).strip(); y, x = p[4], p[5]
    if not inside(y, x) or p[7] < .6 or not re.search(COIN, n, re.I) or re.search('自転車|バイク|駐輪|月極|本社|株式会社|事務所|支店|カーシェア|レンタ|洗車|マッサージ|歯科|カフェ|店 .*店', n): continue
    a = near(y, x, 45)
    if a:
        if len(n) > len(a[0]) and (not a[0] or brand(n) == a[0]): a[0] = n
    else: a = [n, round(y, 5), round(x, 5), 0, '', '', '']; keep.append(a); put(a)
# タイムズには市区町村の番号を付ける（公式サイトの、その市・区のページを開くため）。近い町5つの多数決
towns = collections.defaultdict(list)
for r in csv.DictReader(open(sys.argv[4], encoding='utf8')):
    if r['緯度'] and inside(float(r['緯度']), float(r['経度'])): towns[round(float(r['緯度']) * 50), round(float(r['経度']) * 50)].append(('', float(r['緯度']), float(r['経度']), r['市区町村コード'], r['市区町村名']))
for a in keep:
    if not re.match('タイムズ|times', a[0], re.I): continue
    c = [t for i in range(-2, 3) for j in range(-2, 3) for t in towns[round(a[1] * 50) + i, round(a[2] * 50) + j]]
    c.sort(key=lambda t: far(a, t[1], t[2])); a.append(collections.Counter(t[3] for t in c[:5]).most_common(1)[0][0] if c else '')
for a in keep:
    while a and a[-1] in ('', 0) and len(a) > 3: a.pop()
keep.sort(key=lambda a: (-a[1], a[2]))
open(sys.argv[3], 'w').write('[\n' + ',\n'.join(json.dumps(a, ensure_ascii=False, separators=(',', ':')) for a in keep) + '\n]\n')
print('合計', len(keep), '名前あり', sum(bool(a[0]) for a in keep), collections.Counter(a[0][:8] for a in keep).most_common(25))
