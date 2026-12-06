// node test/box.test.mjs - the sub box designer's math: the simulation against the textbook results, the designs, the
// box's geometry (volumes, ports, fitting) and the wiring.
import * as M from "../js/boxmath.js";

let failed = false;
const check = (ok, what) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${what}`); if (!ok) failed = true; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const { IN, FT3 } = M;

// ---------------------------------------------------------------------------------------------------- the driver
const d12 = M.driver(M.PRESETS[12]);
const ws = 2 * Math.PI * 30;
check(near(d12.qms, (0.52 * 0.48) / (0.52 - 0.48), 1e-9) && near(1 / (ws * ws * d12.mms * d12.cms), 1, 1e-9), `driver: Qms ${d12.qms.toFixed(2)}, resonance from Mms and Cms is Fs`);
check(near(d12.mms * 1000, 203, 3) && near(d12.bl, 15.8, 0.2) && near(d12.sens, 89.5, 0.3), `driver: Mms ${(d12.mms * 1000).toFixed(0)} g, BL ${d12.bl.toFixed(1)}, ${d12.sens.toFixed(1)} dB/2.83 V`);
check(M.driver({ ...M.PRESETS[12], qes: 0.4 }).guessedQms, "a Qes under Qts is caught (Qms taken as 8)");

// ---------------------------------------------------------------------------------------------------- sealed
const Vs = M.sealedVolume(d12, 1, 0.707), q = M.sealedQ(d12, 1, Vs);
let r = M.simulate({ drv: d12, count: 1, power: 1, type: "sealed", V: [Vs], ports: [], le: false });
const f3s = M.cutoff(r, r.ref);
check(near(q.qtc, 0.707, 1e-6) && near(f3s, q.fc, q.fc * 0.01), `sealed Qtc 0.707: ${(Vs / FT3).toFixed(2)} ft³, F3 ${f3s.toFixed(1)} Hz = Fc ${q.fc.toFixed(1)} Hz (Butterworth)`);
check(M.sealedVolume(d12, 1, 0.45) === null, "sealed: a Qtc under the sub's Qts is impossible");
// two subs in a box twice the size: the same Qtc
check(near(M.sealedQ(d12, 2, 2 * Vs).qtc, 0.707, 1e-6), "sealed: two subs in twice the volume, same Qtc");

// ---------------------------------------------------------------------------------------------------- ported
{
  const V = 1.75 * FT3, fb = 32, S = 0.014, len = M.lenFor(V, S, S, fb);
  check(near(M.tuneOf(V, S, S, len), fb, 1e-6), `port length for 32 Hz: ${(len / IN).toFixed(1)}″, and it tunes back to 32 Hz`);
  r = M.simulate({ drv: d12, count: 1, power: 600, type: "ported", V: [V], ports: [{ S, S1: S, len }], le: false }, M.freqs(15, 80, 800));
  const pk = []; for (let i = 1; i < r.z.length - 1; i++) if (r.z[i] > r.z[i - 1] && r.z[i] > r.z[i + 1]) pk.push(i);
  let mn = pk[0]; for (let i = pk[0]; i < pk[1]; i++) if (r.z[i] < r.z[mn]) mn = i;
  check(pk.length >= 2 && near(r.f[mn], fb, 0.8), `ported: the impedance dip between its two peaks is at ${r.f[mn].toFixed(1)} Hz (tuned to 32)`);
  // at the tuning the cone barely moves and the port does the work
  let xm = 0; for (let i = 0; i < r.f.length; i++) if (r.f[i] > 20 && r.f[i] < 60 && r.x[i] < r.x[xm] || r.f[xm] <= 20) xm = i;
  check(near(r.f[xm], fb, 1.5), `ported: the cone moves least at the tuning (${r.f[xm].toFixed(1)} Hz, ${(r.x[xm] * 1000).toFixed(1)} mm): the port does the work`);
  const v = M.ventedVolumeFor(d12, 1, 32);
  check(v / FT3 > 1.4 && v / FT3 < 2.2, `ported 12″ at 32 Hz: recommended ${(v / FT3).toFixed(2)} ft³`);
  const v4 = M.ventedVolumeFor(M.driver(M.PRESETS[18]), 4, 32), v1 = M.ventedVolumeFor(M.driver(M.PRESETS[18]), 1, 32);
  check(near(v4 / v1, 4, 0.1), `ported: four 18s need four times one's box (${(v1 / FT3).toFixed(1)} -> ${(v4 / FT3).toFixed(1)} ft³)`);
  // a real sub (Skar VXF-15's published numbers): one at 32 Hz in about 3 to 3.5 ft³, the flattest there
  const vxf = M.driver({ fs: 31.4, qts: 0.36, qes: 0.38, vas: 76.8e-3, re: 3.9, le: 3.88e-3, sd: 779e-4, xmax: 0.03, pe: 1500 });
  const vx1 = M.ventedVolumeFor(vxf, 1, 32), vx2 = M.ventedVolumeFor(vxf, 2, 32);
  check(vx1 / FT3 > 2.8 && vx1 / FT3 < 3.6 && near(vx2 / vx1, 2, 0.05) && near(vxf.mms * 1000, 303, 25) && near(vxf.bl, 24.9, 1.5), `a VXF-15 at 32 Hz: ${(vx1 / FT3).toFixed(2)} ft³ (two: ${(vx2 / FT3).toFixed(2)}); its cone ${(vxf.mms * 1000).toFixed(0)} g, BL ${vxf.bl.toFixed(1)} (spec: 303 g, 24.9)`);
  // the flattest: a bigger box at that tuning humps, a smaller one sags
  const shape = (V) => { const S = 0.03, r2 = M.simulate({ drv: vxf, count: 1, power: 1, type: "ported", V: [V], ports: [{ S, S1: S, len: M.lenFor(V, S, S, 32) }], le: false }); let a = -99, b = 99; r2.f.forEach((f, i) => { if (f >= 32 && f <= 112) { a = Math.max(a, r2.spl[i] - r2.ref); b = Math.min(b, r2.spl[i] - r2.ref); } }); return a - b; };
  check(shape(vx1) < shape(vx1 * 1.4) && shape(vx1) < shape(vx1 / 1.4), `ported: flatter than 40% bigger or smaller (${shape(vx1).toFixed(2)} vs ${shape(vx1 * 1.4).toFixed(2)} / ${shape(vx1 / 1.4).toFixed(2)} dB)`);
  const flat = M.ventedFlat(d12, 1);
  check(flat.fb > 20 && flat.fb < 30 && flat.V / FT3 > 2 && flat.V / FT3 < 4, `ported, textbook flat (QB3): ${(flat.V / FT3).toFixed(2)} ft³ at ${flat.fb.toFixed(1)} Hz`);
}

// ---------------------------------------------------------------------------------------------------- 4th order
for (const [S, g] of [[0.7, 0], [0.7, 3], [0.6, 0]]) {
  const b = M.bp4Design(d12, 1, S, g);
  const port = { S: 0.01, S1: 0.01, len: M.lenFor(b.vf, 0.01, 0.01, b.fb) };
  const r4 = M.simulate({ drv: d12, count: 1, power: 1, type: "bp4", V: [b.vr, b.vf], ports: [port], le: false, ql: 1e9 });
  const bd = M.band(r4);
  const inb = r4.spl.filter((v, i) => r4.f[i] > bd.lo * 1.15 && r4.f[i] < bd.hi / 1.15);
  const ripple = Math.max(...inb) - Math.min(...inb);
  check(near(Math.max(...inb) - r4.ref, b.gain, S === 0.7 ? 0.35 : 1.3) && (S !== 0.7 || ripple < 1.2),
    `4th order S ${S} +${g} dB: ${(b.vr / FT3).toFixed(2)} + ${(b.vf / FT3).toFixed(2)} ft³ at ${b.fb.toFixed(1)} Hz, ${bd.lo.toFixed(0)}–${bd.hi.toFixed(0)} Hz, gain ${(Math.max(...inb) - r4.ref).toFixed(2)} dB (theory ${b.gain.toFixed(2)})`);
}

// ---------------------------------------------------------------------------------------------------- 6th order
for (const size of [10, 12, 15]) for (const series of [false, true]) {
  const d = M.driver(M.PRESETS[size]), t0 = Date.now();
  const b = M.bp6Design(d, 1, series, 30, 80);
  const P = (V, f) => ({ S: 0.01, S1: 0.01, len: M.lenFor(V, 0.01, 0.01, f) });
  const r6 = M.simulate({ drv: d, count: 1, power: 1, type: "bp6", series, V: [b.vr, b.vf], ports: [P(b.vf, b.ff), P(b.vr, b.fr)], le: false });
  const inb = r6.spl.filter((v, i) => r6.f[i] >= 30 && r6.f[i] <= 80), ripple = Math.max(...inb) - Math.min(...inb);
  check(ripple < 2, `6th order ${series ? "series" : "parallel"} ${size}″ for 30–80 Hz: ±${(ripple / 2).toFixed(2)} dB (${Date.now() - t0} ms)`);
}

