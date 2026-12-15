// Tự chia khu vực theo đường phố (OpenStreetMap). Chạy trong trình duyệt; cần turf và osmtogeojson.
(function (root) {
  const T = root.turf;
  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

  async function overpass(q, onBytes) {
    let last;
    for (const url of OVERPASS) {
      try {
        const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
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
  async function searchAreas(name) {
    const n = name.replace(/["\\]/g, '');
    const q = `[out:json][timeout:60];area["ISO3166-1"="VN"][admin_level=2]->.vn;rel(area.vn)["boundary"="administrative"]["name"~"${n}",i];out tags 30;`;
    const d = await overpass(q);
    return d.elements.map(e => ({ id: e.id, name: e.tags.name, level: +e.tags.admin_level || 0, parent: e.tags['is_in'] || e.tags['addr:province'] || '' }))
      .sort((a, b) => a.level - b.level);
  }
  async function areaGeometry(relId) {
    const d = await overpass(`[out:json][timeout:90];rel(${relId});out body;>;out skel qt;`);
    const gj = root.osmtogeojson(d);
    const f = gj.features.find(x => /Polygon/.test(x.geometry.type));
    if (!f) throw new Error('Không có đường ranh giới');
    return f.geometry;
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

  // road length (km) inside a polygon, using a grid of segment midpoints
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
        for (const m of grid.get(x + ':' + y) || []) if (m[0] >= b[0] && m[0] <= b[2] && m[1] >= b[1] && m[1] <= b[3] && T.booleanPointInPolygon([m[0], m[1]], poly)) L += m[2];
      return L;
    };
  };

  // group adjacent cells into territories of about `target` m²
  function group(cells, target) {
    const keyOf = p => p[0].toFixed(6) + ',' + p[1].toFixed(6);
    const edgeOwners = new Map();
    cells.forEach((c, i) => {
      c.properties.i = i; c.properties.a = T.area(c); c.properties.ctr = T.centroid(c).geometry.coordinates;
      for (const ring of c.geometry.coordinates) for (let j = 1; j < ring.length; j++) {
        const k = [keyOf(ring[j - 1]), keyOf(ring[j])].sort().join('|');
        if (!edgeOwners.has(k)) edgeOwners.set(k, new Set()); edgeOwners.get(k).add(i);
      }
    });
    const nb = cells.map(() => new Set());
    for (const s of edgeOwners.values()) if (s.size > 1) for (const a of s) for (const b of s) if (a !== b) nb[a].add(b);
    const gid = new Array(cells.length).fill(-1); const groups = [];
    const orderIdx = cells.map((c, i) => i).sort((a, b) => cells[b].properties.ctr[1] - cells[a].properties.ctr[1] || cells[a].properties.ctr[0] - cells[b].properties.ctr[0]);
    for (const s of orderIdx) {
      if (gid[s] >= 0) continue;
      const g = { cells: [s], area: cells[s].properties.a }; gid[s] = groups.length; groups.push(g);
      const front = [...nb[s]];
      while (g.area < target && front.length) {
        // nearest free neighbour to the seed
        front.sort((a, b) => T.distance(cells[s].properties.ctr, cells[a].properties.ctr) - T.distance(cells[s].properties.ctr, cells[b].properties.ctr));
        const n = front.shift(); if (gid[n] >= 0) continue;
        if (g.area + cells[n].properties.a > target * 1.6) continue;
        gid[n] = gid[s]; g.cells.push(n); g.area += cells[n].properties.a;
        for (const m of nb[n]) if (gid[m] < 0) front.push(m);
      }
    }
    // fold tiny groups into a neighbouring group
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi]; if (g.dead || g.area >= target * 0.35) continue;
      let best = -1, ba = Infinity;
      for (const c of g.cells) for (const n of nb[c]) { const h = gid[n]; if (h !== gi && !groups[h].dead && groups[h].area < ba) { best = h; ba = groups[h].area; } }
      if (best < 0) continue;
      for (const c of g.cells) gid[c] = best;
      groups[best].cells.push(...g.cells); groups[best].area += g.area; g.dead = true;
    }
    return groups.filter(g => !g.dead).map(g => {
      const fs = g.cells.map(i => cells[i]);
      let u = fs[0];
      try { if (fs.length > 1) u = T.union(T.featureCollection(fs)); } catch (e) { u = T.combine(T.featureCollection(fs)).features[0]; }
      const names = {}; for (const f of fs) for (const [k, v] of Object.entries(f.properties.names || {})) names[k] = (names[k] || 0) + v;
      return { geom: u.geometry, names };
    });
  }

  // Main entry: boundary (GeoJSON Polygon/MultiPolygon geometry) → territories [{num,name,geom}]
  async function build(boundary, say = () => {}, size = 1) {
    const area = T.feature(boundary);
    const bb = bboxStr(area);
    say('Đang tải đường lớn', 0.05);
    const major = await root.Geo.overpass(`[out:json][timeout:180];way["highway"~"^(${MAJOR})$"](${bb});out body;>;out skel qt;`, n => say('Đang tải đường lớn · {n} MB', 0.1, { n: (n / 1e6).toFixed(1) }));
    say('Đang tìm các ô giữa đường lớn', 0.2);
    const supers = clipCells(graphFaces(major, area), area);
    say('Có {n} ô lớn. Đang tải đường nhỏ', 0.3, { n: supers.length });
    const minor = await root.Geo.overpass(`[out:json][timeout:240];way["highway"~"^(${MAJOR}|${MINOR})$"](${bb});out body;>;out skel qt;`, n => say('Đang tải đường nhỏ · {n} MB', 0.4, { n: (n / 1e6).toFixed(1) }));
    const L = lenKm(minor);
    const minorFaces = graphFaces(minor, area);
    // index minor faces by centroid for quick lookup per super block
    const mf = minorFaces.map(f => ({ f, c: T.centroid(f).geometry.coordinates }));
    const out = [];
    for (let i = 0; i < supers.length; i++) {
      say('Đang chia ô {a} trên {b}', 0.5 + 0.45 * i / supers.length, { a: i + 1, b: supers.length });
      if (i % 5 === 0) await new Promise(r => setTimeout(r));
      const sb = supers[i], km2 = T.area(sb) / 1e6;
      const dens = L(sb) / Math.max(km2, 0.01);            // km of road per km²
      const target = size * Math.min(8, Math.max(0.15, 100 / Math.max(dens, 2) ** 2)) * 1e6; // dense town → small, countryside → large
      if (km2 * 1e6 <= target * 1.5) { out.push({ geom: sb.geometry, names: sb.properties.names || {}, target }); continue; }
      const b = T.bbox(sb);
      const inside = mf.filter(o => o.c[0] >= b[0] && o.c[0] <= b[2] && o.c[1] >= b[1] && o.c[1] <= b[3] && T.booleanPointInPolygon(o.c, sb)).map(o => o.f);
      const cells = inside.length ? clipCells(inside, sb) : [sb];
      for (const g of group(cells, target)) out.push({ ...g, target });
    }
    say('Đang gộp các mảnh nhỏ', 0.96);
    return number(absorbSmall(out));
  }

  // merge pieces smaller than minArea m² into the touching neighbour with the smallest area
  function absorbSmall(list) {
    const it = list.map(t => ({ ...t, f: T.feature(t.geom), a: T.area(T.feature(t.geom)), b: T.bbox(T.feature(t.geom)) }));
    const near = (x, y) => !(x.b[2] < y.b[0] || y.b[2] < x.b[0] || x.b[3] < y.b[1] || y.b[3] < x.b[1]);
    const small = s => s.a < Math.max(40000, (s.target || 0) * 0.6);
    for (let pass = 0; pass < 12; pass++) {
      let changed = false;
      it.sort((a, b) => a.a - b.a);
      for (const s of it) {
        if (s.dead || !small(s)) continue;
        const cand = it.filter(o => o !== s && !o.dead && near(s, o) && T.booleanIntersects(s.f, o.f)).sort((a, b) => a.a - b.a);
        if (!cand.length) continue;
        const o = cand[0];
        if (s.a >= 40000 && o.a + s.a > Math.max(o.target || 0, s.target || 0) * 1.8) continue;
        let u = null;
        try { u = T.union(T.featureCollection([o.f, s.f])); } catch (e) {}
        if (!u) continue;
        o.f = T.feature(u.geometry); o.geom = u.geometry; o.a += s.a; o.b = T.bbox(o.f); o.target = Math.max(o.target || 0, s.target || 0);
        for (const [k, v] of Object.entries(s.names || {})) o.names[k] = (o.names[k] || 0) + v;
        s.dead = true; changed = true;
      }
      if (!changed) break;
    }
    return it.filter(t => !t.dead).map(t => ({ geom: t.geom, names: t.names || {} }));
  }

  function number(list) {
    const rows = list.map(t => ({ ...t, c: T.centroid(T.feature(t.geom)).geometry.coordinates }));
    const band = 0.012; // about 1.3 km rows, numbered north to south, west to east
    const maxLat = Math.max(...rows.map(r => r.c[1]));
    rows.sort((a, b) => Math.floor((maxLat - a.c[1]) / band) - Math.floor((maxLat - b.c[1]) / band) || a.c[0] - b.c[0]);
    const w = String(rows.length).length < 2 ? 2 : String(rows.length).length;
    return rows.map((r, i) => ({
      num: String(i + 1).padStart(w, '0'),
      name: Object.entries(r.names || {}).sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]).join(' – '),
      geom: simplify(r.geom),
    }));
  }
  const simplify = g => { try { return T.truncate(T.feature(g), { precision: 6 }).geometry; } catch (e) { return g; } }; // no simplify: neighbours must keep identical edges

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
  function boundaryNames(geom, majorData) { return ''; }

  root.Geo = { overpass, searchAreas, areaGeometry, build, split, merge, graphFaces, clipCells, group, number };
})(typeof window !== 'undefined' ? window : globalThis);
