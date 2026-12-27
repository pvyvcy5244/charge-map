// 高速料金の目安（ETC・普通車・割引なし、税込）。各社の公開資料の計算式と料金表に基づく。
//   NEXCO: 24.6円/km（大都市近郊 29.52円/km）＋150円、100km超25%引・200km超30%引
//   阪神高速: 29.52円/km＋250円、300〜1,950円　首都高: 32.472円/km＋150円、300〜2,130円（2026年10月改定）
//   本四高速: 24.6円/km＋150円に、橋を渡る分を加算（公式料金表と区間距離から算出）
const yen = v => Math.round(v * 1.1 / 10) * 10;
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const flat = (a, b, r = Math.PI / 180) => Math.hypot(a[1] - b[1], (a[0] - b[0]) * Math.cos(a[1] * r)) * 111.2;
const TOLL = {
  hanshin: ['阪神高速', t => clamp(yen(t.km * 29.52 + 250), 300, 1950)],
  shuto: ['首都高', t => clamp(yen(t.km * 32.472 + 150), 300, 2130)],
  kinki: ['近畿道・阪和道', t => Math.min(yen(t.km * 29.52 + 150), t.names.has('阪和自動車道') ? 1040 : 760)],
  shinmei: ['第二神明', t => clamp(yen(t.km * 24.6), 110, 480)],
  hanna: ['第二阪奈', t => clamp(Math.round((130 + 45 * t.km) / 10) * 10, 260, 710)],
  honshi: ['本四高速', t => yen(t.km * 24.6 + 150 + t.bridge)],
  nexco: ['NEXCO', t => { // 逓減は走行距離に応じて全体の単価にかける
    const d = t.km, cut = Math.min(d, 100) + clamp(d - 100, 0, 100) * .75 + Math.max(0, d - 200) * .7;
    return yen((t.km * 24.6 + t.city * 4.92) * cut / d + 150);
  }],
};
// 橋の加算額（税抜）: [道路名, 渡ったとみなす緯度, 円]
const BRIDGES = [['神戸淡路鳴門', 34.617, 399], ['神戸淡路鳴門', 34.238, 300], ['瀬戸中央', 34.42, 540], ['瀬戸中央', 34.365, 490]];
const operator = (name, at) => {
  if (/阪神高速/.test(name)) return 'hanshin';
  if (/首都高/.test(name)) return 'shuto';
  if (/第二神明/.test(name)) return 'shinmei';
  if (/第二阪奈/.test(name)) return 'hanna';
  if (/神戸淡路鳴門|瀬戸中央|西瀬戸/.test(name)) return 'honshi';
  // 料金を計算できない道路（独自の料金）
  if (/名古屋高速|都市高速|広島高速|仙台.*道路|播但|アクアライン|東京湾横断|空港連絡橋|スカイライン|ターンパイク|ドライブウェイ|トンネル有料|有料道路/.test(name)) return 'other';
  if (/近畿自動車道|Kinki Expressway/.test(name) || (/阪和自動車道/.test(name) && at[1] > 34.455)) return 'kinki';
  if (/自動車道|高速道路|第二京阪|第三京浜|京滋バイパス|横浜新道|横浜横須賀|小田原厚木|南阪奈|堺泉北|京葉道路|(^|\|)(E\d+A?|C[2-4])(\||$)/.test(name)) return 'nexco';
  return null;
};
const company = op => op === 'kinki' ? 'NEXCO' : TOLL[op][0]; // 近畿道・阪和道もNEXCOの道路
// company と違う会社の区間を、およそ2kmごとに1点ずつ拾う（会社をそろえた経路を探すとき、避ける地点にする）
function otherCompanies(edges, line, keep) {
  const found = []; let run = 9;
  for (const e of edges) {
    const mid = line[Math.floor((e.begin_shape_index + e.end_shape_index) / 2)], op = e.toll && operator((e.names || []).join('|'), mid);
    if (!op || (op !== 'other' && company(op) === keep)) continue;
    if ((run += e.length) > 2) { found.push({ lon: mid[0], lat: mid[1] }); run = 0; }
  }
  const step = Math.max(1, found.length / 16);
  return found.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step));
}
const inCity = p => flat(p, [139.767, 35.681]) < 48 || flat(p, [135.5, 34.7]) < 35;

// edges: Valhalla trace_attributes の edges、line: [経度, 緯度] の列
function tollOf(edges, line) {
  const trips = [], other = new Map(); let trip = null, gap = 0, unknown = 0, rest = false, left = false;
  for (const e of edges) {
    if (!e.toll) { gap += e.length; if (e.road_class === 'service_other') rest = true; else if (e.road_class !== 'motorway') left = true; continue; }
    if (gap > .5 && !(rest && !left)) trip = null; // SA・PAの中を通っただけなら、高速を降りていないので続きとして数える
    gap = 0; rest = left = false;
    const names = e.names || [], text = names.join('|'), a = line[e.begin_shape_index], b = line[e.end_shape_index];
    let op = operator(text, a);
    if (!op) { // 出入口などの名前のない区間は、直前の道路に含める
      if (trip) op = trip.op; else { unknown += e.length; continue; }
    }
    if (op === 'other') { const n = names.find(x => /[ぁ-んァ-ヶ一-龠]/.test(x)) || text; other.set(n, (other.get(n) || 0) + e.length); trip = null; continue; }
    // 上限のある道路は、途中で一度離れても1回分として扱う（乗り継ぎ）
    if (!trip || trip.op !== op) trip = op !== 'nexco' && op !== 'honshi' && trips.find(t => t.op === op) || null;
    if (!trip) trips.push(trip = { op, km: 0, city: 0, bridge: 0, names: new Set() });
    names.forEach(n => trip.names.add(n));
    trip.km += e.length;
    if (op === 'nexco' && inCity(a)) trip.city += e.length;
    if (op === 'honshi') {
      for (const [road, lat, add] of BRIDGES) if (text.includes(road) && (a[1] - lat) * (b[1] - lat) <= 0) trip.bridge += add;
      if (text.includes('西瀬戸')) trip.bridge += e.length * 18; // 橋が連続するため距離で均す
    }
  }
  // 名前だけの短い断片（分岐部の別表記など）は数えない
  const used = trips.filter(t => t.km > .3), items = used.map(t => ({ name: TOLL[t.op][0], yen: TOLL[t.op][1](t) }));
  const merged = [...new Set(items.map(i => i.name))].map(name => ({ name, yen: items.filter(i => i.name === name).reduce((s, i) => s + i.yen, 0) }));
  const missing = [...other].filter(([, km]) => km > .3).map(([n]) => n.replace(/(高速|道路).*$/, '$1'));
  if (unknown > 1.5) missing.push('一部の有料道路');
  return { yen: merged.reduce((s, i) => s + i.yen, 0), items: merged, missing: [...new Set(missing)],
    km: used.reduce((s, t) => s + t.km, 0), companies: [...new Set([...used].sort((a, b) => b.km - a.km).map(t => company(t.op)))] }; // 会社は距離の長い順
}
if (typeof module !== 'undefined') module.exports = { tollOf, TOLL, otherCompanies };
