const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const NET = { supercharger: ['Tesla', 'スーパーチャージャー', '#d8222a'], flash: ['FLASH', 'FLASH', '#0a66d8'], chademo: ['チャデモ', 'CHAdeMO（50kW以上）', '#17804a'] };
const BOLT = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 0 3 9h4l-1 7 7-9.500H8.500z"/></svg>';
const PIN = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1a5 5 0 0 0-5 5c0 3.700 5 9 5 9s5-5.300 5-9a5 5 0 0 0-5-5zm0 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4z"/></svg>';
const JAPAN = [[127.5, 26], [146, 45.6]];
const dark = matchMedia('(prefers-color-scheme:dark)');
const wide = matchMedia('(min-width:760px)');
const ROAD = { sapa: 'SA・PA', entrances: '高速入口', best: 'おすすめ', sights: '観光名所', food: '食べログ3.7以上', rv: 'RVパーク', sbux: 'スタバ ドライブスルー', onsen: '温泉・極楽湯', coin: 'コインパーキング', rail: '電車' };
const on = new Set([...Object.keys(NET), ...Object.keys(ROAD), 'fav'].filter(n => !['chademo', 'entrances', 'rail', 'rv', 'sbux', 'onsen', 'coin'].includes(n))); // チャデモ、高速入口、電車、RVパーク、スタバ、温泉、コインパーキング、高速の名前（names）、有料道路の名前（tolls）は最初は出さない
let vias = [], dest = null, reopen = null; // 経由地、目的地 { name, target, open, busy, run }、いまのカードを開き直す関数
let when = '', until = '', park = '', count = 0, stations = [], here = null, selected = null, toastTimer, places = [], routes = [], routeIndex = 0, target = null, roads = { sapa: [], entrances: [], names: [], best: [], sights: [], food: [], rv: [], sbux: [], onsen: [], coin: [], rail: [], tolls: [] };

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

// ── 横に広い画面では、左のパネルを左端にしまえる ──
let folded = false, peek = false; // peek=場所をタッチしたので、しまってあったパネルを一時的に出している
const setFold = (on, auto = false) => {
  folded = on; peek = auto; document.body.classList.toggle('folded', on);
  $('fold').setAttribute('aria-expanded', !on); $('fold').setAttribute('aria-label', on ? 'パネルを出す' : 'パネルを左にしまう'); keep();
};
$('fold').onclick = () => setFold(!folded);
const reveal = () => { if (folded) setFold(false, true); };

// ── 表示・絞り込みのメニュー ──
const setMenu = open => { $('options').hidden = !open; $('menu').setAttribute('aria-expanded', open); setStop(open ? 'full' : 'mid'); };
$('menu').onclick = () => setMenu($('options').hidden);
const showMenuState = () => {
  const n = [when, park, count].filter(Boolean).length;
  $('menu').classList.toggle('on', n > 0);
  $('menu-now').textContent = n ? `絞り込み${n}件` : `${on.size}種類`;
};

// ── 距離 ──
const meters = (p, q) => {
  const r = Math.PI / 180, a = p.latitude * r, b = q.latitude * r;
  const h = Math.sin((b - a) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin((q.longitude - p.longitude) * r / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
};
const distance = s => here && meters(here, s.coordinate);
const km = m => m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(m < 10000 ? 1 : 0) + ' km';

// ── 一覧と検索 ──
const fold = t => t.normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// 営業時間の絞り込み。''=指定なし、'now'=いま、'0'〜'23'=その時刻（今日）から until まで
const whenDate = () => { const d = new Date(); if (when !== 'now') d.setHours(+when, 0, 0, 0); return d; };
const openEnough = s => {
  if (!when) return true;
  if (when === 'now') return openAt(s, whenDate()) !== false;
  const from = whenDate(), to = new Date(from); to.setHours(+until, 0, 0, 0); if (to <= from) to.setDate(to.getDate() + 1); // 日をまたぐ。同じ時刻なら24時間
  return openThrough(s, from, to) !== false;
};
// 同時に充電できる台数。「3台のうち1台は利用不可」のような記載があれば差し引く。わからなければ undefined
const stallsOf = s => {
  const m = (s.notes || []).map(n => n.normalize('NFKC').match(/(\d+)[台基](?:のうち|中)[、,]?\s*(\d+)[台基].*(?:いただけ|利用不可)/)).find(Boolean);
  return m ? m[1] - m[2] : s.stalls;
};
const stallText = s => { const n = stallsOf(s); return n === undefined ? '' : n + '台' + (s.stalls > n ? `（設置${s.stalls}台）` : ''); };
const PARK = { free: '駐車無料', part: '駐車 条件つき無料', paid: '駐車有料' };
const parkOk = s => !park || (park === 'nopaid' ? s.parking?.fee !== 'paid' : park === 'free' ? s.parking?.fee === 'free' || s.parking?.fee === 'part' : s.parking?.fee === 'paid');
const parkText = s => {
  const p = s.parking; if (!p) return '情報なし（現地で確認してください）';
  const label = { free: '無料', part: '条件つきで無料', paid: p.from === 'osm' ? '有料の可能性あり' : '有料（別途必要）' }[p.fee];
  return label + (p.detail ? '：' + p.detail : '') + { official: '', sc: '（supercharge.info）', osm: '（地図データの情報）', road: '（SA・PA・道の駅）' }[p.from];
};
const usable = s => openEnough(s) && parkOk(s) && (!count || stallsOf(s) >= count);
const renderList = () => {
  if (favView) return renderFavs();
  const words = fold($('q').value).split(/\s+/).filter(Boolean);
  let rows = stations.filter(s => on.has(s.network) && usable(s) && words.every(w => fold(s.name + ' ' + s.address).includes(w)));
  if (here) rows.sort((a, b) => distance(a) - distance(b));
  $('head').textContent = words.length ? `検索結果 ${rows.length}件` : here ? '近くの充電スポット' : '充電スポット';
  if (!words.length) rows = rows.slice(0, 40);
  const found = places.length ? '<h3>場所の候補</h3>' + places.map((p, i) => `<button data-place="${i}"><span class="dot place">${PIN}</span><span>${esc(p.name)}</span><small>${here ? km(distance(p)) : ''}</small></button>`).join('') + '<h3>充電スポット</h3>'
    : words.length ? `<button data-find><span class="dot place">${PIN}</span><span>「${esc($('q').value.trim())}」の場所を探す<small>住所・駅名・施設名</small></span><small></small></button>` : '';
  $('list').innerHTML = found + (rows.map(s => `<button data-id="${esc(s.id)}"><span class="dot ${s.network}${s.isSuspended ? ' off' : ''}">${BOLT}</span><span>${esc(s.name)}<small>${when && !openRanges(s.hours, new Date()) ? '営業時間の情報なし ・ ' : ''}${[stallText(s), s.parking && PARK[s.parking.fee]].filter(Boolean).map(t => `<b>${t}</b> ・ `).join('')}${esc(s.address)}</small></span><small>${here ? km(distance(s)) : ''}</small></button>`).join('')
    || '<p class="none">該当するスポットがありません。時間・駐車料金・台数・ネットワークの絞り込みも確認してください。スーパーチャージャーの市区町村は英語表記です。</p>');
};
const renderChips = () => {
  showMenuState();
  $('chips').innerHTML = Object.keys(NET).map(n => `<button id="chip-${n}" class="${n}" aria-pressed="${on.has(n)}">${NET[n][0]} ${stations.filter(s => s.network === n && usable(s)).length}</button>`).join('')
    + Object.entries({ fav: 'お気に入り', ...ROAD, names: '高速の名前', tolls: '有料道路の名前' }).map(([n, label]) => `<button id="chip-${n}" class="${n}" aria-pressed="${on.has(n)}">${label}</button>`).join('');
};
$('when').innerHTML = '<option value="">時間: 指定なし</option><option value="now">いま使える</option><option value="range">時間を選ぶ</option>';
$('from').innerHTML = Array.from({ length: 24 }, (_, h) => `<option value="${h}">${h}:00から</option>`).join('');
// 「何時まで」の選択肢を、始まりの時刻に合わせて作り直す
const setUntil = value => {
  $('until').innerHTML = Array.from({ length: 24 }, (_, i) => (+when + i + 1) % 24).map((h, i) => `<option value="${h}">${i === 23 ? '24時間ずっと' : `${h <= +when && h ? '翌' : ''}${h || 24}:00まで`}</option>`).join('');
  $('until').value = String(value);
};
const applyWhen = () => {
  renderChips(); renderList();
  for (const n in NET) map.getSource(n)?.setData(geojson(n));
};
$('park').innerHTML = '<option value="">駐車料金: 指定なし</option><option value="free">駐車無料（条件つきも含む）</option><option value="nopaid">駐車有料を除く</option><option value="paid">駐車有料だけ</option>';
$('count').innerHTML = '<option value="0">台数: 指定なし</option>' + [2, 3, 4, 6, 8].map(n => `<option value="${n}">${n}台以上</option>`).join('');
$('filters').onchange = $('times').onchange = () => {
  const range = $('when').value === 'range', chosen = /^\d/.test(when);
  if (!range) { when = $('when').value; until = ''; }
  else if (!chosen) { // 選び始めは、いまの時刻から1時間
    when = String(new Date().getHours()); $('from').value = when; setUntil((+when + 1) % 24);
  } else if ($('from').value !== when) {
    const all = until === when; when = $('from').value; setUntil(all ? when : until === when ? (+when + 1) % 24 : until);
  }
  if (range) until = $('until').value;
  $('times').hidden = !range; park = $('park').value; count = +$('count').value;
  for (const [id, on] of [['when', when], ['from', when], ['until', until], ['park', park], ['count', count]]) $(id).classList.toggle('on', !!on);
  applyWhen();
};
document.addEventListener('visibilitychange', () => { if (!document.hidden && when === 'now') applyWhen(); });
$('chips').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const n = b.id.slice(5);
  on.has(n) ? on.delete(n) : on.add(n);
  if (n === 'coin' && on.has(n) && map.getZoom() < COIN_ZOOM) toast('コインパーキングは数が多いので、地図を街の大きさまで拡大すると出ます（関西だけ）。');
  renderChips(); $(b.id).focus(); renderList(); applyFilter();
};
$('q').oninput = () => { places = []; renderList(); };
// 目的地検索（国土地理院）。入力のたびではなく、押したときだけ問い合わせる。
async function findPlaces() {
  const q = $('q').value.trim(); if (!q) return;
  try {
    const r = await fetch('https://msearch.gsi.go.jp/address-search/AddressSearch?q=' + encodeURIComponent(q));
    if (!r.ok) throw new Error(r.status);
    const all = (await r.json()).map(f => ({ name: f.properties.title, coordinate: { longitude: f.geometry.coordinates[0], latitude: f.geometry.coordinates[1] } }));
    if ($('q').value.trim() !== q) return;
    const key = fold(q), rank = p => fold(p.name) === key ? 0 : fold(p.name).startsWith(key) ? 1 : fold(p.name).includes(key) ? 2 : 3;
    places = all.sort((a, b) => rank(a) - rank(b) || (here ? distance(a) - distance(b) : 0)).slice(0, 8);
    renderList(); $('scroll').scrollTop = 0;
    if (!places.length) toast('場所が見つかりませんでした。住所で検索するか、地図を長押しして目的地を選んでください。');
  } catch { toast('目的地を検索できませんでした。通信状態を確認してください。'); }
}
$('q').onfocus = () => { showFavs(false); if (!$('options').hidden) setMenu(false); setStop('full'); };
$('q').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.target.blur(); findPlaces(); } };
$('list').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.fav) openFav(favRows[b.dataset.fav]);
  else if (b.dataset.drop) { const f = favRows[b.dataset.drop]; favs.includes(f) ? favs.splice(favs.indexOf(f), 1) : favs.push(f); saveFavs(); renderList(); }
  else if ('find' in b.dataset) findPlaces();
  else if (b.dataset.place) selectPlace(places[b.dataset.place], true);
  else select(stations.find(s => s.id === b.dataset.id), true);
};

