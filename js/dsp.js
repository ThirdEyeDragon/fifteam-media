// FifTeam Media - the audio engine. Plain functions over Float32Arrays, no DOM: it runs in the rebass worker, on the main
// thread for the tone generator's exports, and in Node for the tests.

export const dbToLin = (db) => Math.pow(10, db / 20);
export const linToDb = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);

// ---------------------------------------------------------------------------------------------------- filters
// RBJ biquads; a 4th-order Butterworth is two of them (Q 0.5412 and 1.3066). Run forward then backward for zero phase,
// so the bass we find lines up exactly with the song.
const BW4 = [0.5411961, 1.3065630];

export function biquad(type, fc, sr, q) {
  const w = (2 * Math.PI * fc) / sr, c = Math.cos(w), s = Math.sin(w), a = s / (2 * q);
  let b0, b1, b2;
  if (type === "lp") { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
  else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
  const a0 = 1 + a;
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * c) / a0, a2: (1 - a) / a0 };
}

function runBiquad(x, f, reverse) {
  let z1 = 0, z2 = 0;
  const n = x.length;
  for (let k = 0; k < n; k++) {
    const i = reverse ? n - 1 - k : k;
    const v = x[i];
    const y = f.b0 * v + z1;
    z1 = f.b1 * v - f.a1 * y + z2;
    z2 = f.b2 * v - f.a2 * y;
    x[i] = y;
  }
}

/** Zero-phase 4th-order Butterworth (8th order in effect), in place. */
export function butter4(x, type, fc, sr) {
  for (const q of BW4) { const f = biquad(type, fc, sr, q); runBiquad(x, f, false); runBiquad(x, f, true); }
  return x;
}

