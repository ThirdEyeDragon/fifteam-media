// FifTeam Media - the live lyrics' listener, off the main thread. Whisper (whisper.js) and its speed-finding (hearing.js)
// on the song playing, from where it's playing on; its files (about 51 MB, models/README.txt) downloaded the first time
// and kept on the phone. Messages:
//   in:  { type: "song", key, pcm (16 kHz mono), gaps: [[a, b]...] still to hear, k (its speed, if known) }
//        { type: "from", key, t }  (moved to t: hear from there next)      { type: "stop" }
//        { type: "pace", f }  (tests only: as slow as a phone f times slower than this computer)
//   out: { type: "getting", got, total }  { type: "heard", key, from, to, segs, k, ms }  { type: "done", key, k }
//        { type: "fail", key, why, msg }
import { Whisper, highPass } from "./whisper.js";
import { Hearing } from "./hearing.js";

const ROOT = new URL("../", import.meta.url).href, CACHE = "fifteam-hear-1";
const FILES = [
  { key: "wasm", path: "vendor/ort/ort-wasm-simd-threaded.asyncify.wasm.gz", size: 7103195, also: "fifteam-sep-1" },
  { key: "enc", path: "models/whisper-enc.onnx.gz", size: 15129892 },
  { key: "dec", path: "models/whisper-dec.onnx.gz", size: 35924904 },
  { key: "meta", path: "models/whisper-base.json.gz", size: 214047 },
];
const post = (m) => self.postMessage(m);
const gunzip = async (u8) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());

async function getAll() {
  const total = FILES.reduce((a, f) => a + f.size, 0), got = new Map();
  const tell = () => post({ type: "getting", got: [...got.values()].reduce((a, b) => a + b, 0), total });
  let cache = null; try { cache = await caches.open(CACHE); } catch {}
  const out = {};
  for (const f of FILES) {
    const url = new URL(f.path, ROOT).href;
    let hit = cache ? await cache.match(url) : null;
    if (!hit && f.also) try { hit = await (await caches.open(f.also)).match(url); } catch {}
    let u8;
    if (hit) u8 = new Uint8Array(await hit.arrayBuffer());
    else {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error("download");
      const rd = res.body.getReader(), parts = []; let n = 0;
      for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; got.set(f.key, Math.min(n, f.size)); tell(); }
      u8 = new Uint8Array(n); let o = 0; for (const p of parts) { u8.set(p, o); o += p.length; }
      if (n !== f.size) throw new Error("download");
    }
    const raw = await gunzip(u8);   // (a cut-off download fails here, and is never kept)
    if (!hit && cache) try { await cache.put(url, new Response(u8)); } catch {}
    got.set(f.key, f.size); tell();
    out[f.key] = raw;
  }
  return out;
}

let W = null, loading = null;
async function model() {
  if (W) return W;
  loading ||= (async () => {
    const ort = await import(new URL("vendor/ort/ort.webgpu.min.mjs", ROOT).href);
    ort.env.wasm.wasmPaths = new URL("vendor/ort/", ROOT).href;
    const cores = navigator.hardwareConcurrency || 2;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, cores - 2)) : 1;
    ort.env.logLevel = "error";
    const f = await getAll();
    ort.env.wasm.wasmBinary = f.wasm;
    W = await Whisper.load(ort, { enc: f.enc, dec: f.dec, meta: JSON.parse(new TextDecoder().decode(f.meta)) });
    return W;
  })();
  try { return await loading; } catch (e) { loading = null; throw e; }
}

// what's still to hear, from t on first, then the rest from the start
function from(gaps, t) {
  const after = [], before = [];
  for (const [a, b] of gaps) {
    if (b <= t) before.push([a, b]);
    else if (a >= t) after.push([a, b]);
    else { after.unshift([t, b]); before.push([a, t]); }
  }
  after.sort((x, y) => x[0] - y[0]);
  return [...after, ...before];
}
let job = null, pace = 1;
/** Where to start hearing near t: the quietest moment in the second and a half before it, so a stretch never starts in
 * the middle of a word (a word cut in half is heard as another word, and everything after it lands wrong). */
function calm(pcm, t, back = 1.5) {
  const F = 320, end = Math.floor(t * 16000), start = Math.max(0, end - Math.floor(back * 16000));
  let best = end, low = Infinity;
  for (let a = start; a + F <= Math.min(end, pcm.length); a += F / 2) {
    let e = 0; for (let i = a; i < a + F; i++) e += pcm[i] * pcm[i];
    if (e < low * 0.999) { low = e; best = a + F / 2; }
  }
  return best / 16000;
}
const why = (e) => String((e && (e.message || e.name)) || e || "").replace(/\s+/g, " ").slice(0, 90);
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
async function run(j) {
  let w;
  try { w = await model(); } catch (e) { if (job === j) post({ type: "fail", key: j.key, why: /download|fetch|network/i.test(why(e)) ? "download" : "start", msg: why(e) }); return; }
  if (job !== j) return;
  const h = new Hearing(w, j.pcm);
  if (j.k) h.k = j.k;
  h.hurry = !!j.hurry;
  let q = j.gaps.filter(([a, b]) => b - a > 0.5);
  // (the words just before a stretch, if it carries straight on from one it heard: the context Whisper decides by)
  let last = { end: -9, ids: [] };
  if (j.t > 0 && q.length && Math.abs(q[0][0] - j.t) < 0.01) q[0][0] = Math.max(q[0][0] - 1.5, calm(j.pcm, j.t));
  while (q.length && job === j) {
    if (j.jump != null) { const t = Math.max(0, calm(j.pcm, j.jump)); q = from(q, t); j.jump = null; }
    const g = q[0];
    const prev = Math.abs(g[0] - last.end) < 1.5 ? last.ids : [];
    let r; const t0 = performance.now();
    try { r = await h.at(g[0], prev); } catch (e) { if (job === j) post({ type: "fail", key: j.key, why: "hear", msg: why(e) }); return; }
    if (pace > 1) await nap((performance.now() - t0) * (pace - 1));
    // (hearing slower than about half as fast as the song plays: no second listens, so it keeps up)
    { const r2 = (performance.now() - t0) / 1000 / Math.max(1, r.next - g[0]); h.hurry = h.hurry ? r2 > 0.35 : r2 > 0.5; }
    if (job !== j) return;
    last = { end: r.next, ids: r.segs.flatMap((x) => x.ids || []).slice(-64) };
    post({ type: "heard", key: j.key, from: g[0], to: Math.min(r.next, h.dur), segs: r.segs.map(({ ids, ...x }) => x), k: h.speed, ms: performance.now() - t0 });
    g[0] = r.next;
    if (g[0] >= g[1] - 0.5) q.shift();
  }
  if (job === j) post({ type: "done", key: j.key, k: h.speed });
}
self.onmessage = ({ data: m }) => {
  if (m.type === "song") {
    job = { key: m.key, pcm: highPass(m.pcm), gaps: from(m.gaps, m.t || 0), t: m.t || 0, k: m.k || 0, hurry: !!m.hurry, jump: null };
    run(job);
  } else if (m.type === "from") { if (job && job.key === m.key) job.jump = m.t; }
  else if (m.type === "stop") job = null;
  else if (m.type === "warm") model().catch((e) => post({ type: "fail", key: "", why: /download|fetch|network/i.test(why(e)) ? "download" : "start", msg: why(e) }));
  else if (m.type === "pace") pace = Math.max(1, +m.f || 1);
};
