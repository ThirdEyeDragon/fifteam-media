// Live lyrics (Settings, under Radio mode): the words of whatever's playing, heard from the sound itself as it plays
// (Whisper, on the phone: lyrics-worker.js), not looked up anywhere: a song nobody's heard of, a voice note, someone
// talking, all the same. It listens from where the song is playing, about half a minute ahead at a time, and works
// out how slowed a song is from how it sounds, so every word lands where it's sung. What it heard is kept on the phone
// by the song's own id, so a song plays its words straight away the next time.
//   On the Player: the line being sung over the cover, each word filling in as it's sung, the next one waiting below.
// When nobody's singing for a while the words step aside and the cover comes back into focus, until just before the
// next line.
import { $, bus, toast } from "./ui.js";
import * as store from "./store.js";

const KEY = "fifteam-lyrics", STORE = "fifteam-heard-1", KEEP = 80, SR = 16000;
const LEAD = 0.08;          // (a word lights a touch early: the eye is slower than the ear)
const REST_GAP = 4.5;       // a gap this long between lines: the cover comes back
const BACK_IN = 1.1;        // and the next line comes back this long before it's sung
const MAX_CHARS = 34;
const UNSURE = 0.35;        // a word it gave less than this chance: shown as a guess
export const DOWNLOAD_MB = 58;
export const lyricsOn = () => { try { return localStorage.getItem(KEY) === "on"; } catch { return false; } };
export function setLyrics(on) {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch {}
  if (on) { worker().postMessage({ type: "warm" }); want(L.track); }
  else { clear(); if (L.w) L.w.postMessage({ type: "stop" }); L.failWhy = ""; L.getting = ""; note(); }
}
/** Whether the listener's files are on the phone already. */
export async function lyricsReady() {
  try { return !!(await (await caches.open("fifteam-hear-1")).match(new URL("../models/whisper-dec.onnx.gz", import.meta.url).href)); } catch { return false; }
}
/** How it's doing, in a few words (Settings shows it under the switch): what went wrong, if anything did. */
export function lyricsStatus() {
  if (!lyricsOn()) return "";
  if (L.failWhy) return L.failWhy;
  if (L.getting) return L.getting;
  return "";
}

// ---------------------------------------------------------------------------------------------------- what was heard
const RATE = "fifteam-lyrics-rate";
const L = { track: null, key: "", audio: null, w: null, segs: [], lines: [], cover: [], k: 0, done: false, hearing: 0, jumped: 0, i: -2, rest: true, raf: 0, els: [], note: "", n: 0,
  fail: "", failWhy: "", getting: "", rate: (() => { try { return +localStorage.getItem(RATE) || 0; } catch { return 0; } })() };