// ---------------------------------------------------------------------------------------------------- the box
const P12 = M.PRESETS[12], sub = { size: P12.size, cutout: P12.cutout, depth: P12.depth, disp: P12.disp };
const base = { shape: "rect", w: 24 * IN, h: 15 * IN, d: 16 * IN, dt: 11 * IN, t: 0.75 * IN, dbl: false, brace: 0, count: 1, sub,
  port: { kind: "slot", w: 1.6 * IN, auto: true, fb: 32 }, port2: { kind: "slot", w: 1.5 * IN, auto: true, fb: 28 } };
{
  const L = M.layout({ ...base, type: "sealed" });
  const inside = (24 - 1.5) * (15 - 1.5) * (16 - 1.5) * IN ** 3;
  check(near(L.gross[0], inside, 1e-9) && near(L.net[0], inside - P12.disp, 1e-9), `sealed 24×15×16, ¾″ wood: ${(L.gross[0] / FT3).toFixed(3)} ft³ inside, ${(L.net[0] / FT3).toFixed(3)} net`);
  const cuts = Object.fromEntries(L.cut.map((c) => [c.name, c]));
  check(near(cuts.Top.b / IN, 14.5, 1e-6) && near(cuts.Sides.a / IN, 13.5, 1e-6) && cuts.Sides.n === 2, "cut list: top 24 × 14½, sides 13½ × 14½");
  const Ld = M.layout({ ...base, type: "sealed", dbl: true });
  check(near(Ld.gross[0], (24 - 1.5) * (15 - 1.5) * (16 - 2.25) * IN ** 3, 1e-9) && Ld.cut[0].n === 2, "a double front takes another ¾″ off the inside");
}
// (each with the tunings its design gives: front port, then the rear or inner one)
for (const [type, series, a, b, f1, f2, w1] of [["sealed", 0, 1.3], ["ported", 0, 1.75, 0, 32], ["bp4", 0, 1.3, 0.7, 44.6, 0, 1.2], ["bp6", 0, 2.15, 0.62, 58.8, 26.6, 1.1], ["bp6", 1, 0.77, 1.0, 46.5, 31.1, 0.8]]) {
  const B = { ...base, type, series: !!series, port: { kind: "slot", w: (w1 || 1.6) * IN, auto: true, fb: f1 }, port2: { kind: "slot", w: 0.8 * IN, auto: true, fb: f2 } };
  const t0 = Date.now(), f = M.fitBox(B, "w", a * FT3, b && b * FT3), ms = Date.now() - t0, L = M.layout(f);
  const ok = near(L.net[0], a * FT3, a * FT3 * 0.002) && (!b || near(L.net[1], b * FT3, b * FT3 * 0.002));
  const tuned = L.ports.every((p) => near(p.fb, p.fbWant, 0.01));
  const sums = L.gross.every((g, k) => near(g - L.lost[k].sub - L.lost[k].brace - L.lost[k].port, L.net[k], 1e-9));
  check(ok && tuned && sums && ms < 300, `sized ${type}${series ? " series" : ""}: ${(f.w / IN).toFixed(2)}″ wide for ${L.net.map((v) => (v / FT3).toFixed(3)).join(" + ")} ft³, ports tuned ${L.ports.map((p) => p.fb.toFixed(2)).join(" / ")} Hz (${ms} ms)`);
}
{
  // the port's room: a bigger port in the same box takes more of it, and its length still tunes it
  const L1 = M.layout({ ...base, type: "ported" }), L2 = M.layout({ ...base, type: "ported", port: { ...base.port, w: 2 * IN } });
  check(L2.lost[0].port > L1.lost[0].port && near(L2.ports[0].fb, 32, 0.05), `a bigger port takes more room (${(L1.lost[0].port / FT3).toFixed(2)} -> ${(L2.lost[0].port / FT3).toFixed(2)} ft³), still tuned to 32 Hz`);
  // an L-shaped port: down the side and across the back
  const Lb = M.layout({ ...base, w: 30 * IN, type: "ported", port: { ...base.port, w: 2 * IN } });
  const p = Lb.ports[0];
  check(p.bend && Lb.cut.some((c) => /back\)/.test(c.name)) && !M.misfits(Lb), `a long port bends along the back (${(p.len / IN).toFixed(1)}″), and fits`);
  // too big a port for the box: said, not a runaway
  const Lh = M.layout({ ...base, type: "ported", shape: "wedge", w: 36 * IN, h: 14 * IN, d: 15 * IN, dt: 9 * IN, port: { kind: "slot", w: 3 * IN, auto: true, fb: 30 } });
  check(Lh.ports[0].len < 3 && Lh.warn.some((w) => /too big for this box/.test(w)), "a port too big for its box is caught (no runaway length)");
  // a manual length: a longer port tunes lower
  const Lm1 = M.layout({ ...base, type: "ported", port: { ...base.port, auto: false, len: 20 * IN } }), Lm2 = M.layout({ ...base, type: "ported", port: { ...base.port, auto: false, len: 30 * IN } });
  check(Lm2.ports[0].fb < Lm1.ports[0].fb, `manual port lengths: 20″ tunes to ${Lm1.ports[0].fb.toFixed(1)} Hz, 30″ to ${Lm2.ports[0].fb.toFixed(1)} Hz`);
  // round ports
  const Lr = M.layout({ ...base, type: "ported", w: 30 * IN, d: 22 * IN, port: { kind: "round", dia: 4 * IN, n: 2, auto: true, fb: 33 } });
  check(Lr.ports[0].tubes.length === 2 && near(Lr.ports[0].fb, 33, 0.01) && !M.misfits(Lr), `two 4″ round ports, ${(Lr.ports[0].len / IN).toFixed(1)}″ long, fit in a 22″-deep box`);
  // a wedge: its inside by another route
  const Lw = M.layout({ ...base, type: "sealed", shape: "wedge", w: 30 * IN, h: 14 * IN, d: 16 * IN, dt: 10 * IN });
  const th = Math.atan(6 / 14), tb = 0.75 / Math.cos(th), zi = (y) => 16 - (6 * y) / 14 - tb;
  const inW = 28.5 * 12.5 * ((zi(0.75) + zi(13.25)) / 2 - 0.75) * IN ** 3;
  check(near(Lw.gross[0], inW, 1e-9) && Lw.cut.some((c) => /bevel/.test(c.note || "")), `wedge 30×14×16/10: ${(Lw.gross[0] / FT3).toFixed(3)} ft³ inside, beveled panels in the cut list`);
  // series 6th order: the inner port bends along the rear chamber's side
  const Ls = M.layout({ ...base, type: "bp6", series: true, w: 22 * IN, h: 14 * IN, d: 24 * IN, split: 0.45, port2: { kind: "slot", w: 1 * IN, auto: true, fb: 30 } });
  check(Ls.ports[1].inner && Ls.ports[1].bend && near(Ls.ports[1].fb, 30, 0.01), `series inner port: ${(Ls.ports[1].len / IN).toFixed(1)}″, bent along the rear chamber, tuned to 30 Hz`);
}

// ---------------------------------------------------------------------------------------------------- recommended shapes fit
{
  let misfit = 0, n = 0, slow = 0;
  for (const size of [8, 10, 12, 15, 18]) for (const count of [1, 2, 3, 4]) for (const type of ["sealed", "ported", "bp4", "bp6"]) {
    const P = M.PRESETS[size], d = M.driver(P), s = { size: P.size, cutout: P.cutout, depth: P.depth, disp: P.disp };
    let a, b, port = { kind: "slot", auto: true }, port2 = { kind: "slot", auto: true };
    if (type === "sealed") a = M.sealedVolume(d, count, 0.707);
    else if (type === "ported") { a = M.ventedVolumeFor(d, count, 32); port.fb = 32; }
    else if (type === "bp4") { const x = M.bp4Design(d, count, 0.7, 0); a = x.vr; b = x.vf; port.fb = x.fb; }
    else { const x = M.bp6Design(d, count, false, 30, 80); a = x.vr; b = x.vf; port.fb = x.ff; port2.fb = x.fr; }
    const B = { ...base, type, count, sub: s, port, port2 };
    // (ports at 14 in² per ft³ of their chamber, the rule of thumb)
    const hi = 13.5 * IN;
    if (type === "ported") port.w = (14 * (a / FT3) * IN * IN) / hi;
    if (type === "bp4") port.w = (14 * (b / FT3) * IN * IN) / hi;
    if (type === "bp6") { port.w = (14 * (b / FT3) * IN * IN) / hi; port2.w = (14 * (a / FT3) * IN * IN) / hi; }
    // (as the screen does: shaped; a port that still can't fit made 15% smaller, down to 10 in² per ft³, and again)
    const t0 = Date.now();
    let f = null, L = null;
    for (let k = 0; k < 7; k++) {
      f = M.shapeBox(B, "w", a, b); L = f && M.layout(f);
      if (!L || !M.misfits(L)) break;
      let shrunk = false;
      for (const p of L.ports) { const Q = p.key === "port2" ? port2 : port; if (p.S * 0.85 >= 10 * (L.net[p.k] / FT3) * IN * IN) { Q.w *= 0.85; shrunk = true; } }
      if (!shrunk) break;
    }
    const ms = Date.now() - t0;
    n++; if (ms > 4000) slow++;
    if (!L || M.misfits(L)) { misfit++; console.log(`    doesn't fit: ${size}″ ×${count} ${type}: ${L ? L.warn.join(" | ") : "no box"}`); }
  }
  check(misfit === 0 && slow === 0, `recommended shapes: ${n - misfit} of ${n} designs (8–18″, 1–4 subs, every type) fit${slow ? `, ${slow} slow` : ""}`);
}

// ---------------------------------------------------------------------------------------------------- the sub in 3D, to scale
{
  const { subParts } = await import("../js/box3d.js");
  const big = subParts({ size: 15.4 * IN, cutout: 13.86 * IN, depth: 9.8 * IN, pe: 1500, xmax: 0.022, panel: 0.75 * IN });
  const mid = subParts({ ...M.PRESETS[12], panel: 0.75 * IN }), lo = subParts({ ...M.PRESETS[12], pe: 250, panel: 0.75 * IN });
  check(near(big.dm / IN, 8.6, 0.35) && big.slugs === 3 && big.dm < 2 * big.rc && big.motor < big.depth && near(big.basket / IN, 5.5, 0.8), `a 15″ 1500 W sub: an ${(big.dm / IN).toFixed(2)}″ magnet, ${big.slugs} slugs, ${(big.motor / IN).toFixed(1)}″ motor, ${(big.basket / IN).toFixed(1)}″ basket (a real Skar VXF-15: 8.6″, triple slug, 9.8″ deep)`);
  check(lo.slugs <= mid.slugs && mid.slugs <= big.slugs && mid.dm < big.dm && lo.dm < mid.dm && lo.motor < mid.motor, `more power, a bigger motor: 12″ at 250 W ${(lo.dm / IN).toFixed(2)}″, at 600 W ${(mid.dm / IN).toFixed(2)}″`);
  const shallow = subParts({ size: 10 * IN, cutout: 9.1 * IN, depth: 3.2 * IN, pe: 1200, panel: 0.75 * IN });
  check(shallow.motor <= (shallow.depth - shallow.panel) * 0.62 + 1e-9 && shallow.dm < 2 * shallow.rc, "the motor always fits the mounting depth and passes through the cutout");
}

