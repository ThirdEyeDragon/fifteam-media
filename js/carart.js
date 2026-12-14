// The car in the distance test, seen from above (its front up, its back toward you), drawn a pixel at a time and lit
// as a studio would light it: the body's shape is a height (rounded shoulders, the cabin rising out of it), its
// paint a dark metallic with a clear coat that mirrors two long soft lights, its glass tinted and glossy. Doors that
// are open show the cabin inside; with the wall in the back, the hatch is up and the cargo floor shows. Made once
// for each size and drawn as a picture after that.
//   In metres, as the scene is: x across (the car 1.86 wide), z along it (its front at z = -4.7, its back at 0).

const HALF = 0.93, LEN = 4.7, M = 0.5;
const PAINT = [44, 40, 78], GLASS = [12, 14, 26], CABIN_IN = [44, 39, 50], CARGO = [28, 26, 34];
// (the outlines, the right half from the front middle to the back middle)
const BODY = [[0, -4.725], [0.42, -4.71], [0.72, -4.655], [0.87, -4.5], [0.922, -4.22], [0.935, -3.62], [0.918, -2.95], [0.906, -2.05], [0.922, -1.35], [0.934, -0.92], [0.924, -0.42], [0.872, -0.11], [0.7, -0.012], [0.36, 0.008], [0, 0.014]];
const CABIN = [[0, -3.37], [0.48, -3.345], [0.7, -3.24], [0.745, -2.95], [0.715, -2.4], [0.7, -1.5], [0.705, -0.95], [0.675, -0.7], [0.5, -0.615], [0, -0.6]];
const ROOF = [[0, -2.8], [0.44, -2.785], [0.6, -2.69], [0.615, -2.2], [0.605, -1.42], [0.588, -1.2], [0.43, -1.13], [0, -1.12]];
const PANO = [[0, -2.6], [0.36, -2.59], [0.44, -2.5], [0.445, -1.62], [0.4, -1.52], [0, -1.51]];
const DOORS = { front: [-3.15, -2.11], rear: [-2.05, -1.18] };
const loop = (half) => [...half, ...half.slice(1, -1).map(([x, z]) => [-x, z]).reverse()];

function spline(pts, P) {
  const q = loop(pts).map(([x, z]) => P(x, z)), n = q.length, path = new Path2D();
  path.moveTo(q[0][0], q[0][1]);
  for (let i = 0; i < n; i++) {
    const p0 = q[(i - 1 + n) % n], p1 = q[i], p2 = q[(i + 1) % n], p3 = q[(i + 2) % n];
    path.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
  }
  path.closePath();
  return path;
}
/** How much of each pixel a shape covers (0 to 1). */
function maskOf(path, w, hgt) {
  const c = document.createElement("canvas"); c.width = w; c.height = hgt;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fill(path);
  const d = g.getImageData(0, 0, w, hgt).data, m = new Float32Array(w * hgt);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255;
  return m;
}
/** How far each pixel is inside a shape, in pixels (a quick two-pass estimate). */
function inside(m, w, hgt) {
  const d = new Float32Array(w * hgt), BIG = 1e6, a = 1, b = Math.SQRT2;
  for (let i = 0; i < d.length; i++) d[i] = m[i] > 0.5 ? BIG : 0;
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!d[i]) continue;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + a); else v = Math.min(v, a);
    if (y > 0) { v = Math.min(v, d[i - w] + a); if (x > 0) v = Math.min(v, d[i - w - 1] + b); if (x < w - 1) v = Math.min(v, d[i - w + 1] + b); } else v = Math.min(v, a);
    d[i] = v;
  }
  for (let y = hgt - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; if (!d[i]) continue;
    let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + a); else v = Math.min(v, a);
    if (y < hgt - 1) { v = Math.min(v, d[i + w] + a); if (x < w - 1) v = Math.min(v, d[i + w + 1] + b); if (x > 0) v = Math.min(v, d[i + w - 1] + b); } else v = Math.min(v, a);
    d[i] = v;
  }
  return d;
}
const round = (d, R) => (d <= 0 ? 0 : d >= R ? R : R * Math.sqrt(1 - (1 - d / R) ** 2));
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const LIGHT = norm3([-0.62, -0.5, 0.6]);
// (the studio: a dim sky, a darker floor, and two long soft lights down the sides, the left one brighter)
function studio(r) {
  const up = r[2];
  if (up < 0) return [10, 10, 16];
  const k = Math.pow(up, 0.8);
  let c = [110 + (34 - 110) * k, 116 + (36 - 116) * k, 160 + (68 - 160) * k];
  const soft = (v, a, b, e) => Math.max(0, Math.min(1, (v - a) / e, (b - v) / e));
  const left = soft(r[0], -0.82, -0.34, 0.12) * soft(up, 0.2, 0.95, 0.12), right = soft(r[0], 0.42, 0.78, 0.12) * soft(up, 0.25, 0.9, 0.12);
  const top = soft(r[1], -0.9, -0.55, 0.1) * soft(up, 0.3, 0.9, 0.15);
  c = c.map((v, i) => v + [235, 238, 255][i] * (0.95 * left + 0.45 * right + 0.3 * top));
  return c;
}
let hash = 0x9e3779b9;
const rnd = () => { hash ^= hash << 13; hash ^= hash >>> 17; hash ^= hash << 5; return ((hash >>> 0) % 1000) / 1000; };

