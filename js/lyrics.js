// Live lyrics (Settings, under Radio mode): the words of the song playing, in time with it, over the cover on the
// Player. They come from LRCLIB (lrclib.net, free and open, no account), found by the song's title, artist and
// length; a rebassed song is looked up as the song it came from (slowed, its lines come later by as much). Each line
// floats up into place a word at a time and lights up as it's sung, the one before drifting off above. Kept on the
// phone once found, so a song plays its lyrics again without the internet.
import { $, bus } from "./ui.js";

const KEY = "fifteam-lyrics", CACHE = "fifteam-lyrics-cache", MISS_MS = 24 * 3600e3, LEAD = 0.18;
const API = "https://lrclib.net/api", CLIENT = "FifTeam Media (https://thirdeyedragon.github.io/fifteam-media/)";
export const lyricsOn = () => { try { return localStorage.getItem(KEY) === "on"; } catch { return false; } };
export function setLyrics(on) {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch {}
  if (on) want(L.track); else clear();
}

// ---------------------------------------------------------------------------------------------------- finding them
const NOISE = /\b(re-?bass(ed)?|bass|slowed|reverb|sped up|nightcore|official|video|audio|lyrics?|visuali[sz]er|remaster(ed)?|hq|hd|4k|explicit|clean|prod\.?|\d+\s*db)\b/i;
/** The title as the song is known: without "(Rebass ...)", "[Official Video]", "(Slowed 85%)" and the like. */
export function cleanTitle(s) {
  let t = String(s || "").replace(/\.(mp3|m4a|flac|wav|aiff?|ogg|opus|aac)$/i, "");
  t = t.replace(/[([{]([^)\]}]*)[)\]}]/g, (m, inner) => (NOISE.test(inner) ? "" : m));
  return t.replace(/\s+-\s*$/, "").replace(/\s{2,}/g, " ").trim();
}
const noFeat = (s) => s.replace(/\s*[([]?\s*(feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]?/i, "").trim();
/** How much slower a rebass plays than the song (its name says "Slowed 85%"): 1 if it isn't. */
export function speedOf(t) { const m = /slowed\s+(\d{2,3})\s*%/i.exec((t && t.title) || ""); return m ? Math.min(1, Math.max(0.5, +m[1] / 100)) : 1; }
/** What to look a song up by: { title, artist, album, dur } (or null for a tone). */
export function lookupOf(t) {
  if (!t || t.kind === "tone") return null;
  let title = cleanTitle(t.title), artist = String(t.artist || "").trim();
  if (!artist && / - /.test(title)) { const [a, ...b] = title.split(" - "); artist = a.trim(); title = b.join(" - ").trim(); }
  if (!title) return null;
  const album = t.album && !/^(rebassed|fifteam media|tones)$/i.test(t.album) ? String(t.album) : "";
  return { title, artist, album, dur: t.duration ? Math.round(t.duration * speedOf(t)) : 0 };
}
/** LRC text as lines in time: [{ t (seconds), text }] ("" between verses). */
export function parseLrc(lrc) {
  const out = [];
  for (const raw of String(lrc || "").split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, "").replace(/<\d+:\d+(?:\.\d+)?>/g, "").trim();
    for (const s of stamps) out.push({ t: +s[1] * 60 + parseFloat(s[2].replace(":", ".")), text });
  }
  return out.sort((a, b) => a.t - b.t);
}
const keyOf = (q) => [q.title, q.artist, q.dur].join("|").toLowerCase();
function cacheGet(k) { try { return (JSON.parse(localStorage.getItem(CACHE) || "{}") || {})[k] || null; } catch { return null; } }
function cachePut(k, v) {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE) || "{}") || {};
    c[k] = { ...v, at: Date.now() };
    const keys = Object.keys(c).sort((a, b) => c[b].at - c[a].at);
    for (const old of keys.slice(60)) delete c[old];
    localStorage.setItem(CACHE, JSON.stringify(c));
  } catch {}
}
let waitTill = 0;
async function ask(path, params) {
  if (Date.now() < waitTill) throw new Error("busy");
  const u = new URL(API + path);
  for (const [k, v] of Object.entries(params)) if (v !== "" && v != null) u.searchParams.set(k, String(v));
  const r = await fetch(u, { headers: { "Lrclib-Client": CLIENT } });
  if (r.status === 404) return null;
  if (r.status === 429) { waitTill = Date.now() + (+r.headers.get("Retry-After") || 60) * 1000 * (1 + Math.random() * 0.3); throw new Error("busy"); }
  if (!r.ok || !/json/.test(r.headers.get("Content-Type") || "")) throw new Error("lyrics " + r.status);
  return r.json();
}
/** A song's lyrics: { synced: [{ t, text }], plain } from the phone, else LRCLIB; null if there are none. */
export async function findLyrics(q) {
  const k = keyOf(q), kept = cacheGet(k);
  if (kept && (kept.s || kept.p)) return { synced: parseLrc(kept.s), plain: kept.p || "" };
  if (kept && Date.now() - kept.at < MISS_MS) return null;
  let rec = null;
  if (q.artist) rec = await ask("/get", { track_name: q.title, artist_name: q.artist, album_name: q.album, duration: q.dur >= 1 && q.dur <= 3600 ? q.dur : "" });
  if (!rec || (!rec.syncedLyrics && !rec.plainLyrics)) {
    const list = await ask("/search", q.artist ? { track_name: noFeat(q.title), artist_name: q.artist } : { q: noFeat(q.title) });
    if (Array.isArray(list) && list.length) {
      const off = (x) => (q.dur ? Math.abs((x.duration || 0) - q.dur) : 0);
      const pick = (ok) => list.filter(ok).sort((a, b) => off(a) - off(b))[0];
      rec = pick((x) => x.syncedLyrics && off(x) <= 3) || pick((x) => x.syncedLyrics && off(x) <= 12) || pick((x) => x.plainLyrics) || null;
    }
  }
  const s = (rec && rec.syncedLyrics) || "", p = (rec && rec.plainLyrics) || "";
  cachePut(k, { s, p });
  return s || p ? { synced: parseLrc(s), plain: p } : null;
}

