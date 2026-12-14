// FifTeam Media - hearing the words in a recording: Whisper (OpenAI, base, the multilingual one; MIT License) through
// ONNX Runtime, on the phone. It listens to 30 seconds at a time, writes down what's sung or said with where each phrase
// starts and ends, then lines the words up with the sound one by one (the way OpenAI's own word timing does it: the
// decoder's attention on the sound, a few of its heads that follow the voice, the shortest path through them).
// Nothing here knows the song: no title, no lookup, only the sound itself.
//   new Whisper(ort, { enc, dec, meta }) -> .window(pcm16k, lang) -> { segs: [{ t0, t1, text, words: [{ w, t0, t1 }] }],
//   next (seconds heard before moving on), lang, quiet }
export const SR = 16000, N_SAMPLES = 480000, N_FRAMES = 3000, HOP = 160, NFFT = 400, N_MELS = 80;
const EOT = 50257, PREV = 50361, SOT = 50258, LANG0 = 50259, NLANG = 99, TRANSCRIBE = 50359, NOSPEECH = 50362, NOTS = 50363, TS0 = 50364;
const V = 51865, MAX_TOKENS = 224, PROMPT = 64, UNSURE_PHRASE = -1.6, LAYERS = 6, HEADS = 8, HEAD_DIM = 64;

// ---------------------------------------------------------------------------------------------------- the sound as Whisper hears it
// 80 mel bands (Slaney's scale, as librosa makes them), 10 ms apart, log-scaled to within 80 dB of the loudest
let MEL = null;
function melFilters() {
  if (MEL) return MEL;
  const nb = NFFT / 2 + 1, fsp = 200 / 3, minLogHz = 1000, minLogMel = minLogHz / fsp, step = Math.log(6.4) / 27;
  const toMel = (f) => (f >= minLogHz ? minLogMel + Math.log(f / minLogHz) / step : f / fsp);
  const toHz = (m) => (m >= minLogMel ? minLogHz * Math.exp(step * (m - minLogMel)) : fsp * m);
  const top = toMel(SR / 2), pts = [];
  for (let i = 0; i < N_MELS + 2; i++) pts.push(toHz((top * i) / (N_MELS + 1)));
  MEL = new Float32Array(N_MELS * nb);
  for (let m = 0; m < N_MELS; m++) {
    const lo = pts[m], mid = pts[m + 1], hi = pts[m + 2], norm = 2 / (hi - lo);
    for (let k = 0; k < nb; k++) {
      const f = (k * SR) / NFFT, w = Math.max(0, Math.min((f - lo) / (mid - lo), (hi - f) / (hi - mid)));
      MEL[m * nb + k] = w * norm;
    }
  }
  return MEL;
}
// a 400-point FFT (2 x 2 x 2 x 2 x 5 x 5), on real input
const FACT = [2, 2, 2, 2, 5, 5];
const TW_RE = new Float64Array(NFFT), TW_IM = new Float64Array(NFFT);
for (let k = 0; k < NFFT; k++) { TW_RE[k] = Math.cos((-2 * Math.PI * k) / NFFT); TW_IM[k] = Math.sin((-2 * Math.PI * k) / NFFT); }
function fft(re, im, n, f = 0) {
  if (n === 1) return;
  const p = FACT[f], m = n / p, sr = [], si = [];
  for (let r = 0; r < p; r++) {
    const a = new Float64Array(m), b = new Float64Array(m);
    for (let j = 0; j < m; j++) { a[j] = re[j * p + r]; b[j] = im[j * p + r]; }
    fft(a, b, m, f + 1); sr.push(a); si.push(b);
  }
  const s = NFFT / n;
  for (let k = 0; k < n; k++) {
    let xr = 0, xi = 0;
    const kk = k % m;
    for (let r = 0; r < p; r++) {
      const t = ((r * k) % n) * s, wr = TW_RE[t], wi = TW_IM[t], ar = sr[r][kk], ai = si[r][kk];
      xr += ar * wr - ai * wi; xi += ar * wi + ai * wr;
    }
    re[k] = xr; im[k] = xi;
  }
}
/** The log-mel picture of up to 30 s of sound at 16 kHz (padded with silence): 80 x 3000. */
export function logMel(pcm) {
  const x = new Float32Array(N_SAMPLES); x.set(pcm.subarray(0, N_SAMPLES));
  const nb = NFFT / 2 + 1, mel = melFilters(), out = new Float32Array(N_MELS * N_FRAMES), pad = NFFT / 2;
  const win = new Float64Array(NFFT); for (let i = 0; i < NFFT; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / NFFT);
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT), pw = new Float64Array(nb);
  const at = (i) => x[i < 0 ? -i : i >= N_SAMPLES ? 2 * N_SAMPLES - 2 - i : i];   // (reflected at the ends)
  let max = -Infinity;
  for (let fr = 0; fr < N_FRAMES; fr++) {
    const o = fr * HOP - pad;
    for (let i = 0; i < NFFT; i++) { re[i] = at(o + i) * win[i]; im[i] = 0; }
    fft(re, im, NFFT);
    for (let k = 0; k < nb; k++) pw[k] = re[k] * re[k] + im[k] * im[k];
    for (let m = 0; m < N_MELS; m++) {
      let s = 0; const row = m * nb;
      for (let k = 0; k < nb; k++) s += mel[row + k] * pw[k];
      const v = Math.log10(Math.max(s, 1e-10));
      out[m * N_FRAMES + fr] = v; if (v > max) max = v;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], max - 8) + 4) / 4;
  return out;
}
/** Takes the rumble out (below ~110 Hz: a rebassed song's subs would set the level and bury the voice). In place. */
export function highPass(pcm, hz = 110) {
  const w = (2 * Math.PI * hz) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * Math.SQRT1_2);
  const b0 = (1 + c) / 2 / (1 + al), b1 = -(1 + c) / (1 + al), a1 = (-2 * c) / (1 + al), a2 = (1 - al) / (1 + al);
  for (let pass = 0; pass < 2; pass++) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < pcm.length; i++) { const x = pcm[i], y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; pcm[i] = y; }
  }
  return pcm;
}

