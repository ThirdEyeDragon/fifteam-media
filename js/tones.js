// The tone generator: a test tone at any frequency from 1 Hz to 20 kHz, square/triangle/saw, white and pink noise,
// level in dBFS, left/right/both and a polarity flip, log or linear sweeps, a live scope, and saving the tone as a file.
//   The piano roll: keys from low to high at the frequencies the user picks (every so many Hz over a range, the musical
// notes in a range, or their own list), each held to play it (any number at once: chords, beats between two close
// ones), in the Sound card's wave, level and speakers. Lock: the keys pressed stay on (a constant tone, or several)
// until they're tapped again or Stop all.
import { $, toast, fill, getCtx, bus, onSeg, segValue, setSeg } from "./ui.js";
import { noteName, dbToLin, pinkNoise } from "./dsp.js";
import { makeFile, saveFile, isIOS, fitFormat } from "./export.js";
import { library } from "./library.js";
import { player } from "./player.js";
import * as store from "./store.js";
import { pickImage } from "./image.js";
import { placeholderArt } from "./ui.js";

const T = { f: 40, wave: "sine", noise: null, db: -12, ch: "both", flip: false, node: null, sweep: null, raf: 0, file: null, fileKey: "", cover: null, coverUrl: null };
function paintCover() {
  $("tg-cover").style.backgroundImage = `url("${T.coverUrl || placeholderArt("Tone", "tone")}")`;
  $("tg-cover-note").textContent = T.cover ? "Cover: your image" : "Cover: FifTeam's tone art";
  $("tg-cover-reset").hidden = !T.cover;
}
const FMIN = 1, FMAX = 20000;
const posToF = (p) => FMIN * Math.pow(FMAX / FMIN, p / 1000);
const fToPos = (f) => Math.round((Math.log(f / FMIN) / Math.log(FMAX / FMIN)) * 1000);
const fmtF = (f) => (f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 1 : 2) + "k" : f >= 100 ? f.toFixed(0) : f.toFixed(1));

function paint() {
  $("tg-num").textContent = fmtF(T.f);
  $("tg-note").textContent = T.noise ? (T.noise === "pink" ? "Pink noise" : "White noise") : noteName(T.f).replace(/\s.*$/, "");
  const r = $("tg-freq"); r.value = fToPos(T.f); fill(r);
  document.querySelectorAll("#tg-presets .chip").forEach((c) => c.classList.toggle("on", Math.abs(+c.dataset.f - T.f) < 0.05));
  const d = $("tg-db"); fill(d);
  $("tg-db-val").innerHTML = `${T.db === 0 ? "0" : "−" + Math.abs(T.db)}<small>dBFS</small>`;
  $("tg-warn").hidden = T.db < -6;
  if (!$("tg-name").dataset.edited) $("tg-name").value = defaultName();
}
function defaultName() {
  const sec = +document.querySelector("#tg-len .chip.on").dataset.s;
  const what = T.noise ? `${T.noise === "pink" ? "Pink" : "White"} noise` : `${fmtF(T.f)} Hz ${T.wave === "sawtooth" ? "saw" : T.wave}`;
  return `${what} ${T.db === 0 ? "0" : "-" + Math.abs(T.db)}dB ${sec >= 60 ? sec / 60 + "min" : sec + "s"}`;
}

// ---------------------------------------------------------------------------------------------------- the sound
/** The graph: source -> left gain + right gain -> merger -> analyser -> out. Works on a live or an offline context. */
function build(ctx, dest) {
  let src;
  if (T.noise) {
    const n = ctx.sampleRate * 4;
    const b = ctx.createBuffer(1, n, ctx.sampleRate), x = b.getChannelData(0);
    if (T.noise === "pink") x.set(pinkNoise(n, 7));
    else { let s = 99; for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; x[i] = (s / 2147483648 - 1) * 0.5; } }
    src = ctx.createBufferSource(); src.buffer = b; src.loop = true;
  } else {
    src = ctx.createOscillator(); src.type = T.wave; src.frequency.value = T.f;
  }
  const lvl = dbToLin(T.db) * (T.wave === "square" && !T.noise ? 0.9 : 1);
  const gl = ctx.createGain(), gr = ctx.createGain(), m = ctx.createChannelMerger(2);
  gl.gain.value = T.ch === "right" ? 0 : lvl;
  gr.gain.value = (T.ch === "left" ? 0 : lvl) * (T.flip ? -1 : 1);
  src.connect(gl).connect(m, 0, 0); src.connect(gr).connect(m, 0, 1);
  m.connect(dest);
  return { src, gl, gr, m };
}