/** In-place radix-2 complex FFT (inverse: unscaled; divide by n yourself). n a power of two. */
export function fft(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

/**
 * Takes out of the song exactly the band lo..hi Hz and nothing else. Everything below lo and above hi is left as it was
 * (to within about -80 dB); inside, the song is cleared, with soft edges (a raised cosine up to 1 Hz wide, just inside the
 * band). Done precisely and cheaply: the low end is brought down to about 1000 samples a second, the band
 * cut there with one long FFT (zero phase, so nothing moves in time), brought back up (6-tap Lanczos) and subtracted.
 * In place. Returns the band that was taken out of the first channel, for the numbers.
 */
export function bandStop(chs, sr, lo, hi, progress) {
  const D = Math.max(1, Math.round(sr / 1000)), fs = sr / D;
  const w = Math.max(0.4, Math.min(1, (hi - lo) / 8));
  let first = null;
  chs.forEach((x, ci) => {
    const n = x.length, m = Math.floor((n - 1) / D) + 1;
    const lp = Float32Array.from(x);
    butter4(lp, "lp", Math.min(250, fs * 0.3), sr);
    // zero padding of 2 s each side keeps the filter's ringing from wrapping round
    const pad = Math.round(2 * fs);
    let P = 1; while (P < m + 2 * pad) P <<= 1;
    const re = new Float64Array(P), im = new Float64Array(P);
    for (let k = 0; k < m; k++) re[pad + k] = lp[k * D];
    fft(re, im);
    for (let k = 0; k <= P >> 1; k++) {
      const f = (k * fs) / P;
      let g = 0;
      if (f > lo && f < hi) {
        g = 1;
        if (f < lo + w) g = 0.5 - 0.5 * Math.cos((Math.PI * (f - lo)) / w);
        if (f > hi - w) g = Math.min(g, 0.5 - 0.5 * Math.cos((Math.PI * (hi - f)) / w));
      }
      re[k] *= g; im[k] *= g;
      if (k && k < P >> 1) { re[P - k] *= g; im[P - k] *= g; }
    }
    fft(re, im, true);
    const band = new Float32Array(m);
    for (let k = 0; k < m; k++) band[k] = re[pad + k] / P;
    subtractUp(x, band, D);
    if (!ci) first = band;
    progress && progress((ci + 1) / chs.length);
  });
  return { band: first, fs };
}

/** A low band worked out at 1/D of the rate, brought back up (Lanczos, a = 3) and subtracted from x, in place. */
function subtractUp(x, band, D) { upAdd(x, band, D, -1); }
/** x += sign * (band, at 1/D of the rate, brought up with Lanczos a = 3). */
export function upAdd(x, band, D, sign = 1) {
  const n = x.length, m = band.length;
  // the Lanczos weights repeat every D samples: worked out once per phase
  const W = [];
  for (let ph = 0; ph < D; ph++) {
    const u = ph / D, w = new Float64Array(6);
    let sum = 0;
    for (let j = -2; j <= 3; j++) { const t = u - j, wt = t === 0 ? 1 : (3 * Math.sin(Math.PI * t) * Math.sin((Math.PI * t) / 3)) / (Math.PI * Math.PI * t * t); w[j + 2] = wt; sum += wt; }
    for (let j = 0; j < 6; j++) w[j] /= sum;
    W.push(w);
  }
  for (let i = 0; i < n; i++) {
    const k0 = Math.floor(i / D), w = W[i - k0 * D];
    let acc = 0;
    if (k0 >= 2 && k0 + 3 < m) for (let j = 0; j < 6; j++) acc += band[k0 - 2 + j] * w[j];
    else { let ws = 0; for (let j = 0; j < 6; j++) { const k = k0 - 2 + j; if (k >= 0 && k < m) { acc += band[k] * w[j]; ws += w[j]; } } acc = ws ? acc / ws : 0; }
    x[i] += sign * acc;
  }
}

/**
 * The old bass's last traces, after the separated bass has been subtracted (R = the song - the separated bass). The
 * separation leaves a little of the old bass behind; this finds it in the low end only (below fTop, fading out by
 * fTop + fFade; nothing above is touched) and takes it out:
 *   - wherever what is left is ruled by the separated bass's own spectrum (the bit of it the separation missed):
 *     gains g = |R|^2 / (|R|^2 + beta |B|^2) on a 256 ms grid, so a cell that is mostly other sounds keeps them;
 *   - right on the old notes' own harmonics below fH (120 Hz: where bass lives and voices hardly go) while they play
 *     (f0In(t0, t1) -> the Hz sounding then): at most `depth` there, whatever the separation thought.
 * R and B are arrays of channels; R is changed in place. Measured on real songs with their true stems: the old bass goes
 * from -12 dB (the separation alone) to about -21 dB where it ruled (20-150 Hz); vocals there lose ~1 dB, drums ~2 dB;
 * above 150 Hz under 0.5 dB.
 */
export function cleanLowEnd(R, B, sr, f0In, opts = {}) {
  const { beta = 2, fTop = 300, fFade = 80, fH = 120, depth = 0.1, hw = 1.5, pad = 0.04, progress } = opts;
  const D = Math.max(1, Math.round(sr / 1000)), fs = sr / D;
  const N = 256, hop = 64, H = N / 2 + 1;
  const w = new Float64Array(N);
  for (let i = 0; i < N; i++) w[i] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const lpf = Math.min(fTop + fFade + 30, 0.45 * fs);
  const low = (x) => { const y = Float32Array.from(x); butter4(y, "lp", lpf, sr); const m = Math.floor((y.length - 1) / D) + 1, o = new Float64Array(m); for (let k = 0; k < m; k++) o[k] = y[k * D]; return o; };
  // the harmonics to clear in each frame (the same for every channel)
  const bw = (hw * fs) / N;
  R.forEach((Rc, ci) => {
    const r = low(Rc), b = B ? low(B[Math.min(ci, B.length - 1)]) : null, m = r.length;
    const frames = Math.ceil((m + N) / hop);
    const RE = new Float32Array(frames * H), IM = new Float32Array(frames * H), PR = new Float32Array(frames * H), PB = new Float32Array(frames * H);
    const re = new Float64Array(N), im = new Float64Array(N);
    const take = (x, s) => { for (let i = 0; i < N; i++) { const p = s + i; re[i] = p >= 0 && p < m ? x[p] * w[i] : 0; im[i] = 0; } fft(re, im); };
    for (let f = 0; f < frames; f++) {
      const s = f * hop - N;
      if (b) { take(b, s); for (let k = 0; k < H; k++) PB[f * H + k] = re[k] * re[k] + im[k] * im[k]; }
      take(r, s);
      for (let k = 0; k < H; k++) { RE[f * H + k] = re[k]; IM[f * H + k] = im[k]; PR[f * H + k] = re[k] * re[k] + im[k] * im[k]; }
    }
    const sm = (P, f, k) => { let s = 0, c = 0; for (let df = -1; df <= 1; df++) { const ff = f + df; if (ff < 0 || ff >= frames) continue; for (let dk = -1; dk <= 1; dk++) { const kk = k + dk; if (kk >= 0 && kk < H) { s += P[ff * H + kk]; c++; } } } return s / c; };
    const out = new Float64Array(m);
    for (let f = 0; f < frames; f++) {
      const s = f * hop - N, tc = (s + N / 2) / fs;
      const f0s = f0In ? f0In(tc - N / 2 / fs - pad, tc + N / 2 / fs + pad) : [];
      let any = false;
      for (let k = 0; k < H; k++) {
        const fr = (k * fs) / N;
        let g = 1;
        if (fr < fTop + fFade) {
          const pr = sm(PR, f, k), pb = sm(PB, f, k);
          g = pr / (pr + beta * pb + 1e-30);
          if (fr < fH) for (const f0 of f0s) { const h = Math.round(fr / f0); if (h >= 1 && h * f0 < fH && Math.abs(fr - h * f0) <= bw) { g = Math.min(g, depth); break; } }
          if (fr > fTop) g += (1 - g) * (0.5 - 0.5 * Math.cos((Math.PI * (fr - fTop)) / fFade));
        }
        // what comes out: (1 - g) of what is left
        const cut = 1 - g;
        re[k] = RE[f * H + k] * cut; im[k] = IM[f * H + k] * cut;
        if (k && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; }
        if (cut > 1e-6) any = true;
      }
      if (!any) continue;
      fft(re, im, true);
      for (let i = 0; i < N; i++) { const p = s + i; if (p >= 0 && p < m) out[p] += ((re[i] / N) * w[i]) / 2; }
    }
    subtractUp(Rc, out, D);
    progress && progress((ci + 1) / R.length);
  });
}

// ---------------------------------------------------------------------------------------------------- the new bass
const NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export function noteName(f) {
  if (!(f > 0)) return "";
  const m = 69 + 12 * Math.log2(f / 440), r = Math.round(m), cents = Math.round((m - r) * 100);
  return `${NOTE[((r % 12) + 12) % 12]}${Math.floor(r / 12) - 1}` + (cents ? ` ${cents > 0 ? "+" : "−"}${Math.abs(cents)}¢` : "");
}

/** A mono mix of the channels. */
export function mixMono(chs) {
  const n = chs[0].length, mono = new Float32Array(n), k = 1 / chs.length;
  for (const c of chs) for (let i = 0; i < n; i++) mono[i] += c[i] * k;
  return mono;
}

// ---------------------------------------------------------------------------------------------------- slowed and screwed
/**
 * Tape-style slowdown: the song played slower, and so lower, the way slowed and screwed songs are made. speed 0.75 is
 * 75% speed, a little under five semitones down. 8-tap windowed-sinc (Lanczos) interpolation, so it stays clean.
 */
export function slowDown(chs, speed, progress) {
  const n = chs[0].length, m = Math.max(1, Math.floor((n - 1) / speed));
  const PH = 512, T = 4;
  const tab = new Float32Array(PH * 2 * T);
  for (let p = 0; p < PH; p++) {
    const u = p / PH;
    let sum = 0;
    for (let j = -T + 1; j <= T; j++) {
      const x = u - j;
      const v = x === 0 ? 1 : (T * Math.sin(Math.PI * x) * Math.sin((Math.PI * x) / T)) / (Math.PI * Math.PI * x * x);
      tab[p * 2 * T + j + T - 1] = v; sum += v;
    }
    for (let j = 0; j < 2 * T; j++) tab[p * 2 * T + j] /= sum;
  }
  return chs.map((x, ci) => {
    const y = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      const pos = i * speed, k = Math.floor(pos), ph = Math.min(PH - 1, Math.round((pos - k) * PH));
      const o = ph * 2 * T;
      let acc = 0;
      for (let j = -T + 1; j <= T; j++) { const idx = k + j; if (idx >= 0 && idx < n) acc += x[idx] * tab[o + j + T - 1]; }
      y[i] = acc;
      if (progress && (i & 262143) === 0) progress((ci + i / m) / chs.length);
    }
    return y;
  });
}