const cache = new Map();
/** The car as a picture: s pixels a metre; open: { front, rear } doors open; wall: the hatch up. The picture covers
 * x from -HALF - M to HALF + M and z from -LEN - M to M (so it's drawn at those places). */
export function carSprite(s, open = {}, wall = false) {
  s = Math.max(8, Math.round(s));
  const key = `${s}|${open.front ? 1 : 0}${open.rear ? 1 : 0}|${wall ? 1 : 0}`;
  if (cache.has(key)) return cache.get(key);
  const w = Math.ceil((2 * HALF + 2 * M) * s), hgt = Math.ceil((LEN + 2 * M) * s);
  const P = (x, z) => [(x + HALF + M) * s, (z + LEN + M) * s];
  const c = document.createElement("canvas"); c.width = w; c.height = hgt;
  const g = c.getContext("2d");
  const body = spline(BODY, P), cabin = spline(CABIN, P), roof = spline(ROOF, P), pano = spline(PANO, P);
  const at = (x, z) => P(x, z);
  // its shadow on the ground, then the tyres (just showing past the body)
  g.save(); g.shadowColor = "rgba(0, 0, 0, 0.75)"; g.shadowBlur = 0.32 * s; g.shadowOffsetX = 0.05 * s; g.shadowOffsetY = 0.08 * s;
  g.fillStyle = "#000"; g.fill(body); g.restore();
  for (const zc of [-3.62, -0.92]) for (const sx of [-1, 1]) {
    const [x0, y0] = at(sx * 0.835 - 0.12, zc - 0.33), tw = 0.24 * s, tl = 0.66 * s;
    const tg = g.createLinearGradient(x0, 0, x0 + tw, 0); tg.addColorStop(0, "#0c0c10"); tg.addColorStop(0.5, "#26262e"); tg.addColorStop(1, "#0c0c10");
    g.fillStyle = tg; g.beginPath(); g.roundRect ? g.roundRect(x0, y0, tw, tl, 0.07 * s) : g.rect(x0, y0, tw, tl); g.fill();
  }
  // the mirrors
  for (const sx of [-1, 1]) {
    const [mx, mz] = at(sx * 1.0, -3.2), mw = 0.17 * s, ml = 0.1 * s;
    g.save(); g.translate(mx, mz); g.rotate(sx * -0.18);
    const mg = g.createLinearGradient(0, -ml, 0, ml); mg.addColorStop(0, "#6c6890"); mg.addColorStop(0.45, "#2b2848"); mg.addColorStop(1, "#14122a");
    g.fillStyle = mg; g.beginPath(); g.ellipse(0, 0, mw / 2, ml / 2, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(0, 0, 0, 0.5)"; g.fillRect(-sx * mw * 0.5, -ml * 0.18, sx * mw * 0.25, ml * 0.36);
    g.restore();
  }
  // the body, a pixel at a time
  const mB = maskOf(body, w, hgt), mC = maskOf(cabin, w, hgt), mR = maskOf(roof, w, hgt), mP = maskOf(pano, w, hgt);
  const dB = inside(mB, w, hgt), dC = inside(mC, w, hgt), dR = inside(mR, w, hgt);
  const RB = 0.15 * s, RC = 0.2 * s, RR = 0.035 * s, H = new Float32Array(w * hgt);
  // (and the panels' own curve: crowned across, the hood rising to the glass, the tail falling away)
  const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < hgt; y++) {
    const wz = y / s - LEN - M, along = 0.16 * s * smooth(-4.75, -3.35, wz) - 0.07 * s * smooth(-0.7, 0.02, wz);
    for (let x = 0; x < w; x++) {
      const i = y * w + x; if (mB[i] <= 0) continue;
      const wx = x / s - HALF - M, crown = 0.15 * s * (1 - Math.min(1, (wx / HALF) ** 2));
      H[i] = round(dB[i], RB) + crown + along + round(dC[i], RC) * 0.9 + round(dR[i], RR) * 0.5;
    }
  }
  const out = g.getImageData(0, 0, w, hgt), o = out.data;
  hash = 0x9e3779b9;
  const toX = (px) => px / s - HALF - M, toZ = (py) => py / s - LEN - M;
  for (let y = 1; y < hgt - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, cov = mB[i];
    if (cov <= 0.002) continue;
    const n = norm3([-(H[i + 1] - H[i - 1]) / 2, -(H[i + w] - H[i - w]) / 2, 1]);
    const r = [2 * n[2] * n[0], 2 * n[2] * n[1], 2 * n[2] * n[2] - 1];
    const wx = toX(x), wz = toZ(y), ax = Math.abs(wx);
    const lam = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    const rl = Math.max(0, r[0] * LIGHT[0] + r[1] * LIGHT[1] + r[2] * LIGHT[2]);
    const env = studio(r), fres = Math.pow(1 - n[2], 3);
    let col;
    const doorOpen = (open.front && wz > DOORS.front[0] && wz < DOORS.front[1]) || (open.rear && wz > DOORS.rear[0] && wz < DOORS.rear[1]);
    const glass = mC[i] > 0.5 && mR[i] < 0.5, panoGlass = mP[i] > 0.5;
    if (doorOpen && ax > 0.6 && ax < 0.875) {
      // (a door open: the cabin inside, the seat's outer bolster, darker under the pillars at either end)
      const zr = (open.front && wz < DOORS.front[1] && wz > DOORS.front[0]) ? DOORS.front : DOORS.rear, edgeD = Math.min(wz - zr[0], zr[1] - wz);
      const pillar = 0.45 + 0.55 * smooth(0, 0.12, edgeD), bol = Math.exp(-(((ax - 0.69) / 0.045) ** 2)) * smooth(0.05, 0.2, edgeD);
      const stitch = Math.abs(((wz - zr[0]) / 0.09) % 1 - 0.5) < 0.04 ? 6 : 0;
      col = CABIN_IN.map((v, j) => (v * (0.75 + 0.45 * lam) + bol * [38, 32, 40][j] + stitch) * pillar);
    } else if (wall && wz > -0.6 && ax < 0.8) {
      // (the hatch up: the cargo floor, where the wall stands)
      const rib = (Math.floor((wz + 0.6) / 0.07) % 2) * 4;
      col = CARGO.map((v) => v * (0.8 + 0.3 * lam) + rib);
    } else if (glass || panoGlass) {
      // (tinted, the sky in it, and the long light's reflection running across it at a slant)
      const k = 0.22 + 0.75 * Math.pow(1 - n[2], 1.4) + (panoGlass ? 0.04 : 0), sv = wx * 0.85 + wz * 0.42;
      const streak = Math.exp(-(((sv % 0.9 + 0.9) % 0.9 - 0.45) ** 2) / 0.012) * 0.22 + Math.exp(-((sv + 1.15) ** 2) / 0.004) * 0.3;
      col = GLASS.map((v, j) => v + env[j] * k + [190, 196, 235][j] * streak + 255 * Math.pow(rl, 90) * 0.9);
    } else {
      const flake = (rnd() - 0.5) * 9;
      // (the two long lights, as lines down the hood, the roof and the tail: brighter on the left, where they're from)
      const k = 0.1 + 0.8 * fres, flat = n[2] > 0.96 ? 1 : 0.3;
      const strip = (0.2 * Math.exp(-(((wx + 0.42) / 0.075) ** 2)) + 0.09 * Math.exp(-(((wx - 0.47) / 0.06) ** 2))) * flat;
      col = PAINT.map((v, j) => v * (0.45 + 0.75 * lam) + env[j] * k + [205, 210, 245][j] * strip + flake + 255 * (Math.pow(rl, 60) * 0.8 + Math.pow(rl, 8) * 0.08));
    }
    const p = i * 4;
    o[p] = Math.min(255, col[0]); o[p + 1] = Math.min(255, col[1]); o[p + 2] = Math.min(255, col[2]);
    o[p + 3] = 255 * cov;
  }
  // (put down over the shadow and the tyres: this layer, then those under it)
  const top = document.createElement("canvas"); top.width = w; top.height = hgt;
  top.getContext("2d").putImageData(out, 0, 0);
  g.drawImage(top, 0, 0);
  // the seams: the hood, the doors, the hatch (a dark line, a faint light one beside it)
  const seam = (pts, close = false) => {
    for (const [col, dy] of [["rgba(0, 0, 0, 0.55)", 0], ["rgba(255, 255, 255, 0.07)", 0.012 * s]]) {
      g.beginPath(); pts.forEach(([x, z], k) => { const [px, py] = at(x, z); k ? g.lineTo(px, py + dy) : g.moveTo(px, py + dy); });
      if (close) g.closePath();
      g.strokeStyle = col; g.lineWidth = Math.max(0.8, 0.012 * s); g.stroke();
    }
  };
  g.save(); g.clip(body);
  seam([[-0.8, -4.5], [-0.78, -3.42]]); seam([[0.8, -4.5], [0.78, -3.42]]);
  seam([[-0.78, -3.42], [-0.4, -3.4], [0, -3.395], [0.4, -3.4], [0.78, -3.42]]);
  for (const sx of [-1, 1]) for (const z of [DOORS.front[0], DOORS.front[1] + 0.03, DOORS.rear[1]]) seam([[sx * 0.74, z], [sx * 0.95, z]]);
  if (!wall) seam([[-0.74, -0.6], [-0.4, -0.585], [0, -0.58], [0.4, -0.585], [0.74, -0.6]]);
  // the lights: headlights at the front corners, a light bar across the back
  const glow = (pts, colr, width, blur) => {
    g.save(); g.shadowColor = colr; g.shadowBlur = blur * s; g.strokeStyle = colr; g.lineWidth = width * s; g.lineCap = "round";
    g.beginPath(); pts.forEach(([x, z], k) => { const [px, py] = at(x, z); k ? g.lineTo(px, py) : g.moveTo(px, py); }); g.stroke(); g.restore();
  };
  for (const sx of [-1, 1]) {
    glow([[sx * 0.42, -4.665], [sx * 0.68, -4.62], [sx * 0.84, -4.48]], "#e9f1ff", 0.05, 0.18);
    glow([[sx * 0.46, -4.655], [sx * 0.7, -4.605]], "#ffffff", 0.018, 0.05);
  }
  if (!wall) {
    glow([[-0.84, -0.12], [-0.7, -0.045], [-0.35, -0.03], [0, -0.028], [0.35, -0.03], [0.7, -0.045], [0.84, -0.12]], "#ff2246", 0.035, 0.22);
    glow([[-0.84, -0.12], [-0.72, -0.05]], "#ff6a7e", 0.05, 0.1); glow([[0.84, -0.12], [0.72, -0.05]], "#ff6a7e", 0.05, 0.1);
  }
  g.restore();
  if (wall) {
    // the hatch, up: seen from above it reaches back past the bumper
    const [hx, hy] = at(-0.8, -0.05), hw = 1.6 * s, hl = 0.42 * s;
    g.save(); g.shadowColor = "rgba(0, 0, 0, 0.6)"; g.shadowBlur = 0.2 * s; g.shadowOffsetY = 0.06 * s;
    const hg = g.createLinearGradient(0, hy, 0, hy + hl); hg.addColorStop(0, "#151424"); hg.addColorStop(0.35, "#4a4572"); hg.addColorStop(0.6, "#2a2748"); hg.addColorStop(1, "#1a1830");
    g.fillStyle = hg; g.beginPath(); g.roundRect ? g.roundRect(hx, hy, hw, hl, 0.1 * s) : g.rect(hx, hy, hw, hl); g.fill(); g.restore();
    const gg = g.createLinearGradient(hx, 0, hx + hw, 0); gg.addColorStop(0, "rgba(130, 140, 200, 0.35)"); gg.addColorStop(0.3, "rgba(20, 22, 40, 0.9)"); gg.addColorStop(1, "rgba(10, 12, 24, 0.95)");
    g.fillStyle = gg; g.beginPath(); g.roundRect ? g.roundRect(hx + 0.08 * s, hy + 0.05 * s, hw - 0.16 * s, hl * 0.45, 0.05 * s) : g.rect(hx + 0.08 * s, hy + 0.05 * s, hw - 0.16 * s, hl * 0.45); g.fill();
    glow([[-0.74, 0.33], [0.74, 0.33]], "#ff2246", 0.03, 0.18);
  }
  cache.set(key, c); if (cache.size > 12) cache.delete(cache.keys().next().value);
  return c;
}
export const CAR_M = M;

