// OpenFreeMap の公開スタイルを読み、配色だけをこのアプリ用に置き換える。
const PALETTE = {
  light: { land: '#f7f4ec', park: '#cfe8bd', wood: '#d9ecc9', water: '#9fd4ef', built: '#f0ece2', building: '#e8e2d6',
    major: '#3fa66b', majorEdge: '#ffffff', trunk: '#fff0b8', trunkEdge: '#e3cd85', road: '#ffffff', roadEdge: '#dcd6c8',
    rail: '#c3beb4', border: '#b3aca0', text: '#3c3c40', halo: '#ffffffd9', waterText: '#3f7fa3' },
  dark: { land: '#26282b', park: '#2b3d30', wood: '#29382e', water: '#17364a', built: '#2b2d31', building: '#2f3136',
    major: '#2f8a57', majorEdge: '#17191b', trunk: '#66583a', trunkEdge: '#453d2b', road: '#44474d', roadEdge: '#2f3135',
    rail: '#4c4f55', border: '#6b6e75', text: '#dcdce0', halo: '#1c1d20d9', waterText: '#86b9d6' },
};
// 高速道路の緑。隣り合う路線が見分けられるように6色を割り当てる: [明るい地図の線, 暗い地図の線, 名前の下地]
const GREENS = [['#1f8f50', '#2fa564', '#146237'], ['#86b81c', '#93bf2f', '#4d6b0c'], ['#0aa592', '#16b3a0', '#056a5e'],
  ['#0d5c3d', '#1d7a54', '#0b4a31'], ['#57c878', '#6bd68a', '#24713c'], ['#7d8a24', '#97a53a', '#565f16']];
// 上から順に、名前に含まれるもの
const HIGHWAYS = [['新名神', 1], ['名神', 0], ['新東名', 1], ['東名阪', 0], ['東名', 0], ['西名阪', 1], ['名阪国道', 2], ['中国自動車道', 2], ['近畿自動車道', 4], ['阪和自動車道', 3],
  ['紀勢自動車道', 1], ['第二京阪', 2], ['京滋バイパス', 5], ['山陽自動車道', 0], ['舞鶴若狭', 4], ['京都縦貫', 3], ['南阪奈', 2], ['第二阪奈', 5], ['神戸淡路鳴門', 1], ['第二神明', 5], ['播但', 4],
  ['京奈和', 0], ['伊勢自動車道', 3], ['北近畿豊岡', 1], ['中央自動車道', 2], ['北陸自動車道', 4],
  ['阪神高速11号', 3], ['阪神高速12号', 1], ['阪神高速13号', 2], ['阪神高速14号', 5], ['阪神高速15号', 2], ['阪神高速16号', 4], ['阪神高速17号', 1],
  ['阪神高速1号', 0], ['阪神高速2号', 5], ['阪神高速3号', 1], ['阪神高速4号', 2], ['阪神高速5号', 3], ['阪神高速6号', 1], ['阪神高速7号', 4]];
const LAST = '0123456789'; // 表にない路線は、路線番号の末尾の数字で決める
const greenOf = (name, ref = '') => { const h = HIGHWAYS.find(([n]) => name.includes(n)); return h ? h[1] : Math.max(0, LAST.indexOf(ref.slice(-1))) % 6; };
const roadName = ['coalesce', ['get', 'name:ja'], ['get', 'name'], ''], roadRef = ['to-string', ['coalesce', ['get', 'ref'], '']];
const greenBy = pick => ['case', ...HIGHWAYS.flatMap(([n, c]) => [['in', n, roadName], pick(c)]),
  ['match', ['slice', roadRef, ['max', 0, ['-', ['length', roadRef], 1]]], ...[...LAST].flatMap((d, k) => [d, pick(k % 6)]), pick(0)]];
// 本線だけ（出入口のランプにも class=motorway が付いている）
const HIGHWAY_FILTER = ['all', ['==', ['get', 'class'], 'motorway'], ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
  ['any', ...['高速', '自動車道', '道路', 'バイパス', '国道', '線', 'ライン'].map(w => ['in', w, roadName])], ['!', ['in', '出口', roadName]], ['!', ['in', '入口', roadName]]];