/**
 * Reverb for "slowed + reverb" (Freeverb: eight damped combs and four allpasses per side). The low end stays dry, so
 * the bass under it stays tight. Adds a tail of tailSec.
 */
export function freeverb(chs, sr, { room = 0.86, damp = 0.32, wet = 0.32, width = 1, tailSec = 2.5 } = {}, progress) {
  const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617], ALLS = [556, 441, 341, 225], SPREAD = 23;
  const k = sr / 44100, n = chs[0].length, m = n + Math.round(tailSec * sr);
  const L = chs[0], R = chs[1] || chs[0];
  const wet1 = wet * (width / 2 + 0.5) * 3, wet2 = wet * ((1 - width) / 2) * 3;
  const side = (off) => ({
    combs: COMBS.map((d) => ({ b: new Float32Array(Math.round((d + off) * k)), i: 0, f: 0 })),
    alls: ALLS.map((d) => ({ b: new Float32Array(Math.round((d + off) * k)), i: 0 })),
  });
  const sL = side(0), sR = side(SPREAD);
  const run = (s, inp) => {
    let out = 0;
    for (const c of s.combs) {
      const y = c.b[c.i];
      c.f = y * (1 - damp) + c.f * damp;
      c.b[c.i] = inp + c.f * room;
      if (++c.i >= c.b.length) c.i = 0;
      out += y;
    }
    for (const a of s.alls) {
      const bo = a.b[a.i];
      a.b[a.i] = out + bo * 0.5;
      if (++a.i >= a.b.length) a.i = 0;
      out = bo - out;
    }
    return out;
  };
  // the wet signal only above ~180 Hz
  const hp = [biquad("hp", 180, sr, 0.7071), biquad("hp", 180, sr, 0.7071)];
  const z = [[0, 0], [0, 0]];
  const filt = (c, v) => { const f = hp[c], s = z[c]; const y = f.b0 * v + s[0]; s[0] = f.b1 * v - f.a1 * y + s[1]; s[1] = f.b2 * v - f.a2 * y; return y; };
  const oL = new Float32Array(m), oR = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    const dl = i < n ? L[i] : 0, dr = i < n ? R[i] : 0;
    const inp = (dl + dr) * 0.015;
    const wl = filt(0, run(sL, inp)), wr = filt(1, run(sR, inp));
    oL[i] = dl + wl * wet1 + wr * wet2;
    oR[i] = dr + wr * wet1 + wl * wet2;
    if (progress && (i & 262143) === 0) progress(i / m);
  }
  return [oL, oR];
}

