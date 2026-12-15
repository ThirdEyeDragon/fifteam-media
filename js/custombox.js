// Custom box (Premium): panels cut to any size and put together in 3D. A panel dragged near another snaps flush to it
// (its faces and edges), and snapped panels still move. Sub cutouts, round ports and slot ports go anywhere on a panel.
// The design is kept on this phone. Sizes are in inches inside (shown in inches or cm).
import { meshDrawer, mul4, rotY, trans, persp } from "./box3d.js";
import { tuneOf } from "./boxmath.js";
import { toast, openSheet, closeSheet, pushLayer, dropLayer, confirmDialog } from "./ui.js";

// (lumber as it's sold: its real size, in inches, across and thick)
export const LUMBER = { "2x4": [3.5, 1.5], "2x6": [5.5, 1.5] };
const LIB = "fifteam-customboxes", BOARD = 96;
const KEY = "fifteam-custombox", SNAP = 0.75, TOUCH = 0.02, SEG = 48, EDGE_M = 0.125, HOLE_GAP = 0.25, FOV = (40 * Math.PI) / 180;
const WOOD = [0.74, 0.6, 0.43], WOOD_IN = [0.6, 0.47, 0.32], SEL = [0.82, 0.7, 1.0], SNAPPED = [0.56, 0.92, 0.62];
const LINE = [0.28, 0.19, 0.11, 0.75], LINE_SEL = [0.55, 0.4, 1.0, 1.0], HOLE_SEL = [1.0, 0.85, 0.3, 1.0], GRID = [0.75, 0.72, 0.95, 0.1];
// (the panel's width and height lie along these axes, by the axis its thickness is on: 0 x, 1 y, 2 z)
const PLANE = { 0: [2, 1], 1: [0, 2], 2: [0, 1] };

// ---------------------------------------------------------------------------------------------------- geometry
export const axesOf = (p) => { const [a, b] = PLANE[p.ax]; return p.sw ? [b, a] : [a, b]; };
export function dims(p) { const s = [0, 0, 0], [a, b] = axesOf(p); s[a] = p.w; s[b] = p.h; s[p.ax] = p.t; return s; }
export function boxOf(p, at = p.at) { const s = dims(p); return { lo: [0, 1, 2].map((k) => at[k] - s[k] / 2), hi: [0, 1, 2].map((k) => at[k] + s[k] / 2) }; }
const gapOn = (b, c, k) => Math.max(c.lo[k] - b.hi[k], b.lo[k] - c.hi[k]);
/** Two panels in each other (not just touching). */
export const overlaps = (b, c) => [0, 1, 2].every((k) => gapOn(b, c, k) < -TOUCH);
/** Two panels flush against each other, face to face (or face to edge). */
export function touching(b, c) {
  let flush = 0;
  for (let k = 0; k < 3; k++) { const g = gapOn(b, c, k); if (Math.abs(g) <= TOUCH) flush++; else if (g > TOUCH) return false; }
  return flush === 1;
}

/** A hole's outline (on the panel: u along its width, v along its height, from its middle). */
export function outline(o) {
  if (o.k === "slot") { const w = o.w / 2, hh = o.h / 2; return [[o.u - w, o.v - hh], [o.u + w, o.v - hh], [o.u + w, o.v + hh], [o.u - w, o.v + hh]]; }
  const r = o.d / 2, pts = [];
  for (let i = 0; i < SEG; i++) { const a = (i / SEG) * 2 * Math.PI; pts.push([o.u + r * Math.cos(a), o.v + r * Math.sin(a)]); }
  return pts;
}
const half = (o) => (o.k === "slot" ? [o.w / 2, o.h / 2] : [o.d / 2, o.d / 2]);
const inHole = (o, u, v) => (o.k === "slot" ? Math.abs(u - o.u) <= o.w / 2 && Math.abs(v - o.v) <= o.h / 2 : Math.hypot(u - o.u, v - o.v) <= o.d / 2);
function holesClash(a, b) {
  if (a.k !== "slot" && b.k !== "slot") return Math.hypot(a.u - b.u, a.v - b.v) < a.d / 2 + b.d / 2 + HOLE_GAP;
  if (a.k === "slot" && b.k === "slot") return Math.abs(a.u - b.u) < (a.w + b.w) / 2 + HOLE_GAP && Math.abs(a.v - b.v) < (a.h + b.h) / 2 + HOLE_GAP;
  const [c, s] = a.k === "slot" ? [b, a] : [a, b];
  const dx = Math.max(0, Math.abs(c.u - s.u) - s.w / 2), dy = Math.max(0, Math.abs(c.v - s.v) - s.h / 2);
  return Math.hypot(dx, dy) < c.d / 2 + HOLE_GAP;
}
/** Whether a hole fits there: inside the panel, clear of its other holes. */
export function holeFits(p, o) {
  const [ex, ey] = half(o);
  if (!(ex > 0 && ey > 0)) return false;
  if (Math.abs(o.u) + ex > p.w / 2 - EDGE_M + 1e-9 || Math.abs(o.v) + ey > p.h / 2 - EDGE_M + 1e-9) return false;
  return !p.holes.some((q) => q !== o && q.id !== o.id && holesClash(o, q));
}
/** The holes that are cut (any that no longer fit after the panel shrank: left out until there's room). */
function cutHoles(p) {
  const ok = [];
  for (const o of p.holes) {
    const [ex, ey] = half(o);
    if (Math.abs(o.u) + ex > p.w / 2 - EDGE_M + 1e-9 || Math.abs(o.v) + ey > p.h / 2 - EDGE_M + 1e-9) continue;
    if (ok.some((q) => holesClash(o, q))) continue;
    ok.push(o);
  }
  return ok;
}

/** A panel's face (W x H, from its middle) with holes through it, as triangles ([u, v] three at a time): cut into
 * strips at every corner of every hole, each strip into the pieces between the holes. */
export function faceTris(W, H, polys) {
  const xs = new Set([-W / 2, W / 2]);
  for (const P of polys) for (const [x] of P) xs.add(x);
  const X = [...xs].sort((a, b) => a - b);
  const span = polys.map((P) => { let a = Infinity, b = -Infinity; for (const [x] of P) { if (x < a) a = x; if (x > b) b = x; } return [a, b]; });
  const cut = (P, x) => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < P.length; i++) {
      const [x0, y0] = P[i], [x1, y1] = P[(i + 1) % P.length];
      if (x < Math.min(x0, x1) - 1e-9 || x > Math.max(x0, x1) + 1e-9) continue;
      if (Math.abs(x1 - x0) < 1e-12) { lo = Math.min(lo, y0, y1); hi = Math.max(hi, y0, y1); continue; }
      const y = y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
      if (y < lo) lo = y; if (y > hi) hi = y;
    }
    return [lo, hi];
  };
  const out = [];
  for (let i = 0; i < X.length - 1; i++) {
    const x0 = X[i], x1 = X[i + 1];
    if (x1 - x0 < 1e-9) continue;
    const ins = [];
    polys.forEach((P, k) => { if (span[k][0] <= x0 + 1e-9 && span[k][1] >= x1 - 1e-9) { const a = cut(P, x0), b = cut(P, x1); ins.push({ a, b, m: a[0] + a[1] + b[0] + b[1] }); } });
    ins.sort((p, q) => p.m - q.m);
    let ya = -H / 2, yb = -H / 2;
    const quad = (top0, top1) => { if (top0 - ya > 1e-9 || top1 - yb > 1e-9) out.push([x0, ya], [x1, yb], [x1, top1], [x0, ya], [x1, top1], [x0, top0]); };
    for (const s of ins) { quad(s.a[0], s.b[0]); ya = s.a[1]; yb = s.b[1]; }
    quad(H / 2, H / 2);
  }
  return out;
}

/** Where a panel snaps to, near `at`: flush to the faces of the panels it's near and lined up with their edges, and
 * onto the floor. { at, hit, to: the panels it snapped to } */
export function snapAt(p, at, others, keep = -1) {
  const b = boxOf(p, at), off = [null, null, null], best = [SNAP, SNAP, SNAP], who = [null, null, null];
  for (const q of others) {
    const c = boxOf(q);
    if ([0, 1, 2].some((k) => gapOn(b, c, k) > SNAP)) continue;
    for (let k = 0; k < 3; k++) {
      if (k === keep) continue;
      for (const d of [c.hi[k] - b.lo[k], c.lo[k] - b.hi[k], c.lo[k] - b.lo[k], c.hi[k] - b.hi[k]]) if (Math.abs(d) < best[k]) { best[k] = Math.abs(d); off[k] = d; who[k] = q.id; }
    }
  }
  if (keep !== 1 && Math.abs(b.lo[1]) < best[1]) { off[1] = -b.lo[1]; who[1] = null; }
  const out = at.slice();
  let hit = false;
  for (let k = 0; k < 3; k++) if (off[k] != null) { out[k] += off[k]; if (Math.abs(off[k]) > 1e-9 || who[k]) hit = true; }
  return { at: out, hit, to: who.filter(Boolean) };
}
/** The panels joined to this one (flush, and through those to the rest). */
export function groupOf(id, pieces) {
  const seen = new Set([id]), todo = [id];
  while (todo.length) {
    const p = pieces.find((x) => x.id === todo.pop()); if (!p) continue;
    const b = boxOf(p);
    for (const q of pieces) if (!seen.has(q.id) && touching(b, boxOf(q))) { seen.add(q.id); todo.push(q.id); }
  }
  return seen;
}