// 高速以外の有料道路（ドライブウェイなど）は青
const TOLL_BLUE = ['#1769e0', '#5ea2ff'], TOLL_NAME = ['ドライブウェイ', 'スカイライン', '有料道路', 'パークウェイ', 'ターンパイク', 'ビーチライン'];
const TOLL_MORE = ['六甲有料道路']; // 地図データに有料の印がないもの
async function mapStyle(dark) {
  const response = await fetch('https://tiles.openfreemap.org/styles/liberty');
  if (!response.ok) throw new Error('style ' + response.status);
  const style = await response.json(), c = PALETTE[dark ? 'dark' : 'light'];
  style.layers = style.layers.filter(l => !/^poi_|natural_earth|landcover_(sand|wetland)|oneway|pattern/.test(l.id) && l.type !== 'raster');
  for (const l of style.layers) {
    const p = l.paint ||= {}, src = l['source-layer'] || '', id = l.id;
    if (l.type === 'background') { p['background-color'] = c.land; continue; }
    if (l.type === 'fill' || l.type === 'fill-extrusion') {
      const color = src === 'water' ? c.water : src === 'park' || /park|grass|pitch|cemetery/.test(id) ? c.park
        : /wood/.test(id) ? c.wood : src === 'building' ? c.building : src === 'transportation' ? c.road : /ice/.test(id) ? '#ffffff' : c.built;
      delete p['fill-pattern']; delete p['fill-outline-color'];
      p[l.type + '-color'] = color;
    } else if (l.type === 'line') {
      p['line-color'] = src === 'waterway' ? c.water : src === 'boundary' ? c.border : src === 'park' ? c.park : /rail|transit/.test(id) ? c.rail
        : /motorway/.test(id) ? (/casing/.test(id) ? c.majorEdge : c.major)
        : /trunk/.test(id) ? (/casing/.test(id) ? c.trunkEdge : c.trunk)
        : /casing/.test(id) ? c.roadEdge : c.road;
    } else if (l.type === 'symbol') {
      const layout = l.layout ||= {};
      if (/shield/.test(id)) { l.layout = { ...l.layout, visibility: 'none' }; continue; } // 道路の番号（国道○号など）は出さない
      if (l['source-layer'] === 'transportation_name') { const plain = ['!', ['in', '号', ['to-string', ['get', 'name']]]]; l.filter = l.filter ? ['all', l.filter, plain] : plain; }
      p['text-color'] = /water/.test(id) ? c.waterText : c.text;
      p['text-halo-color'] = c.halo;
      // 日本語名を優先し、ローマ字の併記をやめる
      if (layout['text-field']) layout['text-field'] = ['coalesce', ['get', 'name:ja'], ['get', 'name']];
    }
  }
  const WIDTH = ['interpolate', ['exponential', 1.2], ['zoom'], 5, .8, 7, 1.8, 10, 3, 20, 18];
  const lines = style.layers.map(l => l.type === 'line' && /motorway$/.test(l.id)), last = lines.lastIndexOf(true);
  if (last >= 0) style.layers.splice(last + 1, 0, { id: 'highway-color', type: 'line', source: style.layers[last].source, 'source-layer': 'transportation_name', minzoom: 5, filter: HIGHWAY_FILTER,
    layout: { 'line-join': 'round', 'line-cap': 'butt' }, paint: { 'line-color': ['case', ['any', ...TOLL_NAME.map(w => ['in', w, roadName])], TOLL_BLUE[dark ? 1 : 0], greenBy(c => GREENS[c][dark ? 1 : 0])], 'line-width': WIDTH } },
    { id: 'toll-color', type: 'line', source: style.layers[last].source, 'source-layer': 'transportation', minzoom: 8, filter: ['all', ['==', ['get', 'toll'], 1], ['!=', ['get', 'class'], 'motorway']],
      layout: { 'line-join': 'round', 'line-cap': 'butt' }, paint: { 'line-color': TOLL_BLUE[dark ? 1 : 0], 'line-width': WIDTH } },
    { id: 'toll-more', type: 'line', source: style.layers[last].source, 'source-layer': 'transportation_name', minzoom: 8, filter: ['all', ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false], ['any', ['in', roadName, ['literal', TOLL_MORE]], ['all', ['==', ['get', 'class'], 'motorway'], ['any', ...TOLL_NAME.map(w => ['in', w, roadName])]]]],
      layout: { 'line-join': 'round', 'line-cap': 'butt' }, paint: { 'line-color': TOLL_BLUE[dark ? 1 : 0], 'line-width': WIDTH } });
  return style;
}
if (typeof module !== 'undefined') module.exports = { greenOf, GREENS, HIGHWAYS };