// ---------------------------------------------------------------------------------------------------- mixing without clipping
/** Sliding minimum over the centred window [i-h, i+h] (a monotonic queue, O(n)). */
export function slidingMin(x, h) {
  // (a queue of positions in a ring the size of the window, not the length of the song)
  const n = x.length, out = new Float32Array(n);
  let cap = 1; while (cap < 2 * h + 2) cap <<= 1;
  const dq = new Int32Array(cap), M = cap - 1;
  let head = 0, tail = 0, r = 0;
  for (let i = 0; i < n; i++) {
    const last = Math.min(n - 1, i + h);
    while (r <= last) {
      while (tail > head && x[dq[(tail - 1) & M]] >= x[r]) tail--;
      dq[tail++ & M] = r++;
    }
    while (dq[head & M] < i - h) head++;
    out[i] = x[dq[head & M]];
  }
  return out;
}

/** Centred moving average over 2h+1 (a running sum in doubles; inPlace: written back into x). */
function boxAverage(x, h, inPlace = false) {
  const n = x.length, out = inPlace ? x : new Float32Array(n), W = 2 * h + 1, ring = new Float32Array(W);
  let sum = 0, cnt = 0;
  for (let j = 0; j <= Math.min(h, n - 1); j++) { sum += x[j]; cnt++; ring[j % W] = x[j]; }
  for (let i = 0; i < n; i++) {
    out[i] = sum / cnt;
    const drop = i - h, add = i + h + 1;
    if (drop >= 0) { sum -= ring[drop % W]; cnt--; }
    if (add < n) { sum += x[add]; cnt++; ring[add % W] = x[add]; }
  }
  return out;
}

/**
 * The 4x-oversampled (true) peak of a signal, looked for only round the samples that could hide one. A windowed-sinc
 * interpolator, 32 taps per phase.
 */
export function truePeak(chs, near = 0.5) {
  const TAPS = 16, phases = [0.25, 0.5, 0.75];
  const kern = phases.map((p) => {
    const k = new Float32Array(2 * TAPS);
    for (let j = 0; j < 2 * TAPS; j++) {
      const t = j - TAPS + 1 - p;
      const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
      const w = 0.5 + 0.5 * Math.cos((Math.PI * t) / (TAPS + 0.5));
      k[j] = sinc * w;
    }
    return k;
  });
  let peak = 0;
  for (const x of chs) {
    const n = x.length;
    for (let i = 0; i < n; i++) {
      const a = Math.abs(x[i]);
      if (a > peak) peak = a;
      if (a < near) continue;
      for (const k of kern) {
        let acc = 0;
        for (let j = 0; j < 2 * TAPS; j++) { const idx = i + j - TAPS + 1; if (idx >= 0 && idx < n) acc += x[idx] * k[j]; }
        const av = Math.abs(acc);
        if (av > peak) peak = av;
      }
    }
  }
  return peak;
}