// ---------------------------------------------------------------------------------------------------- the textbook check
// The simulation, lossless and without the coil's inductance, against the closed-form transfer functions: sealed (2nd
// order high-pass), vented (Small's 4th order) and 4th-order bandpass. They must agree everywhere from 10 to 300 Hz.
{
  const fr = M.freqs(10, 300, 300), worst = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  const ws = 2 * Math.PI * d12.fs, at = (f) => 2 * Math.PI * f;
  // sealed
  const Vb = 1.2 * FT3, a = d12.vas / Vb, wc = ws * Math.sqrt(1 + a), qtc = d12.qts * Math.sqrt(1 + a);
  const rs = M.simulate({ drv: d12, count: 1, power: 1, type: "sealed", V: [Vb], ports: [], le: false, lossless: true }, fr);
  const gs = fr.map((f) => { const x = at(f) / wc; return 20 * Math.log10((x * x) / Math.hypot(1 - x * x, x / qtc)); });
  const es = worst(rs.spl.map((v) => v - rs.ref), gs);
  // vented (Small 1973): G = s⁴T0⁴ / (s⁴T0⁴ + a1 s³T0³ + a2 s²T0² + a3 sT0 + 1), no box losses
  const Vv = 2 * FT3, fb = 32, S = 0.012, len = M.lenFor(Vv, S, S, fb);
  const rv = M.simulate({ drv: d12, count: 1, power: 1, type: "ported", V: [Vv], ports: [{ S, S1: S, len }], le: false, lossless: true }, fr);
  const h = fb / d12.fs, al = d12.vas / Vv, T0 = 1 / Math.sqrt(ws * 2 * Math.PI * fb), a1 = 1 / (Math.sqrt(h) * d12.qts), a2 = (al + 1 + h * h) / h, a3 = Math.sqrt(h) / d12.qts;
  const gv = fr.map((f) => { const x = at(f) * T0, re = x ** 4 - a2 * x * x + 1, im = -a1 * x ** 3 + a3 * x; return 20 * Math.log10(x ** 4 / Math.hypot(re, im)); });
  const ev = worst(rv.spl.map((v) => v - rv.ref), gv);
  // 4th-order bandpass: H = s²ωb² / [(s² + s ωc/Qbp + ωc²)(s² + ωb²) + s² ωs² Vas/Vf]
  const b4 = M.bp4Design(d12, 1, 0.7, 2), wb = 2 * Math.PI * b4.fb, wc4 = ws * Math.sqrt(1 + d12.vas / b4.vr), q4 = d12.qts * Math.sqrt(1 + d12.vas / b4.vr);
  const r4 = M.simulate({ drv: d12, count: 1, power: 1, type: "bp4", V: [b4.vr, b4.vf], ports: [{ S: 0.01, S1: 0.01, len: M.lenFor(b4.vf, 0.01, 0.01, b4.fb) }], le: false, lossless: true }, fr);
  const g4 = fr.map((f) => {
    const w = at(f), Ar = wc4 * wc4 - w * w, Ai = (w * wc4) / q4, Br = wb * wb - w * w;
    const re = Ar * Br - w * w * ws * ws * (d12.vas / b4.vf), im = Ai * Br;
    return 20 * Math.log10((w * w * wb * wb) / Math.hypot(re, im));
  });
  const e4 = worst(r4.spl.map((v) => v - r4.ref), g4);
  check(es < 0.01 && ev < 0.01 && e4 < 0.01, `the simulation matches the textbook: sealed within ${es.toFixed(4)} dB, vented ${ev.toFixed(4)} dB, 4th-order bandpass ${e4.toFixed(4)} dB (10–300 Hz)`);
  // the excursion: well under the box's resonance a sealed box's cone moves as the force over the total stiffness
  const r0 = M.simulate({ drv: d12, count: 1, power: 1, type: "sealed", V: [Vb], ports: [], le: false, lossless: true }, [2]);
  const e = Math.sqrt(d12.re), k = 1 / d12.cms + (M.RHO * M.C * M.C * d12.sd * d12.sd) / Vb, x0 = (Math.SQRT2 * d12.bl * e) / d12.re / k;
  check(near(r0.x[0], x0, x0 * 0.01), `cone travel at 2 Hz in a sealed box: ${(r0.x[0] * 1000).toFixed(3)} mm, force/stiffness says ${(x0 * 1000).toFixed(3)} mm`);
}

// ---------------------------------------------------------------------------------------------------- a hallway, 20 subs
{
  const B = { ...base, type: "bp6", style: "hall", count: 4, w: 48 * IN, h: 16 * IN, d: 24 * IN, split: 0.72, port: { kind: "slot", w: 2 * IN, auto: true, fb: 55 }, port2: { kind: "slot", w: 0.9 * IN, auto: true, fb: 30 } };
  const L = M.layout(B);
  const wr = L.rooms[0].x[1] - L.rooms[0].x[0], gr = 2 * wr * L.Hi * L.Davg;
  const p1 = L.ports[0], p2 = L.ports[1];
  check(L.rooms.length === 3 && near(L.gross[0], gr, 1e-9) && near(L.rooms[2].x[1] - L.rooms[2].x[0], wr, 1e-9) && p2.copies === 2 && near(p2.S, 2 * p2.S1, 1e-12) && p1.center
    && L.subs.length === 4 && L.subs.filter((s) => s.dir[0] > 0).length === 2 && L.cut.some((c) => c.name === "Divider (baffle)" && c.n === 2) && near(p1.fb, 55, 0.01) && near(p2.fb, 30, 0.01),
    `hallway: two rear rooms (${(wr / IN).toFixed(1)}″ each, ${(L.net[0] / FT3).toFixed(2)} ft³ together), two subs facing two, a port up the middle ${(p1.len / IN).toFixed(1)}″ at 55 Hz, two rear ports ${(p2.len / IN).toFixed(1)}″ at 30 Hz`);
  const f = M.fitBox({ ...B }, "w", 3 * FT3, 1.2 * FT3), Lf = f && M.layout(f);
  check(!!Lf && near(Lf.net[0], 3 * FT3, 0.01 * FT3) && near(Lf.net[1], 1.2 * FT3, 0.01 * FT3), `hallway sized to 3 + 1.2 ft³: ${Lf && (Lf.W / IN).toFixed(1)}″ wide`);
  // 20 subs on a front
  const d10 = M.driver(M.PRESETS[10]), P10 = M.PRESETS[10], s10 = { size: P10.size, cutout: P10.cutout, depth: P10.depth, disp: P10.disp };
  const V20 = M.ventedVolumeFor(d10, 20, 32);
  const B20 = { ...base, type: "ported", count: 20, sub: s10, port: { kind: "slot", w: (14 * (V20 / FT3) * IN * IN) / (40 * IN), auto: true, fb: 32 } };
  const t0 = Date.now(), f20 = M.shapeBox(B20, "w", V20), ms = Date.now() - t0, L20 = f20 && M.layout(f20);
  check(!!L20 && L20.subs.length === 20 && !M.misfits(L20) && near(L20.net[0], V20, V20 * 0.002) && ms < 6000, `20 10″ subs, ported: a ${L20 && [L20.W, L20.H, L20.D].map((v) => (v / IN).toFixed(0)).join("×")}″ wall, ${(V20 / FT3).toFixed(1)} ft³, everything fits (${ms} ms)`);
  // the space you have
  const fl = M.shapeBox({ ...base, type: "ported", port: { kind: "slot", w: 1.6 * IN, auto: true, fb: 32 } }, "w", 1.75 * FT3, undefined, { h: 14 * IN, d: 16 * IN });
  check(!!fl && fl.h <= 14 * IN + 1e-6 && fl.d <= 16 * IN + 1e-6, `kept inside the space given (14″ tall, 16″ deep): ${(fl.w / IN).toFixed(1)}×${(fl.h / IN).toFixed(0)}×${(fl.d / IN).toFixed(0)}″`);
}