// 近くの飲食店は外部のサイトで探す。点数が出るのは shops.json にある店だけ
const foodBox = (c, area) => `<div class="go food"><a href="https://www.google.com/maps/search/${encodeURIComponent('レストラン')}/@${c.latitude},${c.longitude},16z" target="_blank" rel="noopener">近くの飲食店</a>${area ? `<a href="https://www.google.com/search?q=${encodeURIComponent('site:tabelog.com ' + area)}" target="_blank" rel="noopener">食べログで探す</a>` : ''}</div>`;
const areaOf = s => (s.address.match(/^(?:.{2,3}[都道府県])?(.+?[市区町村](?:.+?区)?)/) || [])[1] || '';

// ── 写真 ──（Wikimedia Commons。photos.json は最初にカードを開いたときに読む）
let photos = null;
const photoKey = x => x.network ? 'c|' + x.id : x.kind === 'spot' ? 's|' + x.name : x.kind === 'sapa' ? 'a|' + x.photo : '';
const photoBox = (x, query) => `<div id="photo" data-key="${esc(photoKey(x))}"></div><a id="more-photos" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}" target="_blank" rel="noopener">${x.network ? '空き状況・写真' : '写真'}をGoogleマップで見る</a>`;
async function showPhoto(charger) {
  const box = $('photo'); if (!box || !box.dataset.key) return;
  photos ||= fetch('photos.json').then(r => r.ok ? r.json() : Promise.reject(r.status));
  let p; try { p = (await photos)[box.dataset.key]; } catch { photos = null; return; }
  if (!p || !box.isConnected) return;
  const [path, author, license, small] = p, file = encodeURIComponent(path.slice(3)), base = 'https://upload.wikimedia.org/wikipedia/commons/', dir = path[0] + '/' + path.slice(0, 2) + '/';
  const img = new Image(); img.alt = $('card').querySelector('h2').textContent + (charger ? 'がある施設の写真' : 'の写真'); img.decoding = 'async';
  img.onerror = () => box.replaceChildren();
  img.src = small ? base + dir + file : `${base}thumb/${dir}${file}/960px-${file}`;
  const note = document.createElement('small');
  note.innerHTML = `${charger ? '施設の写真（充電器の写真ではありません）。' : ''}<a href="https://commons.wikimedia.org/wiki/File:${file}" target="_blank" rel="noopener">撮影: ${esc(author || '撮影者はこちら')} / ${esc(license)}</a>`;
  box.replaceChildren(img, note);
}

// ── お気に入り ──（この端末の localStorage に保存する。消すまで残る）
const FAV = 'chargeMapFavs', DROPPED = '地図で選んだ場所';
const loadFavs = () => { try { return JSON.parse(localStorage.getItem(FAV)) || []; } catch { return []; } };
let favs = loadFavs(), favView = false, favRows = []; // favRows=一覧に出ている行。削除しても、一覧を閉じるまでは「戻す」で戻せる
const stationOf = f => f.ref.type === 'station' && stations.find(s => s.id === f.ref.id);
const favAt = f => (stationOf(f) || f).coordinate;
const favNow = () => cardRef && favs.find(f => cardRef.type === 'station' ? f.ref.type === 'station' && f.ref.id === cardRef.id : sameAt(f.coordinate, target));
const favData = () => ({ type: 'FeatureCollection', features: favs.map((f, i) => ({ type: 'Feature', properties: { i, label: f.name }, geometry: { type: 'Point', coordinates: [favAt(f).longitude, favAt(f).latitude] } })) });
const saveFavs = () => {
  try { localStorage.setItem(FAV, JSON.stringify(favs)); } catch { toast('お気に入りを保存できませんでした。ブラウザの設定（プライベートブラウズなど）を確認してください。'); }
  map.getSource('fav')?.setData(favData());
};
const showStar = () => { const yes = !!favNow(); $('star').textContent = yes ? '★' : '☆'; $('star').setAttribute('aria-pressed', yes); $('star').setAttribute('aria-label', yes ? 'お気に入りから外す' : 'お気に入りに追加'); };
const toggleFav = name => {
  const f = favNow();
  if (f) { favs.splice(favs.indexOf(f), 1); toast(`「${f.name}」をお気に入りから外しました。`); }
  else {
    if (name === DROPPED) { name = prompt('お気に入りの名前', '')?.trim(); if (name === undefined) return; name ||= DROPPED; if (onDest()) { dest.name = name; showTrip(); } $('card').querySelector('h2').textContent = name; }
    favs.push({ name, ref: { ...cardRef, name }, coordinate: target }); navigator.storage?.persist?.().catch(() => {});
    toast(`「${name}」をお気に入りに追加しました。「★ お気に入り」から一覧を見られます。`);
  }
  saveFavs(); showStar(); if (favView) { favRows = [...favs]; renderList(); }
};
const openFav = f => {
  const c = favAt(f); if (!openRef(f.ref)) selectPlace({ name: f.name, coordinate: f.coordinate });
  map.flyTo({ center: [c.longitude, c.latitude], zoom: Math.max(map.getZoom(), 14), padding: padding() });
};
function renderFavs() {
  if (here) favRows.sort((a, b) => meters(here, favAt(a)) - meters(here, favAt(b)));
  $('head').textContent = `お気に入り ${favs.length}件`;
  $('list').innerHTML = favRows.map((f, i) => { const kept = favs.includes(f); return `<div class="saved${kept ? '' : ' gone'}"><button data-fav="${i}"><span class="dot fav">★</span><span>${esc(f.name)}</span><small>${here ? km(meters(here, favAt(f))) : ''}</small></button><button data-drop="${i}" aria-label="${esc(f.name)}を${kept ? '削除' : '戻す'}">${kept ? '削除' : '戻す'}</button></div>`; }).join('')
    || '<p class="none">まだお気に入りはありません。場所をタッチして、名前の横の ☆ を押すと追加できます。</p>';
}
const showFavs = open => {
  if (open === favView) return;
  favView = open; favRows = [...favs]; $('favs').setAttribute('aria-pressed', open); renderList(); $('scroll').scrollTop = 0;
};
$('favs').onclick = () => { if (!$('options').hidden) setMenu(false); if (stop === 'small') setStop('mid'); showFavs(!favView); };
addEventListener('storage', e => { if (e.key === FAV) { favs = loadFavs(); favRows = [...favs]; map.getSource('fav')?.setData(favData()); renderList(); if (target) showStar(); } }); // 別のタブで変えたとき