/**
 * Where the waveform passes `C` between the samples (4x oversampled, as truePeak): [[sample, |peak|, peak], ...], the
 * worst first (peak with its sign).
 */
function overs(chs, C) {
  const TAPS = 16, phases = [0.25, 0.5, 0.75], found = new Map();
  const kern = phases.map((p) => {
    const k = new Float32Array(2 * TAPS);
    for (let j = 0; j < 2 * TAPS; j++) {
      const t = j - TAPS + 1 - p;
      k[j] = (t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)) * (0.5 + 0.5 * Math.cos((Math.PI * t) / (TAPS + 0.5)));
    }
    return k;
  });
  const near = C * 0.7;
  for (const x of chs) {
    const n = x.length;
    for (let i = 0; i < n; i++) {
      let a = Math.abs(x[i]), v = x[i];
      if (a < near) continue;
      for (const k of kern) {
        let acc = 0;
        for (let j = 0; j < 2 * TAPS; j++) { const idx = i + j - TAPS + 1; if (idx >= 0 && idx < n) acc += x[idx] * k[j]; }
        if (Math.abs(acc) > a) { a = Math.abs(acc); v = acc; }
      }
      if (a > C && !(found.has(i) && found.get(i)[0] >= a)) found.set(i, [a, v]);
    }
  }
  return [...found].map(([i, [a, v]]) => [i, a, v]).sort((p, q) => q[1] - p[1]);
}

/** The song's level beside the bass: the gain for each sample that keeps |g m + b| <= C in every channel (0..1). */
function roomFor(music, b, C) {
  const n = b.length, need = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const bi = b[i];
    let gi = 1;
    for (const ch of music) {
      const m = ch[i];
      const room = m > 0 ? (C - bi) / m : m < 0 ? (C + bi) / -m : 1;
      if (room < gi) gi = room;
    }
    need[i] = gi < 0 ? 0 : gi;
  }
  return need;
}

/** The catch: the song's gain, never above what each sample allows, eased over +-h, back up at `rel` per sample. */
function catchGain(need, h, rel) {
  const n = need.length, g = boxAverage(slidingMin(need, h), h, true);
  for (let i = 1; i < n; i++) if (g[i] > g[i - 1] + rel) g[i] = g[i - 1] + rel;
  for (let i = 0; i < n; i++) if (need[i] < g[i]) g[i] = need[i];
  return g;
}

/**
 * The song's most audible dip under a gain (dB, <= 0): over every 400 ms stretch (100 ms apart), how much of the song's
 * energy the gain takes away. Quiet stretches (under -70 dBFS) don't count. e: the song's energy per sample (all channels).
 */
function worstDip(e, g, W, H) {
  const n = g.length;
  let w = 0, a = 0, e0 = 0, e1 = 0;
  for (let i = 0; i < Math.min(W, n); i++) { e0 += e[i]; e1 += e[i] * g[i] * g[i]; }
  for (; a + W <= n; a += H) {
    if (a > 0) for (let i = a - H; i < a; i++) { e0 -= e[i]; e1 -= e[i] * g[i] * g[i]; }
    if (a > 0) for (let i = a + W - H; i < a + W; i++) { e0 += e[i]; e1 += e[i] * g[i] * g[i]; }
    if (e0 > W * 1e-7) { const d = 10 * Math.log10(Math.max(1e-12, e1) / e0); if (d < w) w = d; }
  }
  return w;
}

/**
 * The song's level for the whole track: the loudest one at which the bass fits everywhere with the song's catches never
 * taking more than maxDip dB from any 400 ms of it (looked for at 1 ms steps: the room each millisecond allows, its
 * smallest). Between floorDb and 0 dB. If no level can (a bass at or near full scale leaves no room at its crests), the
 * level that keeps the most of the song (full: true).
 */
