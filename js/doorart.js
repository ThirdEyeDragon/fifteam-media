// How Doors & walls looks: speakers lit from the top left like a product photo (each part's shape gives its shading:
// the frame's bevel, the rubber surround's roll, the cone's slope, a glossy dust cap or a chrome phase plug, the screws),
// and the sheet's surface: MDF (pressed fibre), birch ply (its grain), or the carpet a stunt wall is wrapped in.
//   Each is drawn pixel by pixel once, then kept (by kind and size), so a panel full of speakers stays quick.

// ---------------------------------------------------------------------------------------------------- noise
function rand32(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function seedOf(str) { let s = 2166136261; for (const c of String(str)) s = Math.imul(s ^ c.charCodeAt(0), 16777619) >>> 0; return s; }
/** Smooth value noise (0..1) and its sum over octaves. */
function noise2(seed) {
  const r = rand32(seed), P = new Float32Array(65536);
  for (let i = 0; i < P.length; i++) P[i] = r();
  const at = (x, y) => P[((y & 255) << 8) | (x & 255)];
  const n = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  n.fbm = (x, y, oct = 4) => { let s = 0, a = 0.5, f = 1, t = 0; for (let i = 0; i < oct; i++) { s += a * n(x * f, y * f); t += a; a *= 0.5; f *= 2.03; } return s / t; };
  n.hash = (x, y) => at(x * 7 + (y >> 8), y * 13 + (x >> 8));
  return n;
}
const N1 = noise2(91), N2 = noise2(1307);

// ---------------------------------------------------------------------------------------------------- light
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const LIGHT = norm([-0.42, -0.6, 0.68]), HALF = norm([LIGHT[0], LIGHT[1], LIGHT[2] + 1]);
/** One point's colour: its material (albedo 0-255, how shiny, metal or not), lit from the top left, under a soft box. */
function shade(out, o, alb, nx, ny, nz, spec, shin, metal, ao) {
  const ndl = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
  const ndh = Math.max(0, nx * HALF[0] + ny * HALF[1] + nz * HALF[2]);
  let r, g, b;
  if (metal) {
    // (a metal shows what's around it: the reflection of a bright box up and to the left, a dark floor below)
    const rx = 2 * nz * nx, ry = 2 * nz * ny, rz = 2 * nz * nz - 1;
    const box = Math.pow(Math.max(0, rx * LIGHT[0] + ry * LIGHT[1] + rz * LIGHT[2]), 6);
    const env = 0.3 + 0.6 * Math.max(0, -ry * 0.5 + 0.5) * Math.max(0, rz * 0.6 + 0.4) + 1.3 * box;
    r = alb[0] * env; g = alb[1] * env; b = alb[2] * env;
    const sp = spec * Math.pow(ndh, shin) * 255; r += sp; g += sp; b += sp;
  } else {
    const d = 0.3 + 0.82 * ndl, sp = spec * Math.pow(ndh, shin) * 255;
    r = alb[0] * d + sp; g = alb[1] * d + sp; b = alb[2] * d + sp;
  }
  out[o] = Math.min(255, r * ao); out[o + 1] = Math.min(255, g * ao); out[o + 2] = Math.min(255, b * ao);
}
/** A slope (height change per radius, outward) as a surface normal at (du, dv), the outward direction. */
const slopeN = (s, du, dv) => norm([-s * du, -s * dv, 1]);
const crease = (x, at, w, k) => 1 - k * Math.exp(-(((x - at) / w) ** 2));

// ---------------------------------------------------------------------------------------------------- speakers
const CACHE = new Map();
const keep = (k, c) => { CACHE.set(k, c); if (CACHE.size > 80) CACHE.delete(CACHE.keys().next().value); return c; };
const bulletOf = (s) => /bullet|BM$|BM\b|\.4BM/i.test(s.model || "");
const coneOf = (s) => (s.kind === "coax2" || s.kind === "coax3" || s.kind === "comp" ? "poly" : "paper");

/** A speaker as seen from the front: a canvas `pw` × `ph` pixels (the frame across, to scale). */
export function speakerSprite(s, pw, ph) {
  pw = Math.max(8, Math.round(pw)); ph = Math.max(8, Math.round(ph));
  const key = `${s.kind}|${s.tw}|${s.oval ? 1 : 0}|${bulletOf(s) ? 1 : 0}|${s.kind === "comp" ? 1 : 0}|${pw}|${ph}`;
  if (CACHE.has(key)) return CACHE.get(key);
  const c = document.createElement("canvas"); c.width = pw; c.height = ph;
  const g = c.getContext("2d");
  if (s.kind === "horn" || s.tw === "horn") paintHorn(g, pw, ph);
  else if (s.kind === "tweeter") paintTweeter(g, pw, ph, s.tw);
  else if (s.kind === "comp") {
    // (the woofer on the left, its tweeter beside it)
    const wd = Math.min(ph, pw * 0.72);
    paintWoofer(g, 0, (ph - wd) / 2, wd, wd, { cone: "paper", cap: "dome", coax: 0, holes: 6 });
    const tw = Math.min(pw - wd - 2, ph * 0.38), tc = document.createElement("canvas"); tc.width = tc.height = Math.max(6, Math.round(tw));
    paintTweeter(tc.getContext("2d"), tc.width, tc.height, "dome");
    g.save(); g.shadowColor = "rgba(0,0,0,0.5)"; g.shadowBlur = tw * 0.15; g.shadowOffsetY = tw * 0.05; g.drawImage(tc, pw - tc.width - 1, (ph - tc.height) / 2); g.restore();
  } else {
    paintWoofer(g, 0, 0, pw, ph, {
      cone: coneOf(s), cap: bulletOf(s) ? "bullet" : s.kind === "coax2" || s.kind === "coax3" ? "coax" : "dome",
      coax: s.kind === "coax3" ? 3 : s.kind === "coax2" ? 2 : 0, holes: s.oval ? 4 : s.size === "3" || s.size === "4" ? 4 : s.size === "10" ? 8 : 6, oval: s.oval,
    });
  }
  return keep(key, c);
}

/** A cone driver: frame, gasket, rubber surround, cone, and a dust cap / chrome phase plug / coaxial tweeter. */
function paintWoofer(g, x0, y0, w, h, o) {
  const W = Math.round(w), H = Math.round(h), img = g.createImageData(W, H), d = img.data;
  const rx = W / 2, ry = H / 2, rmin = Math.min(rx, ry), px = 1 / rmin;
  const paper = o.cone === "paper";
  const coneAlb = paper ? [42, 41, 44] : [86, 88, 96], frameAlb = [34, 34, 39], rubber = [46, 46, 51];
  const capR = o.cap === "bullet" ? 0.27 : o.cap === "coax" ? 0.25 : 0.3, coneEdge = o.oval ? 0.74 : 0.7;
  const bridge = -0.32;   // (a coaxial tweeter's bridge: a bar across the cone, a little off level)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const u = (x + 0.5 - rx) / rx, v = (y + 0.5 - ry) / ry, rho = Math.hypot(u, v);
    if (rho > 1 + px) { d[i + 3] = 0; continue; }
    const du = rho ? u / rho : 0, dv = rho ? v / rho : 0;
    // (the middle parts are round, even in a 6x9: measured in real distance)
    const cx = (x + 0.5 - rx) / rmin, cy = (y + 0.5 - ry) / rmin, rc = Math.hypot(cx, cy), cu = rc ? cx / rc : 0, cv = rc ? cy / rc : 0;
    const fine = N2.hash(x, y), fib = N1(x * 0.9, y * 0.9);
    let n, alb, spec = 0.05, shin = 18, metal = false, ao = 1;
    if (rho > 0.9) {
      // the frame: flat on top, rounded off at its outer edge, a fine powder-coat grain
      const s = rho > 0.962 ? -((rho - 0.962) / 0.038) * 2.4 : 0;
      n = slopeN(s, du, dv); alb = frameAlb.map((c) => c * (0.92 + fine * 0.16)); spec = 0.06; shin = 10;
    } else if (rho > 0.872) {
      // the step down from the frame to the surround (the gasket)
      n = slopeN(1.6, du, dv); alb = [20, 20, 23]; ao = crease(rho, 0.874, 0.01, 0.45);
    } else if (rc > (o.oval ? 0 : 0) && rho > coneEdge) {
      // the surround: a half roll of rubber
      const t = (rho - coneEdge) / (0.872 - coneEdge), s = Math.cos(Math.PI * t) * Math.PI * 0.075 / (0.872 - coneEdge);
      n = slopeN(s, du, dv); alb = rubber.map((c) => c * (0.95 + fine * 0.08)); spec = 0.24; shin = 9;
      ao = crease(rho, 0.872, 0.012, 0.35) * crease(rho, coneEdge, 0.01, 0.3);
    } else if (rc > capR) {
      // the cone: sloping down to the middle; paper shows its fibre, a poly cone a soft sheen
      const s = 0.42 + (paper ? (fib - 0.5) * 0.12 : 0);
      n = slopeN(s, du, dv);
      const tex = paper ? 0.8 + fib * 0.3 + (fine - 0.5) * 0.16 : 0.93 + fine * 0.07 + 0.05 * Math.sin(rc * 90);
      alb = coneAlb.map((c) => c * tex); spec = paper ? 0.05 : 0.22; shin = paper ? 8 : 26;
      ao = crease(rho, coneEdge, 0.012, 0.25) * crease(rc, capR, 0.014, 0.45);
      if (o.coax) {
        // the bridge across, holding the tweeter in front of the cone (a rounded bar: lit along its top edge)
        const off = -cx * Math.sin(bridge) + cy * Math.cos(bridge), bw = 0.05;
        if (Math.abs(off) < bw && rc < 0.66) { const t = off / bw, hh = Math.sqrt(Math.max(1e-4, 1 - t * t)); n = norm([-Math.sin(bridge) * t / hh * 0.8, Math.cos(bridge) * t / hh * 0.8, 1]); alb = [58, 59, 65]; spec = 0.35; shin = 34; ao = 1; }
        if (o.coax === 3) {
          // (and a second, smaller tweeter on the bridge)
          const sx = cx - Math.cos(bridge) * 0.45, sy = cy - Math.sin(bridge) * 0.45, sr = Math.hypot(sx, sy), R = 0.1;
          if (sr < R) { const t = sr / R, hh = Math.sqrt(Math.max(1e-4, 1 - t * t)); n = norm([sx / R / hh * 0.6, sy / R / hh * 0.6, 1]); alb = [150, 152, 160]; metal = true; spec = 0.5; shin = 60; ao = 1; }
          else if (sr < R * 1.35) { n = slopeN(-1.2, sx / sr, sy / sr); alb = [30, 30, 34]; spec = 0.2; ao = 1; }
        }
      }
    } else if (o.cap === "bullet") {
      // a phase plug: turned aluminium, a rounded point, fine rings from the lathe
      const t = rc / capR, s = -(0.35 + 2.2 * t * t);
      n = slopeN(s, cu, cv); alb = [196, 198, 204].map((c) => c * (0.9 + 0.1 * Math.sin(rc * 340))); metal = true; spec = 0.5; shin = 60;
    } else if (o.cap === "coax") {
      // the coaxial tweeter: a ring, and its dome
      if (rc > capR * 0.72) { const t = (rc - capR * 0.72) / (capR * 0.28); n = slopeN(Math.cos(Math.PI * t) * 1.2, cu, cv); alb = [26, 26, 30]; spec = 0.25; shin = 22; }
      else { const t = rc / (capR * 0.72), hh = Math.sqrt(Math.max(1e-4, 1 - t * t)); n = norm([cu * t / hh * 0.7, cv * t / hh * 0.7, 1]); alb = [168, 170, 178]; metal = true; spec = 0.55; shin = 70; }
    } else {
      // the dust cap: a glossy dome
      const t = rc / capR, hh = Math.sqrt(Math.max(1e-4, 1 - t * t));
      n = norm([cu * t / hh * 0.55, cv * t / hh * 0.55, 1]); alb = (paper ? [32, 32, 36] : [54, 55, 61]).map((c) => c * (0.97 + fine * 0.05)); spec = 0.42; shin = 48;
    }
    shade(d, i, alb, n[0], n[1], n[2], spec, shin, metal, ao);
    d[i + 3] = rho > 1 ? Math.max(0, Math.min(255, (1 + px - rho) / px * 255)) : 255;
  }
  const c = document.createElement("canvas"); c.width = W; c.height = H; c.getContext("2d").putImageData(img, 0, 0);
  g.drawImage(c, x0, y0);
  // the screws through the frame
  const n = o.holes, sr = Math.max(0.8, rmin * 0.045);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + Math.PI / n;
    screw(g, x0 + rx + Math.cos(a) * rx * 0.935, y0 + ry + Math.sin(a) * ry * 0.935, sr);
  }
}
/** A black-oxide screw head, cross cut. */
function screw(g, x, y, r) {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  gr.addColorStop(0, "#7c7d86"); gr.addColorStop(0.55, "#34353b"); gr.addColorStop(1, "#141417");
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = gr; g.fill();
  if (r > 1.6) {
    g.strokeStyle = "rgba(0,0,0,0.75)"; g.lineWidth = Math.max(0.6, r * 0.22); g.lineCap = "round";
    g.beginPath(); g.moveTo(x - r * 0.5, y - r * 0.5); g.lineTo(x + r * 0.5, y + r * 0.5); g.moveTo(x + r * 0.5, y - r * 0.5); g.lineTo(x - r * 0.5, y + r * 0.5); g.stroke();
  }
}
/** A tweeter: a soft dome in its faceplate, or a bullet in its little horn. */
function paintTweeter(g, W, H, tw) {
  W = Math.round(W); H = Math.round(H);
  const img = g.createImageData(W, H), d = img.data, r0 = Math.min(W, H) / 2, px = 1 / r0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, u = (x + 0.5 - W / 2) / r0, v = (y + 0.5 - H / 2) / r0, rho = Math.hypot(u, v);
    if (rho > 1 + px) { d[i + 3] = 0; continue; }
    const du = rho ? u / rho : 0, dv = rho ? v / rho : 0, fine = N2.hash(x, y);
    let n, alb, spec = 0.08, shin = 14, metal = false, ao = 1;
    if (tw === "dome") {
      if (rho > 0.6) { n = slopeN(-((rho - 0.6) / 0.4) * 0.9, du, dv); alb = [20, 20, 23].map((c) => c * (0.92 + fine * 0.14)); spec = 0.18; shin = 20; ao = crease(rho, 0.6, 0.02, 0.4); }
      else if (rho > 0.5) { const t = (rho - 0.5) / 0.1; n = slopeN(Math.cos(Math.PI * t) * 1.3, du, dv); alb = [26, 26, 29]; spec = 0.12; }
      else {
        // a silk dome: matte, the weave just visible
        const t = rho / 0.5, hh = Math.sqrt(Math.max(1e-4, 1 - t * t)), weave = 0.93 + 0.07 * Math.sin(x * 1.9) * Math.sin(y * 1.9);
        n = norm([du * t / hh * 0.7, dv * t / hh * 0.7, 1]); alb = [40, 40, 45].map((c) => c * weave); spec = 0.1; shin = 10;
      }
    } else {
      const plug = tw === "super" ? 0.26 : 0.3, face = tw === "super" ? 0.8 : 0.86;
      if (rho > face) { n = slopeN(-((rho - face) / (1 - face)) * 1.2, du, dv); alb = [26, 26, 30].map((c) => c * (0.9 + fine * 0.16)); spec = 0.22; shin = 26; }
      else if (rho > plug) {
        // the horn around the bullet: flaring out from its throat
        const t = (rho - plug) / (face - plug); n = slopeN(1.8 * (1 - t) + 0.25, du, dv);
        alb = [64, 66, 72].map((c) => c * (0.92 + fine * 0.1)); metal = true; spec = 0.25; shin = 30; ao = crease(rho, plug, 0.03, 0.5) * crease(rho, face, 0.02, 0.3);
      } else {
        // the bullet: polished, a rounded point
        const t = rho / plug; n = slopeN(-(0.4 + 2.6 * t * t), du, dv); alb = [210, 212, 218]; metal = true; spec = 0.7; shin = 90;
      }
    }
    shade(d, i, alb, n[0], n[1], n[2], spec, shin, metal, ao);
    d[i + 3] = rho > 1 ? Math.max(0, Math.min(255, (1 + px - rho) / px * 255)) : 255;
  }
  g.putImageData(img, 0, 0);
  if (tw !== "dome") for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2 - Math.PI / 2; screw(g, W / 2 + Math.cos(a) * r0 * 0.92, H / 2 + Math.sin(a) * r0 * 0.92, Math.max(0.7, r0 * 0.05)); }
}
/** A compression driver on its horn: a square flange, the mouth flaring down to a round throat. */
function paintHorn(g, W, H) {
  W = Math.round(W); H = Math.round(H);
  const img = g.createImageData(W, H), d = img.data, r0 = Math.min(W, H) / 2, px = 1 / r0, p = 5;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, u = (x + 0.5 - W / 2) / r0, v = (y + 0.5 - H / 2) / r0;
    const sq = Math.pow(Math.abs(u) ** p + Math.abs(v) ** p, 1 / p), rc = Math.hypot(u, v);
    if (sq > 1 + px) { d[i + 3] = 0; continue; }
    // (from round at the throat to square at the mouth)
    const m = Math.min(1, rc / 0.8), rr = rc * (1 - m) + sq * m;
    const du = rc ? u / rc : 0, dv = rc ? v / rc : 0, fine = N2.hash(x, y);
    let n, alb, spec = 0.08, shin = 14, metal = false, ao = 1;
    if (sq > 0.88) { n = slopeN(sq > 0.95 ? -((sq - 0.95) / 0.05) * 2 : 0, du, dv); alb = [22, 22, 26].map((c) => c * (0.92 + fine * 0.14)); spec = 0.1; }
    else if (rr > 0.16) { const t = (rr - 0.16) / 0.72; n = slopeN(2.4 * (1 - t) ** 1.6 + 0.15, du, dv); alb = [28, 28, 32].map((c) => c * (0.95 + fine * 0.08)); spec = 0.14; shin = 16; ao = crease(sq, 0.88, 0.02, 0.4) * (0.55 + 0.45 * Math.min(1, (rr - 0.16) / 0.25)); }
    else { const t = rc / 0.16; n = slopeN(-0.3 * t, du, dv); alb = [14, 14, 16]; ao = 0.5 + 0.5 * (Math.sin(Math.atan2(v, u) * 12) > 0.6 ? 0.4 : 1); }
    shade(d, i, alb, n[0], n[1], n[2], spec, shin, metal, ao);
    d[i + 3] = sq > 1 ? Math.max(0, Math.min(255, (1 + px - sq) / px * 255)) : 255;
  }
  g.putImageData(img, 0, 0);
  const s = Math.max(0.7, r0 * 0.05);
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) screw(g, W / 2 + a * r0 * 0.86, H / 2 + b * r0 * 0.86, s);
}