// ── 詳細カード ──
const padding = () => wide.matches ? { left: folded ? 0 : 380, top: 0, right: 0, bottom: 0 } : { left: 0, top: 0, right: 0, bottom: innerHeight * .46 };
let cardRef = null; // いまのカードの場所（保存して、あとで開き直すための情報）
const openRef = ref => {
  if (ref?.type === 'station') { const s = stations.find(s => s.id === ref.id); if (s) select(s); return !!s; }
  if (ref?.type === 'road') { const r = roads[ref.source]?.find(r => r.name === ref.name && sameAt(r.coordinate, ref.coordinate)); r ? selectRoad(r) : selectPlace(ref); return true; }
  if (ref?.type === 'place') { selectPlace(ref); return true; }
  return false;
};
function select(s, move) {
  if (s) reveal();
  target = s && s.coordinate; cardRef = s && { type: 'station', id: s.id }; showMarker(null); showTrip();
  selected = s; $('card').hidden = !s; $('finder').hidden = !!s;
  if (map.getLayer('selected')) map.setFilter('selected', ['==', ['get', 'id'], s ? s.id : '']);
  if (!s) return;
  const c = s.coordinate, to = c.latitude + ',' + c.longitude;
  const rows = [['直線距離', here && km(distance(s))], ['最大出力', s.powerKW && s.powerKW + ' kW'], ['充電できる台数', stallText(s) || '情報なし'], ['駐車料金', parkText(s)], ['コネクタ', (s.connectors || []).join(' / ')], ['営業時間', s.hours && s.hours + ({ true: '（いま営業時間内）', false: '（いま営業時間外）' }[openAt(s, new Date())] || '')], ['定休日', s.closed]].filter(r => r[1]);
  const photo = photoBox(s, s.name + ' ' + s.address);
  $('card').innerHTML = `<div class="top"><h2>${esc(s.name)}</h2><button id="star"></button><button class="x" id="close" aria-label="閉じる">×</button></div>
    <small>${NET[s.network][1]} ・ ${esc(s.address)}</small>${s.isSuspended ? '<p class="warn">調整中・休止中</p>' : ''}
    ${onDest() ? '' : photo}${viaButton()}${routeBox()}
    ${goBox(to)}${foodBox(c, areaOf(s))}${onDest() ? photo : ''}
    <div class="box"><dl>${rows.map(r => `<dt>${r[0]}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl></div>
    ${s.notes ? `<div class="box"><ul>${s.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}`;
  $('card').scrollTop = 0; setStop('mid'); reopen = () => select(s);
  bindCard(s.name); showPhoto(true);
  if (move) { document.activeElement?.blur(); map.flyTo({ center: [c.longitude, c.latitude], zoom: 15, padding: padding() }); }
}
addEventListener('keydown', e => { if (e.key === 'Escape') closeCard(); });
// ── 目的地と経由地 ──
// 経路を調べた場所（または検索・長押しで選んだ場所）を目的地として覚えておき、ほかの場所を見ても経路を残す
const sameAt = (a, b) => !!a && !!b && a.latitude === b.latitude && a.longitude === b.longitude;
const onDest = () => !!dest && sameAt(dest.target, target);
const stops = () => dest && !onDest() ? [] : vias.filter(v => !sameAt(v.coordinate, target)); // いまのカードの場所へ行くときに通る経由地
const setDest = d => { clearRoutes(); dest = d; showTrip(); };
const closeCard = () => { if (onDest() && !routes.length && !vias.length && !dest.busy) dest = null; select(null); if (peek) setFold(true); };
// 経由地が変わったら、調べてあった経路を計算し直す
const viasChanged = () => {
  const again = dest && (routes.length || dest.busy);
  if (dest) { dest.run = null; dest.busy = false; }
  clearRoutes(); showTrip();
  if (again && here) { dest.open(); findRoutes(); } else if (dest) dest.open(); else if (target) reopen();
};
// 充電スポットを経由地にするときの充電時間（分）。所要時間と到着時刻に足す
const STAYS = [10, 20, 30, 40], MAX_VIAS = 8; // 経路サーバーは、現在地と目的地を含めて10地点まで
let stay = 30;
const staying = () => vias.reduce((sum, v) => sum + (v.stay || 0) * 60, 0);
const setStay = (v, value) => { if (v) v.stay = value; showTrip(); if (onDest() && routes.length) showRoutes(); };
const toggleVia = name => {
  if ($('q').value) { $('q').value = ''; places = []; renderList(); applyFilter(); }
  const i = vias.findIndex(v => sameAt(v.coordinate, target));
  if (i >= 0) { vias.splice(i, 1); toast(`「${name}」を経由地から外しました。`); viasChanged(); return; }
  if (vias.length >= MAX_VIAS) { toast(`経由地は${MAX_VIAS}か所までです。`); return; }
  if (onDest()) setDest(null); // 目的地だった場所を経由地に変える
  vias.push({ name, coordinate: target, ref: cardRef, open: reopen, ...(selected && { stay }) });
  if (dest) { toast(`「${name}」を経由地に追加しました。`); viasChanged(); }
  else { select(null); toast(`「${name}」を経由地に追加しました。次に、目的地をタッチするか検索してください。`); }
};
const bindCard = name => {
  $('close').onclick = closeCard;
  showStar(); $('star').onclick = () => toggleFav(name);
  $('addvia').onclick = () => toggleVia(name);
  if ($('stay')) $('stay').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    stay = +b.dataset.stay; setStay(vias.find(v => sameAt(v.coordinate, target)), stay);
    for (const x of $('stay').querySelectorAll('button')) x.setAttribute('aria-pressed', x === b);
  };
  $('vias').onchange = e => { const v = stops()[e.target.dataset.i]; if (v) { stay = +e.target.value; setStay(v, stay); } };
  $('calc').onclick = () => { if (!onDest()) { if (here) setDest({ name, target, ref: cardRef, open: reopen }); } findRoutes(); };
  $('vias').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const i = vias.findIndex(v => sameAt(v.coordinate, stops()[b.dataset.i].coordinate));
    if (b.dataset.do === 'up') vias.splice(i - 1, 0, vias.splice(i, 1)[0]); else vias.splice(i, 1);
    viasChanged();
  };
  if (onDest() && routes.length) showRoutes();
};
// 一覧の上に出す、目的地と経由地のまとめ。押すと目的地のカードに戻る
const tripText = () => vias.map((v, i) => `${i + 1}. ${v.name}${v.stay ? `（充電${v.stay}分）` : ''}`).join('、');
function showTrip() {
  $('trip').hidden = !dest && !vias.length;
  $('trip-open').innerHTML = dest ? `<b>目的地: ${esc(dest.name)}</b><small>${vias.length ? '経由地 ' + esc(tripText()) : '通りたい場所をタッチすると、経由地に追加できます'}</small>`
    : `<b>経由地 ${esc(tripText())}</b><small>次に、目的地をタッチするか検索してください</small>`;
  $('trip-open').disabled = !dest;
  showVias(); keep();
}
$('trip-open').onclick = () => dest?.open();
$('trip-clear').onclick = () => { vias = []; setDest(null); };
let viaMarkers = [];
const showVias = () => {
  viaMarkers.forEach(m => m.remove());
  const put = (coordinate, open, options) => { const m = new maplibregl.Marker(options).setLngLat([coordinate.longitude, coordinate.latitude]).addTo(map); m.getElement().addEventListener('click', e => { e.stopPropagation(); open(); }); return m; };
  viaMarkers = vias.map((v, i) => { const element = document.createElement('div'); element.className = 'via'; element.textContent = i + 1; return put(v.coordinate, v.open, { element }); });
  if (dest) viaMarkers.push(put(dest.target, dest.open, { color: '#8a3ab9' }));
};
const at = c => c.latitude + ',' + c.longitude;
const googleRoute = to => `https://www.google.com/maps/dir/?api=1${here ? '&origin=' + at(here) : ''}&destination=${to}${stops().length ? '&waypoints=' + encodeURIComponent(stops().map(v => at(v.coordinate)).join('|')) : ''}&travelmode=driving`;
const goBox = to => `<div class="go"><a href="https://maps.apple.com/?daddr=${to}&dirflg=d">経路（Apple${stops().length ? '・経由なし' : ''}）</a><a href="${googleRoute(to)}">経路（Google）</a></div>`;
function selectPlace(p, move) {
  select(null); reveal(); target = p.coordinate;
  cardRef = p.kind ? { type: 'road', source: Object.keys(ROAD).find(n => roads[n].includes(p)), name: p.name, coordinate: target } : { type: 'place', name: p.name, coordinate: target };
  if (!dest && !p.kind) setDest({ name: p.name, target, ref: cardRef, open: () => selectPlace(p) }); // 検索・長押しで選んだ場所
  showMarker(onDest() ? null : target);
  $('card').hidden = false; $('finder').hidden = true;
  const to = target.latitude + ',' + target.longitude, photo = p.kind && p.kind !== 'entrances' ? photoBox(p, p.name) : '';
  $('card').innerHTML = `<div class="top"><h2>${esc(p.name)}</h2><button id="star"></button><button class="x" id="close" aria-label="閉じる">×</button></div><small>${p.type || '目的地'}${here ? ' ・ 直線距離 ' + km(distance(p)) : ''}</small>
    ${onDest() ? '' : photo}${viaButton()}${routeBox()}${goBox(to)}${p.kind === 'entrances' ? '' : foodBox(target, p.kind && p.name)}${onDest() ? photo : ''}`;
  $('card').scrollTop = 0; setStop('mid'); reopen = () => selectPlace(p); bindCard(p.name); showPhoto();
  if (move) { document.activeElement?.blur(); map.flyTo({ center: [target.longitude, target.latitude], zoom: 14 }); }
}