function songLevel(need, e, sr, maxDip, floorDb) {
  const D = Math.max(1, Math.round(sr / 1000)), m = Math.ceil(need.length / D);
  const nd = new Float32Array(m), ed = new Float32Array(m);
  for (let k = 0; k < m; k++) {
    let lo = 1, s = 0;
    for (let i = k * D, j = Math.min(need.length, i + D); i < j; i++) { if (need[i] < lo) lo = need[i]; s += e[i]; }
    nd[k] = lo; ed[k] = s;
  }
  const x = new Float32Array(m);
  const gain = (G) => { for (let k = 0; k < m; k++) x[k] = nd[k] >= G ? 1 : nd[k] / G; return catchGain(x, 2, 1 / 60); };
  const dip = (G) => worstDip(ed, gain(G), 400, 100);
  if (dip(1) >= -maxDip) return { G: 1, full: false };
  let lo = floorDb, hi = 0;
  if (dip(dbToLin(lo)) < -maxDip) {
    let best = 0, keep = -1;
    for (let d = 0; d >= floorDb; d -= 0.5) {
      const G = dbToLin(d), g = gain(G);
      let k = 0; for (let i = 0; i < m; i++) k += ed[i] * g[i] * g[i] * G * G;
      if (k > keep) { keep = k; best = d; }
    }
    return { G: dbToLin(best), full: true };
  }
  for (let it = 0; it < 10; it++) { const mid = (lo + hi) / 2; if (dip(dbToLin(mid)) >= -maxDip) lo = mid; else hi = mid; }
  return { G: dbToLin(lo), full: false };
}

/**
 * Each stretch of the bass (a note, or notes running into one another) started at the turn of its wave that lands its
 * crests least on the song's own peaks: b cos(p) + q sin(p) of K turns, q the same notes a quarter-turn on. Only the
 * starting point moves (pitch, timing and level are the bass's own), and only where the song is loud enough to meet it.
 */
function phaseNotes(bass, quad, A, music, G, C, K = 12) {
  // (the bass is never louder than its loudest moment: where the song is under C less that, nothing can meet)
  let top = 0;
  for (let i = 0; i < bass.length; i++) { const e = bass[i] * bass[i] + quad[i] * quad[i]; if (e > top) top = e; }
  const room = C - A * Math.sqrt(top);
  const n = bass.length, out = new Float32Array(n), cs = [], sn = [];
  for (let k = 0; k < K; k++) { cs.push(Math.cos((2 * Math.PI * k) / K)); sn.push(Math.sin((2 * Math.PI * k) / K)); }
  let moved = 0, i = 0;
  const hot = [];
  while (i < n) {
    if (bass[i] === 0 && quad[i] === 0) { i++; continue; }
    let j = i; while (j < n && !(bass[j] === 0 && quad[j] === 0)) j++;
    hot.length = 0;
    for (let x = i; x < j; x++) {
      let mm = 0;
      for (const ch of music) { const a = ch[x] < 0 ? -ch[x] : ch[x]; if (a > mm) mm = a; }
      if (G * mm <= room) continue;
      if (G * mm + A * Math.sqrt(bass[x] * bass[x] + quad[x] * quad[x]) > C) hot.push(x);
    }
    let best = 0;
    if (hot.length) {
      let bc = Infinity;
      for (let k = 0; k < K; k++) {
        let cost = 0;
        for (const x of hot) {
          const v = A * (bass[x] * cs[k] + quad[x] * sn[k]);
          for (const ch of music) { const o = Math.abs(G * ch[x] + v) - C; if (o > 0) cost += o * o; }
        }
        if (cost < bc - 1e-12) { bc = cost; best = k; }
      }
    }
    if (best) moved++;
    for (let x = i; x < j; x++) out[x] = A * (bass[x] * cs[best] + quad[x] * sn[best]);
    i = j;
  }
  return { b: out, moved };
}

/**
 * Lays the new bass under the song: the bass at exactly the level chosen, the song as it was, nothing clipped.
 *   The bass plays at bassDb as an amp-tuning tone does: a sine peaking at bassDb dBFS (0 dB is a full-scale sine,
 *   -5 dB peaks at 0.562 of full scale). It is never turned down.
 *   The song's own low end goes, up to 90 Hz (or the top of the range, if that's higher), so the new bass is the only
 *   bass in it: nothing sounds lower or higher than the range chosen. Everything else in the song is left as it was.
 *   A file can't go past full scale, so a song mastered up to it has to make room for the bass somehow. It's done the
 *   one way that doesn't change it: the whole song at one level, start to finish (no pumping, no part quieter than
 *   another, its own dynamics untouched), the loudest that leaves the bass room. Each bass note starts at the turn of
 *   its wave that dodges the song's peaks, which lets that level be as high as it can. What's left, the odd instant
 *   where a crest still meets a peak, is caught in a couple of milliseconds, never more than maxDipDb (0.2 dB) out of
 *   any 400 ms of the song: too small and too short to hear.
 *   The waveform between the samples is checked too (4x oversampled): the file never goes over the ceiling.
 * quad (optional): the same bass a quarter-turn on (renderBass / renderNotes give it), for picking the notes' phase.
 * Returns { out: [L, R], bass (as laid in: its level and phases), stats }.
 */
