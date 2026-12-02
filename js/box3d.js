// The sub box in 3D: a small WebGL renderer for the box from boxmath's layout (its panels, the port, the subs with their
// cones, surrounds and magnets), turned with a finger (drag), zoomed with a pinch or the wheel, reset with a double tap.
// Solid, see-through (the walls like glass, the port's air glowing, the chambers tinted) or with the top off. Without
// WebGL it draws the same box as lines.

const FINISH = {
  mdf: { wall: [0.74, 0.6, 0.43], inner: [0.8, 0.66, 0.48], edge: [0.35, 0.25, 0.15, 0.55] },
  black: { wall: [0.12, 0.12, 0.14], inner: [0.74, 0.6, 0.43], edge: [0.42, 0.4, 0.55, 0.7] },
  gray: { wall: [0.38, 0.39, 0.42], inner: [0.74, 0.6, 0.43], edge: [0.18, 0.18, 0.22, 0.6] },
};
const AIR = [0.25, 0.85, 1.0], SEALED = [0.73, 0.45, 1.0], VENTED = [0.3, 0.55, 1.0];

// ---------------------------------------------------------------------------------------------------- the sub, to scale
const IN = 0.0254;
/** How a sub is built, for drawing it to scale (metres): its motor grows a little with its size and a lot with its
 * power rating (a 12″ at 250 W: one small slug, about 4.6″ across; a 15″ at 1,500 W: three of 8.6″, like a Skar
 * VXF-15; a 15″ at 8,000 W: five of about 12″), it always passes through the cutout and stays inside the mounting
 * depth; the surround's roll grows with its excursion. */
/** How many bolt holes a frame has (8 on most; 6 on small subs, 12 on big ones). */
const sizeHoles = (z) => (z < 0.22 ? 6 : z < 0.43 ? 8 : 12);
/** The magnet's diameter (metres) for a size and a power rating: never wider than the cutout lets through, or than
 * slugs come (about 320 mm, 12.6″: more power past that stacks more of them). */
export function magnetFor(z, rc, pe) {
  const dm = (3.0 + 0.133 * (z / IN) + 2.0 * Math.log(Math.max(50, pe || 500) / 250)) * IN;
  return Math.max(0.3 * z, Math.min(dm, 2 * rc * 0.94, 12.6 * IN));
}
/** How a sub of this power is usually built: slugs stacked, spiders, Xmax (mm, one way), surround and basket. */
export function typicalBuild(pe, sizeIn = 12) {
  pe = Math.max(50, pe || 500);
  return {
    slugs: pe < 700 ? 1 : pe < 1200 ? 2 : pe < 4500 ? 3 : pe < 7500 ? 4 : pe < 13000 ? 5 : 6,
    spiders: pe < 1000 ? 1 : pe < 10000 ? 2 : 3,
    xmax: Math.round(Math.min(60, 9 * Math.pow(pe / 250, 0.42) * Math.pow(Math.max(6, sizeIn) / 12, 0.3))),
    surround: pe < 700 ? "foam" : pe < 3000 ? "high" : "stitched",
    basket: pe < 700 ? "stamped" : "cast",
  };
}
export function subParts(s) {
  // (the frame: its real outside size, a little over the nominal one: a 15" sub is about 15 1/2" across)
  // (a mini sub: its lip and frame in proportion, not a big sub's)
  const z = Math.max(0.05, s.size || 0.3), rc = Math.max(0.025, (s.cutout || z * 0.92) / 2), rf = Math.max(z / 2 + Math.min(0.25 * IN, 0.07 * z), rc + Math.min(0.45 * IN, 0.1 * z));
  const pe = Math.max(50, s.pe || 500), xmax = Math.max(0.003, s.xmax || 0.012);
  const dm = magnetFor(z, rc, pe), lk = s.look || {}, built = lk.slugs >= 1;
  const slugs = built ? Math.min(8, Math.round(lk.slugs)) : typicalBuild(pe).slugs;
  const spiders = lk.spiders >= 1 ? Math.min(4, Math.round(lk.spiders)) : typicalBuild(pe).spiders;
  const panel = s.panel || 0.019, depth = Math.max(s.depth || z * 0.5, panel + 0.04);
  // the motor's parts (a ferrite slug about 0.115 of its diameter thick: 1" on the VXF), the plates either side
  let slugH = 0.115 * dm, plate = 0.06 * dm, back = 0.06 * dm, bump = 0.03 * dm;
  const cd = z * 0.12 + xmax * 0.5;                                            // how deep the cone dishes in
  const basketMin = cd + 1.8 * xmax + 0.04 + (spiders - 1) * 0.008;            // the cone, spiders and their travel
  let motor = plate + slugs * slugH + back + bump;
  if (depth - motor < basketMin) { const k = Math.max(0.3, (depth - basketMin) / motor); slugH *= k; plate *= k; back *= k; bump *= k; motor *= k; }
  // (a sub from the list, deep, with a small motor: its slugs thicker, so the motor takes a real share of the depth;
  // a sub someone built is drawn as built)
  if (!built && motor < 0.36 * depth) { const add = (0.36 * depth - motor) / slugs; slugH += Math.min(add, slugH * 0.8); motor = plate + slugs * slugH + back + bump; }
  const gap = 0;
  // the surround: wider for more excursion (a big roll on a long-throw sub)
  const roll = Math.min(z * 0.11, z * 0.035 + xmax * 1.4);
  const rs1 = Math.min(rf * 0.92, rc * 0.985), rs0 = Math.max(rs1 - roll, z * 0.2);
  const rvc = Math.max(0.0125, Math.min(dm * 0.2, z * 0.1));                    // the voice coil (3" on a 15")
  return { z, rf, rc, rs1, rs0, dm, slugs, spiders, slugH, plate, back, bump, gap, motor, depth, panel, rvc, rdc: Math.max(rvc * 1.7, z * 0.15) * (s.sq ? 1.15 : 1), cd, xmax, basket: depth - motor };
}
/** How deep a sub someone builds comes out (metres, from the mounting face back): its basket (the cone's dish, its
 * spiders and their travel) and its motor, the slugs stacked as chosen. */
export function buildDepth({ size, cutout, pe, xmax, slugs = 2, spiders = 1 }) {
  const z = Math.max(0.05, size || 0.3), rc = Math.max(0.025, (cutout || z * 0.92) / 2), x = Math.max(0.003, xmax || 0.012);
  const dm = magnetFor(z, rc, pe), motor = 0.06 * dm + Math.max(1, slugs) * 0.115 * dm + 0.06 * dm + 0.03 * dm;
  return motor + (z * 0.12 + x * 0.5) + 1.8 * x + 0.04 + (Math.max(1, spiders) - 1) * 0.008 + 0.01;
}

// ---------------------------------------------------------------------------------------------------- how a sub looks
// (colours, and the fourth number over 1: how glossy, for the light's highlight)
const BASKETS = {
  stamped: { frame: [0.07, 0.07, 0.08, 1.25], col: [0.08, 0.08, 0.09, 1.25], inner: [0.05, 0.05, 0.055, 1], arms: 8, armW: 0.2, thick: 0.012 },
  cast: { frame: [0.15, 0.15, 0.17, 1.45], col: [0.17, 0.17, 0.19, 1.45], inner: [0.1, 0.1, 0.11, 1], arms: 6, armW: 0.24, thick: 0.02 },
  alu: { frame: [0.45, 0.46, 0.5, 1.6], col: [0.47, 0.48, 0.52, 1.6], inner: [0.3, 0.3, 0.33, 1], arms: 6, armW: 0.24, thick: 0.02 },
  billet: { frame: [0.72, 0.73, 0.77, 1.9], col: [0.7, 0.71, 0.75, 1.9], inner: [0.42, 0.43, 0.46, 1], arms: 8, armW: 0.16, thick: 0.017 },
};
const SURROUNDS = {
  foam: { col: [0.045, 0.045, 0.05, 1.12], h: 1 },
  rubber: { col: [0.05, 0.05, 0.055, 1.5], h: 1.05 },
  high: { col: [0.045, 0.045, 0.05, 1.15], h: 1.55 },
  stitched: { col: [0.045, 0.045, 0.05, 1.15], h: 1.35, stitch: true },
};
const CONES = {
  black: { col: [0.075, 0.075, 0.085, 1.28] },
  gray: { col: [0.3, 0.31, 0.34, 1.3] },
  carbon: { col: [0.1, 0.1, 0.11, 1.55], alt: [0.2, 0.2, 0.22, 1.55], weave: true },
  red: { col: [0.55, 0.06, 0.08, 1.4] },
  blue: { col: [0.07, 0.2, 0.62, 1.4] },
  white: { col: [0.82, 0.82, 0.84, 1.3] },
};
export const LOOK_OPTIONS = {
  surround: [["foam", "Foam"], ["high", "High-roll foam"], ["stitched", "Stitched foam"], ["rubber", "Rubber"]],
  cone: [["black", "Black paper"], ["gray", "Gray"], ["carbon", "Carbon fiber"], ["red", "Red"], ["blue", "Blue"], ["white", "White"]],
  cap: [["dome", "Dome"], ["inverted", "Inverted"], ["flat", "Flat"]],
  basket: [["stamped", "Stamped steel"], ["cast", "Cast aluminum (black)"], ["alu", "Cast aluminum (raw)"], ["billet", "Billet (polished)"]],
};
/** A sub's look: the one someone built, or (a sub from the list) what that kind of sub usually has. */
function lookOf(s) {
  const k = s.look || {}, x = s.xmax || 0.012;
  return { surround: k.surround || (x > 0.02 ? "high" : "foam"), cone: k.cone || "black", cap: k.cap || "dome", capColor: k.capColor || "#1c1c20", capImg: k.capImg || "", basket: k.basket || ((s.pe || 500) < 700 ? "stamped" : "cast") };
}
/** A square sub's shape: a square with its corners rounded (as on Kicker's Solo-X and L7s), half its side 1, the
 * corners' radius c. The point and the way out at step j of a loop round it (each quarter: half a side, the corner,
 * half a side; starting at the middle of the side to the right). */