// SA・PA、高速の入口、観光名所、お店
const spotButton = (s, far) => `<button data-id="${esc(s.id)}"><span class="dot ${s.network}">${BOLT}</span><span>${esc(s.name)}<small>${[far, NET[s.network][0], s.powerKW && s.powerKW + ' kW', stallText(s)].filter(Boolean).map(esc).join(' ・ ')}</small></span></button>`;
const openSpot = e => { const b = e.target.closest('button'); if (b) select(stations.find(s => s.id === b.dataset.id), true); };
function selectRoad(r) {
  selectPlace(r); reopen = () => selectRoad(r); // カードを開き直す関数は、この場所の詳しい表示にする
  const box = document.createElement('div'); box.id = 'spots';
  box.innerHTML = r.rows.length ? `<div class="box"><dl>${r.rows.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl></div>` : '';
  if (r.kind === 'sapa') {
    const near = stations.map(s => [s, meters(r.coordinate, s.coordinate)]).filter(([s, d]) => d < 700 && (d < 250 || /[SP]A/.test(s.name)) && !(r.way && /上り|下り/.test(s.name) && !s.name.includes(r.way))).sort((a, b) => a[1] - b[1]);
    box.innerHTML += near.length ? '<h3>ここの急速充電</h3>' + near.map(([s]) => spotButton(s)).join('')
      : '<small>このアプリのデータでは、ここに急速充電は見つかりません。</small>';
    box.onclick = openSpot;
  } else if (r.kind === 'spot' || r.kind === 'food' || r.kind in LINKS || r.kind === 'rail') {
    if (LINKS[r.kind]) { const [own, all, every, note] = LINKS[r.kind], url = r.more || every, link = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener">${t}</a>`; box.innerHTML += `<div class="go food">${r.url ? link(r.url, own) : ''}${url ? link(url, all) : ''}</div><small>${r.hint || ''}${note}</small>`; }
    if (r.kind === 'food') box.innerHTML += (r.url ? `<div class="go food"><a href="${esc(r.url)}" target="_blank" rel="noopener">${r.url.includes('//tabelog.com') ? '食べログで見る' : 'お店の情報を見る'}</a></div>` : '') + '<small>点数・営業時間・定休日・駐車場は、2026年12月にネット検索で調べたものです。変わっていることがあり、年末年始は特に違うことがあります。行く前にお店に確認してください。</small>';
    const near = stations.filter(s => on.has(s.network) && usable(s) && !s.isSuspended).map(s => [s, meters(r.coordinate, s.coordinate)]).filter(([, d]) => d < 5000).sort((a, b) => a[1] - b[1]).slice(0, 4);
    box.innerHTML += near.length ? '<h3>近くの急速充電（直線距離）</h3>' + near.map(([s, d]) => spotButton(s, km(d))).join('') : '<small>5km以内に急速充電は見つかりません（絞り込み中の条件で）。</small>';
    box.onclick = openSpot;
  } else box.innerHTML += '<small>地図データから求めた、一般道側の入口の位置です。工事や通行止めは反映されません。現地の標識に従ってください。</small>';
  $('route').before(box);
}
const readShops = data => data.map(([name, type, lat, lng, score, hours, closed, note, url, parking]) => ({ kind: 'food', name, label: `${name} ${score.toFixed(2)}`, coordinate: { latitude: lat, longitude: lng }, type: type || '飲食店', url,
  rows: [['点数', `${score.toFixed(2)}（${/食べログ以外/.test(note) ? '参考' : '食べログ'}）`], ['営業時間', hours || '不明'], ['定休日', closed || '不明'], ['駐車場', parking || '不明'], ...(note ? [['注意', note]] : [])] }));
// カードの公式ページへのボタンと注意書き: [この場所のボタン, 全体のボタン, 全体のURL, 注意書き]
const LINKS = {
  coin: ['料金・空きを見る', '名前で探す', '', '料金・満車か・車の大きさの制限は、変わったり載っていなかったりします。現地の看板か「Googleマップで見る」で確認してください。なくなっている駐車場もあります。'],
  rv: ['施設のページ', '公式サイトで探す', 'https://rv-park.jp/', '料金・電源・車の大きさの制限・予約は、このアプリではわかりません。行く前に施設か公式サイトで確認してください。'],
  sbux: ['お店の公式ページ', '公式の店舗検索', 'https://store.starbucks.co.jp/', '営業時間は、公式ページで確認してください。関西のドライブスルー店だけを載せています。'],
  onsen: ['施設の案内', '', '', '営業時間・料金・休みの日は、案内のページで確認してください。優待券が使えるお店と枚数は2026年11月の公式情報です。変わることがあるので、行く前にお店にも確認してください。'],
};
// 名前がないものや、運営者の名前だけのものは「有料駐車場」にする
// city=タイムズだけに付けた市区町村番号。公式サイトは読めず（自動アクセス拒否・転載禁止）個別ページの番号が分からないので、市・区のページを開く
const PREF = { 18: 'fukui', 21: 'gifu', 24: 'mie', 25: 'shiga', 26: 'kyoto', 27: 'osaka', 28: 'hyogo', 29: 'nara', 30: 'wakayama', 33: 'okayama', 36: 'tokushima', 37: 'kagawa' };
const readCoin = data => data.map(([title, lat, lng, cap, hours, price, height, city]) => {
  const named = /タイムズ|パーク|パーキング|駐車|パラカ|コイン|park|zone/i.test(title), name = named ? title : '有料駐車場';
  const pref = city && PREF[city.slice(0, 2)], known = pref && !/^(タイムズ|times)$/i.test(title);
  const times = pref ? { url: `https://times-info.net/P${city.slice(0, 2)}-${pref}/C${city.slice(2)}/`, more: known ? 'https://www.google.com/search?q=' + encodeURIComponent(`site:times-info.net ${title.replace(/駐車場$/, '')} 料金`) : '',
    hint: `「料金・空きを見る」は、タイムズ公式の、この市・区の駐車場のページを開きます。そこからこの場所を選んでください。` } : {};
  return { kind: 'coin', ...times, name, label: name, coordinate: { latitude: lat, longitude: lng }, type: 'コインパーキング・有料駐車場',
    rows: [['料金の情報', price || '載っていません'], ['台数', cap && cap + '台'], ['利用時間', hours], ['高さの制限', height && (/m/.test(height) ? height : height + 'm')], ['運営', !named && title]].filter(r => r[1]) };
});
const readStarbucks = data => data.map(([name, lat, lng, address, url]) => ({ kind: 'sbux', name: 'スターバックス ' + name, label: name, coordinate: { latitude: lat, longitude: lng }, type: 'ドライブスルーのあるスターバックス', url, rows: [['住所', address]] }));
// ticket=極楽湯の株主優待券が使えるか（極楽湯のお店だけ）。使えるお店は地図の名前に［優待］を付ける
const readOnsen = data => data.map(([name, lat, lng, address, url, rough, ticket]) => ({ kind: 'onsen', name, label: name + (ticket?.startsWith('使えます') ? '［優待］' : ''), coordinate: { latitude: lat, longitude: lng }, type: '温泉・温浴施設', url,
  rows: [...(ticket ? [['極楽湯の株主優待券', ticket]] : []), ['住所', address], ...(rough ? [['注意', '位置はおおよそです。行く前に確認してください。']] : [])] }));
const readRv = data => data.map(([name, lat, lng, address, url, rough]) => ({ kind: 'rv', name, label: name, coordinate: { latitude: lat, longitude: lng }, type: '車中泊ができる駐車場', url,
  rows: [...(address ? [['場所', address]] : []), ...(rough ? [['注意', '位置はおおよそです。行く前に確認してください。']] : [])] }));
const readSpots = data => {
  const all = data.map(([name, kind, lat, lng, level, heritage]) => ({ kind: 'spot', level, name, label: name, coordinate: { latitude: lat, longitude: lng }, type: kind, rows: heritage ? [['登録', '世界遺産に含まれる']] : [] }));
  return { best: all.filter(s => s.level === 2), sights: all.filter(s => s.level === 1) };
};
// ── 電車（路線と駅）。データが大きいので、初めて表示するときに読み込む ──
const RAIL = [['新幹線', '#2b50b8', '#8fb0ff'], ['JR', '#4a5261', '#c3cad6'], ['地下鉄', '#8a3ab9', '#d3a0f2'], ['私鉄など', '#c2305f', '#ff9dbb']];
let railLines = [], railLoad;
const railData = () => ({ type: 'FeatureCollection', features: railLines.map(([k, name, parts]) => ({ type: 'Feature', properties: { k, name }, geometry: { type: 'MultiLineString', coordinates: parts } })) });
const showRail = () => {
  $('rail-key').hidden = !on.has('rail');
  if (!on.has('rail')) return null;
  return railLoad ||= fetch('rail.json').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => {
    railLines = d.lines.map(([k, name, parts]) => [k, name, parts.map(p => decode(p, 1e5))]);
    roads.rail = d.stations.map(([name, lat, lng, lines]) => ({ kind: 'rail', name: name + '駅', label: name, big: lines.length, coordinate: { latitude: lat, longitude: lng }, type: '駅', rows: lines.length ? [['近くを通る路線', lines.join('、')]] : [] }));
    map.getSource('rail-line')?.setData(railData()); map.getSource('rail')?.setData(roadData('rail'));
  }).catch(() => { railLoad = null; toast('電車のデータを読み込めませんでした。「電車」をもう一度押してください。'); });
};
$('rail-key').innerHTML = RAIL.map(([name, , ], i) => `<span class="rail${i}">${name}</span>`).join('');
const readRoads = data => {
  const at = (lat, lng) => ({ latitude: lat, longitude: lng });
  return {
    sapa: data.sapa.map(([name, way, lat, lng, road]) => ({ kind: 'sapa', photo: name + '|' + lat, name: name + (way ? `（${way}）` : ''), label: name + (way ? '\n' + way : ''), way, sa: name.endsWith('SA'), coordinate: at(lat, lng), type: name.endsWith('SA') ? 'サービスエリア' : 'パーキングエリア', rows: road ? [['道路', road]] : [] })),
    names: data.names || [],
    entrances: data.entrances.map(([name, lat, lng, sure, to]) => ({ kind: 'entrances', name: !name ? '高速入口' : sure ? name + ' 入口' : name + '付近の入口', label: name && sure ? name + ' 入口' : '入口', coordinate: at(lat, lng), type: '高速道路の入口',
      rows: [...to.map(([road, next]) => [road || '高速道路', next ? '次は ' + next : '']), ...(sure === 2 ? [['種類', 'スマートIC（ETC専用）']] : [])] })),
  };
};

// ── 経路の比較（Valhalla の公開サーバー。渋滞は含まない） ──
const viaButton = () => {
  const added = vias.find(v => sameAt(v.coordinate, target)), now = added?.stay || stay;
  return (selected && !onDest() ? `<div id="stay" role="group" aria-label="経由地にするときの充電時間"><span>充電時間</span>${STAYS.map(m => `<button data-stay="${m}" aria-pressed="${m === now}">${m}分</button>`).join('')}</div>` : '') + `<button id="addvia" class="${dest && !onDest() && !added ? 'main' : ''}">${added ? '経由地から外す' : onDest() ? 'ここを経由地に変える' : '＋ 経由地に追加'}</button>`;
};
const calcText = () => dest && !onDest() ? '目的地をここに変えて比べる' : dest?.busy ? '経路を計算中…' : routes.length ? '計算し直す' : '所要時間と料金を比べる';
const routeBox = () => `<div id="route"><div id="vias">${stops().map((v, i) =>
  `<div><i class="via">${i + 1}</i><span>${esc(v.name)}${v.stay ? `<label>充電 <select data-i="${i}" aria-label="${esc(v.name)}での充電時間">${STAYS.map(m => `<option value="${m}"${m === v.stay ? ' selected' : ''}>${m}分</option>`).join('')}</select></label>` : ''}</span>${i ? `<button data-do="up" data-i="${i}" aria-label="${esc(v.name)}を先にする">↑</button>` : ''}<button data-do="del" data-i="${i}" aria-label="${esc(v.name)}を経由地から外す">×</button></div>`).join('')}</div>
  <button id="calc" class="${dest && !onDest() ? 'sub' : 'main'}"${onDest() && dest.busy ? ' disabled' : ''}>${calcText()}</button><div id="routes"></div></div>`;