// ---------------------------------------------------------------------------------------------------- tokens to text
// GPT-2's byte-level pieces: each piece's characters stand for bytes
const BYTE_OF = (() => {
  const bs = [];
  for (let b = 33; b <= 126; b++) bs.push(b);
  for (let b = 161; b <= 172; b++) bs.push(b);
  for (let b = 174; b <= 255; b++) bs.push(b);
  const cs = bs.slice(); let n = 0;
  for (let b = 0; b < 256; b++) if (!bs.includes(b)) { bs.push(b); cs.push(256 + n++); }
  const m = new Map(); bs.forEach((b, i) => m.set(String.fromCharCode(cs[i]), b));
  return m;
})();
const utf8 = new TextDecoder("utf-8"), utf8Strict = new TextDecoder("utf-8", { fatal: true });
function bytesOf(vocab, ids) {
  const out = [];
  for (const id of ids) { const s = id < EOT ? vocab[id] : ""; if (s) for (const ch of s) out.push(BYTE_OF.get(ch) ?? 63); }
  return new Uint8Array(out);
}
export const decodeTokens = (vocab, ids) => utf8.decode(bytesOf(vocab, ids));

// ---------------------------------------------------------------------------------------------------- the network
const softmaxLog = (row) => {
  let mx = -Infinity; for (let i = 0; i < row.length; i++) if (row[i] > mx) mx = row[i];
  let s = 0; for (let i = 0; i < row.length; i++) s += Math.exp(row[i] - mx);
  return mx + Math.log(s);   // log of the sum: logprob(i) = row[i] - this
};
// things Whisper writes when it hears music and no words (from its subtitle-heavy training), never sung
const MADE_UP = /^(thanks? (you )?for watching|thank you\.?$|please subscribe|subtitles? (by|made)|captions? by|transcri(bed|ption) by|amara\.org|translated by|www\.|\.\.\.$|you$)/i;
const zipRatio = (t) => { const s = String(t); if (s.length < 24) return 1; const seen = new Set(); let n = 0; for (let i = 0; i + 4 <= s.length; i += 2) { const g = s.slice(i, i + 4); if (seen.has(g)) n++; else seen.add(g); } return 1 / Math.max(0.05, 1 - n / Math.floor(s.length / 2)); };

