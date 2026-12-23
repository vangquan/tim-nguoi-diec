// Tìm người Điếc — giao diện. Một trang, không cần build.
{
const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const BLANK = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#EFEDE8' } }] };
let T = null; // turf: comes with the map, after the first screen
// The map code is large (about 450 KB), so it loads after the first screen and is then kept by the phone.
let LIB = false, libP = null;
const addTag = (tag, a) => new Promise((ok, no) => { const e = document.createElement(tag); Object.assign(e, a); e.onload = ok; e.onerror = () => { e.remove(); no(new Error(t('Bản đồ chưa tải được vì mạng yếu.'))); }; document.head.appendChild(e); });
function libs() {
  return libP ||= Promise.all([
    addTag('link', { rel: 'stylesheet', href: '/vendor/maplibre-gl.css?v=1' }),
    window.maplibregl || addTag('script', { src: '/vendor/maplibre-gl.js?v=1' }),
    (window.turf ? Promise.resolve() : addTag('script', { src: '/vendor/turf.min.js?v=1' })).then(() => window.Geo || addTag('script', { src: '/geo.js' })),
  ]).then(() => { T = window.turf; LIB = true; }).catch(e => { libP = null; throw e; });
}
// Small versions of what the first screens need, so they work before the map code is there.
const ringsOf = g => g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
const boxOf = g => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const p of ringsOf(g)) for (const [x, y] of p[0]) { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; } return b; };
const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [d, e] = r[j]; if ((b > y) !== (e > y) && x < (d - a) * (y - b) / (e - b) + a) c = !c; } return c; };
const inGeom = ([x, y], g) => ringsOf(g).some(p => inRing(x, y, p[0]) && !p.slice(1).some(h => inRing(x, y, h)));
const metresApart = ([a, b], [c, d]) => { const k = Math.PI / 180, x = (c - a) * Math.cos((b + d) / 2 * k), y = d - b; return Math.sqrt(x * x + y * y) * k * 6371000; };
const TG = window.Telegram?.WebApp?.initData ? window.Telegram.WebApp : null;
const tgv = v => TG && TG.isVersionAtLeast(v);
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = n => `<svg class="i"><use href="#i-${n}"/></svg>`;
const LANGS = [['vi', 'Tiếng Việt'], ['en', 'English'], ['ko', '한국어'], ['ja', '日本語']];
let LANG = (() => { try { const l = localStorage.getItem('tnd-lang'); if (l) return l; } catch (e) {} const n = (TG?.initDataUnsafe?.user?.language_code || navigator.language || 'vi').slice(0, 2); return LANGS.some(x => x[0] === n) ? n : 'vi'; })();
document.documentElement.lang = LANG;
const t = (k, v = {}) => { const e = window.I18N && I18N[k]; let s = (LANG !== 'vi' && e && e[LANG]) || k; for (const [a, b] of Object.entries(v)) s = s.split('{' + a + '}').join(b); return s; };
const tt = (k, v) => esc(t(k, v));
function setLang(l) { LANG = l; try { localStorage.setItem('tnd-lang', l); } catch (e) {} document.documentElement.lang = l; }
const langPicker = () => `<div class="seg" style="flex-wrap:wrap">${LANGS.map(([k, n]) => `<button data-act="lang" data-v="${k}" aria-pressed="${LANG === k}" style="min-width:70px">${n}</button>`).join('')}</div>`;
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const fmt = s => { if (!s) return ''; const [y, m, d] = s.slice(0, 10).split('-').map(Number); return (s.length > 10 ? new Date(s) : new Date(y, m - 1, d)).toLocaleDateString({ vi: 'vi-VN', en: 'en-GB', ko: 'ko-KR', ja: 'ja-JP' }[LANG]); };
const daysSince = s => s ? Math.round((Date.now() - new Date(s.slice(0, 10) + 'T12:00').getTime()) / 864e5) : 9999;
const TC = ['#0A60D0', '#E07A00', '#7A49C9', '#248A3D', '#C2185B', '#00838F'];
const ST_ = { none: ['Chưa ai đi', '#8E8E93'], going: ['Đang đi', '#C46A00'], done: ['Đã tìm hết', '#248A3D'], empty: ['Không có người ở', '#6E6E73'], emptyPending: ['Chờ trưởng lão xác nhận', '#6E6E73'] };
const ST = new Proxy(ST_, { get: (o, k) => o[k] && [t(o[k][0]), o[k][1]] });
const SIGN_ = ['Không biết ký hiệu', 'Biết ít', 'Biết khá', 'Ra dấu giỏi'];
const SIGN = new Proxy(SIGN_, { get: (o, k) => typeof o[k] === 'string' ? t(o[k]) : o[k] });
const RES_ = { met: ['Đã gặp', 'circle-check'], away: ['Không có ở nhà', 'house'], no: ['Không muốn được thăm nữa', 'x'] };
const RES = new Proxy(RES_, { get: (o, k) => o[k] && [t(o[k][0]), o[k][1]] });

// ---------- server ----------
let D = null;
let TOK = null; // session inside Telegram, kept in memory only
async function tgLogin() { const r = await api('POST', '/tg/login', { initData: TG.initData, lang: LANG }, true); TOK = r.token || null; return r; }
async function api(method, path, body, plain, tried) {
  // A weak signal must end in "no network", never in a screen that waits for ever.
  const stop = new AbortController(), tm = setTimeout(() => stop.abort(), path === '/territories' ? 90000 : 25000);
  let r, j;
  try {
    r = await fetch('/api' + path, { method, signal: stop.signal, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(TOK && !plain ? { authorization: 'Bearer ' + TOK } : {}) }, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    j = await r.json().catch(e => { if (stop.signal.aborted || r.ok) throw e; return {}; });
  } catch (e) {
    clearTimeout(tm);
    if (method === 'GET' && !tried && !stop.signal.aborted) { await new Promise(ok => setTimeout(ok, 1500)); return api(method, path, body, plain, true); } // one short drop is not "no network"
    const x = new Error(t('Chưa có mạng')); x.offline = true; throw x;
  } finally { clearTimeout(tm); }
  if (r.status === 401 && TOK && !plain) { TOK = null; const l = await tgLogin().catch(() => ({})); if (l.token) return api(method, path, body); }
  if (!r.ok) { const x = new Error(t(j.error || 'Lỗi {n}', { n: r.status })); x.status = r.status; x.data = j; throw x; }
  return j;
}
const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
// After something was saved: a failed refresh is not a failed save.
const reload = () => load().catch(() => {});
// Territory shapes are large and rarely change: the phone keeps them and the server sends them only when they changed.
const GK = 'tnd-geo';
let GEO = (() => { try { return JSON.parse(localStorage.getItem(GK)); } catch (e) { return null; } })();
async function load() {
  let d = await api('GET', '/state' + (GEO ? '?g=' + encodeURIComponent(GEO.gv) : ''));
  if (d.same && !d.territories.every(x => GEO.g[x.id])) d = await api('GET', '/state');
  if (d.same) { for (const x of d.territories) x.geom = GEO.g[x.id]; Object.assign(d.settings, GEO.s); }
  else {
    const { boundary, cuts, stops, wards } = d.settings;
    GEO = { gv: d.gv, g: Object.fromEntries(d.territories.map(x => [x.id, x.geom])), s: { boundary, cuts, stops, wards } };
    try { localStorage.setItem(GK, JSON.stringify(GEO)); } catch (e) { try { localStorage.removeItem(GK); } catch (x) {} }
  }
  D = d; index();
}
let byId = {}, terrById = {}, visitsBy = {};
function index() {
  byId = Object.fromEntries(D.people.map(p => [p.id, p]));
  terrById = Object.fromEntries(D.territories.map(t => [t.id, t]));
  visitsBy = {}; for (const v of D.visits) (visitsBy[v.person_id] ||= []).push(v);
}
const live = () => D.people.filter(p => !p.deleted_at);
const pName = p => p.name || (p.met ? t('Chưa biết tên') : t('Chưa gặp'));
const age = p => p.birth ? new Date().getFullYear() - p.birth : p.age;
const lastVisit = p => (visitsBy[p.id] || [])[0]?.d;
const tNum = id => terrById[id]?.num || '—';
const meName = () => D.me.name;
const isMine = x => x.status === 'going' && (x.by_id ? x.by_id === D.me.id : x.by_user === D.me.name);
const due = () => live().filter(p => p.met && !p.no_visit && daysSince(lastVisit(p) || p.created) > 60);
function bestTime(p) {
  const v = (visitsBy[p.id] || []).filter(x => x.res === 'met' && x.at);
  if (v.length < 2) return '';
  const b = {}; for (const x of v) { const h = new Date(x.at).getHours(); const k = h < 11 ? t('Buổi sáng') : h < 14 ? t('Buổi trưa') : h < 18 ? t('Buổi chiều') : t('Buổi tối'); b[k] = (b[k] || 0) + 1; }
  const [k, n] = Object.entries(b).sort((a, c) => c[1] - a[1])[0];
  return n >= 2 ? k : '';
}

// ---------- offline queue (new people and visits) ----------
const QK = 'tnd-queue';
const queue = () => { try { return JSON.parse(localStorage.getItem(QK)) || []; } catch (e) { return []; } };
const setQueue = q => { try { localStorage.setItem(QK, JSON.stringify(q)); return true; } catch (e) { return false; } };
// Each item carries its own id, so sending it twice never saves it twice.
async function send(method, path, body) {
  body = { id: newId(), ...body };
  try { return await api(method, path, body); }
  catch (e) {
    if (!e.offline) throw e;
    if (!setQueue([...queue(), { method, path, body: { ...body, sure: true } }])) throw new Error(t('Chưa có mạng và máy hết chỗ để giữ tạm. Xin đừng đóng app, thử lưu lại khi có mạng.'));
    toast(t('Chưa có mạng. App sẽ tự gửi khi có mạng.')); return { queued: true };
  }
}
let flushing = false;
async function flush() {
  if (flushing || !D || !queue().length) return;
  flushing = true; let n = 0;
  try {
    for (const x of queue()) {
      try { await api(x.method, x.path, x.body); n++; }
      catch (e) { if (e.status === 400 || e.status === 404) { toast(t('Một mục không gửi được: {e}', { e: e.message })); } else break; } // anything else may work later, so keep it
      setQueue(queue().filter(y => JSON.stringify(y) !== JSON.stringify(x)));
    }
    if (n) { await reload(); if (idle()) render(); toast(t('Đã gửi {n} mục đang chờ', { n })); }
  } finally { flushing = false; }
}
// Screens where a redraw would throw away what someone is typing or drawing.
const idle = () => !['new', 'map', 'setupTerr', 'editTerr'].includes(stack[stack.length - 1][0]) && !$('#sheetroot').innerHTML;
let fresh = Date.now();
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !D || Date.now() - fresh < 30000 || !idle()) return;
  fresh = Date.now(); const y = scrollY; try { await load(); } catch (e) { return; }
  if (idle()) { render(); scrollTo(0, y); }
});
addEventListener('online', flush); setInterval(flush, 30000);

// ---------- location ----------
let POS = null, ACC = null;
function setPos(p, acc) {
  POS = p; ACC = acc || null;
  if (F && !F.placed && stack[stack.length - 1][0] === 'new') { // the form was opened before the phone knew where it was
    F.placed = true; [F.lng, F.lat] = p; if (maps[0]) maps[0].jumpTo({ center: p, zoom: 17 }); const e = $('#pickt'); if (e) e.innerHTML = pickTxt(terrAt(p));
  }
}
const webLocate = () => { if (navigator.geolocation) navigator.geolocation.watchPosition(p => setPos([p.coords.longitude, p.coords.latitude], p.coords.accuracy), () => {}, { enableHighAccuracy: true, maximumAge: 20000 }); };
const LM = tgv('8.0') ? TG.LocationManager : null;
let lmOff = false;
// Telegram asks for permission once per person; the web way would ask again each time the app opens.
function tgLocate(cb = () => {}) {
  if (!LM || lmOff) return cb(false);
  const get = () => { if (!LM.isLocationAvailable) { lmOff = true; webLocate(); return cb(false); } try { LM.getLocation(d => { if (d) setPos([d.longitude, d.latitude], d.horizontal_accuracy); cb(!!d); }); } catch (e) { cb(false); } };
  try { LM.isInited ? get() : LM.init(get); } catch (e) { lmOff = true; webLocate(); cb(false); }
}
function startLocate() {
  if (!LM) return webLocate();
  const again = ok => { if (ok) setTimeout(() => document.hidden ? again(true) : tgLocate(again), 15000); };
  tgLocate(again);
}
const mid = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const here = () => POS || (D.territories.length ? mid(D.territories.reduce((a, t) => { const b = t._b ||= boxOf(t.geom); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; }, [180, 90, -180, -90])) : [105.78, 20.97]);
const km = (a, b) => metresApart(a, b) / 1000;
const tCenter = t => mid(t._b ||= boxOf(t.geom));
const terrAt = ll => D.territories.find(t => { const b = t._b ||= boxOf(t.geom); return ll[0] >= b[0] && ll[0] <= b[2] && ll[1] >= b[1] && ll[1] <= b[3] && inGeom(ll, t.geom); });

// ---------- toast and sheets ----------
let tTimer, tUndo;
function toast(m, undo) { $('#tmsg').textContent = m; tUndo = undo; $('#tundo').style.display = undo ? 'flex' : 'none'; $('#toast').style.display = 'flex'; clearTimeout(tTimer); tTimer = setTimeout(() => $('#toast').style.display = 'none', 6000); }
$('#tundo').onclick = async () => { $('#toast').style.display = 'none'; if (tUndo) { await tUndo(); await load(); render(); } };
function sheet(html) { $('#sheetroot').innerHTML = `<div class="sheetwrap" data-act="closesheet"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div></div>`; }
const closeSheet = () => { $('#sheetroot').innerHTML = ''; };
const busy = (m = 'Đang lưu') => sheet(`<div style="text-align:center;padding:20px">${tt(m)}…</div>`);

// ---------- router ----------
let stack = [['home']];
let maps = []; window.tndMaps = () => maps; window.tndFaces = () => facesAll;
const go = (...v) => { stack.push(v); render(); scrollTo(0, 0); };
const back = () => { if (stack.length > 1) stack.pop(); render(); scrollTo(0, 0); };
const bar = (title, right = '') => `<div class="bar">${stack.length > 1 && !tgv('6.1') ? `<button class="back" data-act="back">${ic('chevron-left')}${tt('Quay lại')}</button>` : '<span class="sp"></span>'}<div class="t">${esc(title)}</div><span class="sp">${right}</span></div>`;
const SLV = false; // turn on when the sign-language videos exist
const vbtn = n => !SLV ? '' : `<button class="btn" data-act="slv" data-n="${tt(n)}" style="min-height:40px;font-size:15px;padding:6px 10px">${ic('play')}${tt('Video')}</button>`;
const V = {}, MOUNT = {};
function render() {
  maps.forEach(m => { try { m.remove(); } catch (e) {} }); maps = [];
  const q = queue().length;
  const banner = q ? `<div class="banner">${ic('wifi-off')}${tt('Chưa có mạng · {n} mục đang chờ gửi', { n: q })}</div>` : '';
  const [v, ...a] = stack[stack.length - 1];
  if (tgv('6.1')) TG.BackButton[stack.length > 1 ? 'show' : 'hide']();
  if (NEEDLIB.includes(v) && !LIB) { screen(`${ic('map')}<h1>${tt('Đang tải bản đồ')}</h1><div style="color:var(--sub)">${tt('Lần đầu có thể lâu nếu mạng yếu. Lần sau sẽ nhanh.')}</div>`); return withLibs(); }
  $('#app').innerHTML = banner + V[v](...a);
  if (!MOUNT[v]) return;
  if (LIB) MOUNT[v](...a); else { const b = $('#m') || $('#pick'); if (b) b.insertAdjacentHTML('afterbegin', `<div class="mapwait">${tt('Đang tải bản đồ')}</div>`); withLibs(); }
}
const NEEDLIB = ['setupTerr', 'editTerr'];
// Everything else on the screen can already be used while the map is still on its way.
function withLibs() {
  const at = stack[stack.length - 1];
  libs().then(() => {
    if (stack[stack.length - 1] !== at) return;
    if (NEEDLIB.includes(at[0]) || (at[0] === 'terr' && idle())) return render();
    document.querySelectorAll('.mapwait').forEach(e => e.remove()); MOUNT[at[0]]?.(...at.slice(1));
  }).catch(() => {
    if (stack[stack.length - 1] !== at) return;
    const h = `${tt('Bản đồ chưa tải được vì mạng yếu.')}<button class="btn" data-act="maplib">${ic('rotate-ccw')}${tt('Thử lại')}</button>`;
    const w = document.querySelector('.mapwait'); if (w) w.innerHTML = h; else screen(`${ic('wifi-off')}<div>${h}</div>`);
  });
}