export function rebassMix(chs, bass, bassPeak, sr, opts) {
  const { bassDb = -3, ceilingDb = -0.1, band = null, quad = null, maxDipDb = 0.2, floorDb = -40, progress } = opts;
  // (the bass's level; the file's ceiling just under full scale, or full scale itself for a 0 dB bass)
  const target = Math.min(1, dbToLin(bassDb));
  const C0 = Math.max(dbToLin(ceilingDb), target);
  const nCh = chs.length, n = chs[0].length;
  const music = chs.map((c) => Float32Array.from(c));
  // the song's own bass out, from the bottom up to 90 Hz (or the range's top): the chosen range belongs to the new bass
  if (band) bandStop(music, sr, 1, Math.max(band[1], 90));
  progress && progress(0.2);
  let A = bassPeak > 0 ? target / bassPeak : 0;
  let b = new Float32Array(n);
  for (let i = 0; i < n; i++) b[i] = bass[i] * A;
  // the song's energy, sample by sample (for how much a catch takes from it)
  const e = new Float32Array(n);
  for (const ch of music) for (let i = 0; i < n; i++) e[i] += ch[i] * ch[i];
  // its level, and the notes' phases against the song at that level (twice: each lets the other go a little further)
  // (full: a bass at or near full scale, where no level is free of catches: the level is the one that keeps the most)
  let { G, full } = songLevel(roomFor(music, b, C0), e, sr, maxDipDb, floorDb), moved = 0;
  progress && progress(0.3);
  if (quad && A > 0 && G < 1) {
    for (let it = 0; it < 2 && G < 1; it++) {
      const r = phaseNotes(bass, quad, A, music, G, C0);
      b = r.b; moved = r.moved;
      ({ G, full } = songLevel(roomFor(music, b, C0), e, sr, maxDipDb, floorDb));
    }
    // (notes that overlap can add up a hair differently once turned: the loudest moment put back exactly on the level)
    let pk = 0; for (let i = 0; i < n; i++) { const a = b[i] < 0 ? -b[i] : b[i]; if (a > pk) pk = a; }
    if (pk > 0 && Math.abs(pk - target) > 1e-6 * target) { const k = target / pk; for (let i = 0; i < n; i++) b[i] *= k; A *= k; }
  }
  progress && progress(0.5);
  let bassPk = 0;
  for (let i = 0; i < n; i++) { const a = b[i] < 0 ? -b[i] : b[i]; if (a > bassPk) bassPk = a; }
  // the song at its level, then the catch. Between the samples too: where the waveform would pass the ceiling there (a
  // song's highest notes can overshoot the samples by several percent), the song's share of that peak is cut back just
  // round that spot and the catch goes again (the rest of the song isn't touched by it). If the catches came out deeper
  // than allowed, the level comes down to suit.
  const h = Math.max(1, Math.round(0.002 * sr)), rel = 1 / (0.06 * sr), W = Math.round(0.4 * sr), H = Math.round(0.1 * sr);
  const out = music.map(() => new Float32Array(n)), room = roomFor(music, b, C0), low = new Map();
  let tp = 0, g = null, dip = 0;
  const need = new Float32Array(n);
  for (let round = 0; round < 4; round++) {
    for (let pass = 0; pass < 12; pass++) {
      for (let i = 0; i < n; i++) need[i] = room[i] >= G ? 1 : room[i] / G;
      for (const [i, cap] of low) if (cap < need[i]) need[i] = cap;
      g = catchGain(need, h, rel);
      for (let c = 0; c < nCh; c++) { const o = out[c], m = music[c]; for (let i = 0; i < n; i++) o[i] = m[i] * G * g[i] + b[i]; }
      const ov = overs(out, C0 * 1.0001);
      tp = ov.length ? ov[0][1] : truePeak(out, C0 * 0.7);
      if (!ov.length) break;
      // (the song's part of the peak: the peak less the bass, which is smooth enough to be the same between the samples;
      // the song there, either side, cut back by as much as takes the peak to just under the ceiling)
      for (const [i, , v] of ov) {
        const part = v - b[i], want = (v > 0 ? 1 : -1) * C0 * (0.998 - 0.002 * pass) - b[i];
        const k = part !== 0 && want / part > 0 ? Math.min(0.999, want / part) : 0;
        for (let j = Math.max(0, i - 4); j <= Math.min(n - 1, i + 5); j++) low.set(j, Math.min(low.get(j) ?? 1, g[j] * k));
      }
    }
    dip = worstDip(e, g, W, H);
    progress && progress(0.6 + round * 0.1);
    if (dip >= -(maxDipDb + 0.1) || G <= dbToLin(floorDb) * 1.0001 || full) break;
    G = Math.max(dbToLin(floorDb), G * dbToLin(dip + maxDipDb));
  }
  if (tp > C0 * 1.0001) {
    // (never yet needed: whatever is still over, the song and bass together brought under the ceiling, so nothing clips)
    const k = (C0 / tp) * 0.9999; for (const o of out) for (let i = 0; i < n; i++) o[i] *= k; tp *= k; bassPk *= k;
  }
  progress && progress(0.95);
  let peak = 0, over = 0, gmin = 1, touched = 0, bassOn = 0, eOn = 0;
  for (let i = 0; i < n; i++) {
    if (g[i] < gmin) gmin = g[i];
    if (g[i] < 0.999) touched++;
    if (Math.abs(b[i]) > 0.01 * target) { bassOn++; eOn += g[i]; }
  }
  for (const o of out) for (let i = 0; i < n; i++) { const a = Math.abs(o[i]); if (a > peak) peak = a; if (a > 1) over++; }
  if (nCh === 1) out.push(Float32Array.from(out[0]));
  return {
    out, bass: b,
    stats: {
      peakDb: linToDb(peak), truePeakDb: linToDb(tp), clipped: over, bassGain: A, bassActualDb: linToDb(target), bassPlayedDb: linToDb(bassPk),
      // the song: its one level, and the catches on top (how often, the deepest, the most out of any 400 ms)
      songLevelDb: linToDb(G), songDb: linToDb(G * gmin), songUnderBassDb: bassOn ? linToDb((G * eOn) / bassOn) : 0,
      songTouchedPct: (100 * touched) / n, catchDeepestDb: linToDb(gmin), worstDipDb: dip, phased: moved, bassKeptDb: 0, heldPct: 0,
    },
  };
}

