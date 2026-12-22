// Tự chia khu vực theo đường phố (dữ liệu OpenStreetMap). Chạy trong trình duyệt; cần turf và vector-tile.
(function (root) {
  const T = root.turf;
  // ---- place search, outlines and neighbours: OpenStreetMap's Nominatim (fast; at most one request a second) ----
  const NOM = 'https://nominatim.openstreetmap.org/';
  // one request a second, as Nominatim asks; searches the person typed go first, background lookups wait
  const nq = []; let nTimer = null, nLast = 0;
  function nominatim(path, params, prio = 0) {
    return new Promise((ok, no) => { nq.push({ path, params, prio, ok, no }); nPump(); });
  }
  function nPump() {
    if (nTimer || !nq.length) return;
    nTimer = setTimeout(async () => {
      nTimer = null; nq.sort((a, b) => b.prio - a.prio); const j = nq.shift(); nLast = Date.now(); nPump();
      try {
        const qs = new URLSearchParams({ format: 'jsonv2', 'accept-language': 'vi', ...j.params });
        const r = await fetch(NOM + j.path + '?' + qs);
        if (!r.ok) throw new Error('Nominatim ' + r.status);
        j.ok(await r.json());
      } catch (e) { j.no(e); }
    }, Math.max(0, nLast + 1100 - Date.now()));
  }
  const isArea = e => e.osm_type === 'relation' && e.category === 'boundary' && e.type === 'administrative' && e.geojson && /Polygon/.test(e.geojson.type);
  const norm = x => (x || '').toLowerCase().normalize('NFC').replace(/^(phường|xã|đặc khu|thị trấn|quận|huyện|thị xã|thành phố|tỉnh)\s+/, '').trim();
  const parentOf = e => { const p = (e.display_name || '').split(',').map(s => s.trim()).filter(s => s && !/^\d+$/.test(s) && !/^(việt nam|vietnam)$/i.test(s)); return p.length > 1 ? p[p.length - 1] : ''; }; // the province
  const toArea = (e, term) => ({ id: String(e.osm_id), name: e.name || e.display_name.split(',')[0], level: +((e.extratags || {}).admin_level) || 0, parent: parentOf(e), geom: e.geojson, term, exact: !!term && norm(e.name) === norm(term), rank: e.importance || 0 });
  // search one or more names (separated by commas); onPart shows results as each name comes back
  async function searchAreas(text, onPart = () => {}) {
    const terms = text.split(/[,;\n]+/).map(x => x.trim()).filter(Boolean).slice(0, 15);
    const out = [];
    for (const term of terms) {
      const d = await nominatim('search', { q: term, countrycodes: 'vn', limit: 10, polygon_geojson: 1, extratags: 1, dedupe: 1 }, 2);
      const got = d.filter(e => isArea(e) && !out.some(o => o.id === String(e.osm_id))).map(e => toArea(e, term));
      out.push(...(got.some(h => h.exact) ? got.filter(h => h.exact) : got)); // exact names found: leave out the rest
      onPart(out.slice());
    }
    return out;
  }
  // outlines for areas by id
  async function lookup(ids) {
    const out = [];
    for (let i = 0; i < ids.length; i += 40) {
      const d = await nominatim('lookup', { osm_ids: ids.slice(i, i + 40).map(x => 'R' + x).join(','), polygon_geojson: 1, extratags: 1 }, 1);
      for (const e of d) if (isArea(e)) out.push(toArea(e, ''));
    }
    return out;
  }
  // which ward or commune is at this point (used to name an outline the map already shows)
  async function areaAt(pt, prio = 0) { // zoom 10 gives the ward or commune; closer in it can answer with a hamlet inside it
    for (const zoom of [10, 11]) {
      const e = await nominatim('reverse', { lat: pt[1].toFixed(6), lon: pt[0].toFixed(6), zoom, extratags: 1 }, prio), lv = e && +((e.extratags || {}).admin_level) || 0;
      if (e && e.osm_type === 'relation' && lv >= 5 && lv <= 8) return { id: String(e.osm_id), name: e.name || (e.display_name || '').split(',')[0], level: lv, parent: parentOf(e) };
    }
    return null;
  }

  // ---- ward and commune outlines straight from the map tiles: shown at once, named afterwards ----
  const AZ = 11, adminCache = new Map();
  async function adminTile(x, y) {
    const k = x + '/' + y; if (adminCache.has(k)) return adminCache.get(k);
    const job = (async () => {
      const url = await tileTemplate(); let buf = null;
      for (let i = 0; i < 3 && !buf; i++) { try { const r = await fetch(url.replace('{z}', AZ).replace('{x}', x).replace('{y}', y)); if (r.ok) buf = await r.arrayBuffer(); } catch (e) { await new Promise(ok => setTimeout(ok, 1000)); } }
      if (!buf) throw new Error('Không tải được bản đồ');
      const vt = new root.VectorTile(new root.Pbf(new Uint8Array(buf))), lines = [], places = [];
      const B = vt.layers.boundary, P = vt.layers.place, s = 1 << (TZ - AZ);
      // in level-14 tile units, the same grid the streets use
      if (B) for (let i = 0; i < B.length; i++) {
        const f = B.feature(i), p = f.properties; if (f.type !== 2 || +p.admin_level > 6 || p.maritime) continue;
        for (const ln of f.loadGeometry()) for (const l of clipLine(ln.map(q => [q.x, q.y]))) lines.push(l.map(q => [(x * TE + q[0]) * s, (y * TE + q[1]) * s]));
      }
      if (P) for (let i = 0; i < P.length; i++) {
        const f = P.feature(i), p = f.properties; if (!p.name || !/^(city|town|suburb|village|quarter)$/.test(p.class)) continue;
        const q = f.loadGeometry()[0][0]; if (q.x < 0 || q.y < 0 || q.x > TE || q.y > TE) continue;
        places.push({ name: p.name, cls: p.class, X: (x * TE + q.x) * s, Y: (y * TE + q.y) * s });
      }
      return { lines, places };
    })();
    adminCache.set(k, job); job.catch(() => adminCache.delete(k));
    return job;
  }
  // all outlines around the given boxes [[w,s,e,n], ...]
  async function adminFaces(boxes) {
    const keys = new Set();
    for (const b of boxes) for (let x = Math.floor(lon2x(b[0]) / 8); x <= Math.floor(lon2x(b[2]) / 8); x++) for (let y = Math.floor(lat2y(b[3]) / 8); y <= Math.floor(lat2y(b[1]) / 8); y++) keys.add(x + '/' + y);
    const tiles = await Promise.all([...keys].map(k => adminTile(...k.split('/').map(Number))));
    const nodes = new Map(), ways = [], places = []; let wid = 1;
    const id = (X, Y) => { const ix = Math.round(X / 4) * 4, iy = Math.round(Y / 4) * 4, k = ix * 134217728 + iy; if (!nodes.has(k)) nodes.set(k, { type: 'node', id: k, lon: X2lon(ix), lat: Y2lat(iy) }); return k; };
    for (const t of tiles) {
      for (const l of t.lines) { const ids = []; for (const q of l) { const k = id(q[0], q[1]); if (ids[ids.length - 1] !== k) ids.push(k); } if (ids.length > 1) ways.push({ type: 'way', id: wid++, nodes: ids, tags: {} }); }
      places.push(...t.places);
    }
    const faces = graphFaces({ elements: [...nodes.values(), ...ways] }, null, { any: true, tol: 12 });
    const rank = { city: 0, town: 1, suburb: 2, quarter: 3, village: 4 };
    return faces.filter(f => T.area(f) > 20000).map(f => {
      const inside = places.filter(p => T.booleanPointInPolygon([X2lon(p.X), Y2lat(p.Y)], f)).sort((a, b) => rank[a.cls] - rank[b.cls]);
      const pt = T.pointOnFeature(f).geometry.coordinates;
      return { key: pt[0].toFixed(4) + ',' + pt[1].toFixed(4), geom: f.geometry, pt, label: inside.length && rank[inside[0].cls] <= 3 ? inside[0].name : '' };
    });
  }

  // ---- streets: from OpenFreeMap's vector map tiles (the same fast server that draws the base map) ----
  const TZ = 14, TE = 4096;
  let tileUrl = null;
  async function tileTemplate() {
    if (tileUrl) return tileUrl;
    const r = await fetch('https://tiles.openfreemap.org/planet'); if (!r.ok) throw new Error('Tiles ' + r.status);
    tileUrl = (await r.json()).tiles[0]; return tileUrl;
  }
  const lon2x = l => (l + 180) / 360 * (1 << TZ), lat2y = a => (1 - Math.log(Math.tan(a * Math.PI / 180) + 1 / Math.cos(a * Math.PI / 180)) / Math.PI) / 2 * (1 << TZ);
  const W = TE * (1 << TZ); // world size in tile units
  const X2lon = X => X / W * 360 - 180, Y2lat = Y => Math.atan(Math.sinh(Math.PI * (1 - 2 * Y / W))) * 180 / Math.PI;
  function tagsOf(p) {
    const c = p.class || '', t = {};
    if (p.brunnel === 'bridge') t.bridge = 'yes'; if (p.brunnel === 'tunnel') t.tunnel = 'yes';
    if (new RegExp('^(' + MAJOR + ')$').test(c)) t.highway = c + (p.ramp ? '_link' : '');
    else if (c === 'minor') t.highway = 'residential';
    else if (c === 'service') { t.highway = 'service'; if (p.service) t.service = p.service; }
    else if (c === 'track') t.highway = 'track';
    else if (c === 'path') { const s = p.subclass || ''; if (s === 'pedestrian') t.highway = 'pedestrian'; else if (s === 'footway') t.highway = 'footway'; else if (/^(path|cycleway|bridleway)$/.test(s)) t.highway = 'path'; else return null; }
    else return null;
    return t;
  }
  // clip a polyline (tile units) to the tile square, so roads in the tile's margin are not counted twice
  function clipLine(pts) {
    const out = []; let cur = null;
    for (let i = 1; i < pts.length; i++) {
      let [x0, y0] = pts[i - 1], [x1, y1] = pts[i], t0 = 0, t1 = 1; const dx = x1 - x0, dy = y1 - y0; let ok = true;
      for (const [p, q] of [[-dx, x0], [dx, TE - x0], [-dy, y0], [dy, TE - y0]]) {
        if (p === 0) { if (q < 0) { ok = false; break; } continue; }
        const r = q / p; if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
      }
      if (!ok || t1 - t0 < 1e-9) { cur = null; continue; }
      const a = [x0 + t0 * dx, y0 + t0 * dy], b = [x0 + t1 * dx, y0 + t1 * dy];
      if (!cur || cur[cur.length - 1][0] !== a[0] || cur[cur.length - 1][1] !== a[1]) { cur = [a]; out.push(cur); }
      cur.push(b); if (t1 < 1) cur = null;
    }
    return out.filter(l => l.length > 1);
  }
  const tileMem = new Map(); // recent street tiles, so drawing again nearby is instant
  async function roads(geom, say = () => {}) {
    const b = T.bbox(T.feature(geom)), url = await tileTemplate();
    const x0 = Math.floor(lon2x(b[0])), x1 = Math.floor(lon2x(b[2])), y0 = Math.floor(lat2y(b[3])), y1 = Math.floor(lat2y(b[1]));
    const jobs = []; for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push([x, y]);
    const nodes = new Map(), ways = [], places = [];
    let done = 0;
    const one = async ([x, y]) => {
      const tu = url.replace('{z}', TZ).replace('{x}', x).replace('{y}', y);
      let buf = tileMem.get(tu) || null;
      for (let k = 0; k < 3 && !buf; k++) { try { const r = await fetch(tu); if (r.ok) buf = await r.arrayBuffer(); else if (r.status === 404 || r.status === 204) buf = new ArrayBuffer(0); } catch (e) { await new Promise(ok => setTimeout(ok, 1500 * (k + 1))); } }
      if (!buf) throw new Error('Không tải được bản đồ');
      tileMem.set(tu, buf); if (tileMem.size > 400) tileMem.delete(tileMem.keys().next().value);
      const vt = new root.VectorTile(new root.Pbf(new Uint8Array(buf))), tr = vt.layers.transportation, tn = vt.layers.transportation_name;
      const id = (X, Y) => { const ix = Math.round(X), iy = Math.round(Y), k = ix * 134217728 + iy; if (!nodes.has(k)) nodes.set(k, { type: 'node', id: k, lon: X2lon(ix), lat: Y2lat(iy) }); return k; };
      // street names: per segment, so they can be put on the matching street lines
      const nm = new Map();
      if (tn) for (let i = 0; i < tn.length; i++) {
        const f = tn.feature(i), name = f.properties.name; if (!name) continue;
        for (const ln of f.loadGeometry()) for (const l of clipLine(ln.map(p => [p.x, p.y]))) for (let j = 1; j < l.length; j++) {
          const a = id(x * TE + l[j - 1][0], y * TE + l[j - 1][1]), c = id(x * TE + l[j][0], y * TE + l[j][1]); nm.set(a < c ? a + ':' + c : c + ':' + a, name);
        }
      }
      let seq = 0; // way ids: unique per tile and the same every time, so wards that share a tile do not count it twice
      if (tr) for (let i = 0; i < tr.length; i++) {
        const f = tr.feature(i); if (f.type !== 2) continue;
        const tags = tagsOf(f.properties); if (!tags) continue;
        for (const ln of f.loadGeometry()) for (const l of clipLine(ln.map(p => [p.x, p.y]))) {
          const ids = []; for (const p of l) { const k = id(x * TE + p[0], y * TE + p[1]); if (ids[ids.length - 1] !== k) ids.push(k); }
          if (ids.length < 2) continue;
          const cnt = {}; for (let j = 1; j < ids.length; j++) { const s = nm.get(ids[j - 1] < ids[j] ? ids[j - 1] + ':' + ids[j] : ids[j] + ':' + ids[j - 1]); if (s) cnt[s] = (cnt[s] || 0) + 1; }
          const best = Object.entries(cnt).sort((p, q) => q[1] - p[1])[0];
          ways.push({ type: 'way', id: (x * 16384 + y) * 1048576 + (seq++), nodes: ids, tags: best ? { ...tags, name: best[0] } : tags });
        }
      }
      const lines = (layer, pick) => { const L = vt.layers[layer]; if (L) for (let i = 0; i < L.length; i++) { const f = L.feature(i), tags = f.type === 2 && pick(f.properties); if (!tags) continue; for (const ln of f.loadGeometry()) for (const l of clipLine(ln.map(p => [p.x, p.y]))) { const ids = []; for (const p of l) { const k = id(x * TE + p[0], y * TE + p[1]); if (ids[ids.length - 1] !== k) ids.push(k); } if (ids.length > 1) ways.push({ type: 'way', id: (x * 16384 + y) * 1048576 + (seq++), nodes: ids, tags }); } } };
      lines('waterway', p => p.class === 'river' && p.brunnel !== 'tunnel' ? { barrier: 'river' } : null);
      lines('transportation', p => p.class === 'rail' && !p.brunnel && !p.service ? { barrier: 'rail' } : null);
      const pl = vt.layers.place, rk = { village: 1, hamlet: 1, neighbourhood: 2, quarter: 3 };
      if (pl) for (let i = 0; i < pl.length; i++) { const f = pl.feature(i), p = f.properties, q = f.loadGeometry()[0][0]; if (!rk[p.class] || !p.name || q.x < 0 || q.y < 0 || q.x > TE || q.y > TE) continue; places.push([+X2lon(x * TE + q.x).toFixed(6), +Y2lat(y * TE + q.y).toFixed(6), p.name, rk[p.class]]); }
      done++; say('Đang tải đường · {a}/{b}', 0.05 + 0.35 * done / jobs.length, { a: done, b: jobs.length });
    };
    let next = 0; const workers = [];
    for (let k = 0; k < Math.min(6, jobs.length); k++) workers.push((async () => { while (next < jobs.length) await one(jobs[next++]); })());
    await Promise.all(workers);
    const usedN = new Set(); for (const w of ways) for (const n of w.nodes) usedN.add(n);
    const els = [...[...nodes.values()].filter(n => usedN.has(n.id)), ...ways];
    const majorRe = new RegExp('^(' + MAJOR + ')$');
    const majorWays = ways.filter(w => majorRe.test(w.tags.highway) || w.tags.barrier); const mn = new Set(); for (const w of majorWays) for (const n of w.nodes) mn.add(n);
    return { major: { elements: [...[...nodes.values()].filter(n => mn.has(n.id)), ...majorWays] }, minor: { elements: els }, places, v: 4 };
  }

  // ---- planar faces from OSM ways ----
  const MAJOR = 'motorway|trunk|primary|secondary|tertiary';
  const MINOR = 'unclassified|residential|living_street|pedestrian|service|track|footway|path';
  function bboxStr(g) { const b = T.bbox(g); return `${b[1]},${b[0]},${b[3]},${b[2]}`; }

  function graphFaces(data, clip, opt = {}) {
    const nodes = new Map(); const ways = [];
    for (const e of data.elements) {
      if (e.type === 'node') nodes.set(e.id, [e.lon, e.lat]);
      else if (e.type === 'way') {
        const t = e.tags || {};
        if (t.bridge && t.bridge !== 'no') continue;
        if (t.tunnel && t.tunnel !== 'no') continue;
        if (/_link$/.test(t.highway || '')) continue;
        if (!opt.any && !t.barrier && !roadFactor(t)) continue;
        ways.push(e);
      }
    }
    const adj = new Map(); const ename = new Map();
    const key = (a, b) => a < b ? a + ',' + b : b + ',' + a;
    const add = (a, b, nm) => {
      if (a === b || !nodes.has(a) || !nodes.has(b)) return;
      if (!adj.has(a)) adj.set(a, new Set()); if (!adj.has(b)) adj.set(b, new Set());
      adj.get(a).add(b); adj.get(b).add(a);
      if (nm && !ename.has(key(a, b))) ename.set(key(a, b), nm);
    };
    // ways that cross without sharing a node (a path over a street): add a node where they cross, so faces never overlap
    const segs = [];
    for (const w of ways) for (let i = 1; i < w.nodes.length; i++) if (nodes.has(w.nodes[i - 1]) && nodes.has(w.nodes[i]) && w.nodes[i - 1] !== w.nodes[i]) segs.push({ a: w.nodes[i - 1], b: w.nodes[i], nm: w.tags && w.tags.name, cut: [] });
    const GS = 0.002, cellsOf = new Map();
    segs.forEach((sg, k) => {
      const p = nodes.get(sg.a), q = nodes.get(sg.b);
      for (let x = Math.floor(Math.min(p[0], q[0]) / GS); x <= Math.floor(Math.max(p[0], q[0]) / GS); x++)
        for (let y = Math.floor(Math.min(p[1], q[1]) / GS); y <= Math.floor(Math.max(p[1], q[1]) / GS); y++) { const c = x + ':' + y; const l = cellsOf.get(c); if (l) l.push(k); else cellsOf.set(c, [k]); }
    });
    let nid = -1; const tried = new Set();
    // a lane that stops a metre short of the street it joins (map tiles drop some corner points): join it
    {
      const deg = new Map(); for (const sg of segs) { deg.set(sg.a, (deg.get(sg.a) || 0) + 1); deg.set(sg.b, (deg.get(sg.b) || 0) + 1); }
      const kx = Math.cos((nodes.get(segs[0] ? segs[0].a : 0) || [0, 21])[1] * Math.PI / 180), TOL = (opt.tol || 1.6) / 111320;
      const dist2 = (p, q) => ((p[0] - q[0]) * kx) ** 2 + (p[1] - q[1]) ** 2;
      const extra = [];
      for (const [nd, dg] of deg) {
        if (dg !== 1) continue;
        const p = nodes.get(nd), cx = Math.floor(p[0] / GS), cy = Math.floor(p[1] / GS);
        let best = null, bd = TOL * TOL;
        for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (const k of cellsOf.get(x + ':' + y) || []) {
          const sg = segs[k]; if (sg.a === nd || sg.b === nd) continue;
          const a = nodes.get(sg.a), b = nodes.get(sg.b), vx = (b[0] - a[0]) * kx, vy = b[1] - a[1], L2 = vx * vx + vy * vy;
          let u = L2 ? (((p[0] - a[0]) * kx) * vx + (p[1] - a[1]) * vy) / L2 : 0; u = Math.max(0, Math.min(1, u));
          const q = [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])], d = dist2(p, q);
          if (d < bd) { bd = d; best = { k, u }; }
        }
        if (!best) continue;
        const sg = segs[best.k];
        if (best.u < 0.02 || best.u > 0.98) extra.push({ a: nd, b: best.u < 0.5 ? sg.a : sg.b, cut: [] });
        else { const id = nid--; const a = nodes.get(sg.a), b = nodes.get(sg.b); nodes.set(id, [a[0] + best.u * (b[0] - a[0]), a[1] + best.u * (b[1] - a[1])]); sg.cut.push([best.u, id]); extra.push({ a: nd, b: id, cut: [] }); }
      }
      segs.push(...extra);
    }
    for (const l of cellsOf.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const s1 = segs[l[i]], s2 = segs[l[j]];
      if (s1.a === s2.a || s1.a === s2.b || s1.b === s2.a || s1.b === s2.b) continue;
      const pk = l[i] < l[j] ? l[i] + ':' + l[j] : l[j] + ':' + l[i]; if (tried.has(pk)) continue; tried.add(pk);
      const p = nodes.get(s1.a), q = nodes.get(s1.b), r = nodes.get(s2.a), t = nodes.get(s2.b);
      const d = (q[0] - p[0]) * (t[1] - r[1]) - (q[1] - p[1]) * (t[0] - r[0]); if (!d) continue;
      const u = ((r[0] - p[0]) * (t[1] - r[1]) - (r[1] - p[1]) * (t[0] - r[0])) / d, v = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d;
      if (u <= 1e-9 || u >= 1 - 1e-9 || v <= 1e-9 || v >= 1 - 1e-9) continue;
      const id = nid--; nodes.set(id, [p[0] + u * (q[0] - p[0]), p[1] + u * (q[1] - p[1])]);
      s1.cut.push([u, id]); s2.cut.push([v, id]);
    }
    for (const sg of segs) {
      const chain = [sg.a, ...sg.cut.sort((x, y) => x[0] - y[0]).map(c => c[1]), sg.b];
      for (let i = 1; i < chain.length; i++) add(chain[i - 1], chain[i], sg.nm);
    }
    // drop dead ends
    let stack = [...adj.keys()].filter(n => adj.get(n).size < 2);
    while (stack.length) {
      const n = stack.pop(); const s = adj.get(n); if (!s) continue;
      for (const m of s) { const t = adj.get(m); t.delete(n); if (t.size < 2) stack.push(m); }
      adj.delete(n);
    }
    const lat0 = clip ? T.centroid(clip).geometry.coordinates[1] : ((nodes.values().next().value || [0, 21])[1]); const kx = Math.cos(lat0 * Math.PI / 180);
    const ang = (a, b) => { const p = nodes.get(a), q = nodes.get(b); return Math.atan2(q[1] - p[1], (q[0] - p[0]) * kx); };
    const order = new Map();
    for (const [n, s] of adj) order.set(n, [...s].sort((x, y) => ang(n, x) - ang(n, y)));
    const seen = new Set(); const faces = [];
    for (const [u, list] of order) for (const v of list) {
      if (seen.has(u + '>' + v)) continue;
      const ring = [u]; const names = {}; let a = u, b = v, guard = 0, ok = true;
      while (guard++ < 20000) {
        seen.add(a + '>' + b); ring.push(b);
        const nm = ename.get(key(a, b)); if (nm) names[nm] = (names[nm] || 0) + 1;
        const lb = order.get(b); const i = lb.indexOf(a); const c = lb[(i - 1 + lb.length) % lb.length];
        a = b; b = c;
        if (a === u && b === v) break;
        if (guard === 20000) ok = false;
      }
      if (!ok || ring.length < 4) continue;
      const coords = ring.map(n => nodes.get(n));
      let s2 = 0; for (let i = 1; i < coords.length; i++) s2 += (coords[i][0] - coords[i - 1][0]) * (coords[i][1] + coords[i - 1][1]);
      faces.push({ coords, sign: Math.sign(s2), names });
    }
    const pos = faces.filter(f => f.sign > 0).length, neg = faces.length - pos;
    const keep = pos >= neg ? 1 : -1;
    return faces.filter(f => f.sign === keep).map(f => {
      const c = f.coords.slice(); if (keep > 0) c.reverse();
      return T.polygon([c], { names: f.names });
    });
  }

  // join pieces that come from the same street network: shared edges cancel out (fast); null if that fails
  function joinFaces(list) {
    const k = p => p[0] + ',' + p[1], E = new Map();
    for (const f of list) for (const ring of f.geometry.coordinates) for (let j = 1; j < ring.length; j++) {
      const a = k(ring[j - 1]), b = k(ring[j]); if (a === b) continue;
      const back = b + '>' + a;
      if (E.has(back)) E.delete(back); else E.set(a + '>' + b, [ring[j - 1], ring[j]]);
    }
    const from = new Map(); for (const [key, e] of E) { const a = key.split('>')[0]; (from.get(a) || from.set(a, []).get(a)).push(e); }
    const rings = [];
    while (from.size) {
      const [start, l0] = from.entries().next().value; const e0 = l0.pop(); if (!l0.length) from.delete(start);
      const ring = [e0[0], e0[1]]; let cur = k(e0[1]), guard = 0;
      while (cur !== start) {
        const l = from.get(cur); if (!l || guard++ > 1e6) return null;
        const e = l.pop(); if (!l.length) from.delete(cur);
        ring.push(e[1]); cur = k(e[1]);
      }
      if (ring.length >= 4) rings.push(ring);
    }
    const signed = r => { let s = 0; for (let j = 1; j < r.length; j++) s += (r[j][0] - r[j - 1][0]) * (r[j][1] + r[j - 1][1]); return s; };
    const outs = [], holes = [];
    const s0 = list.length ? signed(list[0].geometry.coordinates[0]) : 0;
    for (const r of rings) (Math.sign(signed(r)) === Math.sign(s0) ? outs : holes).push(r);
    if (!outs.length) return null;
    const polys = outs.map(o => [o]);
    for (const h of holes) { const pg = polys.find(pp => T.booleanPointInPolygon(h[0], T.polygon([pp[0]]))) || polys[0]; pg.push(h); }
    try { return polys.length === 1 ? T.polygon(polys[0]) : T.multiPolygon(polys); } catch (e) { return null; }
  }
  function clipCells(cells, area) {
    const out = [], TOL = 0.000012, rings = area.geometry.type === 'Polygon' ? area.geometry.coordinates : area.geometry.coordinates.flat();
    // inside, or on the edge within about a metre (crossings are rounded, so a corner can sit a hair outside)
    const inOrOn = p => { if (T.booleanPointInPolygon(p, area)) return true; for (const r of rings) for (let j = 1; j < r.length; j++) { const a = r[j - 1], b = r[j]; if (p[0] < Math.min(a[0], b[0]) - TOL || p[0] > Math.max(a[0], b[0]) + TOL || p[1] < Math.min(a[1], b[1]) - TOL || p[1] > Math.max(a[1], b[1]) + TOL) continue; const vx = b[0] - a[0], vy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / (vx * vx + vy * vy || 1))); if (Math.abs(p[0] - a[0] - t * vx) < TOL && Math.abs(p[1] - a[1] - t * vy) < TOL) return true; } return false; };
    for (const c of cells) {
      // most faces lie inside already: skip the costly clipping for them
      if (c.geometry.coordinates[0].every(inOrOn)) { if (T.area(c) > 200) { c.properties = { names: c.properties.names }; out.push(c); } continue; }
      let x = null;
      try { x = T.intersect(T.featureCollection([c, area])); } catch (e) { continue; }
      if (!x) continue;
      for (const g of T.flatten(x).features) { g.properties = { names: c.properties.names }; if (T.area(g) > 200) out.push(g); }
    }
    const A = T.area(area), sum = out.reduce((a, g) => a + T.area(g), 0);
    // overlapping faces (should be rare once crossings are joined): trim each face by the ones before it
    if (sum > A * 1.002 + 50) {
      out.sort((a, b) => T.area(a) - T.area(b));
      const keep = []; let acc = null;
      for (const g of out) {
        let x = g;
        if (acc) { try { x = T.difference(T.featureCollection([g, acc])); } catch (e) { x = null; } }
        if (x) for (const h of T.flatten(x).features) if (T.area(h) > 200) { h.properties = g.properties; keep.push(h); }
        try { acc = acc ? T.union(T.featureCollection([acc, g])) : g; } catch (e) {}
      }
      out.length = 0; out.push(...keep);
    }
    // what is inside the area but outside every face (fields at the edge, ends of lanes): kept as extra pieces
    if (A - out.reduce((a, g) => a + T.area(g), 0) > 2000) {
      let rest = null;
      try {
        let u = out.length ? (joinFaces(out) || (out.length === 1 ? out[0] : T.union(T.featureCollection(out)))) : null;
        rest = u ? T.difference(T.featureCollection([area, u])) : area;
      } catch (e) { rest = null; }
      if (rest) for (const g of T.flatten(rest).features) { if (T.area(g) > 2000) { g.properties = { names: {}, rest: 1 }; out.push(g); } }
    }
    return out;
  }

  // ---- how much walking a street is worth (km of street, ngõ count less) ----
  const SKIP = { service: /^(parking_aisle|driveway|drive-through)$/, footway: /^(sidewalk|crossing)$/ };
  function roadFactor(t) {
    const h = t.highway || '';
    if (!h || t.area === 'yes') return 0;
    if (new RegExp('^(' + MAJOR + ')$').test(h)) return 1;
    if (/^(residential|unclassified|living_street|pedestrian)$/.test(h)) return 1;
    if (h === 'service') return SKIP.service.test(t.service || '') ? 0 : 0.5;
    if (/^(track|path)$/.test(h)) return 0.3;
    if (h === 'footway') return SKIP.footway.test(t.footway || '') ? 0 : 0.3;
    return 0;
  }
  const ck = p => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  const ek = (p, q) => { const a = ck(p), b = ck(q); return a < b ? a + '|' + b : b + '|' + a; };

  // ---- local flat coordinates (metres) around a point ----
  function flat(c) {
    const kx = 111320 * Math.cos(c[1] * Math.PI / 180), ky = 110540;
    return { to: p => [(p[0] - c[0]) * kx, (p[1] - c[1]) * ky], from: q => [c[0] + q[0] / kx, c[1] + q[1] / ky] };
  }
  // long axis of a polygon (by its outline), its length, and its mean width
  function shape(f) {
    const c = T.centroid(f).geometry.coordinates, P = flat(c), ring = f.geometry.coordinates[0].map(P.to);
    let sxx = 0, syy = 0, sxy = 0, sw = 0;
    for (let j = 1; j < ring.length; j++) {
      const a = ring[j - 1], b = ring[j], w = Math.hypot(b[0] - a[0], b[1] - a[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      sxx += w * m[0] * m[0]; syy += w * m[1] * m[1]; sxy += w * m[0] * m[1]; sw += w;
    }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), u = [Math.cos(th), Math.sin(th)];
    let lo = Infinity, hi = -Infinity; for (const p of ring) { const s = p[0] * u[0] + p[1] * u[1]; lo = Math.min(lo, s); hi = Math.max(hi, s); }
    const A = T.area(f), per = sw;
    return { c, P, u, lo, hi, len: hi - lo, width: per ? 2 * A / per : 0, A };
  }
  // cut a polygon straight across its long axis at position s (metres from its centre); returns the pieces
  function cutAcross(f, sh, s) {
    const { P, u } = sh, v = [-u[1], u[0]], R = sh.len * 2 + 500;
    const pt = (a, b) => P.from([u[0] * a + v[0] * b, u[1] * a + v[1] * b]);
    const half = T.polygon([[pt(s, -R), pt(s + R * 2, -R), pt(s + R * 2, R), pt(s, R), pt(s, -R)]]);
    let a = null, b = null;
    try { a = T.intersect(T.featureCollection([f, half])); b = T.difference(T.featureCollection([f, half])); } catch (e) { return null; }
    if (!a || !b) return null;
    const parts = [...T.flatten(a).features, ...T.flatten(b).features].filter(g => T.area(g) > 50);
    return parts.length > 1 ? parts : null;
  }

  // union that survives the odd awkward piece: all at once, else one by one, leaving out a piece that will not join
  function safeUnion(list) {
    const L = list.filter(Boolean).map(g => T.truncate(g.type ? (g.type === 'Feature' ? g : T.feature(g)) : g, { precision: 7 }));
    if (!L.length) return null; if (L.length === 1) return L[0];
    try { return T.union(T.featureCollection(L)); } catch (e) {}
    let acc = L[0];
    for (const g of L.slice(1)) { try { acc = T.union(T.featureCollection([acc, g])) || acc; } catch (e) {} }
    return acc;
  }
  // ---- where people live and where to ask ----
  // Looking for Deaf people means asking one or two homes per neighbourhood and riding on, not calling at every door.
  // So the work of an area is counted in "ask points": one for each cluster of lanes about 350 m across.
  const ASK_R = 180, ASK_MIN = 5, RIDE = 250 /* m a minute by motorbike in lanes */, STEP = 50;
  function askPoints(minor, area) {
    const nodes = new Map(); for (const e of minor.elements) if (e.type === 'node') nodes.set(e.id, [e.lon, e.lat]);
    const P = flat(T.centroid(area).geometry.coordinates), S = []; // samples along lanes: x, y, weight, side offset
    const b = T.bbox(area);
    for (const e of minor.elements) if (e.type === 'way') {
      const h = (e.tags || {}).highway || '', f = /^(residential|unclassified|living_street|pedestrian)$/.test(h) ? 1 : h === 'service' && roadFactor(e.tags) ? 0.7 : /^(path|footway)$/.test(h) && roadFactor(e.tags) ? 0.4 : 0;
      if (!f) continue;
      let left = STEP / 2;
      for (let i = 1; i < e.nodes.length; i++) {
        const p = nodes.get(e.nodes[i - 1]), q = nodes.get(e.nodes[i]); if (!p || !q) continue;
        const a = P.to(p), c = P.to(q), L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (!L) continue;
        let s = left; for (; s < L; s += STEP) { const x = a[0] + (c[0] - a[0]) * s / L, y = a[1] + (c[1] - a[1]) * s / L; S.push({ x, y, f, nx: -(c[1] - a[1]) / L, ny: (c[0] - a[0]) / L }); }
        left = s - L;
      }
    }
    const grid = new Map(), C = ASK_R, key = (x, y) => Math.floor(x / C) + ':' + Math.floor(y / C);
    S.forEach((s, i) => { const k = key(s.x, s.y); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
    const near = (s, r) => { const out = [], cx = Math.floor(s.x / C), cy = Math.floor(s.y / C); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of grid.get((cx + i) + ':' + (cy + j)) || []) if (Math.hypot(S[k].x - s.x, S[k].y - s.y) <= r) out.push(k); return out; };
    // lived in: at least 400 m of lanes within 150 m (a lone road through fields has 300 m)
    for (const s of S) { s.n = near(s, ASK_R); s.live = s.n.reduce((a, k) => a + (Math.hypot(S[k].x - s.x, S[k].y - s.y) <= 150 ? S[k].f : 0), 0) * STEP >= 400; }
    const bb = { inside: s => { const p = P.from([s.x, s.y]); return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && T.booleanPointInPolygon(p, area); } };
    const L = S.map((s, i) => i).filter(i => S[i].live && bb.inside(S[i])), ok = new Set(L), un = new Set(L);
    // pick the fewest points that reach every neighbourhood: always the one that reaches most lanes not reached yet
    const gain = i => { let g = 0; for (const k of S[i].n) if (un.has(k)) g += S[k].f; return g; };
    const buckets = L.map(i => [gain(i), i]).sort((a, c) => a[0] - c[0]), stops = [];
    while (buckets.length) {
      const [g0, i] = buckets.pop(), g = gain(i); if (g < 3) { if (g0 < 3) break; continue; }
      if (g < g0) { let lo = 0, hi = buckets.length; while (lo < hi) { const m = (lo + hi) >> 1; if (buckets[m][0] < g) lo = m + 1; else hi = m; } if (lo < buckets.length) { buckets.splice(lo, 0, [g, i]); continue; } }
      const mine = S[i].n.filter(k => un.has(k)); mine.forEach(k => un.delete(k));
      const by = stops.find(o => Math.hypot(S[o.i].x - S[i].x, S[o.i].y - S[i].y) < 150); // too close to another point: that one covers it
      if (by) by.mine.push(...mine); else stops.push({ i, mine });
    }
    stops.forEach(s => { let d = 900; for (const o of stops) if (o !== s) { const r = Math.hypot(S[o.i].x - S[s.i].x, S[o.i].y - S[s.i].y); if (r < d) d = r; } s.min = ASK_MIN + d * 1.5 / RIDE; });
    const load = []; // [lng, lat, minutes] spread over the lanes each point stands for, half to each side of the lane
    for (const s of stops) { const t = s.mine.reduce((a, k) => a + S[k].f, 0); for (const k of s.mine) for (const sd of [7, -7]) { const q = P.from([S[k].x + S[k].nx * sd, S[k].y + S[k].ny * sd]); load.push([q[0], q[1], s.min * S[k].f / t / 2]); } }
    return { stops: stops.map(s => P.from([S[s.i].x, S[s.i].y]).map(v => +v.toFixed(6))), load };
  }
  // minutes for one round: asking at every point and riding between them (nearest next, lanes are about 1.4 times the straight line)
  function roundTime(stops) {
    if (!stops.length) return 0; const left = stops.slice(1); let p = stops[0], d = 0;
    while (left.length) { let bi = 0, bd = Infinity; left.forEach((q, i) => { const k = T.distance(p, q); if (k < bd) { bd = k; bi = i; } }); d += bd; p = left.splice(bi, 1)[0]; }
    return stops.length * ASK_MIN + d * 1400 / RIDE;
  }

  // ---- step 1 (slow, done once): blocks between main roads, rivers and railways; big ones cut along lanes ----
  const SLIVER_W = 25, SLIVER_LEN = 160, KEEP_WHOLE = 40, ATOM_MAX = 45, ATOM_LEN = 2600;
  function mergeRoads(list) {
    const pick = k => { const seen = new Set(), els = []; for (const r of list) for (const e of r[k].elements) { const id = e.type + e.id; if (!seen.has(id)) { seen.add(id); els.push(e); } } return { elements: els }; };
    const pl = new Map(); for (const r of list) for (const p of r.places || []) pl.set(p.join(), p);
    return { major: pick('major'), minor: pick('minor'), places: [...pl.values()] };
  }
  async function prepare(boundary, say = () => {}, data = null) {
    const area = T.feature(boundary);
    const { major, minor, places = [] } = data || await roads(boundary, say);
    say('Đang tìm các xóm có người ở', 0.42);
    const ask = askPoints(minor, area);
    const G = 0.004, lg = new Map(); for (const q of ask.load) { const k = Math.floor(q[0] / G) + ':' + Math.floor(q[1] / G); (lg.get(k) || lg.set(k, []).get(k)).push(q); }
    const loadIn = f => { const b = T.bbox(f), out = []; for (let x = Math.floor(b[0] / G); x <= Math.floor(b[2] / G); x++) for (let y = Math.floor(b[1] / G); y <= Math.floor(b[3] / G); y++) for (const q of lg.get(x + ':' + y) || []) if (q[0] >= b[0] && q[0] <= b[2] && q[1] >= b[1] && q[1] <= b[3] && T.booleanPointInPolygon(q, f)) out.push(q); return out; };
    say('Đang tìm các ô giữa đường lớn', 0.48);
    const supers = clipCells(graphFaces(major, area), area);
    let mf = null; // lane blocks: only worked out when some block between main roads is too big
    const atoms = [], cuts = [];
    const push = (f, sup, names, depth) => {
      const A = T.area(f); if (A < 50) return;
      const L = loadIn(f), w = L.reduce((a, q) => a + q[2], 0), sh = shape(f), thin = sh.width < SLIVER_W && sh.len > SLIVER_LEN;
      const big = !thin && (w > ATOM_MAX || (sh.len > ATOM_LEN && A > 1e6));
      if ((thin || big) && depth < 10) {
        // cut where fewest lanes are crossed, near the middle of the work: between two hamlets rather than through one
        let s = (sh.lo + sh.hi) / 2;
        if (big && w > 5) {
          const pr = L.map(q => { const p = sh.P.to(q); return [p[0] * sh.u[0] + p[1] * sh.u[1], q[2]]; }).sort((a, b) => a[0] - b[0]);
          let acc = 0, lo = null, hi = null; for (const p of pr) { acc += p[1]; if (lo === null && acc >= w * 0.3) lo = p[0]; if (hi === null && acc >= w * 0.7) hi = p[0]; }
          let bs = Infinity; const win = Math.max(40, (hi - lo) / 12); for (let x = lo; x <= hi; x += win / 2) { let m = 0; for (const p of pr) if (Math.abs(p[0] - x) < win) m += p[1]; if (m < bs - 1e-9) { bs = m; s = x; } }
        }
        s = Math.max(sh.lo + 0.15 * sh.len, Math.min(sh.hi - 0.15 * sh.len, s));
        const parts = cutAcross(f, sh, s);
        if (parts) {
          if (!thin) for (const g of parts) for (const ring of g.geometry.coordinates) for (let j = 1; j < ring.length; j++) { // remember the new straight edges, to draw them dashed
            const a = sh.P.to(ring[j - 1]), b = sh.P.to(ring[j]);
            if (Math.abs(a[0] * sh.u[0] + a[1] * sh.u[1] - s) < 0.5 && Math.abs(b[0] * sh.u[0] + b[1] * sh.u[1] - s) < 0.5) cuts.push(ek(ring[j - 1], ring[j]));
          }
          for (const g of parts) push(g, sup, names, depth + 1); return;
        }
      }
      atoms.push({ geom: f.geometry, w, sup, names, c: sh.c, A });
    };
    for (let i = 0; i < supers.length; i++) {
      say('Đang chia ô {a} trên {b}', 0.5 + 0.45 * i / supers.length, { a: i + 1, b: supers.length });
      if (i % 3 === 0) await new Promise(r => setTimeout(r));
      const sb = supers[i], names = sb.properties.names || {}, w = loadIn(sb).reduce((a, q) => a + q[2], 0);
      if (w <= KEEP_WHOLE) { push(sb, i, names, 0); continue; }
      if (!mf) mf = graphFaces(minor, area).map(o => ({ f: o, c: T.centroid(o).geometry.coordinates }));
      const b = T.bbox(sb), inside = mf.filter(o => o.c[0] >= b[0] && o.c[0] <= b[2] && o.c[1] >= b[1] && o.c[1] <= b[3] && T.booleanPointInPolygon(o.c, sb)).map(o => o.f);
      for (const c of inside.length ? clipCells(inside, sb) : [sb]) push(c, i, c.properties.names && Object.keys(c.properties.names).length ? c.properties.names : names, 0);
    }
    // which neighbours lie across a river, and whether a bridge joins them there
    const { nb, owners } = adjacency(atoms), link = atoms.map(() => new Map()); // link: j -> cost of a border there (metres; lanes count full, main roads little)
    const nodes = new Map(), river = [], bridges = [], mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    for (const e of major.elements) if (e.type === 'node') nodes.set(e.id, [e.lon, e.lat]);
    for (const e of [...major.elements]) if (e.type === 'way' && e.tags.barrier === 'river') for (let i = 1; i < e.nodes.length; i++) { const p = nodes.get(e.nodes[i - 1]), q = nodes.get(e.nodes[i]); if (p && q) river.push([p, q]); }
    { const nn = new Map(); for (const e of minor.elements) if (e.type === 'node') nn.set(e.id, [e.lon, e.lat]); for (const e of minor.elements) if (e.type === 'way' && e.tags.bridge) for (let i = 1; i < e.nodes.length; i++) { const p = nn.get(e.nodes[i - 1]), q = nn.get(e.nodes[i]); if (p && q) bridges.push(mid(p, q)); } }
    const F = flat(T.centroid(area).geometry.coordinates), rg = new Map(), RC = 200;
    for (const [p, q] of river) { const a = F.to(p), b = F.to(q); for (let x = Math.floor(Math.min(a[0], b[0]) / RC); x <= Math.floor(Math.max(a[0], b[0]) / RC); x++) for (let y = Math.floor(Math.min(a[1], b[1]) / RC); y <= Math.floor(Math.max(a[1], b[1]) / RC); y++) { const k = x + ':' + y; (rg.get(k) || rg.set(k, []).get(k)).push([a, b]); } }
    const onRiver = m => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of rg.get((Math.floor(m[0] / RC) + i) + ':' + (Math.floor(m[1] / RC) + j)) || []) { const vx = b[0] - a[0], vy = b[1] - a[1], t = Math.max(0, Math.min(1, ((m[0] - a[0]) * vx + (m[1] - a[1]) * vy) / (vx * vx + vy * vy || 1))); if (Math.hypot(m[0] - a[0] - t * vx, m[1] - a[1] - t * vy) < 4) return true; } return false; };
    const BR = bridges.map(p => F.to(p)), wet = new Map();
    for (const [k, o] of owners) if (o.length > 1 && atoms[o[0]].sup !== atoms[o[1]].sup) {
      const [p, q] = k.split('|').map(s => s.split(',').map(Number)), m = F.to(mid(p, q)), L = T.distance(p, q) * 1000; if (!river.length || !onRiver(m)) continue;
      const pk = Math.min(o[0], o[1]) + ':' + Math.max(o[0], o[1]), r = wet.get(pk) || { L: 0, bridge: false }; r.L += L; if (!r.bridge) r.bridge = BR.some(z => Math.hypot(z[0] - m[0], z[1] - m[1]) < Math.max(80, L / 2 + 40)); wet.set(pk, r);
    }
    atoms.forEach((a, i) => { for (const [j, L] of nb[i]) { const r = wet.get(Math.min(i, j) + ':' + Math.max(i, j)), dry = !r || r.L < 0.7 * L || r.bridge; link[i].set(j, { L, cost: L * (r && r.L >= 0.7 * L ? 0.1 : atoms[j].sup !== a.sup ? 0.3 : 1), dry }); } });
    return { atoms, link: link.map(m => [...m]), cuts: [...new Set(cuts)], stops: ask.stops, places, min: atoms.reduce((a, s) => a + s.w, 0), v: 5 };
  }

  // tiny gaps inside a territory (left where small slivers were dropped) are filled in
  function fillHoles(geom) {
    const fix = rings => [rings[0], ...rings.slice(1).filter(r => T.area(T.polygon([r])) > 3000)];
    if (geom.type === 'Polygon') return { type: 'Polygon', coordinates: fix(geom.coordinates) };
    if (geom.type === 'MultiPolygon') return { type: 'MultiPolygon', coordinates: geom.coordinates.map(fix) };
    return geom;
  }

  // ---- step 2 (fast, repeatable): group the blocks into territories worth one outing ----
  const SIZES = { small: 120, medium: 180, large: 270 }; // minutes
  function adjacency(atoms) {
    const owners = new Map();
    atoms.forEach((a, i) => { for (const ring of a.geom.coordinates) for (let j = 1; j < ring.length; j++) { const k = ek(ring[j - 1], ring[j]); const o = owners.get(k); if (o) o.push(i); else owners.set(k, [i]); } });
    const nb = atoms.map(() => new Map());
    for (const [k, o] of owners) if (o.length > 1) {
      const [p, q] = k.split('|').map(s => s.split(',').map(Number)); const L = T.distance(p, q) * 1000;
      for (const a of o) for (const b of o) if (a !== b) nb[a].set(b, (nb[a].get(b) || 0) + L);
    }
    return { nb, owners };
  }
  // split a connected set of blocks into k parts: equal work, short borders, borders on main roads rather than through lanes
  const CUT = 1.8;
  function partition(all, idx, k, link, xy) {
    const lab = new Map(idx.map(i => [i, 0])), W = i => all[i].w;
    const comps = (set, wet) => { const left = new Set(set), out = []; while (left.size) { const s = left.values().next().value, st = [s], c = [s]; left.delete(s); while (st.length) { const a = st.pop(); for (const [j, e] of link[a]) if (left.has(j) && (e.dry || wet)) { left.delete(j); st.push(j); c.push(j); } } out.push(c); } return out; };
    const sum = l => l.reduce((a, i) => a + W(i), 0);
    const At = idx.reduce((a, i) => a + all[i].A, 0), per = 4 * Math.sqrt(At / k), Wt = sum(idx) / k || 1, R2 = At / k / Math.PI, mass = i => (W(i) / Wt + all[i].A / (At / k)) / 2;
    const refine = (groups, goal, rounds) => { // move blocks at the edge while that makes the whole better
      const w = new Map(), cnt = new Map(); for (const i of idx) if (groups.has(lab.get(i))) { const g = lab.get(i); w.set(g, (w.get(g) || 0) + W(i)); cnt.set(g, (cnt.get(g) || 0) + 1); }
      const M = new Map(); for (const i of idx) if (groups.has(lab.get(i))) { const g = lab.get(i), m = M.get(g) || [0, 0, 0], A = mass(i); m[0] += xy[i][0] * A; m[1] += xy[i][1] * A; m[2] += A; M.set(g, m); }
      const off = (i, g) => { const m = M.get(g); return m && m[2] ? ((xy[i][0] - m[0] / m[2]) ** 2 + (xy[i][1] - m[1] / m[2]) ** 2) / R2 : 0; }, shift = (i, g, d) => { const m = M.get(g) || [0, 0, 0], A = mass(i) * d; m[0] += xy[i][0] * A; m[1] += xy[i][1] * A; m[2] += A; M.set(g, m); };
      const own = i => groups.has(lab.get(i)), cost = (g, v) => 2.2 * ((v - goal(g)) / Wt) ** 2;
      for (let r = 0; r < rounds; r++) {
        let moved = 0;
        for (const i of idx) {
          if (!own(i)) continue; const a = lab.get(i); if (cnt.get(a) < 2) continue;
          const to = new Map(); let stay = 0; for (const [j, e] of link[i]) { if (!lab.has(j)) continue; const g = lab.get(j); if (g === a) stay += e.cost; else if (groups.has(g)) { const t = to.get(g) || { c: 0, dry: false }; t.c += e.cost; t.dry ||= e.dry; to.set(g, t); } }
          let best = null, bd = -0.002; for (const [g, t] of to) { if (!t.dry) continue; const d = cost(a, w.get(a) - W(i)) + cost(g, w.get(g) + W(i)) - cost(a, w.get(a)) - cost(g, w.get(g)) + (stay - t.c) / per * CUT + 0.55 * mass(i) * (off(i, g) - off(i, a)); if (d < bd) { bd = d; best = g; } }
          if (best === null) continue;
          // the group left behind must stay in one piece
          const near = [...link[i]].filter(([j, e]) => lab.get(j) === a && e.dry).map(x => x[0]);
          if (near.length > 1) { const seen = new Set([near[0]]), st = [near[0]], want = new Set(near); want.delete(near[0]); while (st.length && want.size) { const x = st.pop(); for (const [j, e] of link[x]) if (e.dry && j !== i && !seen.has(j) && lab.get(j) === a) { seen.add(j); want.delete(j); st.push(j); } } if (want.size) continue; } else if (!near.length && cnt.get(a) > 1 && W(i) > 0) { /* already apart: may go */ }
          lab.set(i, best); shift(i, a, -1); shift(i, best, 1); w.set(a, w.get(a) - W(i)); w.set(best, w.get(best) + W(i)); cnt.set(a, cnt.get(a) - 1); cnt.set(best, cnt.get(best) + 1); moved++;
        }
        if (!moved) break;
      }
      return w;
    };
    const spread = (set, g, h) => { let t = 0; for (const x of [g, h]) { const l = set.filter(i => lab.get(i) === x); let a = 0, b = 0, m = 0; for (const i of l) { a += xy[i][0] * mass(i); b += xy[i][1] * mass(i); m += mass(i); } if (m) for (const i of l) t += mass(i) * ((xy[i][0] - a / m) ** 2 + (xy[i][1] - b / m) ** 2) / R2; } return t / k; };
    let next = 1;
    const halve = (set, g, k) => {
      if (k < 2 || set.length < 2) return; const k1 = k >> 1, w = sum(set), goal = w * k1 / k, g2 = next++;
      let best = null, bs = Infinity;
      for (let a = 0; a < 12; a++) {
        const u = [Math.cos(a * Math.PI / 12), Math.sin(a * Math.PI / 12)], ord = set.slice().sort((p, q) => xy[p][0] * u[0] + xy[p][1] * u[1] - xy[q][0] * u[0] - xy[q][1] * u[1]);
        for (const dir of k1 * 2 === k ? [0] : [0, 1]) {
          if (dir) ord.reverse(); let acc = 0; const inA = new Set(); for (const i of ord) { if (acc + W(i) / 2 > goal && inA.size) break; inA.add(i); acc += W(i); } if (inA.size === set.length) inA.delete(ord[ord.length - 1]);
          for (const i of set) lab.set(i, inA.has(i) ? g : g2);
          for (const [x, y] of [[g, g2], [g2, g]]) { const cs = comps(set.filter(i => lab.get(i) === x)).sort((p, q) => sum(q) - sum(p) || q.length - p.length); for (const c of cs.slice(1)) if (sum(c) < Wt * 0.5) for (const i of c) lab.set(i, y); }
          const ws = refine(new Set([g, g2]), h => h === g ? goal : w - goal, 12);
          let cut = 0; for (const i of set) if (lab.get(i) === g) for (const [j, e] of link[i]) if (lab.get(j) === g2) cut += e.cost;
          const parts = comps(set.filter(i => lab.get(i) === g)).length + comps(set.filter(i => lab.get(i) === g2)).length - 2;
          const sc = 2.2 * 2 * (((ws.get(g) || 0) - goal) / Wt / Math.max(1, k1)) ** 2 + cut / per * CUT + parts * 0.6 + 0.35 * spread(set, g, g2); if (sc < bs) { bs = sc; best = new Map(set.map(i => [i, lab.get(i)])); }
        }
      }
      for (const [i, l] of best) lab.set(i, l);
      halve(set.filter(i => lab.get(i) === g), g, k1); halve(set.filter(i => lab.get(i) === g2), g2, k - k1);
    };
    halve(idx, 0, k);
    refine(new Set(lab.values()), () => Wt, 30);
    return lab;
  }
  const partsFor = (w, tg) => { let n = 1; while (w / n > tg * (n === 1 ? 1.3 : 1.2)) n++; return n; };
  function divideWards(prep, wards, sizes) { // wards: [{key, geom}]; sizes: {key: size}
    const atoms = prep.atoms, link = prep.link, feats = wards.map(w => { const f = T.feature(w.geom); f.bbox = T.bbox(f); return f; });
    const cen = feats.map(f => T.centroid(f).geometry.coordinates), P0 = flat(atoms[0].c), xy = atoms.map(a => P0.to(a.c)), sizeOf = k => SIZES[sizes[wards[k].key]] || SIZES.medium;
    const wardOf = atoms.map(a => {
      const i = feats.findIndex(f => a.c[0] >= f.bbox[0] && a.c[0] <= f.bbox[2] && a.c[1] >= f.bbox[1] && a.c[1] <= f.bbox[3] && T.booleanPointInPolygon(a.c, f)); if (i >= 0) return i;
      let best = 0, bd = Infinity; cen.forEach((c, k) => { const d = T.distance(a.c, c); if (d < bd) { bd = d; best = k; } }); return best;
    });
    // pieces of a ward cut off from the rest of it, or a ward with too little work for one outing, go with the neighbour they touch most
    for (let pass = 0; pass < 4; pass++) {
      let ch = false; const seen = new Set();
      const cs = []; for (let i = 0; i < atoms.length; i++) if (!seen.has(i)) { const c = [i], st = [i]; seen.add(i); while (st.length) { const a = st.pop(); for (const [j, e] of link[a]) if (!seen.has(j) && e.dry && wardOf[j] === wardOf[i]) { seen.add(j); st.push(j); c.push(j); } } cs.push([c.reduce((a, x) => a + atoms[x].w, 0), c]); }
      for (const [w, c] of cs.sort((a, b) => a[0] - b[0])) {
        const k = wardOf[c[0]]; if (w >= sizeOf(k) * 0.5) continue; const set = new Set(c), sh = new Map();
        for (const i of c) for (const [j, e] of link[i]) if (!set.has(j)) { const v = sh.get(wardOf[j]) || 0; sh.set(wardOf[j], v + e.L * (e.dry ? 1 : 0.05)); }
        const to = [...sh].sort((x, y) => y[1] - x[1])[0]; if (!to || to[0] === k) continue; for (const i of c) wardOf[i] = to[0]; ch = true;
      }
      if (!ch) break;
    }
    const out = [], lab = new Array(atoms.length); let gid = 0;
    wards.forEach((wd, k) => {
      const left = new Set(); wardOf.forEach((x, i) => { if (x === k) left.add(i); }); if (!left.size) return;
      const cs = []; while (left.size) { const s = left.values().next().value, st = [s], c = [s]; left.delete(s); while (st.length) { const a = st.pop(); for (const [j, e] of link[a]) if (left.has(j) && e.dry) { left.delete(j); st.push(j); c.push(j); } } cs.push(c); }
      const wt = c => c.reduce((a, i) => a + atoms[i].w, 0), tg = sizeOf(k); cs.sort((a, b) => wt(b) - wt(a));
      for (let i = cs.length - 1; i > 0; i--) if (wt(cs[i]) < tg * 0.5) { const set = new Set(cs[i]), sh = cs.slice(0, i).map(c => { let L = 0; for (const x of c) for (const [j, e] of link[x]) if (set.has(j)) L += e.L; return L; }), m = sh.indexOf(Math.max(...sh)); if (sh[m] > 0) { cs[m].push(...cs[i]); cs.splice(i, 1); } }
      for (const c of cs) {
        const w = wt(c), n = partsFor(w, tg), l = partition(atoms, c, n, link, xy), by = new Map();
        for (const [i, g] of l) { (by.get(g) || by.set(g, []).get(g)).push(i); lab[i] = gid + g; } gid += n + 1;
        for (const ids of by.values()) {
          const names = {}; for (const i of ids) for (const [q, v] of Object.entries(atoms[i].names || {})) names[q] = (names[q] || 0) + v;
          const fs = ids.map(i => T.feature(atoms[i].geom)); let u = fs[0]; if (fs.length > 1) u = safeUnion(fs);
          out.push({ geom: fillHoles(u.geometry), names, w: wt(ids), target: tg, ward: wd.key });
        }
      }
    });
    const { owners } = adjacency(atoms), cuts = [];
    for (const k of prep.cuts || []) { const o = owners.get(k); if (o && o.length > 1 && lab[o[0]] !== lab[o[1]]) cuts.push(k.split('|').map(s => s.split(',').map(Number))); }
    const list = number(absorbSmall(explode(out))), free = prep.stops.slice();
    // what each territory holds: ask points, time for one round, and the hamlets people there would name
    for (const x of list) {
      const f = T.feature(x.geom), b = T.bbox(f), inn = p => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && T.booleanPointInPolygon(p, f);
      x.stops = free.filter(inn); x.min = Math.round(roundTime(x.stops));
      const pl = (prep.places || []).filter(p => inn([p[0], p[1]])).sort((p, q) => p[3] - q[3]).map(p => p[2]); if (pl.length) x.name = [...new Set(pl)].slice(0, 3).join(', ');
    }
    return { list, cuts, stops: prep.stops };
  }
  const divide = (prep, size = 'medium') => divideWards(prep, [{ key: 'all', geom: T.bboxPolygon(T.bbox(T.featureCollection(prep.atoms.map(a => T.feature(a.geom))))).geometry }], { all: size });
  // minutes of asking per km²: used to suggest a size
  function density(prep, geom) {
    const f = T.feature(geom); let w = 0;
    for (const a of prep.atoms) if (T.booleanPointInPolygon(a.c, f)) w += a.w;
    return w / Math.max(T.area(f) / 1e6, 0.01);
  }
  // a territory must be one piece: split any multi-part result into separate pieces
  function explode(list) {
    const out = [];
    for (const t of list) {
      if (t.geom.type !== 'MultiPolygon') { out.push(t); continue; }
      const parts = t.geom.coordinates.map(c => ({ type: 'Polygon', coordinates: c }));
      const total = parts.reduce((a, g) => a + T.area(T.feature(g)), 0) || 1;
      for (const g of parts) out.push({ geom: g, names: { ...t.names }, w: t.w * T.area(T.feature(g)) / total, target: t.target, ward: t.ward });
    }
    return out;
  }
  const unionPoly = (a, b) => {
    let u = null;
    try { u = T.union(T.featureCollection([T.feature(a), T.feature(b)])); } catch (e) { return null; }
    return u && u.geometry.type === 'Polygon' ? u.geometry : null; // must share an edge, not just a corner
  };

  // merge pieces holding less than half the target into the lightest touching neighbour (edge contact only)
  const rim = g => T.length(T.polygonToLine(T.feature({ type: 'Polygon', coordinates: [g.coordinates[0]] })), { units: 'meters' });
  function absorbSmall(list) {
    const it = list.map(t => ({ ...t, b: T.bbox(T.feature(t.geom)) }));
    const near = (x, y) => !(x.b[2] < y.b[0] || y.b[2] < x.b[0] || x.b[3] < y.b[1] || y.b[3] < x.b[1]);
    for (let pass = 0; pass < 12; pass++) {
      let changed = false;
      it.sort((a, b) => a.w - b.w);
      for (const s of it) {
        if (s.dead || s.w >= s.target * 0.5) continue;
        let best = null; const ps = rim(s.geom);
        for (const o of it) {
          if (o === s || o.dead || !near(s, o) || (o.w + s.w > o.target * 1.5 && s.w > s.target * 0.2)) continue;
          const g = unionPoly(o.geom, s.geom); if (!g) continue;
          const sh = (ps + rim(o.geom) - rim(g)) / 2 / ps + (o.ward === s.ward ? 0.15 : 0) - 0.4 * s.w / s.target * Math.max(0, (o.w + s.w) / o.target - 1); // share of its edge that would disappear
          if (!best || sh > best.sh) best = { sh, o, g };
        }
        if (best) {
          const { o, g } = best; o.geom = g; o.w += s.w; o.b = T.bbox(T.feature(g));
          for (const [k, v] of Object.entries(s.names || {})) o.names[k] = (o.names[k] || 0) + v;
          s.dead = true; changed = true;
        }
      }
      if (!changed) break;
    }
    // bits with nobody to ask that touch no edge cleanly: a sliver is dropped, anything larger is joined to the nearest
    for (const s of it) { if (s.dead || s.w > 5) continue; if (T.area(T.feature(s.geom)) < 15000) { s.dead = true; continue; } const o = it.filter(x => x !== s && !x.dead && near(s, x)).sort((a, b) => a.w - b.w)[0]; if (!o) continue; const g = unionPoly(o.geom, T.buffer(T.feature(s.geom), 1.5, { units: 'meters' }).geometry); if (g) { o.geom = g; s.dead = true; } }
    return it.filter(t => !t.dead);
  }

  function number(list) {
    const rows = list.map(t => ({ ...t, c: T.centroid(T.feature(t.geom)).geometry.coordinates }));
    const band = 0.012;
    const maxLat = Math.max(...rows.map(r => r.c[1]));
    rows.sort((a, b) => Math.floor((maxLat - a.c[1]) / band) - Math.floor((maxLat - b.c[1]) / band) || a.c[0] - b.c[0]);
    const w = Math.max(2, String(rows.length).length);
    return rows.map((r, i) => ({
      num: String(i + 1).padStart(w, '0'),
      name: Object.entries(r.names || {}).filter(x => !/^(đường |phố )?(ngõ xóm|đường|ngõ|ngách|xóm|nội bộ.*|đường nội bộ.*)$/i.test(x[0].trim()) && !/nội bộ/i.test(x[0])).sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]).join(' – '),
      ward: r.ward,
      geom: simplify(r.geom),
    }));
  }
  const simplify = g => { try { return T.truncate(T.feature(g), { precision: 6 }).geometry; } catch (e) { return g; } }; // no simplify: neighbours keep identical edges

  // ---- edits ----
  function split(geom, line) { // line: [[lng,lat],...] tapped along the new boundary
    const poly = T.feature(geom);
    const ext = (a, b) => T.destination(a, 5, T.bearing(b, a)).geometry.coordinates;
    const pts = [ext(line[0], line[1]), ...line, ext(line[line.length - 1], line[line.length - 2])];
    // half-plane on one side of the line: the line plus a far offset copy of it
    const br = T.bearing(pts[0], pts[pts.length - 1]) + 90;
    const far = pts.slice().reverse().map(p => T.destination(p, 10, br).geometry.coordinates);
    const side = T.polygon([[...pts, ...far, pts[0]]]);
    let a, b;
    try { a = T.intersect(T.featureCollection([poly, side])); b = T.difference(T.featureCollection([poly, side])); } catch (e) { return null; }
    if (!a || !b || T.area(a) < 500 || T.area(b) < 500) return null;
    return [simplify(a.geometry), simplify(b.geometry)];
  }
  function merge(g1, g2) {
    if (!T.booleanIntersects(T.feature(g1), T.feature(g2))) return null;
    const u = T.union(T.featureCollection([T.feature(g1), T.feature(g2)]));
    return u ? simplify(u.geometry) : null;
  }

  root.Geo = { tileTemplate, clipLine, safeUnion, fillHoles, divideWards, joinFaces, searchAreas, lookup, areaAt, adminFaces, roads, mergeRoads, prepare, divide, density, SIZES, askPoints, roundTime, split, merge, graphFaces, clipCells };
})(typeof self !== 'undefined' ? self : globalThis);
