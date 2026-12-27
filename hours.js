// 営業時間の文字列を読み取る。表記は出典ごとに違う（「9:00～22:00」「Mon - Sun: 07:00 am - 11:00 pm」など）
const DAY = 1440;
function openRanges(text, date) { // → [[開始分, 終了分], …]。読み取れなければ null
  if (!text) return null;
  let t = text.normalize('NFKC').replace(/\(.*?\)/g, '');
  if (/24時間|24 ?hours/i.test(t)) return [[0, DAY]];
  const weekend = [0, 6].includes(date.getDay());
  if (/平日.*土日/.test(t)) t = t.split('/')[weekend ? 1 : 0];
  else if (/Mon - Fri.*Sat - Sun/.test(t)) t = t.split(',')[weekend ? 1 : 0];
  const times = [...t.matchAll(/(\d{1,2}):(\d{2})\s*(am|pm)?|midnight/gi)].map(m => {
    if (!m[1]) return DAY;
    let h = +m[1]; const half = (m[3] || '').toLowerCase();
    if (half) h = h % 12 + (half === 'pm' ? 12 : 0);
    return h * 60 + +m[2];
  });
  if (!times.length || times.length % 2) return null;
  const out = [];
  for (let i = 0; i < times.length; i += 2) out.push([times[i], times[i + 1] <= times[i] ? times[i + 1] + DAY : times[i + 1]]);
  return out;
}
const isAllDay = s => (openRanges(s.hours, new Date()) || []).some(([a, b]) => b - a >= DAY);
// true: 時間内 / false: 時間外 / null: 不明
function openAt(s, date) {
  const r = openRanges(s.hours, date); if (!r) return null;
  const off = (s.closed || '').replace(/曜日/g, '').match(/^[月火水木金土日祝・、]+/);
  if (off && off[0].includes('日月火水木金土'[date.getDay()])) return false;
  const m = date.getHours() * 60 + date.getMinutes();
  return r.some(([a, b]) => (a <= m && m < b) || (a <= m + DAY && m + DAY < b));
}
// from〜to のあいだ、ずっと使えるか（30分ごとに確かめる）
function openThrough(s, from, to) {
  let known = null;
  for (let t = +from; t < +to; t += 18e5) { const o = openAt(s, new Date(t)); if (o === false) return false; known ??= o; }
  return known;
}
if (typeof module !== 'undefined') module.exports = { openRanges, isAllDay, openAt, openThrough };