let an = null;
function start(sweep) {
  stop();
  player.pause();
  const ctx = getCtx();
  if (!an || an.context !== ctx) { an = ctx.createAnalyser(); an.fftSize = 32768; an.connect(ctx.destination); }
  const g = build(ctx, an);
  const t = ctx.currentTime + 0.02;
  // fade in over 15 ms so the speaker isn't kicked
  const fadeIn = (p) => { const v = p.value; p.setValueAtTime(0, t); p.linearRampToValueAtTime(v, t + 0.015); };
  fadeIn(g.gl.gain); fadeIn(g.gr.gain);
  if (sweep && !T.noise) scheduleSweep(g.src, t, sweep);
  g.src.start(t);
  T.node = g; T.sweep = sweep || null;
  setIcon(true);
  scope();
}
function stop() {
  if (!T.node) return;
  const ctx = getCtx(), t = ctx.currentTime, g = T.node;
  for (const p of [g.gl.gain, g.gr.gain]) { p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(0, t + 0.015); }
  try { g.src.stop(t + 0.03); } catch {}
  T.node = null; T.sweep = null;
  setIcon(false);
}
function scheduleSweep(osc, t, sw) {
  const p = osc.frequency;
  p.setValueAtTime(sw.a, t);
  const reps = sw.loop ? 200 : 1;
  for (let k = 0; k < reps; k++) {
    const t0 = t + k * sw.dur;
    if (k) p.setValueAtTime(sw.a, t0);
    if (sw.kind === "log") p.exponentialRampToValueAtTime(sw.b, t0 + sw.dur); else p.linearRampToValueAtTime(sw.b, t0 + sw.dur);
  }
  if (!sw.loop) setTimeout(() => { if (T.sweep === sw) stop(); }, (sw.dur + 0.1) * 1000);
}
function live() {
  // a change while playing: glide the frequency, rebuild for anything else
  if (!T.node) return;
  if (T.sweep) return;
  if (T.node.src.frequency && !T.noise) T.node.src.frequency.setTargetAtTime(T.f, getCtx().currentTime, 0.012);
}
function relive() { if (T.node && !T.sweep) start(); }
function setIcon(on) {
  const b = $("tg-play"); b.querySelector("use").setAttribute("href", on ? "#i-pause" : "#i-play"); b.setAttribute("aria-label", on ? "Stop tone" : "Play tone");
  $("tg-sweep").innerHTML = T.sweep ? '<svg><use href="#i-pause"/></svg>Stop sweep' : '<svg><use href="#i-tone"/></svg>Play sweep';
}

/** The scope: the tone's real wave (from what's playing), whole cycles of it, the more cycles the higher the tone (about
 * 2 at 20 Hz, 4 at 40, 8 from 80 Hz up), and it travels across the screen as it waves, quicker for a higher tone, so it
 * can be seen moving with the frequency (a sweep's changes too). Noise is drawn as it comes. */
