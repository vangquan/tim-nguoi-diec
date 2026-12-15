// Tìm người Điếc — giao diện. Một trang, không cần build.
{
const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const BLANK = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#EFEDE8' } }] };
const T = window.turf;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = n => `<svg class="i"><use href="#i-${n}"/></svg>`;
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const fmt = s => { if (!s) return ''; const [y, m, d] = s.slice(0, 10).split('-'); return +d + '/' + +m + '/' + y; };
const daysSince = s => s ? Math.round((Date.now() - new Date(s.slice(0, 10) + 'T12:00').getTime()) / 864e5) : 9999;
const TC = ['#0A60D0', '#E07A00', '#7A49C9', '#248A3D', '#C2185B', '#00838F'];
const ST = { none: ['Chưa ai đi', '#8E8E93'], going: ['Đang đi', '#C46A00'], done: ['Đã tìm hết', '#248A3D'], empty: ['Không có người ở', '#6E6E73'], emptyPending: ['Chờ trưởng lão xác nhận', '#6E6E73'] };
const SIGN = ['Không biết ký hiệu', 'Biết ít', 'Biết khá', 'Ra dấu giỏi'];
const RES = { met: ['Đã gặp', 'circle-check'], away: ['Không có ở nhà', 'house'], no: ['Không muốn được thăm nữa', 'x'] };

// ---------- server ----------
let D = null;
async function api(method, path, body) {
  let r;
  try { r = await fetch('/api' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' }); }
  catch (e) { const x = new Error('Chưa có mạng'); x.offline = true; throw x; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const x = new Error(j.error || 'Lỗi ' + r.status); x.status = r.status; throw x; }
  return j;
}
async function load() { D = await api('GET', '/state'); index(); }
let byId = {}, terrById = {}, visitsBy = {};
function index() {
  byId = Object.fromEntries(D.people.map(p => [p.id, p]));
  terrById = Object.fromEntries(D.territories.map(t => [t.id, t]));
  visitsBy = {}; for (const v of D.visits) (visitsBy[v.person_id] ||= []).push(v);
}
const live = () => D.people.filter(p => !p.deleted_at);
const pName = p => p.name || (p.met ? 'Chưa biết tên' : 'Chưa gặp');
const age = p => p.birth ? new Date().getFullYear() - p.birth : p.age;
const lastVisit = p => (visitsBy[p.id] || [])[0]?.d;
const tNum = id => terrById[id]?.num || '—';
const meName = () => D.me.name;
const due = () => live().filter(p => p.met && !p.no_visit && daysSince(lastVisit(p) || p.created) > 60);
function bestTime(p) {
  const v = (visitsBy[p.id] || []).filter(x => x.res === 'met' && x.at);
  if (v.length < 2) return '';
  const b = {}; for (const x of v) { const h = new Date(x.at).getHours(); const k = h < 11 ? 'Buổi sáng' : h < 14 ? 'Buổi trưa' : h < 18 ? 'Buổi chiều' : 'Buổi tối'; b[k] = (b[k] || 0) + 1; }
  const [k, n] = Object.entries(b).sort((a, c) => c[1] - a[1])[0];
  return n >= 2 ? k : '';
}

// ---------- offline queue (new people and visits) ----------
const QK = 'tnd-queue';
const queue = () => { try { return JSON.parse(localStorage.getItem(QK)) || []; } catch (e) { return []; } };
const setQueue = q => { try { localStorage.setItem(QK, JSON.stringify(q)); } catch (e) {} };
async function send(method, path, body) {
  try { return await api(method, path, body); }
  catch (e) { if (!e.offline) throw e; setQueue([...queue(), { method, path, body }]); toast('Chưa có mạng. App sẽ tự gửi khi có mạng.'); return { queued: true }; }
}
async function flush() {
  const q = queue(); if (!q.length) return;
  const left = [];
  for (const x of q) { try { await api(x.method, x.path, x.body); } catch (e) { if (e.offline) left.push(x); } }
  setQueue(left);
  if (left.length < q.length) { await load(); render(); toast('Đã gửi ' + (q.length - left.length) + ' mục đang chờ'); }
}
addEventListener('online', flush); setInterval(flush, 30000);

// ---------- location ----------
let POS = null;
if (navigator.geolocation) navigator.geolocation.watchPosition(p => { POS = [p.coords.longitude, p.coords.latitude]; }, () => {}, { enableHighAccuracy: true, maximumAge: 20000 });
const here = () => POS || (D.territories.length ? T.centroid(T.featureCollection(D.territories.map(t => T.feature(t.geom)))).geometry.coordinates : [105.78, 20.97]);
const km = (a, b) => T.distance(a, b);
const tCenter = t => (t._c ||= T.centroid(T.feature(t.geom)).geometry.coordinates);
const terrAt = ll => D.territories.find(t => T.booleanPointInPolygon(ll, T.feature(t.geom)));

// ---------- toast and sheets ----------
let tTimer, tUndo;
function toast(m, undo) { $('#tmsg').textContent = m; tUndo = undo; $('#tundo').style.display = undo ? 'flex' : 'none'; $('#toast').style.display = 'flex'; clearTimeout(tTimer); tTimer = setTimeout(() => $('#toast').style.display = 'none', 6000); }
$('#tundo').onclick = async () => { $('#toast').style.display = 'none'; if (tUndo) { await tUndo(); await load(); render(); } };
function sheet(html) { $('#sheetroot').innerHTML = `<div class="sheetwrap" data-act="closesheet"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div></div>`; }
const closeSheet = () => { $('#sheetroot').innerHTML = ''; };
const busy = (m = 'Đang lưu') => sheet(`<div style="text-align:center;padding:20px">${esc(m)}…</div>`);

// ---------- router ----------
let stack = [['home']];
let maps = []; window.tndMaps = () => maps;
const go = (...v) => { stack.push(v); render(); scrollTo(0, 0); };
const back = () => { if (stack.length > 1) stack.pop(); render(); scrollTo(0, 0); };
const bar = (title, right = '') => `<div class="bar">${stack.length > 1 ? `<button class="back" data-act="back">${ic('chevron-left')}Quay lại</button>` : '<span class="sp"></span>'}<div class="t">${esc(title)}</div><span class="sp">${right}</span></div>`;
const vbtn = n => `<button class="btn" data-act="slv" data-n="${esc(n)}" style="min-height:40px;font-size:15px;padding:6px 10px">${ic('play')}Video</button>`;
const V = {}, MOUNT = {};
function render() {
  maps.forEach(m => { try { m.remove(); } catch (e) {} }); maps = [];
  const q = queue().length;
  const banner = q ? `<div class="banner">${ic('wifi-off')}Chưa có mạng · ${q} mục đang chờ gửi</div>` : '';
  const [v, ...a] = stack[stack.length - 1];
  $('#app').innerHTML = banner + V[v](...a);
  if (MOUNT[v]) MOUNT[v](...a);
}

// ---------- maps ----------
function terrFC(focus) {
  return { type: 'FeatureCollection', features: D.territories.map((t, i) => ({ type: 'Feature', id: t.id, geometry: t.geom, properties: { id: t.id, num: t.num, st: t.status, col: TC[i % 6], dim: focus && focus !== t.id ? 1 : 0 } })) };
}
function pplFC() {
  return { type: 'FeatureCollection', features: live().map(p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { id: p.id, k: !p.met ? 'lead' : p.deaf ? 'deaf' : 'hear', t: p.met ? (pName(p).split(' ').pop() || '?')[0] : '?' } })) };
}
function makeMap(el, { center, zoom = 14, bounds, people = true, focus = null, onTerr, onPerson, locate = false }) {
  const m = new maplibregl.Map({ container: el, style: STYLE, center: center || here(), zoom, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false });
  m.touchZoomRotate.disableRotation();
  maps.push(m);
  let fell = false;
  m.on('error', e => { if (!fell && !m.isStyleLoaded()) { fell = true; m.setStyle(BLANK); } });
  if (bounds) m.fitBounds(bounds, { padding: 30, duration: 0 });
  if (locate) m.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), 'top-right');
  m.on('load', () => addLayers(m, { people, focus, onTerr, onPerson }));
  m.on('styledata', () => { if (fell && !m.getSource('terr')) addLayers(m, { people, focus, onTerr, onPerson }); });
  return m;
}
function addLayers(m, { people, focus, onTerr, onPerson }) {
  if (m.getSource('terr')) return;
  const font = ['Noto Sans Bold'];
  m.addSource('terr', { type: 'geojson', data: terrFC(focus) });
  m.addLayer({ id: 'terr-fill', type: 'fill', source: 'terr', paint: { 'fill-color': ['match', ['get', 'st'], 'done', '#34C759', 'going', '#FF9500', 'empty', '#8E8E93', 'emptyPending', '#8E8E93', ['get', 'col']], 'fill-opacity': ['case', ['==', ['get', 'dim'], 1], 0.04, 0.22] } });
  m.addLayer({ id: 'terr-line', type: 'line', source: 'terr', paint: { 'line-color': ['match', ['get', 'st'], 'done', '#248A3D', 'going', '#C46A00', ['get', 'col']], 'line-width': ['case', ['==', ['get', 'dim'], 1], 1, 2.5] } });
  m.addLayer({ id: 'terr-sel', type: 'line', source: 'terr', filter: ['==', ['get', 'id'], -1], paint: { 'line-color': '#D70015', 'line-width': 5 } });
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
const row = p => `<button class="row" data-act="go" data-v="person" data-id="${p.id}">${av(p)}<span class="tx"><b>${esc(pName(p))}</b><div class="s">${p.met ? (p.deaf ? 'Người Điếc' : 'Nghe được') : 'Chưa gặp'} · Khu vực ${tNum(p.territory_id)}${lastVisit(p) ? ' · thăm ' + fmt(lastVisit(p)) : ''}</div></span>${ic('chevron-right')}</button>`;

// ================= views =================
V.home = () => {
  const ts = D.territories, tot = ts.length;
  const done = ts.filter(t => t.status === 'done' || t.status === 'empty').length, going = ts.filter(t => t.status === 'going').length;
  const week = live().filter(p => daysSince(p.created) <= 7);
  const mine = ts.filter(t => t.status === 'going' && t.by_user === meName()).length;
  const h = here();
  const near = ts.filter(t => t.status === 'none').sort((a, b) => km(tCenter(a), h) - km(tCenter(b), h)).slice(0, 2);
  const camp = D.settings.campaign, inv = live().filter(p => p.met && p.deaf), invd = inv.filter(p => p.invited).length;
  const dueN = due().filter(p => km([p.lng, p.lat], h) < 3).length;
  const pend = ts.filter(t => t.status === 'emptyPending').length;
  if (!tot && D.me.editTerr) return `<div class="center">${ic('map')}<h1>Chào ${esc(meName())}</h1><div style="color:var(--sub)">Bước đầu tiên: vẽ ranh giới hội thánh để app tự chia khu vực theo đường phố.</div><button class="btn pri" data-act="go" data-v="setupTerr">${ic('wand-sparkles')}Vẽ ranh giới và chia khu vực</button></div>`;
  return `<div class="pad" style="display:flex;flex-direction:column;gap:14px">
  <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px"><div><div style="font-size:15px;color:var(--mute);font-weight:600">${esc(D.settings.congregation || 'Hội thánh')} · ${esc(D.me.roleName)}</div><h1>Cùng tìm lại</h1></div>${vbtn('Cùng tìm lại')}</div>
  <div class="card pad" style="display:flex;flex-direction:column;gap:10px"><div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><span style="font-size:34px;font-weight:700;color:var(--green)">${done}</span><span style="font-size:17px;font-weight:600">trên ${tot} khu vực đã đi lại</span></div><div class="prog"><i style="width:${tot ? done / tot * 100 : 0}%"></i></div><div style="display:flex;gap:14px;font-size:15px;color:var(--sub);flex-wrap:wrap"><span>${ic('circle-check')} Xong ${done}</span><span>${ic('footprints')} Đang đi ${going}</span><span>${ic('map')} Chưa ai ${tot - done - going}</span></div></div>
  ${D.me.write ? `<button class="btn grn" data-act="new" style="min-height:96px;font-size:22px;border-radius:20px">${ic('user-plus')}Người mới</button>` : ''}
  <div class="grid2">
   <button class="tile" data-act="go" data-v="terrs" style="background:var(--blue);color:#fff">${ic('map-pin')}<span>Khu vực của tôi</span><span style="font-size:15px;font-weight:500">${mine} khu vực đang đi</span></button>
   <button class="tile" data-act="go" data-v="map">${ic('map')}<span>Bản đồ</span><span style="font-size:15px;font-weight:500;color:var(--mute)">${live().length} người</span></button>
   ${camp ? `<button class="tile" data-act="go" data-v="camp" style="background:light-dark(#FFF4E5,#2A1E0E)">${ic('mail')}<span>Mời dự ${esc(camp.name)}</span><span style="font-size:15px;font-weight:500">Đã mời ${invd} trên ${inv.length}</span></button>` : ''}
   <button class="tile" data-act="go" data-v="week">${ic('users')}<span>Tuần này tìm được ${week.length} người</span><span style="font-size:15px;font-weight:500;color:var(--mute)">Bấm để xem</span></button>
  </div>
  ${D.settings.remind && dueN ? `<button class="card row" data-act="go" data-v="due" style="border-radius:16px">${ic('bell')}<span class="tx"><b>${dueN} người gần bạn đã lâu chưa ai thăm</b><div class="s">Hơn 60 ngày chưa thăm</div></span>${ic('chevron-right')}</button>` : ''}
  ${near.length ? `<div><div class="grp">Gần bạn · chưa ai đi lại</div><div class="card">${near.map(t => `<div class="row"><span class="tag" style="background:${TC[D.territories.indexOf(t) % 6]}">${esc(t.num)}</span><button class="tx" data-act="go" data-v="terr" data-id="${t.id}" style="text-align:left"><b>${esc(t.name || 'Khu vực ' + t.num)}</b><div class="s">Cách bạn ${km(tCenter(t), h).toFixed(1).replace('.', ',')} km</div></button>${D.me.write || ['co', 'subco'].includes(D.me.role) ? `<button class="btn pri" data-act="tact" data-a="take" data-id="${t.id}" style="min-height:44px">Nhận</button>` : ''}</div>`).join('')}</div></div>` : ''}
  ${D.me.admin || D.me.editTerr || D.me.confirm ? `<div><div class="grp">Chỉ trưởng lão</div><button class="card row" data-act="go" data-v="admin" style="border-radius:16px">${ic('settings')}<span class="tx"><b>Quản lý</b><div class="s">Người dùng, khu vực, thùng rác, khóa</div></span>${pend ? `<span class="tag" style="background:var(--orange)">${pend} việc</span>` : ''}${ic('chevron-right')}</button></div>` : ''}
  <button class="card row" data-act="tip" style="border-radius:16px">${ic('graduation-cap')}<span class="tx"><b>Chưa quen app?</b><div class="s">Giữ lâu một nút để xem video ký hiệu giải thích nút đó</div></span></button>
  <div class="note" style="text-align:center">Thêm app vào màn hình chính: trong Safari bấm Chia sẻ rồi "Thêm vào MH chính".</div>
  </div>`;
};

V.map = () => `${bar('Bản đồ')}<div class="pad" style="padding-top:10px"><div class="chips" style="margin-bottom:8px"><span class="chip"><span class="av" style="width:16px;height:16px;background:#0A60D0"></span>Người Điếc</span><span class="chip"><span class="av" style="width:16px;height:16px;background:#8E8E93"></span>Nghe được</span><span class="chip"><span class="av" style="width:16px;height:16px;background:#B35A00"></span>Chưa gặp</span></div><div id="m" class="bigmap"></div></div>`;
MOUNT.map = () => { const b = D.territories.length ? bboxOf(D.territories.map(t => t.geom)) : null; const m = makeMap($('#m'), { bounds: POS ? null : b, center: POS, zoom: 15, locate: true, onPerson: id => go('person', id), onTerr: id => go('terr', id) }); };

V.person = id => {
  const p = byId[id]; if (!p) return V.home();
  const w = p.with_id && byId[p.with_id] && !byId[p.with_id].deleted_at ? byId[p.with_id] : null;
  const vs = visitsBy[p.id] || [], best = bestTime(p), camp = D.settings.campaign;
  return `${bar('Khu vực ' + tNum(p.territory_id), vbtn('Hồ sơ người'))}<div class="pad" style="display:flex;flex-direction:column;gap:14px">
  ${p.deleted_at ? `<div class="card pad" style="color:var(--red)">Người này đang ở thùng rác.</div>` : ''}
  <div style="display:flex;flex-direction:column;align-items:center;gap:10px">${av(p, 120)}<h1 style="text-align:center">${esc(pName(p))}</h1>
  <div class="chips" style="justify-content:center">${p.met ? `<span class="chip">${ic(p.deaf ? 'ear-off' : 'ear')}${p.deaf ? 'Người Điếc' : 'Nghe được'}</span>${p.gender ? `<span class="chip">${ic('user')}${p.gender === 'f' ? 'Nữ' : 'Nam'}</span>` : ''}${age(p) ? `<span class="chip">${ic('cake')}${age(p)} tuổi</span>` : ''}${p.sign != null ? `<span class="chip">${stars(p.sign)}${SIGN[p.sign]}</span>` : ''}` : `<span class="chip" style="color:var(--orange)">${ic('user-search')}Chưa gặp · nghe người khác kể</span>`}<span class="chip">${ic('map-pin')}Khu vực ${tNum(p.territory_id)}</span></div></div>
  ${p.note ? `<div class="card pad">${esc(p.note)}</div>` : ''}
  ${p.no_visit ? `<div class="card pad" style="color:var(--red);display:flex;gap:8px">${ic('triangle-alert')}Người này không muốn được thăm nữa.</div>` : ''}
  <div class="grid2" style="grid-template-columns:repeat(3,minmax(0,1fr))">
   <a class="tile" href="https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}" target="_blank" rel="noopener" style="background:var(--blue);color:#fff;min-height:96px;text-decoration:none">${ic('navigation')}Đi đến</a>
   ${D.me.write ? `<button class="tile" data-act="visit" data-id="${p.id}" style="min-height:96px">${ic('calendar-check')}Đã thăm</button><button class="tile" data-act="edit" data-id="${p.id}" style="min-height:96px">${ic('pencil')}Sửa</button>` : ''}</div>
  ${camp && p.met && D.me.write ? `<button class="btn ${p.invited ? 'grn' : ''}" data-act="invite" data-id="${p.id}">${ic(p.invited ? 'circle-check' : 'mail')}${p.invited ? 'Đã mời dự ' + esc(camp.name) : 'Bấm khi đã mời dự ' + esc(camp.name)}</button>` : ''}
  ${w ? `<div><div class="grp">Ở cùng chỗ</div><div class="card">${row(w)}</div></div>` : ''}
  <div><div class="grp">Các lần thăm</div>${best ? `<div class="chip" style="margin-bottom:8px;color:var(--green)">${ic('clock')}Hay gặp được: ${best}</div>` : ''}<div class="card">${vs.map(v => `<div class="row">${ic(RES[v.res][1])}<span class="tx"><b>${RES[v.res][0]}</b><div class="s">${esc(v.by_user === meName() ? 'Tôi' : v.by_user)} · ${fmt(v.d)}</div></span></div>`).join('') || '<div class="row s">Chưa có lần thăm nào.</div>'}</div></div>
  <div class="note">Người lưu: ${esc(p.created_by === meName() ? 'Tôi' : p.created_by)} · ${fmt(p.created)}${p.demo ? ' · người mẫu' : ''}</div>
  ${D.me.admin ? `<div><div class="grp">Chỉ trưởng lão</div><div class="card">${p.deleted_at ? `<button class="row" data-act="restore" data-id="${p.id}">${ic('rotate-ccw')}<span class="tx">Khôi phục</span></button>` : `<button class="row" data-act="trash" data-id="${p.id}">${ic('trash-2')}<span class="tx">Xóa (vào thùng rác 30 ngày)</span></button>`}<button class="row" data-act="erase" data-id="${p.id}" style="color:var(--red)">${ic('trash-2')}<span class="tx">Xóa vĩnh viễn theo yêu cầu của người này</span></button></div></div>` : ''}
  </div>`;
};

// ----- new / edit person -----
let F = null;
const newForm = (o = {}) => ({ met: true, deaf: true, gender: null, name: '', birth: '', age: '', sign: null, note: '', photo: null, lng: here()[0], lat: here()[1], with_id: null, ...o });
V.new = () => {
  const f = F;
  const sg = (k, opts) => `<div class="seg">${opts.map(([v, l, i]) => `<button data-act="f" data-k="${k}" data-v="${v}" aria-pressed="${f[k] === v}">${i ? ic(i) : ''}${l}</button>`).join('')}</div>`;
  const t = terrAt([f.lng, f.lat]);
  return `${bar(f.id ? 'Sửa thông tin' : 'Người mới', vbtn('Người mới'))}<div class="pad" style="display:flex;flex-direction:column;gap:6px">
  <div class="grp">Bạn đã gặp người này chưa?</div>${sg('met', [[true, 'Đã gặp', 'user'], [false, 'Chưa gặp', 'user-search']])}
  ${f.met ? `<div class="grp">Ảnh</div><label class="card" style="display:flex;align-items:center;gap:14px;padding:12px;cursor:pointer">${f.photo ? `<span class="av" style="width:72px;height:72px;background-image:url(${f.photo})"></span>` : f.has_photo ? `<span class="av" style="width:72px;height:72px;background-image:url(/api/photo/${f.id})"></span>` : `<span class="av" style="width:72px;height:72px;background:var(--fill);color:var(--mute)">${ic('camera')}</span>`}<span><b>${f.photo || f.has_photo ? 'Đổi ảnh' : 'Chụp ảnh'}</b><div class="note">Không bắt buộc. Ảnh được cắt vuông và thu nhỏ.</div></span><input type="file" accept="image/*" capture="environment" id="photo" hidden></label>` : ''}
  <div class="grp">Vị trí</div><div class="card" style="padding:10px"><div class="minimap"><div id="pick" style="position:absolute;inset:0"></div><div class="centerpin">${ic('map-pin')}</div></div><div style="display:flex;gap:8px;align-items:center;margin-top:8px;font-size:15px">${ic('map-pin')}<span id="pickt">${t ? `Khu vực <b>${esc(t.num)}</b>` : 'Ngoài các khu vực'} · kéo bản đồ để chỉnh chỗ</span></div><button class="btn" data-act="gps" style="margin-top:8px;min-height:44px;font-size:15px">${ic('locate-fixed')}Về chỗ tôi đang đứng</button></div>
  ${f.met ? `<div class="grp">Điếc hay nghe được?</div>${sg('deaf', [[true, 'Người Điếc', 'ear-off'], [false, 'Nghe được', 'ear']])}
  <div class="grp">Nam hay nữ?</div>${sg('gender', [['m', 'Nam', 'user'], ['f', 'Nữ', 'user']])}
  <div class="grp">Tên, nếu biết</div><input class="field" id="fname" value="${esc(f.name)}" placeholder="Ví dụ: Lan" autocomplete="off">
  <div class="grp">Năm sinh hoặc khoảng tuổi, nếu biết</div><div class="grid2"><input class="field" id="fbirth" inputmode="numeric" value="${esc(f.birth ?? '')}" placeholder="Năm sinh: 1996"><input class="field" id="fage" inputmode="numeric" value="${esc(f.age ?? '')}" placeholder="Khoảng tuổi: 30"></div>
  <div class="grp">Biết ký hiệu đến đâu?</div><div class="stars">${[0, 1, 2, 3].map(n => `<button data-act="f" data-k="sign" data-v="${n}" aria-pressed="${f.sign === n}"><span class="st">${n ? [1, 2, 3].map(k => `<svg class="i ${k <= n ? 'on' : ''}"><use href="#i-star"/></svg>`).join('') : ic('x')}</span>${['Không biết', 'Ít', 'Khá', 'Giỏi'][n]}</button>`).join('')}</div>` : ''}
  <div class="grp">Ghi chú</div><textarea class="field" id="fnote" rows="3" placeholder="${f.met ? 'Ví dụ: bán rau ở chợ, hay gặp buổi tối' : 'Ví dụ: một bà bán bánh mì nói đầu ngõ có người Điếc'}">${esc(f.note)}</textarea>
  <div class="grp">Ở cùng chỗ với ai đã lưu? (không bắt buộc)</div><select class="field" id="fwith"><option value="">Không có</option>${live().filter(p => p.id !== f.id && km([p.lng, p.lat], [f.lng, f.lat]) < 0.3).map(p => `<option value="${p.id}" ${f.with_id === p.id ? 'selected' : ''}>${esc(pName(p))}</option>`).join('')}</select>
  <button class="btn pri" data-act="savenew" style="min-height:60px;font-size:22px;margin-top:14px">${ic('check')}Lưu</button>
  <div class="note" style="text-align:center">Không có mạng vẫn lưu được; app tự gửi khi có mạng.</div></div>`;
};
MOUNT.new = () => {
  const m = makeMap($('#pick'), { center: [F.lng, F.lat], zoom: 17, people: true });
  m.on('moveend', () => { const c = m.getCenter(); F.lng = +c.lng.toFixed(6); F.lat = +c.lat.toFixed(6); const t = terrAt([F.lng, F.lat]); $('#pickt').innerHTML = (t ? `Khu vực <b>${esc(t.num)}</b>` : 'Ngoài các khu vực') + ' · kéo bản đồ để chỉnh chỗ'; });
};
function readForm() { if (!F) return; for (const [k, id] of [['name', 'fname'], ['birth', 'fbirth'], ['age', 'fage'], ['note', 'fnote'], ['with_id', 'fwith']]) { const e = document.getElementById(id); if (e) F[k] = e.value; } }
async function savePerson() {
  const f = F;
  const body = { name: f.met ? f.name.trim() : '', gender: f.gender, deaf: f.met ? f.deaf : true, met: f.met, birth: f.birth || null, age: f.age || null, sign: f.sign, note: f.note.trim(), lat: f.lat, lng: f.lng, with_id: f.with_id || null };
  if (f.photo) body.photo = f.photo;
  busy();
  try {
    if (f.id) { await api('PUT', '/people/' + f.id, body); await load(); F = null; closeSheet(); stack.pop(); render(); toast('Đã lưu thay đổi'); return; }
    const r = await send('POST', '/people', body);
    closeSheet(); F = null; stack.pop();
    if (r.queued) { render(); return; }
    if (body.with_id) await api('PUT', '/people/' + body.with_id, { with_id: r.ids[0] }).catch(() => {});
    await load(); stack.push(['person', r.ids[0]]); render();
    toast('Đã lưu ' + (body.name || 'người mới'), () => api('POST', '/people/' + r.ids[0] + '/trash'));
  } catch (e) { closeSheet(); toast(e.message); }
}

// ----- territories -----
V.terrs = () => {
  const mine = D.territories.filter(t => t.status === 'going' && t.by_user === meName());
  const r = t => `<button class="row" data-act="go" data-v="terr" data-id="${t.id}"><span class="tag" style="background:${TC[D.territories.indexOf(t) % 6]}">${esc(t.num)}</span><span class="tx"><b>${esc(t.name || 'Khu vực ' + t.num)}</b><div class="s" style="color:${ST[t.status][1]}">${ST[t.status][0]}${t.by_user && t.status !== 'none' ? ' · ' + esc(t.by_user === meName() ? 'Tôi' : t.by_user) : ''}</div></span>${ic('chevron-right')}</button>`;
  return `${bar('Khu vực')}<div class="pad"><div class="grp">Của tôi</div><div class="card">${mine.map(r).join('') || '<div class="row s">Bạn chưa nhận khu vực nào.</div>'}</div><div class="grp">Tất cả ${D.territories.length} khu vực</div><div class="card">${D.territories.filter(t => !mine.includes(t)).map(r).join('')}</div></div>`;
};
V.terr = id => {
  const t = terrById[id]; if (!t) return V.home();
  const ppl = live().filter(p => p.territory_id == id), mine = t.status === 'going' && t.by_user === meName();
  const canTake = D.me.write || ['co', 'subco'].includes(D.me.role);
  return `${bar('Khu vực ' + t.num)}<div class="pad" style="display:flex;flex-direction:column;gap:12px">
  <div id="m" class="minimap" style="height:300px"></div>
  ${t.name ? `<div class="card row" style="border-radius:16px">${ic('signpost')}<span class="tx"><b>Đường chính</b><div class="s">${esc(t.name)}</div></span></div>` : ''}
  <div class="chips"><span class="chip" style="color:${ST[t.status][1]}">${ST[t.status][0]}${t.by_user && t.status !== 'none' ? ' · ' + esc(t.by_user === meName() ? 'Tôi' : t.by_user) : ''}${t.status_date ? ' · ' + fmt(t.status_date) : ''}</span>${t.status === 'empty' && t.checked ? `<span class="chip">Xem lại sau ${fmt(String(+t.checked.slice(0, 4) + 2) + t.checked.slice(4))}</span>` : ''}</div>
  ${canTake && (t.status === 'none' || t.status === 'done') ? `<button class="btn pri" data-act="tact" data-a="take" data-id="${t.id}">${ic('flag')}Nhận khu vực này</button>` : ''}
  ${mine ? `<div class="grid2"><button class="btn" data-act="tact" data-a="return" data-id="${t.id}">${ic('rotate-ccw')}Trả lại</button><button class="btn grn" data-act="done" data-id="${t.id}">${ic('circle-check')}Đã tìm hết</button></div>` : ''}
  <div class="grp">${ppl.length} người trong khu vực này</div><div class="card">${ppl.map(row).join('') || '<div class="row s">Chưa có ai.</div>'}</div>
  <div class="note">Nhà ở bên nào của đường ranh giới thì thuộc khu vực bên đó. Nhà trong hẻm thuộc khu vực nơi đầu hẻm.</div></div>`;
};
MOUNT.terr = id => { const t = terrById[id]; makeMap($('#m'), { bounds: T.bbox(T.feature(t.geom)), focus: t.id, onPerson: pid => go('person', pid) }); };

const plist = (title, arr) => `${bar(title)}<div class="pad"><div class="card">${arr.map(row).join('') || '<div class="row s">Không có ai.</div>'}</div></div>`;
V.week = () => plist('Tuần này tìm được', live().filter(p => daysSince(p.created) <= 7).sort((a, b) => b.created.localeCompare(a.created)));
V.due = () => { const h = here(); return plist('Đã lâu chưa ai thăm', due().sort((a, b) => km([a.lng, a.lat], h) - km([b.lng, b.lat], h))); };
V.camp = () => {
  const inv = live().filter(p => p.met && p.deaf), d = inv.filter(p => p.invited).length, h = here();
  return `${bar('Mời dự ' + D.settings.campaign.name)}<div class="pad" style="display:flex;flex-direction:column;gap:12px"><div class="card pad"><div style="display:flex;align-items:baseline;gap:8px"><span style="font-size:34px;font-weight:700;color:var(--orange)">${d}</span><span style="font-weight:600">trên ${inv.length} người đã được mời</span></div><div class="prog"><i style="width:${inv.length ? d / inv.length * 100 : 0}%;background:#FF9500"></i></div></div>
  <div class="grp">Chưa mời · gần bạn trước</div><div class="card">${inv.filter(p => !p.invited).sort((a, b) => km([a.lng, a.lat], h) - km([b.lng, b.lat], h)).map(p => `<div class="row">${av(p)}<button class="tx" data-act="go" data-v="person" data-id="${p.id}" style="text-align:left"><b>${esc(pName(p))}</b><div class="s">Khu vực ${tNum(p.territory_id)}</div></button>${D.me.write ? `<button class="btn" data-act="invite" data-id="${p.id}" style="min-height:44px;font-size:15px">${ic('mail')}Bấm khi đã mời</button>` : ''}</div>`).join('') || '<div class="row s">Đã mời hết.</div>'}</div></div>`;
};

// ----- admin -----
V.admin = () => {
  const pend = D.territories.filter(t => t.status === 'emptyPending');
  const trash = D.people.filter(p => p.deleted_at);
  const demoN = D.people.filter(p => p.demo).length;
  return `${bar('Quản lý')}<div class="pad">
  ${pend.length && D.me.confirm ? `<div class="grp">Chờ xác nhận "Không có người ở"</div><div class="card">${pend.map(t => `<div class="row" style="flex-wrap:wrap"><span class="tag" style="background:#6E6E73">${esc(t.num)}</span><span class="tx"><b>${esc(t.name || 'Khu vực ' + t.num)}</b><div class="s">${esc(t.by_user)} báo · ${fmt(t.status_date)}</div></span><div style="display:flex;gap:8px;width:100%"><button class="btn" style="flex:1" data-act="tact" data-a="reject" data-id="${t.id}">Không đúng</button><button class="btn pri" style="flex:1" data-act="tact" data-a="confirm" data-id="${t.id}">Xác nhận</button></div></div>`).join('')}</div>` : ''}
  ${D.me.editTerr ? `<div class="grp">Khu vực</div><div class="card"><button class="row" data-act="go" data-v="editTerr">${ic('scissors')}<span class="tx"><b>Sửa khu vực</b><div class="s">Chia đôi, gộp, đổi tên</div></span>${ic('chevron-right')}</button><button class="row" data-act="go" data-v="setupTerr">${ic('wand-sparkles')}<span class="tx"><b>Vẽ lại ranh giới và tự chia</b><div class="s">${D.territories.length} khu vực hiện có</div></span>${ic('chevron-right')}</button></div>` : ''}
  ${D.me.admin ? `<div class="grp">Người dùng</div><div class="card">${D.users.map(u => `<div class="row"><span class="av" style="background:#8E8E93;width:40px;height:40px">${esc((u.name.split(' ').pop() || '?')[0])}</span><span class="tx"><b>${esc(u.name)}</b><div class="s">${esc(u.roleName)}${u.admin ? ' · quản lý' : ''}${u.until ? ' · hết quyền sau ' + fmt(u.until) : ''}</div></span>${u.id !== D.me.id ? `<button class="btn" data-act="rmuser" data-id="${u.id}" data-n="${esc(u.name)}" style="min-height:44px;font-size:15px">${ic('user-minus')}Gỡ</button>` : ''}</div>`).join('')}<button class="row" data-act="invuser" style="color:var(--blue)">${ic('plus')}<span class="tx"><b>Mời người dùng mới</b></span></button></div>
  <div class="grp">Chiến dịch mời</div><div class="card"><button class="row" data-act="camp">${ic('mail')}<span class="tx"><b>${D.settings.campaign ? 'Đang mời dự ' + esc(D.settings.campaign.name) : 'Không có chiến dịch'}</b><div class="s">Bấm để ${D.settings.campaign ? 'kết thúc' : 'bắt đầu'}</div></span></button></div>
  <div class="grp">Nhắc thăm lại</div><div class="card"><button class="row" data-act="remind">${ic('bell')}<span class="tx"><b>${D.settings.remind ? 'Đang bật' : 'Đang tắt'}</b><div class="s">Màn hình chính báo người đã hơn 60 ngày chưa ai thăm</div></span></button></div>
  <div class="grp">Đã xóa gần đây</div><div class="card">${trash.map(p => `<div class="row">${av(p, 36)}<span class="tx"><b>${esc(pName(p))}</b><div class="s">Xóa ${fmt(p.deleted_at)}</div></span><button class="btn" data-act="restore" data-id="${p.id}" style="min-height:44px;font-size:15px">${ic('rotate-ccw')}Khôi phục</button></div>`).join('') || '<div class="row s">Thùng rác trống.</div>'}</div>
  <div class="grp">Dữ liệu mẫu để trình diễn</div><div class="card"><button class="row" data-act="demo">${ic('sparkles')}<span class="tx"><b>Tạo người mẫu</b><div class="s">Tên và thông tin giả, đặt ngẫu nhiên trong các khu vực thật</div></span></button>${demoN ? `<button class="row" data-act="undemo" style="color:var(--red)">${ic('trash-2')}<span class="tx"><b>Xóa ${demoN} người mẫu</b><div class="s">Làm trước khi bắt đầu dùng thật</div></span></button>` : ''}</div>` : ''}
  ${D.me.lock ? `<div class="grp">An toàn</div><div class="card"><button class="row" data-act="lock" style="color:var(--red)">${ic(D.settings.locked ? 'lock-open' : 'lock')}<span class="tx"><b>${D.settings.locked ? 'Mở khóa app' : 'Tạm khóa app'}</b><div class="s">${D.settings.locked ? 'App đang khóa với mọi người trừ trưởng lão' : 'Dùng khi mất điện thoại hoặc có vấn đề'}</div></span></button>${D.me.admin ? `<a class="row" href="/api/backup" style="color:inherit;text-decoration:none">${ic('download')}<span class="tx"><b>Tải bản sao lưu</b><div class="s">Một tệp chứa toàn bộ dữ liệu</div></span></a>` : ''}</div>` : ''}
  </div>`;
};

// ----- territory setup: boundary → auto split -----
let TS = null; // {areas:[{id,name,geom}], draw:[[lng,lat]], mode, result}
V.setupTerr = () => {
  TS ||= { areas: [], draw: [], mode: 'search', result: null, size: 1 };
  const b = boundaryGeom();
  return `${bar('Ranh giới và khu vực')}<div class="pad wide"><div style="display:flex;flex-direction:column;gap:10px">
  ${TS.result ? `<div class="card pad"><h2>${TS.result.length} khu vực</h2><div style="color:var(--sub);margin-top:4px">Phủ kín ranh giới, không chồng lên nhau, ranh giới theo đường phố. Khu vực nhỏ nhất ${TS.stat[0]} km², lớn nhất ${TS.stat[1]} km². Xem trên bản đồ rồi bấm Lưu. Nếu quá nhiều hoặc quá ít, bấm Làm lại và chọn cỡ khác.</div></div>
   <button class="btn pri" data-act="tsave">${ic('check')}Lưu ${TS.result.length} khu vực</button><button class="btn" data-act="tredo">${ic('rotate-ccw')}Làm lại</button>
   ${D.territories.length ? `<div class="note">Lưu sẽ thay toàn bộ ${D.territories.length} khu vực hiện có. Người đã lưu được tự xếp lại vào khu vực mới.</div>` : ''}` : `
  <div class="grp" style="margin-top:0">Bước 1 · Ranh giới hội thánh</div>
  <div class="seg"><button data-act="tmode" data-v="search" aria-pressed="${TS.mode === 'search'}">${ic('search')}Chọn xã, phường</button><button data-act="tmode" data-v="draw" aria-pressed="${TS.mode === 'draw'}">${ic('pen-line')}Vẽ bằng tay</button></div>
  ${TS.mode === 'search' ? `<div style="display:flex;gap:8px"><input class="field" id="aq" placeholder="Ví dụ: Hà Đông, Chương Mỹ" autocomplete="off"><button class="btn pri" data-act="asearch" style="min-width:64px">${ic('search')}</button></div><div id="ares"></div>
   <div class="card">${TS.areas.map((a, i) => `<div class="row">${ic('map')}<span class="tx"><b>${esc(a.name)}</b></span><button class="btn" data-act="arm" data-i="${i}" style="min-height:40px">${ic('x')}</button></div>`).join('') || '<div class="row s">Chưa chọn nơi nào.</div>'}</div>`
   : `<div class="card pad" style="font-size:15px">Bấm lần lượt các điểm quanh ranh giới trên bản đồ. Ranh giới sẽ tự khép lại.</div><div class="grid2"><button class="btn" data-act="dundo">${ic('undo-2')}Bỏ điểm cuối</button><button class="btn" data-act="dclear">${ic('x')}Xóa hết</button></div><div class="note" id="dcount">${TS.draw.length} điểm</div>`}
  <div class="grp">Bước 2 · Tự chia khu vực</div>
  <div class="grp" style="margin:6px 4px 4px">Cỡ khu vực</div><div class="seg">${[[0.5, 'Nhỏ'], [1, 'Vừa'], [2, 'Lớn']].map(([v, l]) => `<button data-act="tsize" data-v="${v}" aria-pressed="${TS.size === v}">${l}</button>`).join('')}</div>
  <button class="btn pri" data-act="tbuild" ${b ? '' : 'disabled style="opacity:.5"'}>${ic('wand-sparkles')}Tự chia theo đường phố</button>
  <div class="note">Nơi đông nhà: khu vực nhỏ. Nơi thưa nhà: khu vực lớn. Nên làm trên iPad hoặc máy tính, mất khoảng 1–3 phút.</div>`}
  </div><div id="m" class="bigmap" style="margin-top:12px"></div></div>`;
};
function boundaryGeom() {
  if (TS.mode === 'draw') return TS.draw.length >= 3 ? { type: 'Polygon', coordinates: [[...TS.draw, TS.draw[0]]] } : null;
  if (!TS.areas.length) return null;
  if (TS.areas.length === 1) return TS.areas[0].geom;
  try { return T.union(T.featureCollection(TS.areas.map(a => T.feature(a.geom)))).geometry; } catch (e) { return TS.areas[0].geom; }
}
MOUNT.setupTerr = () => {
  const b = boundaryGeom(), res = TS.result;
  const bounds = res ? bboxOf(res.map(t => t.geom)) : b ? T.bbox(T.feature(b)) : D.territories.length ? bboxOf(D.territories.map(t => t.geom)) : null;
  const m = makeMap($('#m'), { bounds, center: here(), zoom: 12, people: false });
  m.on('load', () => {
    if (res) {
      m.getSource('terr').setData({ type: 'FeatureCollection', features: res.map((t, i) => ({ type: 'Feature', geometry: t.geom, properties: { num: t.num, st: 'none', col: TC[i % 6], dim: 0 } })) });
    } else {
      m.getSource('terr').setData({ type: 'FeatureCollection', features: [] });
      m.addSource('b', { type: 'geojson', data: b ? T.feature(b) : { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'b-fill', type: 'fill', source: 'b', paint: { 'fill-color': '#0A60D0', 'fill-opacity': 0.12 } });
      m.addLayer({ id: 'b-line', type: 'line', source: 'b', paint: { 'line-color': '#0A60D0', 'line-width': 3 } });
      m.addSource('pts', { type: 'geojson', data: T.featureCollection(TS.draw.map(p => T.point(p))) });
      m.addLayer({ id: 'pts', type: 'circle', source: 'pts', paint: { 'circle-radius': 6, 'circle-color': '#D70015', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    }
  });
  if (!res) m.on('click', e => {
    if (TS.mode !== 'draw') return;
    TS.draw.push([+e.lngLat.lng.toFixed(6), +e.lngLat.lat.toFixed(6)]);
    const g = boundaryGeom();
    m.getSource('pts')?.setData(T.featureCollection(TS.draw.map(p => T.point(p))));
    m.getSource('b')?.setData(g ? T.feature(g) : { type: 'FeatureCollection', features: [] });
    const n = document.querySelector('#dcount'); if (n) n.textContent = TS.draw.length + ' điểm';
    const btn = document.querySelector('[data-act=tbuild]'); if (btn && g) { btn.disabled = false; btn.style.opacity = 1; }
  });
};

// ----- edit territories: split / merge / rename -----
let ED = { sel: null, mode: null, line: [] };
V.editTerr = () => {
  const t = ED.sel && terrById[ED.sel];
  return `${bar('Sửa khu vực')}<div class="pad wide"><div style="display:flex;flex-direction:column;gap:10px">
  ${!t ? `<div class="card pad">Bấm vào một khu vực trên bản đồ để chọn.</div>` : `<div class="card pad"><h2>Khu vực ${esc(t.num)}</h2><div class="s" style="color:var(--mute)">${esc(t.name)}</div></div>
   ${ED.mode === 'split' ? `<div class="card pad" style="font-size:15px">Bấm 2 điểm (hoặc nhiều hơn) dọc theo con đường muốn dùng làm ranh giới mới. Đường cắt tự kéo dài ra hai đầu.</div><div class="grid2"><button class="btn" data-act="ecancel">Hủy</button><button class="btn pri" data-act="edosplit" ${ED.line.length < 2 ? 'disabled style="opacity:.5"' : ''}>${ic('scissors')}Cắt</button></div>`
   : ED.mode === 'merge' ? `<div class="card pad" style="font-size:15px">Bấm vào khu vực bên cạnh để gộp vào khu vực ${esc(t.num)}.</div><button class="btn" data-act="ecancel">Hủy</button>`
   : `<div class="grid2"><button class="btn" data-act="emode" data-v="split">${ic('scissors')}Chia đôi</button><button class="btn" data-act="emode" data-v="merge">${ic('combine')}Gộp</button></div><button class="btn" data-act="erename">${ic('pencil')}Đổi tên</button>`}`}
  <div class="note">Khu vực không bao giờ chồng lên nhau: chia hay gộp đều giữ nguyên phần còn lại.</div></div><div id="m" class="bigmap" style="margin-top:12px"></div></div>`;
};
MOUNT.editTerr = () => {
  const b = D.territories.length ? bboxOf(D.territories.map(t => t.geom)) : null;
  const m = makeMap($('#m'), { bounds: ED.cam ? null : b, center: ED.cam?.[0], zoom: ED.cam?.[1] || 13, people: false, onTerr: async (id, e) => {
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
const nextNum = () => { const n = Math.max(0, ...D.territories.map(t => parseInt(t.num) || 0)) + 1; return String(n).padStart(String(D.territories.length).length < 2 ? 2 : String(D.territories.length).length, '0'); };
async function mergeT(a, b) {
  const A = terrById[a], B = terrById[b];
  const g = Geo.merge(A.geom, B.geom);
  if (!g) { toast('Hai khu vực này không liền nhau'); return; }
  busy();
  await api('PUT', '/territories', { remove: [b], update: [{ id: a, geom: g }] });
  await load(); ED = { sel: a, mode: null, line: [], cam: ED.cam }; closeSheet(); render(); toast(`Đã gộp ${B.num} vào ${A.num}`);
}

// ----- demo data -----
const HO = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi', 'Đỗ', 'Hồ', 'Ngô', 'Dương'];
const DEM = { m: ['Văn', 'Minh', 'Đức', 'Quang'], f: ['Thị', 'Thu', 'Ngọc', 'Thanh'] };
const TEN = { m: ['Bình', 'Hùng', 'Tâm', 'Long', 'Phúc', 'Dũng', 'Khánh', 'Sơn', 'Tuấn', 'Hải'], f: ['Lan', 'Mai', 'Hạnh', 'Nhung', 'Hương', 'Thảo', 'Duyên', 'Yến', 'Trang', 'Hoa'] };
const NOTE = ['Bán rau ở chợ.', 'Làm thợ may.', 'Sửa xe máy đầu ngõ.', 'Bán nước, hay gặp buổi tối.', 'Học trường khuyết tật.', 'Làm cà phê.', 'Ở cùng bố mẹ.', 'Đi làm cả ngày, chủ nhật ở nhà.', ''];
const pick = a => a[Math.floor(Math.random() * a.length)];
async function makeDemo(n) {
  if (!D.territories.length) { toast('Cần có khu vực trước'); return; }
  busy('Đang tạo người mẫu');
  const users = D.users.map(u => u.name), batch = [];
  const daysAgo = k => { const d = new Date(); d.setDate(d.getDate() - k); return d.toISOString(); };
  for (let i = 0; i < n; i++) {
    const t = pick(D.territories), f = T.feature(t.geom), bb = T.bbox(f);
    let pt = null; for (let k = 0; k < 60 && !pt; k++) { const c = [bb[0] + Math.random() * (bb[2] - bb[0]), bb[1] + Math.random() * (bb[3] - bb[1])]; if (T.booleanPointInPolygon(c, f)) pt = c; }
    if (!pt) continue;
    const g = Math.random() < .5 ? 'f' : 'm', met = Math.random() > .15, deaf = Math.random() > .12, made = Math.floor(Math.random() * 120);
    const visits = []; if (met) { let d = made; while (d > 3 && Math.random() < .7) { d = Math.floor(d * Math.random()); visits.push({ d: daysAgo(d).slice(0, 10), by: pick(users), res: Math.random() < .75 ? 'met' : 'away' }); } }
    batch.push({ demo: 1, name: met ? `${pick(HO)} ${pick(DEM[g])} ${pick(TEN[g])}` : '', gender: g, met, deaf, birth: Math.random() < .6 ? 1950 + Math.floor(Math.random() * 58) : null, age: null, sign: met ? Math.floor(Math.random() * 4) : null, note: met ? pick(NOTE) : 'Hàng xóm nói gần đây có người Điếc, chưa biết nhà nào.', lat: +pt[1].toFixed(6), lng: +pt[0].toFixed(6), created: daysAgo(made), created_by: pick(users), visits: visits.sort((a, b) => b.d.localeCompare(a.d)) });
  }
  await api('POST', '/people', { batch });
  // a few territories in progress / done so the home screen looks alive
  for (const t of D.territories.filter(() => Math.random() < .25).slice(0, 12)) await api('POST', `/territories/${t.id}/act`, { a: Math.random() < .5 ? 'done' : 'take' }).catch(() => {});
  await load(); closeSheet(); render(); toast(`Đã tạo ${batch.length} người mẫu`);
}

// ================= actions =================
const A = {
  back, closesheet: (e, el) => { if (e.target === el) closeSheet(); }, x: closeSheet,
  go: (e, el) => go(el.dataset.v, el.dataset.id),
  new: () => { F = newForm(); go('new'); },
  edit: (e, el) => { const p = byId[el.dataset.id]; F = newForm({ ...p, birth: p.birth || '', age: p.age || '', photo: null }); go('new'); },
  f: (e, el) => { readForm(); let v = el.dataset.v; v = v === 'true' ? true : v === 'false' ? false : /^\d$/.test(v) ? +v : v; F[el.dataset.k] = v; const m = maps[0]; const cam = m && [m.getCenter(), m.getZoom()]; render(); if (cam && maps[0]) maps[0].jumpTo({ center: cam[0], zoom: cam[1] }); },
  gps: () => { if (!POS) { toast('Chưa lấy được vị trí. Xin bật định vị cho trình duyệt.'); return; } maps[0]?.flyTo({ center: POS, zoom: 18 }); },
  savenew: () => {
    readForm(); const f = F;
    if (f.met && !f.gender) { toast('Xin chọn Nam hay Nữ'); return; }
    const near = !f.id && live().find(p => km([p.lng, p.lat], [f.lng, f.lat]) < 0.06);
    if (near) { sheet(`<h2>Có phải người này không?</h2><div style="color:var(--sub)">Đã có một người được lưu cách đây ${Math.round(km([near.lng, near.lat], [f.lng, f.lat]) * 1000)} m.</div><div class="card">${row(near)}</div><div class="grid2"><button class="btn" data-act="dupnew">Không, lưu người mới</button><button class="btn pri" data-act="dupopen" data-id="${near.id}">Đúng, mở người này</button></div>`); return; }
    savePerson();
  },
  dupnew: () => { closeSheet(); savePerson(); },
  dupopen: (e, el) => { closeSheet(); F = null; stack.pop(); go('person', el.dataset.id); },
  tact: async (e, el) => {
    const t = terrById[el.dataset.id], prev = { status: t.status, by_user: t.by_user, status_date: t.status_date }, a = el.dataset.a;
    try { await api('POST', `/territories/${t.id}/act`, { a }); } catch (x) { toast(x.message); return; }
    await load(); render();
    toast({ take: 'Đã nhận khu vực ' + t.num, return: 'Đã trả lại khu vực', confirm: 'Đã xác nhận. App nhắc xem lại sau 2 năm', reject: 'Khu vực trở lại "Chưa ai đi"' }[a] || 'Đã lưu', () => api('POST', `/territories/${t.id}/act`, { a: 'restore', prev }));
  },
  done: (e, el) => { const t = terrById[el.dataset.id]; sheet(`<h2 style="text-align:center">Đã tìm hết khu vực ${esc(t.num)}?</h2><div class="grid2"><button class="btn" data-act="x">Chưa</button><button class="btn grn" data-act="dodone" data-id="${t.id}" data-a="done">${ic('check')}Đã tìm hết</button></div><button class="card row" data-act="dodone" data-id="${t.id}" data-a="empty" style="border-radius:16px">${ic('house')}<span class="tx"><b>Chỗ này không có người ở</b><div class="s">Toàn ruộng hoặc đất trống · trưởng lão sẽ xác nhận</div></span></button>`); },
  dodone: async (e, el) => { await api('POST', `/territories/${el.dataset.id}/act`, { a: el.dataset.a }); closeSheet(); await load(); render(); toast(el.dataset.a === 'empty' ? 'Đã báo trưởng lão' : 'Cảm ơn! Khu vực đã xong'); },
  visit: (e, el) => sheet(`<h2>Ghi lần thăm</h2><div class="grp" style="margin:0">Ai đi thăm?</div><select class="field" id="vby">${[meName(), ...D.users.map(u => u.name).filter(n => n !== meName())].map(n => `<option value="${esc(n)}">${esc(n === meName() ? 'Tôi' : n)}</option>`).join('')}</select><div class="grp" style="margin:0">Kết quả</div><button class="btn grn" data-act="dovisit" data-id="${el.dataset.id}" data-r="met">${ic('circle-check')}Đã gặp</button><button class="btn" data-act="dovisit" data-id="${el.dataset.id}" data-r="away">${ic('house')}Không có ở nhà</button><button class="btn red" data-act="dovisit" data-id="${el.dataset.id}" data-r="no">${ic('x')}Không muốn được thăm nữa</button>`),
  dovisit: async (e, el) => { const by = $('#vby').value; closeSheet(); const r = await send('POST', `/people/${el.dataset.id}/visit`, { res: el.dataset.r, by, d: today() }); if (r.queued) { render(); return; } await load(); render(); toast('Đã ghi lần thăm', () => api('DELETE', '/visits/' + r.id)); },
  invite: async (e, el) => { const p = byId[el.dataset.id]; await api('PUT', '/people/' + p.id, { invited: !p.invited }); await load(); render(); toast(!p.invited ? 'Đã đánh dấu đã mời' : 'Đã bỏ đánh dấu', () => api('PUT', '/people/' + p.id, { invited: p.invited })); },
  trash: async (e, el) => { const id = el.dataset.id; await api('POST', `/people/${id}/trash`); await load(); back(); toast('Đã chuyển vào thùng rác', () => api('POST', `/people/${id}/restore`)); },
  restore: async (e, el) => { await api('POST', `/people/${el.dataset.id}/restore`); await load(); render(); toast('Đã khôi phục'); },
  erase: (e, el) => sheet(`<h2>Xóa vĩnh viễn?</h2><div>Dùng khi người này xin không lưu thông tin của mình. Không khôi phục được. App chỉ ghi ngày xóa và người xóa.</div><div class="grid2"><button class="btn" data-act="x">Để sau</button><button class="btn red" data-act="doerase" data-id="${el.dataset.id}">Xóa vĩnh viễn</button></div>`),
  doerase: async (e, el) => { await api('POST', `/people/${el.dataset.id}/erase`); closeSheet(); await load(); back(); toast('Đã xóa vĩnh viễn'); },
  rmuser: (e, el) => sheet(`<h2>Gỡ ${esc(el.dataset.n)}?</h2><div>Người này mất quyền ngay. Khu vực họ đang giữ được trả lại. Người họ đã lưu vẫn còn.</div><div class="grid2"><button class="btn" data-act="x">Để sau</button><button class="btn red" data-act="dormuser" data-id="${el.dataset.id}">${ic('user-minus')}Gỡ</button></div>`),
  dormuser: async (e, el) => { await api('DELETE', '/users/' + el.dataset.id); closeSheet(); await load(); render(); toast('Đã gỡ người dùng'); },
  invuser: () => sheet(`<h2>Mời người dùng mới</h2><div class="grp" style="margin:0">Vai trò</div><select class="field" id="nr">${Object.entries(D.roles).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select><label class="row card" style="border-radius:12px"><input type="checkbox" id="nadmin" style="width:22px;height:22px"><span class="tx">Cho quyền quản lý<div class="s">Người dùng, thùng rác, khóa app. Chỉ dành cho trưởng lão.</div></span></label><div id="nuntilw" style="display:none"><div class="grp" style="margin:0 0 6px">Hết quyền sau ngày</div><input class="field" type="date" id="nuntil"></div><button class="btn pri" data-act="mkinvite">${ic('plus')}Tạo link mời</button>`),
  mkinvite: async () => {
    const role = $('#nr').value, until = $('#nuntil')?.value;
    if (role === 'subco' && !until) { toast('Xin chọn ngày hết quyền'); return; }
    const r = await api('POST', '/invites', { role, admin: $('#nadmin').checked, until });
    sheet(`<h2>Link mời đã sẵn sàng</h2><div style="color:var(--sub)">Link dùng được một lần. Gửi riêng cho một người.</div><input class="field" readonly value="${esc(r.link)}" id="ilink"><button class="btn pri" data-act="copy" data-v="${esc(r.link)}">${ic('copy')}Chép link</button><a class="btn" style="text-decoration:none;color:inherit" target="_blank" rel="noopener" href="https://t.me/share/url?url=${encodeURIComponent(r.link)}&text=${encodeURIComponent('Mời anh chị vào app Tìm người Điếc của hội thánh')}">${ic('send')}Gửi qua Telegram</a><button class="btn" data-act="x">Xong</button>`);
  },
  copy: async (e, el) => { try { await navigator.clipboard.writeText(el.dataset.v); toast('Đã chép'); } catch (x) { $('#ilink')?.select(); toast('Hãy chọn và chép link'); } },
  camp: async () => { if (D.settings.campaign) { await api('PUT', '/settings', { campaign: null }); await load(); render(); toast('Đã kết thúc chiến dịch'); return; } sheet(`<h2>Bắt đầu chiến dịch mời</h2><input class="field" id="cname" value="Lễ Tưởng Niệm"><div class="note">Mọi người sẽ được đánh dấu lại từ đầu là "chưa mời".</div><button class="btn pri" data-act="docamp">${ic('mail')}Bắt đầu</button>`); },
  docamp: async () => { await api('PUT', '/settings', { campaign: { name: $('#cname').value || 'Lễ Tưởng Niệm' } }); closeSheet(); await load(); render(); toast('Đã bắt đầu chiến dịch mời'); },
  remind: async () => { await api('PUT', '/settings', { remind: !D.settings.remind }); await load(); render(); },
  lock: async () => { await api('PUT', '/settings', { locked: !D.settings.locked }); await load(); render(); toast(D.settings.locked ? 'Đã tạm khóa app với mọi người trừ trưởng lão' : 'Đã mở khóa app'); },
  demo: () => sheet(`<h2>Tạo người mẫu</h2><div>App tạo người giả với tên, tuổi, ghi chú và lần thăm giả, đặt ngẫu nhiên trong các khu vực. Dùng để trình diễn; xóa bằng một nút.</div><div class="grp" style="margin:0">Bao nhiêu người?</div><select class="field" id="dn"><option>30</option><option selected>60</option><option>120</option></select><button class="btn pri" data-act="dodemo">${ic('sparkles')}Tạo</button>`),
  dodemo: () => makeDemo(+$('#dn').value),
  undemo: async () => { await api('DELETE', '/demo'); await load(); render(); toast('Đã xóa người mẫu'); },
  tip: () => sheet(`<h2>Video ký hiệu cho từng nút</h2><div>Giữ ngón tay lên một nút khoảng nửa giây để xem video ký hiệu giải thích nút đó.</div><div class="note">Video đang được quay; hiện chỉ có khung trống.</div><button class="btn pri" data-act="x">Đã hiểu</button>`),
  slv: (e, el) => slv(el.dataset.n),
  // territory setup
  tmode: (e, el) => { TS.mode = el.dataset.v; render(); },
  asearch: async () => {
    const q = $('#aq').value.trim(); if (!q) return;
    $('#ares').innerHTML = '<div class="note">Đang tìm…</div>';
    try {
      const r = await Geo.searchAreas(q);
      $('#ares').innerHTML = `<div class="card">${r.map(a => `<button class="row" data-act="aadd" data-id="${a.id}" data-n="${esc(a.name)}">${ic('plus')}<span class="tx"><b>${esc(a.name)}</b><div class="s">Cấp ${a.level}</div></span></button>`).join('') || '<div class="row s">Không tìm thấy.</div>'}</div>`;
    } catch (x) { $('#ares').innerHTML = '<div class="note">Không tải được. Kiểm tra mạng rồi thử lại.</div>'; }
  },
  aadd: async (e, el) => { busy('Đang tải ranh giới'); try { const g = await Geo.areaGeometry(el.dataset.id); TS.areas.push({ id: el.dataset.id, name: el.dataset.n, geom: g }); } catch (x) { toast('Không tải được ranh giới'); } closeSheet(); render(); },
  arm: (e, el) => { TS.areas.splice(+el.dataset.i, 1); render(); },
  dundo: () => { TS.draw.pop(); render(); }, dclear: () => { TS.draw = []; render(); },
  tbuild: async () => {
    const b = boundaryGeom(); if (!b) return;
    sheet(`<h2>Đang tự chia khu vực</h2><div id="bmsg">Bắt đầu…</div><div class="prog2"><i id="bbar" style="width:2%"></i></div><div class="note">Đừng tắt màn hình.</div>`);
    try {
      TS.result = await Geo.build(b, (m, p) => { const x = $('#bmsg'); if (x) { x.textContent = m; $('#bbar').style.width = Math.round(p * 100) + '%'; } }, TS.size);
      const ar = TS.result.map(t => T.area(T.feature(t.geom)) / 1e6); TS.stat = [Math.min(...ar).toFixed(2).replace('.', ','), Math.max(...ar).toFixed(1).replace('.', ',')];
      TS.boundary = b; closeSheet(); render();
    } catch (x) { closeSheet(); toast('Không chia được: ' + x.message); }
  },
  tredo: () => { TS.result = null; render(); },
  tsize: (e, el) => { TS.size = +el.dataset.v; render(); },
  tsave: async () => { busy(); await api('PUT', '/territories', { replaceAll: true, add: TS.result, boundary: TS.boundary }); TS = null; await load(); closeSheet(); stack = [['home']]; render(); toast('Đã lưu ' + D.territories.length + ' khu vực'); },
  // territory edit
  emode: (e, el) => { ED.mode = el.dataset.v; ED.line = []; render(); },
  ecancel: () => { ED.mode = null; ED.line = []; render(); },
  edosplit: async () => {
    const t = terrById[ED.sel]; const parts = Geo.split(t.geom, ED.line);
    if (!parts) { toast('Đường cắt phải đi xuyên qua khu vực'); return; }
    busy();
    await api('PUT', '/territories', { update: [{ id: t.id, geom: parts[0] }], add: [{ num: nextNum(), name: t.name, geom: parts[1] }] });
    await load(); ED = { sel: t.id, mode: null, line: [], cam: ED.cam }; closeSheet(); render(); toast('Đã chia đôi khu vực ' + t.num);
  },
  erename: () => { const t = terrById[ED.sel]; sheet(`<h2>Đổi tên khu vực ${esc(t.num)}</h2><div class="grp" style="margin:0">Số</div><input class="field" id="rnum" value="${esc(t.num)}"><div class="grp" style="margin:0">Tên (đường chính)</div><input class="field" id="rname" value="${esc(t.name)}"><button class="btn pri" data-act="dorename">${ic('check')}Lưu</button>`); },
  dorename: async () => { await api('PUT', '/territories', { update: [{ id: ED.sel, num: $('#rnum').value, name: $('#rname').value }] }); closeSheet(); await load(); render(); },
  logout: async () => { await api('POST', '/logout'); location.reload(); },
};
function slv(n) { sheet(`<h2>Video ký hiệu: “${esc(n)}”</h2><div style="aspect-ratio:16/9;background:#1C1C1E;border-radius:16px;display:flex;align-items:center;justify-content:center;color:#fff;flex-direction:column;gap:8px">${ic('play')}<span style="font-size:15px">Video ký hiệu sẽ có ở đây</span></div><button class="btn pri" data-act="x">Đóng</button>`); }
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el || held) return;
  const f = A[el.dataset.act]; if (!f) return;
  if (el.tagName !== 'LABEL' && el.tagName !== 'A') e.preventDefault();
  Promise.resolve(f(e, el)).catch(x => { closeSheet(); toast(x.message || 'Có lỗi'); });
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'aq') A.asearch(); });
let ht, held = false;
document.addEventListener('pointerdown', e => { const b = e.target.closest('#app button,#app .tile'); held = false; if (!b) return; ht = setTimeout(() => { held = true; slv(b.textContent.trim().slice(0, 40)); }, 650); });
['pointerup', 'pointercancel'].forEach(n => document.addEventListener(n, () => { clearTimeout(ht); setTimeout(() => held = false, 0); }));
document.addEventListener('pointermove', e => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 4) clearTimeout(ht); });
document.addEventListener('change', e => {
  if (e.target.id === 'photo' && e.target.files[0]) {
    readForm(); const r = new FileReader();
    r.onload = () => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'), s = 360, m = Math.min(im.width, im.height); c.width = c.height = s; c.getContext('2d').drawImage(im, (im.width - m) / 2, (im.height - m) / 3, m, m, 0, 0, s, s); F.photo = c.toDataURL('image/jpeg', .8); const mm = maps[0]; const cam = mm && [mm.getCenter(), mm.getZoom()]; render(); if (cam && maps[0]) maps[0].jumpTo({ center: cam[0], zoom: cam[1] }); }; im.src = r.result; };
    r.readAsDataURL(e.target.files[0]);
  }
  if (e.target.id === 'nr') { const w = $('#nuntilw'); if (w) w.style.display = e.target.value === 'subco' ? 'block' : 'none'; }
});

// ================= start =================
const screen = html => { $('#app').innerHTML = `<div class="center">${html}</div>`; };
async function start() {
  try { $('#sprite').innerHTML = await (await fetch('/sprite.svg')).text(); } catch (e) {}
  const join = (location.hash.match(/join=([a-z0-9]+)/) || [])[1];
  let st; try { st = await api('GET', '/status'); } catch (e) { screen(`<h1>Chưa có mạng</h1><button class="btn pri" onclick="location.reload()">Thử lại</button>`); return; }
  if (st.setup) {
    screen(`${ic('map-pin')}<h1>Cài đặt lần đầu</h1><div style="color:var(--sub)">Người đầu tiên sẽ là trưởng lão quản lý app.</div>
    <div class="grp" style="margin:0">Tên hội thánh</div><input class="field" id="sc" placeholder="Ví dụ: NNKH Hà Đông">
    <div class="grp" style="margin:0">Tên của anh</div><input class="field" id="sn" placeholder="Họ và tên">
    <div class="grp" style="margin:0">Nhiệm vụ</div><select class="field" id="sr"><option value="so">Giám thị công tác</option><option value="elder">Trưởng lão</option><option value="co">Giám thị vòng quanh</option></select>
    <div class="grp" style="margin:0">Mã cài đặt</div><input class="field" id="sk" placeholder="Mã đã đặt khi cài trên Cloudflare">
    <button class="btn pri" id="sgo">${ic('check')}Bắt đầu</button><div id="serr" style="color:var(--red)"></div>`);
    $('#sgo').onclick = async () => { try { await api('POST', '/setup', { congregation: $('#sc').value, name: $('#sn').value, role: $('#sr').value, code: $('#sk').value.trim() }); location.hash = ''; start(); } catch (e) { $('#serr').textContent = e.message; } };
    return;
  }
  if (join) {
    screen(`${ic('users')}<h1>Chào mừng</h1><div style="color:var(--sub)">Anh chị được mời vào app Tìm người Điếc${st.name ? ' của ' + esc(st.name) : ''}.</div><div class="grp" style="margin:0">Tên của anh chị</div><input class="field" id="jn" placeholder="Họ và tên"><button class="btn pri" id="jgo">${ic('check')}Vào app</button><div id="jerr" style="color:var(--red)"></div>`);
    $('#jgo').onclick = async () => { if (!$('#jn').value.trim()) { $('#jerr').textContent = 'Xin nhập tên'; return; } try { await api('POST', '/join', { token: join, name: $('#jn').value.trim() }); history.replaceState(null, '', '/'); start(); } catch (e) { $('#jerr').textContent = e.message; } };
    return;
  }
  try { await load(); }
  catch (e) {
    if (e.status === 423) { screen(`${ic('lock')}<h1>App đang tạm khóa</h1><div style="color:var(--sub)">Trưởng lão đã tạm khóa app. Dữ liệu vẫn an toàn. Xin liên hệ trưởng lão.</div>`); return; }
    screen(`${ic('lock')}<h1>Cần link mời</h1><div style="color:var(--sub)">Xin trưởng lão gửi cho anh chị một link mời để vào app.</div>`); return;
  }
  render(); flush();
}
start();
}