const RQ_H = 2, RQ_A = 8, RQ_N = 4 * (2 * RQ_H + RQ_A);
function rsq(j, c, H = RQ_H, A = RQ_A) {
  const Q = 2 * H + A, q = Math.floor(j / Q) % 4, m = j - Math.floor(j / Q) * Q;
  let x, y, nx, ny;
  if (m <= H) { x = 1; y = (1 - c) * (m / H); nx = 1; ny = 0; }
  else if (m <= H + A) { const a = ((m - H) / A) * (Math.PI / 2); nx = Math.cos(a); ny = Math.sin(a); x = 1 - c + c * nx; y = 1 - c + c * ny; }
  else { x = (1 - c) * (1 - (m - H - A) / H); y = 1; nx = 0; ny = 1; }
  for (let i = 0; i < q; i++) { [x, y] = [-y, x]; [nx, ny] = [-ny, nx]; }
  return [x, y, nx, ny];
}
/** How far out that shape is, the way of angle ph (from its middle). */
function rsqK(ph, c) {
  let x = Math.abs(Math.cos(ph)), y = Math.abs(Math.sin(ph));
  if (y > x) [x, y] = [y, x];
  if (y / x <= 1 - c) return 1 / x;
  const b = (x + y) * (1 - c);
  return b + Math.sqrt(Math.max(0, b * b - 2 * (1 - c) * (1 - c) + c * c));
}
/** The pictures on dust caps: each decoded once into a small square of colours (id -> { n, d: rgb bytes }). */
const CAPS = new Map(), capWatch = new Set();
export function onCapImage(fn) { capWatch.add(fn); return () => capWatch.delete(fn); }
export function setCapImage(id, url) {
  if (!id || !url || CAPS.has(id)) return;
  CAPS.set(id, null);
  const im = new Image();
  im.onload = () => {
    try {
      // (square, 512 px: sharp on the cap, and a size the 3D can smooth at any zoom)
      const n = 512, cv = document.createElement("canvas"); cv.width = cv.height = n;
      const g = cv.getContext("2d"); g.imageSmoothingQuality = "high";
      const sz = Math.min(im.naturalWidth, im.naturalHeight), sx = (im.naturalWidth - sz) / 2, sy = (im.naturalHeight - sz) / 2;
      g.drawImage(im, sx, sy, sz, sz, 0, 0, n, n);
      CAPS.set(id, { canvas: cv, v: Date.now() });
      for (const f of capWatch) try { f(); } catch {}
    } catch { CAPS.delete(id); }
  };
  im.onerror = () => CAPS.delete(id);
  im.src = url;
}

/** The words engraved in every box's side: "FifTeam Media" drawn once into a small bitmap, as runs of ink along its
 * rows ([row, from, to] in pixels), with its size and shape. (Nothing to draw with, outside a browser: null.) */
let ENGRAVE;
export function engraveMask() {
  if (ENGRAVE !== undefined) return ENGRAVE;
  ENGRAVE = null;
  try {
    const cv = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(720, 96) : typeof document !== "undefined" ? Object.assign(document.createElement("canvas"), { width: 720, height: 96 }) : null;
    const g = cv && cv.getContext("2d", { willReadFrequently: true });
    if (!g) return null;
    g.fillStyle = "#000"; g.font = '800 62px "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif'; g.textBaseline = "middle";
    g.fillText("FifTeam Media", 8, 48);
    const d = g.getImageData(0, 0, 720, 96).data, ink = (x, y) => d[(y * 720 + x) * 4 + 3] > 110;
    let x0 = 720, x1 = -1, y0 = 96, y1 = -1;
    for (let y = 0; y < 96; y++) for (let x = 0; x < 720; x++) if (ink(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 < 0) return null;
    // (at half the resolution: plenty for its size, a quarter of the pieces)
    const runs = [], h2 = Math.ceil((y1 - y0 + 1) / 2), w2 = Math.ceil((x1 - x0 + 1) / 2);
    const on = (cx, cy) => { let n = 0; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const x = x0 + cx * 2 + i, y = y0 + cy * 2 + j; if (x <= x1 && y <= y1 && ink(x, y)) n++; } return n >= 2; };
    for (let r = 0; r < h2; r++) { let s = -1; for (let c = 0; c <= w2; c++) { const o = c < w2 && on(c, r); if (o && s < 0) s = c; if (!o && s >= 0) { runs.push([r, s, c]); s = -1; } } }
    ENGRAVE = { runs, w: w2, h: h2, ar: w2 / h2 };
  } catch { ENGRAVE = null; }
  return ENGRAVE;
}

// ---------------------------------------------------------------------------------------------------- matrices
const m4 = () => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
function mul4(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
  return o;
}
function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2), m = new Float32Array(16); m[0] = t / asp; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = (2 * f * n) / (n - f); return m; }
function rotX(a) { const m = m4(), c = Math.cos(a), s = Math.sin(a); m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; }
function rotY(a) { const m = m4(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; return m; }
function trans(x, y, z) { const m = m4(); m[12] = x; m[13] = y; m[14] = z; return m; }
const xf = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14], m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]];
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ---------------------------------------------------------------------------------------------------- the meshes
/** Triangles (position, normal, colour) and lines, from the layout. tri: { opaque: [], clear: [{ v: [30 floats], c: centre }] } */
const rgbOf = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); const n = m ? parseInt(m[1], 16) : 0x7a4bff; return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
/** Which step of putting the box together a part belongs to (the build preview): bottom, back, left, right, top, front
 * (every layer of the baffle), divider, port (its walls, bend strips, tubes and air), brace, subs; chamber. */
