// Tracks every copy of the app has, for good, in Rebassed, by Mr FifTeam. Woofer Lube, in three ranges: made on the phone
// the first time (a smooth sine sweep, gliding up and down through its range), so nothing big is downloaded. Now Your
// Country, rebassed three ways: in the library at once, its song fetched from the app (media/) the first time it's
// played. Made again if they're ever missing. Never uploaded to an account, never removed.
import * as store from "./store.js";
import { hubOn, hubSongLinks } from "./hub.js";

const BV = 3;                                           // (a new version here makes them again)
// (the whole track at -5 dBFS: every cycle's peak right at -5 dB, never above, no fades)
export const DB = -5;
const RATE = 8000, SECS = 180, PERIOD = 16, PEAK = Math.floor(32768 * Math.pow(10, DB / 20));
export const BUILTINS = [
  { id: "builtin-woofer-lube-12", lo: 12, hi: 22 },
  { id: "builtin-woofer-lube-23", lo: 23, hi: 33 },
  { id: "builtin-woofer-lube-34", lo: 34, hi: 44 },
].map((b) => ({ ...b, title: `Woofer Lube (${b.lo}–${b.hi} Hz) (-5dB)`, artist: "Mr FifTeam", note: "by Mr FifTeam" }));
// (rebassed songs that come as files: its range, how fast, its length and size, and the file)
// (rebassed songs that come as files, all FLAC (lossless, 16-bit 44.1 kHz stereo): the newest first)
export const SONGS = [
  { id: "builtin-freak-18", title: "Freak No More (Slowed 80%, Rebass 18-23Hz -5dB)", note: "by Mr FifTeam · 80% · 18–23 Hz", src: "media/freak-no-more-18-23-slowed-v4.flac", duration: 257.83, size: 30094016, art: "icons/freak-no-more.jpg", order: 4 },
  { id: "builtin-freak-24", title: "Freak No More (Slowed 90%, Rebass 24-30Hz -5dB)", note: "by Mr FifTeam · 90% · 24–30 Hz", src: "media/freak-no-more-24-30-slowed-v4.flac", duration: 229.18, size: 27306742, art: "icons/freak-no-more.jpg", order: 4 },
  { id: "builtin-freak-26", title: "Freak No More (Rebass 26-38Hz -5dB)", note: "by Mr FifTeam · 26–38 Hz", src: "media/freak-no-more-26-38-v4.flac", duration: 206.26, size: 25062738, art: "icons/freak-no-more.jpg", order: 4 },
  { id: "builtin-luft-15", title: "99 Luftballons (Slowed 80%, Rebass 15-22Hz -5dB)", note: "by Mr FifTeam · 80% · 15–22 Hz", src: "media/99-luftballons-15-22-slowed-v4.flac", duration: 285.7, size: 33769969, art: "icons/99-luftballons.jpg", order: 3 },
  { id: "builtin-luft-23", title: "99 Luftballons (Rebass 23-33Hz -5dB)", note: "by Mr FifTeam · 23–33 Hz", src: "media/99-luftballons-23-33-v4.flac", duration: 228.56, size: 28453310, art: "icons/99-luftballons.jpg", order: 3 },
  { id: "builtin-luft-26", title: "99 Luftballons (Rebass 26-40Hz -5dB)", note: "by Mr FifTeam · 26–40 Hz", src: "media/99-luftballons-26-40-v4.flac", duration: 228.56, size: 28064999, art: "icons/99-luftballons.jpg", order: 3 },
  { id: "builtin-pinch-15", title: "Perfect Yung Pinch (Slowed 80%, Rebass 15-22Hz -5dB)", note: "by Mr FifTeam · 80% · 15–22 Hz", src: "media/perfect-yung-pinch-15-22-slowed-v4.flac", duration: 276.9, size: 24411179, art: "icons/perfect-yung-pinch.jpg", order: 2 },
  { id: "builtin-pinch-23", title: "Perfect Yung Pinch (Rebass 23-33Hz -5dB)", note: "by Mr FifTeam · 23–33 Hz", src: "media/perfect-yung-pinch-23-33-v4.flac", duration: 221.52, size: 21474180, art: "icons/perfect-yung-pinch.jpg", order: 2 },
  { id: "builtin-pinch-26", title: "Perfect Yung Pinch (Rebass 26-40Hz -5dB)", note: "by Mr FifTeam · 26–40 Hz", src: "media/perfect-yung-pinch-26-40-v4.flac", duration: 221.52, size: 21532822, art: "icons/perfect-yung-pinch.jpg", order: 2 },
  { id: "builtin-nyc-18", title: "Springsteen (Slowed 80%, Rebass 18-23Hz -5dB)", note: "by Mr FifTeam · 80% · 18–23 Hz", src: "media/springsteen-18-23-slowed-v4.flac", duration: 329.24, size: 34666546, art: "icons/now-your-country.jpg", order: 1 },
  { id: "builtin-nyc-23", title: "Springsteen (Rebass 23-32Hz -5dB)", note: "by Mr FifTeam · 23–32 Hz", src: "media/springsteen-23-32-v4.flac", duration: 263.39, size: 29634661, art: "icons/now-your-country.jpg", order: 1 },
  { id: "builtin-nyc-28", title: "Springsteen (Rebass 28-36Hz -5dB)", note: "by Mr FifTeam · 28–36 Hz", src: "media/springsteen-28-36-v4.flac", duration: 263.39, size: 29691680, art: "icons/now-your-country.jpg", order: 1 },
].map((b) => ({ ...b, artist: "Mr FifTeam", bv: 4, q: { lossless: true, codec: "FLAC", bits: 16, rate: 44100, ch: 2 } }));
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
  const n0 = await ensureSongs(have);
  const todo = BUILTINS.filter((b) => { const t = have.get(b.id); return !t || t.bv !== BV; });
  if (!todo.length) return n0;
  let art = null;
  try { const r = await fetch(new URL("../icons/woofer-lube.jpg", import.meta.url)); if (r.ok) art = await r.blob(); } catch {}
  let n = 0;
  const T0 = Date.now();
  for (const b of todo) {
    const old = have.get(b.id);
    const meta = { id: b.id, kind: "rebass", title: b.title, artist: b.artist, note: b.note, type: "audio/wav", fileName: `woofer-lube-${b.lo}-${b.hi}hz.wav`,
      added: (old && old.added) || T0 - BUILTINS.indexOf(b), hasArt: !!art, builtin: 1, bv: BV, q: { lossless: true, codec: "WAV", bits: 16, rate: RATE, ch: 1 } };
    try { const w = sweep(b.lo, b.hi); meta.size = w.blob.size; meta.duration = Math.round(w.secs * 100) / 100; await store.putTrack(meta, w.blob, art || undefined); n++; } catch {}
    await new Promise((r) => setTimeout(r, 0));        // (the app stays responsive while they're made)
  }
  return n + n0;
}
/** The rebassed songs that come as files: in the library (newest first, above Woofer Lube), their song fetched later. */
async function ensureSongs(have) {
  const todo = SONGS.filter((b) => { const t = have.get(b.id); return !t || t.bv !== b.bv; });
  if (!todo.length) return 0;
  const arts = new Map();
  let n = 0;
  const T0 = Date.now() + 1000;
  for (const b of todo) {
    if (!arts.has(b.art)) { let a = null; try { const r = await fetch(new URL("../" + b.art, import.meta.url)); if (r.ok) a = await r.blob(); } catch {} arts.set(b.art, a); }
    const art = arts.get(b.art);
    const old = have.get(b.id);
    // (an older copy, its song from another file (the MP3s before): out first, so the new file is fetched)
    if (old && old.src !== b.src) { try { await store.deleteTrack(b.id); } catch {} }
    const meta = { id: b.id, kind: "rebass", title: b.title, artist: b.artist, note: b.note, type: "audio/flac", fileName: b.src.split("/").pop(),
      added: (old && old.added) || T0 + b.order * 10 - SONGS.indexOf(b) % 3, hasArt: !!art, builtin: 1, bv: b.bv, src: b.src, size: b.size, duration: b.duration, q: b.q };
    try { await store.putTrack(meta, null, art || undefined); n++; } catch {}
  }
  return n;
}

