// Heavy territory work runs here so the page never freezes.
importScripts('/vendor/turf.min.js', '/vendor/osmtogeojson.js', '/geo.js');
let prep = null;
const DB = 'tnd-geo', ST = 'prep';
const db = () => new Promise((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const get = async k => { try { const d = await db(); return await new Promise(ok => { const q = d.transaction(ST).objectStore(ST).get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); } catch (e) { return null; } };
const put = async (k, v) => { try { const d = await db(); d.transaction(ST, 'readwrite').objectStore(ST).put(v, k); } catch (e) {} };
async function hash(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join(''); }

onmessage = async ({ data: { id, fn, args } }) => {
  const say = (m, p, v) => postMessage({ id, say: [m, p, v] });
  try {
    let result;
    if (fn === 'prepare') {
      const [boundary, fresh] = args;
      const key = await hash(JSON.stringify(boundary));
      const cached = !fresh && await get(key);
      if (cached && Date.now() - cached.at < 30 * 864e5) { prep = cached.prep; result = { cachedAt: cached.at, km: prep.km }; }
      else { prep = await Geo.prepare(boundary, say); put(key, { at: Date.now(), prep }); result = { cachedAt: null, km: prep.km }; }
    } else if (fn === 'divideAll') {
      result = {};
      for (const s of ['small', 'medium', 'large']) { say('Đang chia cỡ {n}', 0.3, { n: { small: 'Nhỏ', medium: 'Vừa', large: 'Lớn' }[s] }); result[s] = Geo.divide(prep, s); }
    } else throw new Error('?');
    postMessage({ id, result });
  } catch (e) { postMessage({ id, error: e.message || String(e) }); }
};