export function partKey(p) {
  if (p.kind === "dowel") return "brace";
  if (p.kind === "prism") return "port";
  if (p.group === "wall") return p.name;
  if (p.group === "inner") return p.name === "divider" ? "divider" : "port";
  if (p.group === "air") return "port";
  return p.group;
}
// (where a piece comes from as it goes into place, world directions: the front toward the viewer, +z)
const FROM = { bottom: [0, -1, 0], top: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0], back: [0, 0, -1], front: [0, 0, 1], subs: [0, 0, 1], divider: [0, 1, 0], port: [0, 1, 0], brace: [0, 1, 0] };
const TINT = [0.62, 0.47, 1];
// mo (the amp test): { part: "static" } everything but what moves with the cone; { part: "moving", x: [each sub's cone
// travel, m, out positive], wr: [how wrinkled each surround is, 0 to 1], wph } only what moves: the surround, the cone,
// the dust cap, the spiders and the voice coil, where the cone is now.
function build(L, mode, finish, paint, asm = null, floor = true, mo = null) {
  const MOV = !!mo && mo.part === "moving", STAT = !!mo && mo.part === "static";
  // (painted: the colour chosen on the outside, a satin look; MDF inside)
  const F = finish === "paint" ? { wall: rgbOf(paint).map((v) => Math.min(1, v * 0.92 + 0.04)), inner: FINISH.mdf.inner, edge: [...rgbOf(paint).map((v) => v * 0.45), 0.7] } : FINISH[finish] || FINISH.mdf;
  // (the build preview: only the steps so far; the one going in now slides into place from its side, tinted)
  let OFF = [0, 0, 0], HI = false;
  const reach = Math.max(L.W, L.H, L.D) * 0.75;
  const ease = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
  const shown = (key) => !asm || asm.show.has(key);
  const place = (key) => {
    HI = !!asm && asm.hi && asm.hi.includes(key);
    const d = FROM[key], k = asm && asm.anim && asm.anim.keys.includes(key) && d ? (1 - ease(asm.anim.t)) * reach : 0;
    OFF = d ? [d[0] * k, d[1] * k, d[2] * k] : [0, 0, 0];
  };
  const tint = (col) => (HI ? [...col.slice(0, 3).map((v, i) => v * 0.45 + TINT[i] * 0.55), col[3]] : col);
  const W = (p) => [p[0] - L.W / 2 + OFF[0], p[1] - L.H / 2 + OFF[1], (L.D + L.Dt) / 4 - p[2] + OFF[2]];   // layout (z from the front) -> world (front toward +z)
  const opaque = [], clear = [], lines = [], caps = [], inst = [];
  const tri = (a, b, c, n, col) => {
    if (col[3] < 0.999) { clear.push({ v: [...a, ...n, ...col, ...b, ...n, ...col, ...c, ...n, ...col], c: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3] }); return; }
    // (straight in: this runs for every triangle, every frame while the amp test plays)
    const n0 = n[0], n1 = n[1], n2 = n[2], c0 = col[0], c1 = col[1], c2 = col[2], c3 = col[3];
    opaque.push(a[0], a[1], a[2], n0, n1, n2, c0, c1, c2, c3, b[0], b[1], b[2], n0, n1, n2, c0, c1, c2, c3, c[0], c[1], c[2], n0, n1, n2, c0, c1, c2, c3);
  };
  const quad = (a, b, c, d, col) => { const n = norm(cross(sub3(c, a), sub3(d, b))); tri(a, b, c, n, col); tri(a, c, d, n, col); };
  const FACES = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 2, 6, 5]];
  const EDGES = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  const see = mode === "see", open = mode === "open";
  // the holes cut through the wood: each sub's cutout, each round port's tube (in layout coordinates: where it starts,
  // the way into the wood, how deep, how wide)
  const holes = [];
  for (const s of L.subs) holes.push({ at: s.at, into: s.dir.map((v) => -v), deep: s.panel, r: s.cutout / 2, sq: !!s.sq });
  for (const p of L.ports) for (const tb of p.tubes || []) holes.push({ at: tb.at, into: tb.dir, deep: tb.through, r: tb.r + 0.003 });
  const axisOf = (d) => (Math.abs(d[0]) > 0.5 ? 0 : Math.abs(d[2]) > 0.5 ? 2 : 1);
  const holesIn = (c) => {
    const lo = [0, 1, 2].map((k) => Math.min(...c.map((q) => q[k]))), hi = [0, 1, 2].map((k) => Math.max(...c.map((q) => q[k])));
    return holes.filter((h) => {
      const a = axisOf(h.into), s = Math.sign(h.into[a]), z0 = h.at[a], z1 = h.at[a] + s * h.deep;
      if (lo[a] < Math.min(z0, z1) - 1e-6 || hi[a] > Math.max(z0, z1) + 1e-6) return false;
      return [0, 1, 2].every((k) => k === a || (h.at[k] + h.r > lo[k] && h.at[k] - h.r < hi[k]));
    });
  };
  // a flat face with holes (round, or square for a square sub): cut into thin strips, each strip the wood between the
  // holes (as trapezoids)
  const holedFace = (pts, hs, a, col) => {
    const ui = a === 0 ? 2 : 0, vi = a === 1 ? 2 : 1, P2 = pts.map((q) => [q[ui], q[vi]]), fixed = pts[0][a];
    const to3 = (u, v) => { const o = [0, 0, 0]; o[a] = fixed; o[ui] = u; o[vi] = v; return o; };
    const hs2 = hs.map((h) => { const w = W(h.at); return { u: w[ui], v: w[vi], r: h.r, sq: h.sq }; });
    const vmin = Math.min(...P2.map((q) => q[1])), vmax = Math.max(...P2.map((q) => q[1]));
    const cuts = new Set([vmin, vmax]);
    for (const h of hs2) for (let i = 0; i <= 18; i++) { const v = h.v - h.r + (2 * h.r * i) / 18; if (v > vmin && v < vmax) cuts.add(v); }
    const ys = [...cuts].sort((x, y) => x - y);
    const span = (v) => {                                     // the face's u range at height v (a convex quad)
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < 4; i++) {
        const [u0, v0] = P2[i], [u1, v1] = P2[(i + 1) % 4];
        if ((v - v0) * (v - v1) <= 0 && v0 !== v1) { const u = u0 + ((v - v0) / (v1 - v0)) * (u1 - u0); lo = Math.min(lo, u); hi = Math.max(hi, u); }
        else if (v0 === v1 && Math.abs(v - v0) < 1e-9) { lo = Math.min(lo, u0, u1); hi = Math.max(hi, u0, u1); }
      }
      return [lo, hi];
    };
    const n = [0, 0, 0]; n[a] = 1;
    for (let i = 0; i < ys.length - 1; i++) {
      const ya = ys[i], yb = ys[i + 1], ym = (ya + yb) / 2, [a0, a1] = span(ya), [b0, b1] = span(yb);
      const act = hs2.filter((h) => Math.abs(ym - h.v) < h.r).sort((p, q) => p.u - q.u);
      const hw = (h, y) => (h.sq ? h.r : Math.sqrt(Math.max(0, h.r * h.r - (y - h.v) ** 2)));
      let ca = a0, cb = b0;
      const piece = (ea, eb) => { if (ea - ca > 1e-7 || eb - cb > 1e-7) { tri(to3(ca, ya), to3(ea, ya), to3(eb, yb), n, col); tri(to3(ca, ya), to3(eb, yb), to3(cb, yb), n, col); } };
      for (const h of act) { piece(Math.max(ca, h.u - hw(h, ya)), Math.max(cb, h.u - hw(h, yb))); ca = Math.max(ca, h.u + hw(h, ya)); cb = Math.max(cb, h.u + hw(h, yb)); }
      piece(a1, b1);
    }
  };
  for (const p of MOV ? [] : L.parts) {
    if (p.kind === "dowel") continue;                         // (drawn round, below)
    const key = partKey(p);
    if (!shown(key) && !(key === "chamber" && asm && asm.done)) continue;
    place(key);
    if (p.kind === "prism") {
      // a port bend's 45° strip: a triangle run along the bend
      const col = tint([...F.inner, 1]), a = p.p.map(W), b = p.p.map((q) => W(q.map((x, k) => x + p.ext[k])));
      const n0 = norm(cross(sub3(a[1], a[0]), sub3(a[2], a[0])));
      tri(a[0], a[1], a[2], n0, col); tri(b[0], b[2], b[1], n0, col);
      for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; quad(a[i], a[j], b[j], b[i], col); lines.push(a[i], b[i], [0.35, 0.25, 0.15, 0.45]); }
      continue;
    }
    let col, edge = null;
    if (p.group === "wall") {
      if (open && p.name === "top") continue;
      col = see ? [...F.wall, 0.13] : [...F.wall, 1];
      edge = see ? [0.78, 0.7, 1, 0.55] : F.edge;
    } else if (p.group === "inner") { col = [...F.inner, 1]; edge = [0.35, 0.25, 0.15, 0.45]; }
    else if (p.group === "brace") { col = [0.86, 0.72, 0.52, 1]; edge = [0.4, 0.3, 0.18, 0.5]; }
    else if (p.group === "air") { if (!see && !open) continue; col = [...AIR, 0.3]; }
    else if (p.group === "chamber") { if (!see) continue; col = [...(p.vented ? VENTED : SEALED), 0.07]; }
    else continue;
    col = tint(col);
    const c = p.c.map(W);
    const hs = p.group === "wall" || p.group === "inner" ? holesIn(p.c) : [];
    const ax = hs.length ? axisOf(hs[0].into) : -1;
    FACES.forEach((f, i) => {
      // (the faces across a hole's way get the hole: front and back faces for z, the left and right ones for x)
      if ((ax === 2 && i < 2) || (ax === 0 && (i === 4 || i === 5)) || (ax === 1 && (i === 2 || i === 3))) holedFace(f.map((k) => c[k]), hs, ax, col);
      else quad(c[f[0]], c[f[1]], c[f[2]], c[f[3]], col);
    });
    if (edge) for (const [a, b] of EDGES) lines.push(c[a], c[b], HI ? [0.85, 0.75, 1, 0.9] : edge);
  }
  place("");
  // surfaces of revolution: a profile [[r, h]] round an axis (h along it) at a centre. Square (sq: how round its
  // corners are, 0 sharp; a number, or one for each point of the profile): the same profile swept round a square with
  // rounded corners instead (r half its side, the sides along the box's edges). warp(i, ph): how much further out the
  // profile's point i is at angle ph (a square sub's basket arms, reaching out to its square rim).
  const lathe = (prof, at, dir, col, seg = 40, sq = false, from = 0, to = 2 * Math.PI, warp = null) => {
    const a = norm(dir), u = norm(Math.abs(a[1]) < 0.9 ? cross(a, [0, 1, 0]) : cross(a, [1, 0, 0])), v = cross(a, u);
    const isSq = sq !== false && sq != null, cOf = (i) => (typeof sq === "function" ? sq(i) : sq === true ? 0 : +sq);
    const P = (r, h, X, Y) => [at[0] + a[0] * h + (u[0] * X + v[0] * Y) * r, at[1] + a[1] * h + (u[1] * X + v[1] * Y) * r, at[2] + a[2] * h + (u[2] * X + v[2] * Y) * r];
    const wp = (i, ph) => (warp ? warp(i, ph) : 1);
    for (let i = 0; i < prof.length - 1; i++) {
      const [r0, h0] = prof[i], [r1, h1] = prof[i + 1];
      const dr = r1 - r0, dh = h1 - h0, l = Math.hypot(dr, dh) || 1, nr = dh / l, nh = -dr / l;
      const c0 = isSq ? cOf(i) : 0, c1 = isSq ? cOf(i + 1) : 0, n = isSq ? RQ_N : seg;
      for (let k = 0; k < n; k++) {
        let A, B, Cc, Dd, oc, os;
        if (isSq) {
          // (the way a side faces: straight out of the side it's on, turning round the corners)
          const p0 = rsq(k, c0), p1 = rsq(k + 1, c0), q0 = rsq(k, c1), q1 = rsq(k + 1, c1);
          A = P(r0, h0, p0[0], p0[1]); B = P(r0, h0, p1[0], p1[1]); Cc = P(r1, h1, q1[0], q1[1]); Dd = P(r1, h1, q0[0], q0[1]);
          const nx = p0[2] + p1[2], ny = p0[3] + p1[3], nl = Math.hypot(nx, ny) || 1; oc = nx / nl; os = ny / nl;
        } else {
          const ph0 = from + (k / seg) * (to - from), ph1 = from + ((k + 1) / seg) * (to - from), pm = (ph0 + ph1) / 2;
          const c0s = [Math.cos(ph0), Math.sin(ph0)], c1s = [Math.cos(ph1), Math.sin(ph1)];
          A = P(r0 * wp(i, ph0), h0, ...c0s); B = P(r0 * wp(i, ph1), h0, ...c1s); Cc = P(r1 * wp(i + 1, ph1), h1, ...c1s); Dd = P(r1 * wp(i + 1, ph0), h1, ...c0s);
          oc = Math.cos(pm); os = Math.sin(pm);
        }
        const nn = [(u[0] * oc + v[0] * os) * nr + a[0] * nh, (u[1] * oc + v[1] * os) * nr + a[1] * nh, (u[2] * oc + v[2] * os) * nr + a[2] * nh];
        const cc = typeof col === "function" ? col(i, k) : col;
        tri(A, B, Cc, nn, cc); tri(A, Cc, Dd, nn, cc);
      }
    }
  };
  const toW = (d) => [d[0], d[1], -d[2]];          // a direction, layout -> world
  if (shown("subs")) place("subs");
  let si = -1, grp = null;
  // (the amp test, every frame: a sub just like one already drawn, moving the same, is that one's pieces moved over)
  const groups = new Map();
  for (const s of shown("subs") ? L.subs : []) {
    si++;
    const S = subParts(s), z = S.z, out = toW(s.dir), K = lookOf(s);
    // (where its cone is now, and how wrinkled its surround: at rest unless the amp test is playing)
    const xm = MOV && mo.x ? +mo.x[si] || 0 : 0, wr = MOV && mo.wr ? Math.max(0, Math.min(1, +mo.wr[si] || 0)) : 0, wph = MOV ? +mo.wph || 0 : 0;
    if (MOV) {
      const key = JSON.stringify([s.size, s.cutout, s.depth, s.pe, s.xmax, !!s.sq, !!s.inv, s.dir, s.look || null, xm, wr]), g = groups.get(key), p0 = W(s.at);
      if (g) { g.copies.push([p0[0] - g.at[0], p0[1] - g.at[1], p0[2] - g.at[2]]); continue; }
      grp = { o0: opaque.length, c0: caps.length, at: p0, copies: [] }; groups.set(key, grp);
    }
    // (inverted: turned round, so everything behind the cone is outside; the frame still sits on the wood)
    const dir = s.inv ? out.map((v) => -v) : out, at = s.inv ? W(s.at).map((v, k) => v + out[k] * 0.009) : W(s.at);
    const { rf, rc, rs1, rs0, rdc, cd, rvc } = S, sq = !!s.sq;
    const ax = norm(dir), bu = norm(Math.abs(ax[1]) < 0.9 ? cross(ax, [0, 1, 0]) : cross(ax, [1, 0, 0])), bv = cross(ax, bu);
    const pt = (r, hh, ph) => [0, 1, 2].map((k) => at[k] + ax[k] * hh + (bu[k] * Math.cos(ph) + bv[k] * Math.sin(ph)) * r);
    // (a square sub: its corners rounded, like a Kicker Solo-X: the frame's a little (never so much the cutout's corners
    // show past it), rounder toward the middle, the dust cap the roundest; everything out front square, the basket's
    // rim too, its arms reaching out into the corners, round from the spiders back)
    const cF = sq ? Math.max(0.05, Math.min(0.2, (Math.SQRT2 * (rf - rc) - 0.003) / ((Math.SQRT2 - 1) * rf))) : 0, cCap = 0.38;
    const cAt = (r) => cF + (cCap - cF) * Math.max(0, Math.min(1, (rs1 - r) / Math.max(1e-6, rs1 - rdc)));
    const shapeOf = (prof) => (sq ? (i) => cAt(prof[i][0]) : false);
    const sqk = (ph, r) => (sq ? rsqK(ph, r == null ? cF : cAt(r)) : 1);
    // the materials (the fourth number over 1: how glossy it is, for the light's highlight)
    const B = BASKETS[K.basket] || BASKETS.cast, frameC = B.frame, basketC = B.col, basketIn = B.inner;
    const chrome = [0.78, 0.79, 0.83, 1.95], ferrite = [0.07, 0.07, 0.075, 1.2], gasket = [0.05, 0.05, 0.055, 1.05];
    const SUR = SURROUNDS[K.surround] || SURROUNDS.foam;
    // the frame: a thick cast flange, a foam gasket on its face, its screws
    if (!MOV) {
    lathe([[rf, 0], [rf, 0.008], [rf - 0.003, 0.0105], [rs1 + 0.008, 0.0105], [rs1 + 0.004, 0.008], [rs1, 0.006]], at, dir, frameC, 64, sq ? cF : false);
    const gR0 = (rf + rs1 + 0.008) / 2 + 0.006, gR1 = rf - 0.0035;
    if (gR1 > gR0) lathe([[gR1, 0.0105], [gR1, 0.0122], [gR0, 0.0122], [gR0, 0.0105]], at, dir, gasket, 64, sq ? cF : false);
    // (a square frame: its screws in the corners, and (bigger subs) the middle of each side)
    const holes = sq ? (z < 0.22 ? 4 : 8) : sizeHoles(z);
    for (let k = 0; k < holes; k++) {
      const ph = sq ? (holes === 4 ? Math.PI / 4 + (k * Math.PI) / 2 : (k * Math.PI) / 4) : (k / holes) * 2 * Math.PI + Math.PI / holes, rr = (rf + rs1 + 0.008) / 2;
      const c = pt(rr * (sq ? sqk(ph) * 0.985 : 1), 0, ph);
      // (a screw: a black washer, a domed chrome head with its cross)
      lathe([[0.0062, 0.0106], [0.0062, 0.0118], [0, 0.0118]], c, dir, [0.03, 0.03, 0.035, 1.3], 16);
      lathe([[0.0048, 0.0118], [0.0044, 0.0136], [0.003, 0.0146], [0, 0.0149]], c, dir, chrome, 16);
      for (const a2 of [0, Math.PI / 2]) {
        const e1 = [0, 1, 2].map((q) => bu[q] * Math.cos(ph + a2) + bv[q] * Math.sin(ph + a2)), e2 = [0, 1, 2].map((q) => bu[q] * -Math.sin(ph + a2) + bv[q] * Math.cos(ph + a2));
        const o = (u, w) => [0, 1, 2].map((q) => c[q] + ax[q] * 0.0151 + e1[q] * u + e2[q] * w);
        quad(o(-0.003, -0.0005), o(0.003, -0.0005), o(0.003, 0.0005), o(-0.003, 0.0005), [0.1, 0.1, 0.12, 1]);
      }
    }
    }
    const coneTo = -cd * 0.85;
    if (!STAT) {
    // the surround: a half roll (taller on a high-roll; rubber a little glossier), stitched where it's stitched. It moves
    // with the cone: always the same length of foam from the frame's edge (still) to the cone's (moved), so it flattens
    // and leans over as the cone travels; past about half its Xmax it buckles into wrinkles round the roll, most on the
    // way in, as real foam does
    {
      const w = (rs1 - rs0) / 2, sLen = Math.PI * w, kH = 0.85 * SUR.h, A0r = rs1, A0h = 0.006, B0r = rs0, B0h = 0.006 + xm;
      const c0 = Math.hypot(B0r - A0r, B0h - A0h), c = Math.min(c0, sLen * 0.97), ur = (B0r - A0r) / c0, uh = (B0h - A0h) / c0, nr = uh, nh = -ur;
      let th = Math.PI / 2;
      for (let i = 0; i < 28; i++) { const f = Math.sin(th) / th - c / sLen, df = (th * Math.cos(th) - Math.sin(th)) / (th * th); th = Math.max(0.03, Math.min(Math.PI / 2, th - f / df)); }
      const Rr = c0 / (2 * Math.sin(th)), Mr = (A0r + B0r) / 2, Mh = (A0h + B0h) / 2, Rn = 12;
      const nW = Math.max(12, Math.round((Math.PI * (rs0 + rs1)) / (w * 1.9))), amp = wr * w * 0.26;
      const prof = [];
      for (let i = 0; i <= Rn; i++) {
        const t = i / Rn, ph = -th + 2 * th * t, er = ur * Math.sin(ph) + nr * Math.cos(ph), eh = uh * Math.sin(ph) + nh * Math.cos(ph);
        const d = Rr * (Math.cos(ph) - Math.cos(th));                      // (out from the chord: the roll's height there)
        prof.push([Mr - nr * Rr * Math.cos(th) + Rr * er + nr * d * (kH - 1), Mh - nh * Rr * Math.cos(th) + Rr * eh + nh * d * (kH - 1), er, eh, Math.pow(Math.sin(Math.PI * t), 1.5)]);
      }
      const n = sq ? 4 * (2 * 5 + 16) : 112, ring = (k, r) => { if (sq) return rsq(k, cAt(r), 5, 16); const a = (k / n) * 2 * Math.PI; return [Math.cos(a), Math.sin(a)]; };
      // (each fold: its crest catching the light, its crease in shadow)
      const shade = [];
      const G = prof.map(([r, hh, er, eh, wgt], i) => { shade[i] = []; return Array.from({ length: n + 1 }, (_, k) => {
        const a = (k / n) * 2 * Math.PI, wave = amp ? Math.sin(nW * a + wph + 0.7 * Math.sin(3 * a + wph * 0.3)) : 0, dl = amp * wgt * wave;
        shade[i][k] = wr * wgt * wave;
        const rr = r + dl * er, h2 = hh + dl * eh, [X, Y] = ring(k, r);
        return [0, 1, 2].map((q) => at[q] + ax[q] * h2 + (bu[q] * X + bv[q] * Y) * rr);
      }); });
      for (let i = 0; i < Rn; i++) for (let k = 0; k < n; k++) {
        const sh = amp ? (shade[i][k] + shade[i][k + 1] + shade[i + 1][k] + shade[i + 1][k + 1]) / 4 : 0;
        quad(G[i][k], G[i][k + 1], G[i + 1][k + 1], G[i + 1][k], sh ? [...SUR.col.slice(0, 3).map((v) => Math.max(0.01, Math.min(1, v * (1 + 2.4 * sh)))), SUR.col[3] + 0.25 * Math.max(0, sh)] : SUR.col);
      }
    }
    // the cone: dished down to the dust cap, a touch lighter toward the middle (its sheen); carbon fibre woven
    const CN = CONES[K.cone] || CONES.black;
    const cone = Array.from({ length: 13 }, (_, k) => { const tt = k / 12; return [rs0 + (rdc - rs0) * tt, 0.006 + (coneTo - 0.006) * Math.pow(tt, 0.85)]; });
    const coneCol = CN.weave ? (i, k) => ((i + k) % 2 ? CN.col : CN.alt) : (i) => [...CN.col.slice(0, 3).map((v) => Math.min(1, v * (1 + 0.04 * i))), CN.col[3]];
    lathe(cone.map(([r, hh]) => [r, hh + xm]), at, dir, coneCol, MOV ? 72 : 96, shapeOf(cone));
    if (SUR.stitch) {
      // (stitching: short white stitches through the surround's glue edge, round the cone and the frame)
      for (const [r0, hh, n] of [[rs0 + 0.004, 0.0065 + xm, 72], [rs1 - 0.0035, 0.0068, 80]]) for (let k = 0; k < n; k++) {
        const ph = (k / n) * 2 * Math.PI, w = 0.0011, l = 0.0026;
        const er = [0, 1, 2].map((q) => bu[q] * Math.cos(ph) + bv[q] * Math.sin(ph)), et = [0, 1, 2].map((q) => -bu[q] * Math.sin(ph) + bv[q] * Math.cos(ph));
        const c = pt(r0 * sqk(ph, r0), hh + 0.0004, ph), o = (u, w2) => [0, 1, 2].map((q) => c[q] + er[q] * u + et[q] * w2);
        quad(o(-l / 2, -w / 2), o(l / 2, -w / 2), o(l / 2, w / 2), o(-l / 2, w / 2), [0.88, 0.88, 0.9, 1.1]);
      }
    }
    // the dust cap: a dome, inverted, or flat; its colour, or a picture on it; a thin trim ring where it meets the cone
    const capH = K.cap === "flat" ? 0.002 : K.cap === "inverted" ? -z * 0.022 : z * 0.03;
    const capPic = K.capImg ? CAPS.get(K.capImg) : null, capC = [...rgbOf(K.capColor || "#1c1c20"), 1.5];
    const R = 18, A = 96, capAt = (i) => { const ph = (i / R) * (Math.PI / 2), rr = rdc * Math.sin(ph); return [rr, coneTo + capH * Math.cos(ph)]; };
    const capProf = Array.from({ length: R + 1 }, (_, i) => capAt(R - i)).map(([r, hh]) => [r, hh + xm]);   // (edge to middle)
    // (a square sub's dust cap: square too, its corners well rounded)
    const capSq = sq ? cCap : false;
    if (capPic) {
      // (upright as seen: the picture's top toward the world's up, or (a sub firing up or down) toward the back; on a
      // square cap, the picture fills the square)
      const up0 = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [0, 0, -1], dU = up0[0] * ax[0] + up0[1] * ax[1] + up0[2] * ax[2];
      const up = norm(up0.map((v, q) => v - ax[q] * dU)), right = cross(up, ax);
      const nA = sq ? RQ_N : A, ring = (k) => { if (sq) return rsq(k, cCap); const ph = (k / A) * 2 * Math.PI, c = Math.cos(ph), sn = Math.sin(ph); return [c, sn, c, sn]; };
      const v = [], P = (i, k) => {
        const [rr, hh] = capProf[i], [X, Y, NX, NY] = ring(k);
        const q = [0, 1, 2].map((j) => at[j] + ax[j] * hh + (bu[j] * X + bv[j] * Y) * rr), d = q.map((x, j) => x - at[j]);
        // (the way it faces: from the profile's slope there)
        const i0 = Math.max(0, i - 1), i1 = Math.min(R, i + 1), dr = capProf[i1][0] - capProf[i0][0], dh = capProf[i1][1] - capProf[i0][1], l = Math.hypot(dr, dh) || 1;
        const er = [0, 1, 2].map((j) => bu[j] * NX + bv[j] * NY), n = norm([0, 1, 2].map((j) => er[j] * (dh / l) - ax[j] * (dr / l)));
        const x = (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / rdc, y = (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / rdc;
        return [...q, ...n, (x + 1) / 2, (1 - y) / 2];
      };
      for (let i = 0; i < R; i++) for (let k = 0; k < nA; k++) { const a1 = P(i, k), b1 = P(i, k + 1), c1 = P(i + 1, k + 1), d1 = P(i + 1, k); v.push(...a1, ...b1, ...c1, ...a1, ...c1, ...d1); }
      caps.push({ id: K.capImg, pic: capPic, v: new Float32Array(v), ...(MOV ? { dyn: true } : {}) });
    } else lathe(capProf, at, dir, capC, 56, capSq);
    lathe([[rdc * 1.04, coneTo + xm + 0.0012], [rdc * 1.04, coneTo + xm - 0.0006], [rdc * 0.985, coneTo + xm - 0.0006]], at, dir, K.capImg ? chrome : [0.04, 0.04, 0.045, 1.4], 56, capSq);
    }
    // behind the wood: the basket and the motor. The basket: a rim under the surround, its arms curving in and down to
    // the spider's landing, then a skirt (open only at its vents) down onto the motor's top plate, so there's no gap:
    // everything joined, as on a real sub. Inside, through the windows: the spiders and the voice coil.
    const mr = S.dm / 2, top = -S.basket;                                           // (top: the top plate's face)
    const rsp = Math.max(rvc * 2.3, z * 0.24);                                         // the spiders' ring
    const nsp = S.spiders, hs = Math.min(-cd * 0.95, top + 1.1 * S.xmax + 0.014 + (nsp - 1) * 0.008);   // the (first) spider's landing
    if (!STAT) {
      // the spiders (corrugated cloth, stacked: their inner edge moves with the cone, their outer one stays on the
      // basket) and the voice coil's former inside
      for (let j = 0; j < nsp; j++) {
        const hj = hs - j * 0.008, spider = Array.from({ length: 15 }, (_, k) => [rvc * 1.05 + ((rsp * 0.94 - rvc * 1.05) * k) / 14, hj + (k % 2 ? 0.0035 : -0.0005) + xm * (1 - k / 14)]);
        lathe(spider, at, dir, [0.8, 0.68, 0.38, 1.05], MOV ? 40 : 56);
      }
      lathe([[rvc, coneTo + xm], [rvc, top - S.plate * 0.6 + xm]], at, dir, [0.62, 0.47, 0.22, 1.3], 36);
    }
    if (MOV) { grp.o1 = opaque.length; grp.c1 = caps.length; continue; }
    if (!s.inv && !L.preview) lathe([[rc, 0], [rc, -S.panel]], at, dir, [...FINISH.mdf.inner.map((v) => v * 0.8), 1], 40, sq ? 0 : false);      // the cutout's edge
    const rtp = mr * 0.93;                                                             // the skirt's foot
    const rimH = -Math.min(0.014, S.basket * 0.12);
    lathe([[rs1 * 0.995, 0], [rs1 * 0.985, rimH * 0.6], [rs1 * 0.95, rimH]], at, dir, basketC, 64, sq ? cF : false);              // the rim
    const curve = (r0, h0, r1, h1, n = 16) => Array.from({ length: n + 1 }, (_, k) => { const tt = k / n, e = 1 - Math.pow(1 - tt, 1.7), q = Math.pow(tt, 1.6); return [r0 + (r1 - r0) * q, h0 + (h1 - h0) * e]; });
    const upper = curve(rs1 * 0.95, rimH, rsp * 1.05, hs + 0.004);
    // (a square sub: the arms start on its square rim, out in the corners too, and come round to the round spiders)
    const upWarp = sq ? (i, ph) => 1 + (rsqK(ph, cF) - 1) * Math.pow(1 - i / (upper.length - 1), 1.4) : null;
    // (an arm: its outer face, inner face and two sides, so it has thickness)
    const arm = (prof, c, w, thick, col, warp = null) => {
      const inner = prof.map(([r, hh]) => [Math.max(0.005, r - thick), hh]), wp = (k, e) => (warp ? warp(k, e) : 1);
      lathe(prof, at, dir, col, sq ? 8 : 4, false, c - w / 2, c + w / 2, warp);
      lathe(inner, at, dir, basketIn, sq ? 8 : 4, false, c - w / 2, c + w / 2, warp);
      for (const e of [c - w / 2, c + w / 2]) for (let k = 0; k + 1 < prof.length; k++) {
        const A2 = pt(prof[k][0] * wp(k, e), prof[k][1], e), B2 = pt(prof[k + 1][0] * wp(k + 1, e), prof[k + 1][1], e), C2 = pt(inner[k + 1][0] * wp(k + 1, e), inner[k + 1][1], e), D2 = pt(inner[k][0] * wp(k, e), inner[k][1], e);
        quad(A2, B2, C2, D2, col);
      }
    };
    // (more power, a beefier basket: its arms thicker)
    const beef = Math.max(0.7, Math.min(1.35, 0.8 + 0.12 * Math.log(Math.max(50, s.pe || 500) / 250)));
    const arms = sq ? 8 : B.arms, armW = (2 * Math.PI / arms) * B.armW * (sq && B.arms < 8 ? 0.85 : 1), thick = Math.max(0.004, z * B.thick * beef);
    for (let k = 0; k < arms; k++) arm(upper, (k / arms) * 2 * Math.PI, armW, thick, basketC, upWarp);
    // the spiders' landing (a ring as tall as the spiders stacked), the skirt down to the plate (vents between), its foot
    const hsLo = hs - (nsp - 1) * 0.008;
    lathe([[rsp * 1.12, hs + 0.006], [rsp * 1.12, hsLo - 0.006], [rsp * 0.92, hsLo - 0.006], [rsp * 0.92, hs + 0.006]], at, dir, basketC, 64);
    const skirt = curve(rsp * 1.06, hsLo - 0.006, rtp, top + 0.005, 8);
    for (let k = 0; k < arms; k++) arm(skirt, ((k + 0.5) / arms) * 2 * Math.PI, (2 * Math.PI / arms) * 0.78, Math.max(0.004, z * 0.012), basketC);
    lathe([[rtp * 1.04, top + 0.007], [rtp * 1.04, top], [rtp * 0.8, top]], at, dir, basketC, 56);
    // the motor: a chrome top plate, the black ferrite slugs (as many as are stacked), a chrome back plate with a bump
    // and the pole's vent
    let h = top;
    const disc = (r0, r1, h0, h1, col, bevel = 0) => lathe([[r0, h0], [r1 - bevel, h0], [r1, h0 - bevel], [r1, h1 + bevel], [r1 - bevel, h1], [r0, h1], [r0, h0]], at, dir, col, 64);
    disc(rvc * 1.08, mr * 0.95, h, h - S.plate, chrome, 0.0015); h -= S.plate;
    for (let i = 0; i < S.slugs; i++) { disc(rvc * 1.3, mr, h - 0.0004, h - S.slugH + 0.0004, ferrite, 0.002); h -= S.slugH; }
    disc(rvc * 0.6, mr * 0.97, h, h - S.back, chrome, 0.0015); h -= S.back;
    disc(rvc * 0.6, mr * 0.5, h, h - S.bump, chrome, 0.002); h -= S.bump;
    lathe([[rvc * 0.6, h], [rvc * 0.6, h + S.back + S.bump + 0.002], [0, h + S.back + S.bump + 0.002]], at, dir, [0.03, 0.03, 0.035, 1], 24);   // the pole's vent
  }
  if (MOV && mo.inst) inst.push(...[...groups.values()].map((g) => ({ o0: g.o0 / 10, n: (g.o1 - g.o0) / 10, c0: g.c0, c1: g.c1, offs: [[0, 0, 0], ...g.copies] })));
  else for (const g of groups.values()) for (const d of g.copies) {
    for (let i = g.o0; i < g.o1; i += 10) opaque.push(opaque[i] + d[0], opaque[i + 1] + d[1], opaque[i + 2] + d[2], opaque[i + 3], opaque[i + 4], opaque[i + 5], opaque[i + 6], opaque[i + 7], opaque[i + 8], opaque[i + 9]);
    for (let k = g.c0; k < g.c1; k++) { const c = caps[k], v = new Float32Array(c.v); for (let i = 0; i < v.length; i += 8) { v[i] += d[0]; v[i + 1] += d[1]; v[i + 2] += d[2]; } caps.push({ ...c, v }); }
  }
  // the bracing: wooden dowels
  if (shown("brace") && !MOV) { place("brace"); for (const p of L.parts) if (p.kind === "dowel") lathe([[p.r, 0], [p.r, p.len]], W(p.at), toW(p.dir), tint([0.86, 0.72, 0.52, 1]), 18); }
  place("port");
  for (const p of shown("port") && !MOV ? L.ports : []) for (const tb of p.tubes || []) {
    const at = W(tb.at), dir = toW(tb.dir), r = tb.r, w = 0.003;
    lathe([[r + w, 0], [r + w, tb.len], [r, tb.len], [r, 0]], at, dir, [0.16, 0.16, 0.18, 1], 32);
    lathe([[r, -0.002], [r + 0.022, -0.002], [r + 0.022, 0.001]], at, dir, [0.22, 0.22, 0.25, 1], 32);                  // the flare
    if (see || open) lathe([[r * 0.98, 0], [r * 0.98, tb.len]], at, dir, [...AIR, 0.28], 20);
  }
  // "FifTeam Media" engraved in the right side (the side the view first looks at), on every box: cut into the wood's
  // face, not a part of the box (not in its volume or the cut list), and nothing turns it off
  // (a port opening out of the right side: the words go on the left one, reading the right way from there)
  const onLeft = L.ports.some((p) => p.face === "right"), side = onLeft ? "left" : "right";
  place(side);
  const E = shown(side) && !L.preview && !MOV ? engraveMask() : null;
  if (E) {
    const span = Math.min(L.D, L.Dt), th = Math.min(L.H * 0.12, (span * 0.76) / E.ar), px = th / E.h;
    const z0 = (span - E.w * px) / 2, yTop = L.H / 2 + th / 2, x = onLeft ? -0.0004 : L.W + 0.0004;
    // (the cut: darker than the wood; on a dark finish, lighter, like bare wood showing)
    const lum = 0.3 * F.wall[0] + 0.59 * F.wall[1] + 0.11 * F.wall[2];
    const col = [...F.wall.map((v) => (lum < 0.25 ? Math.min(1, v * 0.5 + 0.4) : v * 0.45)), 1];
    for (const [r, a, b] of E.runs) {
      const y1 = yTop - r * px, y0 = y1 - px, za = onLeft ? span - z0 - a * px : z0 + a * px, zb = onLeft ? span - z0 - b * px : z0 + b * px;
      quad(W([x, y0, za]), W([x, y0, zb]), W([x, y1, zb]), W([x, y1, za]), col);
    }
  }
  // a faint floor grid under it
  const y = -L.H / 2 - 0.002, ext = Math.max(L.W, L.D) * 0.95, step = ext / 6;
  for (let i = -6; i <= 6 && floor && !L.preview && !MOV; i++) {
    const a = 0.1 * (1 - Math.abs(i) / 7);
    lines.push([i * step, y, -ext], [i * step, y, ext], [0.6, 0.55, 1, a]);
    lines.push([-ext, y, i * step], [ext, y, i * step], [0.6, 0.55, 1, a]);
  }
  return { opaque: new Float32Array(opaque), clear, lines, caps, inst };
}

// ---------------------------------------------------------------------------------------------------- the view
const VS = `attribute vec3 p; attribute vec3 n; attribute vec4 c; uniform mat4 mvp; uniform mat4 mv; uniform vec3 off; varying vec4 vc; varying vec3 vn;
void main() { gl_Position = mvp * vec4(p + off, 1.0); vn = (mv * vec4(n, 0.0)).xyz; vc = c; }`;
const FS = `precision mediump float; varying vec4 vc; varying vec3 vn; uniform float lit;
void main() {
  vec3 N = normalize(vn + vec3(1e-5)), L1 = normalize(vec3(-0.45, 0.75, 0.55)), L2 = normalize(vec3(0.7, 0.1, 0.6));
  float d1 = abs(dot(N, L1)), d2 = abs(dot(N, L2));
  float k = mix(1.0, 0.36 + 0.56 * d1 + 0.2 * d2, lit);
  float gloss = clamp(vc.a - 1.0, 0.0, 1.0), a = min(vc.a, 1.0);
  float s1 = pow(abs(dot(N, normalize(L1 + vec3(0.0, 0.0, 1.0)))), 6.0 + 70.0 * gloss), s2 = pow(abs(dot(N, normalize(L2 + vec3(0.0, 0.0, 1.0)))), 6.0 + 70.0 * gloss);
  vec3 spec = vec3(0.55 * s1 + 0.25 * s2) * gloss * gloss * lit;
  gl_FragColor = vec4(vc.rgb * k + spec, a);
}`;

// (a dust cap's picture: drawn with it as a texture, lit like the rest, a little gloss)
const VS_T = `attribute vec3 p; attribute vec3 n; attribute vec2 t; uniform mat4 mvp; uniform mat4 mv; uniform vec3 off; varying vec2 vt; varying vec3 vn;
void main() { gl_Position = mvp * vec4(p + off, 1.0); vn = (mv * vec4(n, 0.0)).xyz; vt = t; }`;
const FS_T = `precision mediump float; varying vec2 vt; varying vec3 vn; uniform sampler2D tex;
void main() {
  vec3 N = normalize(vn + vec3(1e-5)), L1 = normalize(vec3(-0.45, 0.75, 0.55)), L2 = normalize(vec3(0.7, 0.1, 0.6));
  float k = 0.55 + 0.4 * abs(dot(N, L1)) + 0.15 * abs(dot(N, L2));
  float s = pow(abs(dot(N, normalize(L1 + vec3(0.0, 0.0, 1.0)))), 36.0) * 0.3;
  gl_FragColor = vec4(texture2D(tex, vt).rgb * k + vec3(s), 1.0);
}`;
/** Draws the dust caps that carry a picture (after the solid pass; the caller's own program is in use again after). */
function capDrawer(gl) {
  const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
  const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS_T)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS_T)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return () => {};
  const loc = { p: gl.getAttribLocation(prog, "p"), n: gl.getAttribLocation(prog, "n"), t: gl.getAttribLocation(prog, "t"), mvp: gl.getUniformLocation(prog, "mvp"), mv: gl.getUniformLocation(prog, "mv"), tex: gl.getUniformLocation(prog, "tex"), off: gl.getUniformLocation(prog, "off") };
  const texs = new Map(), bufs = new WeakMap(), dynBuf = gl.createBuffer();
  return (caps, mv, mvp) => {
    if (!caps || !caps.length) return;
    gl.useProgram(prog); gl.uniformMatrix4fv(loc.mvp, false, mvp); gl.uniformMatrix4fv(loc.mv, false, mv); gl.uniform1i(loc.tex, 0);
    gl.activeTexture(gl.TEXTURE0);
    for (const c of caps) {
      let tx = texs.get(c.id);
      if (!tx || tx.pic !== c.pic) {
        if (tx) gl.deleteTexture(tx.t);
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c.pic.canvas);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const ext = gl.getExtension("EXT_texture_filter_anisotropic") || gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic");
        if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
        tx = { t, pic: c.pic }; texs.set(c.id, tx);
      }
      gl.bindTexture(gl.TEXTURE_2D, tx.t);
      if (c.dyn) { gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf); gl.bufferData(gl.ARRAY_BUFFER, c.v, gl.DYNAMIC_DRAW); }
      else { let b = bufs.get(c); if (!b) { b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, c.v, gl.STATIC_DRAW); bufs.set(c, b); } else gl.bindBuffer(gl.ARRAY_BUFFER, b); }
      gl.enableVertexAttribArray(loc.p); gl.vertexAttribPointer(loc.p, 3, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(loc.n); gl.vertexAttribPointer(loc.n, 3, gl.FLOAT, false, 32, 12);
      gl.enableVertexAttribArray(loc.t); gl.vertexAttribPointer(loc.t, 2, gl.FLOAT, false, 32, 24);
      for (const o of c.offs || [[0, 0, 0]]) { gl.uniform3f(loc.off, o[0], o[1], o[2]); gl.drawArrays(gl.TRIANGLES, 0, c.v.length / 8); }
    }
    // (its inputs off again: the main pass turns on what it uses)
    gl.disableVertexAttribArray(loc.p); gl.disableVertexAttribArray(loc.n); gl.disableVertexAttribArray(loc.t);
  };
}