// ---------------------------------------------------------------------------------------------------- what it holds
const IN3 = 0.0254 ** 3, IN2 = 0.0254 ** 2;
/** Where a point on a panel is (u, v on it, n through it). */
const onPanel = (p, u, v, n) => { const [a, b] = axesOf(p), q = p.at.slice(); q[a] += u; q[b] += v; q[p.ax] += n; return q; };
/** The box's air and openings, worked out from the panels (inches): the air inside is what the outside can't reach
 * (the panels in a fine grid, filled in from all round; the sub cutouts and ports count as closed, the subs and ports
 * fill them), less the ports' room. { closed, gross, net, chambers, subs: [{ d, clear }], ports: [{ S, len, k }] } */
const GAP_MAX = 6;                              // (the widest gap, in inches, closed up to test a box that isn't sealed)
/** The panels in a grid of cells (inches), m cells spare all round: 1 wood, 0 air. */
function gridOf(P, lo, hi, cell, m) {
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / cell) + 2 * m), org = lo.map((v) => v - m * cell);
  const [nx, ny] = n, G = new Uint8Array(n[0] * n[1] * n[2]);
  for (const p of P) {
    const c = boxOf(p), r = [0, 1, 2].map((k) => [Math.max(0, Math.ceil((c.lo[k] - org[k]) / cell - 0.5)), Math.min(n[k] - 1, Math.floor((c.hi[k] - org[k]) / cell - 0.5))]);
    for (let k = r[2][0]; k <= r[2][1]; k++) for (let j = r[1][0]; j <= r[1][1]; j++) for (let i = r[0][0]; i <= r[0][1]; i++) G[i + nx * (j + ny * k)] = 1;
  }
  return { G, n, org };
}
let QB = null;
/** The empty cells (0) joined to start, filled with mark (each one handed to each, if given); how many. */
function fillFrom(G, n, start, mark, each) {
  const [nx, ny, nz] = n, s = nx * ny, Q = QB && QB.length >= G.length ? QB : (QB = new Int32Array(G.length));
  let h0 = 0, t0 = 0; Q[t0++] = start; G[start] = mark;
  while (h0 < t0) {
    const c = Q[h0++];
    if (each) each(c);
    const i = c % nx, j = ((c - i) / nx) % ny, k = (c - i - j * nx) / s;
    if (i > 0 && !G[c - 1]) { G[c - 1] = mark; Q[t0++] = c - 1; } if (i < nx - 1 && !G[c + 1]) { G[c + 1] = mark; Q[t0++] = c + 1; }
    if (j > 0 && !G[c - nx]) { G[c - nx] = mark; Q[t0++] = c - nx; } if (j < ny - 1 && !G[c + nx]) { G[c + nx] = mark; Q[t0++] = c + nx; }
    if (k > 0 && !G[c - s]) { G[c - s] = mark; Q[t0++] = c - s; } if (k < nz - 1 && !G[c + s]) { G[c + s] = mark; Q[t0++] = c + s; }
  }
  return t0;
}
/** The cells set in A, grown by r cells every way (a cube): each axis in turn, a line at a time. */
function grow(A, n, r) {
  const st = [1, n[0], n[0] * n[1]];
  let a = A;
  for (let k = 0; k < 3; k++) {
    const b = new Uint8Array(a.length), s = st[k], len = n[k];
    for (let c0 = 0; c0 < a.length; c0++) {
      if (Math.floor(c0 / s) % len) continue;
      let d = r + 1;
      for (let i = 0, c = c0; i < len; i++, c += s) { if (a[c]) d = 0; else d++; if (d <= r) b[c] = 1; }
      d = r + 1;
      for (let i = len - 1, c = c0 + (len - 1) * s; i >= 0; i--, c -= s) { if (a[c]) d = 0; else d++; if (d <= r) b[c] = 1; }
    }
    a = b;
  }
  return a;
}
/** A build that isn't sealed, its gaps closed up: the wood grown till it holds some air, then the outside and that air
 * grown back (so each keeps its own shape). What's left between them, from the inside to the outside, is a gap: the
 * air it lets through is tested as a slot port (its area the mean of its two mouths, its length the rest). Found in
 * coarse cells first (quick, and quick to say a build is too open), then worked out in the fine ones. null if no gap
 * up to GAP_MAX closes it. { G (1 wood or gap, 2 outside, 3 inside), n, org, cell, leaks } */