const SC = { ph: 0, last: 0 };
function scope() {
  cancelAnimationFrame(T.raf);
  const c = $("tg-scope");
  let data = null;
  const tick = (now) => {
    const dpr = Math.min(3, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.strokeStyle = "rgba(190,196,255,0.08)"; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    const dt = SC.last ? Math.min(0.1, (now - SC.last) / 1000) : 0; SC.last = now;
    if ((T.node || RL.voices.size) && an && w) {
      if (!data || data.length !== an.fftSize) data = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(data);
      const sr = an.context.sampleRate, N = data.length;
      // the frequency on show: the tone's (live, through a sweep), or the lowest key held on the piano roll
      let f = T.node ? (T.node.src.frequency ? T.node.src.frequency.value : 0) : Math.min(...[...RL.voices.values()].map((v) => v.o.frequency.value));
      const noise = !!(T.node && T.noise) || !(f > 0);
      let s = 0, win = Math.min(N, Math.round(sr * 0.05));
      if (!noise) {
        const per = sr / f;
        const cycles = f <= 80 ? Math.max(1.6, f * 0.1) : 8;
        win = Math.max(16, Math.min(Math.round(cycles * per), N - Math.ceil(per * 2.2) - 2));
        // lined up on a rising zero crossing (so it doesn't jitter) a cycle or so back, then moved along by a slowly
        // turning phase: the wave travels across at a speed that grows with the frequency
        SC.ph = (SC.ph + dt * Math.max(0.35, Math.min(3, f / 40))) % 1;
        const base = Math.max(0, N - win - Math.ceil(per * 2.2) - 1);
        let z = base; for (let i = base + 1; i < Math.min(N - win, base + Math.ceil(per * 1.2)); i++) if (data[i - 1] < 0 && data[i] >= 0) { z = i; break; }
        s = Math.min(N - win - 1, z + Math.round(SC.ph * per));
      } else s = N - win;
      const grd = g.createLinearGradient(0, 0, w, 0); grd.addColorStop(0, "#2f78ff"); grd.addColorStop(0.55, "#7a4bff"); grd.addColorStop(1, "#bb4dff");
      g.strokeStyle = grd; g.lineWidth = 2; g.lineJoin = "round"; g.beginPath();
      const pts = Math.min(win, Math.round(w * 2));
      for (let k = 0; k <= pts; k++) {
        const pos = s + (k / pts) * (win - 1), i = Math.floor(pos), fr = pos - i, v = data[i] + (data[Math.min(N - 1, i + 1)] - data[i]) * fr;
        const x = (k / pts) * w, y = h / 2 - v * (h / 2 - 6);
        k ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
      if (T.sweep) { $("tg-num").textContent = fmtF(T.node.src.frequency.value); }
    }
    if (location.hash === "#tones") T.raf = requestAnimationFrame(tick);
  };
  T.raf = requestAnimationFrame(tick);
}

// ---------------------------------------------------------------------------------------------------- the piano roll
const RKEY = "fifteam-roll", RMAX = 49;
const keyF = (f) => (Math.abs(f - Math.round(f)) < 1e-9 && f < 10000 ? String(Math.round(f)) : fmtF(f));
const RL = { mode: "hz", from: 25, to: 80, step: 5, list: "", locked: false, voices: new Map(), held: new Map(), latched: new Set(), bus: null, keys: [] };
try { const o = JSON.parse(localStorage.getItem(RKEY) || "null"); if (o && typeof o === "object") for (const k of ["mode", "from", "to", "step", "list"]) if (k in o) RL[k] = o[k]; } catch {}
const saveRoll = () => { try { localStorage.setItem(RKEY, JSON.stringify({ mode: RL.mode, from: RL.from, to: RL.to, step: RL.step, list: RL.list })); } catch {} };
const num = (v) => { const x = parseFloat(String(v).replace(",", ".")); return Number.isFinite(x) ? x : NaN; };
/** The keys' frequencies, low to high (at most 49): { f, ok, why }. */
export function rollKeys(o) {
  const cl = (x) => Math.max(FMIN, Math.min(FMAX, x));
  if (o.mode === "list") {
    const fs = [...new Set(String(o.list || "").split(/[\s,;]+/).map(num).filter((x) => x >= FMIN && x <= FMAX).map((x) => Math.round(x * 10) / 10))].sort((a, b) => a - b);
    return { fs: fs.slice(0, RMAX), more: fs.length > RMAX };
  }
  let a = num(o.from), b = num(o.to);
  if (!(a > 0) || !(b > 0)) return { fs: [], why: "Put in a range from 1 Hz to 20 kHz." };
  if (a > b) [a, b] = [b, a];
  a = cl(a); b = cl(b);
  if (o.mode === "notes") {
    const s0 = Math.ceil(12 * Math.log2(a / 440) + 69 - 1e-9), s1 = Math.floor(12 * Math.log2(b / 440) + 69 + 1e-9), fs = [];
    for (let s = s0; s <= s1 && fs.length < RMAX + 1; s++) fs.push(Math.round(440 * Math.pow(2, (s - 69) / 12) * 100) / 100);
    return { fs: fs.slice(0, RMAX), more: fs.length > RMAX };
  }
  const st = num(o.step);
  if (!(st >= 0.1)) return { fs: [], why: "The step is at least 0.1 Hz." };
  const fs = [];
  for (let k = 0; a + k * st <= b + 1e-9 && fs.length < RMAX + 1; k++) fs.push(Math.round((a + k * st) * 100) / 100);
  return { fs: fs.slice(0, RMAX), more: fs.length > RMAX };
}
/** The roll's output: every key's voice into one level (shared out as more play), then left and right. */
function rollBus() {
  const ctx = getCtx();
  if (RL.bus && RL.bus.ctx === ctx) return RL.bus;
  if (!an || an.context !== ctx) { an = ctx.createAnalyser(); an.fftSize = 32768; an.connect(ctx.destination); }
  const sum = ctx.createGain(), gl = ctx.createGain(), gr = ctx.createGain(), m = ctx.createChannelMerger(2);
  sum.connect(gl).connect(m, 0, 0); sum.connect(gr).connect(m, 0, 1); m.connect(an);
  RL.bus = { ctx, sum, gl, gr };
  rollLevel(true);
  return RL.bus;
}
/** The roll's level: the Sound card's, shared between the keys playing (so a chord doesn't clip). */
function rollLevel(now) {
  if (!RL.bus) return;
  const ctx = RL.bus.ctx, t = ctx.currentTime, n = Math.max(1, RL.voices.size);
  const lvl = dbToLin(T.db) * (T.wave === "square" ? 0.9 : 1) / n;
  const set = (p, v) => (now ? p.setValueAtTime(v, t) : p.setTargetAtTime(v, t, 0.02));
  set(RL.bus.gl.gain, T.ch === "right" ? 0 : lvl); set(RL.bus.gr.gain, (T.ch === "left" ? 0 : lvl) * (T.flip ? -1 : 1));
}
function voiceOn(i) {
  if (RL.voices.has(i) || !RL.keys[i]) return;
  player.pause();
  const b = rollBus(), ctx = b.ctx, t = ctx.currentTime;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = T.wave === "sine" || T.wave === "square" || T.wave === "triangle" || T.wave === "sawtooth" ? T.wave : "sine"; o.frequency.value = RL.keys[i];
  // (a 15 ms fade in, so the speaker isn't kicked)
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.015);
  o.connect(g).connect(b.sum); o.start(t);
  RL.voices.set(i, { o, g });
  rollLevel(); paintKey(i); scope();
}
function voiceOff(i) {
  const v = RL.voices.get(i); if (!v) return;
  const t = RL.bus.ctx.currentTime;
  v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(v.g.gain.value, t); v.g.gain.linearRampToValueAtTime(0, t + 0.02);
  try { v.o.stop(t + 0.04); } catch {}
  RL.voices.delete(i); rollLevel(); paintKey(i);
}
/** What's playing (for the app's own tests): the keys sounding, the ones locked on, and their frequencies. */
export const rollState = () => ({ on: [...RL.voices.keys()].sort((a, b) => a - b), latched: [...RL.latched].sort((a, b) => a - b), freqs: [...RL.voices.values()].map((v) => v.o.frequency.value), locked: RL.locked, keys: RL.keys.slice() });
function stopRoll() { for (const i of [...RL.voices.keys()]) voiceOff(i); RL.latched.clear(); RL.held.clear(); paintRoll(); }
/** A key pressed (by a finger, the mouse or the keyboard): on while held; locked, it stays on (pressed again: off). */
function press(i, who) {
  if (RL.locked) { if (RL.latched.has(i)) { RL.latched.delete(i); voiceOff(i); } else { RL.latched.add(i); voiceOn(i); } paintKey(i); return; }
  RL.held.set(who, i); voiceOn(i);
}
function release(who) {
  if (!RL.held.has(who)) return;
  const i = RL.held.get(who); RL.held.delete(who);
  if (RL.latched.has(i) || [...RL.held.values()].includes(i)) return;
  voiceOff(i);
}
function setLock(on) {
  RL.locked = on;
  // (locking keeps what's held now; unlocking lets go of what isn't held)
  if (on) for (const i of RL.held.values()) RL.latched.add(i);
  else { const held = new Set(RL.held.values()); for (const i of RL.latched) if (!held.has(i)) voiceOff(i); RL.latched.clear(); }
  paintRoll();
}
const keyEl = (i) => document.querySelector(`#pr-keys .pr-key[data-i="${i}"]`);
function paintKey(i) { const k = keyEl(i); if (!k) return; k.classList.toggle("on", RL.voices.has(i)); k.classList.toggle("latched", RL.latched.has(i)); k.setAttribute("aria-pressed", String(RL.voices.has(i))); }
function paintRoll() {
  const lk = $("pr-lock"); lk.classList.toggle("on", RL.locked); lk.setAttribute("aria-pressed", String(RL.locked)); lk.querySelector("span").textContent = RL.locked ? `Locked${RL.latched.size ? ` (${RL.latched.size})` : ""}` : "Lock";
  RL.keys.forEach((_, i) => paintKey(i));
}
/** The keys, made again from the settings (anything playing stops). */
function buildRoll() {
  stopRoll();
  setSeg($("pr-mode"), RL.mode);
  $("pr-range").hidden = RL.mode === "list"; $("pr-list-l").hidden = RL.mode !== "list"; $("pr-step-l").hidden = RL.mode !== "hz";
  const r = rollKeys(RL);
  RL.keys = r.fs;
  const box = $("pr-keys"); box.replaceChildren();
  RL.keys.forEach((f, i) => {
    const k = document.createElement("button"); k.type = "button"; k.className = "pr-key"; k.dataset.i = i;
    k.setAttribute("aria-label", `${fmtF(f)} hertz`);
    const n = document.createElement("small"); n.textContent = noteName(f).replace(/\s.*$/, "");
    const b = document.createElement("b"); b.textContent = keyF(f);
    const u = document.createElement("i"); u.textContent = "Hz";
    k.append(n, b, u);
    box.append(k);
  });
  $("pr-info").textContent = r.why || (!RL.keys.length ? (RL.mode === "list" ? "Type the frequencies you want, like 30, 35, 40." : "No keys in that range.") : `${RL.keys.length} key${RL.keys.length === 1 ? "" : "s"}, ${keyF(RL.keys[0])} to ${keyF(RL.keys[RL.keys.length - 1])} Hz${r.more ? ` (the first ${RMAX}: narrow the range or widen the step for the rest)` : ""}`);
  paintRoll();
}
function initRoll() {
  $("pr-from").value = RL.from; $("pr-to").value = RL.to; $("pr-step").value = RL.step; $("pr-list").value = RL.list;
  onSeg($("pr-mode"), (k) => { RL.mode = k; saveRoll(); buildRoll(); });
  for (const [id, k] of [["pr-from", "from"], ["pr-to", "to"], ["pr-step", "step"], ["pr-list", "list"]]) $(id).addEventListener("change", (e) => { RL[k] = e.target.value; saveRoll(); buildRoll(); });
  const box = $("pr-keys");
  box.addEventListener("pointerdown", (e) => {
    const k = e.target.closest(".pr-key"); if (!k) return;
    e.preventDefault();
    // (locked: a tap toggles the key, on its release, so a swipe along the keys to scroll doesn't)
    if (RL.locked) { pend.set(e.pointerId, +k.dataset.i); return; }
    try { k.setPointerCapture(e.pointerId); } catch {}
    press(+k.dataset.i, "p" + e.pointerId);
  });
  const pend = new Map();
  box.addEventListener("pointerup", (e) => { if (pend.has(e.pointerId)) { const i = pend.get(e.pointerId); pend.delete(e.pointerId); press(i, "p" + e.pointerId); } release("p" + e.pointerId); });
  for (const ev of ["pointercancel", "lostpointercapture"]) box.addEventListener(ev, (e) => { pend.delete(e.pointerId); release("p" + e.pointerId); });
  box.addEventListener("contextmenu", (e) => e.preventDefault());
  // (the keyboard: Space or Enter on a key)
  box.addEventListener("keydown", (e) => { const k = e.target.closest(".pr-key"); if (!k || (e.key !== " " && e.key !== "Enter") || e.repeat) return; e.preventDefault(); press(+k.dataset.i, "k" + k.dataset.i); });
  box.addEventListener("keyup", (e) => { const k = e.target.closest(".pr-key"); if (!k || (e.key !== " " && e.key !== "Enter")) return; release("k" + k.dataset.i); });
  $("pr-lock").onclick = () => setLock(!RL.locked);
  $("pr-stop").onclick = () => stopRoll();
  buildRoll();
}

// ---------------------------------------------------------------------------------------------------- the file
async function render() {
  const sec = +document.querySelector("#tg-len .chip.on").dataset.s;
  const sr = 48000;
  const off = new OfflineAudioContext(2, sr * sec, sr);
  const g = build(off, off.destination);
  // fade both ends over 20 ms
  for (const p of [g.gl.gain, g.gr.gain]) { const v = p.value; p.setValueAtTime(0, 0); p.linearRampToValueAtTime(v, 0.02); p.setValueAtTime(v, sec - 0.02); p.linearRampToValueAtTime(0, sec); }
  g.src.start(0);
  const buf = await off.startRendering();
  return [buf.getChannelData(0), buf.getChannelData(1), sr, sec];
}
async function buildFile({ maxBytes } = {}) {
  const chosen = segValue($("tg-format")), name = $("tg-name").value.trim() || defaultName();
  const fmt = fitFormat(chosen, +document.querySelector("#tg-len .chip.on").dataset.s, 48000, maxBytes);
  const key = JSON.stringify([T.f, T.wave, T.noise, T.db, T.ch, T.flip, fmt, document.querySelector("#tg-len .chip.on").dataset.s, T.cover ? T.cover.size : 0, name]);
  const fresh = !T.file || T.fileKey !== key;
  if (fresh) {
    toast("Making the file…", 60000);
    const [L, R, sr] = await render();
    T.file = (await makeFile([L, R], sr, name, fmt, getCtx(), null, { title: name, artist: "FifTeam Media tones", album: "FifTeam Media", cover: T.cover })).file; T.fileKey = key;
  }
  const want = `${name.replace(/[\\/:*?"<>|]+/g, " ").trim()}.${T.file.name.split(".").pop()}`;
  if (T.file.name !== want) T.file = new File([T.file], want, { type: T.file.type });
  return { file: T.file, fresh, swapped: fmt !== chosen };
}
function readSweep() {
  const a = parseFloat($("tg-sw-a").value), b = parseFloat($("tg-sw-b").value), dur = parseFloat($("tg-sw-t").value);
  if (!(a >= 1 && a <= 20000 && b >= 1 && b <= 20000 && dur >= 0.5 && dur <= 600)) return null;
  return { a, b, dur, kind: segValue($("tg-sw-k")), loop: $("tg-sw-loop").checked };
}

export function initTones() {
  $("tg-freq").addEventListener("input", (e) => { T.f = Math.round(posToF(+e.target.value) * 10) / 10; if (T.f >= 100) T.f = Math.round(T.f); paint(); live(); });
  $("tg-nudge").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    T.f = Math.max(FMIN, Math.min(FMAX, Math.round((T.f + +b.dataset.d) * 10) / 10)); paint(); live();
  });
  $("tg-presets").addEventListener("click", (e) => { const c = e.target.closest(".chip"); if (!c) return; T.f = +c.dataset.f; T.noise = null; setSeg($("tg-noise"), ""); paint(); live(); relive(); });
  onSeg($("tg-wave"), (k) => { T.wave = k; T.noise = null; setSeg($("tg-noise"), ""); paint(); relive(); for (const v of RL.voices.values()) v.o.type = k; rollLevel(); });
  onSeg($("tg-noise"), (k) => { T.noise = k; setSeg($("tg-wave"), ""); paint(); relive(); });
  $("tg-db").addEventListener("input", (e) => {
    T.db = +e.target.value; paint();
    if (T.node) { const t = getCtx().currentTime, l = dbToLin(T.db); T.node.gl.gain.setTargetAtTime(T.ch === "right" ? 0 : l, t, 0.02); T.node.gr.gain.setTargetAtTime((T.ch === "left" ? 0 : l) * (T.flip ? -1 : 1), t, 0.02); }
    rollLevel();
  });
  onSeg($("tg-ch"), (k) => { T.ch = k; relive(); rollLevel(); });
  $("tg-flip").onchange = (e) => { T.flip = e.target.checked; relive(); rollLevel(); };
  $("tg-play").onclick = () => (T.node ? stop() : start());
  $("tg-sweep").onclick = () => {
    if (T.sweep) { stop(); return; }
    const sw = readSweep();
    if (!sw) { toast("Sweeps run from 1 Hz to 20 kHz, over half a second to ten minutes."); return; }
    if (T.noise) { T.noise = null; setSeg($("tg-noise"), ""); setSeg($("tg-wave"), T.wave); }
    start(sw);
  };
  $("tg-len").addEventListener("click", (e) => { const c = e.target.closest(".chip"); if (!c) return; document.querySelectorAll("#tg-len .chip").forEach((x) => x.classList.toggle("on", x === c)); paint(); });
  $("tg-name").addEventListener("input", (e) => { e.target.dataset.edited = "1"; });
  $("tg-save").onclick = async () => {
    try {
      const { file, fresh } = await buildFile();
      if (isIOS() && fresh) { toast("Ready. Tap Save again, then choose Save to Files."); return; }
      const r = await saveFile(file);
      if (r === "downloaded") toast(`Saved to your Downloads as ${file.name}`, 5000); else if (r === "saved") toast("Saved");
    } catch (e) { toast("Couldn't save the tone. " + (e.message || "")); }
  };
  $("tg-keep").onclick = async () => {
    const { file } = await buildFile();
    const sec = +document.querySelector("#tg-len .chip.on").dataset.s;
    const meta = { id: store.newId(), kind: "tone", title: $("tg-name").value.trim() || defaultName(), artist: "Tone generator", album: "Tones",
      note: T.noise ? `${T.noise} noise` : `${fmtF(T.f)} Hz`, duration: sec, size: file.size, type: file.type, fileName: file.name, added: Date.now(), hasArt: !!T.cover };
    await library.add(meta, file, T.cover);
    toast("Added to your library, under Tones");
  };
  $("tg-cover-pick").onclick = async () => {
    const b = await pickImage(); if (!b) return;
    T.cover = b; if (T.coverUrl) URL.revokeObjectURL(T.coverUrl); T.coverUrl = URL.createObjectURL(b); paintCover();
  };
  $("tg-cover-reset").onclick = () => { T.cover = null; if (T.coverUrl) URL.revokeObjectURL(T.coverUrl); T.coverUrl = null; paintCover(); };
  paintCover();
  bus.on("view", (v) => { if (v === "tones") scope(); else { stop(); stopRoll(); } });
  bus.on("music-playing", () => { stop(); stopRoll(); });
  initRoll();
  paint();
}