/** The box's mesh on its own (no floor grid: for the camera view, where the real floor is under it), with its bounds
 * (in metres: x and z across, y up). */
export function meshOf(L, mode = "solid", finish = "mdf", paint, mo = null) {
  const m = build(L, mode, finish, paint, null, false, mo), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const take = (arr, i) => { for (let k = 0; k < 3; k++) { const v = arr[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } };
  for (let i = 0; i < m.opaque.length; i += 10) take(m.opaque, i);
  for (const t of m.clear) for (let i = 0; i < 30; i += 10) take(t.v, i);
  if (!(lo[0] <= hi[0])) { lo[0] = -L.W / 2; hi[0] = L.W / 2; lo[1] = -L.H / 2; hi[1] = L.H / 2; lo[2] = -L.D / 2; hi[2] = L.D / 2; }
  return { ...m, lo, hi };
}
/** Draws a mesh from meshOf() on a WebGL context (any camera: mv and mvp given each time). */
export function meshDrawer(gl) {
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  const loc = { p: gl.getAttribLocation(prog, "p"), n: gl.getAttribLocation(prog, "n"), c: gl.getAttribLocation(prog, "c"), mvp: gl.getUniformLocation(prog, "mvp"), mv: gl.getUniformLocation(prog, "mv"), lit: gl.getUniformLocation(prog, "lit"), off: gl.getUniformLocation(prog, "off") };
  const buf = gl.createBuffer(), cbuf = gl.createBuffer(), lbuf = gl.createBuffer(), drawCaps = capDrawer(gl);
  let mesh = null, nLines = 0;
  const attrib = () => {
    gl.enableVertexAttribArray(loc.p); gl.vertexAttribPointer(loc.p, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(loc.n); gl.vertexAttribPointer(loc.n, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(loc.c); gl.vertexAttribPointer(loc.c, 4, gl.FLOAT, false, 40, 24);
  };
  return {
    upload(m) {
      mesh = m;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, m.opaque, gl.STATIC_DRAW);
      const lf = []; for (let i = 0; i < m.lines.length; i += 3) { const [a, b, c] = [m.lines[i], m.lines[i + 1], m.lines[i + 2]]; lf.push(...a, 0, 0, 0, ...c, ...b, 0, 0, 0, ...c); }
      gl.bindBuffer(gl.ARRAY_BUFFER, lbuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lf), gl.STATIC_DRAW); nLines = lf.length / 10;
    },
    draw(mv, mvp) {
      if (!mesh) return;
      gl.useProgram(prog); gl.uniformMatrix4fv(loc.mvp, false, mvp); gl.uniformMatrix4fv(loc.mv, false, mv); gl.uniform3f(loc.off, 0, 0, 0);
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(true); gl.uniform1f(loc.lit, 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); attrib(); gl.drawArrays(gl.TRIANGLES, 0, mesh.opaque.length / 10);
      if (mesh.caps && mesh.caps.length) { drawCaps(mesh.caps, mv, mvp); gl.useProgram(prog); }
      gl.uniform1f(loc.lit, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, lbuf); attrib(); gl.drawArrays(gl.LINES, 0, nLines);
      if (mesh.clear.length) {
        const zs = mesh.clear.map((t) => mv[2] * t.c[0] + mv[6] * t.c[1] + mv[10] * t.c[2] + mv[14]);
        const order = zs.map((z, i) => i).sort((a, b) => zs[a] - zs[b]);
        const d = new Float32Array(order.length * 30); order.forEach((k, i) => d.set(mesh.clear[k].v, i * 30));
        gl.depthMask(false); gl.uniform1f(loc.lit, 1);
        gl.bindBuffer(gl.ARRAY_BUFFER, cbuf); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); attrib();
        gl.drawArrays(gl.TRIANGLES, 0, order.length * 3);
        gl.depthMask(true);
      }
    },
  };
}
export { mul4, rotY, trans, persp };

