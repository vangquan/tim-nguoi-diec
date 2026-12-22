// Bút vẽ ranh giới: một nét vẽ nguệch ngoạc được dò thành đường chạy dọc các con đường đang thấy trên bản đồ.
// How it works: the stroke is matched to the road network (as GPS traces are matched to roads). Staying near the
// stroke is cheap, big roads are cheaper than small ones, and where there is no road the line follows the stroke itself.
(function (root) {
  const T = root.turf, G = root.Geo;
  const TE = 4096, W = TE * 16384; // world size in level-14 tile units
  const toX = l => (l + 180) / 360 * W, toY = a => (1 - Math.log(Math.tan(a * Math.PI / 180) + 1 / Math.cos(a * Math.PI / 180)) / Math.PI) / 2 * W;
  const lon = X => X / W * 360 - 180, lat = Y => Math.atan(Math.sinh(Math.PI * (1 - 2 * Y / W))) * 180 / Math.PI;
  const ll = p => [+lon(p[0]).toFixed(7), +lat(p[1]).toFixed(7)];
  const unitM = Y => 40075016.7 * Math.cos(lat(Y) * Math.PI / 180) / W; // metres per unit

  // which lines can be followed depends on how far the map is zoomed in: what you see is what it follows
  const levelOf = zoom => zoom < 13 ? { tz: 12, cost: { motorway: 1, trunk: 1, primary: 1, secondary: 1.1, tertiary: 1.35, river: 1.5, rail: 1.6, canal: 3, minor: 5 } }
    : zoom < 15.2 ? { tz: 13, cost: { motorway: 1, trunk: 1, primary: 1, secondary: 1.03, tertiary: 1.08, river: 1.25, rail: 1.35, minor: 1.4, canal: 1.6, service: 3 } }
    : { tz: 14, cost: { motorway: 1, trunk: 1, primary: 1, secondary: 1, tertiary: 1, river: 1.2, rail: 1.3, minor: 1.1, canal: 1.3, service: 1.5, track: 1.6, path: 1.8 } };
  const FREE = 7; // following the hand-drawn line where there is no road

  // ---- one map tile as a little road graph, crossings joined ----
  const tiles = new Map();
  function tile(z, x, y) {
    const k = z + '/' + x + '/' + y; if (tiles.has(k)) return tiles.get(k);
    const job = (async () => {
      const url = (await G.tileTemplate()).replace('{z}', z).replace('{x}', x).replace('{y}', y);
      let buf = null;
      for (let i = 0; i < 3 && !buf; i++) { try { const r = await fetch(url); if (r.ok) buf = await r.arrayBuffer(); else if (r.status === 404 || r.status === 204) buf = new ArrayBuffer(0); } catch (e) {} if (!buf) await new Promise(ok => setTimeout(ok, 700 * (i + 1))); }
      if (!buf) throw new Error('Không tải được bản đồ');
      return parse(new root.VectorTile(new root.Pbf(new Uint8Array(buf))), z, x, y);
    })();
    tiles.set(k, job); job.catch(() => tiles.delete(k));
    if (tiles.size > 160) tiles.delete(tiles.keys().next().value);
    return job;
  }
  function parse(vt, z, x, y) {
    const s = 1 << (14 - z), segs = []; // [x1,y1,x2,y2,class]
    const take = (layer, cls) => {
      const L = vt.layers[layer]; if (!L) return;
      for (let i = 0; i < L.length; i++) {
        const f = L.feature(i), c = f.type === 2 && cls(f.properties); if (!c) continue;
        for (const ln of f.loadGeometry()) for (const l of G.clipLine(ln.map(q => [q.x, q.y]))) for (let j = 1; j < l.length; j++) {
          const a = [Math.round(l[j - 1][0]), Math.round(l[j - 1][1])], b = [Math.round(l[j][0]), Math.round(l[j][1])];
          if (a[0] !== b[0] || a[1] !== b[1]) segs.push([a[0], a[1], b[0], b[1], c]);
        }
      }
    };
    take('transportation', p => p.brunnel === 'tunnel' && p.class === 'rail' ? null : /^(motorway|trunk|primary|secondary|tertiary)$/.test(p.class) ? p.class + (p.ramp ? '+' : '') : /^(minor|service|track|rail)$/.test(p.class) ? (p.service && p.class !== 'track' ? null : p.class) : p.class === 'path' ? 'path' : null);
    take('waterway', p => p.class === 'river' ? 'river' : p.class === 'canal' ? 'canal' : null);
    // split where lines cross without sharing a point
    const C = 64, grid = new Map(), cut = segs.map(() => null);
    segs.forEach((g, i) => { for (let a = Math.min(g[0], g[2]) >> 6; a <= Math.max(g[0], g[2]) >> 6; a++) for (let b = Math.min(g[1], g[3]) >> 6; b <= Math.max(g[1], g[3]) >> 6; b++) { const k = a * 4096 + b; const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); } });
    const done = new Set();
    for (const l of grid.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const A = segs[l[i]], B = segs[l[j]];
      if ((A[0] === B[0] && A[1] === B[1]) || (A[0] === B[2] && A[1] === B[3]) || (A[2] === B[0] && A[3] === B[1]) || (A[2] === B[2] && A[3] === B[3])) continue;
      if (Math.max(A[0], A[2]) < Math.min(B[0], B[2]) || Math.max(B[0], B[2]) < Math.min(A[0], A[2]) || Math.max(A[1], A[3]) < Math.min(B[1], B[3]) || Math.max(B[1], B[3]) < Math.min(A[1], A[3])) continue;
      const pk = l[i] < l[j] ? l[i] * 1e6 + l[j] : l[j] * 1e6 + l[i]; if (done.has(pk)) continue; done.add(pk);
      const dx = A[2] - A[0], dy = A[3] - A[1], ex = B[2] - B[0], ey = B[3] - B[1], d = dx * ey - dy * ex; if (!d) continue;
      const u = ((B[0] - A[0]) * ey - (B[1] - A[1]) * ex) / d, v = ((B[0] - A[0]) * dy - (B[1] - A[1]) * dx) / d;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      const p = [Math.round(A[0] + u * dx), Math.round(A[1] + u * dy)];
      (cut[l[i]] ||= []).push([u, p]); (cut[l[j]] ||= []).push([v, p]);
    }
    const out = [];
    segs.forEach((g, i) => {
      const pts = [[g[0], g[1]], ...(cut[i] || []).sort((a, b) => a[0] - b[0]).map(c => c[1]), [g[2], g[3]]];
      for (let j = 1; j < pts.length; j++) { const a = pts[j - 1], b = pts[j]; if (a[0] !== b[0] || a[1] !== b[1]) out.push([(x * TE + a[0]) * s, (y * TE + a[1]) * s, (x * TE + b[0]) * s, (y * TE + b[1]) * s, g[4]]); }
    });
    return out;
  }

  // ---- the stroke ----
  const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function resample(pts, step) {
    const out = [pts[0]]; let left = step;
    for (let i = 1; i < pts.length; i++) {
      let a = pts[i - 1]; const b = pts[i]; let d = D(a, b);
      while (d >= left) { const t = left / d; a = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; out.push(a); d = D(a, b); left = step; }
      left -= d;
    }
    if (D(out[out.length - 1], pts[pts.length - 1]) > step * 0.3 || out.length < 2) out.push(pts[pts.length - 1]);
    return out;
  }
  const smooth = (p, closed) => p.map((q, i) => { if (!closed && (i === 0 || i === p.length - 1)) return q; const n = p.length, a = p[(i - 1 + n) % n], b = p[(i + 1) % n]; return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4]; });

  function untongue(pts, wide) {
    const out = [], c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + D(pts[i - 1], pts[i])); const all = c[c.length - 1];
    for (let i = 0; i < pts.length; i++) {
      out.push(pts[i]); let to = 0;
      for (let j = i + 2; j < pts.length && c[j] - c[i] < all * 0.25; j++) { if (c[j] - c[i] < 3 * wide || D(pts[i], pts[j]) > wide) continue; let A = 0; for (let k = i; k <= j; k++) { const p = pts[k], q = pts[k === j ? i : k + 1]; A += p[0] * q[1] - q[0] * p[1]; } if (Math.abs(A) / 2 < wide * (c[j] - c[i]) / 2) to = j; }
      if (to) i = to - 1;
    }
    return out;
  }

  class Heap { // smallest first
    constructor() { this.k = []; this.v = []; }
    push(k, v) { const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v); while (i) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; }
    pop() { const K = this.k, V = this.v, rk = K[0], rv = V[0], k = K.pop(), v = V.pop(), n = K.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = k; V[i] = v; } return [rk, rv]; }
    get size() { return this.k.length; }
  }

  // a hand is easily 20-30 pixels off, so that much costs little; further away it gets costly quickly
  const far = r => 1 + 0.22 * r * r + 0.06 * r ** 4;

  // stroke: [[lng,lat],...]; o: {mpp: metres per screen pixel, zoom, closed, from, to: fixed end points, sigma: metres}
  // returns {line: [[lng,lat],...], road: share of the line that follows a road}
  async function trace(stroke, o) {
    const lv = levelOf(o.zoom), um = unitM(toY(stroke[0][1]));
    const sig = (o.sigma || Math.min(o.mpp * 15, 420)) / um, reach = sig * 3;
    let raw = stroke.map(p => [toX(p[0]), toY(p[1])]);
    if (o.from) raw.unshift([toX(o.from[0]), toY(o.from[1])]);
    if (o.to) raw.push([toX(o.to[0]), toY(o.to[1])]);
    if (o.closed) raw.push(raw[0]);
    let S = resample(raw, sig * 0.5); if (o.closed && S.length > 2) S.pop();
    S = smooth(smooth(S, o.closed), o.closed);
    if (S.length < 2) return null;

    // tiles along the stroke only
    const tk = new Set(), ts = TE * (1 << (14 - lv.tz));
    for (const p of S) for (const dx of [-reach, 0, reach]) for (const dy of [-reach, 0, reach]) tk.add(Math.floor((p[0] + dx) / ts) + '/' + Math.floor((p[1] + dy) / ts));
    const segs = (await Promise.all([...tk].map(k => tile(lv.tz, ...k.split('/').map(Number)))));

    // distance from any point to the stroke, by grid
    const grid = new Map(), nS = S.length, last = o.closed ? nS : nS - 1;
    for (let i = 0; i < last; i++) { const a = S[i], b = S[(i + 1) % nS], c = Math.floor((a[0] + b[0]) / 2 / reach) * 1e7 + Math.floor((a[1] + b[1]) / 2 / reach); const l = grid.get(c); if (l) l.push(i); else grid.set(c, [i]); }
    const dist = (X, Y) => {
      const cx = Math.floor(X / reach), cy = Math.floor(Y / reach); let m = Infinity;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of grid.get((cx + i) * 1e7 + cy + j) || []) {
        const a = S[k], b = S[(k + 1) % nS], vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy; let t = L ? ((X - a[0]) * vx + (Y - a[1]) * vy) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = (X - a[0] - t * vx) ** 2 + (Y - a[1] - t * vy) ** 2; if (d < m) m = d;
      }
      return Math.sqrt(m);
    };

    // graph of the roads near the stroke
    const P = [], adj = [], ids = new Map();
    const node = (X, Y) => { const k = X * 134217728 + Y; let i = ids.get(k); if (i === undefined) { i = P.length; ids.set(k, i); P.push([X, Y]); adj.push([]); } return i; };
    const link = (a, b, w, road) => { if (a === b) return; adj[a].push([b, w, road]); adj[b].push([a, w, road]); };
    const maxE = sig * 0.6, edgeNodes = [];
    for (const list of segs) for (const g of list) {
      const ramp = g[4].endsWith('+'), c = lv.cost[ramp ? g[4].slice(0, -1) : g[4]]; if (!c) continue;
      const mx = (g[0] + g[2]) / 2, my = (g[1] + g[3]) / 2, L = Math.hypot(g[2] - g[0], g[3] - g[1]);
      if (dist(mx, my) > reach + L / 2) continue;
      const n = Math.ceil(L / maxE); let pa = node(g[0], g[1]);
      for (let k = 1; k <= n; k++) {
        const X = k === n ? g[2] : Math.round(g[0] + (g[2] - g[0]) * k / n), Y = k === n ? g[3] : Math.round(g[1] + (g[3] - g[1]) * k / n), pb = node(X, Y), a = P[pa];
        const d = dist((a[0] + X) / 2, (a[1] + Y) / 2);
        if (d < reach) link(pa, pb, Math.hypot(X - a[0], Y - a[1]) * c * (ramp ? 1.8 : 1) * far(d / sig), 1);
        pa = pb;
      }
      for (const e of [[g[0], g[1]], [g[2], g[3]]]) if (e[0] % ts === 0 || e[1] % ts === 0) edgeNodes.push(node(e[0], e[1]));
    }
    // the same road can end a few metres apart on the two sides of a tile edge: join those ends
    { const c = new Map(); for (const i of new Set(edgeNodes)) { const p = P[i], k = Math.floor(p[0] / 24) + ':' + Math.floor(p[1] / 24); (c.get(k) || c.set(k, []).get(k)).push(i); }
      for (const [k, l] of c) { const [a, b] = k.split(':').map(Number); for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1], [1, -1]]) for (const j of c.get((a + x) + ':' + (b + y)) || []) for (const i of l) if (i !== j && D(P[i], P[j]) < 20) link(i, j, D(P[i], P[j]), 1); } }
    const nRoad = P.length;
    const ngrid = new Map(); for (let i = 0; i < nRoad; i++) if (adj[i].length) { const k = Math.floor(P[i][0] / reach) * 1e7 + Math.floor(P[i][1] / reach); (ngrid.get(k) || ngrid.set(k, []).get(k)).push(i); }
    const near = (p, r) => { const out = [], cx = Math.floor(p[0] / reach), cy = Math.floor(p[1] / reach); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const n of ngrid.get((cx + i) * 1e7 + cy + j) || []) { const d = D(P[n], p); if (d <= r) out.push([d, n]); } return out.sort((a, b) => a[0] - b[0]); };
    // the stroke itself, for stretches without roads
    const first = P.length; S.forEach(p => { P.push([Math.round(p[0]), Math.round(p[1])]); adj.push([]); });
    for (let i = 0; i < last; i++) link(first + i, first + (i + 1) % nS, D(S[i], S[(i + 1) % nS]) * FREE, 0);
    S.forEach((p, i) => { for (const [d, n] of near(p, reach).slice(0, 4)) link(first + i, n, d * FREE * 1.1 + sig * 0.15, 0); });
    const ends = [o.from ? first : undefined, o.to ? first + nS - 1 : undefined];

    // ---- best route through "gates" along the stroke, one spread per gate ----
    const gateEvery = 3, all = []; for (let i = 0; i < nS; i += gateEvery) all.push(i);
    if (!o.closed && all[all.length - 1] !== nS - 1) all.push(nS - 1);
    const cands = i => { // places level with this gate
      const p = S[i], out = [[first + i, sig * 0.6]], got = [];
      for (const [d, n] of near(p, reach * 0.95)) { if (got.length > 24) break; const q = P[n]; if (got.some(k => D(P[k], q) < sig * 0.25)) continue; got.push(n); out.push([n, 0.2 * d]); }
      return out;
    };
    const route = (gates, s0, s1) => {
      let cur = s0 === undefined ? new Map(cands(gates[0])) : new Map([[s0, 0]]);
      const back = [];
      for (let k = 1; k < gates.length; k++) {
        const lastG = k === gates.length - 1, goal = lastG && s1 !== undefined ? [[s1, 0]] : cands(gates[k]);
        const want = new Map(goal), best = new Map(), prev = new Map(), H = new Heap(), done = new Set(); let need = want.size;
        for (const [n, c] of cur) { best.set(n, c); prev.set(n, -1); H.push(c, n); }
        const mid = S[gates[k]], lim = reach * 1.8 + sig * gateEvery;
        while (H.size && need) {
          const [c, n] = H.pop(); if (done.has(n)) continue; done.add(n); if (want.has(n)) need--;
          for (const [m, w] of adj[n]) { if (done.has(m) || D(P[m], mid) > lim) continue; const v = c + w; if (v < (best.get(m) ?? Infinity)) { best.set(m, v); prev.set(m, n); H.push(v, m); } }
        }
        const nx = new Map(); for (const [n, e] of want) if (done.has(n)) nx.set(n, best.get(n) + e);
        if (!nx.size) return null;
        back.push(prev); cur = nx;
      }
      let n = [...cur].sort((a, b) => a[1] - b[1])[0][0]; const path = [n], at = [n];
      for (let k = back.length - 1; k >= 0; k--) { while (back[k].get(n) !== -1) { n = back[k].get(n); path.push(n); } at.push(n); }
      return { path: path.reverse(), at: at.reverse() };
    };
    let res;
    if (o.closed) { // settle one point half way round, then go all the way round from it and back to it
      const h = all.length >> 1, r1 = route(all); if (!r1) return null;
      res = route([...all.slice(h), ...all.slice(0, h), all[h]], r1.at[h], r1.at[h]);
    } else res = route(all, ends[0], ends[1]);
    if (!res) return null;

    // drop there-and-back spurs and small loops: a place visited twice keeps only the longer way round
    let path = res.path; const cum = [0]; const total = () => { let s = 0; for (let i = 1; i < path.length; i++) s += D(P[path[i - 1]], P[path[i]]); return s; };
    const TT = total(), clean = [], pos = new Map(), len = [];
    for (const n of (o.closed ? path.slice(0, -1) : path)) {
      if (pos.has(n)) { const i = pos.get(n), loop = len[len.length - 1] + D(P[clean[clean.length - 1]], P[n]) - len[i]; if (!o.closed || loop < TT * 0.45) { for (let k = clean.length - 1; k > i; k--) pos.delete(clean[k]); clean.length = i + 1; len.length = i + 1; continue; } }
      len.push(clean.length ? len[len.length - 1] + D(P[clean[clean.length - 1]], P[n]) : 0); pos.set(n, clean.length); clean.push(n);
    }
    let onRoad = 0, tot = 0; for (let i = 1; i < clean.length; i++) { const d = D(P[clean[i - 1]], P[clean[i]]); tot += d; if (clean[i] < nRoad && clean[i - 1] < nRoad) onRoad += d; }
    // out along one side of a wide road and back along the other: cut that thin tongue off
    let pts = clean.map(n => P[n]);
    pts = untongue(pts, Math.max(38 / um, sig * 0.12));
    // leave out points on a straight run
    const slim = pts.filter((p, i) => { if (i === 0 || i === pts.length - 1) return true; const a = pts[i - 1], b = pts[i + 1], L = D(a, b); return !L || Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L > 0.7; });
    const line = slim.map(ll); if (o.closed) line.push(line[0]);
    if (o.from) line[0] = o.from; if (o.to) line[line.length - 1] = o.to;
    return { line, road: tot ? onRoad / tot : 0 };
  }

  // ---- turning lines into areas ----
  const area = f => f ? T.area(f) : 0;
  function ringToArea(ring) { // even-odd clean-up of a ring that may touch or cross itself; keeps the main part
    if (ring.length < 4) return null;
    const p = T.polygon([ring]); let u = null;
    try { u = T.union(T.featureCollection([p, p])); } catch (e) { try { u = T.featureCollection(T.unkinkPolygon(p).features); u = G.safeUnion(u.features); } catch (x) { return null; } }
    if (!u) return null;
    const parts = T.flatten(u).features.sort((a, b) => area(b) - area(a));
    return parts[0] ? T.feature(G.fillHoles(parts[0].geometry)) : null;
  }
  function tidy(g) {
    if (!g || g.geometry.type !== 'Polygon') return g;
    let r = g.geometry.coordinates[0].slice(0, -1).map(p => [toX(p[0]), toY(p[1])]), bi = 0, bl = 0; for (let i = 0; i < r.length; i++) { const d = D(r[i], r[(i + 1) % r.length]); if (d > bl) { bl = d; bi = i + 1; } }
    r = [...r.slice(bi), ...r.slice(0, bi)]; const o = untongue(r, 38 / unitM(r[0][1])); if (o.length === r.length || o.length < 3) return g;
    const c = o.map(ll); c.push(c[0]); const h = ringToArea(c);
    return h && Math.abs(area(h) - area(g)) < 0.05 * area(g) ? T.feature({ type: 'Polygon', coordinates: [h.geometry.coordinates[0], ...g.geometry.coordinates.slice(1)] }) : g;
  }
  const lineLen = l => T.length(T.lineString(l)) * 1000;
  // straight stroke as drawn (no roads), lightly tidied
  const plain = (stroke, o) => { let l = [...(o.from ? [o.from] : []), ...stroke, ...(o.to ? [o.to] : [])]; if (o.closed) l.push(l[0]); return { line: l.length > 3 ? T.simplify(T.lineString(l), { tolerance: o.mpp * 1.2 / 111320, highQuality: true }).geometry.coordinates : l, road: 0 }; };
  const run = async (stroke, o) => (o.snap === false ? null : await trace(stroke, o)) || plain(stroke, o);

  // what one stroke means. Returns {kind, line, geom?, delta?}:
  //  no area yet: a stroke that comes back to its start closes the area; otherwise it stays open and the next stroke goes on from it
  //  with an area: a stroke that starts and ends at the edge becomes the new edge there; a loop adds (outside) or removes (inside)
  async function stroke(pts, o) { // o: {mpp, zoom, snap, geom, open, preview}
    const L = lineLen(pts), gap = T.distance(pts[0], pts[pts.length - 1]) * 1000, px = o.mpp;
    if (!o.geom) {
      if (o.open) { // go on with the open line from whichever of its ends is nearer
        let open = o.open; const e = [open[0], open[open.length - 1]], d = (a, b) => T.distance(a, b) * 1000, s = pts[0], z = pts[pts.length - 1];
        const m = Math.min(d(e[0], s), d(e[1], s), d(e[0], z), d(e[1], z));
        if (!o.close && (m === d(e[0], s) || m === d(e[0], z))) open = open.slice().reverse();
        if (!o.close && d(open[open.length - 1], z) < d(open[open.length - 1], s)) pts = pts.slice().reverse();
        const tail = open[open.length - 1], close = o.close || d(pts[pts.length - 1], open[0]) < Math.max(60 * px, 0.08 * (L + lineLen(open))) && L > 40 * px;
        const r = await run(pts, { ...o, from: tail, to: close ? open[0] : null });
        const line = [...open, ...r.line.slice(1)];
        if (!close) return { kind: 'open', line };
        const g = tidy(ringToArea(line)); return { kind: 'new', line, geom: g && g.geometry };
      }
      if (gap < Math.max(50 * px, 0.22 * L)) { const r = await run(pts, { ...o, closed: true }), g = ringToArea(r.line); return { kind: 'new', line: r.line, geom: g && g.geometry }; }
      const r = await run(pts, o); return { kind: 'open', line: r.line };
    }
    // with an area: find the edge the stroke works on
    const F = T.feature(o.geom), polys = T.flatten(F).features;
    let bi = -1, bd = Infinity; const A0 = pts[0], B0 = pts[pts.length - 1];
    polys.forEach((p, i) => { const r = T.lineString(p.geometry.coordinates[0]), d = Math.max(T.pointToLineDistance(A0, r), T.pointToLineDistance(B0, r)); if (d < bd) { bd = d; bi = i; } });
    const ring = polys[bi].geometry.coordinates[0], RL = T.lineString(ring);
    const near = q => { const n = T.nearestPointOnLine(RL, q); return { pt: n.geometry.coordinates, i: n.properties.index, d: T.distance(q, n) * 1000 }; };
    let a = near(A0), b = near(B0), mid = pts; const tol = 45 * px;
    const isLoop = gap < Math.max(36 * px, 0.15 * L);
    if (!isLoop) {
      // an end that overshoots the edge is trimmed at the crossing
      const outside = pts.map(p => T.booleanPointInPolygon(p, polys[bi]));
      let i0 = 0, i1 = pts.length - 1;
      if (a.d > tol) for (let i = 1; i < pts.length; i++) if (outside[i] !== outside[i - 1]) { i0 = i; a = near(pts[i]); break; }
      if (b.d > tol) for (let i = pts.length - 1; i > i0; i--) if (outside[i] !== outside[i - 1]) { i1 = i - 1; b = near(pts[i - 1]); break; }
      if (a.d < 3 * tol && b.d < 3 * tol && i1 > i0 && T.distance(a.pt, b.pt) * 1000 > 8 * px) {
        mid = pts.slice(i0, i1 + 1); if (mid.length < 2) mid = [a.pt, b.pt];
        const r = await run(mid, { ...o, from: a.pt, to: b.pt });
        if (o.preview) return { kind: 'edge', line: r.line };
        // the ring falls into two arcs between the ends; joined with the new line, the larger area is the one meant
        const R = ring.slice(0, -1), n = R.length, arc = (s, e) => { const out = [s.pt]; let i = s.i + 1; const stop = e.i; if (s.i === e.i && T.distance(R[s.i], s.pt) <= T.distance(R[s.i], e.pt)) return [s.pt, e.pt]; for (let k = 0; k < n; k++, i++) { out.push(R[i % n]); if (i % n === stop % n) break; } out.push(e.pt); return out; };
        const c1 = ringToArea([...r.line, ...arc(b, a).slice(1)]), c2 = ringToArea([...r.line.slice().reverse(), ...arc(a, b).slice(1)]);
        let g = tidy(area(c1) >= area(c2) ? c1 : c2); if (!g) return { kind: 'none' };
        const holes = polys[bi].geometry.coordinates.slice(1).filter(h => T.area(T.polygon([h])) > 3000);
        if (holes.length) { try { g = T.difference(T.featureCollection([g, ...holes.map(h => T.polygon([h]))])) || g; } catch (e) {} }
        const res = G.safeUnion([g, ...polys.filter((_, i) => i !== bi)]);
        return { kind: 'edge', line: r.line, geom: res.geometry, delta: area(res) - area(F) };
      }
    }
    const r = await run(pts, { ...o, closed: true });
    const g = ringToArea(r.line); if (!g) return { kind: 'none' };
    if (o.preview) return { kind: 'loop', line: r.line };
    let inA = 0; try { inA = area(T.intersect(T.featureCollection([g, F]))); } catch (e) {}
    const cutIt = inA > 0.5 * area(g);
    let res = null; try { res = cutIt ? T.difference(T.featureCollection([F, g])) : G.safeUnion([F, g]); } catch (e) { return { kind: 'none' }; }
    if (res) res = T.feature(G.fillHoles(res.geometry));
    return { kind: 'loop', line: r.line, geom: res ? res.geometry : null, delta: area(res) - area(F) };
  }

  // move the whole outline (for example of chosen wards) onto the main roads around it
  async function toRoads(geom) {
    const parts = [];
    for (const p of T.flatten(T.feature(geom)).features) {
      const A = area(p); if (A < 2e4) continue;
      let g = null; try { const r = await trace(p.geometry.coordinates[0].slice(0, -1), { zoom: 12.5, mpp: 20, sigma: Math.min(260, Math.sqrt(A) * 0.06), closed: true }); g = r && ringToArea(r.line); } catch (e) { if (/bản đồ/.test(e.message)) throw e; }
      parts.push(g && area(g) > 0.6 * A && area(g) < 1.5 * A ? g : p);
    }
    const u = G.safeUnion(parts); return u ? G.fillHoles(u.geometry) : geom;
  }
  // which named roads the outline runs along, by side: {N: ['QL.6', ...], E, S, W}
  const nameTiles = new Map();
  function nameTile(x, y) {
    const k = x + '/' + y; if (nameTiles.has(k)) return nameTiles.get(k);
    const job = (async () => {
      const r = await fetch((await G.tileTemplate()).replace('{z}', 14).replace('{x}', x).replace('{y}', y)); if (!r.ok) return [];
      const vt = new root.VectorTile(new root.Pbf(new Uint8Array(await r.arrayBuffer()))), out = [];
      const add = (layer, big) => { const L = vt.layers[layer]; if (L) for (let i = 0; i < L.length; i++) { const f = L.feature(i), p = f.properties, nm = p.name || p.ref; if (f.type !== 2 || !nm || (layer === 'waterway' && !/river|canal/.test(p.class))) continue; const w = big[p.class] || 3; for (const ln of f.loadGeometry()) for (let j = 1; j < ln.length; j++) out.push([x * TE + ln[j - 1].x, y * TE + ln[j - 1].y, x * TE + ln[j].x, y * TE + ln[j].y, nm, w]); } };
      add('transportation_name', { motorway: 1, trunk: 1, primary: 1, secondary: 1.2, tertiary: 1.4, minor: 2 }); add('waterway', { river: 1.5, canal: 2 });
      return out;
    })();
    nameTiles.set(k, job); job.catch(() => nameTiles.delete(k)); return job;
  }
  async function sides(geom) {
    const p = T.flatten(T.feature(geom)).features.sort((a, b) => area(b) - area(a))[0], ring = p.geometry.coordinates[0].map(q => [toX(q[0]), toY(q[1])]);
    const um = unitM(ring[0][1]), step = 80 / um, S = resample(ring, step), ts = TE, tk = new Set(S.map(q => Math.floor(q[0] / ts) + '/' + Math.floor(q[1] / ts)));
    const list = (await Promise.all([...tk].map(k => nameTile(...k.split('/').map(Number))))).flat(), C = 200, grid = new Map();
    for (const g of list) for (let a = Math.floor(Math.min(g[0], g[2]) / C); a <= Math.floor(Math.max(g[0], g[2]) / C); a++) for (let b = Math.floor(Math.min(g[1], g[3]) / C); b <= Math.floor(Math.max(g[1], g[3]) / C); b++) { const k = a * 1e7 + b; (grid.get(k) || grid.set(k, []).get(k)).push(g); }
    let sgn = 0; for (let i = 1; i < ring.length; i++) sgn += (ring[i][0] - ring[i - 1][0]) * (ring[i][1] + ring[i - 1][1]);
    const got = { N: new Map(), E: new Map(), S: new Map(), W: new Map() }, lim = 30 / um;
    for (let i = 1; i < S.length; i++) {
      const a = S[i - 1], b = S[i], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L = D(a, b); if (!L) continue;
      const cx = Math.floor(m[0] / C), cy = Math.floor(m[1] / C); let best = null, bd = Infinity;
      for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const g of grid.get((cx + u) * 1e7 + cy + v) || []) {
        const vx = g[2] - g[0], vy = g[3] - g[1], l2 = vx * vx + vy * vy; if (!l2) continue; if (Math.abs((b[0] - a[0]) * vx + (b[1] - a[1]) * vy) < 0.8 * L * Math.sqrt(l2)) continue; // same direction only
        const t = Math.max(0, Math.min(1, ((m[0] - g[0]) * vx + (m[1] - g[1]) * vy) / l2)), d = Math.hypot(m[0] - g[0] - t * vx, m[1] - g[1] - t * vy); if (d < lim && d * g[5] < bd) { bd = d * g[5]; best = g[4]; }
      }
      if (!best) continue;
      const nx = (sgn > 0 ? -1 : 1) * (b[1] - a[1]), ny = (sgn > 0 ? 1 : -1) * (b[0] - a[0]); // outward, y grows southward
      const side = Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 'E' : 'W') : (ny > 0 ? 'S' : 'N');
      got[side].set(best, (got[side].get(best) || 0) + L * um);
    }
    const out = {}; for (const k in got) { const sum = [...got[k].values()].reduce((a, b) => a + b, 0); out[k] = [...got[k]].filter(x => x[1] > 300 && x[1] > sum * 0.1).sort((a, b) => b[1] - a[1]).slice(0, 4).map(x => x[0]); }
    return out;
  }
  // fetch the tiles in view ahead of the first stroke
  async function warm(b, zoom) {
    const tz = levelOf(zoom).tz, k = 1 << (14 - tz), f = v => Math.floor(v / TE / k), out = [];
    for (let x = f(toX(b[0])); x <= f(toX(b[2])); x++) for (let y = f(toY(b[3])); y <= f(toY(b[1])); y++) out.push([x, y]);
    if (out.length <= 16) await Promise.all(out.map(q => tile(tz, ...q).catch(() => {})));
  }
  Object.assign(G, { warm, trace, stroke, toRoads, ringToArea, sides });
})(typeof self !== 'undefined' ? self : globalThis);
