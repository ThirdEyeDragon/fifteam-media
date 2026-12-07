// node test/dsp.test.mjs - the engine's building blocks: the sliding minimum, WAV files, and a slowed + reverbed rebass
// (the same bass notes at the slowed times, the song touched only inside the range, no clipping).
import { slidingMin, encodeWav, slowDown, freeverb, rebassMix, mixMono, truePeak, linToDb } from "../js/dsp.js";
import { analyzeBassLine, planMapping, renderBass } from "../js/bassline.js";
import { trap, SR } from "./songs.mjs";

let failed = false;
const check = (ok, what) => { if (!ok) { failed = true; console.log("  FAIL:", what); } };
let seed = 3; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
{
  const x = Float32Array.from({ length: 500 }, () => rnd()), m = slidingMin(x, 7);
  let ok = true;
  for (let i = 0; i < x.length; i++) { let b = 1e9; for (let j = Math.max(0, i - 7); j <= Math.min(x.length - 1, i + 7); j++) b = Math.min(b, x[j]); if (b !== m[i]) ok = false; }
  console.log("slidingMin matches brute force:", ok); check(ok, "slidingMin");
}
{
  const n = 4410, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = 0.9 * Math.sin(i / 7); R[i] = -L[i]; }
  const b = Buffer.from(encodeWav([L, R], SR, 16)), d = new Int16Array(b.buffer.slice(44));
  let pk = 0; for (const v of d) pk = Math.max(pk, Math.abs(v));
  console.log(`WAV: ${b.length} bytes, peak ${(pk / 32768).toFixed(3)}`); check(Math.abs(pk / 32768 - 0.9) < 0.002, "WAV level");
}
{
  const T = trap(16), speed = 0.8;
  const an = analyzeBassLine(mixMono([T.L, T.R]), SR);
  const slowed = freeverb(slowDown([T.L, T.R], speed), SR);
  const plan = planMapping(an, 25, 45, speed);
  const { bass, peak } = renderBass(an, plan, SR, slowed[0].length, speed);
  const { out, stats } = rebassMix(slowed, bass, peak, SR, { bassDb: -4, band: [25, 45] });
  // the new bass notes start where the song's do, at the slowed times
  let first = an.notes[0].on / speed, s = Math.floor((first - 0.05) * SR), onset = -1;
  for (; s < bass.length; s++) if (Math.abs(bass[s]) > 0.05 * peak) { onset = s / SR; break; }
  console.log(`slowed 80% + reverb: ${an.notes.length} notes, first at ${first.toFixed(3)} s slowed, new bass starts ${onset.toFixed(3)} s | ${plan.describe} | bass ${stats.bassActualDb.toFixed(2)} dBFS, song ${stats.songDb.toFixed(2)} dB, held ${stats.heldPct.toFixed(1)}%, true peak ${stats.truePeakDb.toFixed(2)}, clipped ${stats.clipped}`);
  check(Math.abs(onset - first) < 0.012 && stats.clipped === 0 && Math.abs(stats.bassActualDb + 4) < 0.02, "slowed rebass");
}
// the new bass at exactly its level (-3 dB: a sine peaking at -3 dBFS), the song making room for it: the voice (220 Hz,
// 1 kHz) keeps its balance, at one level throughout (no pumping); the song's own sub (50 Hz, under 90 Hz) gone, so
// nothing plays as bass but the range chosen
{
  const sr = 48000, n = sr * 6, L = new Float32Array(n), R = new Float32Array(n), bass = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    L[i] = R[i] = 0.25 * Math.sin(2 * Math.PI * 220 * t) + 0.15 * Math.sin(2 * Math.PI * 1000 * t) + 0.2 * Math.sin(2 * Math.PI * 50 * t);
    bass[i] = Math.sin(2 * Math.PI * 35 * t);
  }
  const quad = Float32Array.from(bass, (_, i) => Math.cos(2 * Math.PI * 35 * i / sr));
  const { out, stats } = rebassMix([L, R], bass, 1, sr, { bassDb: -3, band: [25, 45], quad });
  const lvl = (x, f) => { let re = 0, im = 0; for (let i = sr; i < n - sr; i++) { re += x[i] * Math.cos(2 * Math.PI * f * i / sr); im += x[i] * Math.sin(2 * Math.PI * f * i / sr); } return 2 * Math.hypot(re, im) / (n - 2 * sr); };
  const d = (f) => 20 * Math.log10(lvl(out[0], f) / lvl(L, f)), bassAt = 20 * Math.log10(lvl(out[0], 35));
  console.log(`the song kept: 220 Hz ${d(220).toFixed(3)} dB, 1 kHz ${d(1000).toFixed(3)} dB (its level ${stats.songLevelDb.toFixed(2)} dB, most out of any 400 ms ${stats.worstDipDb.toFixed(2)} dB) | its own 50 Hz sub ${d(50).toFixed(1)} dB | the new bass at 35 Hz ${bassAt.toFixed(2)} dBFS (set −3) | true peak ${stats.truePeakDb.toFixed(3)}, clipped ${stats.clipped}`);
  check(Math.abs(d(220) - d(1000)) < 0.05 && Math.abs(d(220) - stats.songLevelDb) < 0.35 && stats.worstDipDb > -0.35 && d(50) < -40 && Math.abs(bassAt + 3) < 0.05 && stats.clipped === 0 && stats.truePeakDb <= -0.099,
    "the bass at exactly -3 dB; the voice at one level (its balance kept, no dips); the song's own sub gone");
}
console.log(failed ? "FAIL" : "PASS");
process.exit(failed ? 1 : 0);
