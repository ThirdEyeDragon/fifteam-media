// Doors and stunt walls: the panel's shape, the speakers on it, and how loud it all is wherever you stand.
//   A panel (a custom door's wood sheet, or a stunt wall) is a shape in inches: a preset outline scaled to its width
// and height (or corners someone dragged), its corners rounded. Speakers sit on it by their centres; each takes its
// frame's room (a circle, or an oval for a 6x9) and must sit inside the shape, clear of the others.
//   Loudness: each speaker puts out its sensitivity (1 W at 1 m) plus 10·log10 of its power, less a little for its voice
// coil heating up (power compression: about 1.5 dB at its rated power), in three bands (lows about 60–250 Hz, mids,
// highs: what that kind of speaker plays). At a spot: less 20·log10 of how far it is (metres), less what it beams away
// from that spot (more for highs, and for horns), plus the ground's reflection (outdoors, on pavement), less the air's
// absorption of the highs. Speakers add up as sound does: their lows mostly together (in step, close together next to
// the wavelength), their highs as power. The overall figure: the three bands' power, averaged (a speaker that's flat
// across all three is just its own level).
//   The car (for the distance test): doors open about 65° (the panel with the speakers faces back and out), front doors
// hinged about 3.15 m from the back of the car, rear doors 2.05 m; a stunt wall stands in the back opening, facing
// back. You stand behind the car, ears 1.6 m up, and walk back.
import { speaker } from "./speakers.js";

export const IN = 0.0254;

