// Tìm người Điếc — Cloudflare Worker: API + D1. Static files are served from /public.
import * as tg from './tg.js';
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, admin INTEGER DEFAULT 0, until TEXT, created TEXT, removed INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created TEXT)`,
  `CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY, role TEXT, admin INTEGER DEFAULT 0, until TEXT, created TEXT, created_by TEXT, used INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS territories(id INTEGER PRIMARY KEY AUTOINCREMENT, num TEXT, name TEXT, geom TEXT, status TEXT DEFAULT 'none', by_user TEXT, status_date TEXT, checked TEXT)`,
  `CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY, name TEXT, gender TEXT, deaf INTEGER, met INTEGER, birth INTEGER, age INTEGER, sign INTEGER, note TEXT, lat REAL, lng REAL, territory_id INTEGER, photo TEXT, with_id TEXT, no_visit INTEGER DEFAULT 0, invited INTEGER DEFAULT 0, created TEXT, created_by TEXT, deleted_at TEXT, demo INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS visits(id TEXT PRIMARY KEY, person_id TEXT, d TEXT, at TEXT, by_user TEXT, res TEXT)`,
  `CREATE TABLE IF NOT EXISTS links(hash TEXT PRIMARY KEY, kind TEXT, user_id TEXT, exp INTEGER)`,
  `CREATE TABLE IF NOT EXISTS tg_pending(tg_id TEXT PRIMARY KEY, hash TEXT, created TEXT)`,
  `CREATE TABLE IF NOT EXISTS thist(id TEXT PRIMARY KEY, territory_id INTEGER, num TEXT, user_id TEXT, user_name TEXT, by_name TEXT, start TEXT, end TEXT, result TEXT)`,
  `CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS log(at TEXT, who TEXT, what TEXT)`,
];
let ready = false;
async function init(db) {
  if (ready) return;
  await db.batch(SCHEMA.map(s => db.prepare(s)));
  // columns added after the first release; older copies get them on the next request
  const cols = async t => new Set((await db.prepare(`PRAGMA table_info(${t})`).all()).results.map(c => c.name));
  const pc = await cols('people'), uc = await cols('users'), tc = await cols('territories'), sc = await cols('sessions');
  const add = async sql => { try { await db.prepare(sql).run(); return true; } catch (e) { if (!/duplicate column/i.test(e.message)) throw e; return false; } };
  if (!uc.has('tg_id')) await add(`ALTER TABLE users ADD COLUMN tg_id TEXT`);
  if (!pc.has('by_id')) {
    await add(`ALTER TABLE people ADD COLUMN by_id TEXT`);
    await db.prepare(`UPDATE people SET by_id=(SELECT id FROM users u WHERE u.name=people.created_by AND u.removed=0 LIMIT 1) WHERE by_id IS NULL`).run();
  }
  if (!uc.has('lang')) await add(`ALTER TABLE users ADD COLUMN lang TEXT`);
  if (!sc.has('kind')) await add(`ALTER TABLE sessions ADD COLUMN kind TEXT`);
  if (!tc.has('last_done')) { await add(`ALTER TABLE territories ADD COLUMN last_done TEXT`); await db.prepare(`UPDATE territories SET last_done=status_date WHERE status='done' AND last_done IS NULL`).run(); }
  if (!tc.has('given_by')) await add(`ALTER TABLE territories ADD COLUMN given_by TEXT`);
  if (!tc.has('by_id')) {
    await add(`ALTER TABLE territories ADD COLUMN by_id TEXT`);
    await db.prepare(`UPDATE territories SET by_id=(SELECT id FROM users u WHERE u.name=territories.by_user AND u.removed=0 LIMIT 1) WHERE by_user IS NOT NULL AND by_id IS NULL`).run();
  }
  ready = true;
}

// Roles. Admin rights (users, trash, erase, lock) are a separate flag given by the body of elders.
const ROLES = {
  pub: 'Công bố', group: 'Giám thị nhóm', terr: 'Tôi tớ khu vực', so: 'Giám thị công tác',
  elder: 'Trưởng lão', co: 'Giám thị vòng quanh', subco: 'Giám thị vòng quanh thay thế',
};
const can = {
  editTerr: u => u.admin || ['terr', 'so'].includes(u.role),
  assign: u => u.admin || ['terr', 'so'].includes(u.role),
  confirm: u => u.admin || ['so', 'elder'].includes(u.role),
  lock: u => u.admin || ['so', 'elder'].includes(u.role),
  write: u => !['co', 'subco'].includes(u.role),
  all: u => u.admin || !['pub', 'group'].includes(u.role), // the others see everyone only if the body of elders turns it on
};

const CID = /^[a-z0-9]{12}$/;
const metres = (a, b) => { const k = Math.PI / 180, x = (b.lng - a.lng) * Math.cos((a.lat + b.lat) / 2 * k), y = b.lat - a.lat; return Math.sqrt(x * x + y * y) * k * 6371000; };
const now = () => new Date().toISOString();
const day = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10); // the date in Vietnam, not in London
const rid = (n = 12) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
const J = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const err = (status, msg) => J({ error: msg }, status);
const cookie = t => `tnd=${t}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`;

const tgCookie = t => `tndp=${t}; Path=/api/photo; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=604800`;
async function tgSession(db, userId, extra = []) {
  const tok = rid(24);
  await db.batch([...extra,
    db.prepare(`DELETE FROM sessions WHERE kind='tg' AND user_id=? AND created<?`).bind(userId, new Date(Date.now() - 7 * 864e5).toISOString()),
    db.prepare(`INSERT INTO sessions(hash,user_id,created,kind) VALUES(?,?,?,'tg')`).bind(await sha(tok), userId, now()),
  ]);
  return J({ ok: true, token: tok }, 200, { 'set-cookie': tgCookie(tok) });
}
async function me(req, db) {
  // Inside Telegram the app sends its token itself. The extra cookie there is for photos only, so it never allows a change.
  const m = (req.headers.get('authorization') || '').match(/^Bearer ([a-z0-9]+)$/) || (req.headers.get('cookie') || '').match(/(?:^|;\s*)tnd=([a-z0-9]+)/)
    || (req.method === 'GET' && (req.headers.get('cookie') || '').match(/(?:^|;\s*)tndp=([a-z0-9]+)/));
  if (!m) return null;
  const u = await db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND u.removed=0 AND (s.kind IS NULL OR s.created>?)`).bind(await sha(m[1]), new Date(Date.now() - 7 * 864e5).toISOString()).first();
  if (!u) return null;
  if (u.until && u.until < day()) return null; // substitute CO after the visit week
  return u;
}
async function setting(db, k, d = null) {
  const r = await db.prepare(`SELECT v FROM settings WHERE k=?`).bind(k).first();
  return r ? JSON.parse(r.v) : d;
}
const setSetting = (db, k, v) => db.prepare(`INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(k, JSON.stringify(v)).run();

// point-in-polygon for territory assignment (GeoJSON Polygon / MultiPolygon)
function inRing(x, y, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function inGeom(lng, lat, g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.some(p => inRing(lng, lat, p[0]) && !p.slice(1).some(h => inRing(lng, lat, h)));
}
async function territoryFor(db, lng, lat) {
  const { results } = await db.prepare(`SELECT id, geom FROM territories`).all();
  for (const t of results) if (inGeom(lng, lat, JSON.parse(t.geom))) return t.id;
  return null;
}
async function reassignAll(db) {
  const { results: ts } = await db.prepare(`SELECT id, geom FROM territories`).all();
  const geoms = ts.map(t => [t.id, JSON.parse(t.geom)]);
  const { results: ps } = await db.prepare(`SELECT id, lat, lng FROM people`).all();
  const stmts = ps.map(p => {
    const hit = geoms.find(([, g]) => inGeom(p.lng, p.lat, g));
    return db.prepare(`UPDATE people SET territory_id=? WHERE id=?`).bind(hit ? hit[0] : null, p.id);
  });
  for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
}

const PFIELDS = ['name', 'gender', 'deaf', 'met', 'birth', 'age', 'sign', 'note', 'lat', 'lng', 'photo', 'with_id', 'no_visit', 'invited', 'demo'];
function cleanPerson(b) {
  const o = {};
  for (const k of PFIELDS) if (k in b) o[k] = b[k];
  if (o.name != null) o.name = String(o.name).slice(0, 80);
  if (o.note != null) o.note = String(o.note).slice(0, 2000);
  if (o.photo != null && !/^data:image\/(jpeg|png|webp);base64,/.test(o.photo)) delete o.photo;
  if (o.photo && o.photo.length > 300000) delete o.photo;
  for (const k of ['lat', 'lng']) if (k in o) o[k] = Number(o[k]);
  for (const k of ['deaf', 'met', 'no_visit', 'invited', 'demo']) if (k in o) o[k] = o[k] ? 1 : 0;
  for (const k of ['birth', 'age', 'sign']) if (k in o) o[k] = o[k] === '' || o[k] == null ? null : Math.round(Number(o[k]));
  return o;
}

async function backup(db) {
  await setSetting(db, 'lastBackup', day());
  const out = {};
  for (const t of ['users', 'territories', 'people', 'visits', 'thist', 'settings']) out[t] = (await db.prepare(`SELECT * FROM ${t}`).all()).results;
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="sao-luu-${day()}.json"` } });
}