// ---------------------------------------------------------------------------------------------------- spacing, no sub in a port, bracing, rounded bends
{
  // frames at least the gap apart (and never overlapping), on the front and on dividers
  const minGap = (L) => { let g = Infinity; const s = L.subs; for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if (s[i].dir.join() === s[j].dir.join()) g = Math.min(g, Math.hypot(s[i].at[0] - s[j].at[0], s[i].at[1] - s[j].at[1], s[i].at[2] - s[j].at[2]) - s[i].size); return g; };
  const B4 = { ...base, type: "ported", count: 4, gap: 2 * IN, w: 60 * IN, h: 30 * IN, d: 20 * IN, port: { kind: "slot", w: 2 * IN, auto: true, fb: 32 } };
  const L4 = M.layout(B4), Lb = M.layout({ ...B4, type: "bp6", style: "hall", w: 70 * IN, h: 42 * IN, split: 0.6, port: { kind: "slot", w: 2 * IN, auto: true, fb: 55 }, port2: { kind: "slot", w: 1 * IN, auto: true, fb: 28 } });
  check(minGap(L4) >= 2 * IN - 1e-6 && minGap(Lb) >= 2 * IN - 1e-6 && ![...L4.warn, ...Lb.warn].some((w) => /fit|runs into|deeper/.test(w)), `subs spaced by the gap asked for (2″): ${(minGap(L4) / IN).toFixed(2)}″ on a front, ${(minGap(Lb) / IN).toFixed(2)}″ on hallway dividers, frame to frame`);
  // no sub may run into a port: for every shape the designer makes (4 types and styles, 1–10 subs), none does
  let crash = 0, n = 0;
  const P15 = M.PRESETS[15], s15 = { size: P15.size, cutout: P15.cutout, depth: P15.depth, disp: P15.disp, pe: 1500 };
  for (const [type, series, style] of [["ported", 0], ["bp4", 0], ["bp6", 0], ["bp6", 1], ["bp6", 0, "hall"]]) for (const count of [1, 3, 6, 10]) {
    const d15 = M.driver(P15), b6 = M.bp6Design(d15, count, !!series, 30, 80), b4 = M.bp4At(d15, count, 0.7, 50);
    const t1 = type === "ported" ? M.ventedVolumeFor(d15, count, 32) : type === "bp4" ? b4.vr : b6.vr, t2 = type === "bp4" ? b4.vf : b6.vf;
    const B = { ...base, type, series: !!series, style, count, sub: s15, braceMode: "std", power: 1500 * count,
      port: { kind: "slot", w: 1.5 * IN, auto: true, fb: type === "ported" ? 32 : type === "bp4" ? b4.fb : b6.ff }, port2: { kind: "slot", w: 1.2 * IN, auto: true, fb: b6.fr } };
    const f = M.shapeBox(B, "w", t1, t2), L = f && M.layout(f);
    n++; if (L && L.warn.some((w) => /runs into/.test(w))) crash++;
  }
  check(crash === 0, `no sub runs into a port in any of ${n} shaped boxes (ported, 4th, 6th, series, hallway; 1–10 subs)`);
  // bracing: where a panel spans more than about 16× the wood's thickness, dowels; none on a small box
  const big = M.layout({ ...base, type: "sealed", w: 40 * IN, h: 20 * IN, d: 20 * IN, braceMode: "std", power: 1000 }), small = M.layout({ ...base, type: "sealed", w: 14 * IN, h: 14 * IN, d: 13 * IN, braceMode: "std", power: 1000 });
  const off = M.layout({ ...base, type: "sealed", w: 40 * IN, h: 20 * IN, d: 20 * IN, braceMode: "off", power: 1000 });
  check(big.bracing.count > 0 && small.bracing.count === 0 && big.net[0] < off.net[0] && big.cut.some((c) => /Dowel/.test(c.name)) && big.parts.filter((p) => p.kind === "dowel").length === big.bracing.count,
    `bracing: a 40×20×20″ box gets ${big.bracing.count} dowels (their ${((off.net[0] - big.net[0]) / FT3 * 1728).toFixed(0)} in³ taken off the volume), a 14″ cube none (spans under ${(big.bracing.Lmax / IN).toFixed(1)}″)`);
  // rounded bends: a strip in each bend's corner, and the port made a little longer so it still tunes to 32 Hz
  const Lr = M.layout({ ...base, type: "ported", w: 30 * IN, round: true, port: { kind: "slot", w: 2 * IN, auto: true, fb: 32 } });
  const Ls = M.layout({ ...base, type: "ported", w: 30 * IN, round: false, port: { kind: "slot", w: 2 * IN, auto: true, fb: 32 } });
  check(Lr.ports[0].bends >= 1 && Lr.parts.filter((p) => p.name === "fillet").length === Lr.ports[0].bends && near(Lr.ports[0].fb, 32, 0.01) && Lr.ports[0].len > Ls.ports[0].len,
    `rounded bends: ${Lr.ports[0].bends} strip(s), the port ${((Lr.ports[0].len - Ls.ports[0].len) / IN).toFixed(2)}″ longer to stay at 32 Hz`);
}

// ---------------------------------------------------------------------------------------------------- the list of real subs
{
  const { SUBS, subFrom, subName } = await import("../js/subs.js");
  let odd = [];
  for (const s of SUBS) {
    const { drv } = subFrom(s.row), d = M.driver(drv), g = (d.mms * 1000) / (drv.sd * 1e4), v = M.ventedVolumeFor(d, 1, 32) / FT3;
    if (!(g > 0.08 && g < 2.5) || d.guessedQms || !(v > 0.15 && v < 15)) odd.push(subName(s));
  }
  const brands = new Set(SUBS.map((s) => s.brand));
  check(SUBS.length >= 280 && SUBS.filter((s) => s.full).length >= 160 && brands.size >= 15 && SUBS.filter((s) => s.brand === "Skar Audio").length >= 15 && !odd.length,
    `${SUBS.length} real subs (${SUBS.filter((s) => s.full).length} with full specs), ${brands.size} brands, each a believable sub with a sensible box${odd.length ? ": odd: " + odd.join(", ") : ""}`);
}

// ---------------------------------------------------------------------------------------------------- wiring
const w2 = M.wiring(2, true, 4).map((o) => o.ohms), w4 = M.wiring(4, true, 2).map((o) => o.ohms), w1 = M.wiring(1, false, 4).map((o) => o.ohms);
check(w2.join() === "1,4,16" && w4.join() === "0.25,1,4,16" && w1.join() === "4", `wiring: 2 DVC 4 Ω -> ${w2.join("/")} Ω; 4 DVC 2 Ω -> ${w4.join("/")} Ω; 1 SVC 4 Ω -> ${w1} Ω`);
const w20 = M.wiring(20, true, 4), w6 = M.wiring(6, false, 4).map((o) => o.ohms);
check(w20.length >= 6 && w20.every((o, i) => !i || o.ohms > w20[i - 1].ohms) && w6.join() === "0.667,2.667,6,24".split(",").map(Number).map((v, i) => [4 / 6, 4 * 4 / 6 / 1, 6, 24][i] && v).join() || (w6.includes(4 / 6) && w6.includes(6) && w6.includes(24)),
  `wiring 20 DVC 4 Ω subs: ${w20.map((o) => +o.ohms.toFixed(2)).join(", ")} Ω; 6 SVC 4 Ω: ${w6.map((v) => +v.toFixed(2)).join(", ")} Ω`);