// ---------------------------------------------------------------------------------------------------- shapes
const arch = (() => { const p = [[0, 1]]; for (let i = 0; i <= 16; i++) { const a = Math.PI * (1 - i / 16); p.push([0.5 + 0.5 * Math.cos(a), 0.42 - 0.42 * Math.sin(a)]); } p.push([1, 1]); return p; })();
export const SHAPES = {
  door: [["front", "Front door"], ["rear", "Rear door"], ["rect", "Rectangle"]],
  wall: [["rect", "Rectangle"], ["arch", "Arch"], ["trap", "Trapezoid"], ["hatch", "Hatch"], ["wide", "Wide top"]],
};
export const PRESETS = {
  rect: [[0, 0], [1, 0], [1, 1], [0, 1]],
  front: [[0, 0], [1, 0], [1, 0.86], [0.9, 1], [0.12, 1], [0, 0.82]],
  rear: [[0, 0.02], [1, 0], [0.98, 0.56], [0.8, 1], [0.05, 1], [0, 0.9]],
  arch,
  trap: [[0.14, 0], [0.86, 0], [1, 1], [0, 1]],
  hatch: [[0.12, 0], [0.88, 0], [1, 0.34], [1, 1], [0, 1], [0, 0.34]],
  wide: [[0, 0], [1, 0], [0.86, 1], [0.14, 1]],
};
/** The panel's outline in inches (its corners, before rounding). */
export function outline(p) {
  const pts = p.shape === "custom" && Array.isArray(p.pts) && p.pts.length >= 3 ? p.pts : PRESETS[p.shape] || PRESETS.rect;
  return pts.map(([x, y]) => [x * p.w, y * p.h]);
}
/** The outline with its corners rounded (radius r inches, as far as each corner allows). */
export function rounded(pts, r, segs = 7) {
  if (!(r > 0)) return pts;
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
    const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
    const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2);
    if (!l1 || !l2) { out.push(b); continue; }
    const u1 = [v1[0] / l1, v1[1] / l1], u2 = [v2[0] / l2, v2[1] / l2];
    const ang = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
    if (ang > Math.PI - 0.05) { out.push(b); continue; }      // (straight on: no corner)
    const t = Math.min(r / Math.tan(ang / 2), l1 * 0.45, l2 * 0.45), rr = t * Math.tan(ang / 2);
    const p1 = [b[0] + u1[0] * t, b[1] + u1[1] * t], p2 = [b[0] + u2[0] * t, b[1] + u2[1] * t];
    const bis = [u1[0] + u2[0], u1[1] + u2[1]], bl = Math.hypot(...bis), d = rr / Math.sin(ang / 2);
    const cx = b[0] + (bis[0] / bl) * d, cy = b[1] + (bis[1] / bl) * d;
    let s0 = Math.atan2(p1[1] - cy, p1[0] - cx), s1 = Math.atan2(p2[1] - cy, p2[0] - cx), ds = s1 - s0;
    while (ds > Math.PI) ds -= 2 * Math.PI; while (ds < -Math.PI) ds += 2 * Math.PI;
    for (let k = 0; k <= segs; k++) { const s = s0 + (ds * k) / segs; out.push([cx + rr * Math.cos(s), cy + rr * Math.sin(s)]); }
  }
  return out;
}
export const shapeOf = (p) => rounded(outline(p), p.r || 0);
export function inside(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** How far a point is from the outline's nearest edge. */
export function edgeDist(poly, x, y) {
  let m = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
    m = Math.min(m, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return m;
}
export function area(poly) { let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1]; return Math.abs(a) / 2; }

// ---------------------------------------------------------------------------------------------------- the speakers on it
const MARGIN = 0.25;                                   // (inches of wood kept between frames, and from the edge)
const half = (s) => [s.w / 2, s.h / 2];
/** Whether a speaker of size s at (x, y) fits: inside, clear of the edge. */
export function fits(poly, s, x, y) {
  const [a, b] = half(s);
  if (!inside(poly, x, y)) return false;
  // (an oval: checked round its edge)
  for (let k = 0; k < 16; k++) { const t = (k / 16) * 2 * Math.PI, px = x + (a + MARGIN) * Math.cos(t), py = y + (b + MARGIN) * Math.sin(t); if (!inside(poly, px, py)) return false; }
  return edgeDist(poly, x, y) >= Math.min(a, b) + MARGIN - 1e-6;
}
/** Whether two speakers (each { s, x, y }) overlap. */
export function overlap(p, q) {
  const [a1, b1] = half(p.s), [a2, b2] = half(q.s);
  const dx = Math.abs(p.x - q.x), dy = Math.abs(p.y - q.y);
  // (each an ellipse: overlapping if the centres are closer than the sum of their reach that way)
  const ang = Math.atan2(dy, dx);
  const r1 = (a1 * b1) / Math.hypot(b1 * Math.cos(ang), a1 * Math.sin(ang)), r2 = (a2 * b2) / Math.hypot(b2 * Math.cos(ang), a2 * Math.sin(ang));
  return Math.hypot(dx, dy) < r1 + r2 + MARGIN - 1e-6;
}
/** What's wrong on a panel: speakers off the wood or over its edge, and speakers on top of each other. */
export function problems(p) {
  const poly = shapeOf(p), items = (p.items || []).map((it) => ({ ...it, s: speaker(it.spk) }));
  const out = new Set(), hit = new Set();
  items.forEach((it, i) => { if (!fits(poly, it.s, it.x, it.y)) out.add(i); });
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (overlap(items[i], items[j])) { hit.add(i); hit.add(j); }
  return { out, hit };
}
/** The wood across at height y (the widest stretch): [left, right], or null. */
function span(poly, y) {
  const xs = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
  }
  xs.sort((a, b) => a - b);
  let best = null;
  for (let k = 0; k + 1 < xs.length; k += 2) if (!best || xs[k + 1] - xs[k] > best[1] - best[0]) best = [xs[k], xs[k + 1]];
  return best;
}
/** Where n speakers of one kind go on a panel: in even rows, each row spread across the wood at its height (as many
 * as fit, if not all do). */
