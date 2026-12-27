const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const NET = { supercharger: ['Tesla', 'スーパーチャージャー', '#d8222a'], flash: ['FLASH', 'FLASH', '#0a66d8'] };
const BOLT = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 0 3 9h4l-1 7 7-9.500H8.500z"/></svg>';
const JAPAN = [[127.5, 26], [146, 45.6]];
const dark = matchMedia('(prefers-color-scheme:dark)');
const wide = matchMedia('(min-width:760px)');
const on = new Set(Object.keys(NET));
let stations = [], here = null, selected = null, toastTimer;

const toast = text => {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
};

// ── 下から出るパネル（小・中・大の3段） ──
const STOPS = { small: () => innerHeight * .92 - 138, mid: () => innerHeight * .92 - innerHeight * .46, full: () => 0 };
let stop = 'mid';
const setStop = name => { stop = name; $('sheet').style.setProperty('--y', STOPS[name]() + 'px'); };
const grab = $('grab');
let drag = null;
grab.addEventListener('pointerdown', e => {
  if (wide.matches) return;
  grab.setPointerCapture(e.pointerId); drag = { y: e.clientY, base: STOPS[stop](), at: STOPS[stop](), moved: false }; $('sheet').classList.add('drag');
});
grab.addEventListener('pointermove', e => {
  if (!drag) return;
  drag.at = Math.max(0, Math.min(STOPS.small(), drag.base + e.clientY - drag.y));
  if (Math.abs(e.clientY - drag.y) > 5) drag.moved = true;
  $('sheet').style.setProperty('--y', drag.at + 'px');
});
const drop = () => {
  if (!drag) return;
  const d = drag; drag = null; $('sheet').classList.remove('drag');
  if (d.moved) setStop(Object.keys(STOPS).sort((a, b) => Math.abs(STOPS[a]() - d.at) - Math.abs(STOPS[b]() - d.at))[0]);
  else setStop(stop === 'small' ? 'mid' : stop === 'mid' ? 'full' : 'small');
};
grab.addEventListener('pointerup', drop); grab.addEventListener('pointercancel', drop);
grab.addEventListener('click', e => { if (e.detail === 0) setStop(stop === 'full' ? 'small' : 'full'); }); // キーボード操作
addEventListener('resize', () => setStop(stop));
setStop('mid');

// ── 距離 ──
const distance = s => {
  if (!here) return null;
  const r = Math.PI / 180, a = here.latitude * r, b = s.coordinate.latitude * r;
  const h = Math.sin((b - a) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin((s.coordinate.longitude - here.longitude) * r / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
};
const km = m => m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(m < 10000 ? 1 : 0) + ' km';

// ── 一覧と検索 ──
const fold = t => t.normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const renderList = () => {
  const words = fold($('q').value).split(/\s+/).filter(Boolean);
  let rows = stations.filter(s => on.has(s.network) && words.every(w => fold(s.name + ' ' + s.address).includes(w)));
  if (here) rows.sort((a, b) => distance(a) - distance(b));
  $('head').textContent = words.length ? `検索結果 ${rows.length}件` : here ? '近くの充電スポット' : '充電スポット';
  if (!words.length) rows = rows.slice(0, 40);
  $('list').innerHTML = rows.map(s => `<button data-id="${esc(s.id)}"><span class="dot ${s.network}${s.isSuspended ? ' off' : ''}">${BOLT}</span><span>${esc(s.name)}<small>${esc(s.address)}</small></span><small>${here ? km(distance(s)) : ''}</small></button>`).join('')
    || '<p class="none">該当するスポットがありません。スーパーチャージャーの市区町村は英語表記です。</p>';
};
const renderChips = () => {
  $('chips').innerHTML = Object.keys(NET).map(n => `<button id="chip-${n}" class="${n}" aria-pressed="${on.has(n)}">${NET[n][0]} ${stations.filter(s => s.network === n).length}</button>`).join('');
};
$('chips').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const n = b.id.slice(5);
  on.has(n) ? on.delete(n) : on.add(n);
  renderChips(); $(b.id).focus(); renderList(); applyFilter();
};
$('q').oninput = renderList;
$('q').onfocus = () => setStop('full');
$('q').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('list').onclick = e => {
  const b = e.target.closest('button'); if (b) select(stations.find(s => s.id === b.dataset.id), true);
};

// ── 詳細カード ──
const padding = () => wide.matches ? { left: 380, top: 0, right: 0, bottom: 0 } : { left: 0, top: 0, right: 0, bottom: innerHeight * .46 };
function select(s, move) {
  selected = s; $('card').hidden = !s; $('finder').hidden = !!s;
  if (map.getLayer('selected')) map.setFilter('selected', ['==', ['get', 'id'], s ? s.id : '']);
  if (!s) return;
  const c = s.coordinate, to = c.latitude + ',' + c.longitude;
  const rows = [['直線距離', here && km(distance(s))], ['最大出力', s.powerKW && s.powerKW + ' kW'], ['設置数', s.stalls], ['コネクタ', (s.connectors || []).join(' / ')], ['営業時間', s.hours], ['定休日', s.closed]].filter(r => r[1]);
  $('card').innerHTML = `<div class="top"><h2>${esc(s.name)}</h2><button class="x" id="close" aria-label="閉じる">×</button></div>
    <small>${NET[s.network][1]} ・ ${esc(s.address)}</small>${s.isSuspended ? '<p class="warn">調整中・休止中</p>' : ''}
    <div class="go"><a href="https://maps.apple.com/?daddr=${to}&dirflg=d">経路（Apple）</a><a href="https://www.google.com/maps/dir/?api=1&destination=${to}&travelmode=driving">経路（Google）</a></div>
    <div class="box"><dl>${rows.map(r => `<dt>${r[0]}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl></div>
    ${s.notes ? `<div class="box"><ul>${s.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}`;
  $('card').scrollTop = 0; setStop('mid');
  $('close').onclick = () => select(null);
  if (move) { document.activeElement?.blur(); map.flyTo({ center: [c.longitude, c.latitude], zoom: 15, padding: padding() }); }
}
addEventListener('keydown', e => { if (e.key === 'Escape') select(null); });

// ── 地図 ──
const map = new maplibregl.Map({
  container: 'map', style: { version: 8, sources: {}, layers: [] }, bounds: JAPAN, maxZoom: 19, attributionControl: false,
});
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-left');
map.touchZoomRotate.enableRotation();
const geojson = n => ({ type: 'FeatureCollection', features: stations.filter(s => s.network === n).map(s => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [s.coordinate.longitude, s.coordinate.latitude] },
  properties: { id: s.id, off: !!s.isSuspended } })) });