// ---------------------------------------------------------------------------------------------------- the sheet
const SURF = { mdf: [184, 146, 102], birch: [228, 200, 156], black: [24, 24, 28], gray: [72, 73, 80], red: [104, 26, 36] };
/** The sheet's surface, `W` × `H` pixels at `ppi` pixels an inch (the grain and fibre to scale). */
export function surface(finish, W, H, ppi, seedStr) {
  W = Math.max(4, Math.round(W)); H = Math.max(4, Math.round(H));
  const key = `surf|${finish}|${W}|${H}|${ppi.toFixed(2)}|${seedStr}`;
  if (CACHE.has(key)) return CACHE.get(key);
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"), img = g.createImageData(W, H), d = img.data;
  const base = SURF[finish] || SURF.mdf, sd = seedOf(seedStr) % 997, k = 1 / ppi;   // (k: inches a pixel)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, X = x * k + sd, Y = y * k + sd * 0.7, fine = N2.hash(x, y);
    let m;
    if (finish === "mdf") {
      // pressed fibre: even, a faint cloud, a fine speckle
      m = 0.95 + (N1.fbm(X * 0.35, Y * 0.35, 3) - 0.5) * 0.08 + (fine - 0.5) * 0.07 + (N2(X * 9, Y * 9) - 0.5) * 0.05;
      d[i] = base[0] * m; d[i + 1] = base[1] * m; d[i + 2] = base[2] * m;
    } else if (finish === "birch") {
      // a rotary-cut face: long, wandering growth lines, soft figure between them
      const warp = N1.fbm(X * 0.05, Y * 0.5, 4) * 9 + N2(X * 0.02, Y * 0.1) * 6;
      const ring = ((Y * 1.2 + warp) % 1 + 1) % 1, late = Math.pow(Math.max(0, ring - 0.72) / 0.28, 2);
      const fig = (N1.fbm(X * 0.08, Y * 1.2, 3) - 0.5) * 0.1;
      m = 1 + fig - late * 0.13 + (fine - 0.5) * 0.03;
      d[i] = base[0] * m; d[i + 1] = base[1] * (m - late * 0.02); d[i + 2] = base[2] * (m - late * 0.06);
    } else {
      // carpet: a dense pile (each fibre end its own shade), a little mottled
      const pile = Math.pow(fine, 1.6), mott = (N1.fbm(X * 0.6, Y * 0.6, 3) - 0.5) * 0.16, streak = (N2(X * 14, Y * 3.5) - 0.5) * 0.1;
      m = 0.72 + pile * 0.62 + mott + streak;
      d[i] = base[0] * m; d[i + 1] = base[1] * m; d[i + 2] = base[2] * m;
    }
    d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  if (finish === "birch") {
    // (a clear coat: a broad soft sheen)
    const lg = g.createLinearGradient(0, 0, W, H); lg.addColorStop(0, "rgba(255,248,235,0.10)"); lg.addColorStop(0.5, "rgba(255,248,235,0)"); lg.addColorStop(1, "rgba(60,35,10,0.08)");
    g.fillStyle = lg; g.fillRect(0, 0, W, H);
  }
  return keep(key, c);
}
/** The sheet's edge, inside its outline: routed round (wood: the fibre shows darker there; carpet: wrapped over it). */
export function edge(g, path, finish, ppi) {
  const carpet = !(finish === "mdf" || finish === "birch"), w = Math.max(2, ppi * (carpet ? 0.32 : 0.25));
  g.save(); g.clip(path);
  // a shadow cast inward (the roundover falling away from the light)
  g.shadowColor = carpet ? "rgba(0,0,0,0.75)" : "rgba(40,20,0,0.55)"; g.shadowBlur = w * 1.4; g.shadowOffsetX = w * 0.25; g.shadowOffsetY = w * 0.35;
  g.lineWidth = w * 1.1; g.strokeStyle = carpet ? "rgba(0,0,0,0.55)" : "rgba(70,40,10,0.3)"; g.stroke(path);
  g.shadowColor = "transparent";
  // and the light catching its top-left edges
  g.translate(-0.8, -0.8); g.lineWidth = Math.max(1, w * 0.35); g.strokeStyle = carpet ? "rgba(255,255,255,0.06)" : "rgba(255,240,215,0.32)"; g.stroke(path);
  g.restore();
}
/** The screws holding a baffle down: a black screw head, cross cut. */
export const drawScrew = screw;