const showCalc = () => { if (onDest() && $('calc')) { $('calc').disabled = dest.busy; $('calc').textContent = calcText(); } };
const clearRoutes = () => { routes = []; routeIndex = 0; drawRoutes(); };
const decode = (text, unit = 1e6) => { // Valhalla は小数6桁の polyline
  const out = []; let i = 0, lat = 0, lng = 0;
  const next = () => { let b, shift = 0, v = 0; do { b = text.charCodeAt(i++) - 63; v |= (b & 31) << shift; shift += 5; } while (b >= 32); return v & 1 ? ~(v >> 1) : v >> 1; };
  while (i < text.length) { lat += next(); lng += next(); out.push([lng / unit, lat / unit]); }
  return out;
};
async function ask(from, to, options, { alternates, avoid } = {}) {
  const point = c => ({ lat: c.latitude, lon: c.longitude });
  const body = { locations: [point(from), ...vias.map(v => point(v.coordinate)), point(to)], costing: 'auto', costing_options: { auto: options }, directions_type: 'none', units: 'kilometers', ...(alternates && !vias.length && { alternates }), ...(avoid?.length && { exclude_locations: avoid }) };
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 25000);
  try {
    const r = await fetch('https://valhalla1.openstreetmap.de/route?json=' + encodeURIComponent(JSON.stringify(body)), { signal: stop.signal });
    if (!r.ok) throw new Error(r.status);
    const data = await r.json();
    return [data, ...(data.alternates || [])].map(({ trip }) => ({ time: trip.summary.time, km: trip.summary.length, toll: trip.summary.has_toll, highway: trip.summary.has_highway, ferry: trip.summary.has_ferry, shapes: trip.legs.map(l => l.shape), legs: trip.legs.map(l => l.summary.time), fast: trip.legs.map(l => l.summary.has_toll || l.summary.has_highway), kms: trip.legs.map(l => l.summary.length), line: trip.legs.flatMap(l => decode(l.shape)) }));
  } finally { clearTimeout(timer); }
}
// 経路が通る道路を1本ずつ調べて、高速料金の目安を出す
async function trace(shape, signal) {
  const attributes = ['edge.names', 'edge.road_class', 'edge.length', 'edge.toll', 'edge.begin_shape_index', 'edge.end_shape_index', 'shape'];
  for (const shape_match of ['edge_walk', 'map_snap']) { // 完全一致でたどれない経路は、近い道路に合わせて調べる
    const res = await fetch('https://valhalla1.openstreetmap.de/trace_attributes', { method: 'POST', signal, body: JSON.stringify({
      encoded_polyline: shape, costing: 'auto', shape_match, units: 'kilometers', filters: { action: 'include', attributes } }) });
    if (res.ok) { const data = await res.json(); return { edges: data.edges, line: decode(data.shape || shape) }; }
    if (res.status !== 400) throw new Error(res.status);
  }
  throw new Error('trace');
}
async function addToll(r) {
  if (!r.toll) { r.fee = { yen: 0, items: [], missing: [], km: 0, companies: [] }; return; }
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 45000);
  try {
    // 高速も有料道路も通らない区間は調べず、一般道1本として扱う。サーバーに負担をかけないよう、同時に調べるのは3区間まで
    const parts = r.shapes.map((shape, i) => { if (r.fast[i]) return null; const line = decode(shape); return { line, edges: [{ length: r.kms[i], road_class: 'local', toll: false, names: [], begin_shape_index: 0, end_shape_index: line.length - 1 }] }; });
    const rest = parts.flatMap((p, i) => p ? [] : [i]);
    await Promise.all([0, 1, 2].map(async () => { while (rest.length) { const i = rest.shift(); parts[i] = await trace(r.shapes[i], stop.signal); } }));
    r.trace = { edges: [], line: [] }; // 経由地ごとに分かれた区間をつなげる
    for (const p of parts) {
      const shift = r.trace.line.length;
      r.trace.edges.push(...p.edges.map(e => ({ ...e, begin_shape_index: e.begin_shape_index + shift, end_shape_index: e.end_shape_index + shift })));
      r.trace.line.push(...p.line);
    }
    r.fee = tollOf(r.trace.edges, r.trace.line);
    if (!r.fee.items.length && !r.fee.missing.length) r.toll = false; // 無料の道の一部に有料の印が残っているだけ
  } catch { r.fee = null; } finally { clearTimeout(timer); }
}
const price = v => v.toLocaleString('ja-JP') + '円';
const feeText = r => r.fee === undefined ? '料金を計算中…' : !r.fee ? '料金は計算できませんでした'
  : !r.toll ? '高速料金 0円' : r.fee.items.length ? '約' + price(r.fee.yen) + (r.fee.missing.length ? '＋α' : '') : '料金は不明';
const same = (a, b) => Math.abs(a.time - b.time) < 60 && Math.abs(a.km - b.km) < .5;
const WIDE = { use_highways: .5, use_tolls: 0, maneuver_penalty: 60, service_penalty: 120 }; // 曲がる回数と細い道を減らす
const WIDE_HIGHWAY = { ...WIDE, use_highways: 1, use_tolls: 1 }; // 高速までの一般道も、細い道と曲がる回数を減らす
async function findRoutes() {
  if (!here) { toast('現在地が必要です。右上の矢印ボタンを押して、位置情報を許可してください。'); return; }
  vias = vias.filter(v => !sameAt(v.coordinate, target));
  const to = target, from = here, trip = dest, run = trip.run = {};
  clearRoutes(); trip.busy = true; showTrip(); trip.open();
  const list = [], gone = () => dest !== trip || trip.run !== run; // ほかの場所を見ていても、計算は続ける
  // 同じ道になったときは、1件にまとめて両方の名前を付ける
  const add = (name, r, merge) => {
    if (!r) return;
    const twin = list.find(x => same(x, r));
    if (!twin) list.push({ ...r, name }); else if (merge) twin.name += '・' + name;
  };
  let failed = null;
  try {
    const [best, ...others] = await ask(from, to, { use_highways: 1, use_tolls: 1 }, { alternates: 2 }); if (gone()) return;
    add(best.highway || best.toll ? '高速優先' : 'おすすめ', best);
    const [both] = best.highway || best.toll ? await ask(from, to, WIDE_HIGHWAY).catch(() => []) : []; if (gone()) return;
    if (both?.highway || both?.toll) add('大通り＋高速', both, true);
    const [broad] = await ask(from, to, WIDE).catch(() => []); if (gone()) return;
    add('大通り優先', broad, true);
    const [local] = await ask(from, to, { use_highways: 0, use_tolls: 0 }).catch(() => []); if (gone()) return;
    if (local) add(local.highway || local.toll ? '一般道優先' : '一般道のみ', local, true);
    others.forEach(r => { if (list.length < 5) add('別ルート', r); });
    if (list.length < 3) { const [short] = await ask(from, to, { shortest: true }).catch(() => []); if (gone()) return; add('距離が最短', short); }
  } catch (e) { failed = e; }
  if (gone()) return;
  trip.busy = false;
  if (failed) { showCalc(); toast('経路を計算できませんでした。混雑しているか、車で行けない場所の可能性があります。'); return; }
  const best = list[0], mine = routes = list.sort((a, b) => a.time - b.time); routeIndex = 0;
  showCalc(); showRoutes(); if (onDest()) fitRoutes();
  for (const r of [...mine]) { await addToll(r); if (routes !== mine) return; showRoutes(); }
  // 安い高速・1社だけは、ボタンを押したときだけ探す
  if (best.toll && best.fee) { mine.more = { from, to, best, pool: null, busy: '', done: {}, notes: [] }; showRoutes(); }
}
const SEEK = { cheap: '安い高速を探す', single: '1社だけの高速を探す' };
// 料金を控えめにした経路と、ほかの会社の道路を避けた経路を候補にして、実際の料金で比べる。候補は2つの検索で使い回す。
async function seek(kind) {
  const mine = routes, more = mine.more, stale = () => routes !== mine;
  if (!more || more.busy) return;
  const { from, to, best } = more, free = mine.find(r => !r.toll); // 早い順に並んでいる
  more.busy = kind; showRoutes();
  const pool = more.pool ||= mine.filter(r => r.toll && r.fee);
  let failed = false;
  const attempt = async (options, avoid) => {
    let r; try { [r] = await ask(from, to, options, { avoid }); } catch (e) { failed ||= e.message !== '400'; return null; } // 400 は経路なし
    if (stale()) return null;
    const twin = pool.find(x => same(x, r)); if (twin) return twin;
    await addToll(r); if (r.toll && !r.fee) failed = true;
    if (!r.toll || !r.fee) return null;
    pool.push(r); return r;
  };
  if (kind === 'cheap') for (const use_tolls of [.45, .38]) { await attempt({ use_highways: 1, use_tolls }); if (stale()) return; }
  if (!more.companies && best.fee.companies.length > 1) {
    for (const company of best.fee.companies.slice(0, 2)) {
      let avoid = [], r = best;
      for (let i = 0; i < 5 && r && r.time < best.time * 1.5; i++) {
        const next = otherCompanies(r.trace.edges, r.trace.line, company); if (!next.length) break;
        avoid = [...avoid, ...next].slice(-50); // サーバーの上限
        r = await attempt({ use_highways: 1, use_tolls: .8 }, avoid); if (stale()) return;
      }
    }
    more.companies = !failed;
  }
  // 高速をほとんど使わない、遠回りすぎる、無料の道と時間が変わらない、料金が一部不明、のどれかなら勧めない
  let found = pool.filter(r => r.fee.items.length && !r.fee.missing.length && !r.ferry === !best.ferry
    && r.fee.km > r.km * .35 && r.time < best.time * 1.5 && (!free || r.time < free.time * .85) && (kind === 'cheap' || r.fee.companies.length === 1))
    .sort((a, b) => a.fee.yen - b.fee.yen || a.time - b.time)[0];
  // すでに一覧にある有料ルートのほうが安ければ、そちらを安い高速とする
  if (kind === 'cheap' && found) for (const r of mine) if (r.toll && r.fee?.items.length && !r.fee.missing.length && r.fee.yen < found.fee.yen) found = r;
  more.busy = '';
  if (failed && !found) { showRoutes(); toast('検索が途中で失敗しました。少し待ってから、もう一度お試しください。'); return; }
  more.done[kind] = true;
  if (found) {
    const name = kind === 'cheap' ? '安い高速' : found.fee.companies[0] + 'だけ';
    if (mine.includes(found)) found.name += '・' + name; else { found.name = name; mine.push(found); }
    mine.sort((a, b) => a.time - b.time); routeIndex = mine.indexOf(found);
  } else more.notes.push(kind === 'cheap' ? 'ほどよい安い高速ルートは見つかりませんでした。' : '1社の高速だけで行ける、ほどよいルートは見つかりませんでした。');
  showRoutes();
  if (found && onDest()) $('routes').querySelector(`[data-route="${routeIndex}"]`).scrollIntoView({ block: 'nearest' });
}
const seekBox = more => {
  if (!more) return '';
  const kinds = Object.keys(SEEK).filter(k => !more.done[k] && (k === 'cheap' || more.best.fee.companies.length > 1));
  return `<div class="seek">${kinds.map(k => `<button data-seek="${k}"${more.busy ? ' disabled' : ''}>${more.busy === k ? '探しています…' : SEEK[k]}</button>`).join('')}</div>${more.notes.map(n => `<p class="wait">${n}</p>`).join('')}`;
};
const minutes = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + '分' : Math.floor(m / 60) + '時間' + (m % 60 ? m % 60 + '分' : ''); };
// 選んだ経路が通る高速（1km以上）を、地図と同じ色の丸を付けて順に並べる
const clock = seconds => { const d = new Date(Date.now() + seconds * 1000); return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); };
const viaTimes = r => { let t = 0; return r && vias.length ? `<div class="box"><dl>${vias.map((v, i) => `<dt>${i + 1}. ${esc(v.name)}</dt><dd>${clock(t += r.legs[i])} 着${v.stay ? ` → ${clock(t += v.stay * 60)} 発` : ''}</dd>`).join('')}</dl></div>` : ''; };
const highwayList = r => {
  const seen = new Map();
  for (const e of r?.trace?.edges || []) {
    const names = e.names || [], name = names.find(n => /高速|自動車道|道路$|バイパス|アクアライン/.test(n) && /[ぁ-んァ-ヶ一-龠]/.test(n));
    if (e.road_class !== 'motorway' || !name) continue;
    const x = seen.get(name) || { km: 0, ref: names.find(n => /^[EC]?\d+A?$/.test(n)) }; x.km += e.length; seen.set(name, x);
  }
  const list = [...seen].filter(([, x]) => x.km >= 1);
  return list.length ? `<div class="box ways"><h3>通る高速</h3><ol>${list.map(([n, x]) => `<li><i style="background:${GREENS[greenOf(n, x.ref)][dark.matches ? 1 : 0]}"></i>${esc(n)}<small>${x.km.toFixed(0)} km</small></li>`).join('')}</ol></div>` : '';
};
const feeDetail = r => !r?.toll || !r.fee ? '' : `<div class="box"><dl>${r.fee.items.map(i => `<dt>${i.name}</dt><dd>約${price(i.yen)}</dd>`).join('')}${r.fee.missing.map(n => `<dt>${esc(n)}</dt><dd>計算対象外</dd>`).join('')}</dl></div>
  <small>ETC・普通車の通常料金をもとにした概算です。休日・深夜などの割引や乗継割引は含みません。正確な額は<a href="https://www.driveplaza.com/dp/SearchTop" target="_blank" rel="noopener">ドラぷら</a>などで確認してください。</small>`;
