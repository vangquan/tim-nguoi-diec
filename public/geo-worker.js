// Heavy territory work runs here so the page never freezes.
// Streets, lanes and paths come from the map tiles, per ward as soon as the ward is chosen, and are kept for 30 days.
importScripts('/vendor/turf.min.js?v=1', '/vendor/vector-tile.js?v=1', '/geo.js', '/trace.js');
const DB = 'tnd-geo', ST = 'prep', KEEP = 30 * 864e5;
const db = () => new Promise((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const get = async k => { try { const d = await db(); return await new Promise(ok => { const q = d.transaction(ST).objectStore(ST).get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); } catch (e) { return null; } };
const put = async (k, v) => { try { const d = await db(); d.transaction(ST, 'readwrite').objectStore(ST).put(v, k); } catch (e) {} };
async function hash(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join(''); }

const mem = new Map();          // area key -> roads
let chain = Promise.resolve();  // one ward at a time
function roadsFor(key, geom, fresh, say) {
  if (!fresh && mem.has(key)) return Promise.resolve(mem.get(key));
  const job = chain.then(async () => {
    if (!fresh && mem.has(key)) return mem.get(key);
    const c = !fresh && await get('roads4:' + key);
    if (c && Date.now() - c.at < KEEP) { mem.set(key, c.r); return c.r; }
    const r = await Geo.roads(geom, say);
    mem.set(key, r); put('roads4:' + key, { at: Date.now(), r });
    return r;
  });
  chain = job.catch(() => {});
  return job;
}

let prep = null, areas = [], groups = null;
onmessage = async ({ data: { id, fn, args } }) => {
  const say = (m, p, v) => postMessage({ id, say: [m, p, v] });
  try {
    let result;
    if (fn === 'prefetch') {
      const [key, geom] = args;
      await roadsFor(key, geom, false, say);
      result = { key };
    } else if (fn === 'prepare') {
      const [list, boundary, fresh, wards] = args; // list: [{key, name, geom}] for the streets; wards: [{key, geom}] to group by
      areas = list;
      const pkey = 'prep6:' + await hash(JSON.stringify(boundary));
      const cached = !fresh && await get(pkey);
      if (cached && cached.prep && cached.prep.v === 5 && Date.now() - cached.at < KEEP) prep = cached.prep;
      else {
        const all = [];
        for (let i = 0; i < list.length; i++) {
          say('Đang tải đường của {n} ({a} trên {b})', 0.05 + 0.35 * i / list.length, { n: list[i].name, a: i + 1, b: list.length });
          all.push(await roadsFor(list[i].key, list[i].geom, fresh, () => {}));
        }
        prep = await Geo.prepare(boundary, say, Geo.mergeRoads(all));
        put(pkey, { at: Date.now(), prep });
      }
      // suggest a size per area from how many minutes of asking there are per km²: far-apart hamlets get longer outings
      const suggest = {};
      for (const a of (wards || list)) { const d = Geo.density(prep, a.geom); suggest[a.key] = d > 30 ? 'medium' : 'large'; }
      groups = wards || null;
      result = { cachedAt: prep === (cached && cached.prep) ? cached.at : null, min: prep.min, suggest };
    } else if (fn === 'stroke' || fn === 'toRoads' || fn === 'sides' || fn === 'warm') {
      result = await Geo[fn](...args);
    } else if (fn === 'faces') {
      result = await Geo.adminFaces(args[0]);
    } else if (fn === 'divide') {
      const [sizes] = args;                     // {areaKey or wardKey: size}
      if (groups) { result = Geo.divideWards(prep, groups, sizes); postMessage({ id, result }); return; }
      const feats = areas.map(a => [a.key, turf.feature(a.geom)]);
      const sizeAt = pt => { const hit = feats.find(([, f]) => turf.booleanPointInPolygon(pt, f)); return (hit && sizes[hit[0]]) || 'medium'; };
      result = Geo.divide(prep, sizeAt);
    } else throw new Error('?');
    postMessage({ id, result });
  } catch (e) { postMessage({ id, error: e.message || String(e) }); }
};