// how far ahead of the song it starts listening when it has to catch up: as long as this phone takes to hear a stretch
const lead = () => Math.max(2, Math.min(90, (L.rate || 0.3) * 34 + 1.5));
const urlOf = (key) => new URL(`../__heard/${encodeURIComponent(key)}`, import.meta.url).href;
async function readHeard(key) {
  try { const r = await (await caches.open(STORE)).match(urlOf(key)); return r ? await r.json() : null; } catch { return null; }
}
// (one wait per song: moving on to the next song never loses the last of what was heard of this one)
const saves = new Map();
function saveSoon() {
  const key = L.key, rec = { segs: L.segs, cover: L.cover, k: L.k, done: L.done };
  clearTimeout(saves.get(key));
  saves.set(key, setTimeout(async () => {
    saves.delete(key);
    try {
      const c = await caches.open(STORE);
      await c.put(urlOf(key), new Response(JSON.stringify(rec), { headers: { "Content-Type": "application/json" } }));
      const keys = await c.keys();
      for (const old of keys.slice(0, Math.max(0, keys.length - KEEP))) await c.delete(old);
    } catch {}
  }, 800));
}
/** [a, b] intervals, joined where they touch. */
export function addCover(cover, a, b) {
  const all = [...cover, [a, b]].sort((x, y) => x[0] - y[0]), out = [];
  for (const iv of all) { const last = out[out.length - 1]; if (last && iv[0] <= last[1] + 0.05) last[1] = Math.max(last[1], iv[1]); else out.push([iv[0], iv[1]]); }
  return out;
}
const covered = (t) => L.cover.some(([a, b]) => t >= a && t < b);
/** What's not heard yet, in [0, dur]. */
export function gapsOf(cover, dur) {
  const out = []; let at = 0;
  for (const [a, b] of cover) { if (a > at + 0.5) out.push([at, Math.min(a, dur)]); at = Math.max(at, b); }
  if (dur > at + 0.5) out.push([at, dur]);
  return out;
}
/** Phrases into lines for the screen: a long one split where the singer breathes (the widest gap near the middle). */
export function linesOf(segs) {
  const out = [];
  const split = (words) => {
    const n = words.map((w) => w.w).join(" ").length;
    if (n <= MAX_CHARS || words.length < 4) { out.push({ t0: words[0].t0, t1: words[words.length - 1].t1, words }); return; }
    let best = 1, score = -Infinity, acc = 0;
    for (let k = 1; k < words.length; k++) {
      acc += words[k - 1].w.length + 1;
      const s = -Math.abs(acc - n / 2) / n + Math.min(1, (words[k].t0 - words[k - 1].t1) / 0.6) * 0.25 + (/[,.;:!?]$/.test(words[k - 1].w) ? 0.2 : 0);
      if (s > score) { score = s; best = k; }
    }
    split(words.slice(0, best)); split(words.slice(best));
  };
  for (const s of [...segs].sort((a, b) => a.t0 - b.t0)) if (s.words && s.words.length) split(s.words);
  return out;
}
/** Phrases with only their words that land outside what's already heard. */
export function trimTo(segs, cover) {
  const inside = (t) => cover.some(([a, b]) => t >= a && t < b), out = [];
  for (const s of segs) {
    const words = (s.words || []).filter((w) => !inside((w.t0 + w.t1) / 2));
    if (!words.length) continue;
    out.push(words.length === s.words.length ? s : { ...s, t0: words[0].t0, t1: words[words.length - 1].t1, text: words.map((w) => w.w).join(" "), words });
  }
  return out;
}
function took(m) {
  if (m.key !== L.key) return;
  if (m.type === "heard") {
    // (only the words of stretches not heard before: where a stretch runs on into one already heard, the same words
    // twice would be two lines at once, and the wrong one could show)
    const fresh = trimTo(m.segs, L.cover);
    L.cover = addCover(L.cover, m.from, m.to);
    L.segs = [...L.segs, ...fresh].sort((a, b) => a.t0 - b.t0);
    L.lines = linesOf(L.segs); L.k = m.k || L.k;
    // (a stretch it was already hearing when the song moved: kept, but it isn't where it's listening now)
    if (L.want == null || (m.from >= L.want - 2 && m.from <= L.want + 0.5)) { L.want = null; L.hearing = m.to; }
    // (how long this phone takes to hear a second of song: how far ahead it has to start when it falls behind)
    if (m.ms > 0 && m.to - m.from > 3) { const r = m.ms / 1000 / (m.to - m.from); L.rate = L.rate ? L.rate * 0.6 + r * 0.4 : r; try { localStorage.setItem(RATE, L.rate.toFixed(3)); } catch {} }
    L.failWhy = ""; L.i = -2; saveSoon(); kick(); note();
  } else if (m.type === "done") { L.done = true; L.k = m.k || L.k; L.hearing = Infinity; saveSoon(); note(); }
}

// ---------------------------------------------------------------------------------------------------- the listener
function worker() {
  if (L.w) return L.w;
  L.w = new Worker(new URL("./lyrics-worker.js", import.meta.url), { type: "module" });
  L.w.onmessage = ({ data: m }) => {
    if (m.type === "getting") { L.getting = m.got >= m.total ? "" : `Getting lyrics ready ${Math.floor((m.got / m.total) * 100)}%`; note(); return; }
    if (m.type === "fail") { failed(m.why === "download" ? "Lyrics couldn't download. Are you online?" : "Lyrics couldn't start on this phone", m.msg); L.getting = ""; note(); return; }
    took(m);
  };
  L.w.onerror = (e) => { failed("Lyrics couldn't start on this phone", (e && e.message) || "worker"); note(); };
  return L.w;
}
/** Something went wrong: said on the cover (and why, in Settings under the switch). */
function failed(text, why) {
  L.fail = text;
  L.failWhy = `${text.replace(/^Lyrics /, "").replace(/\.[^.]*$/, "")}${why ? ` (${String(why).slice(0, 90)})` : ""}`.replace(/^./, (c) => c.toUpperCase());
}
/** The song as 16 kHz mono, the way the listener takes it: the phone's own copy if there is one; else fetched from where
 * it's playing from (and a song that comes with the app kept as the phone's copy, so it's never fetched twice). */