export function layout(p, s, n) {
  const poly = shapeOf(p), ys = poly.map((q) => q[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const a = s.w / 2 + MARGIN + 0.2, b = s.h / 2 + MARGIN + 0.2, step = s.w + MARGIN + 0.05;
  let best = null;
  for (let rows = 1; rows <= n; rows++) {
    const sy = rows > 1 ? (y1 - y0 - 2 * b) / (rows - 1) : 0;
    if (rows > 1 && sy < s.h + MARGIN) break;
    // each row: its height, the wood across it (the narrowest over the speaker's height), and how many it holds
    const R = [];
    for (let r = 0; r < rows; r++) {
      const y = rows === 1 ? (y0 + y1) / 2 : y0 + b + r * sy;
      let lo = -Infinity, hi = Infinity;
      for (const dy of [-b, -b / 2, 0, b / 2, b]) { const sp = span(poly, Math.min(y1 - 0.02, Math.max(y0 + 0.02, y + dy))); if (!sp) { lo = 0; hi = -1; break; } lo = Math.max(lo, sp[0]); hi = Math.min(hi, sp[1]); }
      const room = hi - lo - 2 * a;
      R.push({ y, lo, hi, room, cap: room < 0 ? 0 : Math.floor(room / step) + 1, k: 0 });
    }
    const cap = R.reduce((t, r) => t + r.cap, 0);
    // (shared out by how much each row holds; if they can't all fit, every row as full as it goes, then the rest)
    let left = n;
    if (cap >= n) {
      R.forEach((r) => { r.k = Math.floor((n * r.cap) / cap); left -= r.k; });
      const order = R.map((r, i) => [((n * r.cap) / cap) - r.k, i]).sort((x, y) => y[0] - x[0]);
      for (const [, i] of order) { if (!left) break; if (R[i].k < R[i].cap) { R[i].k++; left--; } }
    } else { R.forEach((r) => { r.k = r.cap; left -= r.cap; }); for (let i = 0; left > 0; i = (i + 1) % R.length) { R[i].k++; left--; } }
    const pts = [];
    let minGap = rows > 1 ? sy - s.h : 50;
    for (const r of R) {
      if (!r.k) continue;
      const sx = r.k > 1 ? Math.max(0, r.room) / (r.k - 1) : 0;
      if (r.k > 1) minGap = Math.min(minGap, sx - s.w);
      for (let c = 0; c < r.k; c++) pts.push([r.k === 1 ? (r.lo + r.hi) / 2 : r.lo + a + c * sx, r.y]);
    }
    const tmp = pts.map(([x, y]) => ({ s, x, y }));
    const fit = tmp.filter((t) => fits(poly, s, t.x, t.y)).length;
    let clash = 0; for (let i = 0; i < tmp.length; i++) for (let j = i + 1; j < tmp.length; j++) if (overlap(tmp[i], tmp[j])) clash++;
    const score = (fit - clash * 2) * 1000 + Math.min(minGap, 50);
    if (!best || score > best.score) best = { score, pts };
  }
  if (!best) return [];
  return best.pts.map(([x, y]) => ({ x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 }));
}
/** A free spot for one more speaker (or null): the first, left to right and top to bottom, where it fits clear. */
export function freeSpot(p, s) {
  const poly = shapeOf(p), have = (p.items || []).map((it) => ({ s: speaker(it.spk), x: it.x, y: it.y }));
  for (let y = s.h / 2 + 0.5; y < p.h; y += 0.5) for (let x = s.w / 2 + 0.5; x < p.w; x += 0.5) {
    const me = { s, x, y };
    if (fits(poly, s, x, y) && !have.some((q) => overlap(me, q))) return { x, y };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------- loudness
export const BANDS = ["Lows", "Mids", "Highs"];
const COH = [0.55, 0.15, 0];                              // (how much each band's speakers add in step)
const GROUND = [3, 1.5, 0.5];                              // (the ground's reflection, outdoors)
const AIR = [0.002, 0.006, 0.035];                             // (dB lost per metre: the air, and the ground and wind over long distances)
/** A speaker's output at 1 m, straight ahead, in each band, at P watts (dB). */
export function outputAt(s, P) {
  const p = Math.max(0.01, Math.min(P, s.rms * 2));
  const comp = Math.min(4, 1.5 * (p / s.rms));
  return s.bands.map((b) => s.sens + 10 * Math.log10(p) - comp + b);
}
/** Each speaker's power: rated (its RMS), or the amp power given, shared out by the speakers' ratings. */
export function powers(list, total) {
  const sum = list.reduce((a, x) => a + x.s.rms, 0) || 1;
  return list.map((x) => (total == null ? x.s.rms : (total * x.s.rms) / sum));
}
const CAR = { half: 0.93, len: 4.7, open: (65 * Math.PI) / 180, frontHinge: -3.15, rearHinge: -2.05, doorBase: 0.32, wallZ: -0.35, wallBase: 0.5 };
/** Where every speaker is in the car (metres; the back of the car at z = 0, behind it +z, up +y): { pos, n, s }. */
export function placeAll(cfg) {
  const out = [], doors = [];
  const door = (p, side, hinge, maxLen) => {
    if (!p) return;
    const a = CAR.open, sx = side === "l" ? -1 : 1, H = [sx * CAR.half, 0, hinge];
    const d = [sx * Math.sin(a), 0, Math.cos(a)], n = [-sx * Math.cos(a), 0, Math.sin(a)];
    const k = Math.min(1, maxLen / (p.w * IN));                        // (a panel longer than the door: drawn at its size, placed within it)
    doors.push({ side, hinge: H, d, len: p.w * IN * k, h: p.h * IN, p });
    for (const it of p.items || []) {
      const s = speaker(it.spk), u = it.x * IN * k, up = CAR.doorBase + (p.h - it.y) * IN;
      out.push({ pos: [H[0] + d[0] * u, up, H[2] + d[2] * u], n, s, door: side });
    }
  };
  if (cfg.mode === "wall") {
    const p = cfg.wall;
    if (p) for (const it of p.items || []) { const s = speaker(it.spk); out.push({ pos: [(it.x - p.w / 2) * IN, CAR.wallBase + (p.h - it.y) * IN, CAR.wallZ], n: [0, 0, 1], s }); }
  } else {
    door(cfg.front, "l", CAR.frontHinge, 1.2); door(cfg.front, "r", CAR.frontHinge, 1.2);
    if (cfg.mode === "4") { door(cfg.rear || cfg.front, "l", CAR.rearHinge, 0.98); door(cfg.rear || cfg.front, "r", CAR.rearHinge, 0.98); }
  }
  const P = powers(out, cfg.power);
  out.forEach((o, i) => { o.P = P[i]; o.L = outputAt(o.s, P[i]); });
  return { src: out, doors, car: CAR, wall: cfg.mode === "wall" ? cfg.wall : null };
}
/** How loud it is at a spot (metres): { db, bands: [lows, mids, highs] }. */
export function levelAt(src, x, z, y = 1.6) {
  const E = [0, 0, 0];
  for (let b = 0; b < 3; b++) {
    let sp = 0, sp2 = 0;
    for (const o of src) {
      const dx = x - o.pos[0], dy = y - o.pos[1], dz = z - o.pos[2], d = Math.max(0.25, Math.hypot(dx, dy, dz));
      const cos = (dx * o.n[0] + dy * o.n[1] + dz * o.n[2]) / d;
      const off = b === 0 ? 1.5 * (1 - cos) * (cos < 0 ? 1 : 0) : o.s.beam[b - 1] * (1 - cos);
      const L = o.L[b] - 20 * Math.log10(d) - off + GROUND[b] - AIR[b] * d;
      const p = Math.pow(10, L / 20);
      sp += p; sp2 += p * p;
    }
    E[b] = COH[b] * sp * sp + (1 - COH[b]) * sp2;
  }
  const bands = E.map((e) => (e > 0 ? 10 * Math.log10(e) : -Infinity));
  const tot = (E[0] + E[1] + E[2]) / 3;
  return { db: tot > 0 ? 10 * Math.log10(tot) : 0, bands };
}
/** At distance m metres behind the car (on its middle line). */
export const levelBehind = (src, m) => levelAt(src, 0, m);

/** What a level is like. */
const LIKE = [[140, "Jet engine up close"], [130, "Threshold of pain"], [120, "Thunder overhead"], [110, "Front row at a concert"], [100, "Nightclub dance floor"], [90, "Lawn mower"], [80, "Busy city street"], [70, "Vacuum cleaner"], [60, "Conversation"], [50, "Quiet street"]];
export function likeOf(db) { for (const [l, t] of LIKE) if (db >= l) return t; return "Barely there"; }
/** Where it sinks into the noise of a busy street (about 65 dB): metres behind the car. */
export const STREET = 65;
export function fadesAt(src, max = 5000) {
  let lo = 0.5, hi = max;
  if (levelBehind(src, hi).db > STREET) return null;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (levelBehind(src, m).db > STREET) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
/** A panel's totals: how many speakers, their rated power, and the holes to cut (grouped by size). */
export function totals(p) {
  const items = (p.items || []).map((it) => speaker(it.spk));
  const holes = new Map();
  for (const s of items) {
    const k = s.oval ? `${s.cut}x${s.cutH}` : String(s.cut);
    holes.set(k, (holes.get(k) || 0) + 1);
    if (s.kind === "comp") holes.set("1.9", (holes.get("1.9") || 0) + 1);
  }
  return { n: items.length, rms: items.reduce((a, s) => a + s.rms, 0), holes: [...holes].map(([k, n]) => ({ k, n, oval: k.includes("x") })).sort((a, b) => parseFloat(b.k) - parseFloat(a.k)) };
}