function showRoutes() {
  if (!onDest() || !$('routes')) { drawRoutes(); return; }
  $('routes').innerHTML = routes.map((r, i) => {
    const wait = staying(), at = new Date(Date.now() + (r.time + wait) * 1000), days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
    return `<button data-route="${i}" aria-pressed="${i === routeIndex}"><b>${minutes(r.time + wait)}</b><span>${r.name}</span><small>${days ? (days === 1 ? '翌日 ' : days + '日後 ') : ''}${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')} 着</small><small>${r.km.toFixed(r.km < 10 ? 1 : 0)} km ・ ${r.toll ? '有料道路あり' : '有料道路なし'}</small>${wait ? `<small class="charge">運転 ${minutes(r.time)} ＋ 充電 ${minutes(wait)}</small>` : ''}<small class="fee">${feeText(r)}${r.ferry ? "（フェリー代は別）" : ""}</small>${selected && openAt(selected, at) === false ? '<small class="warn">到着時は営業時間外です</small>' : ''}</button>`;
  }).join('') + seekBox(routes.more) + viaTimes(routes[routeIndex]) + highwayList(routes[routeIndex]) + feeDetail(routes[routeIndex]) + `<small style="margin-top:8px">${staying() ? '渋滞を含まない目安です。充電時間は、経由地で選んだ分だけ足しています。' : '渋滞と充電時間を含まない目安です。'}${here && target ? `<a href="${googleRoute(at(target))}" target="_blank" rel="noopener">いまの渋滞を含めた時間をGoogleマップで見る</a><br>` : ''}同じ道になった経路は1件にまとめています。</small>`;
  $('routes').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.seek) { seek(b.dataset.seek); return; } routeIndex = +b.dataset.route; showRoutes(); $('routes').querySelector(`[data-route="${routeIndex}"]`).focus({ preventScroll: true }); };
  drawRoutes(); keep();
}
function drawRoutes() {
  map.getSource('routes')?.setData({ type: 'FeatureCollection', features: routes.map((r, i) => ({ type: 'Feature', properties: { on: i === routeIndex }, geometry: { type: 'LineString', coordinates: r.line } })) });
}
function fitRoutes() {
  const box = new maplibregl.LngLatBounds(); routes.forEach(r => r.line.forEach(p => box.extend(p)));
  map.fitBounds(box, { padding: { top: 60, bottom: 24, left: 24, right: 70 }, bearing: 0 });
}
let marker = null;
function showMarker(c) { marker?.remove(); marker = c && new maplibregl.Marker({ color: '#8a3ab9' }).setLngLat([c.longitude, c.latitude]).addTo(map); }