async function soundOf(t, src) {
  let blob = null;
  try { blob = await store.localBlob(t); } catch {}
  let buf;
  if (blob) buf = await blob.arrayBuffer();
  else {
    const r = await fetch(src);
    if (!r.ok) throw new Error("song");
    buf = await r.arrayBuffer();
    if (t.src && t.size && buf.byteLength === t.size) try { await (await caches.open(store.SONG_CACHE)).put(store.songUrl(t), new Response(buf.slice(0), { headers: { "Content-Type": t.type || "audio/flac" } })); } catch {}
  }
  const ab = await new OfflineAudioContext(1, 1, SR).decodeAudioData(buf);
  const out = new Float32Array(ab.length), n = ab.numberOfChannels;
  for (let c = 0; c < n; c++) { const d = ab.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += d[i] / n; }
  return out;
}
async function want(t) {
  clear();
  L.track = t; L.key = ""; const n = ++L.n;
  if (!t || !lyricsOn() || t.kind === "tone" || !L.audio) return;
  const key = String(t.id || "");
  if (!key) return;
  L.key = key;
  const kept = await readHeard(key);
  if (n !== L.n) return;
  if (kept) { L.segs = kept.segs || []; L.cover = kept.cover || []; L.k = kept.k || 0; L.done = !!kept.done; L.lines = linesOf(L.segs); kick(); }
  if (L.done) { note(); return; }
  L.listening = true; note();
  let pcm;
  try { pcm = await soundOf(t, L.audio.src || L.audio.currentSrc); }
  catch (e) { if (n === L.n) { failed("Lyrics couldn't read this song", e && (e.message || e.name)); L.listening = false; note(); } return; }
  if (n !== L.n || !lyricsOn()) return;
  const dur = pcm.length / SR;
  // (from where it's playing; on a phone that hears slower than the song plays, a little ahead of that)
  const t0 = Math.min(Math.max(0, dur - 5), L.audio.currentTime + (L.rate > 0.45 && L.audio.currentTime + lead() < dur - 10 ? lead() : 0));
  L.hearing = t0;
  // (a phone already known to hear slower than about half as fast as songs play: each stretch heard once from the start)
  worker().postMessage({ type: "song", key, pcm, gaps: gapsOf(L.cover, dur), t: t0, k: L.k, hurry: L.rate > 0.5 }, [pcm.buffer]);
}
/** Moved somewhere it hasn't heard yet, or it's fallen behind: it listens from far enough ahead of the song to be there
 * first (as far as this phone takes to hear a stretch). */
function follow() {
  note();
  if (!L.key || L.done || !L.w || !L.audio || L.fail) return;
  const t = L.audio.currentTime;
  if (covered(t + 0.5) || performance.now() - L.jumped < 2500) return;
  // (it's on its way here: the stretch it's hearing now starts just before, and it'll be done before the song gets far)
  if (t >= L.hearing - 1 && t < L.hearing + Math.max(4, 30 - lead())) return;
  if (L.hearing > t && L.hearing < t + lead() + 30) return;
  L.jumped = performance.now(); L.hearing = L.want = t + lead();
  L.w.postMessage({ type: "from", key: L.key, t: L.hearing });
}
/** The quiet line under the words: getting ready, listening, or what went wrong. */
function note() {
  if (!L.audio) return;
  const t = L.audio.currentTime;
  const listening = lyricsOn() && L.key && L.listening && !L.done && !covered(t) && !L.lines.some((l) => l.t0 <= t + 3 && l.t1 >= t - 1);
  setNote(!lyricsOn() ? "" : L.getting || L.fail || (listening ? "Listening" : ""));
}

