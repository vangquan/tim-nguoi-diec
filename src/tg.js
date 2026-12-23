// Telegram: sign-in inside the Mini App, the bot's few replies, and short notices.
// The bot never sends names, addresses or photos of Deaf people: only territory codes.
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = s => Uint8Array.from(s.match(/../g) || [], x => parseInt(x, 16));
const hkey = (raw, use) => crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, [use]);
const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

export const token = env => String(env.BOT_TOKEN || '').trim();
export async function call(env, method, body = {}) {
  const r = await fetch(`${env.TG_API || 'https://api.telegram.org'}/bot${token(env)}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(j.description || 'Telegram ' + r.status);
  return j.result;
}

// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
export async function verify(env, initData) {
  if (!token(env) || typeof initData !== 'string' || initData.length > 8000) return null;
  const q = new URLSearchParams(initData), hash = q.get('hash') || '';
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  q.delete('hash');
  const text = [...q].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = await crypto.subtle.sign('HMAC', await hkey(enc.encode('WebAppData'), 'sign'), enc.encode(token(env)));
  if (!await crypto.subtle.verify('HMAC', await hkey(secret, 'verify'), unhex(hash), enc.encode(text))) return null;
  if (Date.now() / 1000 - Number(q.get('auth_date') || 0) > 86400) return null;
  try { const u = JSON.parse(q.get('user')); return u && u.id && !u.is_bot ? { id: String(u.id), name: [u.first_name, u.last_name].filter(Boolean).join(' '), lang: u.language_code } : null; } catch (e) { return null; }
}

const TXT = {
  open: ['Mở app', 'Open the app', '앱 열기', 'アプリを開く'],
  hello: ['Bấm nút bên dưới để mở app.', 'Tap the button below to open the app.', '아래 버튼을 눌러 앱을 여세요.', '下のボタンを押してアプリを開いてください。'],
  invited: ['Chào mừng! Bấm nút bên dưới để vào app.', 'Welcome! Tap the button below to enter the app.', '환영합니다! 아래 버튼을 눌러 앱에 들어가세요.', 'ようこそ！下のボタンを押してアプリに入ってください。'],
  bad: ['Link này đã dùng hoặc không đúng. Xin trưởng lão gửi link mới.', 'This link was already used or is not valid. Please ask an elder for a new one.', '이미 사용했거나 올바르지 않은 링크입니다. 장로에게 새 링크를 요청하세요.', 'このリンクは使用済みか無効です。長老に新しいリンクを頼んでください。'],
  already: ['Anh chị đã có trong app rồi. Bấm nút bên dưới để mở.', 'You are already in the app. Tap the button below to open it.', '이미 앱에 등록되어 있습니다. 아래 버튼을 눌러 여세요.', 'すでに登録されています。下のボタンを押して開いてください。'],
  linked: ['Đã kết nối. Từ giờ chỉ cần dùng Telegram.', 'Connected. From now on you only need Telegram.', '연결되었습니다. 이제 텔레그램만 사용하면 됩니다.', '接続しました。これからは Telegram だけで使えます。'],
  assigned: ['Anh chị được giao khu vực {n}.', 'You have been assigned territory {n}.', '{n} 구역을 배정받았습니다.', '区域 {n} を割り当てられました。'],
  taken: ['Khu vực {n} không còn do anh chị giữ nữa.', 'Territory {n} is no longer assigned to you.', '{n} 구역은 더 이상 배정되어 있지 않습니다.', '区域 {n} の担当から外れました。'],
  done: ['{u} đã tìm hết khu vực {n}.', '{u} finished territory {n}.', '{u} 님이 {n} 구역을 마쳤습니다.', '{u}さんが区域 {n} を終えました。'],
  returned: ['{u} đã trả lại khu vực {n}.', '{u} returned territory {n}.', '{u} 님이 {n} 구역을 반납했습니다.', '{u}さんが区域 {n} を返しました。'],
  empty: ['{u} báo khu vực {n} không có người ở. Xin xác nhận.', '{u} reports that nobody lives in territory {n}. Please confirm.', '{u} 님이 {n} 구역에 사는 사람이 없다고 알렸습니다. 확인해 주세요.', '{u}さんから、区域 {n} には人が住んでいないと報告がありました。確認してください。'],
  openTerr: ['Mở khu vực {n}', 'Open territory {n}', '{n} 구역 열기', '区域 {n} を開く'],
  manage: ['Mở app để xác nhận', 'Open the app to confirm', '앱을 열어 확인하기', 'アプリを開いて確認'],
};
const li = l => Math.max(0, ['vi', 'en', 'ko', 'ja'].indexOf(String(l || 'vi').slice(0, 2)));
const say = (k, lang, v = {}) => Object.entries(v).reduce((s, [a, b]) => s.split('{' + a + '}').join(b), TXT[k][li(lang)]);

const conf = async db => { const r = await db.prepare(`SELECT v FROM settings WHERE k='tg'`).first(); return r ? JSON.parse(r.v) : null; };
export const hookSecret = env => sha('hook:' + token(env));

// Points the bot at this app. Runs by itself the first time the app is opened after BOT_TOKEN is set or changed.
export async function ensure(env, db, origin, force = false) {
  if (!token(env)) return null;
  const key = await sha('v1:' + token(env)), c = await conf(db);
  if (c && c.key === key && !force) return { bot: c.bot };
  try {
    const b = await call(env, 'getMe');
    await call(env, 'setWebhook', { url: origin + '/api/tg/hook', secret_token: await hookSecret(env), allowed_updates: ['message'] });
    await call(env, 'setChatMenuButton', { menu_button: { type: 'web_app', text: 'Mở app', web_app: { url: origin + '/' } } });
    await db.prepare(`INSERT INTO settings(k,v) VALUES('tg',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(JSON.stringify({ key, bot: b.username, origin })).run();
    return { bot: b.username };
  } catch (e) { return { error: /unauthorized|not found/i.test(e.message) ? 'Mã bot (BOT_TOKEN) không đúng' : 'Chưa kết nối được với Telegram' }; }
}

const send = (env, chat, text, label, url) => call(env, 'sendMessage', { chat_id: chat, text, ...(url ? { reply_markup: { inline_keyboard: [[{ text: label, web_app: { url } }]] } } : {}) });

// One short notice to one person. Never fails the action that caused it.
export async function notify(env, db, userId, key, v = {}, terr = null) {
  try {
    if (!token(env) || !userId) return;
    const u = await db.prepare(`SELECT tg_id, lang FROM users WHERE id=? AND removed=0`).bind(userId).first(), c = await conf(db);
    if (!u?.tg_id || !c) return;
    await send(env, u.tg_id, say(key, u.lang, v), key === 'empty' ? say('manage', u.lang) : terr ? say('openTerr', u.lang, v) : say('open', u.lang), c.origin + (key === 'empty' ? '/?go=admin' : terr ? '/?t=' + terr : '/'));
  } catch (e) { console.log('notify', key, e.message); }
}

export async function hook(req, env, db) {
  if (!token(env) || req.headers.get('x-telegram-bot-api-secret-token') !== await hookSecret(env)) return 403;
  const up = await req.json().catch(() => ({})), m = up.message, c = await conf(db);
  if (!m || !c || m.chat?.type !== 'private' || !m.from || m.from.is_bot) return 200;
  const id = String(m.from.id), lang = m.from.language_code, home = c.origin + '/';
  const reply = k => send(env, m.chat.id, say(k, lang), say('open', lang), k === 'bad' ? null : home).catch(e => console.log('reply', e.message));
  const [, kind, tok] = String(m.text || '').match(/^\/start ([il])_([a-z0-9]+)$/) || [];
  const mine = await db.prepare(`SELECT id FROM users WHERE tg_id=? AND removed=0`).bind(id).first();
  if (kind === 'i') {
    if (mine) return await reply('already'), 200;
    const inv = await db.prepare(`SELECT hash FROM invites WHERE hash=? AND used=0 AND created>?`).bind(await sha(tok), new Date(Date.now() - 7 * 864e5).toISOString()).first();
    if (!inv) return await reply('bad'), 200;
    await db.prepare(`INSERT INTO tg_pending(tg_id,hash,created) VALUES(?,?,?) ON CONFLICT(tg_id) DO UPDATE SET hash=excluded.hash, created=excluded.created`).bind(id, inv.hash, new Date().toISOString()).run();
    await reply('invited');
  } else if (kind === 'l') {
    const h = await sha(tok), l = await db.prepare(`DELETE FROM links WHERE hash=? AND kind='tg' RETURNING user_id, exp`).bind(h).first();
    if (!l || l.exp < Date.now()) return await reply('bad'), 200;
    await db.batch([
      db.prepare(`UPDATE users SET tg_id=NULL WHERE tg_id=?`).bind(id),
      db.prepare(`UPDATE users SET tg_id=? WHERE id=? AND removed=0`).bind(id, l.user_id),
    ]);
    await reply('linked');
  } else await reply('hello');
  return 200;
}

// For the "check the app" page: does the bot answer, and does it point at this app?
export async function check(env, db, origin) {
  if (!token(env)) return { state: 'none' };
  try {
    const b = await call(env, 'getMe'), h = await call(env, 'getWebhookInfo');
    if (h.url !== origin + '/api/tg/hook') return { state: 'unlinked', bot: b.username };
    if (h.last_error_date && Date.now() / 1000 - h.last_error_date < 3600 && h.pending_update_count > 0) return { state: 'late', bot: b.username };
    return { state: 'ok', bot: b.username };
  } catch (e) { return { state: /unauthorized|not found/i.test(e.message) ? 'badtoken' : 'noreply' }; }
}
