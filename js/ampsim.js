// The amp test's physics (no page needed, so it's tested on its own). From the box's simulation at the amp's full
// power (boxmath's simulate: SPL at 1 m, the cone's peak excursion, each port's air speed, per frequency), what the
// subs do at a frequency and a drive level, moment to moment:
//   the amp: its output a fraction v of full (the gain, the bass knob, the filters and the boost set v); past full it
//   clips: the wave squared off, its CLIP light on, and its protection pulling the level back, so the most it gives is
//   right at the edge, just before it clips (the way a gain is really set);
//   the cone: linear up to Xmax, then the suspension stiffens and the motor lets go (the travel compresses, so does the
//   output), until it bottoms at its mechanical limit (about 1.75 x Xmax: the slap);
//   the voice coil: it heats with the power in it (seconds, not instantly), its resistance rises with it, and the
//   current, the force and the output drop (power compression): a long tone comes down a dB or two, a burp doesn't;
//   the port: its air speed, past about 17 m/s audible (chuffing), past 25 it compresses too;
//   where it's heard: 1 m outside (half space), or in a car on the dash (the cabin's gain below about 70 Hz).
// It's a demo: the numbers come from the real model of this box and sub, the in-car part is a typical car's.

/** A car's cabin gain (dB) at f: rising 12 dB an octave below about 70 Hz, up to about 28 dB, on the dash. */
export const cabinGain = (f) => 6 + Math.max(0, Math.min(22, 12 * Math.log2(70 / Math.max(5, f))));

/** A value from a per-frequency list at f (log interpolation; the ends held). */
export function at(fr, arr, f) {
  if (!arr || !arr.length) return 0;
  if (f <= fr[0]) return arr[0];
  const n = fr.length - 1;
  if (f >= fr[n]) return arr[n];
  let lo = 0, hi = n;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (fr[m] <= f) lo = m; else hi = m; }
  const t = Math.log(f / fr[lo]) / Math.log(fr[hi] / fr[lo]);
  return arr[lo] + (arr[hi] - arr[lo]) * t;
}
/** What the sim gives at f, at the amp's full power: { spl, x, vel } (vel: the fastest port's peak air speed). */
export function base(sim, f) {
  const vel = sim.vel && sim.vel.length ? Math.max(...sim.vel.map((v) => at(sim.f, v, f))) : 0;
  return { spl: at(sim.f, sim.spl, f), x: at(sim.f, sim.x, f), vel };
}

/** The amp's output for a drive v (1 = its full rated output): past full it clips, and gives less, not more. */
export function ampOut(v) {
  v = Math.max(0, v);
  return v <= 1 ? { out: v, clip: 0 } : { out: Math.max(0.5, 1 - 0.35 * (v - 1)), clip: Math.min(1, (v - 1) / 0.25) };
}
/** The amp's low-pass (24 dB an octave, Linkwitz-Riley) at f, for a crossover at fc: its gain (linear). */
export const lpfGain = (f, fc) => 1 / (1 + Math.pow(f / Math.max(1, fc), 4));
/** Its subsonic filter (a high-pass, 24 dB an octave) at f, set at fc. */
export const hpfGain = (f, fc) => { const r = Math.pow(f / Math.max(1, fc), 4); return r / (1 + r); };
/** The gain dial (0 to 1, as on an amp: 8 V at the bottom, 0.2 V at the top): the input that gives full output (V). */
export const gainVolts = (g) => 8 * Math.pow(0.2 / 8, Math.max(0, Math.min(1, g)));
/** What a 2 V head unit at full volume drives the amp to at that gain (1 = full output). */
export const gainLevel = (g) => 2 / gainVolts(g);

/** A fresh state: the voice coil at the car's temperature. */
export const fresh = () => ({ T: 25 });

/**
 * One moment. st: the state (its coil's temperature, updated); o: { sim (at the amp's full power), f (Hz), v (drive, 1 =
 * full), xmax (m), pe (each sub's rated W), N (subs), ampW (the amp's rated W), car (true: in the car) }; dt: seconds since
 * the last moment.
 * Gives { spl, x (peak travel, m), xr (of Xmax), lin (the travel it would have had: xr without the limits), vel, clip,
 * bottom (0 to 1: how hard it's slapping), chuff (0 to 1: the port noise), T (coil, deg C), comp (dB lost to heat) }.
 */
export function step(st, o, dt = 1 / 60) {
  const b = base(o.sim, o.f), { out, clip } = ampOut(o.v);
  // the coil: towards its steady temperature for this power (about 200 C at its rating), heating in about 7 s, cooling
  // in about 14
  const P = (o.ampW / Math.max(1, o.N)) * out * out, Tss = 25 + 180 * (P / Math.max(1, o.pe));
  const tau = Tss > st.T ? 7 : 14;
  st.T += (Tss - st.T) * (1 - Math.exp(-Math.max(0, dt) / tau));
  // (a real coil burns up past about 300 C: the demo stops it there, and says so)
  st.T = Math.min(st.T, 320);
  const heat = 1 / (1 + 0.00393 * Math.max(0, st.T - 25));      // (copper: its resistance up 0.39% a degree)
  // the cone
  const lin = (b.x * out * heat) / Math.max(1e-6, o.xmax);
  let xr = lin <= 1 ? lin : 1 + 0.45 * (lin - 1);
  const bottom = Math.max(0, Math.min(1, (xr - 1.55) / 0.35));
  if (xr > 1.6) xr = 1.6 + 0.15 * Math.tanh((xr - 1.6) / 0.15);
  const xLoss = lin > 1 ? 0.85 * 20 * Math.log10(xr / lin) : 0;
  // the port
  let vel = b.vel * out * heat * (lin > 1 ? xr / lin : 1);
  const pLoss = vel > 25 ? -Math.min(4, 0.12 * (vel - 25)) : 0;
  const chuff = Math.max(0, Math.min(1, (vel - 17) / 15));
  const lvl = out * heat > 0 ? 20 * Math.log10(out * heat) : -120;
  const spl = b.spl + lvl + xLoss + pLoss + (o.car ? cabinGain(o.f) : 0);
  return { spl: Math.max(0, spl), x: xr * o.xmax, xr, lin, vel, clip, bottom, chuff, T: st.T, comp: -20 * Math.log10(heat) };
}

/** The level at each frequency of fr for a drive (a frequency response: v(f) gives the drive there), the coil as it is
 * now: for the chart. Gives { spl: [], xr: [] }. */
export function curve(st, o, fr, vOf) {
  const spl = [], xr = [];
  for (const f of fr) { const s = { T: st.T }, r = step(s, { ...o, f, v: vOf(f) }, 0); spl.push(r.spl); xr.push(r.xr); }
  return { spl, xr };
}

/** The bass knob's position (0 to 1) as a drive level: an audio taper, as on a real remote level control. */
export const knobLevel = (p) => (p <= 0 ? 0 : Math.pow(Math.min(1, p), 1.6));

/** The bass boost's gain (linear) at f: a peak at fc (dB at its top), about an octave wide, as amps have. */
export function boostGain(f, db, fc = 45) {
  if (!db) return 1;
  const o = Math.log2(f / fc);
  return Math.pow(10, (db * Math.exp(-(o * o) / (2 * 0.42 * 0.42))) / 20);
}

/** How fast the cone's shown moving (Hz) for a frequency: as a phone's camera films it (30 frames a second: the real
 * motion strobed down to a few times a second), so its whole travel can be seen. */
export const shownRate = (f) => Math.max(2, Math.min(8, f / 7));