function closeGaps(P, lo, hi, fine, coarse) {
  const c = closeAt(P, lo, hi, coarse, 1, Math.ceil(GAP_MAX / 2 / coarse));
  if (!c || coarse <= fine) return c;
  const k = coarse / fine;
  return closeAt(P, lo, hi, fine, Math.max(1, Math.floor((c.r - 1) * k) + 1), Math.ceil((c.r + 1) * k)) || c;
}
function closeAt(P, lo, hi, cell, rFrom, rTo) {
  const { G: W, n, org } = gridOf(P, lo, hi, cell, rTo + 2), N = W.length;
  if (N > 2.4e7) return null;
  const [nx, ny, nz] = n, s = nx * ny;
  for (let r = rFrom; r <= rTo; r++) {
    const F = grow(W, n, r);
    fillFrom(F, n, 0, 2);
    let pocket = false;
    for (let c = 0; c < N; c++) if (!F[c]) { pocket = true; break; }
    if (!pocket) continue;
    const O = new Uint8Array(N), I = new Uint8Array(N);
    for (let c = 0; c < N; c++) { if (F[c] === 2) O[c] = 1; else if (!F[c]) I[c] = 1; }
    const out = grow(O, n, r), inn = grow(I, n, r), G = new Uint8Array(N);
    for (let c = 0; c < N; c++) G[c] = W[c] ? 1 : out[c] ? 2 : inn[c] ? 3 : 0;
    const leaks = [], cells = [];
    for (let c0 = 0; c0 < N; c0++) {
      if (G[c0]) continue;
      cells.length = 0;
      fillFrom(G, n, c0, 4, (c) => cells.push(c));
      let fi = 0, fo = 0;
      const blo = [Infinity, Infinity, Infinity], bhi = [-Infinity, -Infinity, -Infinity];
      for (const c of cells) {
        const i = c % nx, j = ((c - i) / nx) % ny, k = (c - i - j * nx) / s, q = [i, j, k];
        for (let a = 0; a < 3; a++) { if (q[a] < blo[a]) blo[a] = q[a]; if (q[a] > bhi[a]) bhi[a] = q[a]; }
        const nb = (d, ok) => { if (!ok) return; const v = G[c + d]; if (v === 3) fi++; else if (v === 2) fo++; };
        nb(-1, i > 0); nb(1, i < nx - 1); nb(-nx, j > 0); nb(nx, j < ny - 1); nb(-s, k > 0); nb(s, k < nz - 1);
      }
      // (from the inside to the outside: a gap; touching only the inside: a narrow bit of it; else outside)
      const mark = fi && fo ? 5 : fi ? 3 : 2;
      for (const c of cells) G[c] = mark;
      if (mark === 5) {
        const S = Math.max(1, (fi + fo) / 2) * cell * cell;
        leaks.push({ S, len: Math.max(cell, (cells.length * cell ** 3) / S), lo: blo.map((v, a) => org[a] + v * cell), hi: bhi.map((v, a) => org[a] + (v + 1) * cell) });
      }
    }
    if (!leaks.length) continue;
    for (let c = 0; c < N; c++) if (G[c] === 5) G[c] = 1;
    return { G, n, org, cell, r, leaks };
  }
  return null;
}
const memo = new Map();
export function analyze(D) {
  const key = JSON.stringify(D.pieces || []);
  if (memo.has(key)) return memo.get(key);
  const out = analyze0(D);
  memo.set(key, out); if (memo.size > 60) memo.delete(memo.keys().next().value);
  return out;
}
function analyze0(D) {
  const P = D.pieces || [], out = { closed: false, sealed: false, gross: 0, net: 0, portRoom: 0, chambers: 0, subs: [], ports: [], leaks: [] };
  for (const p of P) for (const o of cutHoles(p)) {
    if (o.k === "sub") out.subs.push({ d: o.d, p, o, clear: 0 });
    else out.ports.push({ k: o.k, S: o.k === "slot" ? o.w * o.h : Math.PI * (o.d / 2) ** 2, len: Math.max(p.t, o.L || p.t), p, o });
  }
  if (P.length < 4) return out;
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], thin = Infinity;
  for (const p of P) { const c = boxOf(p); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c.lo[k]); hi[k] = Math.max(hi[k], c.hi[k]); } thin = Math.min(thin, ...dims(p)); }
  // (the grid finer than the thinnest wood, so no wall has a gap in it; coarser only for a very big build)
  let cell = Math.min(0.25, thin * 0.9), n;
  const size = () => { n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / cell) + 2); return n[0] * n[1] * n[2]; };
  while (size() > 8e6) cell *= 1.1;
  let G, org;
  ({ G, n, org } = gridOf(P, lo, hi, cell, 1));
  const id = (i, j, k) => i + n[0] * (j + n[1] * k);
  // the outside: everything reachable from the grid's edge (2); the air inside: each pocket it didn't reach (3)
  fillFrom(G, n, 0, 2);
  let inside = 0;
  for (let c = 0; c < G.length; c++) if (!G[c]) { inside += fillFrom(G, n, c, 3); out.chambers++; }
  if (!inside) {
    // not sealed: the gaps closed up (up to GAP_MAX across), each one between the inside and the outside a leak,
    // tested as a slot port (someone shaping the port with the wood, or a gap left open)
    const c2 = closeGaps(P, lo, hi, cell, Math.max(cell, Math.min(0.5, thin * 0.9)));
    if (!c2) return out;
    ({ G, n, org, cell } = c2);
    out.leaks = c2.leaks; out.chambers = 0; inside = 0;
    for (let c = 0; c < G.length; c++) if (G[c] === 3) G[c] = 0;
    for (let c = 0; c < G.length; c++) if (!G[c]) { inside += fillFrom(G, n, c, 3); out.chambers++; }
    for (const L of out.leaks) out.ports.push({ k: "gap", S: L.S, len: L.len, leak: L });
  }
  out.closed = true; out.sealed = !out.leaks.length;
  out.gross = inside * cell ** 3;
  // the ports' room inside (a tube's wall, ¼″ round it; a slot's air), and how far each sub has behind its cutout
  for (const q of out.ports) {
    if (q.k === "gap") continue;
    const inLen = Math.max(0, q.len - q.p.t);
    out.portRoom += (q.k === "slot" ? q.S : Math.PI * (q.o.d / 2 + 0.125) ** 2) * inLen;
  }
  const at = (x) => { const g = [0, 1, 2].map((k) => Math.floor((x[k] - org[k]) / cell)); return g.every((v, k) => v >= 0 && v < n[k]) ? G[id(g[0], g[1], g[2])] : 2; };
  for (const s of out.subs) {
    for (const side of [-1, 1]) {
      const dir = [0, 0, 0]; dir[s.p.ax] = side;
      const face = onPanel(s.p, s.o.u, s.o.v, (side * s.p.t) / 2);
      if (at(face.map((v, k) => v + dir[k] * cell)) !== 3) continue;
      let d = cell;
      while (d < 200 && at(face.map((v, k) => v + dir[k] * (d + cell))) === 3) d += cell;
      s.clear = d; break;
    }
  }
  out.net = Math.max(0, out.gross - out.portRoom);
  return out;
}
/** Its tuning (Hz) with this much air (in³, after the subs' room), or 0 with no ports. */
export function tuning(A, net = A.net) {
  if (!A.ports.length || !(net > 0)) return 0;
  const S = A.ports.reduce((s, q) => s + q.S, 0), S1 = S / A.ports.length, len = A.ports.reduce((s, q) => s + q.S * q.len, 0) / S;
  return tuneOf(net * IN3, S * IN2, S1 * IN2, len * 0.0254);
}
/** For the box simulation (SI): the net volume less the subs' room (m³ each), and the ports. */
export function forSim(A, dispEach = 0) {
  const subs = A.subs.length, V = Math.max(1e-4, A.net * IN3 - subs * (dispEach || 0));
  if (!A.ports.length) return { type: "sealed", count: subs, V, ports: [] };
  const S = A.ports.reduce((s, q) => s + q.S, 0), len = A.ports.reduce((s, q) => s + q.S * q.len, 0) / S;
  return { type: "ported", count: subs, V, ports: [{ S: S * IN2, S1: (S / A.ports.length) * IN2, len: len * 0.0254 }] };
}
/** The lumber in a build: per kind, the cuts and how many 8-foot boards they come out of. */
export function lumberOf(D) {
  const out = {};
  for (const p of D.pieces) if (p.lum) (out[p.lum] = out[p.lum] || { cuts: [] }).cuts.push(p.w);
  for (const k of Object.keys(out)) {
    const boards = [];
    let extra = 0;
    for (let c of out[k].cuts.slice().sort((a, b) => b - a)) {
      while (c > BOARD + 1e-9) { extra++; c -= BOARD; }
      const i = boards.findIndex((x) => x + c + 0.125 <= BOARD + 1e-9);
      if (i >= 0) boards[i] += c + 0.125; else boards.push(c);
    }
    out[k].boards = boards.length + extra;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- keeping, posting
const KIND = { sub: "s", port: "p", slot: "t" }, KIND_OF = { s: "sub", p: "port", t: "slot" };
const r3 = (v) => Math.round(v * 1000) / 1000;
/** A design as a short code for a post (base64url JSON; starts "eyJjIjox", so it's told from a Box design). */
export function encodeCustom(D) {
  const o = { c: 1, n: String(D.name || "").slice(0, 60), u: D.units === "cm" ? "cm" : "in",
    p: D.pieces.map((p) => [r3(p.w), r3(p.h), r3(p.t), p.ax, p.sw ? 1 : 0, ...p.at.map(r3), p.lum || "", p.holes.map((q) => [KIND[q.k], r3(q.u), r3(q.v), r3(q.d || 0), r3(q.w || 0), r3(q.h || 0), r3(q.L || 0)])]) };
  const bytes = new TextEncoder().encode(JSON.stringify(o));
  let s = ""; bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export const isCustomCode = (code) => typeof code === "string" && code.startsWith("eyJjIjox");
export function decodeCustom(code) {
  const b = atob(String(code).replace(/-/g, "+").replace(/_/g, "/")), o = JSON.parse(new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))));
  if (!o || o.c !== 1 || !Array.isArray(o.p) || o.p.length > 80) throw new Error("bad");
  const ok = (v, lo, hi) => typeof v === "number" && isFinite(v) && v >= lo && v <= hi;
  const pieces = o.p.map((a, i) => {
    const [w, h, t, ax, sw, x, y, z, lum, hs] = a;
    if (![w, h, t].every((v) => ok(v, 0.1, 240)) || ![0, 1, 2].includes(ax) || ![x, y, z].every((v) => ok(v, -2000, 2000))) throw new Error("bad");
    const id = "p" + (i + 1);
    return { id, w, h, t, ax, sw: !!sw, at: [x, y, z], ...(LUMBER[lum] ? { lum } : {}), holes: (Array.isArray(hs) ? hs : []).slice(0, 16).filter((q) => Array.isArray(q) && KIND_OF[q[0]]).map((q, k) => {
      const [kk, u, v, d, ww, hh, L] = q, kind = KIND_OF[kk];
      if (![u, v].every((x2) => ok(x2, -240, 240))) throw new Error("bad");
      return { id: `${id}h${k}`, k: kind, u, v, ...(kind === "slot" ? { w: ok(ww, 0.1, 240) ? ww : 3, h: ok(hh, 0.1, 240) ? hh : 12 } : { d: ok(d, 0.1, 240) ? d : 4 }), ...(kind !== "sub" && ok(L, 0, 240) && L ? { L } : {}) };
    }) };
  });
  return { units: o.u === "cm" ? "cm" : "in", name: typeof o.n === "string" ? o.n.slice(0, 60) : "", pieces, next: pieces.length + 1 };
}
/** The custom boxes kept on this phone (newest first). */
export function savedCustom() { try { const l = JSON.parse(localStorage.getItem(LIB) || "[]"); return Array.isArray(l) ? l.filter((x) => x && x.id && Array.isArray(x.pieces)) : []; } catch { return []; } }
function writeLib(l) { try { localStorage.setItem(LIB, JSON.stringify(l.slice(0, 40))); } catch { toast("Couldn't save on this phone"); return false; } dispatchEvent(new Event("fifteam-customboxes")); return true; }
/** A design kept (over the one of the same id, or as a new one). Its id. */
export function saveCustom(D) {
  const l = savedCustom(), id = D.id || "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const entry = { id, name: String(D.name || "Custom box").slice(0, 60), at: Date.now(), units: D.units, pieces: JSON.parse(JSON.stringify(D.pieces)), next: D.next };
  const i = l.findIndex((x) => x.id === id);
  if (i >= 0) l.splice(i, 1);
  l.unshift(entry);
  return writeLib(l) ? id : "";
}
/** The "not sealed" warning, dismissed for a saved box (till it's sealed again). */
const GAPOK = "fifteam-cbx-gapok";
const gapList = () => { try { const l = JSON.parse(localStorage.getItem(GAPOK) || "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };
export const gapDismissed = (id) => !!id && gapList().includes(id);
export function dismissGap(id, on = true) {
  if (!id || gapDismissed(id) === on) return;
  try { localStorage.setItem(GAPOK, JSON.stringify(on ? [id, ...gapList()].slice(0, 60) : gapList().filter((x) => x !== id))); } catch {}
  dispatchEvent(new Event("fifteam-customboxes"));
}
export function deleteCustom(id) { writeLib(savedCustom().filter((x) => x.id !== id)); }

// ---------------------------------------------------------------------------------------------------- sizes, shown
const parseLen = (s, cm) => {
  s = String(s || "").trim().replace(/["″]|in$/i, "").trim();
  if (cm) { const v = parseFloat(s.replace(",", ".")); return v > 0 ? v / 2.54 : NaN; }
  const m = /^(\d+(?:\.\d+)?)?(?:[\s-]+)?(?:(\d+)\/(\d+))?$/.exec(s);
  if (!m || (!m[1] && !m[2])) { const v = parseFloat(s); return v > 0 ? v : NaN; }
  const v = (m[1] ? parseFloat(m[1]) : 0) + (m[2] ? +m[2] / +m[3] : 0);
  return v > 0 ? v : NaN;
};
export function inches(v) {
  const n = Math.round(v * 16), w = Math.floor(n / 16);
  let f = n % 16, d = 16;
  if (!f) return String(w);
  while (f % 2 === 0) { f /= 2; d /= 2; }
  return w ? `${w} ${f}/${d}` : `${f}/${d}`;
}
const q16 = (v) => Math.round(v * 16) / 16;

// ---------------------------------------------------------------------------------------------------- the design
const fresh = () => ({ units: "in", pieces: [], next: 1, id: "", name: "" });
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || "null");
    if (d && Array.isArray(d.pieces)) {
      d.pieces = d.pieces.filter((p) => p && p.w > 0 && p.h > 0 && p.t > 0 && Array.isArray(p.at) && [0, 1, 2].includes(p.ax)).map((p) => ({ ...p, holes: Array.isArray(p.holes) ? p.holes : [] }));
      return { ...fresh(), ...d };
    }
  } catch {}
  return fresh();
}
const letter = (i) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(65 + Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));

// ---------------------------------------------------------------------------------------------------- the mesh
const GAP = [1.0, 0.24, 0.34, 0.5], GAP_LINE = [1.0, 0.36, 0.45, 1.0];
function meshFor(D, sel, selHole, lit, gaps = []) {
  const tri = [], lines = [], clear = [];
  const put = (q, n, c) => tri.push(q[0], q[1], q[2], n[0], n[1], n[2], c[0], c[1], c[2], 1);
  for (const p of D.pieces) {
    const [a, b] = axesOf(p), ax = p.ax, at = p.at, t = p.t, W = p.w, H = p.h;
    const w3 = (u, v, n) => { const q = at.slice(); q[a] += u; q[b] += v; q[ax] += n; return q; };
    const dir = (u, v, n) => { const q = [0, 0, 0]; q[a] = u; q[b] = v; q[ax] = n; return q; };
    const col = p.id === sel ? SEL : lit.has(p.id) ? SNAPPED : WOOD, side = col.map((x) => x * 0.86);
    const holes = cutHoles(p), polys = holes.map(outline);
    const ft = faceTris(W, H, polys);
    for (const s of [-1, 1]) { const N = dir(0, 0, s); for (const [u, v] of ft) put(w3(u, v, (s * t) / 2), N, col); }
    const wall = (u0, v0, u1, v1, N, c) => { const A = w3(u0, v0, -t / 2), B = w3(u1, v1, -t / 2), C = w3(u1, v1, t / 2), E = w3(u0, v0, t / 2); for (const q of [A, B, C, A, C, E]) put(q, N, c); };
    wall(-W / 2, -H / 2, W / 2, -H / 2, dir(0, -1, 0), side); wall(W / 2, -H / 2, W / 2, H / 2, dir(1, 0, 0), side);
    wall(W / 2, H / 2, -W / 2, H / 2, dir(0, 1, 0), side); wall(-W / 2, H / 2, -W / 2, -H / 2, dir(-1, 0, 0), side);
    const lc = p.id === sel ? LINE_SEL : LINE;
    const cs = [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]];
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) lines.push(w3(cs[i][0], cs[i][1], (s * t) / 2), w3(cs[(i + 1) % 4][0], cs[(i + 1) % 4][1], (s * t) / 2), lc);
    for (const [u, v] of cs) lines.push(w3(u, v, -t / 2), w3(u, v, t / 2), lc);
    holes.forEach((o, k) => {
      const P = polys[k], hc = o.id === selHole ? HOLE_SEL : lc;
      for (let i = 0; i < P.length; i++) {
        const [u0, v0] = P[i], [u1, v1] = P[(i + 1) % P.length], l = Math.hypot(u1 - u0, v1 - v0) || 1;
        wall(u0, v0, u1, v1, dir(-(v1 - v0) / l, (u1 - u0) / l, 0), WOOD_IN);
        for (const s of [-1, 1]) lines.push(w3(u0, v0, (s * t) / 2), w3(u1, v1, (s * t) / 2), hc);
      }
    });
  }
  // the gaps that keep it from being sealed: red, a little bigger than the gap so they show
  for (const L of gaps) {
    const a = L.lo.map((v) => v - 0.08), b = L.hi.map((v) => v + 0.08);
    const P = (i, j, k) => [i ? b[0] : a[0], j ? b[1] : a[1], k ? b[2] : a[2]];
    const quads = [[[0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [-1, 0, 0]], [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0], [1, 0, 0]],
      [[0, 0, 0], [0, 0, 1], [1, 0, 1], [1, 0, 0], [0, -1, 0]], [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1], [0, 1, 0]],
      [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, -1]], [[0, 0, 1], [0, 1, 1], [1, 1, 1], [1, 0, 1], [0, 0, 1]]];
    for (const [q0, q1, q2, q3, N] of quads) for (const t of [[q0, q1, q2], [q0, q2, q3]]) {
      const v = new Float32Array(30), ps = t.map((q) => P(...q));
      ps.forEach((p, i) => v.set([...p, ...N, ...GAP], i * 10));
      clear.push({ c: [0, 1, 2].map((k) => (ps[0][k] + ps[1][k] + ps[2][k]) / 3), v });
    }
    for (const [i, j] of [[0, 1], [1, 3], [3, 2], [2, 0]]) for (const k of [0, 1]) {
      const e = (n) => [n & 1, (n >> 1) & 1];
      lines.push(P(...e(i), k), P(...e(j), k), GAP_LINE);
    }
    for (const n of [0, 1, 2, 3]) lines.push(P(n & 1, (n >> 1) & 1, 0), P(n & 1, (n >> 1) & 1, 1), GAP_LINE);
  }
  // the floor
  let lo = [-24, 0, -24], hi = [24, 0, 24];
  for (const p of D.pieces) { const c = boxOf(p); lo = [Math.min(lo[0], c.lo[0] - 12), 0, Math.min(lo[2], c.lo[2] - 12)]; hi = [Math.max(hi[0], c.hi[0] + 12), 0, Math.max(hi[2], c.hi[2] + 12)]; }
  const g = 6, x0 = Math.floor(lo[0] / g) * g, x1 = Math.ceil(hi[0] / g) * g, z0 = Math.floor(lo[2] / g) * g, z1 = Math.ceil(hi[2] / g) * g;
  for (let x = x0; x <= x1; x += g) lines.push([x, 0, z0], [x, 0, z1], GRID);
  for (let z = z0; z <= z1; z += g) lines.push([x0, 0, z], [x1, 0, z], GRID);
  return { opaque: new Float32Array(tri), lines, clear, caps: [] };
}

