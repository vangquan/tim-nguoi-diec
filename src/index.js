// Tìm người Điếc — Cloudflare Worker: API + D1. Static files are served from /public.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, admin INTEGER DEFAULT 0, until TEXT, created TEXT, removed INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created TEXT)`,
  `CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY, role TEXT, admin INTEGER DEFAULT 0, until TEXT, created TEXT, created_by TEXT, used INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS territories(id INTEGER PRIMARY KEY AUTOINCREMENT, num TEXT, name TEXT, geom TEXT, status TEXT DEFAULT 'none', by_user TEXT, status_date TEXT, checked TEXT)`,
  `CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY, name TEXT, gender TEXT, deaf INTEGER, met INTEGER, birth INTEGER, age INTEGER, sign INTEGER, note TEXT, lat REAL, lng REAL, territory_id INTEGER, photo TEXT, with_id TEXT, no_visit INTEGER DEFAULT 0, invited INTEGER DEFAULT 0, created TEXT, created_by TEXT, deleted_at TEXT, demo INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS visits(id TEXT PRIMARY KEY, person_id TEXT, d TEXT, at TEXT, by_user TEXT, res TEXT)`,
  `CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS log(at TEXT, who TEXT, what TEXT)`,
];
let ready = false;
async function init(db) {
  if (ready) return;
  await db.batch(SCHEMA.map(s => db.prepare(s)));
  ready = true;
}

// Roles. Admin rights (users, trash, erase, lock) are a separate flag given by the body of elders.
const ROLES = {
  pub: 'Công bố', group: 'Giám thị nhóm', terr: 'Tôi tớ khu vực', so: 'Giám thị công tác',
  elder: 'Trưởng lão', co: 'Giám thị vòng quanh', subco: 'Giám thị vòng quanh thay thế',
};
const can = {
  editTerr: u => u.admin || ['terr', 'so'].includes(u.role),
  confirm: u => u.admin || ['so', 'elder'].includes(u.role),
  lock: u => u.admin || ['so', 'elder'].includes(u.role),
  write: u => !['co', 'subco'].includes(u.role),
};

const now = () => new Date().toISOString();
const rid = (n = 12) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
const J = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const err = (status, msg) => J({ error: msg }, status);
const cookie = t => `tnd=${t}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`;

