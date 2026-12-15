// Tự chia khu vực theo đường phố (OpenStreetMap). Chạy trong trình duyệt; cần turf và osmtogeojson.
(function (root) {
  const T = root.turf;
  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

  async function overpass(q, onBytes) {
    let last;
    for (const url of OVERPASS) {
      try {
        let r;
        for (let k = 0; k < 4; k++) { // the free server says "busy" (429/504) when asked too often: wait and retry
          r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
          if (r.status !== 429 && r.status !== 504) break;
          await new Promise(ok => setTimeout(ok, 4000 * (k + 1)));
        }
        if (!r.ok) throw new Error('Overpass ' + r.status);
        if (!onBytes || !r.body) return await r.json();
        const rd = r.body.getReader(); const parts = []; let n = 0;
        for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onBytes(n); }
        const all = new Uint8Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
        return JSON.parse(new TextDecoder().decode(all));
      } catch (e) { last = e; }
    }
    throw last;
  }

  // ---- search administrative areas (xã, phường, quận, huyện) by name ----
  async function searchAreas(text) {
    const terms = text.split(/[,;\n]+/).map(x => x.trim().replace(/["\\|()]/g, '')).filter(Boolean).slice(0, 15);
    if (!terms.length) return [];
    const q = `[out:json][timeout:60];area["ISO3166-1"="VN"][admin_level=2]->.vn;rel(area.vn)["boundary"="administrative"]["name"~"${terms.join('|')}",i];out tags 80;`;
    const d = await root.Geo.overpass(q);
    const norm = x => x.toLowerCase().normalize('NFC');
    return d.elements.map(e => {
      const name = e.tags.name || '';
      const term = terms.find(t => norm(name).includes(norm(t))) || '';
      return { id: e.id, name, level: +e.tags.admin_level || 0, term, exact: norm(name).replace(/^(phường|xã|quận|huyện|thị xã|thành phố)\s+/, '') === norm(term) };
    }).sort((a, b) => terms.indexOf(a.term) - terms.indexOf(b.term) || b.exact - a.exact || b.level - a.level);
  }
  async function areaGeometry(relId) {
    const d = await overpass(`[out:json][timeout:90];rel(${relId});out body;>;out skel qt;`);
    const gj = root.osmtogeojson(d);
    const f = gj.features.find(x => /Polygon/.test(x.geometry.type));
    if (!f) throw new Error('Không có đường ranh giới');
    return f.geometry;
  }

  // ---- neighbouring administrative areas (share a boundary way, same level) ----
  // one request: the area's own outline + every area of the same level that shares a border with it
  async function neighbours(relId, level) {
    const d = await root.Geo.overpass(`[out:json][timeout:90];rel(${relId});way(r)->.w;(rel(${relId});rel(bw.w)["boundary"="administrative"]["admin_level"="${level}"];);out body;>;out skel qt;`);
    const gj = root.osmtogeojson(d);
    const all = gj.features.filter(f => /Polygon/.test(f.geometry.type) && /^relation\//.test(String(f.id)))
      .map(f => ({ id: String(f.id).split('/')[1], name: (f.properties.tags || f.properties).name || '', level, geom: f.geometry }));
    const self = all.find(x => x.id === String(relId));
    return { self: self ? self.geom : null, list: all.filter(x => x.id !== String(relId)) };
  }

  // ---- planar faces from OSM ways ----
  const MAJOR = 'motorway|trunk|primary|secondary|tertiary';
  const MINOR = 'unclassified|residential|living_street|pedestrian|service|track|footway|path';
  function bboxStr(g) { const b = T.bbox(g); return `${b[1]},${b[0]},${b[3]},${b[2]}`; }

  function graphFaces(data, clip) {
    const nodes = new Map(); const ways = [];
    for (const e of data.elements) {
      if (e.type === 'node') nodes.set(e.id, [e.lon, e.lat]);
      else if (e.type === 'way') {
        const t = e.tags || {};
        if (t.bridge && t.bridge !== 'no') continue;
        if (t.tunnel && t.tunnel !== 'no') continue;
        if (/_link$/.test(t.highway || '')) continue;
        if (!roadFactor(t)) continue;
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
    const lat0 = clip ? T.centroid(clip).geometry.coordinates[1] : 21; const kx = Math.cos(lat0 * Math.PI / 180);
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
    const out = [];
    for (const c of cells) {
      // most faces lie inside already: skip the costly clipping for them
      if (c.geometry.coordinates[0].every(p => T.booleanPointInPolygon(p, area))) { if (T.area(c) > 200) { c.properties = { names: c.properties.names }; out.push(c); } continue; }
      let x = null;
      try { x = T.intersect(T.featureCollection([c, area])); } catch (e) { continue; }
      if (!x) continue;
      for (const g of T.flatten(x).features) { g.properties = { names: c.properties.names }; if (T.area(g) > 200) out.push(g); }
    }
    const A = T.area(area), sum = out.reduce((a, g) => a + T.area(g), 0);
    // overlapping faces (should be rare once crossings are joined): trim each face by the ones before it
    if (sum > A + 5) {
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

  // index of street segments: midpoints in a grid (for streets inside a piece) and exact edges (for streets along its edge)
  function roadIndex(data) {
    const nodes = new Map(); for (const e of data.elements) if (e.type === 'node') nodes.set(e.id, [e.lon, e.lat]);
    const G = 0.005, grid = new Map(), edges = new Map();
    for (const e of data.elements) if (e.type === 'way') {
      const f = roadFactor(e.tags || {}); if (!f) continue;
      for (let i = 1; i < e.nodes.length; i++) {
        const p = nodes.get(e.nodes[i - 1]), q = nodes.get(e.nodes[i]); if (!p || !q) continue;
        const d = T.distance(p, q) * f;
        edges.set(ek(p, q), d);
        const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, d];
        const k = Math.floor(m[0] / G) + ':' + Math.floor(m[1] / G);
        (grid.get(k) || grid.set(k, []).get(k)).push(m);
      }
    }
    const inside = poly => { // weighted midpoints strictly inside
      const b = T.bbox(poly), out = [];
      for (let x = Math.floor(b[0] / G); x <= Math.floor(b[2] / G); x++) for (let y = Math.floor(b[1] / G); y <= Math.floor(b[3] / G); y++)
        for (const m of grid.get(x + ':' + y) || []) if (m[0] >= b[0] && m[0] <= b[2] && m[1] >= b[1] && m[1] <= b[3] && T.booleanPointInPolygon([m[0], m[1]], poly, { ignoreBoundary: true })) out.push(m);
      return out;
    };
    const along = poly => { let L = 0; for (const ring of poly.geometry.coordinates) for (let j = 1; j < ring.length; j++) L += edges.get(ek(ring[j - 1], ring[j])) || 0; return L; };
    // workload = streets inside + half of the streets along the edge (the other half belongs to the neighbour)
    const work = poly => inside(poly).reduce((a, m) => a + m[2], 0) + along(poly) / 2;
    return { inside, work };
  }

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

  // ---- step 1 (slow, done once): download roads, find blocks, then small even pieces ("atoms") ----
  const ATOM_KM = 1.2, ATOM_LEN = 1300, SLIVER_W = 25, SLIVER_LEN = 160;
  async function roads(geom, say = () => {}) {
    const bb = bboxStr(T.feature(geom));
    const major = await root.Geo.overpass(`[out:json][timeout:180];way["highway"~"^(${MAJOR})$"](${bb});out body;>;out skel qt;`, n => say('Đang tải đường lớn · {n} MB', 0.1, { n: (n / 1e6).toFixed(1) }));
    const minor = await root.Geo.overpass(`[out:json][timeout:240];way["highway"~"^(${MAJOR}|${MINOR})$"](${bb});out body;>;out skel qt;`, n => say('Đang tải đường nhỏ · {n} MB', 0.3, { n: (n / 1e6).toFixed(1) }));
    return { major, minor, v: 2 };
  }
  function mergeRoads(list) {
    const pick = k => { const seen = new Set(), els = []; for (const r of list) for (const e of r[k].elements) { const id = e.type + e.id; if (!seen.has(id)) { seen.add(id); els.push(e); } } return { elements: els }; };
    return { major: pick('major'), minor: pick('minor') };
  }

  async function prepare(boundary, say = () => {}, data = null) {
    const area = T.feature(boundary);
    const { major, minor } = data || await roads(boundary, say);
    say('Đang tìm các ô giữa đường lớn', 0.45);
    const supers = clipCells(graphFaces(major, area), area);
    const R = roadIndex(minor);
    const mf = graphFaces(minor, area).map(o => ({ f: o, c: T.centroid(o).geometry.coordinates }));
    const atoms = [], cuts = [];
    const push = (f, sup, names, depth, sliver) => {
      if (T.area(f) < 50) return;
      const sh = shape(f), w = sliver ? 0 : R.work(f);
      // long thin strips (between the two sides of a divided road): chop into short bits, no workload
      const thin = sh.width < SLIVER_W && sh.len > SLIVER_LEN;
      const big = !sliver && !thin && (w > ATOM_KM || sh.len > ATOM_LEN);
      if ((thin || big || (sliver && sh.len > SLIVER_LEN)) && depth < 12) {
        let s = 0;
        if (big && w > 0.2) { // where half of the streets are on each side
          const pts = R.inside(f).map(m => [sh.P.to(m).reduce((a, x, i) => a + x * sh.u[i], 0), m[2]]).sort((a, b) => a[0] - b[0]);
          let acc = 0, tot = pts.reduce((a, p) => a + p[1], 0); for (const p of pts) { acc += p[1]; if (acc >= tot / 2) { s = p[0]; break; } }
        } else s = (sh.lo + sh.hi) / 2;
        s = Math.max(sh.lo + 0.25 * sh.len, Math.min(sh.hi - 0.25 * sh.len, s));
        const parts = cutAcross(f, sh, s);
        if (parts) {
          if (!(thin || sliver)) { // remember the new straight edges, to draw them dashed
            const tol = 0.5;
            for (const g of parts) for (const ring of g.geometry.coordinates) for (let j = 1; j < ring.length; j++) {
              const a = sh.P.to(ring[j - 1]), b = sh.P.to(ring[j]);
              const pa = a[0] * sh.u[0] + a[1] * sh.u[1], pb = b[0] * sh.u[0] + b[1] * sh.u[1];
              if (Math.abs(pa - s) < tol && Math.abs(pb - s) < tol) cuts.push(ek(ring[j - 1], ring[j]));
            }
          }
          for (const g of parts) push(g, sup, names, depth + 1, thin || sliver);
          return;
        }
      }
      atoms.push({ geom: f.geometry, w, sup, names, sliver: !!(thin || sliver), c: sh.c, A: sh.A });
    };
    for (let i = 0; i < supers.length; i++) {
      say('Đang chia ô {a} trên {b}', 0.5 + 0.45 * i / supers.length, { a: i + 1, b: supers.length });
      if (i % 3 === 0) await new Promise(r => setTimeout(r));
      const sb = supers[i], b = T.bbox(sb), names = sb.properties.names || {};
      const inside = mf.filter(o => o.c[0] >= b[0] && o.c[0] <= b[2] && o.c[1] >= b[1] && o.c[1] <= b[3] && T.booleanPointInPolygon(o.c, sb)).map(o => o.f);
      const cells = inside.length ? clipCells(inside, sb) : [sb];
      for (const c of cells) push(c, i, c.properties.names && Object.keys(c.properties.names).length ? c.properties.names : names, 0, false);
    }
    return { atoms, cuts: [...new Set(cuts)], km: atoms.reduce((a, s) => a + s.w, 0), v: 2 };
  }

  // tiny gaps inside a territory (left where small slivers were dropped) are filled in
  function fillHoles(geom) {
    const fix = rings => [rings[0], ...rings.slice(1).filter(r => T.area(T.polygon([r])) > 3000)];
    if (geom.type === 'Polygon') return { type: 'Polygon', coordinates: fix(geom.coordinates) };
    if (geom.type === 'MultiPolygon') return { type: 'MultiPolygon', coordinates: geom.coordinates.map(fix) };
    return geom;
  }
  // ---- step 2 (fast, repeatable): group atoms into territories of about `target` km ----
  const SIZES = { small: 3, medium: 6, large: 12 };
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
  function divide(prep, size = 'medium') {
    if (!prep.atoms) throw new Error('old');
    const atoms = prep.atoms, n = atoms.length;
    const tg = atoms.map(a => SIZES[typeof size === 'function' ? size(a.c) : size] || SIZES.medium);
    const { nb, owners } = prep._adj || (prep._adj = adjacency(atoms));
    const per = atoms.map((a, i) => { let s = 0; for (const v of nb[i].values()) s += v; return s || 1; });
    const P0 = flat(atoms[0].c), xy = atoms.map(a => P0.to(a.c));
    const g = new Int32Array(n).fill(-1), groups = [];
    // a group: atoms, workload, area, area-weighted centre
    const mk = t => ({ set: new Set(), w: 0, A: 0, sx: 0, sy: 0, t });
    const addTo = (G, i) => { G.set.add(i); G.w += atoms[i].w; G.A += atoms[i].A; G.sx += xy[i][0] * atoms[i].A; G.sy += xy[i][1] * atoms[i].A; };
    const remFrom = (G, i) => { G.set.delete(i); G.w -= atoms[i].w; G.A -= atoms[i].A; G.sx -= xy[i][0] * atoms[i].A; G.sy -= xy[i][1] * atoms[i].A; };
    const ctr = G => [G.sx / (G.A || 1), G.sy / (G.A || 1)];
    const free = i => { let k = 0; for (const j of nb[i].keys()) if (g[j] < 0) k++; return k; };
    // 1. grow groups, starting each one from the edge of what is left (so no islands are left behind)
    let left = n;
    const order = [...Array(n).keys()].sort((a, b) => xy[b][1] - xy[a][1] || xy[a][0] - xy[b][0]);
    while (left > 0) {
      let s = -1, best = Infinity;
      for (const i of order) if (g[i] < 0) { const f = free(i) / Math.max(1, nb[i].size); if (f < best - 1e-9) { best = f; s = i; if (f === 0) break; } }
      const G = mk(tg[s]); G.sup = atoms[s].sup; G.id = groups.length; groups.push(G); g[s] = G.id; addTo(G, s); left--;
      const front = new Set(nb[s].keys());
      while (G.w < G.t * 0.92) {
        const C = ctr(G), Rg = Math.sqrt(G.A / Math.PI) + 30;
        let pick = -1, pc = Infinity;
        for (const j of front) {
          if (g[j] >= 0) { front.delete(j); continue; }
          if (G.w + atoms[j].w > G.t * 1.2 && G.w > G.t * 0.6) continue;
          let sh = 0; for (const [k, L] of nb[j]) if (g[k] === G.id) sh += L;
          const d = Math.hypot(xy[j][0] - C[0], xy[j][1] - C[1]) / Rg;
          const cost = d - 0.8 * sh / per[j] + (atoms[j].sup !== atoms[s].sup ? 0.8 : 0);
          if (cost < pc) { pc = cost; pick = j; }
        }
        if (pick < 0) break;
        g[pick] = G.id; addTo(G, pick); left--; front.delete(pick);
        for (const k of nb[pick].keys()) if (g[k] < 0) front.add(k);
      }
    }
    // neighbouring groups of a group
    const gnb = G => { const m = new Map(); for (const i of G.set) for (const [j, L] of nb[i]) if (g[j] !== G.id && g[j] >= 0) m.set(g[j], (m.get(g[j]) || 0) + L); return m; };
    const absorb = (S, B) => { for (const i of S.set) { g[i] = B.id; addTo(B, i); } S.set = new Set(); S.dead = true; };
    // 2. groups that came out too small join a neighbour
    for (let pass = 0; pass < 6; pass++) {
      let ch = false;
      for (const S of groups.filter(x => !x.dead).sort((a, b) => a.w / a.t - b.w / b.t)) {
        if (S.dead || S.w >= S.t * 0.6) continue;
        const m = gnb(S); let B = null, bc = Infinity;
        for (const [id, L] of m) { const O = groups[id]; const over = Math.max(0, (O.w + S.w) / O.t - 1.3); const c = over * 10 + O.w / O.t - L / 2000; if (c < bc) { bc = c; B = O; } }
        if (B && (B.w + S.w <= B.t * 1.45 || S.w < S.t * 0.3)) { absorb(S, B); ch = true; }
      }
      if (!ch) break;
    }
    // 3. even out: move atoms on the edge to the neighbour when it makes both closer to the target and keeps shapes compact
    const live = () => groups.filter(x => !x.dead);
    const connectedWithout = (G, i) => {
      const rest = [...G.set].filter(x => x !== i); if (!rest.length) return false;
      const seen = new Set([rest[0]]), st = [rest[0]];
      while (st.length) { const a = st.pop(); for (const b of nb[a].keys()) if (b !== i && g[b] === G.id && !seen.has(b)) { seen.add(b); st.push(b); } }
      return seen.size === rest.length;
    };
    const bal = (w, t) => ((w - t) / t) ** 2;
    const KC = 0.04, KS = 0.08, KM = 0.03; // weights: compact shape, smooth edges, stay on one side of main roads
    const refine = () => { for (let pass = 0; pass < 40; pass++) {
      let moved = 0;
      for (let i = 0; i < n; i++) {
        const A = groups[g[i]]; if (A.set.size < 2) continue;
        const cand = new Map(); for (const [j, L] of nb[i]) if (g[j] !== g[i]) cand.set(g[j], (cand.get(g[j]) || 0) + L);
        if (!cand.size) continue;
        let shA = 0; for (const [j, L] of nb[i]) if (g[j] === A.id) shA += L;
        const wi = atoms[i].w, CA = ctr(A), RA = Math.sqrt(A.A / Math.PI) + 30;
        const dA = Math.hypot(xy[i][0] - CA[0], xy[i][1] - CA[1]) / RA;
        let best = null, bd = -0.004;
        for (const [bid, shB] of cand) {
          const B = groups[bid], CB = ctr(B), RB = Math.sqrt(B.A / Math.PI) + 30;
          const dB = Math.hypot(xy[i][0] - CB[0], xy[i][1] - CB[1]) / RB;
          const delta = bal(A.w - wi, A.t) + bal(B.w + wi, B.t) - bal(A.w, A.t) - bal(B.w, B.t)
            + KC * (dB - dA) + KS * (shA - shB) / per[i]
            + KM * ((atoms[i].sup !== B.sup) - (atoms[i].sup !== A.sup)); // stay on the same side of main roads
          if (delta < bd) { bd = delta; best = B; }
        }
        if (best && connectedWithout(A, i)) { remFrom(A, i); g[i] = best.id; addTo(best, i); moved++; }
      }
      if (!moved) break;
    } };
    // a group far over the target is cut in two: grow a new group from its far end until it holds half
    const splitBig = () => {
      let did = false;
      for (const G of live()) {
        if (G.w <= G.t * 1.3 || G.set.size < 2) continue;
        const k = Math.round(G.w / G.t); if (k < 2) continue;
        const C = ctr(G); let far = -1, fd = -1;
        for (const i of G.set) { const d = Math.hypot(xy[i][0] - C[0], xy[i][1] - C[1]); if (d > fd) { fd = d; far = i; } }
        const N = mk(G.t); N.sup = atoms[far].sup; N.id = groups.length; groups.push(N);
        const goal = G.w / k, seed = xy[far];
        const take = i => { remFrom(G, i); g[i] = N.id; addTo(N, i); };
        take(far);
        const front = new Set([...nb[far].keys()].filter(j => g[j] === G.id));
        while (N.w < goal && front.size) {
          let pick = -1, pd = Infinity;
          for (const j of front) { if (g[j] !== G.id) { front.delete(j); continue; } const d = Math.hypot(xy[j][0] - seed[0], xy[j][1] - seed[1]); if (d < pd) { pd = d; pick = j; } }
          if (pick < 0 || !connectedWithout(G, pick)) { front.delete(pick); continue; }
          take(pick); front.delete(pick); for (const j of nb[pick].keys()) if (g[j] === G.id) front.add(j);
        }
        did = true;
      }
      return did;
    };
    refine();
    for (let r = 0; r < 3 && splitBig(); r++) refine();
    // 4. build the shapes
    const out = [];
    for (const G of live()) {
      const ids = [...G.set]; if (!ids.length) continue;
      const fs = ids.map(i => T.feature(atoms[i].geom));
      let u = fs[0];
      try { if (fs.length > 1) u = T.union(T.featureCollection(fs)); } catch (e) { u = T.combine(T.featureCollection(fs)).features[0]; }
      const names = {}; for (const i of ids) for (const [k, v] of Object.entries(atoms[i].names || {})) names[k] = (names[k] || 0) + v;
      out.push({ geom: fillHoles(u.geometry), names, w: G.w, target: G.t });
    }
    // straight cut edges that ended up between two territories: drawn dashed
    const cuts = [];
    for (const k of prep.cuts || []) { const o = owners.get(k); if (o && o.length > 1 && g[o[0]] !== g[o[1]]) cuts.push(k.split('|').map(s => s.split(',').map(Number))); }
    const list = number(absorbSmall(explode(out)));
    return { list, cuts };
  }
  // streets per km² inside a polygon: used to suggest a size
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
      for (const g of parts) out.push({ geom: g, names: { ...t.names }, w: t.w * T.area(T.feature(g)) / total, target: t.target });
    }
    return out;
  }
  const unionPoly = (a, b) => {
    let u = null;
    try { u = T.union(T.featureCollection([T.feature(a), T.feature(b)])); } catch (e) { return null; }
    return u && u.geometry.type === 'Polygon' ? u.geometry : null; // must share an edge, not just a corner
  };

  // merge pieces holding less than half the target into the lightest touching neighbour (edge contact only)
  function absorbSmall(list) {
    const it = list.map(t => ({ ...t, b: T.bbox(T.feature(t.geom)) }));
    const near = (x, y) => !(x.b[2] < y.b[0] || y.b[2] < x.b[0] || x.b[3] < y.b[1] || y.b[3] < x.b[1]);
    for (let pass = 0; pass < 12; pass++) {
      let changed = false;
      it.sort((a, b) => a.w - b.w);
      for (const s of it) {
        if (s.dead || s.w >= s.target * 0.5) continue;
        const cand = it.filter(o => o !== s && !o.dead && near(s, o)).sort((a, b) => a.w - b.w);
        for (const o of cand) {
          if (o.w + s.w > o.target * 1.8 && s.w > s.target * 0.25) continue;
          const g = unionPoly(o.geom, s.geom); if (!g) continue;
          o.geom = g; o.w += s.w; o.b = T.bbox(T.feature(g));
          for (const [k, v] of Object.entries(s.names || {})) o.names[k] = (o.names[k] || 0) + v;
          s.dead = true; changed = true; break;
        }
      }
      if (!changed) break;
    }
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
      name: Object.entries(r.names || {}).sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]).join(' – '),
      km: +r.w.toFixed(1),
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

  root.Geo = { overpass, searchAreas, areaGeometry, neighbours, roads, mergeRoads, prepare, divide, density, SIZES, split, merge, graphFaces, clipCells };
})(typeof self !== 'undefined' ? self : globalThis);