// ---------------------------------------------------------------------------------------------------- the baffle, in layers
{
  // sealed/ported: the layers are the front, where the sub mounts
  const L3 = M.layout({ ...base, type: "sealed", layers: 3 });
  const fronts = L3.parts.filter((q) => q.name === "front").length, cf = L3.cut.find((c) => c.name === "Front (baffle)");
  check(near(L3.gross[0], (24 - 1.5) * (15 - 1.5) * (16 - 3 * 0.75 - 0.75) * IN ** 3, 1e-9) && near(L3.subs[0].panel, 2.25 * IN, 1e-9) && fronts === 3 && cf.n === 3 && M.baffleLayers({ dbl: true }) === 2,
    `a 3-layer baffle on a sealed box: the front 2.25″ thick (3 pieces cut, 3 drawn), the sub in it, ${(L3.gross[0] / FT3).toFixed(3)} ft³ inside; an old double front is 2 layers`);
  // bandpass: the layers are the divider(s) the subs sit on; the front is one layer
  const B4 = { ...base, type: "bp4", layers: 2, w: 30 * IN, split: 0.5, port: { kind: "slot", w: 2 * IN, auto: true, fb: 45 } };
  const L4 = M.layout(B4), L41 = M.layout({ ...B4, layers: 1 });
  const ok4 = near(L4.tf, 0.75 * IN, 1e-9) && near(L4.td, 1.5 * IN, 1e-9) && near(L4.rooms[1].x[0] - L4.rooms[0].x[1], 1.5 * IN, 1e-9) && L4.subs.every((s) => near(s.panel, 1.5 * IN, 1e-9))
    && near(L4.subs[0].at[0], L4.rooms[1].x[0], 1e-9) && L4.cut.find((c) => c.name === "Divider (baffle)").n === 2 && L4.cut.find((c) => c.name === "Front").n === 1
    && near(L41.gross[0] + L41.gross[1] - L4.gross[0] - L4.gross[1], 0.75 * IN * L4.Hi * L4.Davg, 1e-9);
  check(ok4, `4th order, a 2-layer baffle: the divider 1.5″ (the subs on its face), the front ¾″, ${((L41.gross[0] + L41.gross[1] - L4.gross[0] - L4.gross[1]) / IN ** 3).toFixed(0)} in³ less air`);
  // a hallway: both dividers; the width solved for the volumes with them thicker
  const BH = { ...base, type: "bp6", style: "hall", count: 4, layers: 3, h: 16 * IN, d: 24 * IN, port: { kind: "slot", w: 2 * IN, auto: true, fb: 55 }, port2: { kind: "slot", w: 1 * IN, auto: true, fb: 30 } };
  const fH = M.fitBox(BH, "w", 3 * FT3, 1.2 * FT3), LH = M.layout(fH);
  const gaps = [LH.rooms[1].x[0] - LH.rooms[0].x[1], LH.rooms[2].x[0] - LH.rooms[1].x[1]];
  check(gaps.every((g) => near(g, 2.25 * IN, 1e-9)) && near(LH.net[0], 3 * FT3, 3 * FT3 * 0.003) && near(LH.net[1], 1.2 * FT3, 1.2 * FT3 * 0.003) && LH.parts.filter((q) => q.name === "divider").length === 6 && !LH.warn.some((w) => /runs into/.test(w)),
    `hallway, 3-layer dividers (2.25″ each, 6 pieces): sized to ${(LH.net[0] / FT3).toFixed(2)} + ${(LH.net[1] / FT3).toFixed(2)} ft³, ${(LH.W / IN).toFixed(1)}″ wide`);
  // 6th order series: the inner port starts through the thicker divider
  const BS = { ...base, type: "bp6", series: true, layers: 4, w: 40 * IN, h: 16 * IN, d: 20 * IN, port: { kind: "slot", w: 2 * IN, auto: true, fb: 50 }, port2: { kind: "slot", w: 1.2 * IN, auto: true, fb: 30 } };
  const LS = M.layout(BS), inner = LS.ports.find((p) => p.inner);
  check(near(inner.through, 3 * IN, 1e-9) && inner.len >= 3 * IN && near(inner.fb, 30, 0.05), `series 6th order, 4 layers: the inner port goes through the 3″ divider, ${(inner.len / IN).toFixed(1)}″ long at ${inner.fb.toFixed(1)} Hz`);
  // shaped with thick baffles, nothing collides
  let bad = 0, n = 0;
  for (const [type, style] of [["ported"], ["bp4"], ["bp6"], ["bp6", "hall"]]) for (const layers of [2, 4, 6]) {
    const d15 = M.driver(M.PRESETS[15]), b6 = M.bp6Design(d15, 4, false, 30, 80), b4 = M.bp4At(d15, 4, 0.7, 50);
    const t1 = type === "ported" ? M.ventedVolumeFor(d15, 4, 32) : type === "bp4" ? b4.vr : b6.vr, t2 = type === "bp4" ? b4.vf : b6.vf;
    const B = { ...base, type, style, count: 4, layers, sub: { size: 15 * IN, cutout: 13.9 * IN, depth: 7.6 * IN, disp: 0.17 * FT3, pe: 1500 },
      port: { kind: "slot", w: 1.5 * IN, auto: true, fb: type === "ported" ? 32 : type === "bp4" ? b4.fb : b6.ff }, port2: { kind: "slot", w: 1.2 * IN, auto: true, fb: b6.fr } };
    const f = M.shapeBox(B, "w", t1, t2), L = f && M.layout(f); n++;
    if (!L || M.misfits(L)) bad++;
  }
  check(bad === 0, `${n} shaped boxes with 2, 4 and 6-layer baffles (ported, 4th, 6th, hallway; 4 15″ subs): everything fits, nothing collides`);
}
// ---------------------------------------------------------------------------------------------------- square subs
{
  const { SUBS, subFrom } = await import("../js/subs.js");
  const l7 = SUBS.find((s) => /L7S 12/.test(s.model)), { drv } = subFrom(l7.row);
  const sq = { size: drv.size, cutout: drv.cutout, depth: drv.depth, disp: drv.disp, pe: drv.pe, xmax: drv.xmax, shape: drv.shape };
  const L = M.layout({ ...base, type: "sealed", sub: sq });
  const round = SUBS.filter((s) => !s.sq).every((s) => subFrom(s.row).drv.shape === "round");
  check(drv.shape === "sq" && L.subs[0].sq && round && SUBS.filter((s) => s.sq).length >= 10, `square subs: ${SUBS.filter((s) => s.sq).length} (Kicker L7s), the L7S 12's cutout an ${(drv.cutout / IN).toFixed(2)}″ square; the rest round`);
}
// ---------------------------------------------------------------------------------------------------- the quick builds
{
  const { SUBS, subFrom } = await import("../js/subs.js");
  const rows = [];
  let worst = 0, least = 9;
  for (const name of ["VXF-15", "NS v.6 18", "Punch P2D2-10", "Strato 12", "9921c", "Z v.6 15", "CompR 12 (48CWR124)"]) {
    const s = SUBS.find((x) => x.model === name), d = M.driver(subFrom(s.row).drv);
    for (const goal of ["daily", "deep", "loud", "windy", "spl"]) { const r = M.presetPorted(d, 1, d.pe, goal); worst = Math.max(worst, r.xr); least = Math.min(least, r.xr); rows.push(`${name} ${goal} ${(r.V / FT3).toFixed(1)} ft³ @ ${r.fb} Hz ${(r.xr * 100).toFixed(0)}%`); }
    for (const [q, mx] of [[0.85, 1.1], [0.707, 0.9]]) worst = Math.max(worst, M.presetSealed(d, 1, d.pe, q, mx).xr);
  }
  console.log("quick builds:", rows.slice(0, 5).join(" | "));
  check(worst <= 1.02 && least > 0.2, `quick builds for 7 well-known subs at their rated power: the cone never past Xmax (2% for rounding) (the most ${(worst * 100).toFixed(0)}%), and using it (the least ${(least * 100).toFixed(0)}%)`);
  const d = M.driver(subFrom(SUBS.find((x) => x.model === "VXF-15").row).drv);
  const spl = M.presetPorted(d, 1, d.pe, "spl"), deep = M.presetPorted(d, 1, d.pe, "deep"), windy = M.presetPorted(d, 1, d.pe, "windy");
  check(spl.fb > deep.fb + 10 && windy.rule.lo >= 20 && windy.V > M.presetPorted(d, 1, d.pe, "loud").V, `each its own kind: SPL tuned high (${spl.fb} Hz), Deep low (${deep.fb} Hz), Windy a big box with a huge port (${windy.rule.lo.toFixed(0)}+ in² per ft³)`);
}
// ---------------------------------------------------------------------------------------------------- where the port opens
{
  // every place a ported box's port can open, slot and round, 1 to 4 subs: shaped, it fits and nothing collides; the
  // opening is cut in the panel it opens out of; the tuning is the one asked for
  const d12p = M.driver(M.PRESETS[12]), sub12 = { size: 12.5 * IN, cutout: 11.1 * IN, depth: 6.5 * IN, disp: 0.1 * FT3, pe: 800 };
  let n = 0; const bad = [];
  for (const kind of ["slot", "round"]) for (const [at, pos] of [["front", "left"], ["front", "middle"], ["front", "right"], ["back", "left"], ["back", "middle"], ["back", "right"], ["top", "left"], ["top", "middle"], ["top", "right"], ["side", "left"], ["side", "right"]]) for (const count of [1, 2, 4]) {
    const B = { ...base, type: "ported", count, layers: 2, sub: sub12, port: { kind, w: 2 * IN, dia: 4 * IN, n: 2, auto: true, fb: 34, at, pos } };
    const f = M.shapeBox(B, "w", M.ventedVolumeFor(d12p, count, 34)), L = f && M.layout(f); n++;
    const p = L && L.ports[0], face = at === "side" ? pos : at;
    // (the panel it opens out of has less wood than it would with no opening: the opening's cut in it)
    const vol = (LL) => LL.parts.filter((q) => q.group === "wall" && q.name === face).reduce((s, q) => s + (Math.max(...q.c.map((c) => c[0])) - Math.min(...q.c.map((c) => c[0]))) * (Math.max(...q.c.map((c) => c[1])) - Math.min(...q.c.map((c) => c[1]))) * (Math.max(...q.c.map((c) => c[2])) - Math.min(...q.c.map((c) => c[2]))), 0);
    const cutIn = L && (kind === "round" ? p.tubes.length === 2 && p.tubes.every((tb) => tb.through > 0) : vol(L) < vol(M.layout({ ...f, port: { ...f.port, at: face === "front" ? "back" : "front" } })) - 1e-6);
    // (round tubes run straight: a long one can't fit in any box this size, wherever it opens; slots fold to fit)
    const ok = L && (kind === "round" || !M.misfits(L)) && p.face === face && Math.abs(p.fb - 34) < 0.2 && cutIn;
    if (!ok) bad.push(`${kind} ${at} ${pos} ${count}: ${L ? L.warn.join(" / ").slice(0, 120) : "no shape"}`);
  }
  check(!bad.length, `${n} ported boxes with the port out of the front, back, top or side (left, middle, right; slot and round; 1 to 4 subs): each fits, tuned right, cut through the right panel${bad.length ? " | " + bad.join(" | ") : ""}`);
  const wedge = M.layout({ ...base, type: "ported", shape: "wedge", port: { kind: "slot", w: 2 * IN, auto: true, fb: 34, at: "back", pos: "left" } });
  check(wedge.ports[0].face === "front" && /wedge/.test(wedge.warn.join()), "a wedge's port opens out of the front (said so)");
}
// ---------------------------------------------------------------------------------------------------- where it goes
{
  // blow-thru (a truck): the baffle's outer layer a flange 1.5" bigger all round; the cab wall's holes in the cut list,
  // one per sub (a little bigger than the cutout) and the port's opening, placed from the middle of the front
  const sub12 = { size: 12.5 * IN, cutout: 11.1 * IN, depth: 6.5 * IN, disp: 0.1 * FT3, pe: 800 };
  const B = { ...base, type: "ported", fit: "blow", count: 2, layers: 2, w: 40 * IN, h: 16 * IN, d: 20 * IN, sub: sub12, port: { kind: "slot", w: 2.5 * IN, auto: true, fb: 33 } };
  const L = M.layout(B), plain = M.layout({ ...B, fit: "any" });
  const fl = L.cut.find((c) => /flange layer/.test(c.name)), inner = L.cut.find((c) => /inside the flange/.test(c.name));
  const holes = L.cut.find((c) => /Cab wall: a hole/.test(c.name)), port = L.cut.find((c) => /Cab wall: the port/.test(c.name));
  const flangeParts = L.parts.filter((q) => q.name === "front").length - plain.parts.filter((q) => q.name === "front").length;
  console.log("blow-thru:", JSON.stringify({ flange: fl && [(fl.a / IN).toFixed(1), (fl.b / IN).toFixed(1)], inner: inner && inner.n, holes: holes && [holes.n, (holes.a / IN).toFixed(2), holes.note], port: port && port.note, flangeParts }));
  check(fl && Math.abs(fl.a - (L.W + 3 * IN)) < 1e-6 && Math.abs(fl.b - (L.H + 3 * IN)) < 1e-6 && inner && inner.n === 1 && flangeParts === 4, "blow-thru: the baffle's outer layer is a flange 1.5\" bigger all round (in the 3D and the cut list)");
  check(holes && holes.n === 2 && Math.abs(holes.a - 11.6 * IN) < 1e-6 && /left/.test(holes.note) && port && /centre/.test(port.note), "blow-thru: the cab wall's holes (each sub, the port) with where to cut them");
  check(Math.abs(L.net[0] - plain.net[0]) < 1e-9 && Math.abs(L.ports[0].fb - plain.ports[0].fb) < 1e-9, "blow-thru: the same box inside (volume and tuning unchanged)");
  const seat = M.layout({ ...B, fit: "seat" });
  check(!seat.cab.length && !seat.cut.some((c) => /flange|Cab wall/.test(c.name)), "under a seat: no flange or cab holes");
}
// ---------------------------------------------------------------------------------------------------- 2.34: custom port, inverted, planks, port braces
{
  const sub12 = { size: 12.5 * IN, cutout: 11.1 * IN, depth: 6.5 * IN, disp: 0.12 * FT3, pe: 1000, xmax: 0.02 };
  const d12p = M.driver(M.PRESETS[12]), V = M.ventedVolumeFor(d12p, 2, 32);
  const B0 = { ...base, type: "ported", count: 2, layers: 2, braceMode: "std", power: 2000, sub: sub12, port: { kind: "slot", w: 2.5 * IN, auto: true, fb: 32 } };
  // a port put anywhere across: shaped, it fits; its middle where it was put (within the room it needs)
  let bad = [];
  for (const at of ["front", "back", "top", "side"]) for (const off of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const f = M.shapeBox({ ...B0, port: { ...B0.port, at, pos: "custom", off } }, "w", V), L = f && M.layout(f);
    if (!L || M.misfits(L)) bad.push(`${at} ${off}: ${L ? L.warn.join(" / ").slice(0, 100) : "no shape"}`);
  }
  check(!bad.length, `a port put anywhere (front, back, top, side; 10% to 90% across): each shaped box fits, nothing collides${bad.length ? " | " + bad.join(" | ") : ""}`);
  const La = M.layout({ ...B0, w: 44 * IN, port: { ...B0.port, pos: "custom", off: 0.2 } }), Lb = M.layout({ ...B0, w: 44 * IN, port: { ...B0.port, pos: "custom", off: 0.8 } });
  const openX = (L) => { const o = L.parts.filter((q) => q.name === "air")[0].c; return (Math.min(...o.map((c) => c[0])) + Math.max(...o.map((c) => c[0]))) / 2 / L.W; };
  check(openX(La) < 0.35 && openX(Lb) > 0.65, `the port goes where it's put (20%: ${(openX(La) * 100).toFixed(0)}% across, 80%: ${(openX(Lb) * 100).toFixed(0)}%)`);
  // inverted: the motor outside (the box keeps its volume), the cone's room inside
  const S0 = { ...B0, type: "sealed", w: 30 * IN }, Ln = M.layout(S0), Li = M.layout({ ...S0, sub: { ...sub12, inv: true } });
  check(Math.abs(Li.net[0] - Ln.net[0] - 2 * sub12.disp) < 2e-4 && Li.subs.every((x) => x.inv), `inverted: the subs' bodies outside the box (${((Li.net[0] - Ln.net[0]) / FT3).toFixed(2)} ft³ more inside)`);
  const deepSub = M.layout({ ...S0, d: 7 * IN, sub: { ...sub12, depth: 9 * IN, inv: true } }), deepNormal = M.layout({ ...S0, d: 7 * IN, sub: { ...sub12, depth: 9 * IN } });
  check(!/The sub is deeper/.test(deepSub.warn.join()) && /The sub is deeper/.test(deepNormal.warn.join()), "inverted: a sub deeper than the box fits (its motor's outside); mounted normally it wouldn't");
  const tooShallow = M.layout({ ...S0, d: 3.5 * IN, sub: { ...sub12, inv: true } });
  check(/cone needs/.test(tooShallow.warn.join()), "inverted: too shallow for the cone to move: said so");
  // planks instead of dowels: the same places, cut as strips
  const Lp = M.layout({ ...S0, braceKind: "plank" });
  const nd = Ln.parts.filter((q) => q.kind === "dowel").length, np = Lp.parts.filter((q) => q.name === "plank").length;
  check(np === nd && np > 0 && Lp.cut.some((c) => /Brace plank/.test(c.name)) && !Lp.cut.some((c) => /Dowel/.test(c.name)), `planks instead of dowels: ${np} planks where the ${nd} dowels were, in the cut list`);
  // port braces: behind the port wall (the box's side), never in the port's air, off when asked
  const longP = M.layout(M.shapeBox(B0, "w", V));
  const pb = longP.parts.filter((q) => q.name === "portbrace");
  const airs = longP.parts.filter((q) => q.group === "air").map((q) => [[0, 1, 2].map((k) => Math.min(...q.c.map((c) => c[k]))), [0, 1, 2].map((k) => Math.max(...q.c.map((c) => c[k])))]);
  const inside = pb.some((q) => { const lo = [0, 1, 2].map((k) => Math.min(...q.c.map((c) => c[k]))), hi = [0, 1, 2].map((k) => Math.max(...q.c.map((c) => c[k]))); return airs.some(([al, ah]) => [0, 1, 2].every((k) => Math.min(hi[k], ah[k]) - Math.max(lo[k], al[k]) > 1e-4)); });
  const off = M.layout({ ...M.shapeBox(B0, "w", V), portBrace: false });
  console.log(`port braces: ${pb.length} on a ${(longP.ports[0].len / IN).toFixed(1)}″ port (${longP.ports[0].bend ? "bent" : "straight"}); in the slot: ${inside}`);
  const walls = longP.parts.filter((q) => q.name === "port" && q.group === "inner").length;
  const runs = pb.every((q) => { const e = [0, 1, 2].map((k) => Math.max(...q.c.map((c) => c[k])) - Math.min(...q.c.map((c) => c[k]))); return Math.max(...e) >= 3 * IN && Math.min(...e) <= longP.t + 1e-6; });
  const midway = pb.every((q) => { const ys = q.c.map((c) => c[1]); const m = (Math.min(...ys) + Math.max(...ys)) / 2; return m > longP.H * 0.15 && m < longP.H * 0.85; });
  const p0 = longP.ports[0];
  check(pb.length >= 1 && pb.length <= walls && !inside && runs && midway && longP.cut.some((c) => c.name === "Port brace") && !off.parts.some((q) => q.name === "portbrace"), `the port brace: a strip behind each long port wall (never in the port), the whole length (${pb.length} piece${pb.length === 1 ? "" : "s"} for ${walls} wall${walls === 1 ? "" : "s"}); off when switched off`);
  check(Math.abs(p0.S1 - p0.sw * p0.span) < 1e-9 && Math.abs(off.ports[0].S1 - off.ports[0].sw * off.ports[0].span) < 1e-9, "braced or not, the port keeps its whole area (nothing in it)");
  check(Math.abs(longP.ports[0].fb - 32) < 0.2, "the braced port still tunes where it should");
}
// ---------------------------------------------------------------------------------------------------- Dreamsicle
{
  const { SUBS, subFrom } = await import("../js/subs.js");
  const d = SUBS.filter((s) => s.brand === "DTX");
  const r = subFrom(d.find((s) => /15/.test(s.model)).row);
  check(d.length === 6 && Math.abs(r.drv.cutout / IN - 14.125) < 1e-9 && Math.abs(r.drv.depth / IN - 12) < 1e-9 && r.drv.pe === 3000 && r.est.includes("fs"), "DTX Dreamsicle V2 12/15/18 (D1, D2): the listed cutout, depth and power; the rest typical, and said so");
}
// ---------------------------------------------------------------------------------------------------- subs never in the port
{
  const { SUBS, subFrom } = await import("../js/subs.js");
  const { subParts } = await import("../js/box3d.js");
  const bb = (c) => [[0, 1, 2].map((k) => Math.min(...c.map((q) => q[k]))), [0, 1, 2].map((k) => Math.max(...c.map((q) => q[k])))];
  let n = 0, hits = [], unflagged = [], bigStrip = 0;
  for (const nm of ["InHuman 18", "VXF-15", "X v.3 12", "CompR 8"]) {
    const row = SUBS.find((s) => s.model.startsWith(nm)), { drv } = subFrom(row.row);
    const sub = { size: drv.size, cutout: drv.cutout, depth: drv.depth, disp: drv.disp, pe: drv.pe, xmax: drv.xmax, shape: drv.shape };
    const d = M.driver({ ...drv });
    for (const count of [1, 2, 4]) for (const goal of ["daily", "spl", "windy"]) for (const [at, pos] of [["front", "left"], ["front", "middle"], ["front", "custom"], ["back", "left"], ["top", "right"]]) {
      const pr = M.presetPorted(d, count, drv.pe * count, goal), area = ((pr.rule.lo + pr.rule.hi) / 2) * (pr.V / M.FT3) * IN * IN;
      const B = { type: "ported", shape: "rect", w: 30 * IN, h: 20 * IN, d: 24 * IN, t: 0.75 * IN, layers: 2, count, sub, braceMode: "std", power: drv.pe * count, round: true,
        port: { kind: "slot", w: Math.max(0.5 * IN, area / (18 * IN)), auto: true, fb: pr.fb, at, pos, off: 0.35 } };
      const f = M.shapeBox(B, "w", pr.V); if (!f) continue; n++;
      const L = M.layout(f);
      const solids = L.parts.filter((q) => (q.group === "air" || q.name === "port" || q.name === "fillet" || q.name === "portbrace") && (q.c || q.p)).map((q) => bb(q.c || q.p.flatMap((v) => [v, v.map((x, k) => x + q.ext[k])])));
      let hit = false;
      for (const s of L.subs) {
        const P = subParts({ size: s.size, cutout: s.cutout, depth: s.depth, pe: s.pe, xmax: s.xmax, panel: s.panel });
        for (const [h0, h1, r] of [[0.002, 0.009, P.rf], [-P.panel, -P.basket, P.rc * 0.97], [-P.basket, -s.depth, P.dm / 2]])
          for (let i = 0; i <= 5 && !hit; i++) for (let k = 0; k < 12 && !hit; k++) for (const rr of [r, r * 0.6, 0]) {
            const ph = (k / 12) * 2 * Math.PI, pt = [s.at[0] + Math.cos(ph) * rr, s.at[1] + Math.sin(ph) * rr, s.at[2] - (h0 + ((h1 - h0) * i) / 5)];
            if (solids.some(([lo, hi]) => pt.every((v, j) => v > lo[j] + 1e-4 && v < hi[j] - 1e-4))) { hit = true; break; }
          }
      }
      if (hit) hits.push(`${nm} x${count} ${goal} ${at}/${pos}`);
      if (hit && !M.misfits(L)) unflagged.push(`${nm} x${count} ${goal} ${at}/${pos}`);
      // (the bend strips: just filling the corner, never more than 1 1/2" a leg)
      for (const q of L.parts.filter((q) => q.name === "fillet")) { const [a, b] = q.p; bigStrip = Math.max(bigStrip, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); }
    }
  }
  console.log(`subs vs port: ${n} shaped boxes, a sub in the port: ${hits.length ? hits.slice(0, 5).join("; ") : "none"}; biggest bend strip leg ${(bigStrip / IN).toFixed(2)}″`);
  check(n > 150 && hits.length === 0 && unflagged.length === 0, "every shaped box (4 subs, 1 to 4 of them, 5 port places, custom at 35%): no sub's frame, basket or motor anywhere in the port");
  check(bigStrip > 0 && bigStrip <= 1.5 * IN + 1e-6, "the 45° bend strips are small: just filling the corners (at most 1 1/2\" a leg)");
  // real size: an 18" sub's frame about 18 1/2" across, its motor no wider than real slugs
  const inh = subFrom(SUBS.find((s) => s.model === "InHuman 18").row).drv, Pi = subParts(inh);
  check(Math.abs(2 * Pi.rf / IN - 18.5) < 0.6 && Pi.dm <= 12.6 * IN + 1e-9 && Math.abs(M.frameOf(inh) - 2 * Pi.rf) < 1e-12, `subs at real size: an InHuman 18's frame ${(2 * Pi.rf / IN).toFixed(1)}″ across, its motor ${(Pi.dm / IN).toFixed(1)}″; the box math uses the same`);
}
// ---------------------------------------------------------------------------------------------------- bandpass ports anywhere
{
  let bad = [], n = 0, placed = true; const seen = {};
  for (const size of [10, 12, 15]) for (const count of [1, 2]) for (const type of ["bp4", "bp6"]) for (const off of [0.2, 0.5, 0.8]) {
    const P = M.PRESETS[size], d = M.driver(P), s = { size: P.size, cutout: P.cutout, depth: P.depth, disp: P.disp };
    let a, b, port = { kind: "slot", auto: true, bpos: "custom", boff: off }, port2 = { kind: "slot", auto: true, bpos: "custom", boff: off };
    if (type === "bp4") { const x = M.bp4Design(d, count, 0.7, 0); a = x.vr; b = x.vf; port.fb = x.fb; port.w = (12 * (b / FT3) * IN * IN) / (13.5 * IN); }
    else { const x = M.bp6Design(d, count, false, 30, 80); a = x.vr; b = x.vf; port.fb = x.ff; port2.fb = x.fr; port.w = (12 * (b / FT3) * IN * IN) / (13.5 * IN); port2.w = (12 * (a / FT3) * IN * IN) / (13.5 * IN); }
    const f = M.shapeBox({ ...base, type, count, sub: s, port, port2 }, "w", a, b); if (!f) { bad.push(`${size} x${count} ${type} ${off}: no box`); continue; }
    const L = M.layout(f); n++;
    if (M.subMisfits(L)) bad.push(`${size} x${count} ${type} ${off}: ${L.warn.join(" | ").slice(0, 160)}`);
    // (its opening, in the front: inside its chamber, and further across the further it's put)
    for (const p of L.ports) {
      if (!p.F || p.F.custom !== off) { placed = false; continue; }
      const [r0, r1] = p.inst[0].room.x;
      const open = L.parts.filter((q) => q.group === "air" && q.c && Math.min(...q.c.map((c) => c[2])) < 1e-6).map((q) => (Math.min(...q.c.map((c) => c[0])) + Math.max(...q.c.map((c) => c[0]))) / 2).filter((x) => x > r0 - 1e-6 && x < r1 + 1e-6);
      if (!open.length) { placed = false; continue; }
      const k = `${size}|${count}|${type}|${p.key}`;
      seen[k] = seen[k] || []; seen[k].push({ off, x: open[0], rel: (open[0] - r0) / (r1 - r0), free: p.F.u[1] - p.F.u[0] - (2 * p.sw + 3 * L.t) });
    }
    if (Math.abs(L.ports[0].fb - port.fb) > 0.3) bad.push(`${size} x${count} ${type} ${off}: tuned to ${L.ports[0].fb.toFixed(1)} not ${port.fb.toFixed(1)}`);
  }
  // (further across the further it's put, where the chamber has room to move it)
  let moves = 0;
  for (const l of Object.values(seen)) {
    if (l.length < 3 || Math.min(...l.map((q) => q.free)) < 0.025) continue;
    moves++;
    if (!(l[0].rel <= l[1].rel + 1e-6 && l[1].rel <= l[2].rel + 1e-6 && l[2].rel > l[0].rel + 0.05)) { placed = false; console.log("    didn't move:", JSON.stringify(l.map((q) => +q.rel.toFixed(2)))); }
  }
  if (bad.length) console.log("    " + bad.slice(0, 6).join("\n    "));
  console.log(`bandpass ports anywhere: ${n} boxes, ${moves} chambers with room to move the port in`);
  check(n >= 30 && !bad.length && placed && moves >= 4, `4th and 6th order: the ports put anywhere across their chambers (20%, 50%, 80%; ${n} boxes): each placed there, tuned, and the subs clear of them`);
}
// ---------------------------------------------------------------------------------------------------- a sub someone builds
{
  const { subParts, buildDepth } = await import("../js/box3d.js");
  const base = { size: 15 * IN, cutout: 13.9 * IN, pe: 3000, xmax: 0.03 };
  const ds = [1, 2, 3, 4, 5, 6].map((n) => buildDepth({ ...base, slugs: n, spiders: 2 }));
  const grows = ds.every((d, i) => !i || d > ds[i - 1] + 0.005);
  const S5 = subParts({ ...base, depth: buildDepth({ ...base, slugs: 5, spiders: 3 }), panel: 0.019, look: { slugs: 5, spiders: 3 } });
  const S1 = subParts({ ...base, depth: buildDepth({ ...base, slugs: 1, spiders: 1 }), panel: 0.019, look: { slugs: 1, spiders: 1 } });
  console.log("built sub depths, 1 to 6 magnets:", ds.map((d) => (d / IN).toFixed(2) + "″").join(" "), "| drawn: 5 magnets", S5.slugs, "spiders", S5.spiders);
  check(grows && S5.slugs === 5 && S5.spiders === 3 && S1.slugs === 1 && S1.spiders === 1, "a built sub: each magnet stacked makes it deeper; drawn with exactly the magnets and spiders chosen");
  // (designed for: the box fits it, nothing in the port, the motor inside the box)
  let ok = 0, n = 0;
  for (const slugs of [1, 3, 6]) for (const count of [1, 2]) {
    const depth = buildDepth({ ...base, slugs, spiders: 2 }), sub = { ...base, depth, disp: 0.004, shape: "round", look: { slugs, spiders: 2 } };
    const f = M.shapeBox({ type: "ported", shape: "rect", w: 30 * IN, h: 20 * IN, d: 24 * IN, t: 0.75 * IN, layers: 1, count, sub, braceMode: "std", power: 3000 * count, round: true, port: { kind: "slot", w: 2 * IN, auto: true, fb: 32 } }, "w", 4 * count * FT3);
    if (!f) continue; n++;
    const L = M.layout(f);
    if (L.subs.every((x) => x.look && x.look.slugs === slugs) && !L.warn.some((w) => /runs into the port|deeper/i.test(w))) ok++;
  }
  console.log(`built subs designed for: ${ok} of ${n} boxes fine`);
  check(n >= 5 && ok === n, "a built sub's box: designed around it, its look carried to the 3D, nothing in the port");
  // (what a build starts with follows its power, as real subs are built: more power, more and bigger magnets, more
  // Xmax, deeper)
  const { typicalBuild, magnetFor, meshOf } = await import("../js/box3d.js");
  const t250 = typicalBuild(250, 12), t1500 = typicalBuild(1500, 15), t8000 = typicalBuild(8000, 15);
  const dep = (pe, t) => buildDepth({ size: 15 * IN, cutout: 13.9 * IN, pe, xmax: t.xmax / 1000, slugs: t.slugs, spiders: t.spiders });
  const m250 = magnetFor(12 * IN, 5.55 * IN, 250), m1500 = magnetFor(15 * IN, 6.95 * IN, 1500), m8000 = magnetFor(15 * IN, 6.95 * IN, 8000);
  console.log(`typical builds: 250 W ${t250.slugs} x ${(m250 / IN).toFixed(1)}″, ${t250.xmax} mm | 1500 W ${t1500.slugs} x ${(m1500 / IN).toFixed(1)}″, ${t1500.xmax} mm, ${(dep(1500, t1500) / IN).toFixed(1)}″ deep | 8000 W ${t8000.slugs} x ${(m8000 / IN).toFixed(1)}″, ${t8000.xmax} mm, ${(dep(8000, t8000) / IN).toFixed(1)}″ deep`);
  check(t250.slugs === 1 && t250.xmax <= 10 && m250 < 5.2 * IN && t1500.slugs >= 2 && t1500.slugs <= 3 && t1500.xmax > t250.xmax + 6 && t8000.slugs >= 4 && t8000.xmax > t1500.xmax + 10 && m8000 > m1500 + 2 * IN && dep(8000, t8000) > dep(1500, t1500) * 1.4,
    "a build follows its power: 250 W one small magnet and little Xmax, 1500 W two or three bigger ones, 8000 W four or more, much bigger, much deeper");
  // (a square sub: square out front with its corners rounded, the dust cap square too)
  const sqSub = (look) => ({ preview: true, parts: [], ports: [], subs: [{ at: [0.25, 0.25, 0], dir: [0, 0, -1], size: 12 * IN, cutout: 11.06 * IN, depth: 6.7 * IN, pe: 750, xmax: 0.0165, panel: 0.019, sq: true, ...(look ? { look } : {}) }], W: 0.5, H: 0.5, D: 0.4, Dt: 0.4 });
  const mm = meshOf(sqSub({ capColor: "#c8102e" })).opaque, front = { x: 0, s: 0 }, cap = { x: 0, s: 0 };
  for (let i = 0; i < mm.length; i += 10) {
    const x = Math.abs(mm[i]), y = Math.abs(mm[i + 1]);
    if (mm[i + 2] > 0.2005) { front.x = Math.max(front.x, x); front.s = Math.max(front.s, x + y); }
    if (Math.abs(mm[i + 6] - 200 / 255) < 0.01 && Math.abs(mm[i + 7] - 16 / 255) < 0.01) { cap.x = Math.max(cap.x, x); cap.s = Math.max(cap.s, x + y); }
  }
  console.log(`square sub: frame ${(2 * front.x / IN).toFixed(2)}″ across, corner reach ${(front.s / front.x).toFixed(3)} (sharp 2, round 1.414); dust cap ${(2 * cap.x / IN).toFixed(2)}″, corner reach ${(cap.s / cap.x).toFixed(3)}`);
  check(front.s / front.x > 1.8 && front.s / front.x < 1.95 && cap.x > 0 && cap.s / cap.x > 1.6 && cap.s / cap.x < 1.9, "a square sub: square out front with rounded corners, its dust cap square with rounder ones");
  // the amp test: what moves with the cone drawn apart from the rest, where the cone is
  for (const sq of [false, true]) {
    const L = { ...sqSub({ capColor: "#c8102e" }) }; L.subs = L.subs.map((s) => ({ ...s, sq }));
    const all = meshOf(L).opaque.length, still = meshOf(L, "solid", "mdf", undefined, { part: "static" }).opaque.length;
    const mv = (x, wr) => meshOf(L, "solid", "mdf", undefined, { part: "moving", x: [x], wr: [wr], wph: 0.7 }).opaque;
    const m0 = mv(0, 0), mOut = mv(0.02, 0), mIn = mv(-0.02, 1);
    const frontZ = (m) => { let z = -Infinity; for (let i = 0; i < m.length; i += 10) if (Math.abs(m[i + 6] - 200 / 255) < 0.01 && Math.abs(m[i + 7] - 16 / 255) < 0.01) z = Math.max(z, m[i + 2]); return z; };
    const finite = [m0, mOut, mIn].every((m) => m.every(Number.isFinite));
    const mFlat = mv(-0.02, 0); let diff = 0; for (let i = 0; i < Math.min(mFlat.length, mIn.length); i += 10) diff = Math.max(diff, Math.abs(mIn[i + 2] - mFlat[i + 2]));
    console.log(`amp test (${sq ? "square" : "round"}): all ${all / 30} triangles = still ${still / 30} + moving ${m0.length / 30}; the cap ${((frontZ(mOut) - frontZ(m0)) * 1000).toFixed(1)} mm out at +20 mm; wrinkles move the surround up to ${(diff * 1000).toFixed(2)} mm`);
    check(finite && still < all && Math.abs(all - (still + m0.length)) / all < 0.1 && Math.abs(frontZ(mOut) - frontZ(m0) - 0.02) < 1e-6 && diff > 0.0005, `the amp test (${sq ? "square" : "round"} sub): the moving parts drawn on their own (a little lighter while it plays), the cone moved exactly as far as it travels, the surround wrinkling`);
  }
}
// ---------------------------------------------------------------------------------------------------- the amp test's physics
{
  const A = await import("../js/ampsim.js"), { SUBS, subFrom } = await import("../js/subs.js");
  const d = M.driver(subFrom(SUBS.find((x) => x.model === "VXF-15").row).drv);
  const r = M.presetPorted(d, 1, d.pe, "loud"), port = { S: 0.02, S1: 0.02, len: M.lenFor(r.V, 0.02, 0.02, r.fb) };
  const sim = (w) => M.simulate({ drv: d, count: 1, power: w, type: "ported", V: [r.V], ports: [port] }, M.freqs(12, 160, 150));
  const s1500 = sim(1500), o = { sim: s1500, xmax: d.xmax, pe: d.pe, N: 1, ampW: 1500, car: false };
  // (linear well above the port's tuning; at the tuning the port's air runs fast enough to compress; pushed far below it
  // with 8 times the power, the cone goes past Xmax and bottoms)
  const quiet = A.step(A.fresh(), { ...o, f: 90, v: 0.1 }), full = A.step(A.fresh(), { ...o, f: 90, v: 1 }), hard = A.step(A.fresh(), { ...o, f: 90, v: 2 });
  const atFb = A.step(A.fresh(), { ...o, f: 40, v: 1 }), sub = A.step(A.fresh(), { ...o, sim: sim(12000), ampW: 12000, f: 18, v: 1 }), car = A.step(A.fresh(), { ...o, f: 40, v: 1, car: true });
  // (a long tone at full power: the coil heats and the level drops; a burp barely)
  const st = A.fresh(); let burp = null, long = null; for (let t = 0; t <= 30; t += 0.05) { const x = A.step(st, { ...o, f: 40, v: 1 }, 0.05); if (Math.abs(t - 3) < 0.026) burp = x; long = x; }
  console.log(`amp test physics (VXF-15, ${r.fb} Hz, 1,500 W): 90 Hz at 10% ${quiet.spl.toFixed(1)} dB, full ${full.spl.toFixed(1)} dB, twice full ${hard.spl.toFixed(1)} dB clip ${hard.clip.toFixed(2)}; at 40 Hz ${atFb.spl.toFixed(1)} dB, ${(atFb.x * 1000).toFixed(1)} mm, port ${atFb.vel.toFixed(1)} m/s; 18 Hz at 12,000 W: ${(sub.x * 1000).toFixed(1)} mm (Xmax ${(d.xmax * 1000).toFixed(0)}), bottoming ${sub.bottom.toFixed(2)}; in the car +${(car.spl - atFb.spl).toFixed(1)} dB; coil after 3 s ${burp.T.toFixed(0)} C (-${burp.comp.toFixed(1)} dB), after 30 s ${long.T.toFixed(0)} C (-${long.comp.toFixed(1)} dB)`);
  const edge = A.step(A.fresh(), { ...o, f: 90, v: 0.99 }), past = A.step(A.fresh(), { ...o, f: 90, v: 1.2 });
  check(Math.abs(full.spl - quiet.spl - 20) < 0.5 && hard.clip > 0.5 && hard.spl < full.spl && edge.clip === 0 && past.clip > 0 && edge.spl > past.spl && edge.spl > quiet.spl && sub.xr > 1 && sub.x < 1.76 * d.xmax && sub.bottom > 0 && car.spl > atFb.spl + 8 && atFb.chuff > 0 && long.comp > burp.comp + 0.5 && long.T > 150,
    "the amp test: level follows the drive, the amp clips past full and gives less (the most right before it clips), the port's air chuffs at the tuning, the cone compresses past Xmax and bottoms at its limit, the car adds its gain, a long tone heats the coil and loses level");
}
// ---------------------------------------------------------------------------------------------------- subs on any panel
{
  const sub = { size: 12.5 * IN, cutout: 11.1 * IN, depth: 6.5 * IN, disp: 0.1 * FT3, pe: 800 };
  const at = (subAt, extra = {}) => M.layout({ shape: "rect", type: "ported", w: 34 * IN, h: 16 * IN, d: 18 * IN, t: 0.75 * IN, layers: 1, count: 2, sub, subAt, braceMode: "std", power: 1600, round: true, port: { kind: "slot", w: 2.5 * IN, auto: true, fb: 33, at: "front", pos: "left" }, ...extra });
  const dirs = { front: "0,0,-1", back: "0,0,1", top: "0,1,0", left: "-1,0,0", right: "1,0,0" }, got = {};
  for (const f of Object.keys(dirs)) { const L = at(f, f === "left" || f === "right" ? { d: 30 * IN, h: 20 * IN, w: 24 * IN, port: { kind: "slot", w: 2.5 * IN, auto: true, fb: 33, at: "front", pos: f === "left" ? "right" : "left" } } : {}); got[f] = { dir: L.subs.map((s) => s.dir.join()).join(" "), warn: L.warn.join(" / "), note: L.cut.map((c) => c.note || "").join(" ") }; }
  console.log("subs on each panel:", JSON.stringify(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.dir + (v.warn ? " ! " + v.warn.slice(0, 70) : "")]))));
  check(Object.entries(dirs).every(([f, d]) => got[f].dir === `${d} ${d}` && !/fit|runs into/.test(got[f].warn)), "subs on the front, the back, the top, or either side: placed there, firing out of it");
  check(["back", "top", "left", "right"].every((f) => /cut 2 holes for the subs/.test(got[f].note)), "the cut list: the subs' holes on the panel they go on");
  const wedge = M.layout({ ...at("top").B, shape: "wedge", type: "sealed", w: 34 * IN, h: 16 * IN, d: 18 * IN, dt: 12 * IN, t: 0.75 * IN, layers: 1, count: 1, sub, subAt: "top", braceMode: "std", power: 800, round: true, port: {} });
  const sideTight = at("left");
  check(wedge.subs.every((s) => s.dir.join() === "0,0,-1") && /On a wedge the subs go on the front/.test(wedge.warn.join()) && /fit on the left side/.test(sideTight.warn.join()), "a wedge keeps them on the front (and says so); too little room on a panel: said so");
  const deep = M.layout({ shape: "rect", type: "sealed", w: 30 * IN, h: 8 * IN, d: 24 * IN, t: 0.75 * IN, layers: 1, count: 1, sub, subAt: "top", braceMode: "std", power: 800, round: true, port: {} });
  check(/deeper .* than the box is tall inside, on the top/.test(deep.warn.join()), "a sub deeper than the room behind its panel: said so");
}
console.log(failed ? "FAIL" : "box: all ok");
process.exit(failed ? 1 : 0);