// ---------------------------------------------------------------------------------------------------- the screen
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const icon = (id) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", "#" + id); s.append(u); return s; };
function rotX(a) { const m = new Float32Array(16), c = Math.cos(a), s = Math.sin(a); m[0] = m[15] = 1; m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; }

/** The custom box screen (full screen, over the app). */
export function openCustomBox(opts = {}) {
  const was = document.getElementById("cbx");
  if (was) { if (opts.design && was.cbx) was.cbx.open(opts.design); return was.cbx; }
  const D = load();
  const V = { yaw: -0.65, pitch: 0.55, dist: 110, T: [0, 6, 0], raf: 0 };
  const S = { sel: null, hole: null, undo: [], drag: null, lit: new Set(), litT: 0, group: false, closed: false, gapOff: false, gaps: [] };

  const root = h("div", "cbx"); root.id = "cbx";
  const cv = h("canvas", "cbx-gl"), ov = h("canvas", "cbx-ov");
  const top = h("div", "cbx-top");
  const x = h("button", "bc-x cbx-x"); x.type = "button"; x.setAttribute("aria-label", "Close"); x.append(icon("i-close"));
  const units = h("div", "seg cbx-units"); for (const [k, t] of [["in", "in"], ["cm", "cm"]]) { const b = h("button", "", t); b.type = "button"; b.dataset.k = k; units.append(b); }
  const undoB = h("button", "btn small cbx-undo"); undoB.type = "button"; undoB.setAttribute("aria-label", "Undo"); undoB.append(icon("i-prev"));
  const cutsB = h("button", "btn small cbx-cuts"); cutsB.type = "button"; cutsB.append(icon("i-list"), "Cuts");
  const menuB = h("button", "btn small cbx-menu"); menuB.type = "button"; menuB.setAttribute("aria-label", "Boxes"); menuB.append(icon("i-more"));
  const ttl = h("span", "cbx-ttl");
  // (not sealed: tested anyway, the gap as a port; shown in red till dismissed)
  const warn = h("div", "cbx-warn"); warn.hidden = true;
  const warnX = h("button", "cbx-warn-x"); warnX.type = "button"; warnX.setAttribute("aria-label", "Dismiss"); warnX.append(icon("i-close"));
  warn.append(h("b", "", "Not sealed"), h("span", "", "The red gap is tested as a port"), warnX);
  top.append(x, ttl, units, undoB, cutsB, menuB, warn);
  const panel = h("div", "cbx-panel");
  const btn = (ic, text, cls = "") => { const b = h("button", "btn small " + cls); b.type = "button"; if (ic) b.append(icon(ic)); if (text) b.append(text); return b; };
  const addB = btn("i-plus", "Panel", "primary cbx-add"), groupB = btn("i-box", "Group", "cbx-group"), fitB = btn("i-eye", "", "cbx-fit");
  fitB.setAttribute("aria-label", "Fit");
  const lum4 = btn("", "2x4", "cbx-2x4"), lum6 = btn("", "2x6", "cbx-2x6");
  const row0 = h("div", "cbx-row"); row0.append(addB, lum4, lum6, groupB, fitB);
  const field = (label, cls) => { const w = h("label", "cbx-f " + cls), i = h("input", "input"); i.inputMode = "decimal"; i.autocomplete = "off"; i.spellcheck = false; w.append(h("span", "", label), i); return { w, i }; };
  const fW = field("W", "cbx-w"), fH = field("H", "cbx-h"), fT = field("T", "cbx-t");
  const rowP = h("div", "cbx-row cbx-sizes"); rowP.append(fW.w, fH.w, fT.w);
  const rotB = btn("i-repeat", "Rotate", "cbx-rot"), turnB = btn("i-flip", "Turn", "cbx-turn"), dupB = btn("i-plus", "Copy", "cbx-dup"), delB = btn("i-trash", "", "cbx-del");
  delB.setAttribute("aria-label", "Delete");
  const rowA = h("div", "cbx-row"); rowA.append(rotB, turnB, dupB, delB);
  const subB = btn("i-bass", "Sub", "cbx-addsub"), portB = btn("i-port", "Port", "cbx-addport"), slotB = btn("i-port", "Slot", "cbx-addslot");
  const rowH = h("div", "cbx-row"); rowH.append(subB, portB, slotB);
  const fD = field("D", "cbx-d"), fHW = field("W", "cbx-hw"), fHH = field("H", "cbx-hh"), fL = field("L", "cbx-hl"), fX = field("X", "cbx-hx"), fY = field("Y", "cbx-hy");
  const holeDel = btn("i-trash", "", "cbx-hdel"); holeDel.setAttribute("aria-label", "Delete hole");
  const rowO = h("div", "cbx-row cbx-sizes cbx-hole"); rowO.append(fD.w, fHW.w, fHH.w, fL.w, fX.w, fY.w, holeDel);
  const edit = h("div", "cbx-edit"); edit.append(rowP, rowA, rowH, rowO);
  panel.append(edit, row0);
  root.append(cv, ov, top, panel);
  document.body.append(root);
  document.documentElement.classList.add("bcam-on", "cbx-on");

  let gl = null;
  try { gl = cv.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: false }) || cv.getContext("experimental-webgl"); } catch {}
  const drawer = gl && meshDrawer(gl);
  if (!drawer) toast("3D isn't available on this device");

  // ------------------------------------------------------------------ keeping it
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch {} readout(); }, 250); };
  /** The numbers at the top: the air inside (after the ports), and the tuning. */
  let A = null;
  function readout() {
    if (S.closed) return;
    A = analyze(D);
    if (A.sealed) { S.gapOff = false; dismissGap(D.id, false); }
    const gaps = A.closed && !A.sealed && !S.gapOff && !gapDismissed(D.id) ? A.leaks : [];
    warn.hidden = !gaps.length;
    if (JSON.stringify(gaps) !== JSON.stringify(S.gaps)) { S.gaps = gaps; draw(); }
    if (!A.closed) { ttl.textContent = ""; return; }
    const vol = cm() ? `${(A.net * IN3 * 1000).toFixed(1)} L` : `${(A.net / 1728).toFixed(2)} ft³`, fb = tuning(A);
    ttl.textContent = vol + (fb ? ` · ${fb.toFixed(0)} Hz` : "");
  }
  const snapshot = () => JSON.stringify(D.pieces);
  const remember = () => { S.undo.push(snapshot()); if (S.undo.length > 60) S.undo.shift(); paintUndo(); };
  const piece = () => D.pieces.find((p) => p.id === S.sel) || null;
  const holeOf = (p) => (p && p.holes.find((o) => o.id === S.hole)) || null;
  const changed = () => { save(); paint(); draw(); };

  // ------------------------------------------------------------------ the camera
  const size = () => {
    const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr)), hh = Math.max(1, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; ov.width = w; ov.height = hh; }
    return { w, h: hh, dpr, cw: r.width, ch: r.height };
  };
  const camera = (w, hh) => {
    const R = mul4(rotX(V.pitch), rotY(V.yaw));
    const mv = mul4(trans(0, 0, -V.dist), mul4(R, trans(-V.T[0], -V.T[1], -V.T[2])));
    return { R, mv, mvp: mul4(persp(FOV, w / hh, V.dist * 0.02, V.dist * 30), mv) };
  };
  /** The ray from the eye through a point on the screen (css pixels). */
  const ray = (px, py) => {
    const r = cv.getBoundingClientRect(), { R } = camera(r.width, r.height);
    const nx = ((px - r.left) / r.width) * 2 - 1, ny = 1 - ((py - r.top) / r.height) * 2, th = Math.tan(FOV / 2);
    const dv = [nx * th * (r.width / r.height), ny * th, -1];
    const at = (row, col) => R[col * 4 + row];
    const d = [0, 1, 2].map((i) => at(0, i) * dv[0] + at(1, i) * dv[1] + at(2, i) * dv[2]);
    const l = Math.hypot(...d);
    return { o: [0, 1, 2].map((i) => V.T[i] + at(2, i) * V.dist), d: d.map((v) => v / l) };
  };
  const viewDir = () => { const R = mul4(rotX(V.pitch), rotY(V.yaw)); return [0, 1, 2].map((i) => -R[i * 4 + 2]); };
  const fit = (aspect) => {
    if (!D.pieces.length) { V.T = [0, 6, 0]; V.dist = 110; return; }
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of D.pieces) { const c = boxOf(p); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c.lo[k]); hi[k] = Math.max(hi[k], c.hi[k]); } }
    V.T = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
    // (all of it on screen, a tall phone's narrow width too)
    const r = cv.getBoundingClientRect(), asp = aspect || (r.width > 0 && r.height > 0 ? r.width / r.height : 1);
    const half = Math.min(FOV / 2, Math.atan(Math.tan(FOV / 2) * asp));
    V.dist = Math.max(30, ((0.5 * Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])) / Math.sin(half)) * 1.08);
  };

  // ------------------------------------------------------------------ drawing
  let mesh = null, meshKey = "";
  function draw() { if (!V.raf && !S.closed) V.raf = requestAnimationFrame(frame); }
  function frame() {
    V.raf = 0;
    if (S.closed || !cv.isConnected) return;
    const { w, h: hh, dpr, cw, ch } = size();
    if (cw < 2 || ch < 2) return;
    const key = snapshot() + "|" + S.sel + "|" + S.hole + "|" + [...S.lit].join(",") + "|" + JSON.stringify(S.gaps);
    if (key !== meshKey) { mesh = meshFor(D, S.sel, S.hole, S.lit, S.gaps); meshKey = key; if (drawer) drawer.upload(mesh); }
    const { mv, mvp } = camera(w, hh);
    if (gl && drawer) { gl.viewport(0, 0, w, hh); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); drawer.draw(mv, mvp); }
    // the panels' letters (as in Cuts)
    const g = ov.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, hh);
    g.font = `700 ${Math.round(12 * dpr)}px Inter, system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
    D.pieces.forEach((p, i) => {
      const P = p.at, q = [0, 1, 2, 3].map((r) => mvp[r] * P[0] + mvp[4 + r] * P[1] + mvp[8 + r] * P[2] + mvp[12 + r]);
      if (q[3] <= 0) return;
      const sx = ((q[0] / q[3]) * 0.5 + 0.5) * w, sy = (0.5 - (q[1] / q[3]) * 0.5) * hh, r = 10 * dpr;
      g.fillStyle = p.id === S.sel ? "rgba(122,75,255,0.92)" : "rgba(14,11,40,0.75)"; g.beginPath(); g.arc(sx, sy, r, 0, 2 * Math.PI); g.fill();
      g.fillStyle = "#fff"; g.fillText(letter(i), sx, sy + 0.5);
    });
  }

  // ------------------------------------------------------------------ the controls
  const cm = () => D.units === "cm";
  const show = (v) => (cm() ? (Math.round(v * 2.54 * 10) / 10).toString() : inches(v));
  const setVal = (f, v) => { if (document.activeElement !== f.i) f.i.value = show(v); };
  function paint() {
    units.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.k === D.units));
    // (inches take fractions, "11 3/4": a keyboard with a space and a slash; cm, just numbers)
    for (const f of [fW, fH, fT, fD, fHW, fHH, fL, fX, fY]) f.i.inputMode = cm() ? "decimal" : "text";
    groupB.classList.toggle("on", S.group);
    const p = piece(), o = holeOf(p);
    edit.hidden = !p;
    if (p) { setVal(fW, p.w); setVal(fH, p.h); setVal(fT, p.t); fH.i.disabled = fT.i.disabled = !!p.lum; fH.w.classList.toggle("off", !!p.lum); fT.w.classList.toggle("off", !!p.lum); }
    rowO.hidden = !o;
    if (o) {
      const slot = o.k === "slot";
      fD.w.hidden = slot; fHW.w.hidden = fHH.w.hidden = !slot;
      if (slot) { setVal(fHW, o.w); setVal(fHH, o.h); } else setVal(fD, o.d);
      fL.w.hidden = o.k === "sub"; if (o.k !== "sub") setVal(fL, Math.max(p.t, o.L || p.t));
      setVal(fX, o.u + p.w / 2); setVal(fY, o.v + p.h / 2);
    }
    paintUndo();
  }
  function paintUndo() { undoB.disabled = !S.undo.length; }
  const flash = (ids) => { S.lit = new Set(ids); clearTimeout(S.litT); S.litT = setTimeout(() => { S.lit = new Set(); draw(); }, 450); };

  /** Somewhere free on the floor for a new panel, to the right of the others. */
  const freeSpot = (p) => {
    const s = dims(p);
    let right = -s[0] / 2 - 2;
    for (const q of D.pieces) right = Math.max(right, boxOf(q).hi[0]);
    return [right + 2 + s[0] / 2, s[1] / 2, 0];
  };
  addB.onclick = () => {
    remember();
    const p = { id: "p" + D.next++, w: 24, h: 15, t: 0.75, ax: 1, sw: false, at: [0, 0, 0], holes: [] };
    p.at = freeSpot(p);
    D.pieces.push(p); S.sel = p.id; S.hole = null;
    if (D.pieces.length === 1) fit();
    changed();
  };
  const addLumber = (k) => {
    remember();
    const [face, thick] = LUMBER[k];
    const p = { id: "p" + D.next++, lum: k, w: 48, h: face, t: thick, ax: 1, sw: false, at: [0, 0, 0], holes: [] };
    p.at = freeSpot(p);
    D.pieces.push(p); S.sel = p.id; S.hole = null;
    if (D.pieces.length === 1) fit();
    changed();
  };
  lum4.onclick = () => addLumber("2x4"); lum6.onclick = () => addLumber("2x6");
  dupB.onclick = () => {
    const p = piece(); if (!p) return;
    remember();
    const q = { ...JSON.parse(JSON.stringify(p)), id: "p" + D.next++ };
    q.holes.forEach((o, i) => (o.id = q.id + "h" + i));
    q.at = freeSpot(q);
    D.pieces.push(q); S.sel = q.id; S.hole = null; changed();
  };
  delB.onclick = () => { const p = piece(); if (!p) return; remember(); D.pieces = D.pieces.filter((q) => q !== p); S.sel = S.hole = null; changed(); };
  /** After a panel changes shape: not through the floor, nor inside another (it goes on top). */
  const settle = (p) => {
    let b = boxOf(p);
    if (b.lo[1] < 0) p.at[1] -= b.lo[1];
    for (let n = 0; n < 12; n++) {
      b = boxOf(p);
      const hit = D.pieces.filter((q) => q !== p && overlaps(b, boxOf(q)));
      if (!hit.length) break;
      p.at[1] += Math.max(...hit.map((q) => boxOf(q).hi[1])) - b.lo[1];
    }
    p.at = p.at.map(q16);
  };
  rotB.onclick = () => { const p = piece(); if (!p) return; remember(); p.ax = p.ax === 1 ? 2 : p.ax === 2 ? 0 : 1; settle(p); changed(); };
  turnB.onclick = () => { const p = piece(); if (!p) return; remember(); p.sw = !p.sw; settle(p); changed(); };
  groupB.onclick = () => { S.group = !S.group; paint(); };
  fitB.onclick = () => { fit(); draw(); };
  units.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; D.units = b.dataset.k; save(); for (const f of [fW, fH, fT, fD, fHW, fHH, fL, fX, fY]) f.i.value = ""; paint(); readout(); };
  undoB.onclick = () => {
    const prev = S.undo.pop(); if (!prev) return;
    D.pieces = JSON.parse(prev);
    if (!piece()) S.sel = null;
    if (!holeOf(piece())) S.hole = null;
    changed();
  };
  const sizeField = (f, apply) => {
    f.i.onchange = () => {
      const v = parseLen(f.i.value, cm());
      const p = piece();
      if (!p || !(v > 0) || v > 240) { f.i.value = ""; paint(); return; }
      remember(); apply(p, q16(v)); f.i.blur(); f.i.value = ""; changed();
    };
    f.i.onkeydown = (e) => { if (e.key === "Enter") f.i.blur(); };
  };
  // (the panel's size: its holes kept inside it where they can be)
  const keepHoles = (p) => { for (const o of p.holes) { const [ex, ey] = half(o), mx = p.w / 2 - EDGE_M - ex, my = p.h / 2 - EDGE_M - ey; if (mx >= 0) o.u = Math.max(-mx, Math.min(mx, o.u)); if (my >= 0) o.v = Math.max(-my, Math.min(my, o.v)); } };
  sizeField(fW, (p, v) => { p.w = Math.max(1, v); keepHoles(p); settle(p); });
  sizeField(fH, (p, v) => { if (p.lum) return; p.h = Math.max(1, v); keepHoles(p); settle(p); });
  sizeField(fT, (p, v) => { if (p.lum) return; p.t = Math.max(0.125, Math.min(6, v)); settle(p); });
  const holeField = (f, apply) => sizeField(f, (p, v) => { const o = holeOf(p); if (!o) return; const was = { ...o }; apply(p, o, v); if (!holeFits(p, o)) { Object.assign(o, was); toast("It doesn't fit there"); } });
  holeField(fD, (p, o, v) => (o.d = v));
  holeField(fHW, (p, o, v) => (o.w = v));
  holeField(fHH, (p, o, v) => (o.h = v));
  holeField(fL, (p, o, v) => (o.L = Math.max(p.t, v)));
  holeField(fX, (p, o, v) => (o.u = v - p.w / 2));
  holeField(fY, (p, o, v) => (o.v = v - p.h / 2));
  holeDel.onclick = () => { const p = piece(), o = holeOf(p); if (!o) return; remember(); p.holes = p.holes.filter((q) => q !== o); S.hole = null; changed(); };
  /** A new hole: in the middle if there's room, or the nearest free place; smaller only if it has to be. */
  const addHole = (k) => {
    const p = piece(); if (!p) return;
    const o = { id: p.id + "h" + Date.now().toString(36), k, u: 0, v: 0, ...(k === "sub" ? { d: 11.125 } : k === "port" ? { d: 4, L: 12 } : { w: 3, h: 12, L: 12 }) };
    const tryAt = () => {
      if (holeFits(p, o)) return true;
      for (let r = 0.5; r < Math.max(p.w, p.h); r += 0.5) for (let a = 0; a < 16; a++) {
        o.u = q16(Math.cos((a / 16) * 2 * Math.PI) * r); o.v = q16(Math.sin((a / 16) * 2 * Math.PI) * r);
        if (holeFits(p, o)) return true;
      }
      o.u = o.v = 0; return false;
    };
    let ok = tryAt();
    for (let n = 0; !ok && n < 30; n++) { if (o.k === "slot") { o.w *= 0.9; o.h *= 0.9; } else o.d *= 0.9; ok = tryAt(); }
    if (!ok) { toast("No room on this panel"); return; }
    for (const key of ["d", "w", "h"]) if (o[key]) o[key] = q16(o[key]);
    remember(); p.holes.push(o); S.hole = o.id; changed();
  };
  subB.onclick = () => addHole("sub"); portB.onclick = () => addHole("port"); slotB.onclick = () => addHole("slot");

  // ------------------------------------------------------------------ picking
  const hitBox = (r, c) => {
    let t0 = -Infinity, t1 = Infinity;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(r.d[k]) < 1e-12) { if (r.o[k] < c.lo[k] || r.o[k] > c.hi[k]) return null; continue; }
      let a = (c.lo[k] - r.o[k]) / r.d[k], b = (c.hi[k] - r.o[k]) / r.d[k];
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) return null;
    }
    return t1 < 0 ? null : Math.max(0, t0);
  };
  /** What's under a point: a panel (and a hole on it, and where on its face), or nothing. */
  const pick = (px, py) => {
    const r = ray(px, py);
    let best = null;
    for (const p of D.pieces) { const t = hitBox(r, boxOf(p)); if (t != null && (!best || t < best.t)) best = { t, p }; }
    if (!best) return { r };
    const p = best.p, [a, b] = axesOf(p);
    // (the face toward the eye: where on it, and whether that's a hole)
    const s = r.d[p.ax] > 0 ? -1 : 1, plane = p.at[p.ax] + (s * p.t) / 2;
    let hole = null, uv = null;
    if (Math.abs(r.d[p.ax]) > 1e-9) {
      const t = (plane - r.o[p.ax]) / r.d[p.ax];
      if (t > 0) { const q = r.o.map((v, k) => v + r.d[k] * t); uv = [q[a] - p.at[a], q[b] - p.at[b]]; hole = cutHoles(p).find((o) => inHole(o, uv[0], uv[1])) || null; }
    }
    return { r, p, hole, uv, s };
  };
  const planeHit = (r, n, pt) => {
    const dn = r.d[n]; if (Math.abs(dn) < 1e-6) return null;
    const t = (pt[n] - r.o[n]) / dn; if (t < 0) return null;
    return r.o.map((v, k) => v + r.d[k] * t);
  };

  // ------------------------------------------------------------------ touch
  const pts = new Map();
  let gesture = null, lastTap = 0;
  cv.addEventListener("pointerdown", (e) => {
    cv.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) { if (S.drag && S.drag.moved) { S.undo.push(S.drag.saved); save(); } S.drag = null; const [a, b] = [...pts.values()]; gesture = { k: "pinch", d: Math.hypot(a.x - b.x, a.y - b.y), m: [(a.x + b.x) / 2, (a.y + b.y) / 2], dist: V.dist, T: V.T.slice() }; return; }
    if (pts.size > 2) return;
    const hit = pick(e.clientX, e.clientY);
    gesture = { k: "turn", x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false, hit };
    if (hit.p && hit.p.id === S.sel && hit.hole) {
      const o = hit.hole;
      S.hole = o.id; paint();
      S.drag = { k: "hole", p: hit.p, o, off: [hit.uv[0] - o.u, hit.uv[1] - o.v], s: hit.s, saved: snapshot(), moved: false };
      gesture = null;
    } else if (hit.p) {
      const v = viewDir(), n = Math.abs(v[1]) > 0.5 ? 1 : Math.abs(v[0]) > Math.abs(v[2]) ? 0 : 2;
      const grab = hit.r.o.map((q, k) => q + hit.r.d[k] * hitBox(hit.r, boxOf(hit.p)));
      const ids = S.group ? groupOf(hit.p.id, D.pieces) : new Set([hit.p.id]);
      S.drag = { k: "piece", p: hit.p, n, grab, ids, start: new Map(D.pieces.filter((q) => ids.has(q.id)).map((q) => [q.id, q.at.slice()])), saved: snapshot(), moved: false, snapped: false };
      if (S.sel !== hit.p.id) { S.sel = hit.p.id; S.hole = null; paint(); draw(); }
      gesture = null;
    }
  });
  cv.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture && gesture.k === "pinch" && pts.size >= 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), m = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      V.dist = Math.max(8, Math.min(800, (gesture.dist * gesture.d) / Math.max(10, d)));
      // (two fingers moving together: the view slides)
      const R = mul4(rotX(V.pitch), rotY(V.yaw)), k = (V.dist / cv.getBoundingClientRect().height) * 2 * Math.tan(FOV / 2);
      const dx = (m[0] - gesture.m[0]) * k, dy = (m[1] - gesture.m[1]) * k;
      V.T = [0, 1, 2].map((i) => gesture.T[i] - R[i * 4] * dx + R[i * 4 + 1] * dy);
      draw(); return;
    }
    if (S.drag && S.drag.k === "piece") { movePiece(e); return; }
    if (S.drag && S.drag.k === "hole") { moveHole(e); return; }
    if (gesture && gesture.k === "turn") {
      const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y;
      if (Math.hypot(e.clientX - gesture.x0, e.clientY - gesture.y0) > 6) gesture.moved = true;
      gesture.x = e.clientX; gesture.y = e.clientY;
      V.yaw += dx * 0.008; V.pitch = Math.max(-0.2, Math.min(1.5, V.pitch + dy * 0.008));
      draw();
    }
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (S.drag) {
      const d = S.drag; S.drag = null;
      if (d.moved) { S.undo.push(d.saved); if (S.undo.length > 60) S.undo.shift(); save(); paint(); }
      else if (d.k === "piece" && S.hole) { S.hole = null; paint(); draw(); }
      return;
    }
    if (gesture && gesture.k === "turn" && !gesture.moved && pts.size === 0) {
      const now = Date.now();
      if (now - lastTap < 320 && !gesture.hit.p) { fit(); draw(); }
      lastTap = now;
      if (!gesture.hit.p && (S.sel || S.hole)) { S.sel = S.hole = null; paint(); draw(); }
    }
    if (pts.size === 0) gesture = null;
  };
  cv.addEventListener("pointerup", up);
  cv.addEventListener("pointercancel", up);
  cv.addEventListener("wheel", (e) => { e.preventDefault(); V.dist = Math.max(8, Math.min(800, V.dist * Math.exp(e.deltaY * 0.0012))); draw(); }, { passive: false });

  /** A panel dragged: across the floor (or up and down, seen from the side), snapping to what it comes near; never
   * into another (going over the top of it). */
  function movePiece(e) {
    const d = S.drag, r = ray(e.clientX, e.clientY), q = planeHit(r, d.n, d.grab);
    if (!q) return;
    const delta = q.map((v, k) => (k === d.n ? 0 : v - d.grab[k]));
    if (!d.moved && Math.hypot(...delta) < 0.2) return;
    d.moved = true;
    const p = d.p, others = D.pieces.filter((x) => !d.ids.has(x.id)), s0 = d.start.get(p.id);
    let at = s0.map((v, k) => v + delta[k]);
    const sn = snapAt(p, at, others, d.n);
    at = sn.at;
    let shift = at.map((v, k) => v - s0[k]);
    const placed = (sh) => [...d.ids].map((id) => { const x = D.pieces.find((y) => y.id === id); return { x, at: d.start.get(id).map((v, k) => v + sh[k]) }; });
    const clash = (list) => list.some(({ x, at: a }) => { const b = boxOf(x, a); return b.lo[1] < -1e-6 || others.some((o) => overlaps(b, boxOf(o))); });
    let list = placed(shift);
    if (clash(list)) {
      if (d.n === 1) {
        // (across the floor into another: up onto it)
        for (let n = 0; n < 12 && clash(list); n++) {
          let lift = 0;
          for (const { x, at: a } of list) { const b = boxOf(x, a); if (b.lo[1] < 0) lift = Math.max(lift, -b.lo[1]); for (const o of others) { const c = boxOf(o); if (overlaps(b, c)) lift = Math.max(lift, c.hi[1] - b.lo[1]); } }
          shift[1] += lift; list = placed(shift);
        }
      } else {
        // (up, down or sideways into another: stopped against it)
        for (let n = 0; n < 8 && clash(list); n++) {
          let best = null;
          for (const { x, at: a } of list) {
            const b = boxOf(x, a);
            if (b.lo[1] < 0) { const m = -b.lo[1]; if (!best || m < Math.abs(best.m)) best = { k: 1, m }; }
            for (const o of others) {
              const c = boxOf(o); if (!overlaps(b, c)) continue;
              for (let k = 0; k < 3; k++) { if (k === d.n) continue; for (const m of [c.hi[k] - b.lo[k], c.lo[k] - b.hi[k]]) if (!best || Math.abs(m) < Math.abs(best.m)) best = { k, m }; }
            }
          }
          if (!best) break;
          shift[best.k] += best.m; list = placed(shift);
        }
      }
      if (clash(list)) return;
    }
    for (const { x, at: a } of list) x.at = a.map(q16);
    const now = sn.hit && sn.to.length > 0;
    if (now && !d.snapped) { flash([p.id, ...sn.to]); try { navigator.vibrate && navigator.vibrate(8); } catch {} }
    d.snapped = now;
    draw();
  }
  /** A hole dragged across its panel (to the 1/8", onto the middle lines), never off it or into another hole. */
  function moveHole(e) {
    const d = S.drag, p = d.p, o = d.o, r = ray(e.clientX, e.clientY), [a, b] = axesOf(p);
    const pt = p.at.slice(); pt[p.ax] += (d.s * p.t) / 2;
    const q = planeHit(r, p.ax, pt); if (!q) return;
    let u = q[a] - p.at[a] - d.off[0], v = q[b] - p.at[b] - d.off[1];
    u = Math.round(u * 8) / 8; v = Math.round(v * 8) / 8;
    if (Math.abs(u) < 0.4) u = 0; if (Math.abs(v) < 0.4) v = 0;
    const [ex, ey] = half(o), mx = p.w / 2 - EDGE_M - ex, my = p.h / 2 - EDGE_M - ey;
    if (mx >= 0) u = Math.max(-mx, Math.min(mx, u)); if (my >= 0) v = Math.max(-my, Math.min(my, v));
    const was = [o.u, o.v];
    o.u = u; o.v = v;
    if (!holeFits(p, o)) { o.u = was[0]; o.v = was[1]; return; }
    if (was[0] !== u || was[1] !== v) { d.moved = true; paint(); draw(); }
  }

  // ------------------------------------------------------------------ the cut list
  cutsB.onclick = () => openSheet((sp) => {
    sp.classList.add("cbx-cutlist");
    sp.append(h("h3", "", "Cuts"));
    if (!D.pieces.length) return;
    const ul = h("div", "cbx-cl");
    D.pieces.forEach((p, i) => {
      const row = h("div", "cbx-cr");
      row.append(h("b", "", letter(i)), h("span", "", p.lum ? `${p.lum} · ${show(p.w)}${cm() ? " cm" : ""}` : `${show(p.w)} × ${show(p.h)} × ${show(p.t)}${cm() ? " cm" : ""}`));
      ul.append(row);
      for (const o of p.holes) {
        const hr = h("div", "cbx-cr cbx-ch");
        const len = o.k === "sub" ? "" : ` · L ${show(Math.max(p.t, o.L || p.t))}`;
        const what = (o.k === "slot" ? `Slot ${show(o.w)} × ${show(o.h)}` : `${o.k === "sub" ? "Sub" : "Port"} ⌀${show(o.d)}`) + len;
        hr.append(h("span", "", ""), h("span", "", `${what} @ ${show(o.u + p.w / 2)}, ${show(o.v + p.h / 2)}`));
        ul.append(hr);
      }
    });
    const lum = lumberOf(D);
    for (const k of Object.keys(lum)) { const r = h("div", "cbx-cr cbx-boards"); r.append(h("span", "", ""), h("span", "", `${k} · ${lum[k].boards} × 8 ft`)); ul.append(r); }
    sp.append(ul);
  });

  // ------------------------------------------------------------------ saved, posted
  const savedOf = (id) => savedCustom().find((x) => x.id === id) || null;
  const dirty = () => { if (!D.pieces.length) return false; const s0 = D.id && savedOf(D.id); return !s0 || JSON.stringify(s0.pieces) !== snapshot(); };
  /** Another design on screen (from the saved ones, a post or the Box page); asks first if this one isn't saved. */
  async function open(des, ask = true) {
    if (!des || !Array.isArray(des.pieces)) return false;
    if (ask && dirty() && des.id !== D.id && !(await confirmDialog("Replace the box on screen?", { text: "It isn't saved yet.", ok: "Replace", danger: true }))) return false;
    D.pieces = JSON.parse(JSON.stringify(des.pieces)); D.units = des.units === "cm" ? "cm" : "in";
    D.id = des.id || ""; D.name = des.name || "";
    D.next = Math.max(des.next || 0, ...D.pieces.map((p) => +String(p.id).slice(1) || 0)) + 1;
    S.sel = S.hole = null; S.undo = []; S.gapOff = false;
    for (const f of [fW, fH, fT, fD, fHW, fHH, fL, fX, fY]) f.i.value = "";
    fit(); changed(); readout();
    return true;
  }
  /** A square picture of the build, for a post. */
  const picture = () => new Promise((done2) => {
    if (!drawer || !D.pieces.length) { done2(null); return; }
    const keep = { yaw: V.yaw, pitch: V.pitch, dist: V.dist, T: V.T.slice() }, sel = S.sel, hole = S.hole, W = 1080;
    S.lit = new Set();
    cv.width = cv.height = W;
    fit(1);
    drawer.upload(meshFor(D, null, null, S.lit)); meshKey = "";
    const { mv, mvp } = camera(W, W);
    gl.viewport(0, 0, W, W); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); drawer.draw(mv, mvp);
    const c = document.createElement("canvas"); c.width = c.height = W;
    const g = c.getContext("2d"), gr = g.createRadialGradient(W / 2, W * 0.3, 0, W / 2, W * 0.3, W * 0.9);
    gr.addColorStop(0, "#1b1446"); gr.addColorStop(0.75, "#0a0820"); gr.addColorStop(1, "#0a0820");
    g.fillStyle = gr; g.fillRect(0, 0, W, W);
    g.drawImage(cv, 0, 0, W, W);
    Object.assign(V, keep); S.sel = sel; S.hole = hole; draw();
    c.toBlob((b) => done2(b), "image/jpeg", 0.9);
  });
  async function post() {
    if (!D.pieces.length) return;
    const code = encodeCustom(D);
    if (code.length > 8000) { toast("Too big to post"); return; }
    readout();
    const img = await picture();
    if (!img) { toast("Couldn't take a picture of the box"); return; }
    const text = [D.name || "Custom box", ttl.textContent].filter(Boolean).join(" · ");
    const { shareBoxPost } = await import("./social.js");
    closeSheet(); done(false);
    location.hash = "#social";
    setTimeout(() => shareBoxPost({ img, box: code, text }), 250);
  }
  menuB.onclick = () => openSheet((sp) => {
    sp.classList.add("cbx-lib");
    const name = h("input", "input cbx-name"); name.value = D.name || ""; name.maxLength = 60; name.placeholder = "Name"; name.autocomplete = "off";
    const saveB = btn("i-save", "Save", "primary cbx-save"), postB = btn("i-send", "Post", "cbx-post"), newB = btn("i-plus", "New", "cbx-new");
    const r1 = h("div", "cbx-row"); r1.append(name);
    const r2 = h("div", "cbx-row"); r2.append(saveB, postB, newB);
    saveB.disabled = postB.disabled = !D.pieces.length;
    saveB.onclick = () => {
      D.name = name.value.trim() || "Custom box";
      const id = saveCustom(D); if (!id) return;
      D.id = id; save(); toast("Saved"); closeSheet();
    };
    postB.onclick = () => { if (name.value.trim()) D.name = name.value.trim(); post(); };
    newB.onclick = async () => { if (await open({ pieces: [], units: D.units }, true)) closeSheet(); };
    sp.append(r1, r2);
    const list = savedCustom();
    if (list.length) {
      const ul = h("div", "cbx-saved");
      for (const it of list) {
        const row = h("div", "cbx-sv" + (it.id === D.id ? " on" : ""));
        const A2 = analyze(it), vol = A2.closed ? (D.units === "cm" ? `${(A2.net * IN3 * 1000).toFixed(1)} L` : `${(A2.net / 1728).toFixed(2)} ft³`) : "";
        const fb = A2.closed ? tuning(A2) : 0;
        const ob = h("button", "cbx-sv-open"); ob.type = "button";
        ob.append(h("b", "", it.name), h("span", "", [vol, fb ? fb.toFixed(0) + " Hz" : ""].filter(Boolean).join(" · ")));
        ob.onclick = async () => { if (await open(it, true)) closeSheet(); };
        const del = btn("i-trash", "", "cbx-sv-del"); del.setAttribute("aria-label", "Delete");
        del.onclick = async () => { if (!(await confirmDialog(`Delete "${it.name}"?`, { ok: "Delete", danger: true }))) return; deleteCustom(it.id); if (D.id === it.id) D.id = ""; row.remove(); };
        row.append(ob, del); ul.append(row);
      }
      sp.append(ul);
    }
  });

  // ------------------------------------------------------------------ closing
  const done = (fromBack) => {
    if (S.closed) return; S.closed = true;
    cancelAnimationFrame(V.raf); clearTimeout(S.litT);
    clearTimeout(saveT); try { localStorage.setItem(KEY, JSON.stringify(D)); } catch {}
    removeEventListener("keydown", onKey); removeEventListener("resize", draw);
    root.remove(); document.documentElement.classList.remove("bcam-on", "cbx-on");
    if (!fromBack) dropLayer("custombox");
  };
  const onKey = (e) => {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === "Escape") done(false);
    else if ((e.key === "Delete" || e.key === "Backspace") && S.sel) (S.hole ? holeDel : delB).click();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") undoB.click();
  };
  addEventListener("keydown", onKey);
  addEventListener("resize", draw);
  x.onclick = () => done(false);
  warnX.onclick = () => { S.gapOff = true; dismissGap(D.id); readout(); };
  pushLayer("custombox", () => done(true));

  fit(); paint(); draw(); readout();
  if (opts.design) open(opts.design, true);
  const api = { D, V, S, done, open, picture, post, readout: () => (readout(), A) };
  root.cbx = api;
  return api;
}