async function api(req, env, url, ctx) {
  const db = env.DB;
  await init(db);
  const p = url.pathname.replace(/^\/api/, '');
  const M = req.method;
  if (p === '/tg/hook' && M === 'POST') return new Response('', { status: await tg.hook(req, env, db) });
  const body = M === 'GET' ? {} : await req.json().catch(() => ({}));

  // ----- first-time setup -----
  // An invite left unused for a week stops working.
  const fresh = () => new Date(Date.now() - 7 * 864e5).toISOString();
  const count = (await db.prepare(`SELECT COUNT(*) n FROM users`).first()).n;
  if (p === '/status') return J({ setup: count === 0, tg: await tg.ensure(env, db, url.origin) });
  // ----- opened inside Telegram: Telegram's signed data says who this is -----
  const who = 'initData' in body ? await tg.verify(env, body.initData) : null;
  if ('initData' in body && !who) return err(401, 'Telegram chưa xác nhận được. Xin đóng app rồi mở lại.');
  const owner = who && await db.prepare(`SELECT * FROM users WHERE tg_id=? AND removed=0`).bind(who.id).first();
  const lang = ['vi', 'en', 'ko', 'ja'].includes(body.lang) ? body.lang : 'vi';
  if (p === '/tg/login' && M === 'POST') {
    if (!who) return err(400, 'Thiếu dữ liệu');
    if (count === 0) return J({ setup: true, name: who.name });
    if (owner) return owner.until && owner.until < day() ? err(403, 'Quyền dùng app đã hết hạn') : tgSession(db, owner.id, [db.prepare(`UPDATE users SET lang=? WHERE id=?`).bind(lang, owner.id)]);
    const inv = await db.prepare(`SELECT i.role FROM tg_pending t JOIN invites i ON i.hash=t.hash WHERE t.tg_id=? AND i.used=0 AND i.created>?`).bind(who.id, fresh()).first();
    return J({ join: !!inv, name: who.name, congregation: inv ? await setting(db, 'congregation', '') : '' });
  }
  if (owner && ['/join', '/setup'].includes(p)) return tgSession(db, owner.id);
  if (p === '/setup' && M === 'POST') {
    if (count > 0) return err(409, 'Đã cài đặt rồi');
    const want = String(env.SETUP_CODE || '').trim();
    if (!want) return err(403, 'Chưa đặt mã cài đặt trên Cloudflare');
    if (String(body.code || '').trim() !== want) return err(403, 'Mã cài đặt không đúng');
    const id = rid(), tok = rid(24);
    await db.batch([
      db.prepare(`INSERT INTO users(id,name,role,admin,created) VALUES(?,?,?,1,?)`).bind(id, String(body.name || 'Trưởng lão').slice(0, 60), ['so', 'elder'].includes(body.role) ? body.role : 'so', now()),
      ...(who ? [db.prepare(`UPDATE users SET tg_id=?, lang=? WHERE id=?`).bind(who.id, lang, id)] : [db.prepare(`INSERT INTO sessions(hash,user_id,created) VALUES(?,?,?)`).bind(await sha(tok), id, now())]),
      db.prepare(`INSERT INTO settings(k,v) VALUES('congregation',?)`).bind(JSON.stringify(String(body.congregation || '').slice(0, 80))),
    ]);
    return who ? tgSession(db, id) : J({ ok: true }, 200, { 'set-cookie': cookie(tok) });
  }
  // ----- join with an invite link -----
  if (p === '/join' && M === 'POST') {
    const pend = who && !body.token ? await db.prepare(`SELECT hash FROM tg_pending WHERE tg_id=?`).bind(who.id).first() : null;
    const hash = pend ? pend.hash : await sha(String(body.token || ''));
    const inv = await db.prepare(`UPDATE invites SET used=1 WHERE hash=? AND used=0 AND created>? RETURNING *`).bind(hash, fresh()).first();
    if (!inv) return err(404, 'Link mời đã dùng hoặc không đúng');
    const id = rid(), tok = rid(24);
    const add = db.prepare(`INSERT INTO users(id,name,role,admin,until,created,tg_id,lang) VALUES(?,?,?,?,?,?,?,?)`).bind(id, String(body.name || '').slice(0, 60) || 'Người dùng', inv.role, inv.admin, inv.until, now(), who ? who.id : null, lang);
    if (who) return tgSession(db, id, [add, db.prepare(`DELETE FROM tg_pending WHERE tg_id=?`).bind(who.id)]);
    await db.batch([add, db.prepare(`INSERT INTO sessions(hash,user_id,created) VALUES(?,?,?)`).bind(await sha(tok), id, now())]);
    return J({ ok: true }, 200, { 'set-cookie': cookie(tok) });
  }
  // ----- backup file, opened in the browser from inside Telegram with a link that works once -----
  if (p === '/backup' && url.searchParams.get('k')) {
    const l = await db.prepare(`DELETE FROM links WHERE hash=? AND kind='backup' RETURNING user_id, exp`).bind(await sha(url.searchParams.get('k'))).first();
    const a = l && l.exp > Date.now() && await db.prepare(`SELECT * FROM users WHERE id=? AND removed=0 AND admin=1`).bind(l.user_id).first();
    return a ? backup(db) : err(403, 'Link này đã dùng hoặc không đúng');
  }

  const u = await me(req, db);
  if (!u) return err(401, 'Chưa đăng nhập');
  const locked = await setting(db, 'locked', false);
  if (locked && !can.lock(u)) return err(423, 'App đang tạm khóa');
  if (M !== 'GET' && !can.write(u) && !/^\/(territories\/\d+\/act|tg\/link|logout)$/.test(p)) return err(403, 'Vai trò này chỉ được xem');

  if (p === '/logout' && M === 'POST') return J({ ok: true }, 200, { 'set-cookie': 'tnd=; Path=/; Max-Age=0' });

  const oneTime = async (kind, ms) => { const k = rid(24); await db.batch([db.prepare(`DELETE FROM links WHERE exp<?`).bind(Date.now()), db.prepare(`INSERT INTO links VALUES(?,?,?,?)`).bind(await sha(k), kind, u.id, Date.now() + ms)]); return k; };
  const botName = async () => (await setting(db, 'tg'))?.bot || null;
  if (p === '/tg/link' && M === 'POST') { const b = await botName(); return b && tg.token(env) ? J({ link: `https://t.me/${b}?start=l_${await oneTime('tg', 15 * 6e4)}` }) : err(400, 'Chưa có bot Telegram'); }
  if (p === '/tg/reset' && M === 'POST') { if (!u.admin) return err(403, 'Chỉ trưởng lão'); const r = await tg.ensure(env, db, url.origin, true); return !r ? err(400, 'Chưa có bot Telegram') : r.error ? err(400, r.error) : J(r); }
  // ----- version, update, self-check -----
  const HOOK = /^https:\/\/api\.cloudflare\.com\/client\/v4\/workers\/builds\/deploy_hooks\/[\w-]+$/, hookUrl = String(env.UPDATE_HOOK || '').trim();
  if (p === '/version') {
    if (!u.admin) return err(403, 'Chỉ trưởng lão');
    const mine = await env.ASSETS.fetch(new Request(url.origin + '/version.json')).then(r => r.json()).catch(() => ({ v: 0 }));
    const last = await fetch(env.UPDATE_RAW || 'https://raw.githubusercontent.com/vangquan/tim-nguoi-diec/stable/public/version.json', { signal: AbortSignal.timeout(8000), cf: { cacheTtl: 300 } }).then(r => r.ok ? r.json() : null).catch(() => null);
    return J({ v: mine.v, date: mine.date, last: last && { v: last.v, date: last.date, notes: last.notes }, hook: HOOK.test(hookUrl) });
  }
  if (p === '/update' && M === 'POST') {
    if (!u.admin) return err(403, 'Chỉ trưởng lão');
    if (!HOOK.test(hookUrl)) return err(400, 'Chưa có UPDATE_HOOK');
    const r = await fetch(env.UPDATE_TEST || hookUrl, { method: 'POST' }).catch(() => null);
    if (!r || !r.ok) return err(502, 'Cloudflare chưa nhận lệnh cập nhật. Xin thử lại sau.');
    await db.prepare(`INSERT INTO log VALUES(?,?,?)`).bind(now(), u.name, 'Cập nhật app').run();
    return J({ ok: true });
  }
  if (p === '/check') {
    if (!u.admin) return err(403, 'Chỉ trưởng lão');
    let data = 'ok'; try { await setSetting(db, 'probe', now()); if (!await setting(db, 'probe')) data = 'bad'; } catch (e) { data = 'bad'; }
    const n = await db.prepare(`SELECT (SELECT COUNT(*) FROM users WHERE removed=0 AND admin=1) admins, (SELECT COUNT(*) FROM people WHERE deleted_at IS NULL) people, (SELECT COUNT(*) FROM territories) terr`).first();
    return J({ data, ...n, bot: await tg.check(env, db, url.origin), backup: await setting(db, 'lastBackup', null) });
  }
  if (p === '/backup-link' && M === 'POST') { if (!u.admin) return err(403, 'Chỉ trưởng lão'); return J({ link: `${url.origin}/api/backup?k=${await oneTime('backup', 2 * 6e4)}` }); }

  // Who sees which saved person: everyone, or only those in a territory this user holds and those this user saved.
  const boss = can.all(u), openAll = boss || !!await setting(db, 'openPeople', false);
  const heldIds = openAll ? null : new Set((await db.prepare(`SELECT id FROM territories WHERE status='going' AND by_id=?`).bind(u.id).all()).results.map(t => t.id));
  const sees = x => openAll || x.by_id === u.id || heldIds.has(x.territory_id);

  // ----- everything the app needs in one call -----
  if (p === '/state') {
    const [ts, ps, vs, us, hs] = await Promise.all([
      db.prepare(`SELECT * FROM territories ORDER BY num`).all(),
      db.prepare(`SELECT id,name,gender,deaf,met,birth,age,sign,note,lat,lng,territory_id,with_id,no_visit,invited,created,created_by,by_id,deleted_at,demo, photo IS NOT NULL AS has_photo FROM people`).all(),
      db.prepare(`SELECT * FROM visits ORDER BY at DESC`).all(),
      db.prepare(`SELECT id,name,role,admin,until,removed,tg_id FROM users`).all(),
      db.prepare(`SELECT * FROM thist ORDER BY start DESC, rowid DESC LIMIT 1000`).all(),
    ]);
    const people = ps.results.filter(x => (!x.deleted_at || u.admin) && sees(x)), shown = new Set(people.map(x => x.id));
    const count = {}; for (const x of ps.results) if (!x.deleted_at) count[x.territory_id] = (count[x.territory_id] || 0) + 1;
    const gv = await setting(db, 'gv', '0'), same = url.searchParams.get('g') === gv; // shapes unchanged since this phone last got them
    return J({
      gv, same,
      me: { id: u.id, name: u.name, role: u.role, roleName: ROLES[u.role], admin: !!u.admin, editTerr: can.editTerr(u), confirm: can.confirm(u), assign: can.assign(u), tg: !!u.tg_id, lock: can.lock(u), write: can.write(u), all: openAll },
      roles: ROLES,
      territories: ts.results.map(t => ({ ...t, geom: same ? undefined : JSON.parse(t.geom), n: count[t.id] || 0, ...(boss || t.status !== 'going' || t.by_id === u.id ? {} : { status_date: null, given_by: null }) })),
      people, visits: vs.results.filter(v => shown.has(v.person_id)), hist: boss ? hs.results : hs.results.filter(h => h.user_id === u.id),
      invites: u.admin ? (await db.prepare(`SELECT COUNT(*) n FROM invites WHERE used=0 AND created>?`).bind(fresh()).first()).n : 0,
      tg: tg.token(env) ? { bot: await botName() } : null,
      users: us.results.filter(x => !x.removed).map(x => ({ id: x.id, name: x.name, role: x.role, roleName: ROLES[x.role], admin: !!x.admin, until: x.until, tg: !!x.tg_id })),
      settings: { congregation: await setting(db, 'congregation', ''), campaign: await setting(db, 'campaign', null), remind: await setting(db, 'remind', true), openPeople: !!await setting(db, 'openPeople', false), locked, ...(same ? {} : { boundary: await setting(db, 'boundary', null), cuts: await setting(db, 'cuts', []), stops: await setting(db, 'stops', []), wards: await setting(db, 'wards', {}) }) },
    });
  }

  // ----- photos -----
  let m = p.match(/^\/photo\/([a-z0-9]+)$/);
  if (m) {
    const r = await db.prepare(`SELECT photo, by_id, territory_id, deleted_at FROM people WHERE id=?`).bind(m[1]).first();
    if (!r || !r.photo || !sees(r) || (r.deleted_at && !u.admin)) return new Response('', { status: 404 });
    const [, mime, b64] = r.photo.match(/^data:(image\/\w+);base64,(.*)$/);
    return new Response(Uint8Array.from(atob(b64), c => c.charCodeAt(0)), { headers: { 'content-type': mime, 'cache-control': 'private, max-age=3600' } });
  }

  // ----- people -----
  if (p === '/people' && M === 'POST') {
    const list = Array.isArray(body.batch) ? body.batch : [body];
    if (list.length > 300) return err(400, 'Quá nhiều');
    const { results: ts } = await db.prepare(`SELECT id, geom FROM territories`).all();
    const geoms = ts.map(t => [t.id, JSON.parse(t.geom)]);
    if (list.some(b => !(Math.abs(b?.lat) <= 90 && Math.abs(b?.lng) <= 180) || b.lat == null || b.lng == null)) return err(400, 'Chưa có vị trí');
    if (!openAll && !body.sure && !Array.isArray(body.batch)) { // someone this user may not see is saved right here: say so, without details
      const at = { lat: Number(body.lat), lng: Number(body.lng) };
      const { results } = await db.prepare(`SELECT p.id, p.lat, p.lng, p.by_id, p.territory_id, t.num, t.status, t.by_user FROM people p LEFT JOIN territories t ON t.id=p.territory_id WHERE p.deleted_at IS NULL AND p.lat BETWEEN ? AND ? AND p.lng BETWEEN ? AND ?`).bind(at.lat - .001, at.lat + .001, at.lng - .001, at.lng + .001).all();
      const hid = results.filter(x => x.id !== body.id && !sees(x)).map(x => [metres(at, x), x]).filter(x => x[0] < 60).sort((a, b) => a[0] - b[0])[0];
      if (hid) return J({ error: 'Có thể đã có người này', near: Math.round(hid[0]), num: hid[1].num || null, holder: hid[1].status === 'going' ? hid[1].by_user : null }, 409);
    }
    const out = [];
    const stmts = list.flatMap(b => {
      const o = cleanPerson(b);
      if (!u.admin) delete o.demo;
      const id = CID.test(b.id || '') ? b.id : rid(), hit = geoms.find(([, g]) => inGeom(o.lng, o.lat, g));
      out.push(id);
      const ins = db.prepare(`INSERT OR IGNORE INTO people(id,name,gender,deaf,met,birth,age,sign,note,lat,lng,territory_id,photo,with_id,demo,created,created_by,by_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(id, o.name || '', o.gender || null, o.deaf ?? 1, o.met ?? 1, o.birth ?? null, o.age ?? null, o.sign ?? null, o.note || '', o.lat, o.lng, hit ? hit[0] : null, o.photo || null, o.with_id || null, o.demo || 0, b.created && o.demo ? String(b.created) : now(), b.created_by && o.demo ? String(b.created_by).slice(0, 60) : u.name, u.id);
      const vs = o.demo && Array.isArray(b.visits) ? b.visits.slice(0, 10) : [];
      return [ins, ...(o.with_id ? [db.prepare(`UPDATE people SET with_id=? WHERE id=? AND with_id IS NULL`).bind(id, o.with_id)] : []), ...vs.map(v => db.prepare(`INSERT INTO visits VALUES(?,?,?,?,?,?)`).bind(rid(), id, String(v.d).slice(0, 10), String(v.d).slice(0, 10) + 'T' + String(9 + Math.floor(Math.random() * 11)).padStart(2, '0') + ':00:00Z', String(v.by || u.name).slice(0, 60), ['met', 'away', 'no'].includes(v.res) ? v.res : 'met'))];
    });
    for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
    return J({ ids: out });
  }
  m = p.match(/^\/people\/([a-z0-9]+)(\/\w+)?$/);
  if (m) {
    const [, id, sub] = m;
    const person = await db.prepare(`SELECT id, with_id, by_id, territory_id, created FROM people WHERE id=?`).bind(id).first();
    if (!person || !sees(person)) return err(404, 'Không tìm thấy');
    if (!sub && M === 'PUT') {
      const o = cleanPerson(body);
      if (!u.admin) delete o.demo;
      if (['lat', 'lng'].some(k => k in o && !Number.isFinite(o[k]))) return err(400, 'Chưa có vị trí');
      if ('lat' in o && 'lng' in o) o.territory_id = await territoryFor(db, o.lng, o.lat);
      const keys = Object.keys(o);
      if (keys.length) await db.prepare(`UPDATE people SET ${keys.map(k => k + '=?').join(',')} WHERE id=?`).bind(...keys.map(k => o[k]), id).run();
      if ('with_id' in o && o.with_id) await db.prepare(`UPDATE people SET with_id=? WHERE id=? AND with_id IS NULL`).bind(id, o.with_id).run();
      return J({ ok: true });
    }
    if (sub === '/visit' && M === 'POST') {
      const res = ['met', 'away', 'no'].includes(body.res) ? body.res : 'met';
      const vid = CID.test(body.id || '') ? body.id : rid();
      await db.batch([
        db.prepare(`INSERT OR IGNORE INTO visits VALUES(?,?,?,?,?,?)`).bind(vid, id, String(body.d || day()), now(), String(body.by || u.name).slice(0, 60), res),
        ...(res === 'no' ? [db.prepare(`UPDATE people SET no_visit=1 WHERE id=?`).bind(id)] : []),
      ]);
      return J({ id: vid });
    }
    if (sub === '/trash' && M === 'POST') { // others: only to undo what they just saved
      if (!u.admin && !(person.by_id === u.id && Date.now() - Date.parse(person.created) < 6e5)) return err(403, 'Chỉ trưởng lão'); await db.prepare(`UPDATE people SET deleted_at=? WHERE id=?`).bind(now(), id).run(); return J({ ok: true }); }
    if (sub === '/restore' && M === 'POST') { if (!u.admin) return err(403, 'Chỉ trưởng lão'); await db.prepare(`UPDATE people SET deleted_at=NULL WHERE id=?`).bind(id).run(); return J({ ok: true }); }
    if (sub === '/erase' && M === 'POST') {
      if (!u.admin) return err(403, 'Chỉ trưởng lão');
      await db.batch([
        db.prepare(`DELETE FROM visits WHERE person_id=?`).bind(id),
        db.prepare(`UPDATE people SET with_id=NULL WHERE with_id=?`).bind(id),
        db.prepare(`DELETE FROM people WHERE id=?`).bind(id),
        db.prepare(`INSERT INTO log VALUES(?,?,?)`).bind(now(), u.name, 'Xóa vĩnh viễn một người theo yêu cầu'),
      ]);
      return J({ ok: true });
    }
  }
  m = p.match(/^\/visits\/([a-z0-9]+)$/);
  if (m && M === 'DELETE') { // undo, right after saving; later only by an elder with admin rights
    const v = await db.prepare(`SELECT v.at, p.by_id, p.territory_id FROM visits v JOIN people p ON p.id=v.person_id WHERE v.id=?`).bind(m[1]).first();
    if (v && (!sees(v) || (!u.admin && Date.now() - Date.parse(v.at) > 6e5))) return err(403, 'Không được phép');
    await db.prepare(`DELETE FROM visits WHERE id=?`).bind(m[1]).run(); return J({ ok: true }); }
  if (p === '/demo' && M === 'DELETE') {
    if (!u.admin) return err(403, 'Chỉ trưởng lão');
    await db.batch([db.prepare(`DELETE FROM visits WHERE person_id IN (SELECT id FROM people WHERE demo=1)`), db.prepare(`DELETE FROM people WHERE demo=1`)]);
    return J({ ok: true });
  }

  // ----- territories -----
  if (p === '/territories' && M === 'PUT') { // replace all (after auto-split) or edit some
    if (!can.editTerr(u)) return err(403, 'Không có quyền sửa khu vực');
    const stmts = [];
    const ended = db.prepare(`UPDATE thist SET end=?, result='moved' WHERE end IS NULL AND territory_id NOT IN (SELECT id FROM territories)`).bind(day());
    if (body.replaceAll) stmts.push(db.prepare(`DELETE FROM territories`));
    for (const id of body.remove || []) stmts.push(db.prepare(`DELETE FROM territories WHERE id=?`).bind(id));
    for (const t of body.add || []) stmts.push(db.prepare(`INSERT INTO territories(num,name,geom,status) VALUES(?,?,?,?)`).bind(String(t.num), String(t.name || '').slice(0, 120), JSON.stringify(t.geom), t.status || 'none'));
    for (const t of body.update || []) stmts.push(db.prepare(`UPDATE territories SET num=COALESCE(?,num), name=COALESCE(?,name), geom=COALESCE(?,geom) WHERE id=?`).bind(t.num ?? null, t.name ?? null, t.geom ? JSON.stringify(t.geom) : null, t.id));
    if (body.wards) stmts.push(db.prepare(`INSERT INTO settings(k,v) VALUES('wards',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(JSON.stringify(body.wards)));
    if (body.stops) stmts.push(db.prepare(`INSERT INTO settings(k,v) VALUES('stops',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(JSON.stringify(body.stops)));
    if (body.cuts) stmts.push(db.prepare(`INSERT INTO settings(k,v) VALUES('cuts',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(JSON.stringify(body.cuts)));
    if (body.boundary) stmts.push(db.prepare(`INSERT INTO settings(k,v) VALUES('boundary',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(JSON.stringify(body.boundary)));
    if (body.replaceAll || body.remove?.length) stmts.push(ended);
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
    await setSetting(db, 'gv', rid(8));
    await reassignAll(db);
    return J({ ok: true });
  }
  m = p.match(/^\/territories\/(\d+)\/act$/);
  if (m && M === 'POST') {
    const t = await db.prepare(`SELECT * FROM territories WHERE id=?`).bind(m[1]).first();
    if (!t) return err(404, 'Không tìm thấy');
    const d = day(), a = body.a, boss = can.assign(u), holds = t.status === 'going' && (t.by_id ? t.by_id === u.id : t.by_user === u.name);
    const later = pr => ctx?.waitUntil ? ctx.waitUntil(pr) : pr;
    const tell = (id, k) => { if (id && id !== u.id) later(tg.notify(env, db, id, k, { n: t.num, u: u.name }, t.id)); };
    const set = (st, who, date, given = null) => db.prepare(`UPDATE territories SET status=?, by_user=?, by_id=?, status_date=?, given_by=? WHERE id=?`).bind(st, who?.name ?? null, who?.id ?? null, date, given, t.id);
    const close = r => db.prepare(`UPDATE thist SET end=?, result=? WHERE territory_id=? AND end IS NULL`).bind(d, r, t.id);
    const open = who => db.prepare(`INSERT INTO thist(id,territory_id,num,user_id,user_name,by_name,start) VALUES(?,?,?,?,?,?,?)`).bind(rid(), t.id, t.num, who.id, who.name, who.id === u.id ? null : u.name, d);
    const free = () => t.last_done ? set('done', null, t.last_done) : set('none', null, null); // back to what it was before
    if (a === 'take') {
      if (!['none', 'done'].includes(t.status)) return err(409, 'Khu vực này đã có người nhận');
      await db.batch([close('moved'), set('going', u, d), open(u)]);
    } else if (a === 'assign') {
      if (!boss) return err(403, 'Không được phép');
      if (!['none', 'done', 'going'].includes(t.status)) return err(409, 'Khu vực này đang chờ xác nhận hoặc không có người ở');
      const to = await db.prepare(`SELECT id, name FROM users WHERE id=? AND removed=0 AND (until IS NULL OR until>=?)`).bind(String(body.to || ''), d).first();
      if (!to) return err(404, 'Không tìm thấy người này');
      if (t.status === 'going' && t.by_id === to.id) return J({ ok: true });
      await db.batch([close('moved'), set('going', to, d, u.id), open(to)]);
      if (t.status === 'going') tell(t.by_id, 'taken');
      tell(to.id, 'assigned');
    } else if (a === 'return' && t.status === 'going' && (holds || boss)) {
      await db.batch([close('returned'), free()]);
      tell(t.by_id, 'taken'); tell(t.given_by, 'returned');
    } else if (a === 'done' && (holds || boss)) {
      const by = t.status === 'going' ? { id: t.by_id, name: t.by_user } : u;
      await db.batch([...(t.status === 'going' ? [] : [open(u)]), close('done'), set('done', by, d), db.prepare(`UPDATE territories SET last_done=? WHERE id=?`).bind(d, t.id)]);
      tell(t.given_by, 'done');
    } else if (a === 'empty' && (holds || boss)) {
      await db.batch([close('empty'), set('emptyPending', u, d)]);
      const { results } = await db.prepare(`SELECT * FROM users WHERE removed=0 AND tg_id IS NOT NULL`).all();
      for (const e of results) if (can.confirm(e)) tell(e.id, 'empty');
    } else if (a === 'confirm' && can.confirm(u) && t.status === 'emptyPending') await db.prepare(`UPDATE territories SET status='empty', checked=? WHERE id=?`).bind(d, t.id).run();
    else if (a === 'reject' && can.confirm(u) && t.status === 'emptyPending') await free().run();
    else if (a === 'restore' && body.prev && ['none', 'going', 'done', 'empty', 'emptyPending'].includes(body.prev.status)) { // the undo button
      const v = body.prev, who = v.by_id ? await db.prepare(`SELECT id, name FROM users WHERE id=? AND removed=0`).bind(String(v.by_id)).first() : null;
      if (!(boss || can.confirm(u) || (v.status === 'none' || v.status === 'done' ? holds : v.status === 'going' && who?.id === u.id && ['none', 'done'].includes(t.status)))) return err(403, 'Không được phép');
      await db.batch([
        ...(t.status === 'going' ? [db.prepare(`DELETE FROM thist WHERE territory_id=? AND end IS NULL`).bind(t.id)] : []),
        ...(v.status === 'going' ? [db.prepare(`UPDATE thist SET end=NULL, result=NULL WHERE id=(SELECT id FROM thist WHERE territory_id=? AND end IS NOT NULL ORDER BY rowid DESC LIMIT 1)`).bind(t.id)] : []),
        set(v.status, who, v.status_date ? String(v.status_date).slice(0, 10) : null, v.given_by ? String(v.given_by) : null),
      ]);
      if (t.status === 'going' && t.by_id !== who?.id) tell(t.by_id, 'taken');
      if (v.status === 'going' && who) tell(who.id, 'assigned');
    } else return err(403, 'Không được phép');
    return J({ ok: true });
  }

  // ----- users and invites (admin) -----
  if (p === '/invites' && M === 'DELETE') { if (!u.admin) return err(403, 'Chỉ trưởng lão'); await db.prepare(`DELETE FROM invites WHERE used=0`).run(); return J({ ok: true }); }
  if (p === '/invites' && M === 'POST') {
    if (!u.admin) return err(403, 'Chỉ trưởng lão');
    const tok = rid(20), role = ROLES[body.role] ? body.role : 'pub';
    await db.prepare(`INSERT INTO invites VALUES(?,?,?,?,?,?,0)`).bind(await sha(tok), role, body.admin ? 1 : 0, role === 'subco' ? String(body.until || '').slice(0, 10) || null : null, now(), u.name).run();
    const b = tg.token(env) && await botName();
    return J({ link: b ? `https://t.me/${b}?start=i_${tok}` : `${url.origin}/#join=${tok}` });
  }
  m = p.match(/^\/users\/([a-z0-9]+)$/);
  if (m && (M === 'DELETE' || M === 'PUT')) {
    if (!u.admin) return err(403, 'Chỉ trưởng lão');
    if (m[1] === u.id && M === 'DELETE') return err(400, 'Không tự gỡ mình được');
    if (M === 'DELETE') {
      await db.batch([
        db.prepare(`UPDATE users SET removed=1, tg_id=NULL WHERE id=?`).bind(m[1]),
        db.prepare(`DELETE FROM sessions WHERE user_id=?`).bind(m[1]),
        db.prepare(`UPDATE thist SET end=?, result='returned' WHERE end IS NULL AND user_id=?`).bind(day(), m[1]),
        db.prepare(`UPDATE territories SET status=CASE WHEN last_done IS NULL THEN 'none' ELSE 'done' END, by_user=NULL, by_id=NULL, given_by=NULL, status_date=last_done WHERE status='going' AND by_id=?`).bind(m[1]),
      ]);
    } else {
      const role = ROLES[body.role] ? body.role : null, until = role === 'subco' ? String(body.until || '').slice(0, 10) || null : null;
      if (role === 'subco' && !until) return err(400, 'Xin chọn ngày hết quyền');
      if (m[1] === u.id && !body.admin) return err(400, 'Không tự bỏ quyền quản lý của mình được'); // so the app always keeps one
      if (!role) return err(400, 'Thiếu dữ liệu');
      await db.batch([db.prepare(`UPDATE users SET role=?, admin=?, until=? WHERE id=? AND removed=0`).bind(role, body.admin ? 1 : 0, until, m[1]), db.prepare(`INSERT INTO log VALUES(?,?,?)`).bind(now(), u.name, 'Đổi quyền người dùng ' + m[1])]);
    }
    return J({ ok: true });
  }

  // ----- settings -----
  if (p === '/settings' && M === 'PUT') {
    if ('locked' in body) { if (!can.lock(u)) return err(403, 'Chỉ trưởng lão'); await setSetting(db, 'locked', !!body.locked); }
    if ('campaign' in body) {
      if (!u.admin) return err(403, 'Chỉ trưởng lão');
      await setSetting(db, 'campaign', body.campaign ? { name: String(body.campaign.name || '').slice(0, 60), start: day() } : null);
      if (body.campaign) await db.prepare(`UPDATE people SET invited=0`).run();
    }
    if ('remind' in body) { if (!u.admin) return err(403, 'Chỉ trưởng lão'); await setSetting(db, 'remind', !!body.remind); }
    if ('openPeople' in body) { if (!u.admin) return err(403, 'Chỉ trưởng lão'); await setSetting(db, 'openPeople', !!body.openPeople); await db.prepare(`INSERT INTO log VALUES(?,?,?)`).bind(now(), u.name, body.openPeople ? 'Cho công bố thấy tất cả' : 'Giới hạn công bố').run(); }
    if ('congregation' in body) { if (!u.admin) return err(403, 'Chỉ trưởng lão'); await setSetting(db, 'congregation', String(body.congregation).slice(0, 80)); }
    return J({ ok: true });
  }
  if (p === '/backup') {
    if (!u.admin) return err(403, 'Chỉ trưởng lão');
    return backup(db);
  }
  return err(404, 'Không có');
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url, ctx); }
      catch (e) { return err(500, 'Lỗi máy chủ: ' + (e.message || e)); }
    }
    return env.ASSETS.fetch(req);
  },
};