// ---------------------------------------------------------------------------------------------------- showing them
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const shown = () => location.hash === "#player" || location.hash === "";
const view = () => document.getElementById("view-player");
function box() {
  let b = document.getElementById("np-lyrics");
  if (!b) { b = h("div", "lyr rest"); b.id = "np-lyrics"; b.setAttribute("aria-hidden", "true"); $("art-stage").append(b); }
  return b;
}
function setNote(text) {
  L.note = text;
  const b = box(); let e = b.querySelector(".lyr-note");
  if (!text) { e?.remove(); return; }
  if (!e) { e = h("div", "lyr-note"); b.append(e); }
  e.textContent = text;
}
function clear() {
  cancelAnimationFrame(L.raf); L.raf = 0; L.want = null;
  if (L.w && L.key) L.w.postMessage({ type: "stop" });
  L.segs = []; L.lines = []; L.cover = []; L.k = 0; L.done = false; L.i = -2; L.els = []; L.rest = true; L.fail = ""; L.listening = false;
  const b = document.getElementById("np-lyrics");
  if (b) { for (const e of [...b.children]) if (!e.classList.contains("lyr-note")) e.remove(); b.classList.add("rest"); }
  view()?.classList.remove("lyr-on");
}
/** The line at t: the last one started (or about to). -1 before the first. */
function lineAt(t) { let lo = 0, hi = L.lines.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (L.lines[m].t0 <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
function lineEl(i) {
  const x = L.lines[i], e = h("div", "lyr-ln");
  // (a word it wasn't sure of is shown softer: a guess never looks as certain as what it heard plainly)
  x.words.forEach((w, k) => { const s = h("span", w.c != null && w.c < UNSURE ? "lyr-w unsure" : "lyr-w", w.w); s.style.setProperty("--k", String(k)); s._w = w; s._s = -1; e.append(s, " "); });
  return e;
}
const place = (e, cls) => { e.className = e.className.replace(/\b(enter|next|now|past|gone|settled)\b/g, "").replace(/\s+/g, " ").trim() + " " + cls; };
const fill = (e) => { for (const w of e.querySelectorAll(".lyr-w")) { w.style.setProperty("--p", "1"); mark(w, 2); } };
// each word: waiting (0), being sung (1), sung (2); the class changes only when that does, so the browser restyles a
// word a couple of times a line, not every frame
const mark = (w, st) => { if (w._s === st) return; w._s = st; w.classList.toggle("sing", st === 1); w.classList.toggle("sung", st === 2); };
function setLine(i, jump) {
  const b = box();
  if (jump || Math.abs(i - L.i) > 1 || i < L.i) {
    for (const e of L.els) e.remove();
    L.els = [];
    for (const k of [i - 1, i, i + 1]) {
      if (k < 0 || k >= L.lines.length) continue;
      const e = lineEl(k); e._i = k;
      place(e, k < i ? "past" : k === i ? (jump === "in" ? "now" : "now settled") : "next");
      if (k < i) fill(e);
      b.append(e); L.els.push(e);
    }
  } else if (i > L.i) {
    for (const e of L.els) {
      if (e._i < i - 1) { place(e, "gone"); setTimeout(() => e.remove(), 700); }
      else if (e._i === i - 1) { place(e, "past"); fill(e); }
      else if (e._i === i) place(e, "now");
    }
    L.els = L.els.filter((e) => e._i >= i - 1);
    if (!L.els.some((e) => e._i === i) && i < L.lines.length) { const e = lineEl(i); e._i = i; place(e, "enter"); b.append(e); L.els.push(e); requestAnimationFrame(() => requestAnimationFrame(() => place(e, "now"))); }
    if (i + 1 < L.lines.length) { const e = lineEl(i + 1); e._i = i + 1; place(e, "enter"); b.append(e); L.els.push(e); requestAnimationFrame(() => requestAnimationFrame(() => place(e, "next"))); }
  }
  L.i = i;
}
function setRest(on) {
  if (L.rest === on) return;
  L.rest = on;
  view()?.classList.toggle("lyr-on", !on);
  box().classList.toggle("rest", on);
}
function frame() {
  L.raf = 0;
  if (!L.audio) return;
  if (shown() && L.lines.length) {
    const t = L.audio.currentTime + LEAD;
    let i = lineAt(t);
    const cur = L.lines[i], nx = L.lines[i + 1];
    // nobody singing for a while: the cover; the next line back just before it's sung
    const soon = !!nx && nx.t0 - t <= BACK_IN;
    const over = i < 0 || t > cur.t1 + 0.9;
    const resting = !soon && over && (i < 0 || !nx || nx.t0 - cur.t1 >= REST_GAP);
    if (soon && over) i += 1;
    const was = L.rest;
    setRest(resting);
    if (!resting && i !== L.i) setLine(i, L.i === -2 || was ? "in" : false);
    const now = L.els.find((e) => e._i === L.i);
    if (now) {
      const ws = now.querySelectorAll(".lyr-w");
      ws.forEach((w, k) => {
        const { t0, t1 } = w._w, p = t <= t0 ? 0 : t >= t1 ? 1 : (t - t0) / Math.max(0.05, t1 - t0);
        w.style.setProperty("--p", p.toFixed(3));
        // (lit a moment past its end, so a quick word still shows, but never once the next one's begun: one word at a time)
        const nx = ws[k + 1] && ws[k + 1]._w, end = Math.min(t1 + 0.12, nx ? nx.t0 : Infinity);
        mark(w, t < t0 ? 0 : t < end ? 1 : 2);
      });
    }
  }
  if (!L.audio.paused && shown()) L.raf = requestAnimationFrame(frame);
}
const kick = () => { if (!L.raf && L.lines.length) L.raf = requestAnimationFrame(frame); };

export function initLyrics(audio) {
  L.audio = audio;
  bus.on("now", (t) => want(t));
  audio.addEventListener("play", kick);
  audio.addEventListener("timeupdate", () => { kick(); follow(); });
  audio.addEventListener("seeked", () => { L.i = -2; kick(); follow(); });
  addEventListener("hashchange", kick);
}
export const lyrics = { state: L, want, linesOf, addCover, gapsOf, trimTo, lineAt: (t) => lineAt(t) };