async function me(req, db) {
  const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)tnd=([a-z0-9]+)/);
  if (!m) return null;
  const u = await db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND u.removed=0`).bind(await sha(m[1])).first();
  if (!u) return null;
  if (u.until && u.until < now().slice(0, 10)) return null; // substitute CO after the visit week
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

async function api(req, env, url) {
  const db = env.DB;
  await init(db);
  const p = url.pathname.replace(/^\/api/, '');
  const M = req.method;
  const body = M === 'GET' ? {} : await req.json().catch(() => ({}));

  // ----- first-time setup -----
  const count = (await db.prepare(`SELECT COUNT(*) n FROM users`).first()).n;
  if (p === '/status') return J({ setup: count === 0, name: await setting(db, 'congregation', '') });
  if (p === '/setup' && M === 'POST') {
    if (count > 0) return err(409, 'Đã cài đặt rồi');
    const want = String(env.SETUP_CODE || '').trim();
    if (!want) return err(403, 'Chưa đặt mã cài đặt trên Cloudflare');
    if (String(body.code || '').trim() !== want) return err(403, 'Mã cài đặt không đúng');
    const id = rid(), tok = rid(24);
    await db.batch([
      db.prepare(`INSERT INTO users(id,name,role,admin,created) VALUES(?,?,?,1,?)`).bind(id, String(body.name || 'Trưởng lão').slice(0, 60), ['so', 'elder'].includes(body.role) ? body.role : 'so', now()),
      db.prepare(`INSERT INTO sessions VALUES(?,?,?)`).bind(await sha(tok), id, now()),
      db.prepare(`INSERT INTO settings(k,v) VALUES('congregation',?)`).bind(JSON.stringify(String(body.congregation || '').slice(0, 80))),
    ]);
    return J({ ok: true }, 200, { 'set-cookie': cookie(tok) });
  }
  // ----- join with an invite link -----
  if (p === '/join' && M === 'POST') {
    const inv = await db.prepare(`SELECT * FROM invites WHERE hash=? AND used=0`).bind(await sha(String(body.token || ''))).first();
    if (!inv) return err(404, 'Link mời đã dùng hoặc không đúng');
    const id = rid(), tok = rid(24);
    await db.batch([
      db.prepare(`INSERT INTO users(id,name,role,admin,until,created) VALUES(?,?,?,?,?,?)`).bind(id, String(body.name || '').slice(0, 60) || 'Người dùng', inv.role, inv.admin, inv.until, now()),
      db.prepare(`INSERT INTO sessions VALUES(?,?,?)`).bind(await sha(tok), id, now()),
      db.prepare(`UPDATE invites SET used=1 WHERE hash=?`).bind(inv.hash),
    ]);
    return J({ ok: true }, 200, { 'set-cookie': cookie(tok) });
  }

  const u = await me(req, db);
  if (!u) return err(401, 'Chưa đăng nhập');
  const locked = await setting(db, 'locked', false);
  if (locked && !can.lock(u)) return err(423, 'App đang tạm khóa');
  if (M !== 'GET' && !can.write(u) && !/^\/territories\/\d+\/act$/.test(p)) return err(403, 'Vai trò này chỉ được xem');

  if (p === '/logout' && M === 'POST') return J({ ok: true }, 200, { 'set-cookie': 'tnd=; Path=/; Max-Age=0' });

  // ----- everything the app needs in one call -----
  if (p === '/state') {
    const [ts, ps, vs, us] = await Promise.all([
      db.prepare(`SELECT * FROM territories ORDER BY num`).all(),
      db.prepare(`SELECT id,name,gender,deaf,met,birth,age,sign,note,lat,lng,territory_id,with_id,no_visit,invited,created,created_by,deleted_at,demo, photo IS NOT NULL AS has_photo FROM people`).all(),
      db.prepare(`SELECT * FROM visits ORDER BY at DESC`).all(),
      db.prepare(`SELECT id,name,role,admin,until,removed FROM users`).all(),
    ]);
    const people = ps.results.filter(x => !x.deleted_at || u.admin);
    return J({
      me: { id: u.id, name: u.name, role: u.role, roleName: ROLES[u.role], admin: !!u.admin, editTerr: can.editTerr(u), confirm: can.confirm(u), lock: can.lock(u), write: can.write(u) },
      roles: ROLES,
      territories: ts.results.map(t => ({ ...t, geom: JSON.parse(t.geom) })),
      people, visits: vs.results,
      users: us.results.filter(x => !x.removed).map(x => ({ id: x.id, name: x.name, role: x.role, roleName: ROLES[x.role], admin: !!x.admin, until: x.until })),
      settings: { congregation: await setting(db, 'congregation', ''), campaign: await setting(db, 'campaign', null), remind: await setting(db, 'remind', true), locked, boundary: await setting(db, 'boundary', null), cuts: await setting(db, 'cuts', []), stops: await setting(db, 'stops', []), wards: await setting(db, 'wards', {}) },
    });
  }

  // ----- photos -----
  let m = p.match(/^\/photo\/([a-z0-9]+)$/);
  if (m) {
    const r = await db.prepare(`SELECT photo FROM people WHERE id=?`).bind(m[1]).first();
    if (!r || !r.photo) return new Response('', { status: 404 });
    const [, mime, b64] = r.photo.match(/^data:(image\/\w+);base64,(.*)$/);
    return new Response(Uint8Array.from(atob(b64), c => c.charCodeAt(0)), { headers: { 'content-type': mime, 'cache-control': 'private, max-age=86400' } });
  }

  // ----- people -----
  if (p === '/people' && M === 'POST') {
    const list = Array.isArray(body.batch) ? body.batch : [body];
    if (list.length > 300) return err(400, 'Quá nhiều');
    const { results: ts } = await db.prepare(`SELECT id, geom FROM territories`).all();
    const geoms = ts.map(t => [t.id, JSON.parse(t.geom)]);
    const out = [];
    const stmts = list.flatMap(b => {
      const o = cleanPerson(b);
      const id = rid(), hit = geoms.find(([, g]) => inGeom(o.lng, o.lat, g));
      out.push(id);
      const ins = db.prepare(`INSERT INTO people(id,name,gender,deaf,met,birth,age,sign,note,lat,lng,territory_id,photo,with_id,demo,created,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(id, o.name || '', o.gender || null, o.deaf ?? 1, o.met ?? 1, o.birth ?? null, o.age ?? null, o.sign ?? null, o.note || '', o.lat, o.lng, hit ? hit[0] : null, o.photo || null, o.with_id || null, o.demo || 0, b.created && o.demo ? String(b.created) : now(), b.created_by && o.demo ? String(b.created_by).slice(0, 60) : u.name);
      const vs = o.demo && Array.isArray(b.visits) ? b.visits.slice(0, 10) : [];
      return [ins, ...vs.map(v => db.prepare(`INSERT INTO visits VALUES(?,?,?,?,?,?)`).bind(rid(), id, String(v.d).slice(0, 10), String(v.d).slice(0, 10) + 'T' + String(9 + Math.floor(Math.random() * 11)).padStart(2, '0') + ':00:00Z', String(v.by || u.name).slice(0, 60), ['met', 'away', 'no'].includes(v.res) ? v.res : 'met'))];
    });
    for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
    return J({ ids: out });
  }
  m = p.match(/^\/people\/([a-z0-9]+)(\/\w+)?$/);
  if (m) {
    const [, id, sub] = m;
    const person = await db.prepare(`SELECT id, with_id FROM people WHERE id=?`).bind(id).first();
    if (!person) return err(404, 'Không tìm thấy');
    if (!sub && M === 'PUT') {
      const o = cleanPerson(body);
      if ('lat' in o && 'lng' in o) o.territory_id = await territoryFor(db, o.lng, o.lat);
      const keys = Object.keys(o);
      if (keys.length) await db.prepare(`UPDATE people SET ${keys.map(k => k + '=?').join(',')} WHERE id=?`).bind(...keys.map(k => o[k]), id).run();
      if ('with_id' in o && o.with_id) await db.prepare(`UPDATE people SET with_id=? WHERE id=? AND with_id IS NULL`).bind(id, o.with_id).run();
      return J({ ok: true });
    }
    if (sub === '/visit' && M === 'POST') {
      const res = ['met', 'away', 'no'].includes(body.res) ? body.res : 'met';
      const vid = rid();
      await db.batch([
        db.prepare(`INSERT INTO visits VALUES(?,?,?,?,?,?)`).bind(vid, id, String(body.d || now().slice(0, 10)), now(), String(body.by || u.name).slice(0, 60), res),
        ...(res === 'no' ? [db.prepare(`UPDATE people SET no_visit=1 WHERE id=?`).bind(id)] : []),
      ]);
      return J({ id: vid });
    }
    if (sub === '/trash' && M === 'POST') { await db.prepare(`UPDATE people SET deleted_at=? WHERE id=?`).bind(now(), id).run(); return J({ ok: true }); }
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
  if (m && M === 'DELETE') { await db.prepare(`DELETE FROM visits WHERE id=?`).bind(m[1]).run(); return J({ ok: true }); }
  if (p === '/demo' && M === 'DELETE') {
    if (!u.admin) return err(403, 'Chỉ trưởng lão');
    await db.batch([db.prepare(`DELETE FROM visits WHERE person_id IN (SELECT id FROM people WHERE demo=1)`), db.prepare(`DELETE FROM people WHERE demo=1`)]);
    return J({ ok: true });
  }

  // ----- territories -----
  if (p === '/territories' && M === 'PUT') { // replace all (after auto-split) or edit some
    if (!can.editTerr(u)) return err(403, 'Không có quyền sửa khu vực');
    const stmts = [];
    if (body.replaceAll) stmts.push(db.prepare(`DELETE FROM territories`));
    for (const id of body.remove || []) stmts.push(db.prepare(`DELETE FROM territories WHERE id=?`).bind(id));
    for (const t of body.add || []) stmts.push(db.prepare(`INSERT INTO territories(num,name,geom,status) VALUES(?,?,?,?)`).bind(String(t.num), String(t.name || '').slice(0, 120), JSON.stringify(t.geom), t.status || 'none'));
    for (const t of body.update || []) stmts.push(db.prepare(`UPDATE territories SET num=COALESCE(?,num), name=COALESCE(?,name), geom=COALESCE(?,geom) WHERE id=?`).bind(t.num ?? null, t.name ?? null, t.geom ? JSON.stringify(t.geom) : null, t.id));
    if (body.wards) stmts.push(db.prepare(`INSERT INTO settings(k,v) VALUES('wards',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(JSON.stringify(body.wards)));
    if (body.stops) stmts.push(db.prepare(`INSERT INTO settings(k,v) VALUES('stops',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(JSON.stringify(body.stops)));
    if (body.cuts) stmts.push(db.prepare(`INSERT INTO settings(k,v) VALUES('cuts',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(JSON.stringify(body.cuts)));
    if (body.boundary) stmts.push(db.prepare(`INSERT INTO settings(k,v) VALUES('boundary',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(JSON.stringify(body.boundary)));
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
    await reassignAll(db);
    return J({ ok: true });
  }
  m = p.match(/^\/territories\/(\d+)\/act$/);
  if (m && M === 'POST') {
    const t = await db.prepare(`SELECT * FROM territories WHERE id=?`).bind(m[1]).first();
    if (!t) return err(404, 'Không tìm thấy');
    const d = now().slice(0, 10), a = body.a;
    const set = (st, by) => db.prepare(`UPDATE territories SET status=?, by_user=?, status_date=? WHERE id=?`).bind(st, by, st === 'none' ? null : d, t.id).run();
    if (a === 'take') await set('going', u.name);
    else if (a === 'return' && (t.by_user === u.name || can.editTerr(u))) await set('none', null);
    else if (a === 'done') await set('done', u.name);
    else if (a === 'empty') await set('emptyPending', u.name);
    else if (a === 'confirm' && can.confirm(u)) await db.prepare(`UPDATE territories SET status='empty', checked=? WHERE id=?`).bind(d, t.id).run();
    else if (a === 'reject' && can.confirm(u)) await set('none', null);
    else if (a === 'restore' && body.prev) await db.prepare(`UPDATE territories SET status=?, by_user=?, status_date=? WHERE id=?`).bind(body.prev.status, body.prev.by_user, body.prev.status_date, t.id).run();
    else return err(403, 'Không được phép');
    return J({ ok: true });
  }

  // ----- users and invites (admin) -----
  if (p === '/invites' && M === 'POST') {
    if (!u.admin) return err(403, 'Chỉ trưởng lão');
    const tok = rid(20), role = ROLES[body.role] ? body.role : 'pub';
    await db.prepare(`INSERT INTO invites VALUES(?,?,?,?,?,?,0)`).bind(await sha(tok), role, body.admin ? 1 : 0, role === 'subco' ? String(body.until || '').slice(0, 10) || null : null, now(), u.name).run();
    return J({ link: `${url.origin}/#join=${tok}` });
  }
  m = p.match(/^\/users\/([a-z0-9]+)$/);
  if (m && (M === 'DELETE' || M === 'PUT')) {
    if (!u.admin) return err(403, 'Chỉ trưởng lão');
    if (m[1] === u.id && M === 'DELETE') return err(400, 'Không tự gỡ mình được');
    if (M === 'DELETE') {
      const v = await db.prepare(`SELECT name FROM users WHERE id=?`).bind(m[1]).first();
      await db.batch([
        db.prepare(`UPDATE users SET removed=1 WHERE id=?`).bind(m[1]),
        db.prepare(`DELETE FROM sessions WHERE user_id=?`).bind(m[1]),
        db.prepare(`UPDATE territories SET status='none', by_user=NULL, status_date=NULL WHERE status='going' AND by_user=?`).bind(v?.name || ''),
      ]);
    } else {
      await db.prepare(`UPDATE users SET role=COALESCE(?,role), admin=COALESCE(?,admin) WHERE id=?`).bind(ROLES[body.role] ? body.role : null, body.admin == null ? null : body.admin ? 1 : 0, m[1]).run();
    }
    return J({ ok: true });
  }

  // ----- settings -----
  if (p === '/settings' && M === 'PUT') {
    if ('locked' in body) { if (!can.lock(u)) return err(403, 'Chỉ trưởng lão'); await setSetting(db, 'locked', !!body.locked); }
    if ('campaign' in body) {
      if (!u.admin) return err(403, 'Chỉ trưởng lão');
      await setSetting(db, 'campaign', body.campaign ? { name: String(body.campaign.name || '').slice(0, 60), start: now().slice(0, 10) } : null);
      if (body.campaign) await db.prepare(`UPDATE people SET invited=0`).run();
    }
    if ('remind' in body) { if (!u.admin) return err(403, 'Chỉ trưởng lão'); await setSetting(db, 'remind', !!body.remind); }
    if ('congregation' in body) { if (!u.admin) return err(403, 'Chỉ trưởng lão'); await setSetting(db, 'congregation', String(body.congregation).slice(0, 80)); }
    return J({ ok: true });
  }
  if (p === '/backup') {
    if (!u.admin) return err(403, 'Chỉ trưởng lão');
    const out = {};
    for (const t of ['users', 'territories', 'people', 'visits', 'settings']) out[t] = (await db.prepare(`SELECT * FROM ${t}`).all()).results;
    return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="sao-luu-${now().slice(0, 10)}.json"` } });
  }
  return err(404, 'Không có');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url); }
      catch (e) { return err(500, 'Lỗi máy chủ: ' + (e.message || e)); }
    }
    return env.ASSETS.fetch(req);
  },
};
