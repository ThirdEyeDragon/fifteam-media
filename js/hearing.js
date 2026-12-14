// FifTeam Media - listening along a whole recording with Whisper (whisper.js), 30 seconds at a time from wherever it's
// asked to, and working out how fast it's really sung. A slowed song (80%, 90%: most rebasses here) is sung lower and
// slower than anything Whisper learned from, and it hears far fewer of the words; played back at the speed it was sung
// at, it hears them. So each stretch is heard at the speed that's worked best so far, and if it isn't sure, at the
// others too, the surest one kept; once one speed keeps winning, the recording is taken to be that much slowed. Every
// time it gives back is on the recording's own clock, so the words land exactly where they're sung at any speed.
//   new Hearing(whisper, pcm16k) -> await .at(seconds) -> { segs: [{ t0, t1, text, words }], next, k } (seconds)
import { SR, N_SAMPLES } from "./whisper.js";

export const SPEEDS = [1, 1.12, 1.25];
const SURE = -0.55;   // (an average log-probability this good: no need to try other speeds)

// speeding a stretch up: the top cut first (no aliasing), then read off at k times the pace
function lowPass(x, hz) {
  const w = (2 * Math.PI * hz) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * Math.SQRT1_2);
  const b0 = (1 - c) / 2 / (1 + al), b1 = (1 - c) / (1 + al), a1 = (-2 * c) / (1 + al), a2 = (1 - al) / (1 + al);
  for (let p = 0; p < 2; p++) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
  }
  return x;
}
export function speedUp(pcm, k) {
  if (k === 1) return pcm;
  const x = lowPass(Float32Array.from(pcm), 7200 / k), out = new Float32Array(Math.floor(x.length / k));
  for (let i = 0; i < out.length; i++) { const p = i * k, j = Math.floor(p), f = p - j; out[i] = x[j] * (1 - f) + (j + 1 < x.length ? x[j + 1] : 0) * f; }
  return out;
}

export class Hearing {
  constructor(whisper, pcm) {
    this.w = whisper; this.pcm = pcm; this.dur = pcm.length / SR;
    this.wins = new Map(SPEEDS.map((k) => [k, 0])); this.k = 0; this.lang = "";
  }
  /** The speed it's taken to be sung at (0 while it's still working it out). */
  get speed() { return this.k; }
  async hear(at, k) {
    const a = Math.round(at * SR), span = Math.round(N_SAMPLES * k);
    const r = await this.w.window(speedUp(this.pcm.subarray(a, Math.min(this.pcm.length, a + span)), k), this.lang);
    const map = (t) => at + t * k;
    return {
      k, lp: r.lp ?? -9, quiet: r.quiet, lang: r.lang,
      segs: r.segs.map((s) => ({ t0: map(s.t0), t1: map(s.t1), text: s.text, words: s.words.map((x) => ({ w: x.w, t0: map(x.t0), t1: map(x.t1) })) })),
      next: at + Math.max(1, r.next * k),
    };
  }
  /** What's sung from `at` on (up to about 30 s of it, longer for a slowed one). */
  async at(at) {
    const lead = this.k || [...this.wins].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
    let best = await this.hear(at, lead);
    if (best.lp < SURE || best.quiet) {
      const others = this.k ? SPEEDS.filter((k) => k !== lead && Math.abs(k - lead) < 0.15) : SPEEDS.filter((k) => k !== lead);
      for (const k of others) {
        const r = await this.hear(at, k);
        if ((r.quiet ? r.lp - 1 : r.lp) > (best.quiet ? best.lp - 1 : best.lp)) best = r;
        if (best.lp >= SURE && !best.quiet) break;
      }
      if (!best.quiet && best.segs.length) {
        this.wins.set(best.k, this.wins.get(best.k) + 1);
        const [[k1, n1], [, n2]] = [...this.wins].sort((a, b) => b[1] - a[1]);
        if (!this.k && n1 >= 2 && n1 >= n2 + 2) this.k = k1;
      }
    } else if (!this.k) {
      this.wins.set(best.k, this.wins.get(best.k) + 1);
      if (this.wins.get(best.k) >= 2) this.k = best.k;
    }
    if (!this.lang && !best.quiet && best.segs.length && best.lp > -0.8) this.lang = best.lang;
    return { segs: best.quiet ? [] : best.segs, next: best.next, k: best.k, lp: best.lp };
  }
}