// ---------- maps ----------
// straight boundary lines that follow no street (app-made cuts): drawn dashed. Only those still between two territories.
let cutMemo = null;
function cutsFC(segs, check) {
  if (!segs || !segs.length) return fc();
  let list = segs;
  if (check) {
    if (cutMemo && cutMemo[0] === D.territories && cutMemo[1] === segs) return cutMemo[2];
    const fs = D.territories.map(t => { const f = T.feature(t.geom); f.bbox = T.bbox(f); return f; });
    const at = p => fs.findIndex(f => p[0] >= f.bbox[0] && p[0] <= f.bbox[2] && p[1] >= f.bbox[1] && p[1] <= f.bbox[3] && T.booleanPointInPolygon(p, f));
    list = segs.filter(([p, q]) => {
      const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1, o = 0.00003;
      const a = at([m[0] - dy / L * o, m[1] + dx / L * o]), b = at([m[0] + dy / L * o, m[1] - dx / L * o]);
      return a >= 0 && b >= 0 && a !== b;
    });
  }
  const out = fc(list.map(c => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: c }, properties: {} })));
  if (check) cutMemo = [D.territories, segs, out];
  return out;
}
function terrFC(focus) {
  return { type: 'FeatureCollection', features: D.territories.map((t, i) => ({ type: 'Feature', id: t.id, geometry: t.geom, properties: { id: t.id, num: t.num, st: t.status, col: TC[i % 6], dim: focus && focus !== t.id ? 1 : 0 } })) };
}
function pplFC() {
  return { type: 'FeatureCollection', features: live().map(p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { id: p.id, k: !p.met ? 'lead' : p.deaf ? 'deaf' : 'hear', t: p.met ? (pName(p).split(' ').pop() || '?')[0] : '?' } })) };
}
function makeMap(el, { center, zoom = 14, bounds, people = true, focus = null, onTerr, onPerson, locate = false }) {
  let m;
  try { m = new maplibregl.Map({ container: el, style: STYLE, center: center || here(), zoom, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, pixelRatio: Math.min(window.devicePixelRatio || 1, 2), fadeDuration: 0, maxTileCacheSize: 60 }); }
  catch (e) { // a phone that cannot draw maps: the rest of the app still works
    el.innerHTML = `<div class="mapwait">${tt('Máy này không vẽ được bản đồ. Các phần khác vẫn dùng được.')}</div>`;
    const c = center || here(), no = new Proxy(function () {}, { get: (o, k) => k === 'getCenter' ? () => ({ lng: c[0], lat: c[1] }) : k === 'then' ? undefined : no, apply: () => no });
    return no;
  }
  m.touchZoomRotate.disableRotation();
  maps.push(m);
  let fell = false;
  m.on('error', e => { if (!fell && !m.isStyleLoaded()) { fell = true; m.setStyle(BLANK); } });
  if (bounds) m.fitBounds(bounds, { padding: 30, duration: 0 });
  if (locate && LM && !lmOff) m.addControl(tgLocateControl(m), 'top-right');
  else if (locate) m.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), 'top-right');
  m.on('load', () => addLayers(m, { people, focus, onTerr, onPerson }));
  m.on('styledata', () => { if (fell && !m.getSource('terr')) addLayers(m, { people, focus, onTerr, onPerson }); });
  return m;
}
function tgLocateControl(m) {
  let dot; const show = () => { if (!POS || !maps.includes(m)) return; dot ||= new maplibregl.Marker({ color: '#0A60D0' }).setLngLat(POS).addTo(m); dot.setLngLat(POS); };
  show(); const tm = setInterval(() => maps.includes(m) ? show() : clearInterval(tm), 4000);
  return { onAdd() { const d = document.createElement('div'); d.className = 'maplibregl-ctrl maplibregl-ctrl-group'; d.innerHTML = `<button type="button" aria-label="${tt('Vị trí của tôi')}" title="${tt('Vị trí của tôi')}" style="width:44px;height:44px;display:flex;align-items:center;justify-content:center;color:#0A60D0">${ic('locate-fixed')}</button>`; d.firstChild.onclick = () => locateMe(() => { show(); m.flyTo({ center: POS, zoom: 16 }); }); return d; }, onRemove() {} };
}
function locateMe(ok) {
  if (!LM || lmOff) { if (POS) ok(); else toast(t('Chưa lấy được vị trí. Xin bật định vị cho trình duyệt.')); return; }
  tgLocate(got => { if (got || POS) return ok(); toast(t('Chưa lấy được vị trí. Xin cho phép Telegram dùng vị trí.')); if (LM.isAccessRequested && !LM.isAccessGranted) try { LM.openSettings(); } catch (e) {} });
}
function addLayers(m, { people, focus, onTerr, onPerson }) {
  if (m.getSource('terr')) return;
  const font = ['Noto Sans Bold'];
  m.addSource('terr', { type: 'geojson', data: terrFC(focus) });
  m.addLayer({ id: 'terr-fill', type: 'fill', source: 'terr', paint: { 'fill-color': ['match', ['get', 'st'], 'done', '#34C759', 'going', '#FF9500', 'empty', '#8E8E93', 'emptyPending', '#8E8E93', ['get', 'col']], 'fill-opacity': ['case', ['==', ['get', 'dim'], 1], 0.04, 0.22] } });
  m.addLayer({ id: 'terr-line', type: 'line', source: 'terr', paint: { 'line-color': ['match', ['get', 'st'], 'done', '#248A3D', 'going', '#C46A00', ['get', 'col']], 'line-width': ['case', ['==', ['get', 'dim'], 1], 1, 2.5] } });
  m.addLayer({ id: 'terr-sel', type: 'line', source: 'terr', filter: ['==', ['get', 'id'], -1], paint: { 'line-color': '#D70015', 'line-width': 5 } });
  m.addSource('cuts', { type: 'geojson', data: cutsFC(D.settings && D.settings.cuts, true) });
  m.addLayer({ id: 'cuts', type: 'line', source: 'cuts', paint: { 'line-color': '#1C1C1E', 'line-width': 2.5, 'line-dasharray': [1.5, 1.5] } });
  if (m.getStyle().glyphs) m.addLayer({ id: 'terr-num', type: 'symbol', source: 'terr', layout: { 'text-field': ['get', 'num'], 'text-font': font, 'text-size': 15 }, paint: { 'text-color': '#1C1C1E', 'text-halo-color': '#fff', 'text-halo-width': 2 } });
  if (people) {
    m.addSource('ppl', { type: 'geojson', data: pplFC() });
    m.addLayer({ id: 'ppl', type: 'circle', source: 'ppl', paint: { 'circle-radius': 13, 'circle-color': ['match', ['get', 'k'], 'deaf', '#0A60D0', 'lead', '#B35A00', '#8E8E93'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
    if (m.getStyle().glyphs) m.addLayer({ id: 'ppl-t', type: 'symbol', source: 'ppl', layout: { 'text-field': ['get', 't'], 'text-font': font, 'text-size': 13, 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } });
    m.on('click', 'ppl', e => { e.preventDefault(); onPerson && onPerson(e.features[0].properties.id); });
    m.on('mouseenter', 'ppl', () => m.getCanvas().style.cursor = 'pointer');
  }
  m.on('click', 'terr-fill', e => { if (e.defaultPrevented) return; onTerr && onTerr(e.features[0].properties.id, e); });
}
const bboxOf = geoms => T.bbox(T.featureCollection(geoms.map(g => T.feature(g))));

// ---------- people avatar ----------
const avCol = p => !p.met ? '#B35A00' : p.deaf ? '#0A60D0' : '#8E8E93';
const av = (p, s = 44) => `<span class="av" style="width:${s}px;height:${s}px;font-size:${Math.round(s * .4)}px;background-color:${avCol(p)};${p.has_photo ? `background-image:url(/api/photo/${p.id})` : ''}">${p.has_photo ? '' : p.met ? esc((pName(p).split(' ').pop() || '?')[0]) : ic('user-search')}</span>`;
const stars = n => `<span class="st">${[1, 2, 3].map(k => `<svg class="i ${k <= n ? 'on' : ''}" style="width:15px;height:15px"><use href="#i-star"/></svg>`).join('')}</span>`;
const row = p => `<button class="row" data-act="go" data-v="person" data-id="${p.id}">${av(p)}<span class="tx"><b>${esc(pName(p))}</b><div class="s">${p.met ? (p.deaf ? tt('Người Điếc') : tt('Nghe được')) : tt('Chưa gặp')} · ${tt('Khu vực {n}', { n: tNum(p.territory_id) })}${lastVisit(p) ? ' · ' + tt('thăm {d}', { d: fmt(lastVisit(p)) }) : ''}</div></span>${ic('chevron-right')}</button>`;

// ================= views =================
const sub = s => `<span style="font-size:15px;font-weight:500">${s}</span>`;
const tgCard = () => D.tg?.bot && !D.me.tg && !TG ? `<button class="card row" data-act="tglink" style="border-radius:16px">${ic('send')}<span class="tx"><b>${tt('Dùng trong Telegram')}</b><div class="s">${tt('Kết nối một lần, sau đó chỉ cần mở Telegram')}</div></span>${ic('chevron-right')}</button>` : '';
let HS = null; // home screen shortcut: 'missed' or 'unknown' = can be offered
const hsCard = () => HS === 'missed' || HS === 'unknown' ? `<button class="card row" data-act="hsadd" style="border-radius:16px">${ic('plus')}<span class="tx"><b>${tt('Thêm vào màn hình chính')}</b><div class="s">${tt('Lần sau bấm một lần là vào app')}</div></span>${ic('chevron-right')}</button>` : '';
V.home = () => {
  const ts = D.territories, tot = ts.length;
  const done = ts.filter(x => x.status === 'done' || x.status === 'empty').length, going = ts.filter(x => x.status === 'going').length;
  const week = live().filter(p => daysSince(p.created) <= 7);
  const mineT = ts.filter(isMine), mine = mineT.length;
  const h = here();
  const near = ts.filter(x => x.status === 'none').sort((a, b) => km(tCenter(a), h) - km(tCenter(b), h)).slice(0, 2);
  const camp = D.settings.campaign, inv = live().filter(p => p.met && p.deaf), invd = inv.filter(p => p.invited).length;
  const dueN = due().filter(p => km([p.lng, p.lat], h) < 3).length;
  const pend = ts.filter(x => x.status === 'emptyPending').length;
  const canTake = D.me.write || ['co', 'subco'].includes(D.me.role);
  if (!tot && D.me.editTerr) return `<div class="center">${ic('map')}<h1>${tt('Chào {n}', { n: meName() })}</h1><div style="color:var(--sub)">${tt('Bước đầu tiên: vẽ ranh giới hội thánh để app tự chia khu vực theo đường phố.')}</div><button class="btn pri" data-act="go" data-v="setupTerr">${ic('wand-sparkles')}${tt('Vẽ ranh giới và chia khu vực')}</button>${tgCard()}<div class="grp">${tt('Ngôn ngữ')}</div>${langPicker()}</div>`;
  return `<div class="pad" style="display:flex;flex-direction:column;gap:14px">
  <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px"><div><div style="font-size:15px;color:var(--mute);font-weight:600">${esc(D.settings.congregation || t('Hội thánh'))} · ${tt(D.me.roleName)}</div><h1>${tt('Cùng tìm')}</h1></div>${vbtn('Cùng tìm')}</div>
  <div class="card pad" style="display:flex;flex-direction:column;gap:10px"><div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><span style="font-size:34px;font-weight:700;color:var(--green)">${done}</span><span style="font-size:17px;font-weight:600">${tt('trên {n} khu vực đã đi lại', { n: tot })}</span></div><div class="prog"><i style="width:${tot ? done / tot * 100 : 0}%"></i></div><div style="display:flex;gap:14px;font-size:15px;color:var(--sub);flex-wrap:wrap"><span>${ic('circle-check')} ${tt('Xong {n}', { n: done })}</span><span>${ic('footprints')} ${tt('Đang đi {n}', { n: going })}</span><span>${ic('map')} ${tt('Chưa ai {n}', { n: tot - done - going })}</span></div></div>
  ${D.me.write ? `<button class="btn grn" data-act="new" style="min-height:96px;font-size:22px;border-radius:20px">${ic('user-plus')}${tt('Người mới')}</button>` : ''}
  ${mineT.length ? `<div><div class="grp">${tt('Của tôi')}</div><div class="card">${mineT.map(x => tRow(x, heldFor(x))).join('')}</div></div>` : ''}
  <div class="grid2">
   <button class="tile" data-act="go" data-v="terrs" style="background:var(--blue);color:#fff">${ic('map-pin')}<span>${tt('Khu vực của tôi')}</span>${sub(tt('{n} khu vực đang đi', { n: mine }))}</button>
   <button class="tile" data-act="go" data-v="map">${ic('map')}<span>${tt('Bản đồ')}</span>${sub(tt('{n} người', { n: live().length }))}</button>
   ${camp ? `<button class="tile" data-act="go" data-v="camp" style="background:var(--warn)">${ic('mail')}<span>${tt('Mời dự {n}', { n: camp.name })}</span>${sub(tt('Đã mời {a} trên {b}', { a: invd, b: inv.length }))}</button>` : ''}
   <button class="tile" data-act="go" data-v="week">${ic('users')}<span>${tt('Tuần này tìm được {n} người', { n: week.length })}</span>${sub(tt('Bấm để xem'))}</button>
  </div>
  ${D.settings.remind && dueN ? `<button class="card row" data-act="go" data-v="due" style="border-radius:16px">${ic('bell')}<span class="tx"><b>${tt('{n} người gần bạn đã lâu chưa ai thăm', { n: dueN })}</b><div class="s">${tt('Hơn 60 ngày chưa thăm')}</div></span>${ic('chevron-right')}</button>` : ''}
  ${updCard()}${hsCard()}
  ${near.length ? `<div><div class="grp">${tt('Gần bạn · chưa ai đi lại')}</div><div class="card">${near.map(x => `<div class="row"><span class="tag" style="background:${TC[D.territories.indexOf(x) % 6]}">${esc(x.num)}</span><button class="tx" data-act="go" data-v="terr" data-id="${x.id}" style="text-align:left"><b>${esc(x.name || t('Khu vực {n}', { n: x.num }))}</b><div class="s">${tt('Cách bạn {n} km', { n: km(tCenter(x), h).toFixed(1) })}</div></button>${canTake ? `<button class="btn pri" data-act="tact" data-a="take" data-id="${x.id}" style="min-height:44px">${tt('Nhận')}</button>` : ''}</div>`).join('')}</div></div>` : ''}
  ${D.me.admin || D.me.editTerr || D.me.confirm ? `<div><div class="grp">${tt('Chỉ trưởng lão')}</div><button class="card row" data-act="go" data-v="admin" style="border-radius:16px">${ic('settings')}<span class="tx"><b>${tt('Quản lý')}</b><div class="s">${tt('Người dùng, khu vực, thùng rác, khóa')}</div></span>${pend ? `<span class="tag" style="background:var(--orange)">${tt('{n} việc', { n: pend })}</span>` : ''}${ic('chevron-right')}</button></div>` : ''}
  <button class="card row" data-act="go" data-v="check" style="border-radius:16px">${ic('circle-check')}<span class="tx"><b>${tt('Kiểm tra app')}</b><div class="s">${tt('Khi app chạy không đúng, bấm vào đây trước')}</div></span>${ic('chevron-right')}</button>
  <div><div class="grp">${tt('Ngôn ngữ')}</div>${langPicker()}</div>
  ${tgCard()}
  ${TG ? '' : `<div class="note" style="text-align:center">${tt('Thêm app vào màn hình chính: trong Safari bấm Chia sẻ rồi "Thêm vào MH chính".')}</div>`}
  </div>`;
};

V.map = () => `${bar(t('Bản đồ'))}<div class="pad" style="padding-top:10px"><div class="chips" style="margin-bottom:8px"><span class="chip"><span class="av" style="width:16px;height:16px;background:#0A60D0"></span>${tt('Người Điếc')}</span><span class="chip"><span class="av" style="width:16px;height:16px;background:#8E8E93"></span>${tt('Nghe được')}</span><span class="chip"><span class="av" style="width:16px;height:16px;background:#B35A00"></span>${tt('Chưa gặp')}</span></div><div id="m" class="bigmap"></div></div>`;
MOUNT.map = () => { const b = D.territories.length ? bboxOf(D.territories.map(x => x.geom)) : null; makeMap($('#m'), { bounds: POS ? null : b, center: POS, zoom: 15, locate: true, onPerson: id => go('person', id), onTerr: id => go('terr', id) }); };

V.person = id => {
  const p = byId[id]; if (!p) return V.home();
  const w = p.with_id && byId[p.with_id] && !byId[p.with_id].deleted_at ? byId[p.with_id] : null;
  const vs = visitsBy[p.id] || [], best = bestTime(p), camp = D.settings.campaign;
  return `${bar(t('Khu vực {n}', { n: tNum(p.territory_id) }), vbtn('Hồ sơ người'))}<div class="pad" style="display:flex;flex-direction:column;gap:14px">
  ${p.deleted_at ? `<div class="card pad" style="color:var(--red)">${tt('Người này đang ở thùng rác.')}</div>` : ''}
  <div style="display:flex;flex-direction:column;align-items:center;gap:10px">${av(p, 120)}<h1 style="text-align:center">${esc(pName(p))}</h1>
  <div class="chips" style="justify-content:center">${p.met ? `<span class="chip">${ic(p.deaf ? 'ear-off' : 'ear')}${p.deaf ? tt('Người Điếc') : tt('Nghe được')}</span>${p.gender ? `<span class="chip">${ic('user')}${p.gender === 'f' ? tt('Nữ') : tt('Nam')}</span>` : ''}${age(p) ? `<span class="chip">${ic('cake')}${tt('{n} tuổi', { n: age(p) })}</span>` : ''}${p.sign != null ? `<span class="chip">${stars(p.sign)}${esc(SIGN[p.sign])}</span>` : ''}` : `<span class="chip" style="color:var(--orange)">${ic('user-search')}${tt('Chưa gặp · nghe người khác kể')}</span>`}<span class="chip">${ic('map-pin')}${tt('Khu vực {n}', { n: tNum(p.territory_id) })}</span></div></div>
  ${p.note ? `<div class="card pad">${esc(p.note)}</div>` : ''}
  ${p.no_visit ? `<div class="card pad" style="color:var(--red);display:flex;gap:8px">${ic('triangle-alert')}${tt('Người này không muốn được thăm nữa.')}</div>` : ''}
  <div class="grid2" style="grid-template-columns:repeat(3,minmax(0,1fr))">
   <a class="tile" href="https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}" target="_blank" rel="noopener" style="background:var(--blue);color:#fff;min-height:96px;text-decoration:none">${ic('navigation')}${tt('Đi đến')}</a>
   ${D.me.write ? `<button class="tile" data-act="visit" data-id="${p.id}" style="min-height:96px">${ic('calendar-check')}${tt('Đã thăm')}</button><button class="tile" data-act="edit" data-id="${p.id}" style="min-height:96px">${ic('pencil')}${tt('Sửa')}</button>` : ''}</div>
  ${camp && p.met && D.me.write ? `<button class="btn ${p.invited ? 'grn' : ''}" data-act="invite" data-id="${p.id}">${ic(p.invited ? 'circle-check' : 'mail')}${p.invited ? tt('Đã mời dự {n}', { n: camp.name }) : tt('Bấm khi đã mời dự {n}', { n: camp.name })}</button>` : ''}
  ${w ? `<div><div class="grp">${tt('Ở cùng chỗ')}</div><div class="card">${row(w)}</div></div>` : ''}
  <div><div class="grp">${tt('Các lần thăm')}</div>${best ? `<div class="chip" style="margin-bottom:8px;color:var(--green)">${ic('clock')}${tt('Hay gặp được: {n}', { n: best })}</div>` : ''}<div class="card">${vs.map(v => `<div class="row">${ic(RES[v.res][1])}<span class="tx"><b>${esc(RES[v.res][0])}</b><div class="s">${esc(v.by_user === meName() ? t('Tôi') : v.by_user)} · ${fmt(v.d)}</div></span></div>`).join('') || `<div class="row s">${tt('Chưa có lần thăm nào.')}</div>`}</div></div>
  <div class="note">${tt('Người lưu: {n}', { n: p.created_by === meName() ? t('Tôi') : p.created_by })} · ${fmt(p.created)}${p.demo ? ' · ' + tt('người mẫu') : ''}</div>
  ${D.me.admin ? `<div><div class="grp">${tt('Chỉ trưởng lão')}</div><div class="card">${p.deleted_at ? `<button class="row" data-act="restore" data-id="${p.id}">${ic('rotate-ccw')}<span class="tx">${tt('Khôi phục')}</span></button>` : `<button class="row" data-act="trash" data-id="${p.id}">${ic('trash-2')}<span class="tx">${tt('Xóa (vào thùng rác 30 ngày)')}</span></button>`}<button class="row" data-act="erase" data-id="${p.id}" style="color:var(--red)">${ic('trash-2')}<span class="tx">${tt('Xóa vĩnh viễn theo yêu cầu của người này')}</span></button></div></div>` : ''}
  </div>`;
};

// ----- new / edit person -----
let F = null;
const newForm = (o = {}) => ({ met: true, deaf: true, gender: null, name: '', birth: '', age: '', sign: null, note: '', photo: null, lng: here()[0], lat: here()[1], placed: !!POS, with_id: null, ...o });
const pickTxt = x => (x ? tt('Khu vực {n}', { n: x.num }) : tt('Ngoài các khu vực')) + ' · ' + tt('kéo bản đồ để chỉnh chỗ');
V.new = () => {
  const f = F;
  const sg = (k, opts) => `<div class="seg">${opts.map(([v, l, i]) => `<button data-act="f" data-k="${k}" data-v="${v}" aria-pressed="${f[k] === v}">${i ? ic(i) : ''}${tt(l)}</button>`).join('')}</div>`;
  const x = terrAt([f.lng, f.lat]);
  return `${bar(f.id ? t('Sửa thông tin') : t('Người mới'), vbtn('Người mới'))}<div class="pad" style="display:flex;flex-direction:column;gap:6px">
  <div class="grp">${tt('Bạn đã gặp người này chưa?')}</div>${sg('met', [[true, 'Đã gặp', 'user'], [false, 'Chưa gặp', 'user-search']])}
  ${f.met ? `<div class="grp">${tt('Ảnh')}</div><label class="card" style="display:flex;align-items:center;gap:14px;padding:12px;cursor:pointer">${f.photo ? `<span class="av" style="width:72px;height:72px;background-image:url(${f.photo})"></span>` : f.has_photo ? `<span class="av" style="width:72px;height:72px;background-image:url(/api/photo/${f.id})"></span>` : `<span class="av" style="width:72px;height:72px;background:var(--fill);color:var(--mute)">${ic('camera')}</span>`}<span><b>${f.photo || f.has_photo ? tt('Đổi ảnh') : tt('Chụp ảnh')}</b><div class="note">${tt('Không bắt buộc. Ảnh được cắt vuông và thu nhỏ.')}</div></span><input type="file" accept="image/*" capture="environment" id="photo" hidden></label>` : ''}
  <div class="grp">${tt('Vị trí')}</div><div class="card" style="padding:10px"><div class="minimap"><div id="pick" style="position:absolute;inset:0"></div><div class="centerpin">${ic('map-pin')}</div></div><div style="display:flex;gap:8px;align-items:center;margin-top:8px;font-size:15px">${ic('map-pin')}<span id="pickt">${pickTxt(x)}</span></div><button class="btn" data-act="gps" style="margin-top:8px;min-height:44px;font-size:15px">${ic('locate-fixed')}${tt('Về chỗ tôi đang đứng')}</button></div>
  ${f.met ? `<div class="grp">${tt('Điếc hay nghe được?')}</div>${sg('deaf', [[true, 'Người Điếc', 'ear-off'], [false, 'Nghe được', 'ear']])}
  <div class="grp">${tt('Nam hay nữ?')}</div>${sg('gender', [['m', 'Nam', 'user'], ['f', 'Nữ', 'user']])}
  <div class="grp">${tt('Tên, nếu biết')}</div><input class="field" id="fname" value="${esc(f.name)}" placeholder="${tt('Ví dụ: Lan')}" autocomplete="off">
  <div class="grp">${tt('Năm sinh hoặc khoảng tuổi, nếu biết')}</div><div class="grid2"><input class="field" id="fbirth" inputmode="numeric" value="${esc(f.birth ?? '')}" placeholder="${tt('Năm sinh: 1996')}"><input class="field" id="fage" inputmode="numeric" value="${esc(f.age ?? '')}" placeholder="${tt('Khoảng tuổi: 30')}"></div>
  <div class="grp">${tt('Biết ký hiệu đến đâu?')}</div><div class="stars">${[0, 1, 2, 3].map(n => `<button data-act="f" data-k="sign" data-v="${n}" aria-pressed="${f.sign === n}"><span class="st">${n ? [1, 2, 3].map(k => `<svg class="i ${k <= n ? 'on' : ''}"><use href="#i-star"/></svg>`).join('') : ic('x')}</span>${tt(['Không biết', 'Ít', 'Khá', 'Giỏi'][n])}</button>`).join('')}</div>` : ''}
  <div class="grp">${tt('Ghi chú')}</div><textarea class="field" id="fnote" rows="3" placeholder="${f.met ? tt('Ví dụ: bán rau ở chợ, hay gặp buổi tối') : tt('Ví dụ: một bà bán bánh mì nói đầu ngõ có người Điếc')}">${esc(f.note)}</textarea>
  <div class="grp">${tt('Ở cùng chỗ với ai đã lưu? (không bắt buộc)')}</div><select class="field" id="fwith"><option value="">${tt('Không có')}</option>${live().filter(p => p.id !== f.id && km([p.lng, p.lat], [f.lng, f.lat]) < 0.3).map(p => `<option value="${p.id}" ${f.with_id === p.id ? 'selected' : ''}>${esc(pName(p))}</option>`).join('')}</select>
  <button class="btn pri" data-act="savenew" style="min-height:60px;font-size:22px;margin-top:14px">${ic('check')}${tt('Lưu')}</button>
  <div class="note" style="text-align:center">${tt('Không có mạng vẫn lưu được; app tự gửi khi có mạng.')}</div></div>`;
};
MOUNT.new = () => {
  const m = makeMap($('#pick'), { center: [F.lng, F.lat], zoom: 17, people: true });
  m.on('dragend', () => { F.placed = true; });
  m.on('moveend', () => { if (!F) return; const c = m.getCenter(); F.lng = +c.lng.toFixed(6); F.lat = +c.lat.toFixed(6); $('#pickt').innerHTML = pickTxt(terrAt([F.lng, F.lat])); });
};
function readForm() { if (!F) return; for (const [k, id] of [['name', 'fname'], ['birth', 'fbirth'], ['age', 'fage'], ['note', 'fnote'], ['with_id', 'fwith']]) { const e = document.getElementById(id); if (e) F[k] = e.value; } }
async function savePerson(sure) {
  const f = F;
  f.cid ||= newId();
  const body = { id: f.cid, name: f.met ? f.name.trim() : '', gender: f.gender, deaf: f.met ? f.deaf : true, met: f.met, birth: f.birth || null, age: f.age || null, sign: f.sign, note: f.note.trim(), lat: f.lat, lng: f.lng, with_id: f.with_id || null, sure: !!sure };
  if (f.photo) body.photo = f.photo;
  busy();
  try {
    if (f.id) { await api('PUT', '/people/' + f.id, body); await reload(); F = null; closeSheet(); stack.pop(); render(); toast(t('Đã lưu thay đổi')); return; }
    const r = await send('POST', '/people', body);
    closeSheet(); F = null; stack.pop();
    if (r.queued) { render(); return; }
    await reload(); if (byId[r.ids[0]]) stack.push(['person', r.ids[0]]); render();
    toast(t('Đã lưu {n}', { n: body.name || t('người mới') }), () => api('POST', '/people/' + r.ids[0] + '/trash'));
  } catch (e) {
    const d = e.data;
    if (e.status === 409 && d?.near != null) { sheet(`<h2>${tt('Có thể đã có người này')}</h2><div>${tt('Đã có một người được lưu cách đây {n} m.', { n: d.near })} ${d.holder ? tt('Xin hỏi {u}, người đang giữ khu vực {k}, trước khi lưu.', { u: d.holder, k: d.num }) : tt('Xin hỏi người phụ trách khu vực trước khi lưu.')}</div><div class="grid2"><button class="btn" data-act="x">${tt('Để sau')}</button><button class="btn pri" data-act="saveany">${tt('Vẫn lưu người mới')}</button></div>`); return; }
    closeSheet(); toast(e.message);
  }
}

// ----- territories -----
const tName = x => x.name || t('Khu vực {n}', { n: x.num });
const stLine = x => `${esc(ST[x.status][0])}${x.by_user && x.status !== 'none' ? ' · ' + esc((x.by_id ? x.by_id === D.me.id : x.by_user === meName()) ? t('Tôi') : x.by_user) : ''}`;
const tRow = (x, extra) => `<button class="row" data-act="go" data-v="terr" data-id="${x.id}"><span class="tag" style="background:${TC[D.territories.indexOf(x) % 6]}">${esc(x.num)}</span><span class="tx"><b>${esc(tName(x))}</b><div class="s" style="color:${ST[x.status][1]}">${stLine(x)}</div>${extra ? `<div class="s">${extra}</div>` : ''}</span>${ic('chevron-right')}</button>`;
const heldFor = x => x.status_date && daysSince(x.status_date) > 0 ? tt('Đã giữ {n} ngày', { n: Math.max(0, daysSince(x.status_date)) }) : '';
V.terrs = () => {
  const ts = D.territories, mine = ts.filter(isMine), oldest = (a, b) => String(a.last_done || '').localeCompare(String(b.last_done || ''));
  const grp = (title, arr, extra = () => '') => arr.length ? `<div class="grp">${title}</div><div class="card">${arr.map(x => tRow(x, extra(x))).join('')}</div>` : '';
  const going = ts.filter(x => x.status === 'going' && !mine.includes(x)).sort((a, b) => String(a.status_date).localeCompare(String(b.status_date)));
  const never = ts.filter(x => x.status === 'none'), done = ts.filter(x => x.status === 'done').sort(oldest), rest = ts.filter(x => ['empty', 'emptyPending'].includes(x.status));
  return `${bar(t('Khu vực'))}<div class="pad"><div class="grp">${tt('Của tôi')}</div><div class="card">${mine.map(x => tRow(x, heldFor(x))).join('') || `<div class="row s">${tt('Bạn chưa nhận khu vực nào.')}</div>`}</div>
  ${grp(tt('Chưa ai đi ({n})', { n: never.length }), never)}${grp(tt('Đang có người đi ({n})', { n: going.length }), going, heldFor)}${grp(tt('Đã tìm hết · lâu nhất ở trên ({n})', { n: done.length }), done)}${grp(tt('Không có người ở'), rest)}</div>`;
};
const HRES = { done: 'Đã tìm hết', returned: 'Đã trả lại', moved: 'Đã chuyển người khác', empty: 'Không có người ở' };
const histHTML = x => { const h = D.hist.filter(r => r.territory_id === x.id).slice(0, 8); return h.length ? `<div class="grp">${tt('Những lần đi trước')}</div><div class="card">${h.map(r => `<div class="row">${ic(r.result === 'done' ? 'circle-check' : 'footprints')}<span class="tx"><b>${esc(r.user_id === D.me.id ? t('Tôi') : r.user_name)}</b><div class="s">${r.end ? `${tt(HRES[r.result] || 'Đã trả lại')} · ${fmt(r.start)} → ${fmt(r.end)}` : `${tt('Đang đi')} · ${fmt(r.start)}`}${r.by_name ? ' · ' + tt('{n} giao', { n: r.by_name }) : ''}</div></span></div>`).join('')}</div>` : ''; };
V.terr = id => {
  const x = terrById[id]; if (!x) return V.home();
  const ppl = live().filter(p => p.territory_id == id), mine = isMine(x);
  const canTake = D.me.write || ['co', 'subco'].includes(D.me.role);
  const st = stopsIn(x);
  return `${bar(t('Khu vực {n}', { n: x.num }))}<div class="pad" style="display:flex;flex-direction:column;gap:12px">
  <div id="m" class="minimap" style="height:300px"></div>
  ${x.name || st.length ? `<div class="card">${x.name ? `<div class="row">${ic('signpost')}<span class="tx"><b>${tt('Xóm, đường chính')}</b><div class="s">${esc(x.name)}</div></span></div>` : ''}${st.length ? `<div class="row"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" fill="#FF7A00" stroke="#fff" stroke-width="2"/></svg><span class="tx"><b>${LIB ? tt('{n} điểm nên ghé hỏi · khoảng {h} giờ', { n: st.length, h: hrs(Math.max(30, Geo.roundTime(st)) / 60) }) : tt('{n} điểm nên ghé hỏi', { n: st.length })}</b><div class="s">${tt('Hỏi một hai nhà ở mỗi điểm, rồi đi tiếp.')}</div></span></div>` : ''}</div>` : ''}
  <div class="chips"><span class="chip" style="color:${ST[x.status][1]}">${stLine(x)}${x.status_date ? ' · ' + fmt(x.status_date) : ''}</span>${x.status === 'empty' && x.checked ? `<span class="chip">${tt('Xem lại sau {d}', { d: fmt(String(+x.checked.slice(0, 4) + 2) + x.checked.slice(4)) })}</span>` : ''}</div>
  ${canTake && (x.status === 'none' || x.status === 'done') ? `<button class="btn pri" data-act="tact" data-a="take" data-id="${x.id}">${ic('flag')}${tt('Nhận khu vực này')}</button>` : ''}
  ${mine ? `<div class="grid2"><button class="btn" data-act="tact" data-a="return" data-id="${x.id}">${ic('rotate-ccw')}${tt('Trả lại')}</button><button class="btn grn" data-act="done" data-id="${x.id}">${ic('circle-check')}${tt('Đã tìm hết')}</button></div>` : ''}
  ${D.me.assign && ['none', 'done', 'going'].includes(x.status) ? `<div class="${x.status === 'going' && !mine ? 'grid2' : ''}" style="${x.status === 'going' && !mine ? '' : 'display:grid'}">${x.status === 'going' && !mine ? `<button class="btn" data-act="tact" data-a="return" data-id="${x.id}">${ic('rotate-ccw')}${tt('Lấy lại')}</button>` : ''}<button class="btn" data-act="assign" data-id="${x.id}">${ic('user-plus')}${x.status === 'going' ? tt('Chuyển người khác') : tt('Giao cho một người')}</button></div>` : ''}
  <div class="grp">${tt('{n} người trong khu vực này', { n: Math.max(x.n || 0, ppl.length) })}</div><div class="card">${ppl.map(row).join('')}${(x.n || 0) > ppl.length ? `<div class="row s">${x.status === 'going' ? tt('Người đang giữ khu vực thấy được chi tiết. Muốn đi thăm, xin hỏi {u}.', { u: x.by_user }) : tt('Nhận khu vực này để thấy chi tiết.')}</div>` : ppl.length ? '' : `<div class="row s">${tt('Chưa có ai.')}</div>`}</div>
  ${histHTML(x)}
  <div class="note">${tt('Nhà ở bên nào của đường ranh giới thì thuộc khu vực bên đó. Nhà trong hẻm thuộc khu vực nơi đầu hẻm.')}</div></div>`;
};
MOUNT.terr = id => { const x = terrById[id], m = makeMap($('#m'), { bounds: boxOf(x.geom), focus: x.id, onPerson: pid => go('person', pid) }); m.on('load', () => { addStops(m); m.getSource('stops').setData(stopsFC(stopsIn(x))); for (const l of ['ppl', 'ppl-t']) if (m.getLayer(l)) m.moveLayer(l); }); };

const plist = (title, arr) => `${bar(title)}<div class="pad"><div class="card">${arr.map(row).join('') || `<div class="row s">${tt('Không có ai.')}</div>`}</div></div>`;
V.week = () => plist(t('Tuần này tìm được'), live().filter(p => daysSince(p.created) <= 7).sort((a, b) => b.created.localeCompare(a.created)));
V.due = () => { const h = here(); return plist(t('Đã lâu chưa ai thăm'), due().sort((a, b) => km([a.lng, a.lat], h) - km([b.lng, b.lat], h))); };
V.camp = () => {
  const inv = live().filter(p => p.met && p.deaf), d = inv.filter(p => p.invited).length, h = here();
  return `${bar(t('Mời dự {n}', { n: D.settings.campaign.name }))}<div class="pad" style="display:flex;flex-direction:column;gap:12px"><div class="card pad"><div style="display:flex;align-items:baseline;gap:8px"><span style="font-size:34px;font-weight:700;color:var(--orange)">${d}</span><span style="font-weight:600">${tt('trên {n} người đã được mời', { n: inv.length })}</span></div><div class="prog"><i style="width:${inv.length ? d / inv.length * 100 : 0}%;background:#FF9500"></i></div></div>
  <div class="grp">${tt('Chưa mời · gần bạn trước')}</div><div class="card">${inv.filter(p => !p.invited).sort((a, b) => km([a.lng, a.lat], h) - km([b.lng, b.lat], h)).map(p => `<div class="row">${av(p)}<button class="tx" data-act="go" data-v="person" data-id="${p.id}" style="text-align:left"><b>${esc(pName(p))}</b><div class="s">${tt('Khu vực {n}', { n: tNum(p.territory_id) })}</div></button>${D.me.write ? `<button class="btn" data-act="invite" data-id="${p.id}" style="min-height:44px;font-size:15px">${ic('mail')}${tt('Bấm khi đã mời')}</button>` : ''}</div>`).join('') || `<div class="row s">${tt('Đã mời hết.')}</div>`}</div></div>`;
};

// ----- check the app: finds what is wrong and says how to fix it -----
let CK = [];
const CKI = { ok: ['circle-check', 'var(--green)'], warn: ['triangle-alert', 'var(--orange)'], bad: ['x', 'var(--red)'], wait: ['clock', 'var(--mute)'] };
const ckRow = c => `<div class="row"><span style="color:${CKI[c.st][1]};display:flex">${ic(CKI[c.st][0])}</span><span class="tx"><b>${c.name}</b><div class="s">${c.say || tt('Đang kiểm tra')}</div>${c.act ? `<button class="btn" data-act="${c.act[0]}" style="margin-top:8px;min-height:44px;font-size:15px">${c.act[1]}</button>` : ''}</span></div>`;
const ckHTML = () => { const bad = CK.filter(c => c.st === 'bad' || c.st === 'warn').length, wait = CK.some(c => c.st === 'wait'); return `<div class="card pad" style="font-size:20px;font-weight:700;color:${wait ? 'var(--sub)' : bad ? 'var(--orange)' : 'var(--green)'}">${wait ? tt('Đang kiểm tra') : bad ? tt('Có {n} việc cần xem', { n: bad }) : tt('Mọi thứ đều chạy tốt')}</div>${[['me', 'Điện thoại này'], ['app', 'App của hội thánh']].map(([k, n]) => { const l = CK.filter(c => c.of === k); return l.length ? `<div class="grp">${tt(n)}</div><div class="card">${l.map(ckRow).join('')}</div>` : ''; }).join('')}<button class="btn" data-act="recheck" style="width:100%;margin-top:14px">${ic('rotate-ccw')}${tt('Kiểm tra lại')}</button>`; };
V.check = () => `${bar(t('Kiểm tra app'))}<div class="pad" id="ck">${ckHTML()}</div>`;
MOUNT.check = () => { if (!CK.length) runCheck(); };
async function runCheck() {
  const run = CK = [], show = () => { const e = $('#ck'); if (e && run === CK) e.innerHTML = ckHTML(); };
  const add = (of, name) => { const c = { of, name: tt(name), st: 'wait' }; run.push(c); return (st, say, act) => { c.st = st; c.say = say; c.act = act; show(); }; };
  const net = add('me', 'Mạng'), q = add('me', 'Chờ gửi'), loc = add('me', 'Vị trí'), map = add('me', 'Bản đồ');
  const adm = D.me.admin ? { data: add('app', 'Dữ liệu'), bot: add('app', 'Bot Telegram'), ver: add('app', 'Phiên bản'), two: add('app', 'Người quản lý'), bak: add('app', 'Bản sao lưu') } : null;
  show();
  const n = queue().length; q(n ? 'warn' : 'ok', n ? tt('{n} mục chưa gửi. Giữ app mở khi có mạng.', { n }) : tt('Không có gì đang chờ'));
  const t0 = Date.now(); let on = false;
  try { await api('GET', '/state?g=' + encodeURIComponent(GEO?.gv || '')); on = true; const ms = Date.now() - t0; net(ms > 4000 ? 'warn' : 'ok', ms > 4000 ? tt('Mạng yếu. App vẫn chạy nhưng chậm.') : tt('Tốt')); } catch (e) { net('bad', e.offline ? tt('Không có mạng. Người mới lưu được giữ lại và tự gửi sau.') : esc(e.message)); }
  if (POS) loc(ACC > 80 ? 'warn' : 'ok', ACC > 80 ? tt('Chỉ đúng trong khoảng {n} m. Ra chỗ thoáng rồi thử lại.', { n: Math.round(ACC) }) : tt('Tốt'));
  else loc('warn', TG ? tt('Chưa có vị trí. Mở cài đặt của điện thoại, cho Telegram dùng vị trí.') : tt('Chưa có vị trí. Cho trình duyệt dùng vị trí.'), ['ckloc', tt('Thử lấy vị trí')]);
  (async () => {
    try { await libs(); } catch (e) { return map('bad', tt('Bản đồ chưa tải được vì mạng yếu.')); }
    let gl = null; try { const c = document.createElement('canvas'); gl = c.getContext('webgl2') || c.getContext('webgl'); gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch (e) {}
    if (!gl) return map('bad', tt('Máy này không vẽ được bản đồ. Các phần khác vẫn dùng được.'));
    try { const r = await fetch(STYLE, { cache: 'no-store' }); if (!r.ok) throw 0; map('ok', tt('Tốt')); } catch (e) { map('warn', tt('Dịch vụ bản đồ chưa trả lời. Thường tự hết sau một lúc.')); }
  })();
  if (!adm) return;
  if (!on) { for (const k in adm) adm[k]('warn', tt('Cần có mạng để kiểm tra')); return; }
  try {
    const c = await api('GET', '/check');
    adm.data(c.data === 'ok' ? 'ok' : 'bad', c.data === 'ok' ? tt('{a} khu vực, {b} người đã lưu', { a: c.terr, b: c.people }) : tt('Không ghi được dữ liệu. Vào Cloudflare, mở mục D1 xem có hết dung lượng không.'));
    const b = { ok: ['ok', tt('Đang chạy: {b}', { b: '@' + c.bot.bot })], none: ['warn', tt('Chưa có mã bot. Làm theo phần 2 và 3 của bản hướng dẫn.')], badtoken: ['bad', tt('Mã bot không đúng hoặc đã đổi. Lấy mã mới từ BotFather, rồi thay BOT_TOKEN trên Cloudflare.')], unlinked: ['bad', tt('Bot chưa nối với app này.'), ['tgreset', tt('Nối lại bot')]], late: ['warn', tt('Telegram gửi tin đến app bị chậm. Thường tự hết sau một lúc.'), ['tgreset', tt('Nối lại bot')]], noreply: ['warn', tt('Telegram chưa trả lời. Xin thử lại sau.')] }[c.bot.state]; adm.bot(...b);
    adm.two(c.admins > 1 ? 'ok' : 'warn', c.admins > 1 ? tt('{n} người có quyền quản lý', { n: c.admins }) : tt('Chỉ có một người. Nên thêm một trưởng lão, phòng khi người này mất điện thoại.'));
    const old = c.backup ? daysSince(c.backup) : null;
    adm.bak(old != null && old <= 90 ? 'ok' : c.people ? 'warn' : 'ok', old == null ? tt('Chưa tải bản sao lưu nào') : tt('Lần gần nhất: {d}', { d: fmt(c.backup) }), old == null || old > 90 ? ['backup', tt('Tải bản sao lưu')] : null);
  } catch (e) { for (const k of ['data', 'bot', 'two', 'bak']) adm[k]('warn', esc(e.message)); }
  try { VER = await api('GET', '/version'); adm.ver(!VER.last ? 'warn' : VER.last.v > VER.v ? 'warn' : 'ok', !VER.last ? tt('Bản {n}. Chưa hỏi được có bản mới hay không.', { n: VER.v }) : VER.last.v > VER.v ? tt('Có bản mới') : tt('Bản {n}, mới nhất', { n: VER.v }), VER.last?.v > VER.v ? ['upd', tt('Xem bản mới')] : null); } catch (e) { adm.ver('warn', esc(e.message)); }
}
// ----- updates: the elders decide when -----
let VER = null;
const isNew = () => VER?.last && VER.last.v > VER.v;
const updCard = () => D.me.admin && isNew() ? `<button class="card row" data-act="upd" style="border-radius:16px;width:100%">${ic('sparkles')}<span class="tx"><b>${tt('Có bản mới')}</b><div class="s">${esc(VER.last.notes?.[LANG] || VER.last.notes?.vi || '')}</div></span>${ic('chevron-right')}</button>` : '';
async function askVersion() { if (!D.me.admin) return; try { VER = await api('GET', '/version'); if (isNew() && ['home', 'admin'].includes(stack[stack.length - 1][0]) && idle()) { const y = scrollY; render(); scrollTo(0, y); } } catch (e) {} }

// ----- admin -----
const arow = (act, icon, title, subt, extra = '') => `<button class="row" data-act="${act}" ${extra}>${ic(icon)}<span class="tx"><b>${title}</b>${subt ? `<div class="s">${subt}</div>` : ''}</span></button>`;
V.admin = () => {
  const pend = D.territories.filter(x => x.status === 'emptyPending');
  const trash = D.people.filter(p => p.deleted_at);
  const demoN = D.people.filter(p => p.demo).length;
  const S = D.settings;
  return `${bar(t('Quản lý'))}<div class="pad">${updCard()}
  ${pend.length && D.me.confirm ? `<div class="grp">${tt('Chờ xác nhận "Không có người ở"')}</div><div class="card">${pend.map(x => `<div class="row" style="flex-wrap:wrap"><span class="tag" style="background:#6E6E73">${esc(x.num)}</span><span class="tx"><b>${esc(tName(x))}</b><div class="s">${tt('{n} báo', { n: x.by_user })} · ${fmt(x.status_date)}</div></span><div style="display:flex;gap:8px;width:100%"><button class="btn" style="flex:1" data-act="tact" data-a="reject" data-id="${x.id}">${tt('Không đúng')}</button><button class="btn pri" style="flex:1" data-act="tact" data-a="confirm" data-id="${x.id}">${tt('Xác nhận')}</button></div></div>`).join('')}</div>` : ''}
  ${D.me.editTerr ? `<div class="grp">${tt('Khu vực')}</div><div class="card"><button class="row" data-act="go" data-v="editTerr">${ic('scissors')}<span class="tx"><b>${tt('Sửa khu vực')}</b><div class="s">${tt('Chia đôi, gộp, đổi tên')}</div></span>${ic('chevron-right')}</button><button class="row" data-act="go" data-v="setupTerr">${ic('wand-sparkles')}<span class="tx"><b>${tt('Thêm nơi mới hoặc chia lại')}</b><div class="s">${tt('{n} khu vực hiện có', { n: D.territories.length })}</div></span>${ic('chevron-right')}</button></div>` : ''}
  ${D.me.admin ? `<div class="grp">${tt('Người dùng')}</div><div class="card">${D.users.map(u => `<div class="row"><span class="av" style="background:#8E8E93;width:40px;height:40px">${esc((u.name.split(' ').pop() || '?')[0])}</span><span class="tx"><b>${esc(u.name)}</b><div class="s">${tt(u.roleName)}${u.admin ? ' · ' + tt('quản lý') : ''}${D.tg ? ' · ' + (u.tg ? tt('đã vào Telegram') : tt('chưa vào Telegram')) : ''}${u.until ? ' · ' + tt('hết quyền sau {d}', { d: fmt(u.until) }) : ''}</div></span><button class="btn" data-act="euser" data-id="${u.id}" style="min-height:44px;font-size:15px">${ic('pencil')}${tt('Sửa quyền')}</button></div>`).join('')}<button class="row" data-act="invuser" style="color:var(--blue)">${ic('plus')}<span class="tx"><b>${tt('Mời người dùng mới')}</b></span></button>${D.invites ? `<button class="row" data-act="noinv">${ic('x')}<span class="tx"><b>${tt('Hủy {n} link mời chưa dùng', { n: D.invites })}</b><div class="s">${tt('Khi gửi nhầm người hoặc nghi link bị lộ')}</div></span></button>` : ''}</div>
  <div class="grp">${tt('Chiến dịch mời')}</div><div class="card">${arow('camp', 'mail', S.campaign ? tt('Đang mời dự {n}', { n: S.campaign.name }) : tt('Không có chiến dịch'), S.campaign ? tt('Bấm để kết thúc') : tt('Bấm để bắt đầu'))}</div>
  <div class="grp">${tt('Nhắc thăm lại')}</div><div class="card">${arow('remind', 'bell', S.remind ? tt('Đang bật') : tt('Đang tắt'), tt('Màn hình chính báo người đã hơn 60 ngày chưa ai thăm'))}</div>
  <div class="grp">${tt('Công bố thấy những ai')}</div><div class="card">${arow('openp', S.openPeople ? 'users' : 'lock', S.openPeople ? tt('Thấy tất cả người Điếc đã lưu') : tt('Chỉ thấy người trong khu vực mình giữ'), S.openPeople ? tt('Bấm để giới hạn lại') : tt('Và người do chính mình lưu. Bấm để cho thấy tất cả.'))}</div><div class="note">${tt('Hội đồng trưởng lão quyết định. Áp dụng cho công bố và giám thị nhóm.')}</div>
  <div class="grp">${tt('Đã xóa gần đây')}</div><div class="card">${trash.map(p => `<div class="row">${av(p, 36)}<span class="tx"><b>${esc(pName(p))}</b><div class="s">${tt('Xóa {d}', { d: fmt(p.deleted_at) })}</div></span><button class="btn" data-act="restore" data-id="${p.id}" style="min-height:44px;font-size:15px">${ic('rotate-ccw')}${tt('Khôi phục')}</button></div>`).join('') || `<div class="row s">${tt('Thùng rác trống.')}</div>`}</div>
  <div class="grp">${tt('Dữ liệu mẫu để trình diễn')}</div><div class="card">${arow('demo', 'sparkles', tt('Tạo người mẫu'), tt('Tên và thông tin giả, đặt ngẫu nhiên trong các khu vực thật'))}${demoN ? arow('undemo', 'trash-2', tt('Xóa {n} người mẫu', { n: demoN }), tt('Làm trước khi bắt đầu dùng thật'), 'style="color:var(--red)"') : ''}</div>` : ''}
  ${D.me.lock ? `<div class="grp">${tt('An toàn')}</div><div class="card">${arow('lock', S.locked ? 'lock-open' : 'lock', S.locked ? tt('Mở khóa app') : tt('Tạm khóa app'), S.locked ? tt('App đang khóa với mọi người trừ trưởng lão') : tt('Dùng khi mất điện thoại hoặc có vấn đề'), 'style="color:var(--red)"')}${D.me.admin ? `<button class="row" data-act="backup">${ic('download')}<span class="tx"><b>${tt('Tải bản sao lưu')}</b><div class="s">${tt('Một tệp chứa toàn bộ dữ liệu')}</div></span></button>` : ''}</div>` : ''}
  <div class="grp">${tt('Ngôn ngữ')}</div>${langPicker()}
  </div>`;
};

// ----- territory setup: boundary → auto split -----
// Heavy work runs in a Web Worker. Each ward starts loading (outline, then roads) the moment it is chosen,
// so the person can keep searching and choosing while the app works; the screen is updated in place.
let W = null, wSeq = 0; const wJobs = {};
function worker() {
  if (W) return W;
  W = new Worker('/geo-worker.js');
  W.onmessage = ({ data }) => { const j = wJobs[data.id]; if (!j) return; if (data.say) return j.say(...data.say); delete wJobs[data.id]; data.error ? j.no(new Error(data.error)) : j.ok(data.result); };
  return W;
}
const wcall = (fn, args, say = () => {}) => new Promise((ok, no) => { const id = ++wSeq; wJobs[id] = { ok, no, say }; worker().postMessage({ id, fn, args }); });
function wcancel() { if (W) W.terminate(); W = null; for (const k in wJobs) { wJobs[k].no(new Error(t('Đã dừng'))); delete wJobs[k]; } for (const a of TS?.areas || []) if (a.state === 'roads') a.state = 'geom-ok'; }

let TS = null;
const SIZE_LABEL = { small: 'Nhỏ', medium: 'Vừa', large: 'Lớn' };
const SIZE_H = { small: 2, medium: 3, large: 4.5 };
const hrs = h => String(Math.round(h * 2) / 2).replace('.', LANG === 'vi' ? ',' : '.');
const SIZES3 = ['small', 'medium', 'large'];
const fc = (f = []) => ({ type: 'FeatureCollection', features: f });
const tsInit = () => { TS ||= { areas: [], mode: 'search', results: null, sizes: {}, suggestSize: {}, suggest: [], hits: null, q: '', keep: D.territories.length > 0, snap: true, tool: 'draw', open: null, hist: [], sides: null, wards: [] }; };
const keeping = () => TS.keep && D.territories.length > 0;
// the area the saved territories already cover (they share edges exactly, so joining is quick)
let coverMemo = null;
function covered() {
  if (coverMemo && coverMemo[0] === D.territories) return coverMemo[1];
  const fs = D.territories.map(x => T.feature(x.geom)); let u = null;
  try { u = Geo.joinFaces(fs) || T.union(T.featureCollection(fs)); } catch (e) { try { u = T.union(T.featureCollection(fs)); } catch (x) { u = null; } }
  coverMemo = [D.territories, u]; return u;
}
// when adding, new territories continue the numbering of the saved ones
const firstNew = () => D.territories.reduce((a, x) => Math.max(a, parseInt(x.num, 10) || 0), 0) + 1;
const onSetup = () => stack[stack.length - 1][0] === 'setupTerr';
const readyAreas = () => TS.areas.filter(a => a.geom);

V.setupTerr = () => {
  tsInit();
  return `${bar(t('Ranh giới và khu vực'))}<div class="pad wide"><div style="display:flex;flex-direction:column;gap:10px">${TS.results ? `<div id="ts-res">${resultsHTML()}</div>` : `
   ${D.territories.length ? `<div class="seg"><button data-act="tkeep" data-v="1" aria-pressed="${!!TS.keep}">${ic('plus')}${tt('Thêm nơi mới')}</button><button data-act="tkeep" data-v="0" aria-pressed="${!TS.keep}">${ic('rotate-ccw')}${tt('Chia lại tất cả')}</button></div>
   <div class="note" style="margin-top:-4px">${TS.keep ? tt('{n} khu vực đã có giữ nguyên số và ranh giới. App chỉ chia những chỗ chưa có khu vực; số mới nối tiếp theo từng xã, phường.', { n: D.territories.length }) : tt('Lưu sẽ thay toàn bộ {n} khu vực hiện có. Người đã lưu được tự xếp lại vào khu vực mới.', { n: D.territories.length })}</div>` : ''}
   <div class="grp" style="margin-top:0">${tt('Bước 1 · Vùng của hội thánh')}</div>
   <div id="ts-tools">${toolsHTML()}</div>
   <div class="grp" style="margin:4px 4px 0">${tt('Hoặc tìm theo tên xã, phường')}</div>
   <div style="display:flex;gap:8px"><input class="field" id="aq" value="${esc(TS.q)}" placeholder="${tt('Ví dụ: Hà Đông, Chương Mỹ, Thanh Oai')}" autocomplete="off"><button class="btn pri" data-act="asearch" style="min-width:64px" aria-label="${tt('Tìm')}">${ic('search')}</button></div>
    <div class="note">${tt('Gõ một hoặc nhiều tên, cách nhau bằng dấu phẩy.')}</div><div id="ts-hits">${hitsHTML()}</div>
   <div id="ts-chosen">${chosenHTML()}</div>`}
  </div><div id="m" class="bigmap" style="margin-top:12px"></div></div>`;
};
function hitsHTML() {
  if (!TS.hits) return '';
  if (TS.hits === 'busy') return `<div class="note">${tt('Đang tìm')}…</div>`;
  if (TS.hits === 'error') return `<div class="note">${tt('Không tải được. Kiểm tra mạng rồi thử lại.')}</div>`;
  if (!TS.hits.length) return `<div class="card"><div class="row s">${tt('Không tìm thấy.')}</div></div>`;
  const have = new Set(TS.areas.map(a => String(a.id)));
  const list = TS.hits.filter(h => !have.has(String(h.id)));
  const n = list.filter(h => h.on).length;
  return `<div class="card">${list.map(h => `<label class="row" style="cursor:pointer"><input type="checkbox" data-hit="${h.id}" ${h.on ? 'checked' : ''} style="width:22px;height:22px"><span class="tx"><b>${esc(h.name)}</b>${h.parent ? `<div class="s">${esc(h.parent)}</div>` : ''}</span></label>`).join('')}</div>
   ${TS.hits.busy ? `<div class="note" style="display:flex;gap:8px;align-items:center"><span class="spin" style="width:18px;height:18px;border-width:2px"></span>${tt('Đang tìm')}…</div>` : ''}
   ${list.length ? `<button class="btn pri" data-act="hitsadd" ${n ? '' : 'disabled style="opacity:.5"'}>${ic('plus')}${tt('Thêm {n} nơi đã chọn', { n })}</button>` : ''}`;
}
const stateIcon = a => a.state === 'ready' ? `<span title="${tt('Sẵn sàng')}" style="color:var(--green)">${ic('circle-check')}</span>` : a.state === 'error' ? `<span style="color:var(--red)">${ic('triangle-alert')}</span>` : a.state === 'geom-ok' ? `<span style="color:var(--mute)">${ic('clock')}</span>` : '<span class="spin" style="width:20px;height:20px;border-width:2px"></span>';
const stateText = a => a.state === 'roads' && a.prog ? 'Đang tải đường · {a}/{b}' : a.state === 'error' ? (a.err === 'geom' ? 'Không tải được ranh giới' : 'Không tải được đường phố') : ({ geom: 'Đang tải ranh giới', 'geom-ok': 'Đã dừng tải đường', roads: 'Đang tải đường', ready: 'Sẵn sàng' }[a.state] || '');
function chosenHTML() {
  const b = boundaryGeom(), ready = TS.areas.filter(a => a.state === 'ready').length;
  const list = TS.mode === 'search' ? `<div class="grp" style="margin:6px 4px 4px">${tt('Đã chọn {n} nơi', { n: TS.areas.length })}</div><div class="card">${TS.areas.map((a, i) => `<div class="row" data-hl="ar:${a.key}">${stateIcon(a)}<span class="tx"><b>${esc(a.name)}</b><div class="s" id="st-${a.key}">${tt(stateText(a), a.prog || {})}</div></span>${a.state === 'error' || a.state === 'geom-ok' ? `<button class="btn" data-act="aretry" data-i="${i}" style="min-height:40px;font-size:15px">${ic('rotate-ccw')}${tt('Thử lại')}</button>` : ''}<button class="btn" data-act="arm" data-i="${i}" style="min-height:40px" aria-label="${tt('Bỏ')}">${ic('x')}</button></div>`).join('') || `<div class="row s">${tt('Chưa chọn nơi nào.')}</div>`}</div>
   ${TS.suggest.length ? `<div class="grp" style="margin:6px 4px 4px">${tt('Lân cận · bấm để thêm')}</div><div class="chips">${TS.suggest.map(s => `<button class="chip" data-act="sadd" data-id="${s.id}" data-hl="sg:${s.id}" style="min-height:40px;background:var(--card);border:1.5px dashed #7A49C9">${s.pending ? '<span class="spin" style="width:16px;height:16px;border-width:2px"></span>' : ic('plus')}${s.hole ? tt('Chỗ trống · {n} km²', { n: s.km }) : s.sure ? esc(s.name) : `<span style="opacity:.65;font-style:italic">${s.name ? esc(s.name) : tt('Chưa rõ tên')}…</span>`}</button>`).join('')}<button class="chip" data-act="saddall" style="min-height:40px;background:#7A49C9;color:#fff">${ic('plus')}${tt('Thêm tất cả')}</button></div>` : TS.suggestBusy ? `<div class="note">${tt('Đang tìm nơi lân cận')}…</div>` : ''}` : '';
  return `${list}
  <div class="grp">${tt('Bước 2 · Tự chia khu vực')}</div>
  <button class="btn pri" data-act="tbuild" ${b ? '' : 'disabled style="opacity:.5"'}>${ic('wand-sparkles')}${tt('Tự chia theo đường phố')}</button>
  <div class="note">${TS.mode === 'search' && TS.areas.length ? tt('Đường phố của {a} trên {b} nơi đã tải xong. Bấm Tự chia lúc nào cũng được; app sẽ tải nốt phần còn thiếu.', { a: ready, b: TS.areas.length }) + ' ' : ''}${tt('Vùng rộng nên làm trên máy tính hoặc iPad.')}</div>`;
}
const sizeBtn = (act, v, extra, on) => `<button data-act="${act}" data-v="${v}" ${extra} aria-pressed="${on}" style="min-height:52px;flex-direction:column;gap:0;line-height:1.25">${tt(SIZE_LABEL[v])}<span style="font-size:13px;font-weight:500;color:var(--sub)">${tt('{h} giờ', { h: hrs(SIZE_H[v]) })}</span></button>`;
const planRow = (k, v, label) => `<div style="display:flex;align-items:center;gap:10px;margin-top:10px"><span style="flex:1">${tt(label)}</span><button class="btn" data-act="plan" data-k="${k}" data-v="-1" style="width:48px;padding:0;font-size:22px" aria-label="${tt('Bớt')}" ${v < 2 ? 'disabled' : ''}>−</button><b style="font-size:22px;min-width:32px;text-align:center">${v}</b><button class="btn" data-act="plan" data-k="${k}" data-v="1" style="width:48px;padding:0" aria-label="${tt('Thêm')}">${ic('plus')}</button></div>`;
function resultsHTML() {
  const R = TS.results, list = TS.wards, cnt = {}, mins = {}; for (const x of R) { cnt[x.ward] = (cnt[x.ward] || 0) + 1; mins[x.ward] = (mins[x.ward] || 0) + (x.min || 0); }
  const all = R.length + (keeping() ? D.territories.length : 0), tm = TS.teams ||= 4, pm = TS.perMonth ||= 2, mon = Math.max(1, Math.ceil(all / tm / pm)), same = SIZES3.find(v => list.every(a => (TS.sizes[a.key] || 'medium') === v));
  return `<div class="card pad"><h2>${tt('{n} khu vực', { n: R.length })}</h2><div style="color:var(--sub);margin-top:4px">${tt('Mỗi khu vực vừa một buổi đi xe máy: ghé mỗi xóm hỏi một hai nhà, rồi chạy sang xóm kế tiếp.')}</div>
   <div class="note" style="margin-top:8px;display:flex;gap:10px;align-items:center"><svg width="28" height="14" aria-hidden="true" style="flex:none"><circle cx="14" cy="7" r="5" fill="#FF7A00" stroke="#fff" stroke-width="2"/></svg><span>${tt('Điểm nên ghé hỏi. App đoán theo nơi có nhiều ngõ xóm.')}</span></div>${TS.cuts && TS.cuts.length ? `<div class="note" style="margin-top:6px;display:flex;gap:10px;align-items:center"><svg width="28" height="6" aria-hidden="true" style="flex:none"><line x1="0" y1="3" x2="28" y2="3" stroke="currentColor" stroke-width="2.5" stroke-dasharray="4 4"/></svg><span>${tt('Đường nét đứt là ranh giới không theo con đường nào. App cắt thẳng ở đó để khu vực vừa cỡ.')}</span></div>` : ''}</div>
  <div class="card pad"><b>${tt('Cả hội thánh cùng đi hết vùng trong bao lâu?')}</b>${planRow('teams', tm, 'Số nhóm đi tìm')}${planRow('perMonth', pm, 'Mỗi nhóm đi mấy buổi một tháng')}
   <div style="margin-top:12px;font-weight:600">${tt('Cả hội thánh: khoảng {n} tháng', { n: mon })}</div>
   <div class="note" style="margin-top:4px">${mon <= 12 ? tt('Mỗi buổi một nhóm đi một khu vực.') : tt('Hội thánh ít người hoặc vùng rộng thì có thể lâu hơn một năm. Nên đi trước những nơi đã lâu chưa ai đến.')}</div></div>
  <div class="grp" style="margin-bottom:0">${tt('Mỗi khu vực đi trong bao lâu')}</div>
  ${list.length > 1 ? `<div class="note" style="margin:0 4px">${tt('Đặt tất cả')}</div><div class="seg">${SIZES3.map(v => sizeBtn('psizeall', v, '', same === v)).join('')}</div>` : ''}
  <div class="card">${list.map(a => { const n = cnt[a.key] || 0; return `<div class="row" data-hl="wd:${a.key}" style="flex-wrap:wrap;gap:8px"><span class="tag" style="background:#3A3A3C;color:#fff;min-width:44px;text-align:center">${esc(a.code)}</span><span class="tx"><b>${esc(a.name)}</b><div class="s">${n ? tt('{n} khu vực, mỗi khu khoảng {h} giờ', { n, h: hrs(Math.max(30, mins[a.key] / n) / 60) }) : tt('Ít xóm, đã gộp vào nơi bên cạnh')}</div></span>${TS.dividing ? '<span class="spin" style="width:20px;height:20px;border-width:2px"></span>' : ''}${n ? `<div class="seg" style="width:100%">${SIZES3.map(v => sizeBtn('psize', v, `data-k="${a.key}"`, (TS.sizes[a.key] || 'medium') === v)).join('')}</div>` : ''}</div>`; }).join('')}</div>
  <button class="btn pri" data-act="tsave">${ic('check')}${keeping() ? tt('Thêm {n} khu vực', { n: R.length }) : tt('Lưu {n} khu vực', { n: R.length })}</button>
  <div class="grid2"><button class="btn" data-act="tredo">${ic('pen-line')}${tt('Sửa ranh giới')}</button><button class="btn" data-act="tbuild" data-fresh="1">${ic('rotate-ccw')}${tt('Tải lại dữ liệu đường')}</button></div>
  ${D.territories.length ? `<div class="note">${keeping() ? tt('{n} khu vực đã có giữ nguyên số và ranh giới. App chỉ chia những chỗ chưa có khu vực; số mới nối tiếp theo từng xã, phường.', { n: D.territories.length }) : tt('Lưu sẽ thay toàn bộ {n} khu vực hiện có. Người đã lưu được tự xếp lại vào khu vực mới.', { n: D.territories.length })}</div>` : ''}`;
}
// suggested places to ask, as dots on a map
function addStops(m) {
  m.addSource('stops', { type: 'geojson', data: fc() });
  m.addLayer({ id: 'stops', type: 'circle', source: 'stops', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2, 14, 6, 17, 10], 'circle-color': '#FF7A00', 'circle-stroke-color': '#fff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 0.5, 14, 2] } });
}
const stopsFC = l => fc((l || []).map(p => T.point(p)));
const stopsIn = x => { const b = x._b ||= boxOf(x.geom); return ((D.settings && D.settings.stops) || []).filter(p => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && inGeom(p, x.geom)); };
let bMemo = null;
function boundaryGeom() { // everything chosen or drawn
  const g = readyAreas(); if (!g.length) return null;
  const sig = g.map(a => a.key).join();
  if (bMemo && bMemo[0] === sig) return bMemo[1];
  let u = g[0].geom;
  try { if (g.length > 1) u = T.union(T.featureCollection(g.map(a => T.feature(a.geom)))).geometry; } catch (e) {}
  bMemo = [sig, u]; return u;
}
// update the screen in place: no map rebuild, no lost typing
function refreshSetup() {
  if (!onSetup() || !TS) return;
  const c = $('#ts-chosen'); if (c) c.innerHTML = chosenHTML();
  const tl = $('#ts-tools'); if (tl) tl.innerHTML = toolsHTML();
  const h = $('#ts-hits'); if (h) h.innerHTML = hitsHTML();
  const r = $('#ts-res'); if (r) r.innerHTML = resultsHTML();
  const m = maps[0]; if (!m || !m.getSource('b')) return;
  const b = boundaryGeom();
  m.getSource('b').setData(b ? T.feature(b) : fc());
  if (m.getSource('ch')) m.getSource('ch').setData(fc(readyAreas().map(a => ({ type: 'Feature', geometry: a.geom, properties: { id: a.key } }))));
  m.getSource('sg').setData(fc(TS.suggest.filter(s => s.geom).map(s => ({ type: 'Feature', geometry: s.geom, properties: { id: s.id, name: s.name } }))));
  drawSetupMap();
  if (m.getSource('cuts')) m.getSource('cuts').setData(TS.results ? cutsFC(TS.cuts) : fc());
  if (m.getSource('stops')) m.getSource('stops').setData(TS.results ? stopsFC(TS.stops) : fc());
  for (const id of ['b-fill', 'b-line', 'sg-fill', 'sg-line', 'sg-name', 'ch-fill']) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', TS.results ? 'none' : 'visible');
}
function drawSetupMap() { // territories on the setup map: saved ones grey while adding; the lit ward's stand out
  const m = maps[0]; if (!m || !m.getSource('terr') || !TS) return;
  const old = keeping() ? D.territories.map(x => ({ type: 'Feature', geometry: x.geom, properties: { num: x.num, st: 'none', col: '#8E8E93', dim: 1 } })) : [];
  m.getSource('terr').setData(fc([...old, ...(TS.results ? TS.results.map((x, i) => ({ type: 'Feature', geometry: x.geom, properties: { num: x.num, ward: x.ward, st: 'none', col: TC[i % 6], dim: TS.litWard && x.ward !== TS.litWard ? 1 : 0 } })) : [])]));
}
function fitSetup() {
  const m = maps[0]; if (!m) return;
  const gs = TS.results ? TS.results.map(x => x.geom) : [...readyAreas().map(a => a.geom), ...TS.suggest.filter(s => s.geom).map(s => s.geom)];
  if (gs.length) m.fitBounds(bboxOf(gs), { padding: 30, duration: 400 });
}
MOUNT.setupTerr = () => {
  TS.drawOn = false;
  const gs = TS.results ? TS.results.map(x => x.geom) : [...readyAreas().map(a => a.geom), ...TS.suggest.filter(s => s.geom).map(s => s.geom)];
  const m = makeMap($('#m'), { bounds: TS.cam ? null : gs.length ? bboxOf(gs) : D.territories.length ? bboxOf(D.territories.map(x => x.geom)) : null, center: TS.cam?.[0] || here(), zoom: TS.cam?.[1] || 12, people: false });
  m.on('moveend', () => { TS.cam = [m.getCenter(), m.getZoom()]; });
  m.on('load', () => {
    m.addSource('sg', { type: 'geojson', data: fc() });
    m.addLayer({ id: 'sg-fill', type: 'fill', source: 'sg', paint: { 'fill-color': '#7A49C9', 'fill-opacity': 0.06 } });
    m.addLayer({ id: 'sg-line', type: 'line', source: 'sg', paint: { 'line-color': '#7A49C9', 'line-width': 2, 'line-dasharray': [2, 2] } });
    if (m.getStyle().glyphs) m.addLayer({ id: 'sg-name', type: 'symbol', source: 'sg', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 14 }, paint: { 'text-color': '#5A2DA8', 'text-halo-color': '#fff', 'text-halo-width': 2 } });
    m.on('click', 'sg-fill', e => { if (!TS.results && !TS.drawOn) addSuggested(e.features[0].properties.id); });
    m.addSource('b', { type: 'geojson', data: fc() });
    m.addLayer({ id: 'b-fill', type: 'fill', source: 'b', paint: { 'fill-color': '#0A60D0', 'fill-opacity': 0.14 } });
    m.addLayer({ id: 'b-line', type: 'line', source: 'b', paint: { 'line-color': '#0A60D0', 'line-width': 3 } });
    m.addSource('ch', { type: 'geojson', data: fc() });
    m.addLayer({ id: 'ch-fill', type: 'fill', source: 'ch', paint: { 'fill-color': '#000', 'fill-opacity': 0.01 } });
    m.addSource('hl', { type: 'geojson', data: fc() });
    m.addLayer({ id: 'hl-fill', type: 'fill', source: 'hl', paint: { 'fill-color': '#FFD60A', 'fill-opacity': 0.35 } });
    m.addLayer({ id: 'hl-line', type: 'line', source: 'hl', paint: { 'line-color': '#FF9F0A', 'line-width': 4 } });
    const hov = (layer, pre) => {
      m.on('mousemove', layer, e => { if (TS.results || TS.drawOn) return; m.getCanvas().style.cursor = layer === 'sg-fill' ? 'pointer' : ''; setHL(pre + e.features[0].properties.id); });
      m.on('mouseleave', layer, () => { if (TS.drawOn) return; m.getCanvas().style.cursor = ''; setHL(null); });
    };
    hov('sg-fill', 'sg:'); hov('ch-fill', 'ar:');
    m.on('mousemove', 'terr-fill', e => { if (!TS || !TS.results) return; const w = e.features[0].properties.ward; if (w) setHL('wd:' + w); });
    m.on('mouseleave', 'terr-fill', () => { if (TS && TS.results) setHL(null); });
    addStops(m); if (m.getLayer('terr-num')) m.moveLayer('terr-num');
    m.addSource('pen', { type: 'geojson', data: fc() });
    m.addLayer({ id: 'pen-raw', type: 'line', source: 'pen', filter: ['==', ['get', 'k'], 'raw'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FF7A00', 'line-width': 3, 'line-opacity': 0.55 } });
    m.addLayer({ id: 'pen-halo', type: 'line', source: 'pen', filter: ['==', ['get', 'k'], 'fit'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 9 } });
    m.addLayer({ id: 'pen-fit', type: 'line', source: 'pen', filter: ['==', ['get', 'k'], 'fit'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0A60D0', 'line-width': 5 } });
    m.addLayer({ id: 'pen-end', type: 'circle', source: 'pen', filter: ['==', ['get', 'k'], 'end'], paint: { 'circle-radius': 10, 'circle-color': '#34C759', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
    penWire(m);
    refreshSetup();
  });
};

// background loading of chosen areas: outline (if not known yet), then streets in the worker; neighbours are looked up separately
const loadQ = []; let loadBusy = false;
function addArea(id, name, level, geom, parent) {
  if (TS.areas.some(a => String(a.id) === String(id))) return;
  const a = { id: String(id), key: 'rel' + id, name, level, parent, geom: geom || null, state: 'geom' };
  TS.areas.push(a); TS.suggest = TS.suggest.filter(s => String(s.id) !== String(id));
  loadQ.push(a); pumpLoad(); refreshSetup();
}
async function pumpLoad() {
  if (loadBusy) return; loadBusy = true;
  while (loadQ.length) {
    const a = loadQ.shift(); if (!TS || !TS.areas.includes(a)) continue;
    if (!a.geom) {
      try { const r = (await Geo.lookup([a.id]))[0]; if (!r) throw new Error('?'); a.geom = r.geom; a.level ||= r.level; a.parent ||= r.parent; }
      catch (e) { a.state = 'error'; a.err = 'geom'; refreshSetup(); continue; }
    }
    if (!TS || !TS.areas.includes(a)) continue;
    if (TS.areas.filter(x => x.geom).length <= 2) fitSetup();
    loadRoads(a);
    refreshFaces();
  }
  loadBusy = false;
}
function loadRoads(a) {
  a.state = 'roads'; a.err = null; a.prog = null; refreshSetup();
  wcall('prefetch', [a.key, a.geom], (m, p, v) => { a.prog = v; const el = $('#st-' + a.key); if (el) el.textContent = t(stateText(a), a.prog || {}); })
    .then(() => { a.state = 'ready'; refreshSetup(); })
    .catch(() => { if (a.state === 'roads') { a.state = 'error'; a.err = 'roads'; } refreshSetup(); });
}
// neighbours: outlines come from the map tiles at once; their names come from Nominatim, nearest first
const NAMES = new Map(); // outline key -> area {id, name, level, parent}, or null when it is not a ward or commune
let facesAll = [], facesBusy = false, facesAgain = false, naming = false;
async function refreshFaces() {
  if (!TS) return; if (facesBusy) { facesAgain = true; return; }
  const ch = readyAreas(); if (!ch.some(a => !a.custom)) { updateSuggest(); return; }
  facesBusy = true; TS.suggestBusy = true; refreshSetup();
  const boxes = ch.map(a => { const b = T.bbox(T.feature(a.geom)); return [b[0] - 0.12, b[1] - 0.12, b[2] + 0.12, b[3] + 0.12]; });
  try { facesAll = await wcall('faces', [boxes]); } catch (e) {}
  facesBusy = false; if (TS) TS.suggestBusy = false;
  if (facesAgain) { facesAgain = false; return refreshFaces(); }
  updateSuggest();
}
function updateSuggest() {
  if (!TS) return;
  const ch = readyAreas(), w0 = ch.find(a => !a.custom); if (!w0) { TS.suggest = []; refreshSetup(); return; }
  const chosen = new Set(TS.areas.map(a => a.id)), lv = w0.level;
  // points every 50 m along the chosen edges, in a grid: an outline that comes near them touches the chosen area
  const G = 0.002, grid = new Set();
  for (const a of ch) for (const ring of (a.geom.type === 'Polygon' ? [a.geom.coordinates[0]] : a.geom.coordinates.map(p => p[0]))) for (let j = 1; j < ring.length; j++) {
    const p = ring[j - 1], q = ring[j], n = Math.ceil(T.distance(p, q) / 0.05) || 1;
    for (let k = 0; k <= n; k++) grid.add(Math.floor((p[0] + (q[0] - p[0]) * k / n) / G) + ':' + Math.floor((p[1] + (q[1] - p[1]) * k / n) / G));
  }
  const near = f => { for (const ring of f.geom.coordinates) for (const v of ring) { const cx = Math.floor(v[0] / G), cy = Math.floor(v[1] / G); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (grid.has((cx + i) + ':' + (cy + j))) return true; } return false; };
  const feats = ch.map(a => T.feature(a.geom)), seen = new Set(), keep = new Map((TS.suggest || []).map(x => [x.id, x]));
  const list = [];
  for (const f of facesAll) {
    const nm = NAMES.get(f.key);
    if (nm === null || (nm && (chosen.has(nm.id) || seen.has(nm.id) || (lv && nm.level && nm.level !== lv)))) continue;
    if (feats.some(c => T.booleanPointInPolygon(f.pt, c)) || !near(f)) continue;
    if (nm) seen.add(nm.id);
    list.push({ id: f.key, geom: f.geom, pt: f.pt, name: nm ? nm.name : f.label, sure: !!nm, rel: nm && nm.id, level: nm && nm.level, parent: nm && nm.parent, pending: keep.get(f.key)?.pending });
  }
  // gaps left inside what is chosen (no outline on the map for them): offer them too
  const u = boundaryGeom();
  if (u) for (const poly of (u.type === 'Polygon' ? [u.coordinates] : u.coordinates)) for (const ring of poly.slice(1)) {
    const h = T.polygon([ring.slice().reverse()]), A = T.area(h); if (A < 20000) continue;
    if (list.some(x => !x.hole && T.booleanPointInPolygon(x.pt, h))) continue;
    const pt = T.pointOnFeature(h).geometry.coordinates;
    list.push({ id: 'hole:' + pt[0].toFixed(4) + ',' + pt[1].toFixed(4), geom: h.geometry, pt, hole: true, sure: true, km: (A / 1e6).toFixed(1) });
  }
  TS.suggest = list; refreshSetup(); nameQueue();
}
async function nameQueue() {
  if (naming) return; naming = true;
  while (TS) {
    const ch = readyAreas(); if (!ch.length) break;
    const c = T.centroid(T.featureCollection(ch.map(a => T.feature(a.geom)))).geometry.coordinates;
    const todo = TS.suggest.filter(s => !s.hole && !NAMES.has(s.id)).sort((a, b) => T.distance(a.pt, c) - T.distance(b.pt, c));
    if (!todo.length) break;
    const s = todo[0];
    try { NAMES.set(s.id, await Geo.areaAt(s.pt, 0)); } catch (e) { NAMES.set(s.id, undefined); s.sure = true; }
    updateSuggest();
  }
  naming = false;
}
let customN = 0;
function addCustom(geom, name) { // a gap between chosen places: used as it is, no lookup
  const a = { id: 'c' + Date.now() + (customN++), key: 'c' + Date.now() + customN, name, level: 0, geom, state: 'roads', custom: true };
  TS.areas.push(a); loadRoads(a); refreshFaces(); refreshSetup();
}
async function addSuggested(id) {
  const s = TS.suggest.find(x => String(x.id) === String(id)); if (!s) return;
  if (s.hole) { addCustom(s.geom, t('Chỗ trống · {n} km²', { n: s.km })); return; }
  if (!s.rel) {
    s.pending = true; refreshSetup();
    try { const r = await Geo.areaAt(s.pt, 3); NAMES.set(s.id, r); if (r) { s.rel = r.id; s.name = r.name; s.level = r.level; s.parent = r.parent; } } catch (e) {}
    s.pending = false;
    if (!s.rel) { updateSuggest(); return; }
  }
  addArea(s.rel, s.name, s.level, null, s.parent);
}
// ----- the pen: scribble the outline, it settles on the roads you can see -----
// One tool for everything: a round draws the area, a stroke over the edge redraws that stretch (outwards adds, inwards removes).
let DW = null, dSeq = 0; const dJobs = {};
function dcall(fn, ...args) { // its own worker, so drawing never waits for street loading
  if (!DW) { DW = new Worker('/geo-worker.js'); DW.onmessage = ({ data }) => { if (data.say) return; const j = dJobs[data.id]; delete dJobs[data.id]; if (j) data.error ? j.no(new Error(data.error)) : j.ok(data.result); }; }
  return new Promise((ok, no) => { const id = ++dSeq; dJobs[id] = { ok, no }; DW.postMessage({ id, fn, args }); });
}
const km2 = g => g ? T.area(T.feature(g)) / 1e6 : 0;
const kmTxt = n => (n < 10 ? n.toFixed(n < 1 ? 2 : 1) : String(Math.round(n))).replace('.', LANG === 'vi' ? ',' : '.');
const remember = () => { TS.hist.push({ areas: TS.areas.slice(), open: TS.open, sides: TS.sides }); if (TS.hist.length > 40) TS.hist.shift(); };
function setShape(geom) { // the drawn outline takes the place of everything chosen so far
  TS.areas = geom ? [{ id: 'c' + Date.now(), key: 'c' + Date.now() + (customN++), name: t('Vùng đã vẽ · {n} km²', { n: kmTxt(km2(geom)) }), level: 0, geom, state: 'drawn', custom: true }] : [];
  TS.open = null; TS.sides = null; loadQ.length = 0; updateSuggest();
}
function undoShape() { const h = TS.hist.pop(); if (!h) return; TS.areas = h.areas; TS.open = h.open; TS.sides = h.sides; updateSuggest(); refreshSetup(); penShow(); drawBar(); if (!TS.drawOn) settle(); }
function settle() { // after drawing: load the streets and name the roads along the outline
  for (const a of TS.areas) if (a.state === 'drawn') loadRoads(a);
  const b = boundaryGeom(); if (b && !TS.sides && TS.areas.every(a => a.custom)) dcall('sides', b).then(r => { if (TS && boundaryGeom() === b) { TS.sides = r; refreshSetup(); } }).catch(() => {});
  refreshSetup();
}
const DEMO = `<svg class="pendemo" viewBox="0 0 84 60" aria-hidden="true"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M0 14H84M0 46H84M16 0V60M66 0V60M41 0V60M0 30H84" stroke="light-dark(#D1D1D6,#55555A)" stroke-width="3"/><path class="p1" pathLength="100" d="M20 11C32 17 50 9 62 17S70 38 63 44 34 42 21 49 13 24 20 11" stroke="#FF7A00" stroke-width="2.5"/><path class="p2" pathLength="100" d="M16 14H66V46H16Z" stroke="#0A60D0" stroke-width="4"/></g></svg>`;
function toolsHTML() {
  const b = boundaryGeom(), wards = readyAreas().some(a => !a.custom), S = TS.sides, saved = !b && !TS.keep && D.settings.boundary;
  const side = (k, n) => S[k].length ? `<div class="row" style="min-height:0;padding:8px 14px;align-items:baseline"><b style="width:52px;flex:none">${tt(n)}</b><span class="tx">${S[k].map(esc).join(' · ')}</span></div>` : '';
  return `${b ? '' : `<div class="card pad" style="display:flex;gap:14px;align-items:center">${DEMO}<div style="flex:1">${tt('Vẽ một vòng quanh vùng của hội thánh, không cần chính xác. Đường vẽ tự về những con đường đang thấy trên bản đồ.')}</div></div>`}
   <button class="btn pri" data-act="pen">${ic('pencil')}${b ? tt('Sửa ranh giới trên bản đồ') : tt('Vẽ ranh giới')}</button>
   ${saved ? `<button class="btn" data-act="pensaved">${ic('map')}${tt('Bắt đầu từ ranh giới đang có')}</button>` : ''}
   ${wards ? `<button class="btn" data-act="penroads" ${TS.toRoads ? 'disabled' : ''}>${TS.toRoads ? '<span class="spin" style="width:20px;height:20px;border-width:2px"></span>' : ic('signpost')}${tt('Đưa ranh giới về các đường lớn')}</button>` : ''}
   ${TS.hist.length ? `<button class="btn" data-act="penundo">${ic('undo-2')}${tt('Hoàn tác')}</button>` : ''}
   ${S && ['N', 'E', 'S', 'W'].some(k => S[k].length) ? `<div class="grp" style="margin:6px 4px 0">${tt('Ranh giới đi theo')}</div><div class="card" style="padding:6px 0">${side('N', 'Bắc')}${side('E', 'Đông')}${side('S', 'Nam')}${side('W', 'Tây')}</div>` : ''}`;
}
function drawBar() {
  const el = $('#dbar'); if (!el || !TS) return;
  const b = boundaryGeom(), z = maps[0].getZoom();
  const hint = TS.tool === 'move' ? tt('Kéo để di chuyển bản đồ.') : TS.open ? tt('Vẽ tiếp từ chấm xanh. Về tới chấm kia là khép vòng.') : b ? tt('Vẽ lại đoạn mép muốn sửa: vẽ ra ngoài là thêm, vẽ vào trong là bớt.') : tt('Vẽ một vòng quanh vùng của hội thánh. Vẽ từng đoạn cũng được.');
  el.innerHTML = `<div class="dtop"><div class="dhint">${!b && !TS.open && TS.tool !== 'move' ? DEMO : ''}<span>${hint}</span>${TS.busyPen ? '<span class="spin" style="width:20px;height:20px;border-width:2px;flex:none"></span>' : ''}</div>${TS.open ? `<button class="btn grn" data-act="penclose">${ic('check')}${tt('Khép vòng')}</button>` : ''}</div>
   <div class="dzoom"><button class="btn" data-act="penzoom" data-v="1" aria-label="${tt('Phóng to')}">${ic('plus')}</button><button class="btn" data-act="penzoom" data-v="-1" aria-label="${tt('Thu nhỏ')}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>
   <div class="dbot"><div class="dlevel">${ic('signpost')}${TS.snap ? (z < 13 ? tt('Đang bám đường lớn · phóng to để bám đường nhỏ') : z < 15.2 ? tt('Đang bám cả đường nhỏ · thu nhỏ để chỉ bám đường lớn') : tt('Đang bám cả ngõ')) : tt('Đi đúng theo nét vẽ')}</div>
   <div class="drow"><div class="seg"><button data-act="pentool" data-v="draw" aria-pressed="${TS.tool !== 'move'}">${ic('pencil')}${tt('Vẽ')}</button><button data-act="pentool" data-v="move" aria-pressed="${TS.tool === 'move'}">${ic('map')}${tt('Di chuyển')}</button></div>
   <button class="btn" data-act="penundo" ${TS.hist.length ? '' : 'disabled'}>${ic('undo-2')}${tt('Hoàn tác')}</button><button class="btn" data-act="pensnap" aria-pressed="${TS.snap}">${ic(TS.snap ? 'circle-check' : 'signpost')}${tt('Bám đường')}</button><button class="btn pri" data-act="pendone">${ic('check')}${tt('Xong')}</button></div></div>`;
}
function penShow(raw, fit) { // the stroke in hand, the road line it settles on, and the ends of an unfinished outline
  const m = maps[0]; if (!m || !m.getSource('pen') || !TS) return;
  const L = (c, k) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: c }, properties: { k } }), out = [];
  if (TS.drawOn) {
    if (fit && fit.length > 1) out.push(L(fit, 'fit')); if (TS.open && !(fit && fit.length > TS.open.length)) out.push(L(TS.open, 'fit'));
    if (raw && raw.length > 1) out.push(L(raw, 'raw'));
    if (TS.open) for (const p of [TS.open[0], TS.open[TS.open.length - 1]]) out.push({ type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: { k: 'end' } });
  }
  m.getSource('pen').setData(fc(out));
}
function penMode(on) {
  const m = maps[0]; if (!m) return;
  TS.drawOn = on; const el = $('#m'), box = m.getCanvasContainer();
  el.classList.toggle('drawing', on); setHL(null);
  let bar = $('#dbar'); if (on && !bar) { bar = document.createElement('div'); bar.id = 'dbar'; el.append(bar); } if (!on && bar) bar.remove();
  const pen = on && TS.tool !== 'move';
  for (const h of ['dragPan', 'touchZoomRotate', 'doubleClickZoom']) m[h][pen ? 'disable' : 'enable'](); if (!pen) m.touchZoomRotate.disableRotation();
  box.style.touchAction = pen ? 'none' : ''; box.style.cursor = pen ? 'crosshair' : '';
  m.resize(); refreshSetup(); penShow(); drawBar(); if (on) penWarm();
}
function penWarm() { const m = maps[0]; if (m && TS && TS.drawOn) { const b = m.getBounds(); dcall('warm', [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], m.getZoom()).catch(() => {}); } }
function penWire(m) {
  const box = m.getCanvasContainer(), fingers = new Map(); let pts = null, pan = null, busyP = false, again = false, fit = null, seq = 0;
  const xy = e => { const r = box.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const at = e => { const l = m.unproject(xy(e)); return [+l.lng.toFixed(7), +l.lat.toFixed(7)]; };
  const opts = x => ({ mpp: 40075016.7 * Math.cos(m.getCenter().lat * Math.PI / 180) / (512 * 2 ** m.getZoom()), zoom: m.getZoom(), snap: TS.snap, geom: boundaryGeom(), open: TS.open, ...x });
  const live = async () => { // show the road line while the hand is still moving; always the newest stroke, never a queue
    if (busyP) { again = true; return; } busyP = true; const my = seq;
    try { const r = await dcall('stroke', pts, opts({ preview: true })); if (my === seq && pts && r) { fit = r.line; penShow(pts, fit); } } catch (e) {}
    busyP = false; if (again && pts) { again = false; live(); }
  };
  const two = () => { const [a, b] = [...fingers.values()]; return { c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; };
  const on = () => TS && TS.drawOn && TS.tool !== 'move';
  box.addEventListener('contextmenu', e => { if (on()) e.preventDefault(); });
  box.addEventListener('pointerdown', e => {
    if (!on()) return; e.preventDefault(); box.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, xy(e));
    if (fingers.size === 2) { pts = null; seq++; penShow(); pan = two(); return; } // a second finger moves and zooms the map
    if (e.button > 0) { pan = { c: xy(e), d: 0 }; return; }                        // so does the right mouse button
    if (fingers.size > 1 || TS.busyPen) return;
    pts = [at(e)]; fit = null; seq++;
  });
  box.addEventListener('pointermove', e => {
    if (!fingers.has(e.pointerId)) return; fingers.set(e.pointerId, xy(e));
    if (pan) { const n = pan.d ? (fingers.size > 1 ? two() : null) : { c: xy(e), d: 0 }; if (!n) return; m.panBy([pan.c[0] - n.c[0], pan.c[1] - n.c[1]], { duration: 0 }); if (n.d) m.jumpTo({ zoom: m.getZoom() + Math.log2(n.d / pan.d), around: m.unproject(n.c) }); pan = n; return; }
    if (!pts) return;
    for (const c of (e.getCoalescedEvents ? e.getCoalescedEvents() : [e])) { const p = at(c), a = m.project(p), b = m.project(pts[pts.length - 1]); if (Math.hypot(a.x - b.x, a.y - b.y) > 3) pts.push(p); }
    penShow(pts, fit); if (TS.snap && pts.length > 6) live();
  });
  const up = async e => {
    fingers.delete(e.pointerId); if (pan) { if (!fingers.size) { pan = null; } else if (pan.d && fingers.size < 2) pan.d = pan.d; if (!fingers.size) penWarm(); return; }
    if (!pts) return; const st = pts; pts = null; seq++; again = false;
    const a = m.project(st[0]); if (e.type === 'pointercancel' || st.length < 3 || Math.max(...st.map(p => { const q = m.project(p); return Math.hypot(q.x - a.x, q.y - a.y); })) < 24) { penShow(); return; }
    TS.busyPen = true; drawBar(); penShow(st, fit); const me = TS;
    let r = null, err = null; try { r = await dcall('stroke', st, opts()); } catch (x) { err = x; }
    if (TS !== me) return; TS.busyPen = false;
    if (err) toast(t('Không tải được bản đồ. Kiểm tra mạng rồi vẽ lại.'));
    else if (!r || r.kind === 'none' || (r.kind === 'new' && !r.geom)) toast(t('Nét vẽ chưa chạm vào ranh giới. Bắt đầu và kết thúc ở mép vùng xanh.'));
    else {
      remember();
      if (r.kind === 'open') TS.open = r.line;
      else { setShape(r.geom); if (r.delta !== undefined) toast(t(r.delta >= 0 ? 'Đã thêm {n} km²' : 'Đã bớt {n} km²', { n: kmTxt(Math.abs(r.delta) / 1e6) }), undoShape); }
    }
    refreshSetup(); penShow(); drawBar();
  };
  box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  m.on('moveend', () => { if (TS && TS.drawOn) { drawBar(); if (!pan) penWarm(); } });
}
// wards: the drawn area is grouped by ward or commune, so each is divided on its own and named by a short code (HĐ-01)
const WARDGEO = new Map(); // ward id -> exact outline
const plain = x => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
const short = name => (name || '').replace(/^(Phường|Xã|Đặc khu|Thị trấn|Thị xã|Quận|Huyện)\s+/i, '').trim();
function wardCodes(wards) {
  const saved = (keeping() && D.settings && D.settings.wards) || {}, codes = {};
  const taken = new Set((keeping() ? D.territories : []).map(x => (String(x.num).match(/^(.+)-\d+$/) || [])[1]).filter(Boolean));
  for (const [id, c] of Object.entries(saved)) if (!wards.some(w => w.key === id)) taken.add(c);
  // first letter of each word (Đ stays Đ); when two wards share them, add more letters of the last word, then the first
  const words = w => short(w.name).split(/\s+/).filter(Boolean).map(x => x[0] === 'Đ' || x[0] === 'đ' ? 'Đ' + plain(x.slice(1)).toUpperCase() : plain(x).toUpperCase());
  const tries = w => { const ws = words(w); if (!ws.length) return ['KV']; const base = ws.map(x => x[0]).join(''), out = [base], last = ws[ws.length - 1], first = ws[0];
    for (let i = 1; i < last.length; i++) out.push(base + last.slice(1, i + 1)); for (let i = 1; i < first.length; i++) out.push(first.slice(0, i + 1) + ws.slice(1).map(x => x[0]).join(''));
    for (let k = 2; k < 10; k++) out.push(base + k); return out; };
  const list = wards.filter(w => !saved[w.key]);
  for (const w of wards) if (saved[w.key]) codes[w.key] = saved[w.key];
  // wards that share a code: lengthen it for all of them the same way until they differ (Thường Tín TTI, Thanh Trì TTR; Từ Liêm TUL, Thanh Liệt THL)
  const used = c => taken.has(c) || Object.values(codes).includes(c), groups = new Map(); for (const w of list) { const b = tries(w)[0]; (groups.get(b) || groups.set(b, []).get(b)).push(w); }
  for (const [base, g] of groups) {
    if (g.length === 1 && !used(base)) { codes[g[0].key] = base; continue; }
    const ways = []; for (let i = 1; i < 5; i++) { ways.push(w => { const x = words(w), l = x[x.length - 1] || ''; return base + l.slice(1, i + 1); }, w => { const x = words(w), f = x[0] || ''; return f.slice(0, i + 1) + x.slice(1).map(y => y[0]).join(''); }); }
    const way = ways.find(f => { const c = g.map(f); return new Set(c).size === g.length && !c.some(x => used(x) || x === base); });
    g.forEach((w, i) => { codes[w.key] = way ? way(w) : base + (i + 2); });
  }
  return codes;
}
async function deriveWards(b, say) {
  const B = T.feature(b), bb = T.bbox(B);
  say('Đang xem vùng này thuộc những xã, phường nào', 0.02);
  let faces = []; try { faces = await wcall('faces', [[[bb[0] - 0.02, bb[1] - 0.02, bb[2] + 0.02, bb[3] + 0.02]]]); } catch (e) {}
  const known = readyAreas().filter(a => !a.custom && /^\d+$/.test(a.id));
  for (const a of known) WARDGEO.set(a.id, { id: a.id, name: a.name, geom: a.geom });
  const ids = new Map(); // id -> name
  const over = f => { try { const x = T.intersect(T.featureCollection([T.feature(f.geom), B])); return x ? T.area(x) : 0; } catch (e) { return 0; } };
  const cand = faces.filter(f => { const fb = T.bbox(T.feature(f.geom)); return !(fb[2] < bb[0] || fb[0] > bb[2] || fb[3] < bb[1] || fb[1] > bb[3]); }).filter(f => over(f) > 20000);
  let k = 0;
  for (const f of cand) {
    k++;
    const hit = known.find(a => T.booleanPointInPolygon(f.pt, T.feature(a.geom)));
    if (hit) { ids.set(hit.id, hit.name); continue; }
    let nm = NAMES.get(f.key);
    if (nm === undefined && !NAMES.has(f.key)) { say('Đang xem vùng này thuộc những xã, phường nào', 0.02 + 0.03 * k / cand.length); try { nm = await Geo.areaAt(f.pt, 3); NAMES.set(f.key, nm); } catch (e) { nm = null; } }
    if (nm) ids.set(nm.id, nm.name);
  }
  const need = [...ids.keys()].filter(id => !WARDGEO.has(id));
  if (need.length) { try { for (const a of await Geo.lookup(need)) WARDGEO.set(a.id, a); } catch (e) {} }
  const wards = [];
  for (const [id, name] of ids) {
    const w = WARDGEO.get(id); if (!w) continue;
    let part = null; try { const x = T.intersect(T.featureCollection([T.feature(w.geom), B])); part = x && x.geometry; } catch (e) {}
    if (part && T.area(T.feature(part)) > 20000) wards.push({ key: id, name: w.name || name, geom: part });
  }
  if (!wards.length) wards.push({ key: 'all', name: D.settings.congregation || t('Khu vực'), geom: b });
  const codes = wardCodes(wards); for (const w of wards) w.code = codes[w.key];
  return wards;
}
// numbers per ward: HĐ-01, HĐ-02…; when adding, each code goes on from its highest number
function codeNums(list) {
  const byCode = {}; for (const x of D.territories) { const m = String(x.num).match(/^(.+)-(\d+)$/); if (keeping() && m) byCode[m[1]] = Math.max(byCode[m[1]] || 0, +m[2]); }
  const wk = new Map(TS.wards.map(w => [w.key, w])), next = {};
  for (const x of list) { const c = (wk.get(x.ward) || {}).code || 'KV'; next[c] = (next[c] ?? (byCode[c] || 0)) + 1; x.num = c + '-' + String(next[c]).padStart(2, '0'); }
  return list;
}
// light up an area on the map while the pointer is over its name, and the name while over its area
function setHL(code) {
  const m = maps[0]; if (!m || !m.getSource('hl') || !TS) return;
  let g = null;
  const [k, id] = code ? [code.slice(0, 2), code.slice(3)] : [];
  if (code) g = k === 'sg' ? TS.suggest.find(x => x.id === id)?.geom : k === 'wd' ? TS.wards.find(w => w.key === id)?.geom : TS.areas.find(a => a.key === id)?.geom;
  m.getSource('hl').setData(g ? T.feature(g) : fc());
  const lit = k === 'wd' ? id : null; if (TS.results && lit !== (TS.litWard || null)) { TS.litWard = lit; drawSetupMap(); }
  document.querySelectorAll('[data-hl].hov').forEach(e => e.classList.remove('hov'));
  if (code) document.querySelectorAll(`[data-hl="${code}"]`).forEach(e => e.classList.add('hov'));
}
document.addEventListener('mouseover', e => { const el = e.target.closest && e.target.closest('[data-hl]'); if (el && onSetup()) setHL(el.dataset.hl); });
document.addEventListener('mouseout', e => { const el = e.target.closest && e.target.closest('[data-hl]'); if (el && !el.contains(e.relatedTarget) && onSetup()) setHL(null); });
// progress panel: steps, elapsed time and a spinner, so it is clear the app is working
function progressSheet() {
  const narrow = innerWidth < 700, b = boundaryGeom(), km2 = b ? T.area(T.feature(b)) / 1e6 : 0;
  sheet(`<h2>${tt('Đang tự chia khu vực')}</h2>
  <div style="display:flex;align-items:center;gap:12px"><span class="spin"></span><div><div id="bmsg" style="font-weight:600">${tt('Bắt đầu')}…</div><div class="note"><span id="btime">0:00</span> · ${tt('App vẫn đang chạy, xin anh kiên nhẫn chờ.')}</div></div></div>
  <div class="prog2"><i id="bbar" style="width:2%"></i></div>
  ${narrow && km2 > 15 ? `<div class="card pad" style="font-size:15px;display:flex;gap:8px">${ic('triangle-alert')}${tt('Vùng này rộng khoảng {n} km². Trên điện thoại có thể chậm; nên làm trên máy tính hoặc iPad.', { n: Math.round(km2) })}</div>` : ''}
  <div class="note">${tt('Xin giữ trang này mở và đừng khóa màn hình cho đến khi xong.')}</div>
  <button class="btn" data-act="tcancel">${ic('x')}${tt('Dừng')}</button>`);
  const t0 = Date.now();
  const iv = setInterval(() => { const x = $('#btime'); if (!x) return clearInterval(iv); const s = Math.round((Date.now() - t0) / 1000); x.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }, 1000);
  return (m, p, v = {}) => { const x = $('#bmsg'); if (!x) return; const vv = Object.fromEntries(Object.entries(v).map(([k, val]) => [k, typeof val === 'string' ? t(val) : val])); x.textContent = t(m, vv); $('#bbar').style.width = Math.round(p * 100) + '%'; };
}
async function redivide() {
  TS.dividing = true; refreshSetup();
  try { const r = await wcall('divide', [TS.sizes]); TS.results = codeNums(r.list); TS.cuts = r.cuts; TS.stops = r.stops; } catch (e) { toast(e.message); }
  TS.dividing = false; refreshSetup();
}

// ----- edit territories: split / merge / rename -----
let ED = { sel: null, mode: null, line: [] };
V.editTerr = () => {
  const x = ED.sel && terrById[ED.sel];
  return `${bar(t('Sửa khu vực'))}<div class="pad wide"><div style="display:flex;flex-direction:column;gap:10px">
  ${!x ? `<div class="card pad">${tt('Bấm vào một khu vực trên bản đồ để chọn.')}</div>` : `<div class="card pad"><h2>${tt('Khu vực {n}', { n: x.num })}</h2><div class="s" style="color:var(--mute)">${esc(x.name)}</div></div>
   ${ED.mode === 'split' ? `<div class="card pad" style="font-size:15px">${tt('Bấm 2 điểm (hoặc nhiều hơn) dọc theo con đường muốn dùng làm ranh giới mới. Đường cắt tự kéo dài ra hai đầu.')}</div><div class="grid2"><button class="btn" data-act="ecancel">${tt('Hủy')}</button><button class="btn pri" data-act="edosplit" ${ED.line.length < 2 ? 'disabled style="opacity:.5"' : ''}>${ic('scissors')}${tt('Cắt')}</button></div>`
   : ED.mode === 'merge' ? `<div class="card pad" style="font-size:15px">${tt('Bấm vào khu vực bên cạnh để gộp vào khu vực {n}.', { n: x.num })}</div><button class="btn" data-act="ecancel">${tt('Hủy')}</button>`
   : `<div class="grid2"><button class="btn" data-act="emode" data-v="split">${ic('scissors')}${tt('Chia đôi')}</button><button class="btn" data-act="emode" data-v="merge">${ic('combine')}${tt('Gộp')}</button></div><button class="btn" data-act="erename">${ic('pencil')}${tt('Đổi tên')}</button>`}`}
  <div class="note">${tt('Khu vực không bao giờ chồng lên nhau: chia hay gộp đều giữ nguyên phần còn lại.')}</div></div><div id="m" class="bigmap" style="margin-top:12px"></div></div>`;
};
MOUNT.editTerr = () => {
  const b = D.territories.length ? bboxOf(D.territories.map(x => x.geom)) : null;
  const m = makeMap($('#m'), { bounds: ED.cam ? null : b, center: ED.cam?.[0], zoom: ED.cam?.[1] || 13, people: false, onTerr: async id => {
    ED.cam = [m.getCenter(), m.getZoom()];
    if (ED.mode === 'split') return;
    if (ED.mode === 'merge' && ED.sel && id !== ED.sel) return mergeT(ED.sel, id);
    ED.sel = id; ED.mode = null; render();
  } });
  m.on('load', () => {
    if (ED.sel) m.setFilter('terr-sel', ['==', ['get', 'id'], ED.sel]);
    m.addSource('cut', { type: 'geojson', data: ED.line.length > 1 ? T.lineString(ED.line) : { type: 'FeatureCollection', features: [] } });
    m.addLayer({ id: 'cut', type: 'line', source: 'cut', paint: { 'line-color': '#D70015', 'line-width': 4, 'line-dasharray': [2, 1] } });
  });
  m.on('click', e => { if (ED.mode !== 'split') return; ED.line.push([e.lngLat.lng, e.lngLat.lat]); m.getSource('cut')?.setData(ED.line.length > 1 ? T.lineString(ED.line) : { type: 'FeatureCollection', features: [] }); ED.cam = [m.getCenter(), m.getZoom()]; const btn = document.querySelector('[data-act=edosplit]'); if (btn && ED.line.length > 1) { btn.disabled = false; btn.style.opacity = 1; } });
};
const nextNum = x => { // a new territory from splitting x: next free number with x's code (HĐ-13), or plain numbers
  const m = x && String(x.num).match(/^(.+)-(\d+)$/);
  if (m) { const n = Math.max(0, ...D.territories.map(y => { const k = String(y.num).match(/^(.+)-(\d+)$/); return k && k[1] === m[1] ? +k[2] : 0; })) + 1; return m[1] + '-' + String(n).padStart(2, '0'); }
  { const n = Math.max(0, ...D.territories.map(x => parseInt(x.num) || 0)) + 1; return String(n).padStart(String(D.territories.length).length < 2 ? 2 : String(D.territories.length).length, '0'); };
};
async function mergeT(a, b) {
  const A = terrById[a], B = terrById[b];
  const g = Geo.merge(A.geom, B.geom);
  if (!g) { toast(t('Hai khu vực này không liền nhau')); return; }
  busy();
  await api('PUT', '/territories', { remove: [b], update: [{ id: a, geom: g }] });
  await load(); ED = { sel: a, mode: null, line: [], cam: ED.cam }; closeSheet(); render(); toast(t('Đã gộp {a} vào {b}', { a: B.num, b: A.num }));
}

// ----- demo data (sample people are Vietnamese whatever the interface language) -----
const HO = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi', 'Đỗ', 'Hồ', 'Ngô', 'Dương'];
const DEM = { m: ['Văn', 'Minh', 'Đức', 'Quang'], f: ['Thị', 'Thu', 'Ngọc', 'Thanh'] };
const TEN = { m: ['Bình', 'Hùng', 'Tâm', 'Long', 'Phúc', 'Dũng', 'Khánh', 'Sơn', 'Tuấn', 'Hải'], f: ['Lan', 'Mai', 'Hạnh', 'Nhung', 'Hương', 'Thảo', 'Duyên', 'Yến', 'Trang', 'Hoa'] };
const NOTE = ['Bán rau ở chợ.', 'Làm thợ may.', 'Sửa xe máy đầu ngõ.', 'Bán nước, hay gặp buổi tối.', 'Học trường khuyết tật.', 'Làm cà phê.', 'Ở cùng bố mẹ.', 'Đi làm cả ngày, chủ nhật ở nhà.', ''];
const pick = a => a[Math.floor(Math.random() * a.length)];
async function makeDemo(n) {
  if (!D.territories.length) { toast(t('Cần có khu vực trước')); return; }
  busy('Đang tạo người mẫu');
  const users = D.users.map(u => u.name), batch = [];
  const daysAgo = k => { const d = new Date(); d.setDate(d.getDate() - k); return d.toISOString(); };
  for (let i = 0; i < n; i++) {
    const x = pick(D.territories), f = T.feature(x.geom), bb = T.bbox(f);
    let pt = null; for (let k = 0; k < 60 && !pt; k++) { const c = [bb[0] + Math.random() * (bb[2] - bb[0]), bb[1] + Math.random() * (bb[3] - bb[1])]; if (T.booleanPointInPolygon(c, f)) pt = c; }
    if (!pt) continue;
    const g = Math.random() < .5 ? 'f' : 'm', met = Math.random() > .15, deaf = Math.random() > .12, made = Math.floor(Math.random() * 120);
    const visits = []; if (met) { let d = made; while (d > 3 && Math.random() < .7) { d = Math.floor(d * Math.random()); visits.push({ d: daysAgo(d).slice(0, 10), by: pick(users), res: Math.random() < .75 ? 'met' : 'away' }); } }
    batch.push({ demo: 1, name: met ? `${pick(HO)} ${pick(DEM[g])} ${pick(TEN[g])}` : '', gender: g, met, deaf, birth: Math.random() < .6 ? 1950 + Math.floor(Math.random() * 58) : null, age: null, sign: met ? Math.floor(Math.random() * 4) : null, note: met ? pick(NOTE) : 'Hàng xóm nói gần đây có người Điếc, chưa biết nhà nào.', lat: +pt[1].toFixed(6), lng: +pt[0].toFixed(6), created: daysAgo(made), created_by: pick(users), visits: visits.sort((a, b) => b.d.localeCompare(a.d)) });
  }
  await api('POST', '/people', { batch });
  for (const x of D.territories.filter(() => Math.random() < .25).slice(0, 12)) await api('POST', `/territories/${x.id}/act`, { a: Math.random() < .5 ? 'done' : 'take' }).catch(() => {});
  await load(); closeSheet(); render(); toast(t('Đã tạo {n} người mẫu', { n: batch.length }));
}

// ================= actions =================
const roleOpts = keys => keys.map(k => `<option value="${k}">${tt(D.roles[k])}</option>`).join('');
const RDESC = {
  pub: 'Nhận khu vực, lưu và sửa người, ghi lần thăm. Thấy những ai thì tùy cài đặt trong Quản lý.', group: 'Giống công bố.', terr: 'Thấy tất cả. Như công bố, thêm chia, sửa và giao khu vực.',
  so: 'Như tôi tớ khu vực, thêm xác nhận nơi không có người ở và tạm khóa app.', elder: 'Thấy tất cả. Như công bố, thêm xác nhận nơi không có người ở và tạm khóa app.',
  co: 'Xem tất cả và nhận khu vực. Không sửa thông tin người.', subco: 'Giống giám thị vòng quanh, chỉ đến ngày hết quyền.',
};
const A = {
  back, maplib: () => { readForm(); render(); }, again: () => start(), closesheet: (e, el) => { if (e.target === el) closeSheet(); }, x: closeSheet,
  lang: (e, el) => { setLang(el.dataset.v); if (D) render(); else start(); },
  go: (e, el) => { if (el.dataset.v === 'check') CK = []; go(el.dataset.v, el.dataset.id); },
  new: () => { F = newForm(); go('new'); },
  edit: (e, el) => { const p = byId[el.dataset.id]; F = newForm({ ...p, placed: true, birth: p.birth || '', age: p.age || '', photo: null }); go('new'); },
  f: (e, el) => { readForm(); let v = el.dataset.v; v = v === 'true' ? true : v === 'false' ? false : /^\d$/.test(v) ? +v : v; F[el.dataset.k] = v; const m = maps[0]; const cam = m && [m.getCenter(), m.getZoom()]; render(); if (cam && maps[0]) maps[0].jumpTo({ center: cam[0], zoom: cam[1] }); },
  gps: () => locateMe(() => { if (F) { F.placed = true; [F.lng, F.lat] = POS; const e = $('#pickt'); if (e) e.innerHTML = pickTxt(terrAt(POS)); } maps[0]?.flyTo({ center: POS, zoom: 18 }); if (ACC > 80) toast(t('Vị trí chỉ đúng trong khoảng {n} m. Xin kéo bản đồ đến đúng nhà.', { n: Math.round(ACC) })); }),
  savenew: () => {
    readForm(); const f = F;
    if (f.met && !f.gender) { toast(t('Xin chọn Nam hay Nữ')); return; }
    if (!f.placed) { toast(t('App chưa biết anh chị đang ở đâu. Xin bật vị trí, hoặc kéo bản đồ đến đúng nhà.')); return; }
    const near = !f.id && live().find(p => km([p.lng, p.lat], [f.lng, f.lat]) < 0.06);
    if (near) { sheet(`<h2>${tt('Có phải người này không?')}</h2><div style="color:var(--sub)">${tt('Đã có một người được lưu cách đây {n} m.', { n: Math.round(km([near.lng, near.lat], [f.lng, f.lat]) * 1000) })}</div><div class="card">${row(near)}</div><div class="grid2"><button class="btn" data-act="dupnew">${tt('Không, lưu người mới')}</button><button class="btn pri" data-act="dupopen" data-id="${near.id}">${tt('Đúng, mở người này')}</button></div>`); return; }
    savePerson();
  },
  dupnew: () => { closeSheet(); savePerson(); }, saveany: () => savePerson(true),
  dupopen: (e, el) => { closeSheet(); F = null; stack.pop(); go('person', el.dataset.id); },
  tact: async (e, el) => {
    const x = terrById[el.dataset.id], prev = { status: x.status, by_id: x.by_id, status_date: x.status_date, given_by: x.given_by }, a = el.dataset.a;
    try { await api('POST', `/territories/${x.id}/act`, { a }); } catch (err) { toast(err.message); return; }
    await load(); render();
    toast(t({ take: 'Đã nhận khu vực {n}', return: 'Đã trả lại khu vực', confirm: 'Đã xác nhận. App nhắc xem lại sau 2 năm', reject: 'Khu vực trở lại "Chưa ai đi"' }[a] || 'Đã lưu', { n: x.num }), () => api('POST', `/territories/${x.id}/act`, { a: 'restore', prev }));
  },
  assign: (e, el) => {
    const x = terrById[el.dataset.id], n = u => D.territories.filter(y => y.status === 'going' && y.by_id === u.id);
    const us = D.users.filter(u => u.id !== x.by_id || x.status !== 'going').filter(u => u.id !== D.me.id).sort((a, b) => n(a).length - n(b).length || a.name.localeCompare(b.name, 'vi'));
    sheet(`<h2>${tt('Giao khu vực {n} cho ai?', { n: x.num })}</h2>${us.length ? `<div class="card">${us.map(u => { const h = n(u); return `<button class="row" data-act="doassign" data-id="${x.id}" data-to="${u.id}"><span class="av" style="background:#8E8E93;width:40px;height:40px">${esc((u.name.split(' ').pop() || '?')[0])}</span><span class="tx"><b>${esc(u.name)}</b><div class="s">${h.length ? tt('Đang giữ {n}', { n: h.map(y => y.num).join(', ') }) : tt('Chưa giữ khu vực nào')}${D.tg && !u.tg ? ' · ' + tt('chưa vào Telegram') : ''}</div></span>${ic('chevron-right')}</button>`; }).join('')}</div>` : `<div class="note">${tt('Chưa có ai khác trong app. Xin mời người dùng trước.')}</div>${D.me.admin ? `<button class="btn pri" data-act="invuser">${ic('plus')}${tt('Mời người dùng mới')}</button>` : ''}`}<button class="btn" data-act="x">${tt('Để sau')}</button>`);
  },
  doassign: async (e, el) => {
    const x = terrById[el.dataset.id], u = D.users.find(y => y.id === el.dataset.to), prev = { status: x.status, by_id: x.by_id, status_date: x.status_date, given_by: x.given_by };
    busy(); try { await api('POST', `/territories/${x.id}/act`, { a: 'assign', to: u.id }); } finally { closeSheet(); }
    await load(); render();
    toast(t(D.tg && u.tg ? 'Đã giao {n} cho {u} và nhắn qua Telegram' : 'Đã giao {n} cho {u}', { n: x.num, u: u.name }), () => api('POST', `/territories/${x.id}/act`, { a: 'restore', prev }));
  },
  tglink: async () => { const r = await api('POST', '/tg/link'); if (TG) return TG.openTelegramLink(r.link); sheet(`<h2>${tt('Kết nối Telegram')}</h2><div>${tt('Bấm nút dưới, rồi bấm Bắt đầu (Start) trong Telegram. Link dùng được một lần, trong 15 phút.')}</div><a class="btn pri" style="text-decoration:none" target="_blank" rel="noopener" href="${esc(r.link)}">${ic('send')}${tt('Mở Telegram')}</a><a class="btn" style="text-decoration:none;color:inherit" href="${esc(r.link.replace(/^https:\/\/t\.me\/(\w+)\?start=/, 'tg://resolve?domain=$1&start='))}">${tt('Không mở được? Mở thẳng app Telegram')}</a><button class="btn" data-act="tgcheck">${ic('check')}${tt('Tôi đã bấm Bắt đầu')}</button>`); },
  hsadd: () => TG.addToHomeScreen(),
  tgcheck: async () => { await load(); closeSheet(); render(); toast(D.me.tg ? t('Đã kết nối Telegram') : t('Chưa kết nối. Xin bấm Bắt đầu trong Telegram.')); },
  backup: async () => { const r = await api('POST', '/backup-link'); if (TG) TG.openLink(r.link); else location.href = r.link; },
  done: (e, el) => { const x = terrById[el.dataset.id]; sheet(`<h2 style="text-align:center">${tt('Đã tìm hết khu vực {n}?', { n: x.num })}</h2><div class="grid2"><button class="btn" data-act="x">${tt('Chưa')}</button><button class="btn grn" data-act="dodone" data-id="${x.id}" data-a="done">${ic('check')}${tt('Đã tìm hết')}</button></div><button class="card row" data-act="dodone" data-id="${x.id}" data-a="empty" style="border-radius:16px">${ic('house')}<span class="tx"><b>${tt('Chỗ này không có người ở')}</b><div class="s">${tt('Toàn ruộng hoặc đất trống · trưởng lão sẽ xác nhận')}</div></span></button>`); },
  dodone: async (e, el) => { await api('POST', `/territories/${el.dataset.id}/act`, { a: el.dataset.a }); closeSheet(); await load(); render(); toast(el.dataset.a === 'empty' ? t('Đã báo trưởng lão') : t('Cảm ơn! Khu vực đã xong')); },
  visit: (e, el) => sheet(`<h2>${tt('Ghi lần thăm')}</h2><div class="grp" style="margin:0">${tt('Ai đi thăm?')}</div><select class="field" id="vby">${[meName(), ...D.users.map(u => u.name).filter(n => n !== meName())].map(n => `<option value="${esc(n)}">${esc(n === meName() ? t('Tôi') : n)}</option>`).join('')}</select><div class="grp" style="margin:0">${tt('Kết quả')}</div><button class="btn grn" data-act="dovisit" data-id="${el.dataset.id}" data-r="met">${ic('circle-check')}${tt('Đã gặp')}</button><button class="btn" data-act="dovisit" data-id="${el.dataset.id}" data-r="away">${ic('house')}${tt('Không có ở nhà')}</button><button class="btn red" data-act="dovisit" data-id="${el.dataset.id}" data-r="no">${ic('x')}${tt('Không muốn được thăm nữa')}</button>`),
  dovisit: async (e, el) => { const by = $('#vby').value; closeSheet(); const r = await send('POST', `/people/${el.dataset.id}/visit`, { res: el.dataset.r, by, d: today() }); if (r.queued) { render(); return; } await reload(); render(); toast(t('Đã ghi lần thăm'), () => api('DELETE', '/visits/' + r.id)); },
  invite: async (e, el) => { const p = byId[el.dataset.id]; await api('PUT', '/people/' + p.id, { invited: !p.invited }); await load(); render(); toast(!p.invited ? t('Đã đánh dấu đã mời') : t('Đã bỏ đánh dấu'), () => api('PUT', '/people/' + p.id, { invited: p.invited })); },
  trash: async (e, el) => { const id = el.dataset.id; await api('POST', `/people/${id}/trash`); await load(); back(); toast(t('Đã chuyển vào thùng rác'), () => api('POST', `/people/${id}/restore`)); },
  restore: async (e, el) => { await api('POST', `/people/${el.dataset.id}/restore`); await load(); render(); toast(t('Đã khôi phục')); },
  erase: (e, el) => sheet(`<h2>${tt('Xóa vĩnh viễn?')}</h2><div>${tt('Dùng khi người này xin không lưu thông tin của mình. Không khôi phục được. App chỉ ghi ngày xóa và người xóa.')}</div><div class="grid2"><button class="btn" data-act="x">${tt('Để sau')}</button><button class="btn red" data-act="doerase" data-id="${el.dataset.id}">${tt('Xóa vĩnh viễn')}</button></div>`),
  doerase: async (e, el) => { await api('POST', `/people/${el.dataset.id}/erase`); closeSheet(); await load(); back(); toast(t('Đã xóa vĩnh viễn')); },
  euser: (e, el) => {
    const u = D.users.find(x => x.id === el.dataset.id), self = u.id === D.me.id;
    sheet(`<h2>${esc(u.name)}</h2><div class="grp" style="margin:0">${tt('Vai trò')}</div><select class="field" id="nr">${Object.keys(D.roles).map(k => `<option value="${k}" ${k === u.role ? 'selected' : ''}>${tt(D.roles[k])}</option>`).join('')}</select><div class="note" id="rdesc">${tt(RDESC[u.role])}</div><div id="nuntilw" style="display:${u.role === 'subco' ? 'block' : 'none'}"><div class="grp" style="margin:0 0 6px">${tt('Hết quyền sau ngày')}</div><input class="field" type="date" id="nuntil" value="${esc(u.until || '')}"></div><label class="row card" style="border-radius:12px"><input type="checkbox" id="nadmin" style="width:22px;height:22px" ${u.admin ? 'checked' : ''} ${self ? 'disabled' : ''}><span class="tx">${tt('Cho quyền quản lý')}<div class="s">${tt('Người dùng, thùng rác, khóa app. Chỉ dành cho trưởng lão.')}</div></span></label><button class="btn pri" data-act="doeuser" data-id="${u.id}">${ic('check')}${tt('Lưu')}</button>${self ? '' : `<button class="btn red" data-act="rmuser" data-id="${u.id}" data-n="${esc(u.name)}">${ic('user-minus')}${tt('Gỡ khỏi app')}</button>`}`);
  },
  doeuser: async (e, el) => { const b = { role: $('#nr').value, admin: $('#nadmin').checked, until: $('#nuntil').value }; if (b.role === 'subco' && !b.until) { toast(t('Xin chọn ngày hết quyền')); return; } await api('PUT', '/users/' + el.dataset.id, b); closeSheet(); await load(); render(); toast(t('Đã đổi quyền')); },
  noinv: async () => { await api('DELETE', '/invites'); await load(); render(); toast(t('Đã hủy các link mời chưa dùng')); },
  rmuser: (e, el) => sheet(`<h2>${tt('Gỡ {n}?', { n: el.dataset.n })}</h2><div>${tt('Người này mất quyền ngay. Khu vực họ đang giữ được trả lại. Người họ đã lưu vẫn còn.')}</div><div class="grid2"><button class="btn" data-act="x">${tt('Để sau')}</button><button class="btn red" data-act="dormuser" data-id="${el.dataset.id}">${ic('user-minus')}${tt('Gỡ')}</button></div>`),
  dormuser: async (e, el) => { await api('DELETE', '/users/' + el.dataset.id); closeSheet(); await load(); render(); toast(t('Đã gỡ người dùng')); },
  invuser: () => sheet(`<h2>${tt('Mời người dùng mới')}</h2><div class="grp" style="margin:0">${tt('Vai trò')}</div><select class="field" id="nr">${roleOpts(Object.keys(D.roles))}</select><div class="note" id="rdesc">${tt(RDESC.pub)}</div><label class="row card" style="border-radius:12px"><input type="checkbox" id="nadmin" style="width:22px;height:22px"><span class="tx">${tt('Cho quyền quản lý')}<div class="s">${tt('Người dùng, thùng rác, khóa app. Chỉ dành cho trưởng lão.')}</div></span></label><div id="nuntilw" style="display:none"><div class="grp" style="margin:0 0 6px">${tt('Hết quyền sau ngày')}</div><input class="field" type="date" id="nuntil"></div><button class="btn pri" data-act="mkinvite">${ic('plus')}${tt('Tạo link mời')}</button>`),
  mkinvite: async () => {
    const role = $('#nr').value, until = $('#nuntil')?.value;
    if (role === 'subco' && !until) { toast(t('Xin chọn ngày hết quyền')); return; }
    const r = await api('POST', '/invites', { role, admin: $('#nadmin').checked, until });
    sheet(`<h2>${tt('Link mời đã sẵn sàng')}</h2><div style="color:var(--sub)">${tt('Link dùng được một lần, trong 7 ngày. Gửi riêng cho một người.')}</div><input class="field" readonly value="${esc(r.link)}" id="ilink"><button class="btn pri" data-act="copy" data-v="${esc(r.link)}">${ic('copy')}${tt('Chép link')}</button><a class="btn" style="text-decoration:none;color:inherit" target="_blank" rel="noopener" href="https://t.me/share/url?url=${encodeURIComponent(r.link)}&text=${encodeURIComponent(t('Mời anh chị vào app Tìm người Điếc của hội thánh'))}">${ic('send')}${tt('Gửi qua Telegram')}</a><button class="btn" data-act="x">${tt('Xong')}</button>`);
  },
  copy: async (e, el) => { try { await navigator.clipboard.writeText(el.dataset.v); toast(t('Đã chép')); } catch (x) { $('#ilink')?.select(); toast(t('Hãy chọn và chép link')); } },
  camp: async () => { if (D.settings.campaign) { await api('PUT', '/settings', { campaign: null }); await load(); render(); toast(t('Đã kết thúc chiến dịch')); return; } sheet(`<h2>${tt('Bắt đầu chiến dịch mời')}</h2><input class="field" id="cname" value="${tt('Lễ Tưởng Niệm')}"><div class="note">${tt('Mọi người sẽ được đánh dấu lại từ đầu là "chưa mời".')}</div><button class="btn pri" data-act="docamp">${ic('mail')}${tt('Bắt đầu')}</button>`); },
  docamp: async () => { await api('PUT', '/settings', { campaign: { name: $('#cname').value || t('Lễ Tưởng Niệm') } }); closeSheet(); await load(); render(); toast(t('Đã bắt đầu chiến dịch mời')); },
  openp: (e, el) => D.settings.openPeople ? A.doopenp() : sheet(`<h2>${tt('Cho công bố thấy tất cả?')}</h2><div>${tt('Mọi công bố sẽ thấy tên, hình, chỗ ở và ghi chú của tất cả người Điếc đã lưu. Tiện khi đi thăm, nhưng một điện thoại bị lộ là lộ hết.')}</div><div class="grid2"><button class="btn" data-act="x">${tt('Để sau')}</button><button class="btn pri" data-act="doopenp">${tt('Cho thấy tất cả')}</button></div>`),
  doopenp: async () => { await api('PUT', '/settings', { openPeople: !D.settings.openPeople }); closeSheet(); await load(); render(); toast(D.settings.openPeople ? t('Công bố thấy tất cả') : t('Công bố chỉ thấy người trong khu vực mình giữ')); },
  remind: async () => { await api('PUT', '/settings', { remind: !D.settings.remind }); await load(); render(); },
  lock: async () => { await api('PUT', '/settings', { locked: !D.settings.locked }); await load(); render(); toast(D.settings.locked ? t('Đã tạm khóa app với mọi người trừ trưởng lão') : t('Đã mở khóa app')); },
  demo: () => sheet(`<h2>${tt('Tạo người mẫu')}</h2><div>${tt('App tạo người giả với tên, tuổi, ghi chú và lần thăm giả, đặt ngẫu nhiên trong các khu vực. Dùng để trình diễn; xóa bằng một nút.')}</div><div class="grp" style="margin:0">${tt('Bao nhiêu người?')}</div><select class="field" id="dn"><option>30</option><option selected>60</option><option>120</option></select><button class="btn pri" data-act="dodemo">${ic('sparkles')}${tt('Tạo')}</button>`),
  dodemo: async () => { const n = +$('#dn').value; busy(); await libs(); await makeDemo(n); },
  undemo: async () => { await api('DELETE', '/demo'); await load(); render(); toast(t('Đã xóa người mẫu')); },
  recheck: () => { CK = []; runCheck(); },
  ckloc: () => locateMe(() => { CK = []; runCheck(); }),
  tgreset: async () => { await api('POST', '/tg/reset'); toast(t('Đã nối lại bot')); CK = []; runCheck(); },
  upd: () => sheet(`<h2>${tt('Có bản mới')}</h2><div>${esc(VER.last.notes?.[LANG] || VER.last.notes?.vi || '')}</div><div class="note">${tt('Mất khoảng 2 phút. Dữ liệu của hội thánh giữ nguyên. Mọi người vẫn dùng app được trong lúc đó.')}</div>${VER.hook ? `<button class="btn pri" data-act="doupd">${ic('check')}${tt('Cập nhật')}</button>` : `<div class="card pad"><b>${tt('Cách cập nhật')}</b><ol style="margin:8px 0 0;padding-left:22px"><li>${tt('Mở dash.cloudflare.com, vào Workers & Pages, chọn app.')}</li><li>${tt('Mở Deployments, chọn lần build trên cùng, bấm Retry build.')}</li><li>${tt('Chờ khoảng 2 phút rồi mở lại app.')}</li></ol><div class="note">${tt('Muốn cập nhật bằng một nút: xem phần Cập nhật trong bản hướng dẫn.')}</div></div>`}<button class="btn" data-act="x">${tt('Để sau')}</button>`),
  doupd: async () => {
    const from = VER.v; await api('POST', '/update');
    sheet(`<h2>${tt('Đang cập nhật')}</h2><div class="prog"><i id="updp" style="width:4%"></i></div><div class="note">${tt('Khoảng 2 phút. Có thể đóng khung này, việc cập nhật vẫn chạy.')}</div><button class="btn" data-act="x">${tt('Đóng')}</button>`);
    for (let i = 1; i <= 48; i++) {
      await new Promise(ok => setTimeout(ok, 10000));
      const e = $('#updp'); if (e) e.style.width = Math.min(95, 4 + i * 6) + '%';
      const v = await fetch('/version.json', { cache: 'no-store' }).then(r => r.json()).catch(() => null);
      if (v && v.v > from) { if (idle() || e) { sheet(`<h2>${tt('Đã cập nhật')}</h2><button class="btn pri" data-act="reloadapp">${tt('Mở bản mới')}</button>`); } else toast(t('Đã cập nhật. Đóng app rồi mở lại để dùng bản mới.')); return; }
    }
    if ($('#updp')) sheet(`<h2>${tt('Cập nhật chưa xong')}</h2><div>${tt('App hiện tại vẫn chạy bình thường. Xin thử lại sau, hoặc xem mục Deployments trên Cloudflare.')}</div><button class="btn" data-act="x">${tt('Đóng')}</button>`);
  },
  reloadapp: () => location.reload(),
  tip: () => sheet(`<h2>${tt('Video ký hiệu cho từng nút')}</h2><div>${tt('Giữ ngón tay lên một nút khoảng nửa giây để xem video ký hiệu giải thích nút đó.')}</div><div class="note">${tt('Video đang được quay; hiện chỉ có khung trống.')}</div><button class="btn pri" data-act="x">${tt('Đã hiểu')}</button>`),
  slv: (e, el) => slv(el.dataset.n),
  pen: () => { TS.tool = 'draw'; penMode(true); },
  pendone: () => { if (TS.open) { toast(t('Ranh giới chưa khép vòng. Vẽ tiếp hoặc bấm Khép vòng.')); return; } penMode(false); settle(); fitSetup(); },
  pentool: (e, el) => { TS.tool = el.dataset.v; penMode(true); },
  pensnap: () => { TS.snap = !TS.snap; drawBar(); },
  penzoom: (e, el) => maps[0].zoomTo(maps[0].getZoom() + +el.dataset.v, { duration: 200 }),
  penundo: () => undoShape(),
  penclose: async () => {
    const o = TS.open; if (!o || TS.busyPen) return; TS.busyPen = true; drawBar(); const m = maps[0], me = TS;
    try { const r = await dcall('stroke', [o[o.length - 1], o[0]], { mpp: 40075016.7 * Math.cos(m.getCenter().lat * Math.PI / 180) / (512 * 2 ** m.getZoom()), zoom: m.getZoom(), snap: TS.snap, open: o, close: true }); if (TS !== me) return; if (r.geom) { remember(); setShape(r.geom); } } catch (x) { toast(t('Không tải được bản đồ. Kiểm tra mạng rồi vẽ lại.')); }
    TS.busyPen = false; refreshSetup(); penShow(); drawBar();
  },
  pensaved: () => { remember(); setShape(D.settings.boundary); refreshSetup(); penMode(true); fitSetup(); },
  penroads: async () => {
    const b = boundaryGeom(), me = TS; if (!b) return; TS.toRoads = true; refreshSetup();
    try { const g = await dcall('toRoads', b); if (TS !== me) return; if (boundaryGeom() === b) { remember(); setShape(g); settle(); toast(t('Đã đưa ranh giới về các đường lớn'), undoShape); } } catch (x) { toast(t('Không tải được bản đồ. Kiểm tra mạng rồi vẽ lại.')); }
    me.toRoads = false; refreshSetup();
  },
  tkeep: (e, el) => { TS.keep = el.dataset.v === '1'; render(); },
  asearch: async () => {
    const q = $('#aq').value.trim(); TS.q = q; if (!q) return;
    TS.hits = 'busy'; refreshSetup();
    // tick one best match for each name typed: the same province as places already chosen, then the one nearest the map wins
    const done = new Set();
    const pick = list => {
      const prov = new Set(TS.areas.map(a => a.parent).filter(Boolean)), pc = {};
      const mc = maps[0] ? maps[0].getCenter() : null, far = h => { if (!mc || !h.geom) return 0; try { return T.distance(T.centroid(T.feature(h.geom)), [mc.lng, mc.lat]); } catch (e) { return 0; } };
      for (const h of list) if (h.exact) pc[h.parent] = (pc[h.parent] || 0) + 1;
      for (const tm of new Set(list.map(h => h.term))) {
        if (done.has(tm)) continue; done.add(tm);
        const c = list.filter(h => h.term === tm), ex = c.filter(h => h.exact), pool = (ex.length ? ex : c).slice();
        pool.sort((x, y) => (prov.has(y.parent) - prov.has(x.parent)) || ((pc[y.parent] || 0) - (pc[x.parent] || 0)) || (far(x) - far(y)) || (y.rank - x.rank));
        if (pool[0]) pool[0].on = true;
      }
      return list;
    };
    try {
      const r = await Geo.searchAreas(q, part => { const keep = Array.isArray(TS.hits) ? new Map(TS.hits.map(h => [h.id, h.on])) : new Map(); for (const h of part) if (keep.has(h.id)) h.on = keep.get(h.id); TS.hits = pick(part); TS.hits.busy = true; refreshSetup(); });
      const keep = Array.isArray(TS.hits) ? new Map(TS.hits.map(h => [h.id, h.on])) : new Map(); for (const h of r) if (keep.has(h.id)) h.on = keep.get(h.id);
      TS.hits = pick(r);
    } catch (x) { TS.hits = 'error'; }
    refreshSetup();
  },
  hitsadd: () => { if (!Array.isArray(TS.hits)) return; const hs = TS.hits.filter(h => h.on); for (const h of hs) addArea(h.id, h.name, h.level, h.geom, h.parent); TS.hits = null; TS.q = ''; const q = $('#aq'); if (q) q.value = ''; refreshSetup(); },
  sadd: (e, el) => addSuggested(el.dataset.id),
  aretry: (e, el) => { const a = TS.areas[+el.dataset.i]; if (!a) return; if (a.err === 'geom') { a.state = 'geom'; loadQ.push(a); pumpLoad(); } else loadRoads(a); refreshSetup(); },
  saddall: async () => { for (const s of [...TS.suggest]) await addSuggested(s.id); },
  arm: (e, el) => { const a = TS.areas.splice(+el.dataset.i, 1)[0]; const qi = loadQ.indexOf(a); if (qi >= 0) loadQ.splice(qi, 1); updateSuggest(); refreshSetup(); },
  tbuild: async (e, el) => {
    const fresh = !!el.dataset.fresh;
    const say = progressSheet();
    while (TS.mode === 'search' && TS.areas.some(a => a.state === 'geom')) { say('Đang tải ranh giới', 0.03); await new Promise(ok => setTimeout(ok, 500)); if (!$('#bmsg')) return; }
    let b = fresh && TS.boundary ? TS.boundary : boundaryGeom(); if (!b) { closeSheet(); return; }
    if (!(fresh && TS.boundary)) {
      TS.whole = b;
      if (keeping()) { // only the part not covered yet; crumbs and slivers along the old edge are left out
        say('Đang bỏ phần đã có khu vực', 0.02);
        let d = null; try { const c = covered(); d = c ? T.difference(T.featureCollection([T.feature(b), c])) : T.feature(b); } catch (x) { d = null; }
        const parts = d ? T.flatten(d).features.filter(f => { const A = T.area(f), P = T.length(T.polygonToLine(f), { units: 'meters' }); return A > 20000 && 2 * A / P > 30; }) : [];
        if (!parts.length) { closeSheet(); toast(t('Những nơi này đã có khu vực rồi.')); return; }
        b = parts.length === 1 ? parts[0].geometry : { type: 'MultiPolygon', coordinates: parts.map(f => f.geometry.coordinates) };
      }
    }
    const list = readyAreas().map(a => ({ key: a.key, name: a.name, geom: a.geom }));
    try {
      if (!(fresh && TS.wards.length)) TS.wards = await deriveWards(b, say);
      if (!$('#bmsg')) return;
      const p = await wcall('prepare', [list, b, fresh, TS.wards.map(w => ({ key: w.key, geom: w.geom }))], say);
      TS.suggestSize = p.suggest; TS.sizes = { ...p.suggest };
      say('Đang chia khu vực', 0.97);
      { const r = await wcall('divide', [TS.sizes], say); TS.results = codeNums(r.list); TS.cuts = r.cuts; TS.stops = r.stops; }
      TS.cachedAt = p.cachedAt; TS.boundary = b; TS.cam = null; closeSheet(); render();
    } catch (x) { closeSheet(); if (x.message !== t('Đã dừng')) toast(t('Không chia được: {m}', { m: x.message })); }
  },
  tcancel: () => { wcancel(); closeSheet(); toast(t('Đã dừng')); },
  tredo: () => { TS.results = null; TS.cam = null; render(); },
  psize: (e, el) => { TS.sizes[el.dataset.k] = el.dataset.v; redivide(); },
  plan: (e, el) => { const k = el.dataset.k; TS[k] = Math.max(1, TS[k] + +el.dataset.v); refreshSetup(); },
  psizeall: (e, el) => { for (const k of Object.keys(TS.suggestSize)) TS.sizes[k] = el.dataset.v; redivide(); },
  tsavego: () => A.tsave(null, null, true),
  tsave: async (e, el, sure) => {
    const held = D.territories.filter(x => x.status === 'going');
    if (!keeping() && !sure && D.territories.some(x => x.status !== 'none')) { sheet(`<h2>${tt('Thay tất cả khu vực đang có?')}</h2><div>${tt('Các khu vực cũ sẽ mất, gồm cả thông tin ai đang giữ và khu nào đã đi. Người Điếc đã lưu vẫn còn.')}${held.length ? ' ' + tt('Đang có {n} khu vực có người giữ.', { n: held.length }) : ''}</div><div class="grid2"><button class="btn" data-act="x">${tt('Để sau')}</button><button class="btn red" data-act="tsavego">${tt('Thay tất cả')}</button></div>`); return; }
    busy(); const R = TS.results, add = R.map(({ num, name, geom }) => ({ num, name, geom })), wardMap = Object.fromEntries(TS.wards.filter(w => w.key !== 'all').map(w => [w.key, w.code]));
    if (keeping()) {
      let whole = TS.whole || TS.boundary; const old = D.settings.boundary || (covered() && covered().geometry);
      try { if (old) whole = T.union(T.featureCollection([T.feature(old), T.feature(whole)])).geometry; } catch (e) {}
      await api('PUT', '/territories', { add, boundary: whole, cuts: [...(D.settings.cuts || []), ...(TS.cuts || [])], stops: [...(D.settings.stops || []), ...(TS.stops || [])], wards: { ...(D.settings.wards || {}), ...wardMap } });
    } else await api('PUT', '/territories', { replaceAll: true, add, boundary: TS.boundary, cuts: TS.cuts || [], stops: TS.stops || [], wards: wardMap });
    const n = R.length; TS = null; await load(); closeSheet(); stack = [['home']]; render(); toast(t('Đã lưu {n} khu vực', { n }));
  },
  emode: (e, el) => { ED.mode = el.dataset.v; ED.line = []; render(); },
  ecancel: () => { ED.mode = null; ED.line = []; render(); },
  edosplit: async () => {
    const x = terrById[ED.sel]; const parts = Geo.split(x.geom, ED.line);
    if (!parts) { toast(t('Đường cắt phải đi xuyên qua khu vực')); return; }
    busy();
    await api('PUT', '/territories', { update: [{ id: x.id, geom: parts[0] }], add: [{ num: nextNum(x), name: x.name, geom: parts[1] }] });
    await load(); ED = { sel: x.id, mode: null, line: [], cam: ED.cam }; closeSheet(); render(); toast(t('Đã chia đôi khu vực {n}', { n: x.num }));
  },
  erename: () => { const x = terrById[ED.sel]; sheet(`<h2>${tt('Đổi tên khu vực {n}', { n: x.num })}</h2><div class="grp" style="margin:0">${tt('Số')}</div><input class="field" id="rnum" value="${esc(x.num)}"><div class="grp" style="margin:0">${tt('Tên (đường chính)')}</div><input class="field" id="rname" value="${esc(x.name)}"><button class="btn pri" data-act="dorename">${ic('check')}${tt('Lưu')}</button>`); },
  dorename: async () => { await api('PUT', '/territories', { update: [{ id: ED.sel, num: $('#rnum').value, name: $('#rname').value }] }); closeSheet(); await load(); render(); },
};
function slv(n) { sheet(`<h2>${tt('Video ký hiệu: “{n}”', { n })}</h2><div style="aspect-ratio:16/9;background:#1C1C1E;border-radius:16px;display:flex;align-items:center;justify-content:center;color:#fff;flex-direction:column;gap:8px">${ic('play')}<span style="font-size:15px">${tt('Video ký hiệu sẽ có ở đây')}</span></div><button class="btn pri" data-act="x">${tt('Đóng')}</button>`); }
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el || held) return;
  const f = A[el.dataset.act]; if (!f) return;
  if (el.tagName !== 'LABEL' && !e.target.closest('a[href]')) e.preventDefault(); // a link inside a sheet must still open
  Promise.resolve(f(e, el)).catch(x => { closeSheet(); toast(x.message || t('Có lỗi')); });
});
if (TG) document.addEventListener('click', e => { const a = e.target.closest('a[target=_blank]'); if (!a) return; e.preventDefault(); /^https:\/\/t\.me\//.test(a.href) && tgv('6.1') ? TG.openTelegramLink(a.href) : TG.openLink(a.href); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'aq') A.asearch(); });
document.addEventListener('input', e => { if (e.target.id === 'aq' && TS) TS.q = e.target.value; });
let ht, held = false;
document.addEventListener('pointerdown', e => { const b = e.target.closest('#app button,#app .tile'); held = false; if (!SLV || !b || b.dataset.act === 'lang') return; ht = setTimeout(() => { held = true; slv(b.textContent.trim().slice(0, 40)); }, 650); });
['pointerup', 'pointercancel'].forEach(n => document.addEventListener(n, () => { clearTimeout(ht); setTimeout(() => held = false, 0); }));
document.addEventListener('pointermove', e => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 4) clearTimeout(ht); });
document.addEventListener('change', e => {
  if (e.target.id === 'photo' && e.target.files[0]) {
    readForm(); const r = new FileReader();
    r.onload = () => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'), s = 360, m = Math.min(im.width, im.height); c.width = c.height = s; c.getContext('2d').drawImage(im, (im.width - m) / 2, (im.height - m) / 3, m, m, 0, 0, s, s); F.photo = c.toDataURL('image/jpeg', .8); const mm = maps[0]; const cam = mm && [mm.getCenter(), mm.getZoom()]; render(); if (cam && maps[0]) maps[0].jumpTo({ center: cam[0], zoom: cam[1] }); }; im.src = r.result; };
    r.readAsDataURL(e.target.files[0]);
  }
  if (e.target.dataset && e.target.dataset.hit && Array.isArray(TS?.hits)) { const h = TS.hits.find(x => String(x.id) === e.target.dataset.hit); if (h) h.on = e.target.checked; const hh = $('#ts-hits'); if (hh) { const y = scrollY; hh.innerHTML = hitsHTML(); scrollTo(0, y); } }
  if (e.target.id === 'nr') { if ($('#rdesc')) $('#rdesc').textContent = t(RDESC[e.target.value]); const w = $('#nuntilw'); if (w) w.style.display = e.target.value === 'subco' ? 'block' : 'none'; }
});

// ================= start =================
const screen = html => { $('#app').innerHTML = `<div class="center">${html}</div>`; };
const langBlock = () => `<div class="grp" style="margin:0">Ngôn ngữ · Language · 언어 · 言語</div>${langPicker()}`;
async function start() {
  if (!$('#sprite').innerHTML) fetch('/sprite.svg').then(r => r.ok ? r.text() : '').then(x => { $('#sprite').innerHTML = x; }).catch(() => {});
  const inTg = TG ? { initData: TG.initData, lang: LANG } : {};
  let join = (location.hash.match(/join=([a-z0-9]+)/) || [])[1];
  const offline = () => { addEventListener('online', () => { if (!D) start(); }, { once: true }); screen(`${ic('wifi-off')}<h1>${tt('Chưa có mạng')}</h1><div style="color:var(--sub)">${tt('App tự mở lại khi có mạng.')}</div><button class="btn pri" data-act="again">${tt('Thử lại')}</button>`); };
  let st = {}, lg = null;
  try { if (TG && !TOK) { lg = await tgLogin(); st = { setup: !!lg.setup }; } else if (!TOK) st = await api('GET', '/status'); }
  catch (e) { if (e.offline) return offline(); screen(`${ic('lock')}<h1>${tt('Chưa vào được')}</h1><div style="color:var(--sub)">${esc(e.message)}</div><button class="btn pri" data-act="again">${tt('Thử lại')}</button>${langBlock()}`); return; }
  if (st.setup) {
    const keep = id => document.getElementById(id)?.value || '';
    const old = { sc: keep('sc'), sn: keep('sn'), sr: keep('sr'), sk: keep('sk') };
    screen(`${langBlock()}${ic('map-pin')}<h1>${tt('Cài đặt lần đầu')}</h1><div style="color:var(--sub)">${tt('Người cài đặt là trưởng lão được hội đồng trưởng lão giao, thường là giám thị công tác. Anh sẽ quản lý app và mời những người khác.')}</div>
    <div class="grp" style="margin:0">${tt('Tên hội thánh')}</div><input class="field" id="sc" placeholder="${tt('Ví dụ: NNKH Hà Đông')}" value="${esc(old.sc)}">
    <div class="grp" style="margin:0">${tt('Tên của anh')}</div><input class="field" id="sn" placeholder="${tt('Họ và tên')}" value="${esc(old.sn)}">
    <div class="grp" style="margin:0">${tt('Nhiệm vụ')}</div><select class="field" id="sr"><option value="so">${tt('Giám thị công tác')}</option><option value="elder" ${old.sr === 'elder' ? 'selected' : ''}>${tt('Trưởng lão khác, được hội đồng trưởng lão giao')}</option></select>
    <div class="grp" style="margin:0">${tt('Mã cài đặt')}</div><input class="field" id="sk" placeholder="${tt('Mã đã đặt khi cài trên Cloudflare')}" value="${esc(old.sk)}" autocomplete="off">
    <button class="btn pri" id="sgo">${ic('check')}${tt('Bắt đầu')}</button><div id="serr" style="color:var(--red)">${st.tg?.error ? tt(st.tg.error) : ''}</div>`);
    $('#sgo').onclick = async () => { try { await api('POST', '/setup', { congregation: $('#sc').value, name: $('#sn').value, role: $('#sr').value, code: $('#sk').value.trim(), ...inTg }); if (!TG) location.hash = ''; start(); } catch (e) { $('#serr').textContent = e.message; } };
    return;
  }
  let tgName = ''; st.name = '';
  if (lg && !lg.token) { if (!lg.join) { needInvite(); return; } join = 'tg'; tgName = lg.name; st.name = lg.congregation; }
  if (join && !TOK) {
    const old = document.getElementById('jn')?.value || tgName;
    screen(`${langBlock()}${ic('users')}<h1>${tt('Chào mừng')}</h1><div style="color:var(--sub)">${st.name ? tt('Anh chị được mời vào app Tìm người Điếc của {n}.', { n: st.name }) : tt('Anh chị được mời vào app Tìm người Điếc.')}</div><div class="grp" style="margin:0">${tt('Tên của anh chị')}</div><input class="field" id="jn" placeholder="${tt('Họ và tên')}" value="${esc(old)}"><button class="btn pri" id="jgo">${ic('check')}${tt('Vào app')}</button><div id="jerr" style="color:var(--red)"></div>`);
    $('#jgo').onclick = async () => { if (!$('#jn').value.trim()) { $('#jerr').textContent = t('Xin nhập tên'); return; } try { await api('POST', '/join', { ...(join === 'tg' ? {} : { token: join }), name: $('#jn').value.trim(), ...inTg }); if (!TG) history.replaceState(null, '', '/'); start(); } catch (e) { $('#jerr').textContent = e.message; } };
    return;
  }
  try { await load(); }
  catch (e) {
    if (e.status === 423) { screen(`${ic('lock')}<h1>${tt('App đang tạm khóa')}</h1><div style="color:var(--sub)">${tt('Trưởng lão đã tạm khóa app. Dữ liệu vẫn an toàn. Xin liên hệ trưởng lão.')}</div>${langBlock()}`); return; }
    if (e.offline) return offline();
    if (e.status !== 401) { screen(`<h1>${tt('Có lỗi')}</h1><div style="color:var(--sub)">${esc(e.message)}</div><button class="btn pri" data-act="again">${tt('Thử lại')}</button>`); return; }
    needInvite(st.tg?.bot); return;
  }
  const q = new URLSearchParams(location.search), tid = +q.get('t');
  if (tid && terrById[tid]) stack = [['home'], ['terr', tid]]; else if (q.get('go') === 'admin' && (D.me.admin || D.me.confirm)) stack = [['home'], ['admin']];
  if (location.search) history.replaceState(null, '', '/' + location.hash);
  startLocate(); render(); flush(); setTimeout(() => libs().catch(() => {}), 1200); setTimeout(askVersion, 4000);
}
const needInvite = bot => screen(`${ic(bot ? 'send' : 'lock')}<h1>${bot ? tt('Mở bằng Telegram') : tt('Cần link mời')}</h1><div style="color:var(--sub)">${bot ? tt('App này dùng trong Telegram. Nếu chưa có trong app, xin trưởng lão gửi cho anh chị một link mời.') : tt('Xin trưởng lão gửi cho anh chị một link mời để vào app.')}</div>${bot ? `<a class="btn pri" style="text-decoration:none" href="https://t.me/${esc(bot)}">${ic('send')}${tt('Mở Telegram')}</a>` : ''}${langBlock()}`);
if (TG) {
  const look = () => { document.documentElement.dataset.theme = TG.colorScheme; const c = TG.colorScheme === 'dark' ? '#000000' : '#F2F2F7'; if (tgv('6.1')) { try { TG.setHeaderColor(c); TG.setBackgroundColor(c); } catch (e) {} } };
  TG.ready(); TG.expand(); look(); TG.onEvent('themeChanged', look);
  if (tgv('7.7')) TG.disableVerticalSwipes(); // dragging the map must not close the app
  if (tgv('8.0')) {
    const seen = v => { HS = v; if (D && stack.length === 1 && !$('#sheetroot').innerHTML) render(); };
    try { TG.checkHomeScreenStatus(seen); TG.onEvent('homeScreenAdded', () => seen('added')); } catch (e) {}
  }
  if (tgv('6.1')) TG.BackButton.onClick(() => { if ($('#sheetroot').innerHTML) closeSheet(); else if ($('#dbar')) A.pendone(); else back(); });
}
start();
}