/**
 * Where a song that comes with the app plays from: the server's private store, through a link for this account that's
 * good for a quarter of an hour (asked for all of them at once, again before they run out); the site's copy when there
 * isn't one (no server, or no store yet).
 */
const LINKS = { urls: {}, until: 0, asking: null };
const fileOf = (t) => String(t.src || "").split("/").pop();
function askLinks() {
  if (LINKS.asking) return LINKS.asking;
  LINKS.asking = (async () => {
    try { if (!(await hubOn())) return; const r = await hubSongLinks(SONGS.map(fileOf)); LINKS.urls = r.urls || {}; LINKS.until = +r.until || 0; } catch {}
  })().finally(() => { LINKS.asking = null; });
  return LINKS.asking;
}
const fresh = () => LINKS.until - Date.now() > 120e3;
/** A song's link now, if one's at hand (no waiting): for starting it inside the tap. */
export function songLinkNow(t) { if (!fresh()) { askLinks(); return ""; } return LINKS.urls[fileOf(t)] || store.songUrl(t); }
/** A song's link (asked for if there isn't a fresh one). */
export async function songLink(t) { if (!fresh()) await askLinks(); return (fresh() && LINKS.urls[fileOf(t)]) || store.songUrl(t); }
export const warmSongLinks = () => askLinks();