const pin = (color, big) => {
  const size = big ? 104 : 72, c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), r = size / 2;
  g.shadowColor = '#0006'; g.shadowBlur = 6; g.shadowOffsetY = 2;
  g.fillStyle = '#fff'; g.beginPath(); g.arc(r, r, r - 7, 0, 7); g.fill(); g.shadowColor = 'transparent';
  g.fillStyle = color; g.beginPath(); g.arc(r, r, r - 12, 0, 7); g.fill();
  g.translate(r * .5, r * .5); g.scale(r / 16, r / 16); g.fillStyle = '#fff'; g.fill(new Path2D('M9.5 0 3 9h4l-1 7 7-9.5H8.5z'));
  return g.getImageData(0, 0, size, size);
};
const badge = color => {
  const c = document.createElement('canvas'); c.width = c.height = 88; const g = c.getContext('2d');
  g.shadowColor = '#0006'; g.shadowBlur = 6; g.fillStyle = '#fff'; g.beginPath(); g.arc(44, 44, 37, 0, 7); g.fill();
  g.shadowColor = 'transparent'; g.fillStyle = color; g.beginPath(); g.arc(44, 44, 32, 0, 7); g.fill(); return g.getImageData(0, 0, 88, 88);
};
function addStations() {
  const font = ['Noto Sans Bold'];
  for (const [name, image] of [['pin-off', pin('#74747a')], ...Object.keys(NET).flatMap(n => [['pin-' + n, pin(NET[n][2])], ['big-' + n, pin(NET[n][2], true)], ['badge-' + n, badge(NET[n][2])]])])
    if (!map.hasImage(name)) map.addImage(name, image, { pixelRatio: 2 });
  for (const n in NET) {
    map.addSource(n, { type: 'geojson', data: geojson(n), cluster: true, clusterRadius: 46, clusterMaxZoom: 12 });
    map.addLayer({ id: n + '-cluster', type: 'symbol', source: n, filter: ['has', 'point_count'],
      layout: { 'icon-image': 'badge-' + n, 'icon-allow-overlap': true, 'text-field': ['get', 'point_count_abbreviated'], 'text-font': font, 'text-size': 14, 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } });
    map.addLayer({ id: n + '-pin', type: 'symbol', source: n, filter: ['!', ['has', 'point_count']],
      layout: { 'icon-image': ['case', ['get', 'off'], 'pin-off', 'pin-' + n], 'icon-allow-overlap': true } });
  }
  map.addSource('all', { type: 'geojson', data: { type: 'FeatureCollection', features: Object.keys(NET).flatMap(n => geojson(n).features.map(f => ({ ...f, properties: { ...f.properties, n } }))) } });
  map.addLayer({ id: 'selected', type: 'symbol', source: 'all', filter: ['==', ['get', 'id'], selected ? selected.id : ''],
    layout: { 'icon-image': ['concat', 'big-', ['get', 'n']], 'icon-allow-overlap': true } });
  applyFilter();
}
function applyFilter() {
  for (const n in NET) for (const l of ['-cluster', '-pin'])
    if (map.getLayer(n + l)) map.setLayoutProperty(n + l, 'visibility', on.has(n) ? 'visible' : 'none');
}
const HIT = Object.keys(NET).flatMap(n => [n + '-cluster', n + '-pin']);
map.on('click', async e => {
  const p = e.point, layers = HIT.filter(l => map.getLayer(l));
  const f = layers.length && map.queryRenderedFeatures([[p.x - 8, p.y - 8], [p.x + 8, p.y + 8]], { layers })[0];
  if (!f) { if (selected) select(null); else if (stop === 'full') setStop('mid'); return; }
  if (f.properties.point_count) {
    const zoom = await map.getSource(f.source).getClusterExpansionZoom(f.properties.cluster_id);
    map.easeTo({ center: f.geometry.coordinates, zoom: zoom + .3, padding: padding() });
  } else select(stations.find(s => s.id === f.properties.id));
});
for (const l of HIT) {
  map.on('mouseenter', l, () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', l, () => { map.getCanvas().style.cursor = ''; });
}
// パネルに隠れる分は map.setPadding で確保済み（fitBounds に渡すと二重に効く）
const showJapan = options => { map.setPadding(padding()); map.fitBounds(JAPAN, { padding: 8, ...options }); };
$('japan').onclick = () => showJapan();
// 渋滞は Google マップの交通状況レイヤーで開く。リンク先は常に表示中の場所に合わせる。
const updateTraffic = () => {
  const c = map.getCenter(), zoom = Math.round(map.getZoom()) + 1; // MapLibre は Google より縮尺の数値が1小さい
  $('traffic').href = `https://www.google.com/maps/@?api=1&map_action=map&center=${c.lat.toFixed(5)},${c.lng.toFixed(5)}&zoom=${zoom}&layer=traffic`;
};
map.on('moveend', updateTraffic);

// ── 現在地（青い点・精度の円・追従） ──
const geo = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true, timeout: 15000 }, trackUserLocation: true, fitBoundsOptions: { maxZoom: 14 } });
map.addControl(geo);
let listed = null;
geo.on('geolocate', e => {
  here = { latitude: e.coords.latitude, longitude: e.coords.longitude };
  // 一覧が毎秒並び変わらないよう、100m以上動いたときだけ更新する
  if (!listed || distance({ coordinate: listed }) > 100) { listed = here; renderList(); }
});
geo.on('trackuserlocationstart', () => $('locate').setAttribute('aria-pressed', 'true'));
geo.on('trackuserlocationend', () => $('locate').setAttribute('aria-pressed', 'false'));
geo.on('error', e => {
  $('locate').setAttribute('aria-pressed', 'false');
  toast(e.code === 1 ? '位置情報が許可されていません。iPhoneの「設定」→「プライバシーとセキュリティ」→「位置情報サービス」で、お使いのブラウザを許可してください。' : '現在地を取得できませんでした。電波の良い場所でもう一度お試しください。');
});
$('locate').onclick = () => { if (!geo.trigger()) toast('この端末では現在地を利用できません。'); };

// ── 起動 ──
async function loadStyle() {
  const style = await mapStyle(dark.matches);
  map.setStyle(style, { diff: false });
  map.once('style.load', addStations);
}
dark.addEventListener('change', () => loadStyle().catch(() => {}));
(async () => {
  try {
    const r = await fetch('stations.json'); if (!r.ok) throw new Error(r.status);
    stations = await r.json(); renderChips(); renderList();
  } catch { $('list').innerHTML = '<p class="none">充電スポットを読み込めませんでした。再読み込みしてください。</p>'; }
  showJapan({ duration: 0 });
  await loadStyle().catch(() => { toast('地図を読み込めませんでした。通信状態を確認して、再読み込みしてください。'); });
  // 位置情報コントロールの準備完了後に、起動時の現在地表示を試みる
  setTimeout(() => geo.trigger(), 600);
})();
