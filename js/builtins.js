// Tracks every copy of the app has, for good: Woofer Lube by Mr FifTeam, in three ranges, in Rebassed. Made on the phone
// the first time (a smooth sine sweep, gliding up and down through its range), so nothing big is downloaded; made again
// if they're ever missing. Never uploaded to an account, never removed.
import * as store from "./store.js";

const BV = 2;                                           // (a new version here makes them again)
// (the whole track at -5 dBFS: every cycle's peak right at -5 dB, never above, no fades)
export const DB = -5;
const RATE = 8000, SECS = 180, PERIOD = 16, PEAK = Math.floor(32768 * Math.pow(10, DB / 20));
export const BUILTINS = [
  { id: "builtin-woofer-lube-12", lo: 12, hi: 22 },
  { id: "builtin-woofer-lube-23", lo: 23, hi: 33 },
  { id: "builtin-woofer-lube-34", lo: 34, hi: 44 },
].map((b) => ({ ...b, title: `Woofer Lube (${b.lo}–${b.hi} Hz) (-5dB)`, artist: "Mr FifTeam", note: "by Mr FifTeam" }));
export const isBuiltin = (t) => !!(t && (t.builtin || String(t.id || "").startsWith("builtin-")));

/** The sweep as a WAV file: the frequency glides lo -> hi -> lo every PERIOD seconds (evenly in pitch), the phase
 * unbroken, at full level the whole way (its peaks at DB, never above). It starts on a zero crossing and stops at the
 * end of a whole cycle (about SECS long), so there's no click at either end without fading. Its length in seconds too. */
export function sweep(lo, hi, secs = SECS, rate = RATE) {
  const n = Math.round(secs * rate), x = new Int16Array(n), r = hi / lo, TAU = 2 * Math.PI;
  let ph = 0, end = 0;
  for (let i = 0; i < n; i++) {
    x[i] = Math.round(Math.sin(ph) * PEAK);
    const f = lo * Math.pow(r, (1 - Math.cos((TAU * i) / rate / PERIOD)) / 2);
    ph += (TAU * f) / rate;
    if (ph >= TAU) { ph -= TAU; end = i + 1; }        // (a whole cycle done: it can stop here)
  }
  const m = end || n, buf = new ArrayBuffer(44 + m * 2), v = new DataView(buf);
  const s = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  s(0, "RIFF"); v.setUint32(4, 36 + m * 2, true); s(8, "WAVE"); s(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, m * 2, true);
  for (let i = 0; i < m; i++) v.setInt16(44 + i * 2, x[i], true);
  return { blob: new Blob([buf], { type: "audio/wav" }), secs: m / rate };
}

/** Puts in any that are missing (or from an older version). How many it put in. */
export async function ensureBuiltins() {
  let have;
  try { have = new Map((await store.listTracks()).map((t) => [t.id, t])); } catch { return 0; }
  const todo = BUILTINS.filter((b) => { const t = have.get(b.id); return !t || t.bv !== BV; });
  if (!todo.length) return 0;
  let art = null;
  try { const r = await fetch(new URL("../icons/woofer-lube.jpg", import.meta.url)); if (r.ok) art = await r.blob(); } catch {}
  let n = 0;
  const T0 = Date.now();
  for (const b of todo) {
    const old = have.get(b.id);
    const meta = { id: b.id, kind: "rebass", title: b.title, artist: b.artist, note: b.note, type: "audio/wav", fileName: `woofer-lube-${b.lo}-${b.hi}hz.wav`,
      added: (old && old.added) || T0 - BUILTINS.indexOf(b), hasArt: !!art, builtin: 1, bv: BV };
    try { const w = sweep(b.lo, b.hi); meta.size = w.blob.size; meta.duration = Math.round(w.secs * 100) / 100; await store.putTrack(meta, w.blob, art || undefined); n++; } catch {}
    await new Promise((r) => setTimeout(r, 0));        // (the app stays responsive while they're made)
  }
  return n;
}