/**
 * The songs that come as files, brought down by the app itself while it's open, one at a time, into a store of their own
 * that updates keep: each comes down once, ever. (Not by the offline worker: phones stop it long before a file this big
 * is down on a slow connection.) One being played straight from the site comes first, and nothing else comes down until
 * it has; they carry on where they were the next time the app opens. A phone with no room left for them keeps none, and
 * plays them from the site.
 */
const W = { want: "", ready: true, cur: null, running: null };
/** A song that isn't on the phone yet is being played from the site: nothing else comes down until all of it is here
 * (on a slow connection, a car's say, anything fetched alongside takes from the song, and the music runs dry: cuts). */
export function playingFromSite(id) { W.want = id; W.ready = false; if (W.cur) W.cur.ac.abort(); }
/** ...and all of it is here now (or it's paused, finished, or a song on the phone plays instead): the rest can come. */
export function playingAhead() { W.ready = true; }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function bring() {
  const c = await caches.open(store.SONG_CACHE), want = new Set(SONGS.map((b) => store.songUrl(b)));
  // (a song no longer with the app: gone from here too)
  for (const r of await c.keys()) if (!want.has(r.url)) await c.delete(r);
  // (an older version kept them in the library's store: moved over, not fetched again)
  for (const b of SONGS) {
    const old = await store.getBlob(b.id).catch(() => null);
    if (!old) continue;
    if (old.size === b.size && !(await store.cachedSong(b))) { try { await c.put(store.songUrl(b), new Response(old, { headers: { "Content-Type": "audio/flac" } })); } catch { continue; } }
    try { await store.deleteBlob(b.id); } catch {}
  }
  const left = [];
  for (const b of SONGS) if (!(await store.cachedSong(b))) left.push(b);
  let n = 0, bad = 0;
  while (left.length) {
    // (never while a song streams from the site: it would share the connection with the music)
    while (!W.ready) await wait(1000);
    const k = Math.max(0, left.findIndex((b) => b.id === W.want)), b = left[k];
    try { const e = await navigator.storage.estimate(); if (e.quota && e.quota - e.usage < b.size * 3) return n; } catch {}
    const ac = new AbortController(); W.cur = { id: b.id, ac };
    let blob = null, stopped = false;
    try { if (!W.ready) throw new Error("streaming"); const r = await fetch(await songLink(b), { signal: ac.signal, priority: "low" }); if (r.ok) blob = await r.blob(); } catch { stopped = ac.signal.aborted || !W.ready; }
    W.cur = null;
    if (stopped) continue;
    if (!blob || blob.size !== b.size) { if (++bad >= 4) return n; await wait(6000 * bad); continue; }
    try { await c.put(store.songUrl(b), new Response(blob, { headers: { "Content-Type": "audio/flac" } })); } catch { return n; }   // (no room)
    left.splice(left.indexOf(b), 1); n++; bad = 0;
  }
  return n;
}
export function preloadSongs() {
  if (!("caches" in window)) return Promise.resolve(0);
  // (one copy of the app at a time brings them down)
  W.running = W.running || (navigator.locks ? navigator.locks.request("fifteam-songs", bring) : bring()).catch(() => 0).finally(() => { W.running = null; });
  return W.running;
}