// ---------------------------------------------------------------------------------------------------- showing them
const L = { track: null, audio: null, lines: null, plain: "", speed: 1, i: -2, raf: 0, els: [], words: [], ask: 0 };
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const shown = () => location.hash === "#player" || location.hash === "";
function box() {
  let b = document.getElementById("np-lyrics");
  if (!b) { b = h("div", "lyr"); b.id = "np-lyrics"; b.setAttribute("aria-live", "off"); $("art-stage").append(b); }
  return b;
}
function clear() {
  cancelAnimationFrame(L.raf); L.raf = 0;
  L.lines = null; L.plain = ""; L.i = -2; L.els = [];
  const b = document.getElementById("np-lyrics"); if (b) b.replaceChildren();
  document.getElementById("view-player")?.classList.remove("lyr-on", "lyr-plain");
}
async function want(t) {
  clear();
  L.track = t;
  if (!t || !lyricsOn()) return;
  const q = lookupOf(t); if (!q) return;
  const n = ++L.ask;
  let got = null;
  try { got = await findLyrics(q); } catch { return; }
  if (n !== L.ask || L.track !== t || !lyricsOn() || !got) return;
  L.speed = speedOf(t);
  if (got.synced.some((x) => x.text)) { L.lines = got.synced; start(); }
  else if (got.plain) showPlain(got.plain);
}
/** No timing to go by: the words as they are, to scroll through. */
function showPlain(text) {
  const b = box(); b.replaceChildren();
  const sc = h("div", "lyr-plainbox");
  for (const ln of text.split(/\r?\n/)) sc.append(h("p", ln.trim() ? "" : "gap", ln.trim() || " "));
  b.append(sc);
  document.getElementById("view-player")?.classList.add("lyr-on", "lyr-plain");
}