export class Whisper {
  constructor(ort, { enc, dec, meta }) {
    this.ort = ort; this.enc = enc; this.dec = dec; this.vocab = meta.vocab; this.langs = meta.langs;
    this.heads = meta.heads; this.suppress = meta.suppress;
  }
  static async load(ort, files, opts = {}) {
    const mk = (bytes, eps) => ort.InferenceSession.create(bytes, { executionProviders: eps, graphOptimizationLevel: "all" });
    const eps = opts.gpu ? ["webgpu", "wasm"] : ["wasm"];
    let enc;
    try { enc = await mk(files.enc, eps); } catch (e) { if (!opts.gpu) throw e; enc = await mk(files.enc, ["wasm"]); }
    const dec = await mk(files.dec, ["wasm"]);
    return new Whisper(ort, { enc, dec, meta: files.meta });
  }
  empty() {
    const t = {}, z = new Float32Array(0);
    for (let l = 0; l < LAYERS; l++) for (const w of ["decoder", "encoder"]) for (const kv of ["key", "value"]) t[`past_key_values.${l}.${w}.${kv}`] = new this.ort.Tensor("float32", z, [1, HEADS, 0, HEAD_DIM]);
    return t;
  }
  async step(ids, enc, past, cross = false) {
    const { ort } = this;
    const feeds = { input_ids: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]), encoder_hidden_states: enc, use_cache_branch: new ort.Tensor("bool", [!!past], [1]), ...(past || this.empty()) };
    const out = await this.dec.run(feeds);
    const next = {};
    for (let l = 0; l < LAYERS; l++) for (const kv of ["key", "value"]) {
      next[`past_key_values.${l}.decoder.${kv}`] = out[`present.${l}.decoder.${kv}`];
      next[`past_key_values.${l}.encoder.${kv}`] = past ? past[`past_key_values.${l}.encoder.${kv}`] : out[`present.${l}.encoder.${kv}`];
    }
    return { logits: out.logits, past: next, out: cross ? out : null };
  }
  /** One window: up to 30 s of 16 kHz mono (already high-passed). lang: the song's language so far (or ""). prev: the
   * pieces of the words sung just before it, if any (OpenAI's own way: what came before decides between words that sound
   * alike, "with her" or "the earth"). */
  async window(pcm, lang = "", prev = []) {
    const { ort } = this, n = Math.min(pcm.length, N_SAMPLES), secs = n / SR;
    const mel = logMel(pcm.subarray(0, n));
    const encOut = (await this.enc.run({ input_features: new ort.Tensor("float32", mel, [1, N_MELS, N_FRAMES]) })).last_hidden_state;
    // what's in it: the language, and whether anyone's singing at all
    const before = prev.length ? [PREV, ...prev.slice(-PROMPT)] : [];
    let r = await this.step([...before, SOT], encOut, null);
    const row0 = r.logits.data.subarray((r.logits.dims[1] - 1) * V, r.logits.dims[1] * V), lse0 = softmaxLog(row0);
    const quiet = Math.exp(row0[NOSPEECH] - lse0);
    let best = 0, bestP = -Infinity, sumL = 0;
    for (let i = 0; i < NLANG; i++) { const v = row0[LANG0 + i]; sumL += Math.exp(v - lse0); if (v > bestP) { bestP = v; best = i; } }
    const pBest = Math.exp(bestP - lse0) / Math.max(1e-9, sumL);
    let li = best;
    if (lang && this.langs.indexOf(lang) >= 0 && pBest < 0.6) li = this.langs.indexOf(lang);
    const langTok = LANG0 + li;
    r = await this.step([langTok, TRANSCRIBE], encOut, r.past);
    // writing it down, a token at a time (OpenAI's timestamp rules: timestamps in pairs, never going back, the first
    // within a second)
    const toks = [], probs = []; let sumLp = 0;
    const maxTs = TS0 + Math.min(1500, Math.round(secs / 0.02));
    // (no one sings more than about five pieces of a word a second: the cap keeps a slow phone from writing for long)
    const most = Math.min(MAX_TOKENS, 32 + Math.ceil(secs * 5));
    for (let s = 0; s < most; s++) {
      const L = r.logits.dims[1], row = Float32Array.from(r.logits.data.subarray((L - 1) * V, L * V));
      for (const t of this.suppress) row[t] = -Infinity;
      for (let t = EOT + 1; t < TS0; t++) row[t] = -Infinity;
      for (let t = maxTs + 1; t < V; t++) row[t] = -Infinity;
      if (s === 0) { row[220] = -Infinity; row[EOT] = -Infinity; }
      const last = toks.length >= 1 && toks[toks.length - 1] >= TS0, pen = toks.length < 2 || toks[toks.length - 2] >= TS0;
      if (last) { if (pen) for (let t = TS0; t < V; t++) row[t] = -Infinity; else for (let t = 0; t < EOT; t++) row[t] = -Infinity; }
      const tss = toks.filter((t) => t >= TS0);
      if (tss.length) { const lim = last && !pen ? tss[tss.length - 1] : tss[tss.length - 1] + 1; for (let t = TS0; t < lim; t++) row[t] = -Infinity; }
      if (s === 0) { for (let t = 0; t < TS0; t++) row[t] = -Infinity; for (let t = TS0 + 51; t < V; t++) row[t] = -Infinity; }
      const lse = softmaxLog(row);
      let tsSum = 0, maxText = -Infinity;
      for (let t = TS0; t < V; t++) if (row[t] > -Infinity) tsSum += Math.exp(row[t] - lse);
      for (let t = 0; t < TS0; t++) if (row[t] > maxText) maxText = row[t];
      if (tsSum > 0 && Math.log(tsSum) > maxText - lse) for (let t = 0; t < TS0; t++) row[t] = -Infinity;
      let pick = 0, pv = -Infinity;
      for (let t = 0; t < V; t++) if (row[t] > pv) { pv = row[t]; pick = t; }
      const lp = row[pick] - softmaxLog(row);
      sumLp += lp;
      if (pick === EOT) break;
      toks.push(pick); probs.push(Math.exp(lp));
      // stuck going round (the same few pieces over and over: a short one ("oh, oh") more times than any song sings it,
      // a longer one three times): kept twice, and no more written
      let loop = 0;
      for (let p = 1; p <= 12 && !loop; p++) {
        const n = toks.length, reps = p <= 2 ? 6 : p <= 5 ? 4 : 3;
        if (n < reps * p) continue;
        let same = true;
        for (let i = 0; i < (reps - 1) * p && same; i++) same = toks[n - 1 - i] === toks[n - 1 - i - p];
        if (same) loop = p * (reps - 2);
      }
      if (loop) { toks.length -= loop; probs.length = toks.length; break; }
      if (s < most - 1) r = await this.step([pick], encOut, r.past);
    }
    const avgLp = sumLp / (toks.length + 1);
    // into phrases at each pair of timestamps
    const isTs = toks.map((t) => t >= TS0), segs = [];
    const cut = []; for (let i = 1; i < toks.length; i++) if (isTs[i] && isTs[i - 1]) cut.push(i);
    const single = toks.length >= 2 && !isTs[toks.length - 2] && isTs[toks.length - 1];
    let next = secs;
    if (cut.length) {
      if (single) cut.push(toks.length);
      let a = 0;
      for (const c of cut) { const part = toks.slice(a, c), pp = probs.slice(a, c); segs.push({ t0: (part[0] - TS0) * 0.02, t1: (part[part.length - 1] - TS0) * 0.02, ids: part.filter((t) => t < EOT), ps: pp.filter((_, i) => part[i] < EOT) }); a = c; }
      if (!single) next = (toks[a - 1] - TS0) * 0.02;
    } else if (toks.length) {
      const ts = toks.filter((t) => t >= TS0);
      segs.push({ t0: ts.length ? (ts[0] - TS0) * 0.02 : 0, t1: ts.length > 1 ? (ts[ts.length - 1] - TS0) * 0.02 : secs, ids: toks.filter((t) => t < EOT), ps: probs.filter((_, i) => toks[i] < EOT) });
    }
    if (next < 1 && secs >= 1) next = secs;   // (never stuck in place)
    const langOut = this.langs[li] || "";
    if (quiet > 0.6 && avgLp < -1) return { segs: [], next, lang: langOut, quiet: true, lp: avgLp };
    // anything it made up, said over and over, or barely sure of: left out
    let kept = [];
    for (const s of segs) {
      s.text = clean(decodeTokens(this.vocab, s.ids));
      if (!s.text || !s.ids.length || MADE_UP.test(s.text) || zipRatio(s.text) > 2.4) continue;
      // (a phrase it's guessing nearly all of is left out, not shown as if it were sung: a word it's unsure of in a phrase
      // it's sure of is kept, and shown as unsure)
      const sure = s.ps.reduce((a, p) => a + Math.log(Math.max(1e-6, p)), 0) / s.ps.length;
      if (sure < UNSURE_PHRASE) continue;
      // (a chorus comes round again and again; one or two words over and over every couple of seconds is it stuck)
      const same = (k) => k.text.toLowerCase() === s.text.toLowerCase();
      const short = s.text.split(" ").length <= 2;
      if (kept.length >= (short ? 2 : 4) && kept.slice(-(short ? 2 : 4)).every(same)) continue;
      kept.push(s);
    }
    if (zipRatio(kept.map((s) => s.text).join(" ")) > 3.2) kept = kept.slice(0, 1);
    if (kept.length) await this.align(kept, encOut, langTok, Math.round(n / HOP));
    // (words strewn across the music, seconds apart, aren't a line anyone sang)
    const strewn = (ws) => { if (ws.length < 3) return false; const g = ws.slice(1).map((w, k) => w.t0 - ws[k].t1).sort((x, y) => x - y); return g[g.length >> 1] > 1.5; };
    kept = kept.filter((s) => s.words && s.words.length && !(s.words.length <= 2 && s.t1 - s.t0 > 6) && !strewn(s.words));
    return { segs: kept.map(({ t0, t1, text, words, ids }) => ({ t0, t1, text, words, ids })), next, lang: langOut, quiet: false, lp: avgLp };
  }
  /** Each word's own start and end in the window (dynamic time warping through the alignment heads' attention). */
  async align(segs, encOut, langTok, nFrames) {
    const text = segs.flatMap((s) => s.ids), prompt = [SOT, langTok, TRANSCRIBE, NOTS];
    const r = await this.step([...prompt, ...text, EOT], encOut, null, true);
    const T = prompt.length + text.length + 1, F = Math.max(2, Math.min(1500, Math.floor(nFrames / 2)));
    const H = this.heads.length, w = new Float32Array(H * T * F);
    this.heads.forEach(([l, h], hi) => {
      const ca = r.out[`cross_attentions.${l}`], d = ca.data, Tn = ca.dims[2], Fn = ca.dims[3];
      for (let t = 0; t < T; t++) {
        let s = 0; const base = (h * Tn + t) * Fn;
        for (let f = 0; f < F; f++) s += d[base + f];
        for (let f = 0; f < F; f++) w[(hi * T + t) * F + f] = d[base + f] / (s || 1);   // (attention over the heard part only)
      }
    });
    // standardised over the tokens, smoothed over time (a median of 7), the heads averaged
    const M = new Float32Array(T * F), tmp = new Float32Array(F), win = new Float32Array(7);
    for (let hi = 0; hi < H; hi++) {
      for (let f = 0; f < F; f++) {
        let m = 0, v = 0;
        for (let t = 0; t < T; t++) m += w[(hi * T + t) * F + f];
        m /= T;
        for (let t = 0; t < T; t++) { const d = w[(hi * T + t) * F + f] - m; v += d * d; }
        const sd = Math.sqrt(v / T) || 1;
        for (let t = 0; t < T; t++) w[(hi * T + t) * F + f] = (w[(hi * T + t) * F + f] - m) / sd;
      }
      for (let t = 0; t < T; t++) {
        const o = (hi * T + t) * F;
        for (let f = 0; f < F; f++) {
          for (let k = -3; k <= 3; k++) { let j = f + k; if (j < 0) j = -j; if (j >= F) j = 2 * F - 2 - j; win[k + 3] = w[o + Math.max(0, Math.min(F - 1, j))]; }
          win.sort(); tmp[f] = win[3];
        }
        for (let f = 0; f < F; f++) M[t * F + f] += tmp[f] / H;
      }
    }
    // each phrase lined up within its own stretch (where Whisper put it, a second either side): one pass over the whole
    // window lets the words of a line after a long pause slide back into the quiet before it
    const dtw = (rA, rB, fA, fB) => {
      const N = rB - rA + 1, Fw = fB - fA, cost = new Float64Array((N + 1) * (Fw + 1)).fill(Infinity), tr = new Int8Array((N + 1) * (Fw + 1));
      cost[0] = 0;
      for (let j = 1; j <= Fw; j++) for (let i = 1; i <= N; i++) {
        const c0 = cost[(i - 1) * (Fw + 1) + j - 1], c1 = cost[(i - 1) * (Fw + 1) + j], c2 = cost[i * (Fw + 1) + j - 1];
        let c, t; if (c0 < c1 && c0 < c2) { c = c0; t = 0; } else if (c1 < c0 && c1 < c2) { c = c1; t = 1; } else { c = c2; t = 2; }
        cost[i * (Fw + 1) + j] = -M[(rA + i - 1) * F + fA + j - 1] + c; tr[i * (Fw + 1) + j] = t;
      }
      let i = N, j = Fw; const ti = [], fi = [];
      while (i > 0 || j > 0) {
        ti.push(i - 1); fi.push(j - 1);
        const t = i === 0 ? 2 : j === 0 ? 1 : tr[i * (Fw + 1) + j];
        if (t === 0) { i--; j--; } else if (t === 1) i--; else j--;
      }
      ti.reverse(); fi.reverse();
      const jumps = [];
      for (let k = 0; k < ti.length; k++) if (ti[k] >= 0 && (k === 0 || ti[k] !== ti[k - 1])) jumps.push((fA + Math.max(0, fi[k])) / 50);
      return jumps;
    };
    // tokens into words: a new word at a space or a mark, bytes that only make sense together kept together
    let at = prompt.length;
    for (const s of segs) {
      const words = [];
      let piece = [], pi = 0;
      const flush = (ids) => {
        let str; try { str = utf8Strict.decode(bytesOf(this.vocab, ids)); } catch { return false; }
        const mark = /^\s*[\p{P}\p{S}]+\s*$/u.test(str);
        const ps = s.ps.slice(pi, pi + ids.length); pi += ids.length;
        if (!words.length || /^\s/.test(str) || mark) words.push({ ids: [...ids], w: str, ps }); else { const w = words[words.length - 1]; w.ids.push(...ids); w.w += str; w.ps.push(...ps); }
        return true;
      };
      for (const id of s.ids) { piece.push(id); if (flush(piece)) piece = []; }
      if (piece.length) { const w = words[words.length - 1]; if (w) { w.ids.push(...piece); w.w += decodeTokens(this.vocab, piece); } }
      // (the row before a token is the one looking for it: the phrase's rows run from the one before its first token)
      const n = s.ids.length, fA = Math.max(0, Math.min(F - 2, Math.floor((s.t0 - 1) * 50))), fB = Math.max(fA + 2, Math.min(F, Math.ceil((s.t1 + 1) * 50)));
      const jumps = dtw(at - 1, at + n - 1, fA, fB);
      at += n;
      let k = 0;
      const out = [];
      for (const wd of words) {
        const a = k, b = k + wd.ids.length; k = b;
        const t0 = jumps[Math.min(a, jumps.length - 1)] ?? s.t0, t1 = jumps[Math.min(b, jumps.length - 1)] ?? s.t1;
        const text = clean(wd.w);
        if (!text) continue;
        // marks ride on the word before them
        if (/^[\p{P}\p{S}]+$/u.test(text) && out.length) { out[out.length - 1].w += text; out[out.length - 1].t1 = Math.max(out[out.length - 1].t1, t1); continue; }
        // (how sure it is of the word: its least sure piece)
        out.push({ w: text, t0, t1: Math.max(t0 + 0.08, t1), c: +Math.min(1, ...(wd.ps.length ? wd.ps : [1])).toFixed(2) });
      }
      // (the first and last word reach out to the edges of the stretch it was looked for in: either one far longer than
      // the phrase's usual word is cut to twice that, as OpenAI's own timing does)
      if (out.length) {
        const ds = out.map((x) => x.t1 - x.t0).sort((x, y) => x - y), md = Math.min(0.7, Math.max(0.15, ds[ds.length >> 1])), mx = md * 2;
        const f = out[0], l = out[out.length - 1];
        if (f.t1 - f.t0 > mx) f.t0 = f.t1 - mx;
        if (l.t1 - l.t0 > mx) l.t1 = l.t0 + mx;
      }
      // (a word is held a while when sung, never for many seconds: a long one is the music after it)
      for (let k = 0; k < out.length; k++) { const nx = out[k + 1]; if (nx) out[k].t1 = Math.min(out[k].t1, nx.t0); out[k].t1 = Math.min(out[k].t1, out[k].t0 + 2.5); }
      s.words = out;
      if (out.length) { s.t0 = out[0].t0; s.t1 = out[out.length - 1].t1; }
    }
  }
}
// music notes and stage directions out; spaces tidied
const clean = (t) => String(t || "").replace(/[♪♫♬♩]+/g, " ").replace(/^\s*[[(][^\])]*[\])]\s*$/, "").replace(/\s{2,}/g, " ").trim();