// ── 地図 ──
const map = new maplibregl.Map({
  container: 'map', style: { version: 8, sources: {}, layers: [] }, bounds: JAPAN, maxZoom: 19, attributionControl: false,
});
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-left');
map.touchZoomRotate.enableRotation();
// 2D＝真上から見る（傾きを止め、建物は平らな形で描く）。3D＝斜めから見て、建物を立体で描く。ボタンには切り替え先を書く
let is2D = true;
const showBuildings = () => {
  if (!map.getLayer('building-3d')) return;
  map.setLayoutProperty('building-3d', 'visibility', is2D ? 'none' : 'visible');
  map.setLayerZoomRange('building', 13, is2D ? 24 : 14);
};
const setFlat = (on, move = true) => {
  is2D = on; $('tilt').textContent = on ? '3D' : '2D';
  $('tilt').setAttribute('aria-label', on ? '立体（3D）の地図に切り替え' : '真上から見る地図（2D）に切り替え');
  showBuildings();
  if (!on) map.setMaxPitch(60);
  const lock = () => { if (is2D) map.setMaxPitch(0); };
  if (!move) return lock();
  map.easeTo(on ? { pitch: 0, bearing: 0, duration: 500 } : { pitch: 55, zoom: Math.max(map.getZoom(), 15), duration: 700 });
  if (on) map.once('moveend', lock);
};
map.setMaxPitch(0);
$('tilt').onclick = () => { setFlat(!is2D); keep(); };
const geojson = (n, every) => ({ type: 'FeatureCollection', features: stations.filter(s => s.network === n && (every || usable(s))).map(s => ({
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
// 角丸の標識: SA は青い「S」、PA は青い「P」、高速の入口は緑の上向き矢印
const sign = (color, draw) => {
  const c = document.createElement('canvas'); c.width = c.height = 56; const g = c.getContext('2d');
  g.shadowColor = '#0006'; g.shadowBlur = 5; g.fillStyle = '#fff'; g.beginPath(); g.roundRect(5, 5, 46, 46, 12); g.fill();
  g.shadowColor = 'transparent'; g.fillStyle = color; g.beginPath(); g.roundRect(9, 9, 38, 38, 9); g.fill();
  g.fillStyle = '#fff'; draw(g); return g.getImageData(0, 0, 56, 56);
};
// お気に入りの星。「おすすめ」（四角の中の白い星）と見分けられるよう、黄色い大きな星にする
const favStar = () => {
  const c = document.createElement('canvas'); c.width = c.height = 76; const g = c.getContext('2d'), star = new Path2D(STAR);
  g.translate(38, 40); g.scale(2, 2); g.translate(-28, -29); g.lineJoin = 'round'; g.shadowColor = '#0007'; g.shadowBlur = 5;
  g.strokeStyle = '#5c3d00'; g.lineWidth = 4.5; g.stroke(star); g.shadowColor = 'transparent'; g.strokeStyle = '#fff'; g.lineWidth = 2.6; g.stroke(star); g.fillStyle = '#ffc400'; g.fill(star);
  return g.getImageData(0, 0, 76, 76);
};
// 高速の名前の札。文字の長さに合わせて伸びる
const plate = color => {
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(0, 0, 32, 32, 9); g.fill();
  g.fillStyle = color; g.beginPath(); g.roundRect(3, 3, 26, 26, 7); g.fill(); return g.getImageData(0, 0, 32, 32);
};
const STAR = 'M28 12l4.700 10.300 11.300 1.200-8.500 7.500 2.500 11L28 36.300 18 42l2.500-11-8.500-7.500 11.300-1.200z';
const letter = t => sign('#1f5fbf', g => { g.font = '700 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 28.5, 30); });
const SIGNS = {
  sapa: () => letter('P'), sa: () => letter('S'),
  best: () => sign('#d9480f', g => g.fill(new Path2D(STAR))),
  sights: () => sign('#a8620a', g => { g.fill(new Path2D('M14 23h6l3-4h10l3 4h6v18H14z')); g.fillStyle = '#a8620a'; g.beginPath(); g.arc(28, 31, 6, 0, 7); g.fill(); }),
  food: () => sign('#b5179e', g => { g.fill(new Path2D('M19 13h2v8h1.500v-8h2v8H26v-8h2v9q0 3-3 4v16h-3V26q-3-1-3-4zM33 13q5 2 5 10v5h-2v14h-3z')); }),
  rv: () => sign('#0f766e', g => { g.fill(new Path2D('M12 18q0-3 3-3h19q3 0 3 3v4h3l5 7v7h-4a4 4 0 0 1-8 0H24a4 4 0 0 1-8 0h-4z')); g.fillStyle = '#0f766e'; g.fillRect(16, 19, 7, 6); g.fillRect(26, 19, 7, 6); }),
  coin: () => sign('#26282d', g => { g.fillStyle = '#ffd21f'; g.font = 'bold 32px -apple-system, "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', 28, 30); }),
  sbux: () => sign('#1f6b34', g => { g.fill(new Path2D('M18 20h20l-2.6 22H20.6zM16 15h24v4H16zM20 12h16v2H20z')); g.fillStyle = '#1f6b34'; g.fillRect(19.6, 26, 16.8, 7); }),
  onsen: () => sign('#3b4fb8', g => { g.fill(new Path2D('M12 29h32q0 14-16 14T12 29z')); g.strokeStyle = '#fff'; g.lineWidth = 3; g.lineCap = 'round'; for (const x of [20, 28, 36]) g.stroke(new Path2D(`M${x} 25q-4-3 0-6t0-6`)); }),
  rail: () => sign('#4a5261', g => { g.beginPath(); g.roundRect(18, 13, 20, 24, 6); g.fill(); g.fill(new Path2D('M20 38h4l-3 5h-4zM36 38h-4l3 5h4z')); g.fillStyle = '#4a5261'; g.fillRect(21, 18, 14, 8); g.beginPath(); g.arc(23.5, 32, 2, 0, 7); g.arc(32.500, 32, 2, 0, 7); g.fill(); }),
  entrances: () => sign('#0b7a4b', g => g.fill(new Path2D('M28 14 41 28H33V42H23V28H15z'))),
};
const roadData = n => ({ type: 'FeatureCollection', features: roads[n].map((r, i) => ({ type: 'Feature', properties: { i, label: r.label, sa: r.sa, big: r.big || 0 }, geometry: { type: 'Point', coordinates: [r.coordinate.longitude, r.coordinate.latitude] } })) });
const isToll = name => TOLL_NAME.some(w => name.includes(w)); // 高速と同じ規格の有料道路（箕面有料道路など）
const nameData = () => ({ type: 'FeatureCollection', features: roads.names.filter(([name]) => !isToll(name)).map(([name, ref, lat, lng, rank]) => ({ type: 'Feature',
  properties: { text: (/^[EC]\d/.test(ref) ? ref + ' ' : '') + name, green: greenOf(name, ref), rank }, geometry: { type: 'Point', coordinates: [lng, lat] } })) });
const tollData = () => ({ type: 'FeatureCollection', features: [...roads.tolls.filter(([name]) => !roads.names.some(([n]) => n === name)), ...roads.names.filter(([name]) => isToll(name)).map(([name, , lat, lng, rank]) => [name, lat, lng, Math.max(0, rank - 1)])]
  .map(([text, lat, lng, rank]) => ({ type: 'Feature', properties: { text, rank }, geometry: { type: 'Point', coordinates: [lng, lat] } })) });
// 地図にもともと書かれている有料道路の名前は隠し、オン・オフできる青い札だけにする
let tollHidden = false;
const hideTollLabels = () => {
  if (tollHidden || !roads.tolls.length || !roads.names.length || !map.getSource('tolls')) return;
  const names = [...new Set(tollData().features.map(f => f.properties.text))];
  for (const l of map.getStyle().layers) if (l.type === 'symbol' && l['source-layer'] === 'transportation_name') {
    const free = ['!', ['in', ['to-string', ['coalesce', ['get', 'name:ja'], ['get', 'name'], '']], ['literal', names]]];
    map.setFilter(l.id, l.filter ? ['all', l.filter, free] : free);
  }
  tollHidden = true;
};
const inTurn = (zoom, size) => ['step', ['zoom'], '', zoom, size];
// 広域では充電スポットの印を小さくする
const byZoom = (...sizes) => ['interpolate', ['linear'], ['zoom'], ...[5, 8, 11, 13].flatMap((z, i) => [z, sizes[i]])];
function addStations() {
  const under = map.getStyle().layers.find(l => l.type === 'symbol')?.id, tint = RAIL.flatMap((r, i) => i < 3 ? [i, r[dark.matches ? 2 : 1]] : r[dark.matches ? 2 : 1]);
  map.addSource('rail-line', { type: 'geojson', data: railData() });
  const railWidth = k => ['interpolate', ['linear'], ['zoom'], 5, k ? .5 : 1.4, 9, k ? 1.3 : 2.4, 13, k ? 2.6 : 3.6, 16, 5];
  for (const [id, filter, width, minzoom] of [['rail-local', ['>', ['get', 'k'], 0], railWidth(1), 7], ['rail-fast', ['==', ['get', 'k'], 0], railWidth(0), 4]])
    map.addLayer({ id, type: 'line', source: 'rail-line', minzoom, filter, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['match', ['get', 'k'], ...tint], 'line-width': width } }, under);
  map.addLayer({ id: 'rail-name', type: 'symbol', source: 'rail-line', minzoom: 11, layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5 },
    paint: { 'text-color': ['match', ['get', 'k'], ...tint], 'text-halo-color': dark.matches ? '#1c1d20' : '#fff', 'text-halo-width': 1.8 } });
  map.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const round = { 'line-cap': 'round', 'line-join': 'round' }, main = ['==', ['get', 'on'], true];
  map.addLayer({ id: 'route-other', type: 'line', source: 'routes', filter: ['!', main], layout: round, paint: { 'line-color': '#7d95b5', 'line-width': 5, 'line-opacity': .8 } });
  map.addLayer({ id: 'route-edge', type: 'line', source: 'routes', filter: main, layout: round, paint: { 'line-color': '#ffffff', 'line-width': 10 } });
  map.addLayer({ id: 'route-main', type: 'line', source: 'routes', filter: main, layout: round, paint: { 'line-color': '#0a7aff', 'line-width': 6 } });
  drawRoutes();
  const font = ['Noto Sans Bold']; showBuildings();
  for (const [name, image] of [['pin-off', pin('#74747a')], ...Object.keys(NET).flatMap(n => [['pin-' + n, pin(NET[n][2])], ['big-' + n, pin(NET[n][2], true)], ['badge-' + n, badge(NET[n][2])]])])
    if (!map.hasImage(name)) map.addImage(name, image, { pixelRatio: 2 });
  for (const n in SIGNS) if (!map.hasImage('sign-' + n)) map.addImage('sign-' + n, SIGNS[n](), { pixelRatio: 2 });
  for (const n in ROAD) {
    map.addSource(n, { type: 'geojson', data: roadData(n) });
  }
  const roadLayer = (id, source, minzoom, named, filter) => map.addLayer({ id, type: 'symbol', source, minzoom, ...(filter && { filter }),
    layout: { 'icon-image': 'sign-' + (id === 'sa-pin' ? 'sa' : source), 'icon-size': source === 'entrances' ? ['interpolate', ['linear'], ['zoom'], 10.5, .55, 12, .7, 14, 1] : ['interpolate', ['linear'], ['zoom'], 8, .7, 13, 1], 'icon-padding': 0, 'icon-allow-overlap': source === 'sapa' ? ['step', ['zoom'], false, 11, true] : false, 'text-field': inTurn(named, ['get', 'label']), 'text-font': font, 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 1.1], 'text-optional': true, 'text-max-width': 9 },
    paint: { 'text-color': { sapa: ['#174a96', '#a9ccff'], entrances: ['#086040', '#8fe0b8'], best: ['#a83208', '#ffb38f'], sights: ['#7a4505', '#f0c27a'], food: ['#8f0f7c', '#ff9fec'], rv: ['#0b5d56', '#7fe0d4'], sbux: ['#1a5a2b', '#93dba4'], onsen: ['#303f98', '#b4c0ff'], coin: ['#33363d', '#ffe27a'], rail: ['#333a47', '#d5dae3'] }[source][dark.matches ? 1 : 0], 'text-halo-color': dark.matches ? '#1c1d20' : '#fff', 'text-halo-width': 1.6 } });
  GREENS.forEach((c, i) => { if (!map.hasImage('way-' + i)) map.addImage('way-' + i, plate(c[2]), { pixelRatio: 2, stretchX: [[14, 18]], stretchY: [[14, 18]], content: [8, 6, 24, 26] }); });
  map.addSource('names', { type: 'geojson', data: nameData() });
  // 札は広域ではまばらに、拡大するほど多く出す
  for (const [rank, minzoom] of [[4, 12], [3, 10.7], [2, 9.5], [1, 8.2], [0, 6.8]]) map.addLayer({ id: 'way-name-' + rank, type: 'symbol', source: 'names', minzoom, filter: ['==', ['get', 'rank'], rank],
    layout: { 'icon-image': ['concat', 'way-', ['get', 'green']], 'icon-text-fit': 'both', 'icon-text-fit-padding': [1, 2, 1, 2], 'icon-padding': 5, 'text-padding': 5, 'text-field': ['get', 'text'], 'text-font': font,
      'text-size': ['interpolate', ['linear'], ['zoom'], 7, 10, 13, 12.5], 'text-max-width': 30, 'text-variable-anchor': ['center', 'left', 'right', 'top', 'bottom'], 'text-radial-offset': .9 }, paint: { 'text-color': '#fff' } });
  if (!map.hasImage('toll-plate')) map.addImage('toll-plate', plate('#1454b8'), { pixelRatio: 2, stretchX: [[14, 18]], stretchY: [[14, 18]], content: [8, 6, 24, 26] });
  map.addSource('tolls', { type: 'geojson', data: tollData() }); tollHidden = false; hideTollLabels();
  for (const [rank, minzoom] of [[3, 12.5], [2, 11.5], [1, 10.3], [0, 8.5]]) map.addLayer({ id: 'toll-name-' + rank, type: 'symbol', source: 'tolls', minzoom, filter: ['==', ['get', 'rank'], rank],
    layout: { 'icon-image': 'toll-plate', 'icon-text-fit': 'both', 'icon-text-fit-padding': [1, 2, 1, 2], 'icon-padding': 5, 'text-padding': 5, 'text-field': ['get', 'text'], 'text-font': font,
      'text-size': ['interpolate', ['linear'], ['zoom'], 7, 10, 13, 12.5], 'text-max-width': 30, 'text-variable-anchor': ['center', 'left', 'right', 'top', 'bottom'], 'text-radial-offset': .9 }, paint: { 'text-color': '#fff' } });
  roadLayer('rail-pin', 'rail', 12.3, 13, ['<', ['get', 'big'], 3]);
  roadLayer('sights-pin', 'sights', 9.5, 11);
  roadLayer('best-pin', 'best', 7, 9);
  roadLayer('food-pin', 'food', 8.5, 11.5);
  roadLayer('coin-pin', 'coin', COIN_ZOOM, 16);
  roadLayer('rv-pin', 'rv', 5, 10.5);
  roadLayer('sbux-pin', 'sbux', 6, 11);
  roadLayer('onsen-pin', 'onsen', 6, 11);
  roadLayer('rail-big', 'rail', 10.3, 11, ['>=', ['get', 'big'], 3]);
  roadLayer('entrances-pin', 'entrances', 10.5, 12);
  roadLayer('pa-pin', 'sapa', 9.5, 10.5, ['!', ['get', 'sa']]);
  roadLayer('sa-pin', 'sapa', 7.5, 9.5, ['get', 'sa']);
  for (const n in NET) {
    map.addSource(n, { type: 'geojson', data: geojson(n), cluster: true, clusterRadius: 46, clusterMaxZoom: 12 });
    map.addLayer({ id: n + '-cluster', type: 'symbol', source: n, filter: ['has', 'point_count'],
      layout: { 'icon-image': 'badge-' + n, 'icon-size': byZoom(.5, .58, .8, 1), 'icon-allow-overlap': true, 'text-field': ['get', 'point_count_abbreviated'], 'text-font': font, 'text-size': byZoom(9, 10, 12, 14), 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } });
    map.addLayer({ id: n + '-pin', type: 'symbol', source: n, filter: ['!', ['has', 'point_count']],
      layout: { 'icon-image': ['case', ['get', 'off'], 'pin-off', 'pin-' + n], 'icon-size': byZoom(.45, .55, .8, 1), 'icon-allow-overlap': true } });
  }
  map.addSource('all', { type: 'geojson', data: { type: 'FeatureCollection', features: Object.keys(NET).flatMap(n => geojson(n, true).features.map(f => ({ ...f, properties: { ...f.properties, n } }))) } });
  map.addLayer({ id: 'selected', type: 'symbol', source: 'all', filter: ['==', ['get', 'id'], selected ? selected.id : ''],
    layout: { 'icon-image': ['concat', 'big-', ['get', 'n']], 'icon-allow-overlap': true } });
  if (!map.hasImage('fav-star')) map.addImage('fav-star', favStar(), { pixelRatio: 2 });
  map.addSource('fav', { type: 'geojson', data: favData() });
  map.addLayer({ id: 'fav-pin', type: 'symbol', source: 'fav', layout: { 'icon-image': 'fav-star', 'icon-size': byZoom(.6, .7, .9, 1), 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'text-field': inTurn(11, ['get', 'label']), 'text-font': font, 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 1.3], 'text-optional': true, 'text-max-width': 9 },
    paint: { 'text-color': dark.matches ? '#ffd96b' : '#7a5200', 'text-halo-color': dark.matches ? '#1c1d20' : '#fff', 'text-halo-width': 1.6 } });
  applyFilter();
}
const COIN_ZOOM = 13;
let coinLoad = null; // コインパーキングは、初めて表示するときに読み込む
const showCoin = () => {
  if (!on.has('coin') || coinLoad) return coinLoad;
  return coinLoad = fetch('coin_parking.json').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => { roads.coin = readCoin(d); map.getSource('coin')?.setData(roadData('coin')); })
    .catch(() => { coinLoad = null; toast('コインパーキングを読み込めませんでした。'); });
};
const ROAD_PIN = { 'coin-pin': 'coin', 'rail-pin': 'rail', 'rail-big': 'rail', 'sights-pin': 'sights', 'best-pin': 'best', 'food-pin': 'food', 'rv-pin': 'rv', 'sbux-pin': 'sbux', 'onsen-pin': 'onsen', 'entrances-pin': 'entrances', 'pa-pin': 'sapa', 'sa-pin': 'sapa' };
function applyFilter() {
  showRail(); showCoin();
  for (const l of ['rail-local', 'rail-fast', 'rail-name']) if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', on.has('rail') ? 'visible' : 'none');
  for (const n in NET) for (const l of ['-cluster', '-pin'])
    if (map.getLayer(n + l)) map.setLayoutProperty(n + l, 'visibility', on.has(n) ? 'visible' : 'none');
  for (let i = 0; i < 4; i++) if (map.getLayer('toll-name-' + i)) map.setLayoutProperty('toll-name-' + i, 'visibility', on.has('tolls') ? 'visible' : 'none');
  for (let i = 0; i < 5; i++) if (map.getLayer('way-name-' + i)) map.setLayoutProperty('way-name-' + i, 'visibility', on.has('names') ? 'visible' : 'none');
  if (map.getLayer('fav-pin')) map.setLayoutProperty('fav-pin', 'visibility', on.has('fav') ? 'visible' : 'none');
  for (const l in ROAD_PIN) if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', on.has(ROAD_PIN[l]) ? 'visible' : 'none');
}
const HIT = ['fav-pin', ...Object.keys(NET).flatMap(n => [n + '-cluster', n + '-pin']), ...Object.keys(ROAD_PIN)];
// 地図の上の経路に触れたら、その候補に切り替える。経路に触れていれば true
const ROUTE_TOUCH = 16; // 指で触れたとみなす幅（画面上の距離）
const tapRoute = p => {
  const reach = routes.map(r => {
    let best = Infinity, a = null;
    for (const c of r.line) {
      const b = map.project(c);
      if (a) {
        const x = b.x - a.x, y = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)));
        best = Math.min(best, Math.hypot(a.x + x * t - p.x, a.y + y * t - p.y));
      }
      a = b;
    }
    return best;
  });
  const near = Math.min(...reach);
  if (!(near <= ROUTE_TOUCH)) return false;
  const same = reach[routeIndex] <= near + 3; // 選んでいる経路の上（重なっている区間を含む）では、選択を変えない
  if (!same) routeIndex = reach.indexOf(near);
  // 別の場所のカードや一覧を見ていても、時間と料金の画面に戻す
  if (dest && !onDest()) dest.open();
  reveal(); if (stop !== 'mid') setStop('mid');
  showRoutes();
  const r = routes[routeIndex];
  if (onDest()) $('routes')?.querySelector(`[data-route="${routeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  if (!same) toast(`${r.name}（${minutes(r.time + staying())}）に切り替えました。`);
  return true;
};
map.on('click', async e => {
  if (Date.now() - held < 1500) return; // 長押し直後のクリックは無視
  const p = e.point, layers = HIT.filter(l => map.getLayer(l));
  const f = layers.length && map.queryRenderedFeatures([[p.x - 8, p.y - 8], [p.x + 8, p.y + 8]], { layers })[0];
  if (!f && tapRoute(p)) return;
  if (!f) { if (target) closeCard(); else if (stop === 'full') setStop('mid'); return; }
  if (f.source === 'fav') { const v = favs[f.properties.i]; if (!openRef(v.ref)) selectPlace({ name: v.name, coordinate: v.coordinate }); }
  else if (f.source in ROAD) selectRoad(roads[f.source][f.properties.i]);
  else if (f.properties.point_count) {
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
// 長押し（パソコンは右クリック）で目的地を選ぶ
const dropPin = p => selectPlace({ name: DROPPED, coordinate: { latitude: p.lat, longitude: p.lng } });
let hold = null, held = 0;
const cancelHold = () => { clearTimeout(hold); hold = null; };
map.on('touchstart', e => { cancelHold(); if (e.points.length === 1) hold = setTimeout(() => { held = Date.now(); dropPin(e.lngLat); }, 600); });
for (const type of ['touchmove', 'touchend', 'touchcancel', 'movestart']) map.on(type, cancelHold);
map.on('contextmenu', e => { if (Date.now() - held > 1500) dropPin(e.lngLat); });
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

// ── 続きから再開 ──
// iPhoneは、ほかのアプリを使っている間にページを閉じて読み直すことがある。使っていた状態をこの端末の中だけに残し、24時間以内なら元に戻す
const KEEP = 'chargeMap', KEEP_MS = 864e5;
let restored = false, keepTimer;
const keepNow = () => {
  if (!restored) return; // 読み込みが終わる前に、空の状態で上書きしない
  const place = v => ({ name: v.name, ref: v.ref, stay: v.stay, coordinate: v.coordinate || v.target }), c = map.getCenter();
  const state = { at: Date.now(), on: [...on], food: 1, fav: 1, folded: folded || peek, filters: { when, until, park, count }, stay, stop, q: $('q').value, dest: dest && place(dest), vias: vias.map(place), card: target && cardRef, scroll: $('card').scrollTop,
    view: [c.lng, c.lat, map.getZoom(), map.getBearing(), is2D ? 0 : map.getPitch()], flat: is2D, here, routeIndex };
  const more = routes.more && { ...routes.more, best: routes.indexOf(routes.more.best), pool: null, busy: '' };
  // 計算が終わった経路だけを残す。線は shapes から作り直せるので省く
  const done = dest && !dest.busy && routes.length && routes.every(r => r.fee !== undefined) && { more: more?.best >= 0 ? more : null, routes: routes.map(({ line, ...r }) => r) };
  try { localStorage.setItem(KEEP, JSON.stringify({ ...state, done })); } catch { try { localStorage.setItem(KEEP, JSON.stringify(state)); } catch {} } // 容量を超えたら、経路は省く
};
function keep() { clearTimeout(keepTimer); keepTimer = setTimeout(keepNow, 800); }
addEventListener('pagehide', keepNow);
document.addEventListener('visibilitychange', () => { if (document.hidden) keepNow(); });
map.on('moveend', keep);
const saved = (() => { try { const s = JSON.parse(localStorage.getItem(KEEP)); return s && Date.now() - s.at < KEEP_MS ? s : null; } catch { return null; } })();
if (saved) { on.clear(); saved.on.forEach(n => on.add(n === 'sento' ? 'onsen' : n)); if (!saved.food) on.add('food'); if (!saved.fav) on.add('fav'); } // お店を足す前に保存した状態なら、お店も表示する
const restore = () => {
  const s = saved; restored = true; if (!s) return;
  const f = s.filters; if (f.when === 'all') f.when = f.until = '0'; // 前の版の「24時間」
  const range = /^\d/.test(f.when);
  $('when').value = range ? 'range' : f.when; $('park').value = f.park; $('count').value = String(f.count); $('filters').onchange();
  if (range) { $('from').value = f.when; $('filters').onchange(); $('until').value = f.until || String((+f.when + 1) % 24); $('filters').onchange(); }
  $('q').value = s.q || ''; renderList(); applyFilter();
  stay = s.stay || stay; here ||= s.here;
  const reopenable = v => ({ ...v, open: () => { if (!openRef(v.ref)) selectPlace({ name: v.name, coordinate: v.coordinate }); } });
  vias = s.vias.map(reopenable);
  if (s.dest) dest = { ...reopenable(s.dest), target: s.dest.coordinate };
  if (dest && s.done) {
    routes = s.done.routes.map(r => ({ ...r, line: r.shapes.flatMap(p => decode(p)) })); routeIndex = s.routeIndex;
    if (s.done.more) routes.more = { ...s.done.more, best: routes[s.done.more.best] };
  }
  showTrip(); drawRoutes();
  if (s.card && openRef(s.card)) $('card').scrollTop = s.scroll;
  setStop(s.stop); setFold(!!s.folded && !s.card); if (s.folded) peek = !!s.card;
  setFlat(s.flat !== false, false);
  map.jumpTo({ center: s.view.slice(0, 2), zoom: s.view[2], bearing: s.view[3], pitch: s.view[4] || 0, padding: padding() });
};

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
  const extra = [fetch('highway.json').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => { Object.assign(roads, readRoads(d)); for (const n of ['sapa', 'entrances']) map.getSource(n)?.setData(roadData(n)); map.getSource('names')?.setData(nameData()); map.getSource('tolls')?.setData(tollData()); hideTollLabels(); }).catch(() => toast('SA・PAと高速入口を読み込めませんでした。')),
  fetch('toll_names.json').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => { roads.tolls = d; map.getSource('tolls')?.setData(tollData()); hideTollLabels(); }).catch(() => toast('有料道路の名前を読み込めませんでした。')),
  fetch('spots.json').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => { Object.assign(roads, readSpots(d)); for (const n of ['best', 'sights']) map.getSource(n)?.setData(roadData(n)); }).catch(() => toast('観光名所を読み込めませんでした。')),
  fetch('shops.json').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => { roads.food = readShops(d); map.getSource('food')?.setData(roadData('food')); }).catch(() => toast('お店を読み込めませんでした。')),
  ...[['rv', 'rvparks.json', readRv, 'RVパーク'], ['sbux', 'starbucks.json', readStarbucks, 'スターバックス'], ['onsen', 'onsen.json', readOnsen, '温泉']].map(([n, file, read, label]) =>
    fetch(file).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => { roads[n] = read(d); map.getSource(n)?.setData(roadData(n)); }).catch(() => toast(label + 'を読み込めませんでした。')))];
  showJapan({ duration: 0 });
  await loadStyle().catch(() => { toast('地図を読み込めませんでした。通信状態を確認して、再読み込みしてください。'); });
  // 位置情報コントロールの準備完了後に、起動時の現在地表示を試みる
  await Promise.all([...extra, showRail(), showCoin()]); restore();
  if (saved) { // 現在地の点は出すが、前に見ていた場所から地図を動かさない
    const move = geo._updateCamera;
    geo._updateCamera = () => { geo._updateCamera = move; map.fire('movestart'); };
    for (const type of ['click', 'touchend']) $('locate').addEventListener(type, () => { geo._updateCamera = move; }, { once: true, capture: true });
  }
  setTimeout(() => geo.trigger(), 600);
})();