/** The 3D view in `canvas` (labels on `overlay`, a 2D canvas over it). */
export function boxView(canvas, overlay) {
  const V = { yaw: -0.62, pitch: 0.38, zoom: 1, mode: "solid", finish: "mdf", L: null, labels: [], vy: 0, vp: 0, raf: 0, mesh: null, dirty: true, motion: null, target: null, frameMs: 0 };
  let gl = null;
  try { gl = canvas.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: false }) || canvas.getContext("experimental-webgl"); } catch {}
  let prog = null, buf = null, cbuf = null, lbuf = null, mbuf = null, loc = {}, drawCaps = () => {};
  const setup = () => {
    if (!gl) return;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl = null; return; }
    loc = { p: gl.getAttribLocation(prog, "p"), n: gl.getAttribLocation(prog, "n"), c: gl.getAttribLocation(prog, "c"), mvp: gl.getUniformLocation(prog, "mvp"), mv: gl.getUniformLocation(prog, "mv"), lit: gl.getUniformLocation(prog, "lit"), off: gl.getUniformLocation(prog, "off") };
    buf = gl.createBuffer(); cbuf = gl.createBuffer(); lbuf = gl.createBuffer(); mbuf = gl.createBuffer(); drawCaps = capDrawer(gl);
    V.dirty = true;
  };
  setup();
  canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
  canvas.addEventListener("webglcontextrestored", () => { setup(); draw(); });

  const size = () => {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    if (overlay && (overlay.width !== w || overlay.height !== h)) { overlay.width = w; overlay.height = h; }
    return { w, h, dpr, cw: r.width, ch: r.height };
  };
  const matrices = (asp) => {
    const L = V.L, rad = 0.5 * Math.hypot(L.W, L.H, L.D);
    const dist = (rad / Math.sin((34 * Math.PI) / 360)) * 1.08 / V.zoom;
    // (looking at the middle of the box, or (the amp test, close up) at a sub)
    const T = V.target || [0, 0, 0];
    const mv = mul4(trans(0, -rad * 0.04, -dist), mul4(rotX(V.pitch), mul4(rotY(V.yaw), trans(-T[0], -T[1], -T[2]))));
    const pr = persp((34 * Math.PI) / 180, asp, dist * 0.03, dist * 4);
    return { mv, mvp: mul4(pr, mv) };
  };
  const attrib = (stride) => {
    gl.enableVertexAttribArray(loc.p); gl.vertexAttribPointer(loc.p, 3, gl.FLOAT, false, stride * 4, 0);
    gl.enableVertexAttribArray(loc.n); gl.vertexAttribPointer(loc.n, 3, gl.FLOAT, false, stride * 4, 12);
    gl.enableVertexAttribArray(loc.c); gl.vertexAttribPointer(loc.c, 4, gl.FLOAT, false, stride * 4, 24);
  };
  function draw() {
    V.raf = 0;
    if (!V.L || !canvas.isConnected) return;
    const { w, h, dpr, cw, ch } = size();
    if (cw < 2 || ch < 2) return;
    if (V.dirty) { V.mesh = build(V.L, V.mode, V.finish, V.paint, V.asm, true, gl && V.motion ? { part: "static" } : null); V.dirty = false; V.uploaded = false; }
    const { mv, mvp } = matrices(w / h);
    if (gl) {
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(prog); gl.uniformMatrix4fv(loc.mvp, false, mvp); gl.uniformMatrix4fv(loc.mv, false, mv); gl.uniform3f(loc.off, 0, 0, 0);
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      if (!V.uploaded) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, V.mesh.opaque, gl.STATIC_DRAW);
        const lf = []; for (let i = 0; i < V.mesh.lines.length; i += 3) { const [a, b, c] = [V.mesh.lines[i], V.mesh.lines[i + 1], V.mesh.lines[i + 2]]; lf.push(...a, 0, 0, 0, ...c, ...b, 0, 0, 0, ...c); }
        V.lineData = new Float32Array(lf);
        gl.bindBuffer(gl.ARRAY_BUFFER, lbuf); gl.bufferData(gl.ARRAY_BUFFER, V.lineData, gl.STATIC_DRAW);
        V.uploaded = true;
      }
      // solid things
      gl.depthMask(true); gl.uniform1f(loc.lit, 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); attrib(10); gl.drawArrays(gl.TRIANGLES, 0, V.mesh.opaque.length / 10);
      // (the amp test: the cones, surrounds, caps and spiders where they are this frame)
      let mcaps = [];
      if (V.motion) {
        const t0 = performance.now(), m = V.motion(t0) || {};
        const mm = build(V.L, V.mode, V.finish, V.paint, null, true, { part: "moving", x: m.x, wr: m.wr, wph: m.wph, inst: true });
        gl.bindBuffer(gl.ARRAY_BUFFER, mbuf); gl.bufferData(gl.ARRAY_BUFFER, mm.opaque, gl.DYNAMIC_DRAW); attrib(10);
        // (each kind of sub built once, drawn where each of them is)
        for (const g of mm.inst) for (const o of g.offs) { gl.uniform3f(loc.off, o[0], o[1], o[2]); gl.drawArrays(gl.TRIANGLES, g.o0, g.n); }
        gl.uniform3f(loc.off, 0, 0, 0);
        mcaps = mm.caps.map((c, k) => { const g = mm.inst.find((q) => k >= q.c0 && k < q.c1); return g ? { ...c, offs: g.offs } : c; });
        V.frameMs = V.frameMs * 0.9 + (performance.now() - t0) * 0.1;
      }
      // the dust caps with a picture on them
      const allCaps = mcaps.length ? [...(V.mesh.caps || []), ...mcaps] : V.mesh.caps;
      if (allCaps && allCaps.length) { drawCaps(allCaps, mv, mvp); gl.useProgram(prog); }
      // panel edges and the floor
      gl.uniform1f(loc.lit, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, lbuf); attrib(10); gl.drawArrays(gl.LINES, 0, V.lineData.length / 10);
      // see-through things, back to front
      if (V.mesh.clear.length) {
        const zs = V.mesh.clear.map((t) => mv[2] * t.c[0] + mv[6] * t.c[1] + mv[10] * t.c[2]);
        const order = zs.map((z, i) => i).sort((a, b) => zs[a] - zs[b]);
        const d = new Float32Array(order.length * 30); order.forEach((k, i) => d.set(V.mesh.clear[k].v, i * 30));
        gl.depthMask(false); gl.uniform1f(loc.lit, 1);
        gl.bindBuffer(gl.ARRAY_BUFFER, cbuf); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); attrib(10);
        gl.drawArrays(gl.TRIANGLES, 0, order.length * 3);
        gl.depthMask(true);
      }
    }
    // labels (and, without WebGL, the whole box as lines)
    if (overlay) {
      const g = overlay.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
      const proj = (p) => { const q = xf(mvp, p); return q[3] > 0 ? [((q[0] / q[3]) * 0.5 + 0.5) * w, (0.5 - (q[1] / q[3]) * 0.5) * h] : null; };
      if (!gl) {
        g.lineWidth = dpr;
        for (let i = 0; i < V.mesh.lines.length; i += 3) {
          const a = proj(V.mesh.lines[i]), b = proj(V.mesh.lines[i + 1]), c = V.mesh.lines[i + 2];
          if (!a || !b) continue;
          g.strokeStyle = `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${Math.max(0.25, c[3])})`;
          g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
        }
        g.strokeStyle = "rgba(220,210,255,0.8)";
        for (const s of V.L.subs) {
          const Lw = V.L, at = [s.at[0] - Lw.W / 2, s.at[1] - Lw.H / 2, (Lw.D + Lw.Dt) / 4 - s.at[2]], d = [s.dir[0], s.dir[1], -s.dir[2]];
          const u = norm(Math.abs(d[1]) < 0.9 ? cross(d, [0, 1, 0]) : cross(d, [1, 0, 0])), v = cross(d, u);
          for (const r of [s.size / 2, s.size * 0.17]) {
            g.beginPath();
            for (let k = 0; k <= 32; k++) { const ph = (k / 32) * 2 * Math.PI, q = proj([at[0] + (u[0] * Math.cos(ph) + v[0] * Math.sin(ph)) * r, at[1] + (u[1] * Math.cos(ph) + v[1] * Math.sin(ph)) * r, at[2] + (u[2] * Math.cos(ph) + v[2] * Math.sin(ph)) * r]); if (q) (k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); }
            g.stroke();
          }
        }
      }
      g.font = `700 ${Math.round(11.5 * dpr)}px Inter, system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
      for (const lb of V.labels) {
        const q = proj(lb.p); if (!q) continue;
        const tw = g.measureText(lb.text).width + 14 * dpr, th = 20 * dpr;
        g.fillStyle = "rgba(14,11,40,0.82)"; g.strokeStyle = "rgba(170,140,255,0.55)"; g.lineWidth = dpr;
        const x = q[0] - tw / 2, y = q[1] - th / 2, r = th / 2;
        g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + tw, y, x + tw, y + th, r); g.arcTo(x + tw, y + th, x, y + th, r); g.arcTo(x, y + th, x, y, r); g.arcTo(x, y, x + tw, y, r); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = "#fff"; g.fillText(lb.text, q[0], q[1] + 0.5);
      }
    }
    // still turning after a flick
    if (Math.abs(V.vy) > 1e-4 || Math.abs(V.vp) > 1e-4) {
      if (!V.held) { V.yaw += V.vy; V.pitch = clampP(V.pitch + V.vp); V.vy *= 0.93; V.vp *= 0.93; }
      if (!V.held) req();
    }
    // (the amp test: drawn again every frame while it plays)
    if (V.motion && gl) req();
  }
  const req = () => { if (!V.raf) V.raf = requestAnimationFrame(draw); };
  const clampP = (p) => Math.max(-1.45, Math.min(1.45, p));

  // turning, zooming, resetting
  const pts = new Map(); let pinch0 = 0, zoom0 = 1, lastTap = 0, moved = 0;
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]); V.held = true; V.vy = V.vp = 0; moved = 0;
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); zoom0 = V.zoom; }
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) { V.yaw += dx * 0.009; V.pitch = clampP(V.pitch + dy * 0.009); V.vy = dx * 0.009; V.vp = dy * 0.009; moved += Math.abs(dx) + Math.abs(dy); }
    else if (pts.size === 2 && pinch0) { const [a, b] = [...pts.values()]; V.zoom = Math.max(0.45, Math.min(3.5, zoom0 * (Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch0))); moved += 10; }
    req();
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (pts.size) return;
    V.held = false; pinch0 = 0;
    const now = performance.now();
    if (moved < 6) { if (now - lastTap < 320) { api.reset(); lastTap = 0; } else lastTap = now; }
    req();
  };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); V.zoom = Math.max(0.45, Math.min(3.5, V.zoom * Math.exp(-e.deltaY * 0.0015))); req(); }, { passive: false });
  if ("ResizeObserver" in window) new ResizeObserver(() => req()).observe(canvas);
  // (a dust cap's picture, decoded: drawn again with it)
  onCapImage(() => { if (V.L && canvas.isConnected) { V.dirty = true; req(); } });

  const api = {
    webgl: !!gl,
    state: V,
    /** A new box (and its dimension labels: [{ p: [x, y, z] in the layout's coordinates, text }]). */
    show(L, labels = []) {
      V.L = L; V.dirty = true;
      V.labels = labels.map((l) => ({ text: l.text, p: [l.p[0] - L.W / 2, l.p[1] - L.H / 2, (L.D + L.Dt) / 4 - l.p[2]] }));
      req();
    },
    setMode(m) { V.mode = m; V.dirty = true; req(); },
    /** The amp test: fn(now) -> { x: [each sub's cone travel, m], wr: [its surround's wrinkles, 0 to 1], wph } each
     * frame (the cones, surrounds, caps and spiders drawn where they are), or null (still again). */
    setMotion(fn) { V.motion = fn || null; V.dirty = true; req(); },
    /** Where the view looks (world metres; null: the box's middle). */
    setTarget(p) { V.target = p || null; req(); },
    /** Where a sub is, in the view's world (metres), and the way it faces. */
    subAt(i = 0) {
      const L = V.L, s = L && L.subs[i]; if (!s) return null;
      return { p: [s.at[0] - L.W / 2, s.at[1] - L.H / 2, (L.D + L.Dt) / 4 - s.at[2]], dir: [s.dir[0], s.dir[1], -s.dir[2]], size: s.size };
    },
    /** Drawn again from scratch (something it shows has changed). */
    rebuild() { V.dirty = true; req(); },
    /** The build preview: { show: Set of the steps' parts so far, anim: { keys, t } (going in now, 0 to 1), hi: [keys]
     * (tinted), done } or null (the whole box). */
    setAssembly(a) { V.asm = a; V.dirty = true; req(); },
    setFinish(f, paint) { V.finish = f; if (paint) V.paint = paint; V.dirty = true; req(); },
    /** A picture of the box (as it's turned now) with its name under it, for sharing: a square JPEG. */
    snapshot(title = "", lines = []) {
      if (!V.L) return Promise.resolve(null);
      draw();                                                   // (drawn now, so the picture can be read straight away)
      const S = 1080, c = document.createElement("canvas"); c.width = c.height = S;
      const g = c.getContext("2d");
      const bg = g.createLinearGradient(0, 0, 0, S); bg.addColorStop(0, "#1a1446"); bg.addColorStop(1, "#08071a");
      g.fillStyle = bg; g.fillRect(0, 0, S, S);
      const glow = g.createRadialGradient(S / 2, S * 0.38, 20, S / 2, S * 0.38, S * 0.55); glow.addColorStop(0, "rgba(122,75,255,0.35)"); glow.addColorStop(1, "rgba(122,75,255,0)");
      g.fillStyle = glow; g.fillRect(0, 0, S, S);
      // the box: as big as it fits above the words
      const area = { x: 40, y: 40, w: S - 80, h: S - 300 }, k = Math.min(area.w / canvas.width, area.h / canvas.height);
      const w = canvas.width * k, h = canvas.height * k, x = area.x + (area.w - w) / 2, y = area.y + (area.h - h) / 2;
      try { g.drawImage(canvas, x, y, w, h); if (overlay) g.drawImage(overlay, x, y, w, h); } catch {}
      // the words
      const line = g.createLinearGradient(80, 0, S - 80, 0); line.addColorStop(0, "#2f78ff"); line.addColorStop(0.55, "#7a4bff"); line.addColorStop(1, "#bb4dff");
      g.fillStyle = line; g.fillRect(80, S - 250, S - 160, 4);
      g.fillStyle = "#fff"; g.textBaseline = "top"; g.font = "700 50px Sora, Inter, system-ui, sans-serif";
      g.fillText(title.slice(0, 38), 80, S - 225);
      g.fillStyle = "rgba(220,215,255,0.85)"; g.font = "500 33px Inter, system-ui, sans-serif";
      lines.slice(0, 3).forEach((t, i) => g.fillText(String(t).slice(0, 56), 80, S - 160 + i * 44));
      return new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", 0.9));
    },
    reset() { V.yaw = -0.62; V.pitch = 0.38; V.zoom = 1; V.vy = V.vp = 0; req(); },
    redraw: req,
    /** For tests: how many solid and see-through triangles it drew. */
    counts() { return V.mesh ? { opaque: V.mesh.opaque.length / 30, clear: V.mesh.clear.length, lines: V.mesh.lines.length / 3 } : null; },
  };
  return api;
}