/** The line at t (seconds into the song): its index, -1 before the first (shown as a pause). */
function lineAt(t) { let lo = 0, hi = L.lines.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (L.lines[m].t <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
/** A line, its words ready to float in (a pause between verses: three dots). */
function lineEl(i) {
  const x = L.lines[i], e = h("div", "lyr-ln");
  if (!x || !x.text) { e.classList.add("dots"); for (let k = 0; k < 3; k++) e.append(h("i")); return e; }
  const words = x.text.split(/\s+/), total = words.reduce((s, w) => s + w.length + 1, 0);
  const end = L.lines[i + 1] ? L.lines[i + 1].t : x.t + 5, span = Math.min(end - x.t, 1.5 + total * 0.09) * 0.92;
  let acc = 0;
  words.forEach((w, k) => {
    const s = h("span", "lyr-w", w); s.style.setProperty("--k", String(k));
    s._at = x.t + (acc / total) * span; acc += w.length + 1;
    e.append(s, " ");
  });
  return e;
}
const place = (e, cls) => { e.className = e.className.replace(/\b(enter|next|now|past|gone)\b/g, "").trim() + " " + cls; };
function setLine(i, jump) {
  const b = box();
  if (jump || Math.abs(i - L.i) > 1) {
    // (moved through the song: the lines put straight where they go)
    b.replaceChildren(); L.els = [];
    for (const k of [i - 1, i, i + 1]) { if (k >= L.lines.length || (k < 0 && k !== i)) continue; const e = lineEl(k); e._i = k; place(e, k < i ? "past" : k === i ? "now settled" : "next"); b.append(e); L.els.push(e); }
  } else if (i > L.i) {
    for (const e of L.els) { if (e._i < i - 1) { place(e, "gone"); setTimeout(() => e.remove(), 700); } else if (e._i === i - 1) place(e, "past"); else if (e._i === i) place(e, "now"); }
    L.els = L.els.filter((e) => e._i >= i - 1);
    if (!L.els.some((e) => e._i === i) && i < L.lines.length) { const e = lineEl(i); e._i = i; place(e, "enter"); b.append(e); L.els.push(e); requestAnimationFrame(() => requestAnimationFrame(() => place(e, "now"))); }
    if (i + 1 < L.lines.length) { const e = lineEl(i + 1); e._i = i + 1; place(e, "enter"); b.append(e); L.els.push(e); requestAnimationFrame(() => requestAnimationFrame(() => place(e, "next"))); }
  } else { L.i = -2; setLine(i, true); return; }
  L.i = i;
}
function frame() {
  L.raf = 0;
  if (!L.lines || !L.audio) return;
  if (shown()) {
    const t = L.audio.currentTime * L.speed + LEAD, i = lineAt(t);
    if (i !== L.i) setLine(i, L.i === -2);
    const now = L.els.find((e) => e._i === L.i);
    if (now) for (const w of now.querySelectorAll(".lyr-w")) w.classList.toggle("sung", t >= w._at);
  }
  if (!L.audio.paused && shown()) L.raf = requestAnimationFrame(frame);
}
function start() {
  document.getElementById("view-player")?.classList.add("lyr-on");
  L.i = -2; box().replaceChildren();
  kick();
}
const kick = () => { if (!L.raf && L.lines) L.raf = requestAnimationFrame(frame); };

export function initLyrics(audio) {
  L.audio = audio;
  bus.on("now", (t) => want(t));
  for (const ev of ["play", "seeked", "timeupdate"]) audio.addEventListener(ev, kick);
  addEventListener("hashchange", kick);
}
export const lyrics = { state: L, want, cleanTitle, lookupOf, parseLrc, speedOf };