/** An open door, from above: its outside in the car's paint, its inside the panel (finish colour) the speakers are on. */
export function drawDoor(g, x0, z0, x1, z1, inward, k, finishCol) {
  const len = Math.hypot(x1 - x0, z1 - z0), t = Math.max(3, 0.11 * k), ang = Math.atan2(z1 - z0, x1 - x0);
  g.save(); g.translate(x0, z0); g.rotate(ang);
  // (which way its inside faces, on screen)
  const ny = inward;
  g.shadowColor = "rgba(0, 0, 0, 0.55)"; g.shadowBlur = 0.18 * k; g.shadowOffsetX = 0.04 * k; g.shadowOffsetY = 0.06 * k;
  const pg = g.createLinearGradient(0, -t / 2, 0, t / 2);
  pg.addColorStop(0, "#5a5684"); pg.addColorStop(0.5, "#2a2748"); pg.addColorStop(1, "#16142a");
  g.fillStyle = pg; g.beginPath(); g.roundRect ? g.roundRect(0, -t / 2, len, t, t * 0.45) : g.rect(0, -t / 2, len, t); g.fill();
  g.shadowColor = "transparent";
  // the panel side
  g.fillStyle = finishCol; g.beginPath();
  const py = ny > 0 ? 0 : -t / 2;
  g.roundRect ? g.roundRect(t * 0.2, py + t * 0.06, len - t * 0.4, t / 2 - t * 0.12, t * 0.2) : g.rect(t * 0.2, py, len - t * 0.4, t / 2);
  g.fill();
  // (the window frame's top edge, catching the light)
  g.strokeStyle = "rgba(255, 255, 255, 0.28)"; g.lineWidth = 1; g.beginPath(); g.moveTo(t * 0.4, ny > 0 ? -t / 2 + 1 : t / 2 - 1); g.lineTo(len - t * 0.4, ny > 0 ? -t / 2 + 1 : t / 2 - 1); g.stroke();
  g.restore();
}
