// Live lyrics (Settings, under Radio mode): the words of the song playing, in time with it, over the cover on the
// Player. They come from LRCLIB (lrclib.net: free and open, no account), where people time songs' lyrics line by line,
// found by the song's name and length. A rebass, or any slowed or sped-up copy, is looked up as the song it came from,
// and how much slower it plays is worked out from its length against the original's (exactly its name's "Slowed 80%"
// where it says one), so every line lands where it's sung however much the song's slowed. Kept on the phone once
// found: a song plays its lyrics again without the internet.
//   On the Player: the line being sung over the cover, each word filling in as it's sung, the next one waiting below.
// When nobody's singing for a while the words step aside and the cover comes back, until just before the next line.
import { $, bus } from "./ui.js";

const KEY = "fifteam-lyrics", CACHE = "fifteam-lyrics-2", KEEP = 80, MISS_MS = 12 * 3600e3;
const API = "https://lrclib.net/api", CLIENT = "FifTeam Media (https://thirdeyedragon.github.io/fifteam-media/)";
const LEAD = 0.12;          // (a line and its words light a touch early: the eye is slower than the ear)
const REST_GAP = 4.5;       // a gap this long between lines: the cover comes back
const BACK_IN = 1.1;        // and the next line comes back this long before it's sung
const MAX_CHARS = 34;
export const lyricsOn = () => { try { return localStorage.getItem(KEY) === "on"; } catch { return false; } };
export function setLyrics(on) {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch {}
  if (on) want(L.track); else clear();
}

