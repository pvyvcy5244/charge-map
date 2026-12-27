// OpenFreeMap の公開スタイルを読み、配色だけをこのアプリ用に置き換える。
const PALETTE = {
  light: { land: '#f7f4ec', park: '#cfe8bd', wood: '#d9ecc9', water: '#9fd4ef', built: '#f0ece2', building: '#e8e2d6',
    major: '#ffd772', majorEdge: '#e5b23f', trunk: '#fff0b8', trunkEdge: '#e3cd85', road: '#ffffff', roadEdge: '#dcd6c8',
    rail: '#c3beb4', border: '#b3aca0', text: '#3c3c40', halo: '#ffffffd9', waterText: '#3f7fa3' },
  dark: { land: '#26282b', park: '#2b3d30', wood: '#29382e', water: '#17364a', built: '#2b2d31', building: '#2f3136',
    major: '#8a6d2c', majorEdge: '#5a481f', trunk: '#66583a', trunkEdge: '#453d2b', road: '#44474d', roadEdge: '#2f3135',
    rail: '#4c4f55', border: '#6b6e75', text: '#dcdce0', halo: '#1c1d20d9', waterText: '#86b9d6' },
};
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
      if (/shield/.test(id)) continue;
      p['text-color'] = /water/.test(id) ? c.waterText : c.text;
      p['text-halo-color'] = c.halo;
      // 日本語名を優先し、ローマ字の併記をやめる
      if (layout['text-field']) layout['text-field'] = ['coalesce', ['get', 'name:ja'], ['get', 'name']];
    }
  }
  return style;
}
