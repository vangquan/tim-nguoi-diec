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
  const MINOR = 'unclassified|residential|living_street';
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
    for (const w of ways) for (let i = 1; i < w.nodes.length; i++) add(w.nodes[i - 1], w.nodes[i], w.tags && w.tags.name);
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

  function clipCells(cells, area) {
    const out = [];
    for (const c of cells) {
      let x = null;
      try { x = T.intersect(T.featureCollection([c, area])); } catch (e) { continue; }
      if (!x) continue;
      for (const g of T.flatten(x).features) { g.properties = { names: c.properties.names }; if (T.area(g) > 200) out.push(g); }
    }
    // leftover inside area but outside every road face
    let rest = area;
    try {
      const u = out.length ? (out.length === 1 ? out[0] : T.union(T.featureCollection(out))) : null;
      rest = u ? T.difference(T.featureCollection([area, u])) : area;
    } catch (e) { rest = null; }
    if (rest) for (const g of T.flatten(rest).features) { if (T.area(g) > 2000) { g.properties = { names: {}, rest: 1 }; out.push(g); } }
    return out;
  }

  // road length (km) whose midpoint is strictly inside a polygon, using a grid index
  const lenKm = (data) => {
    const nodes = new Map(); for (const e of data.elements) if (e.type === 'node') nodes.set(e.id, [e.lon, e.lat]);
    const G = 0.01, grid = new Map();
    for (const e of data.elements) if (e.type === 'way') for (let i = 1; i < e.nodes.length; i++) {
      const p = nodes.get(e.nodes[i - 1]), q = nodes.get(e.nodes[i]); if (!p || !q) continue;
      const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, T.distance(p, q)];
      const k = Math.floor(m[0] / G) + ':' + Math.floor(m[1] / G);
      (grid.get(k) || grid.set(k, []).get(k)).push(m);
    }
    return (poly) => {
      const b = T.bbox(poly); let L = 0;
      for (let x = Math.floor(b[0] / G); x <= Math.floor(b[2] / G); x++) for (let y = Math.floor(b[1] / G); y <= Math.floor(b[3] / G); y++)
        for (const m of grid.get(x + ':' + y) || []) if (m[0] >= b[0] && m[0] <= b[2] && m[1] >= b[1] && m[1] <= b[3] && T.booleanPointInPolygon([m[0], m[1]], poly, { ignoreBoundary: true })) L += m[2];
      return L;
    };
  };
  // workload of a piece = streets around it (each shared by two pieces) + streets inside it, in km
  const work = (poly, L) => T.length(T.polygonToLine(poly)) / 2 + L(poly);

  // ---- step 1 (slow, done once): download roads, find blocks and cells, weigh them ----
  // download the roads of one area (two queries); used per ward so work can start early
  async function roads(geom, say = () => {}) {
    const bb = bboxStr(T.feature(geom));
    const major = await root.Geo.overpass(`[out:json][timeout:180];way["highway"~"^(${MAJOR})$"](${bb});out body;>;out skel qt;`, n => say('Đang tải đường lớn · {n} MB', 0.1, { n: (n / 1e6).toFixed(1) }));
    const minor = await root.Geo.overpass(`[out:json][timeout:240];way["highway"~"^(${MAJOR}|${MINOR})$"](${bb});out body;>;out skel qt;`, n => say('Đang tải đường nhỏ · {n} MB', 0.3, { n: (n / 1e6).toFixed(1) }));
    return { major, minor };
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
    const L = lenKm(minor);
    const mf = graphFaces(minor, area).map(f => ({ f, c: T.centroid(f).geometry.coordinates }));
    const out = [];
    for (let i = 0; i < supers.length; i++) {
      say('Đang chia ô {a} trên {b}', 0.5 + 0.45 * i / supers.length, { a: i + 1, b: supers.length });
      if (i % 3 === 0) await new Promise(r => setTimeout(r));
      const sb = supers[i], w = work(sb, L);
      const s = { geom: sb.geometry, names: sb.properties.names || {}, w, cells: null };
      if (w > SIZES.small * 1.5) {
        const b = T.bbox(sb);
        const inside = mf.filter(o => o.c[0] >= b[0] && o.c[0] <= b[2] && o.c[1] >= b[1] && o.c[1] <= b[3] && T.booleanPointInPolygon(o.c, sb)).map(o => o.f);
        const cells = inside.length ? clipCells(inside, sb) : [];
        if (cells.length > 1) s.cells = cells.map(c => ({ geom: c.geometry, names: c.properties.names || {}, w: work(c, L) }));
      }
      out.push(s);
    }
    return { supers: out, km: out.reduce((a, s) => a + s.w, 0) };
  }

  // ---- step 2 (fast, repeatable): group into territories of about `target` km of streets ----
  const SIZES = { small: 3, medium: 6, large: 12 };
  // size: 'small' | 'medium' | 'large', or a function (point) => size, so each ward can have its own size
  function divide(prep, size = 'medium') {
    const tgt = typeof size === 'function' ? s => SIZES[size(T.centroid(T.feature(s.geom)).geometry.coordinates)] || SIZES.medium : () => SIZES[size] || SIZES.medium;
    const pieces = [];
    for (const s of prep.supers) {
      const target = tgt(s);
      if (!s.cells || s.w <= target * 1.5) { pieces.push({ geom: s.geom, names: { ...s.names }, w: s.w, target }); continue; }
      for (const g of group(s.cells, target)) pieces.push({ ...g, target });
    }
    return number(absorbSmall(explode(pieces)));
  }
  // streets per km² inside a polygon, from the prepared blocks: used to suggest a size
  function density(prep, geom) {
    const f = T.feature(geom); let w = 0;
    for (const s of prep.supers) if (T.booleanPointInPolygon(T.centroid(T.feature(s.geom)), f)) w += s.w;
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

  // grow groups of adjacent cells (sharing an edge) until each holds about `target` km
  function group(cells, target) {
    const keyOf = p => p[0].toFixed(6) + ',' + p[1].toFixed(6);
    const edgeOwners = new Map();
    const C = cells.map((c, i) => ({ ...c, i, ctr: T.centroid(T.feature(c.geom)).geometry.coordinates }));
    C.forEach(c => {
      for (const ring of c.geom.coordinates) for (let j = 1; j < ring.length; j++) {
        const k = [keyOf(ring[j - 1]), keyOf(ring[j])].sort().join('|');
        (edgeOwners.get(k) || edgeOwners.set(k, new Set()).get(k)).add(c.i);
      }
    });
    const nb = C.map(() => new Set());
    for (const s of edgeOwners.values()) if (s.size > 1) for (const a of s) for (const b of s) if (a !== b) nb[a].add(b);
    const gid = new Array(C.length).fill(-1), groups = [];
    const order = C.map(c => c.i).sort((a, b) => C[b].ctr[1] - C[a].ctr[1] || C[a].ctr[0] - C[b].ctr[0]);
    for (const s of order) {
      if (gid[s] >= 0) continue;
      const g = { cells: [s], w: C[s].w }; gid[s] = groups.length; groups.push(g);
      const front = [...nb[s]];
      while (g.w < target && front.length) {
        front.sort((a, b) => T.distance(C[s].ctr, C[a].ctr) - T.distance(C[s].ctr, C[b].ctr));
        const n = front.shift(); if (gid[n] >= 0) continue;
        if (g.w + C[n].w > target * 1.5) continue;
        gid[n] = gid[s]; g.cells.push(n); g.w += C[n].w;
        for (const m of nb[n]) if (gid[m] < 0) front.push(m);
      }
    }
    return groups.map(g => {
      const fs = g.cells.map(i => T.feature(C[i].geom));
      let u = fs[0];
      try { if (fs.length > 1) u = T.union(T.featureCollection(fs)); } catch (e) { u = T.combine(T.featureCollection(fs)).features[0]; }
      const names = {}; for (const i of g.cells) for (const [k, v] of Object.entries(C[i].names || {})) names[k] = (names[k] || 0) + v;
      return { geom: u.geometry, names, w: g.w };
    });
  }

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

  root.Geo = { overpass, searchAreas, areaGeometry, neighbours, roads, mergeRoads, prepare, divide, density, SIZES, split, merge, graphFaces, clipCells, group };
})(typeof self !== 'undefined' ? self : globalThis);