// ---------------------------------------------------------------------------------------------------- the song's name
const EXT = /\.(mp3|m4a|mp4|flac|wav|aiff?|ogg|oga|opus|aac|wma|webm)$/i;
// what a bracket holds that isn't part of the song's name
const NOISE = /\b(re-?bass(ed)?|bass|slowed|reverb|sped[ -]?up|speed up|nightcore|daycore|8d|official|video|audio|lyrics?|visuali[sz]er|remaster(ed)?|hq|hd|4k|explicit|clean|prod\.?|\d+\s*db|\d+\s*hz)\b|\d+\s*%/i;
// and what's left on the end of a name that isn't either ("Song 23-28 -5db", "Song slowed + reverb", "song v4")
const TAILS = [
  /\s*[-+]?\d{1,2}(\.\d+)?\s*db$/i,
  /\s*\d{1,3}\s*[-–]\s*\d{1,3}\s*hz$/i,
  /\s*\d{1,3}\s*hz$/i,
  /\s+[1-9]\d\s*[-–]\s*[1-9]\d$/,
  /\s*\d{2,3}\s*%$/,
  /\s+v\d{1,2}$/i,
  /\s*[-–—]\s*(\d{4}\s*)?remaster(ed)?(\s*\d{4})?(\s*version)?$/i,
  /\s*\b(slowed(\s*(down|and|\+|&)?\s*reverb(ed)?)?|reverb(ed)?|sped\s*up|speed\s*up|nightcore|daycore|re-?bass(ed)?|bass\s*boost(ed)?|bassboost(ed)?|boosted|8d(\s*audio)?|hq|hd|remaster(ed)?|official(\s*(music\s*)?(video|audio))?|music\s*video|lyrics?)$/i,
  /\s*[-–—|,+&_:~]+$/,
];
/** The title as the song is known: without "(Rebass 23-33Hz -5dB)", "[Official Video]", "slowed 80%", "-5db" and the like. */
export function cleanTitle(s) {
  let t = String(s || "").replace(EXT, "").trim();
  // a file's own name ("freak-no-more-18-23-slowed-v4"): its dashes as spaces (a bass range's kept)
  if (!/\s/.test(t) && /[-_]/.test(t)) t = t.replace(/_/g, " ").replace(/(?<!\d)-|-(?!\d)/g, " ");
  t = t.replace(/[([{]([^)\]}]*)[)\]}]/g, (m, inner) => (NOISE.test(inner) ? " " : m)).replace(/\s{2,}/g, " ").trim();
  const whole = t;
  for (let prev = ""; prev !== t && t; ) { prev = t; for (const r of TAILS) t = t.replace(r, "").trim(); }
  return t.replace(/\s{2,}/g, " ").trim() || whole;
}
const noFeat = (s) => String(s || "").replace(/\s*[([]\s*(feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/gi, "").replace(/\s+(feat\.?|ft\.?|featuring)\s.*$/i, "").trim();
// names a song gets from the app or a phone that aren't who sang it
const NOT_ARTIST = /^((mr\.?\s*)?fifteam(\s*media)?|unknown(\s*artist)?|<unknown>|various(\s*artists)?|artist|none|null|undefined)$/i;
/** How fast a copy plays against the song, from its name ("Slowed 80%", "80% speed", "0.8x", "sped up 120%"; a rebass of
 * a rebass, both): 0 if it doesn't say. */
export function speedOf(t) {
  let k = 1, said = false;
  const name = String((t && t.title) || "");
  for (const m of name.matchAll(/(?:slowed|sped\s*up|speed)\s*(?:to\s*)?(\d{2,3})\s*%|(\d{2,3})\s*%\s*(?:speed|slowed|sped)|\b(0\.\d{1,3}|1\.\d{1,3})\s*x\b/gi)) {
    const v = m[1] || m[2] ? +(m[1] || m[2]) / 100 : +m[3];
    if (v >= 0.3 && v <= 2 && v !== 1) { k *= v; said = true; }
  }
  return said ? Math.min(2, Math.max(0.3, k)) : 0;
}
/** What to look a song up by: { title, artist, dur, speed, slow, fast } (null for a tone or a test track). */
export function lookupOf(t) {
  if (!t || t.kind === "tone" || /^builtin-woofer/.test(String(t.id || ""))) return null;
  const raw = String(t.title || "") || String(t.fileName || "");
  let title = cleanTitle(raw), artist = String(t.artist || "").trim();
  if (NOT_ARTIST.test(artist)) artist = "";
  if (!artist && / [-–—] /.test(title)) { const [a, ...b] = title.split(/ [-–—] /); artist = a.trim(); title = cleanTitle(b.join(" - ")); }
  if (!title) return null;
  return { title, artist, dur: +t.duration || 0, speed: speedOf(t),
    // (says it's slowed but not by how much: a length well short of the song's is how much)
    slow: /slowed|reverb|daycore/i.test(raw),
    fast: /sped[ -]?up|speed\s*up|nightcore/i.test(raw) };
}
/** LRC text as lines in time: [{ t (seconds), text, words? (when each word's timed too) }] ("" between verses). */
export function parseLrc(lrc) {
  const out = []; let shift = 0;
  const sec = (m, s) => +m * 60 + parseFloat(String(s).replace(":", "."));
  for (const raw of String(lrc || "").split(/\r?\n/)) {
    const off = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(raw);
    if (off) { shift = +off[1] / 1000; continue; }
    const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!stamps.length) continue;
    const body = raw.replace(/\[[^\]]*\]/g, "");
    let text = body.replace(/<\d+:\d+(?:\.\d+)?>/g, " ").replace(/\s+/g, " ").trim();
    if (/^[\s♪♫♬♩*~.…-]*$/.test(text) || /^\(?(instrumental|music|solo|interlude)\)?$/i.test(text)) text = "";
    // (enhanced LRC: "<00:12.40>each <00:12.90>word")
    let words = null;
    if (text && stamps.length === 1 && /<\d+:\d+/.test(body)) {
      words = [];
      for (const m of body.matchAll(/<(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)>([^<]*)/g)) for (const w of m[3].trim().split(/\s+/).filter(Boolean)) words.push({ w, t: sec(m[1], m[2]) - shift });
      if (!words.length) words = null;
    }
    for (const s of stamps) out.push({ t: Math.max(0, sec(s[1], s[2]) - shift), text, ...(words ? { words } : {}) });
  }
  return out.sort((a, b) => a.t - b.t);
}

// ---------------------------------------------------------------------------------------------------- finding them
const norm = (s) => noFeat(s).normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const wordsOf = (s) => new Set(norm(s).split(" ").filter(Boolean));
const share = (a, b) => { if (!a.size) return 0; let n = 0; for (const w of a) if (b.has(w)) n++; return n / a.size; };
/** How well an LRCLIB record fits the song: { score, k (its lines' time per second of this copy) } or null. */
export function fitOf(rec, q) {
  if (!rec || !rec.syncedLyrics || rec.instrumental || !(rec.duration > 0)) return null;
  const tw = wordsOf(q.title), aw = wordsOf(q.artist);
  const cw = wordsOf(cleanTitle(rec.trackName || rec.name || "")), ca = wordsOf(rec.artistName || "");
  // every word of the name in theirs (title or artist: "Perfect Yung Pinch" is "Perfect" by Yung Pinch), and theirs in ours
  const both = new Set([...cw, ...ca]), ours = new Set([...tw, ...aw]);
  const a = share(tw, both), b = share(cw, ours);
  if (a < 0.75 || b < 0.75) return null;
  // (their artist ours: counts for it, but an artist tag that's someone else's, a channel's name say, doesn't rule it out)
  const who = aw.size ? Math.max(share(aw, new Set([...ca, ...cw])), share(ca, ours)) : share(ca, tw);
  const name = a + b + who;
  // its length against this copy's: the same, or this copy slowed (or sped up) by as much
  const D = q.dur, d = rec.duration;
  if (!(D > 0)) return { score: name, k: 1 };
  let k, len;
  if (q.speed) { const off = Math.abs(d - D * q.speed); if (off > 12) return null; k = q.speed; len = off <= 3 ? 3 : off <= 6 ? 1.5 : 0.5; }
  else {
    const r = d / D;
    // (slowed copies are mostly 70-95% of the song, often a round 75, 80, 85%: the likelier the speed, the better the fit)
    const likely = (Math.abs(r * 20 - Math.round(r * 20)) <= 0.08 ? 0.6 : 0) + (r >= 0.7 && r <= 1.45 ? 0.4 : 0);
    if (Math.abs(d - D) <= 3) { k = 1; len = 3; }
    else if (r >= 0.5 && r < 1 && q.slow) { k = r; len = 1.6 + likely; }
    else if (r > 1 && r <= 1.6 && q.fast) { k = r; len = 1.6 + likely; }
    else if (Math.abs(d - D) <= 8) { k = 1; len = 1; }
    else if (r >= 0.6 && r < 0.96) { k = r; len = 0.3 + likely; }
    else return null;
    // (lengths are kept to the second: a speed that's that close to a round one is the round one)
    if (Math.abs(k - 1) <= 0.012) k = 1;
    else if (Math.abs(k - Math.round(k * 100) / 100) <= 0.003) k = Math.round(k * 100) / 100;
  }
  return { score: name + len, k };
}
/** The best of a list of records for the song: { rec, k } or null. */
export function pickOf(list, q) {
  let best = null;
  for (const rec of Array.isArray(list) ? list : [list]) { const f = fitOf(rec, q); if (f && (!best || f.score > best.score)) best = { ...f, rec }; }
  return best;
}
const keyOf = (q) => [norm(q.title), norm(q.artist), Math.round(q.dur), q.speed].join("|");
function cacheAll() { try { return JSON.parse(localStorage.getItem(CACHE) || "{}") || {}; } catch { return {}; } }
function cachePut(k, v) {
  const c = cacheAll();
  c[k] = { ...v, at: Date.now() };
  for (const old of Object.keys(c).sort((a, b) => c[b].at - c[a].at).slice(KEEP)) delete c[old];
  try { localStorage.setItem(CACHE, JSON.stringify(c)); }
  catch { try { for (const old of Object.keys(c).sort((a, b) => c[b].at - c[a].at).slice(KEEP / 4)) delete c[old]; localStorage.setItem(CACHE, JSON.stringify(c)); } catch {} }
}
let waitTill = 0;
async function ask(path, params) {
  if (Date.now() < waitTill) throw new Error("busy");
  const u = new URL(API + path);
  for (const [k, v] of Object.entries(params)) if (v !== "" && v != null) u.searchParams.set(k, String(v));
  const r = await fetch(u, { headers: { "Lrclib-Client": CLIENT } });
  if (r.status === 404 || r.status === 400) return null;
  if (r.status === 429) { waitTill = Date.now() + (+r.headers.get("Retry-After") || 60) * 1000 * (1 + Math.random() * 0.3); throw new Error("busy"); }
  if (!r.ok || !/json/.test(r.headers.get("Content-Type") || "")) throw new Error("lyrics " + r.status);
  return r.json();
}
/** A song's timed lyrics: { lrc, k } from the phone, else LRCLIB; null if it has none. (Throws when it couldn't ask.) */
export async function findLyrics(q) {
  const key = keyOf(q), kept = cacheAll()[key];
  if (kept && kept.s) return { lrc: kept.s, k: kept.k || 1 };
  if (kept && Date.now() - kept.at < MISS_MS) return null;
  let best = null;
  const take = (list) => { const p = pickOf(list, q); if (p && (!best || p.score > best.score)) best = p; return best && best.score >= 4.5; };
  const title = noFeat(q.title), dur = q.dur ? Math.round(q.dur * (q.speed || 1)) : 0;
  // (by name, artist and length first: LRCLIB's best guess; then searched, and the closest fit picked here)
  const tries = [];
  if (q.artist) tries.push(["/get", { track_name: q.title, artist_name: q.artist, duration: (q.speed || !q.slow) && dur >= 1 && dur <= 3600 ? dur : "" }]);
  if (q.artist) tries.push(["/search", { track_name: title, artist_name: q.artist }], ["/search", { q: `${title} ${q.artist}` }]);
  tries.push(["/search", { q: title }]);
  let failed = null;
  for (const [path, p] of tries) {
    let got;
    try { got = await ask(path, p); }
    catch (e) { failed = e; if (e.message === "busy" || e instanceof TypeError) break; continue; }
    if (take(got)) break;
  }
  // (couldn't ask, and found nothing: not kept as having none, so it's asked again)
  if (!best && failed) throw failed;
  const s = best ? best.rec.syncedLyrics : "";
  cachePut(key, s ? { s, k: best.k, d: best.rec.duration } : {});
  return s ? { lrc: s, k: best.k } : null;
}

// ---------------------------------------------------------------------------------------------------- into lines
/** LRC lines into the lines shown, in this copy's own time (k: the LRC's seconds per second of it): each word timed,
 * from its own stamp where the LRC has one, else across the time the line's sung, by how long each word is. */
export function linesOf(parsed, k = 1) {
  const segs = [];
  for (let i = 0; i < parsed.length; i++) {
    const x = parsed[i];
    if (!x.text) continue;
    const next = parsed[i + 1] ? parsed[i + 1].t : x.t + 8;
    const ws = x.text.split(/\s+/).filter(Boolean), weight = (w) => w.replace(/[^\p{L}\p{N}]/gu, "").length + 2;
    const total = ws.reduce((s, w) => s + weight(w), 0);
    // (sung over the time till the next line, or about as long as a line that long takes to sing, if that's sooner)
    const span = Math.max(0.3, Math.min(next - x.t, 1.1 + total * 0.075) * 0.94);
    let words;
    if (x.words && x.words.length === ws.length) words = x.words.map((w, j) => ({ w: w.w, t0: w.t, t1: j + 1 < ws.length ? x.words[j + 1].t : Math.max(w.t + 0.2, Math.min(next, x.t + span)) }));
    else {
      let acc = 0;
      words = ws.map((w) => { const t0 = x.t + (acc / total) * span; acc += weight(w); return { w, t0, t1: x.t + (acc / total) * span }; });
    }
    words = words.map((w) => ({ w: w.w, t0: w.t0 / k, t1: w.t1 / k }));
    segs.push({ t0: words[0].t0, t1: words[words.length - 1].t1, words });
  }
  return splitLines(segs);
}
/** Long lines split for the screen where the singer breathes (the widest gap near the middle, or a comma). */
function splitLines(segs) {
  const out = [];
  const split = (words) => {
    const n = words.map((w) => w.w).join(" ").length;
    if (n <= MAX_CHARS || words.length < 4) { out.push({ t0: words[0].t0, t1: words[words.length - 1].t1, words }); return; }
    let best = 1, score = -Infinity, acc = 0;
    for (let j = 1; j < words.length; j++) {
      acc += words[j - 1].w.length + 1;
      const s = -Math.abs(acc - n / 2) / n + Math.min(1, (words[j].t0 - words[j - 1].t1) / 0.6) * 0.25 + (/[,.;:!?]$/.test(words[j - 1].w) ? 0.2 : 0);
      if (s > score) { score = s; best = j; }
    }
    split(words.slice(0, best)); split(words.slice(best));
  };
  for (const s of segs) split(s.words);
  return out;
}

// ---------------------------------------------------------------------------------------------------- showing them
const L = { track: null, audio: null, lines: [], k: 1, i: -2, rest: true, raf: 0, els: [], ask: 0, noteT: 0, retry: null };
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const shown = () => location.hash === "#player" || location.hash === "";
const view = () => document.getElementById("view-player");
function box() {
  let b = document.getElementById("np-lyrics");
  if (!b) { b = h("div", "lyr rest"); b.id = "np-lyrics"; b.setAttribute("aria-hidden", "true"); $("art-stage").append(b); }
  return b;
}
/** A quiet word under the cover for a few seconds (no lyrics for this song, or no internet to find them). */
function setNote(text, ms = 5000) {
  clearTimeout(L.noteT);
  const b = box(); let e = b.querySelector(".lyr-note");
  if (!text) { e?.remove(); return; }
  if (!e) { e = h("div", "lyr-note"); b.append(e); }
  e.textContent = text;
  L.noteT = setTimeout(() => setNote(""), ms);
}
function clear() {
  cancelAnimationFrame(L.raf); L.raf = 0; L.ask++;
  L.lines = []; L.i = -2; L.els = []; L.rest = true; L.retry = null;
  setNote("");
  const b = document.getElementById("np-lyrics");
  if (b) { for (const e of [...b.children]) if (!e.classList.contains("lyr-note")) e.remove(); b.classList.add("rest"); }
  view()?.classList.remove("lyr-on");
}
async function want(t, again) {
  clear();
  L.track = t;
  if (!t || !lyricsOn()) return;
  const q = lookupOf(t); if (!q) return;
  const n = L.ask;
  let got = null;
  try { got = await findLyrics(q); }
  catch (e) {
    if (n !== L.ask) return;
    // (no internet, or LRCLIB's busy: tried again when the phone's back online, or in a minute)
    L.retry = t;
    if (!again) setNote(navigator.onLine === false ? "Lyrics need the internet the first time" : "Lyrics will be back in a moment");
    setTimeout(() => { if (L.retry === t && L.track === t && n === L.ask) want(t, true); }, Math.max(20000, waitTill - Date.now() + 500));
    return;
  }
  if (n !== L.ask || L.track !== t || !lyricsOn()) return;
  if (!got) { setNote("No lyrics found for this song"); return; }
  L.k = got.k; L.lines = linesOf(parseLrc(got.lrc), got.k); L.i = -2;
  kick();
}

/** The line at t: the last one started (or about to). -1 before the first. */
function lineAt(t) { let lo = 0, hi = L.lines.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (L.lines[m].t0 <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
function lineEl(i) {
  const x = L.lines[i], e = h("div", "lyr-ln");
  x.words.forEach((w, k) => { const s = h("span", "lyr-w", w.w); s.style.setProperty("--k", String(k)); s._w = w; s._s = -1; e.append(s, " "); });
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
  // (what earlier versions kept on the phone for lyrics: not used any more)
  try { localStorage.removeItem("fifteam-lyrics-cache"); localStorage.removeItem("fifteam-lyrics-rate"); } catch {}
  bus.on("now", (t) => want(t));
  audio.addEventListener("play", kick);
  audio.addEventListener("timeupdate", kick);
  audio.addEventListener("seeked", () => { L.i = -2; kick(); });
  addEventListener("hashchange", kick);
  addEventListener("online", () => { if (L.retry && L.retry === L.track) want(L.track); });
}
export const lyrics = { state: L, want, cleanTitle, lookupOf, parseLrc, speedOf, fitOf, pickOf, linesOf, lineAt: (t) => lineAt(t) };