// ---------------------------------------------------------------------------------------------------- files
/** WAV, 16- or 24-bit PCM with TPDF dither, or 32-bit float. */
export function encodeWav(chs, sr, bits = 16) {
  const nCh = chs.length, n = chs[0].length, bps = bits / 8;
  const fmt = bits === 32 ? 3 : 1;
  const dataLen = n * nCh * bps;
  const buf = new ArrayBuffer(44 + dataLen), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + dataLen, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, fmt, true); v.setUint16(22, nCh, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * nCh * bps, true); v.setUint16(32, nCh * bps, true); v.setUint16(34, bits, true);
  str(36, "data"); v.setUint32(40, dataLen, true);
  let o = 44;
  if (bits === 32) {
    for (let i = 0; i < n; i++) for (let c = 0; c < nCh; c++) { v.setFloat32(o, chs[c][i], true); o += 4; }
    return buf;
  }
  const full = bits === 16 ? 32767 : 8388607;
  let seed = 22222;
  const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nCh; c++) {
      let q = Math.round(chs[c][i] * full + (rnd() - rnd()));
      if (q > full) q = full; else if (q < -full - 1) q = -full - 1;
      if (bits === 16) { v.setInt16(o, q, true); o += 2; }
      else { v.setUint8(o, q & 255); v.setUint8(o + 1, (q >> 8) & 255); v.setUint8(o + 2, (q >> 16) & 255); o += 3; }
    }
  }
  return buf;
}

// ---------------------------------------------------------------------------------------------------- tones
/** Pink noise (Paul Kellet's refined filter), unit-ish level. */
export function pinkNoise(n, seed = 1) {
  const out = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, s = seed >>> 0 || 1;
  for (let i = 0; i < n; i++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const w = s / 2147483648 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return out;
}
