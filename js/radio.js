// Radio mode: turn the phone sideways (the way you'd watch a video) and the app becomes a car's head unit: a clock and
// big buttons down the side, what's playing with large controls, the levels, what's next, and six presets along the
// bottom, like a stereo's. Upright again, it's the app as it was. On or off in Settings.
import { player } from "./player.js";
import { library } from "./library.js";
import { eq } from "./eq.js";
import * as store from "./store.js";
import { artUrl, placeholderArt, bus, toast, fmtTime, marquee } from "./ui.js";
import { makeTilt } from "./tilt.js";
import { isIOS } from "./export.js";

const KEY = "fifteam-radio", PRESETS = "fifteam-radio-presets";
const get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } };
const put = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
/** Radio mode on (the default) or off, from Settings. */
export const radioEnabled = () => get(KEY, "on") !== "off";
export function setRadio(on) { put(KEY, on ? "on" : "off"); lockUpright(); check(); }
/** Radio mode off: the installed app stays upright, as it always did (where the phone lets an app say so); on, it turns
 * with the phone. */
function lockUpright() {
  const o = screen.orientation; if (!o) return;
  try { if (radioEnabled()) { if (o.unlock) o.unlock(); } else if (o.lock) o.lock("portrait").catch(() => {}); } catch {}
}

// a phone on its side: wide, short, a touch screen
const SIDEWAYS = "(orientation: landscape) and (max-height: 540px) and (pointer: coarse)";
const R = { el: null, page: "home", shown: false, dismissed: false, raf: 0, clock: 0, cover: "", bars: null, peaks: null, battery: null, side: 0, want: 0, since: 0, rot: 0, locked: false, lockP: 0, kind: "song" };
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const icon = (id) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", "#" + id); s.append(u); return s; };
const btn = (cls, ico, label) => { const b = h("button", cls); b.type = "button"; if (ico) b.append(icon(ico)); if (label) b.setAttribute("aria-label", label); return b; };

async function coverOf(t) {
  if (!t) return placeholderArt("FifTeam", "song");
  if (t.hasArt) { try { const u = artUrl(t.id, await store.getArt(t.id)); if (u) return u; } catch {} }
  return placeholderArt(t.title, t.kind || "song");
}
/** Songs (A to Z), rebassed songs or tones (newest first): the radio's Music tabs. */
const KINDS = [["song", "Songs"], ["rebass", "Rebassed"], ["tone", "Tones"]];
const listOf = (kind) => library.all().filter((t) => (t.kind || "song") === kind).sort(kind === "song" ? (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) : (a, b) => (b.added || 0) - (a.added || 0));
/** The line under a track's name: a song's artist; a rebassed song's or a tone's own note. */
const subOf = (t) => ((t.kind || "song") === "song" ? t.artist || "Unknown artist" : t.note || t.artist || (t.kind === "tone" ? "Tone" : "Rebassed"));
/** Play a track, the list it's in queued around it. */
function playTrack(t) {
  if (!t) return;
  const ids = listOf(t.kind || "song").map((x) => x.id);
  player.playFrom(ids.includes(t.id) ? ids : [t.id], t.id);
}

// ---------------------------------------------------------------------------------------------------- when it shows
let mq = null;
const blocked = () => !!(document.fullscreenElement || document.webkitFullscreenElement || document.getElementById("bcam") || document.getElementById("viewer") || document.querySelector(".lv") || document.querySelector(".acct"));
/** Which way the screen itself is turned (0 upright, 90 its top to the left, -90 to the right, 180 upside down). */
function screenTurn() {
  let a = screen.orientation && typeof screen.orientation.angle === "number" ? screen.orientation.angle : typeof window.orientation === "number" ? window.orientation : 0;
  a = ((a % 360) + 360) % 360;
  return a === 90 ? 90 : a === 270 ? -90 : a === 180 ? 180 : 0;
}
const norm = (d) => { d = ((d % 360) + 360) % 360; return d > 180 ? d - 360 : d; };
/** Locked: the radio stays up however the phone's moved (upright again too), the same way up as when it was locked. */
export function setLock(on) {
  if (on && !R.shown) return;
  R.locked = !!on;
  if (on) R.lockP = norm(R.rot + screenTurn()) || 90;      // (the way the phone was held: the radio's turn on the screen's)
  paintLock(); check();
}
function paintLock() {
  const b = document.getElementById("rd-lock"); if (!b) return;
  b.classList.toggle("on", R.locked); b.setAttribute("aria-pressed", String(R.locked));
  b.lastChild.textContent = R.locked ? "Locked" : "Lock";
  b.setAttribute("aria-label", R.locked ? "Unlock radio mode" : "Lock radio mode on");
}
function check() {
  if (!mq) return;
  if (R.locked && R.shown) { if (!radioEnabled()) { R.locked = false; hide(); return; } turn(norm(R.lockP - screenTurn())); return; }
  // sideways: the screen turned with the phone; or the phone held sideways while the screen stays upright (rotation
  // lock on, or an installed app still told to stay upright), seen by its motion sensor: then the radio's drawn turned
  const bySensor = R.side !== 0 && !matchMedia("(orientation: landscape)").matches && matchMedia("(pointer: coarse)").matches && innerWidth <= 540;
  const sideways = mq.matches || bySensor;
  if (!sideways) R.dismissed = false;                   // (upright again: the next turn brings it back)
  const want = radioEnabled() && sideways && !R.dismissed && !blocked();
  if (want) { if (!R.shown) show(); turn(mq.matches ? 0 : R.side); } else if (R.shown) hide();
}
/** The radio drawn a quarter turn (90: the phone's top to the left; -90: to the right), filling the upright screen. */
function turn(rot) {
  const el = R.el; if (!el) return;
  R.rot = rot;
  el.classList.toggle("rot", !!rot); document.documentElement.classList.toggle("radio-rot", !!rot);
  if (rot) { const q = Math.abs(rot) === 90; el.style.width = `${q ? innerHeight : innerWidth}px`; el.style.height = `${q ? innerWidth : innerHeight}px`; el.style.transform = `translate(-50%, -50%) rotate(${rot}deg)`; }
  else { el.style.removeProperty("width"); el.style.removeProperty("height"); el.style.removeProperty("transform"); }
}
/** The phone's motion sensor: which way down is (from its tilt), so a phone held sideways is seen even when the screen
 * doesn't turn. A steady reading for a moment before it counts (no flicker). */
function onTilt(e) {
  if (e.beta == null || e.gamma == null) return;
  const b = (e.beta * Math.PI) / 180, g = (e.gamma * Math.PI) / 180;
  const gx = Math.cos(b) * Math.sin(g), gz = -Math.cos(b) * Math.cos(g);   // (down, in the phone's own terms)
  let s = R.side;
  if (Math.abs(gx) > 0.78 && Math.abs(gz) < 0.6) s = gx > 0 ? -90 : 90;
  else if (Math.abs(gx) < 0.55 || Math.abs(gz) > 0.75) s = 0;
  const now = Date.now();
  if (s !== R.want) { R.want = s; R.since = now; }
  if (s !== R.side && now - R.since > 700) { R.side = s; check(); }
}
/** On an iPhone the motion sensor needs a yes, given from a tap. */
export function askMotion() {
  try { if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") return DeviceOrientationEvent.requestPermission().then((r) => { put(KEY + "-motion", r); return r === "granted"; }, () => false); } catch {}
  return Promise.resolve(true);
}
/** How far along an element a touch is (0 to 1), along its own width ("x") or up its own height ("up"), the radio
 * turned or not. */
function along(e, el, axis) {
  const r = el.getBoundingClientRect(), rot = R.rot;
  const f = axis === "x"
    ? rot === 90 ? (e.clientY - r.top) / r.height : rot === -90 ? (r.bottom - e.clientY) / r.height : (e.clientX - r.left) / r.width
    : rot === 90 ? (e.clientX - r.left) / r.width : rot === -90 ? (r.right - e.clientX) / r.width : (r.bottom - e.clientY) / r.height;
  return Math.max(0, Math.min(1, f));
}
/** A note on the radio's own screen (it turns with the radio). */
function say(msg, ms = 2200) {
  if (!R.shown || !R.el) { toast(msg, ms); return; }
  let m = R.el.querySelector(".rd-msg");
  if (!m) { m = h("div", "rd-msg"); R.el.append(m); }
  m.textContent = msg; m.classList.add("on");
  clearTimeout(R.msgT); R.msgT = setTimeout(() => m.classList.remove("on"), ms);
}
function show() {
  if (!R.el) build();
  R.shown = true; R.el.hidden = false; document.documentElement.classList.add("radio-on");
  paintAll(); tick(); R.clock = setInterval(tick, 5000); loop(); if (R.tilt) R.tilt.start();
}
function hide() {
  R.shown = false; if (R.el) { R.el.hidden = true; turn(0); } document.documentElement.classList.remove("radio-on");
  clearInterval(R.clock); cancelAnimationFrame(R.raf); R.raf = 0; if (R.tilt) R.tilt.stop();
}

// ---------------------------------------------------------------------------------------------------- the head unit
function build() {
  const el = h("div", "rd"); el.id = "radio"; el.hidden = true; el.setAttribute("role", "application"); el.setAttribute("aria-label", "Radio mode");
  const bg = h("div", "rd-bg"); bg.id = "rd-bg";
  // the rail: the clock, the pages, back to the phone
  const rail = h("nav", "rd-rail");
  const clock = h("div", "rd-clock"); clock.append(h("b", "", ""), h("small", "", "")); clock.id = "rd-clock";
  const nav = h("div", "rd-nav");
  for (const [k, ico, label] of [["home", "i-playpause", "Home"], ["music", "i-lib", "Music"], ["sound", "i-bass", "Sound"]]) {
    const b = btn("rd-navb", ico, label); b.dataset.k = k; b.append(h("span", "", label));
    b.onclick = () => { R.page = k; paintPage(); };
    nav.append(b);
  }
  const out = btn("rd-navb rd-out", "i-close", "Back to the app"); out.append(h("span", "", "Exit"));
  out.onclick = () => { const was = R.locked; R.locked = false; paintLock(); R.dismissed = true; hide(); toast(was ? "Radio mode unlocked and closed" : "Radio's off until you turn the phone upright and back", 2600); };
  rail.append(clock, nav, out);
  // the screen
  const scr = h("div", "rd-screen");
  const bar = h("div", "rd-status");
  const src = h("div", "rd-src"); src.append(h("span", "rd-dot"), h("b", "", "MEDIA"), h("span", "", "FifTeam Media"));
  const right = h("div", "rd-sr");
  const vol = h("div", "rd-vol"); vol.id = "rd-vol";
  const vm = btn("rd-vb", null, "Volume down"); vm.textContent = "−";
  const vp = btn("rd-vb", null, "Volume up"); vp.textContent = "+";
  const vbar = h("div", "rd-vbar"); for (let i = 0; i < 10; i++) vbar.append(h("i"));
  vol.append(icon("i-vol"), vm, vbar, vp);
  const stepVol = (d) => { const a = player.audio; a.volume = Math.max(0, Math.min(1, Math.round((a.volume + d) * 10) / 10)); paintVol(); };
  vm.onclick = () => stepVol(-0.1); vp.onclick = () => stepVol(0.1);
  if (isIOS()) vol.hidden = true;                       // (an iPhone keeps the volume on its buttons)
  const batt = h("div", "rd-batt"); batt.id = "rd-batt"; batt.hidden = true;
  const lock = btn("rd-lockb", "i-lock", "Lock radio mode on"); lock.id = "rd-lock"; lock.append(h("span", "", "Lock"));
  lock.onclick = () => { setLock(!R.locked); say(R.locked ? "Locked: radio mode stays on, however the phone's held" : "Unlocked: it follows the phone again"); };
  right.append(lock, vol, batt);
  bar.append(src, right);
  const pages = h("div", "rd-pages");
  pages.append(homePage(), musicPage(), soundPage());
  // the presets, like a stereo's: tap to play, hold to save what's playing there
  const pre = h("div", "rd-presets"); pre.id = "rd-presets";
  for (let i = 0; i < 6; i++) {
    const p = btn("rd-pre"); p.dataset.i = i;
    let t0 = 0, held = false, timer = 0;
    p.addEventListener("pointerdown", () => { held = false; t0 = Date.now(); timer = setTimeout(() => { held = true; savePreset(i); }, 650); });
    const end = () => clearTimeout(timer);
    p.addEventListener("pointerup", end); p.addEventListener("pointercancel", end); p.addEventListener("pointerleave", end);
    p.addEventListener("click", () => { if (held || Date.now() - t0 > 650) return; const t = presetTrack(i); if (t) playTrack(t); else say(player.current ? `Hold ${i + 1} to save this song there` : "Play a song, then hold a number to save it there"); });
    p.addEventListener("contextmenu", (e) => e.preventDefault());
    pre.append(p);
  }
  scr.append(bar, pages, pre);
  el.append(bg, rail, scr);
  document.body.append(el);
  R.el = el;
  // a tap is a tap: finger down and up on the same button, hardly moved, acts at once (a browser can swallow the click
  // that should follow, e.g. straight after a fader's flicked); the click that does follow isn't counted twice
  let down = null, synth = null, synthAt = 0;
  el.addEventListener("pointerdown", (e) => { const b = e.target.closest("button"); down = b ? { b, x: e.clientX, y: e.clientY, t: Date.now() } : null; }, true);
  el.addEventListener("pointercancel", () => (down = null), true);
  el.addEventListener("pointerup", (e) => {
    const d = down; down = null;
    if (!d || e.pointerType === "mouse" || e.target.closest("button") !== d.b || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12 || Date.now() - d.t > 600) return;
    synth = d.b; synthAt = Date.now(); d.b.click();
  }, true);
  el.addEventListener("click", (e) => { if (e.isTrusted && synth && e.target.closest("button") === synth && Date.now() - synthAt < 900) { e.stopPropagation(); e.preventDefault(); } }, true);

  // what changes
  const a = player.audio;
  for (const ev of ["play", "pause"]) a.addEventListener(ev, () => { if (R.shown) { paintTransport(); loop(); } });
  a.addEventListener("timeupdate", () => R.shown && paintTime());
  a.addEventListener("volumechange", () => R.shown && paintVol());
  bus.on("now", () => R.shown && paintAll());
  if (navigator.getBattery) navigator.getBattery().then((b) => { R.battery = b; b.addEventListener("levelchange", paintBatt); b.addEventListener("chargingchange", paintBatt); paintBatt(); }, () => {});
}

// home: what's playing (big), the levels, what's next
function homePage() {
  const pg = h("section", "rd-page rd-home"); pg.dataset.k = "home";
  const np = h("div", "rd-card rd-np");
  const art = h("div", "rd-art"), glow = h("div", "rd-artglow"), tiltEl = h("div", "rd-artin"), sheen = h("div", "rd-sheen");
  const img = h("img"); img.id = "rd-art"; img.alt = ""; glow.id = "rd-artglow";
  tiltEl.append(img, sheen); art.append(glow, tiltEl);
  // (only the cover moves with the phone; everything else stays still)
  R.tilt = makeTilt({ stage: art, art: tiltEl, img, glow, sheen, turn: () => R.rot });
  const meta = h("div", "rd-meta");
  const t = h("div", "rd-title"); t.id = "rd-title";
  const ar = h("div", "rd-artist"); ar.id = "rd-artist";
  const prog = h("div", "rd-prog"); const bar = h("div", "rd-pbar"); const fillEl = h("i"); fillEl.id = "rd-pfill"; bar.append(fillEl);
  const times = h("div", "rd-times"); times.append(h("span", "", "0:00"), h("span", "", "0:00")); times.id = "rd-times";
  prog.append(bar, times);
  // (tap along the bar to go there)
  bar.addEventListener("pointerdown", (e) => { const a = player.audio; if (a.duration) a.currentTime = along(e, bar, "x") * a.duration; });
  const ctl = h("div", "rd-ctl");
  const sh = btn("rd-c rd-small", "i-shuffle", "Shuffle"); sh.id = "rd-shuf";
  const pv = btn("rd-c", "i-prev", "Previous"), pl = btn("rd-c rd-play", "i-play", "Play"), nx = btn("rd-c", "i-next", "Next");
  const rp = btn("rd-c rd-small", "i-repeat", "Repeat"); rp.id = "rd-rep";
  pl.id = "rd-play";
  pv.onclick = () => player.prev(); nx.onclick = () => player.next();
  pl.onclick = () => { if (!player.current) { const s = library.songs(); if (s.length) playTrack(s[0]); else say("Add songs in your Library first"); return; } player.toggle(); };
  // (the app's own shuffle and repeat: pressing them there keeps both screens the same)
  sh.onclick = () => { document.getElementById("np-shuffle")?.click(); paintTransport(); };
  rp.onclick = () => { document.getElementById("np-repeat")?.click(); paintTransport(); };
  ctl.append(sh, pv, pl, nx, rp);
  meta.append(t, ar, prog, ctl);
  np.append(art, meta);
  const side = h("div", "rd-side");
  const lv = h("div", "rd-card rd-lv");
  const lvh = h("div", "rd-ch"); lvh.append(h("b", "", "Levels"), h("small", "", "")); lvh.id = "rd-lvh";
  const cv = h("canvas", "rd-cv"); cv.id = "rd-cv";
  lv.append(lvh, cv);
  const nextC = h("div", "rd-card rd-next");
  nextC.append(h("div", "rd-ch", "Up next"));
  const list = h("div", "rd-nlist"); list.id = "rd-nlist"; nextC.append(list);
  side.append(lv, nextC);
  pg.append(np, side);
  return pg;
}

// music: every song, big rows, and shuffle all
function musicPage() {
  const pg = h("section", "rd-page rd-music"); pg.dataset.k = "music";
  const head = h("div", "rd-mhead");
  const tabs = h("div", "rd-tabs"); tabs.id = "rd-tabs";
  for (const [k, label] of KINDS) {
    const t = btn("rd-tab"); t.dataset.k = k; t.append(h("span", "", label), h("em", "", ""));
    t.onclick = () => { R.kind = k; paintMusic(); };
    tabs.append(t);
  }
  head.append(tabs);
  const shuf = btn("rd-pill", "i-shuffle"); shuf.append("Shuffle");
  shuf.onclick = () => { const s = listOf(R.kind); if (!s.length) { say("Nothing here yet"); return; } const sb = document.getElementById("np-shuffle"); if (sb && !sb.classList.contains("on")) sb.click(); playTrack(s[Math.floor(Math.random() * s.length)]); R.page = "home"; paintPage(); };
  head.append(shuf);
  const list = h("div", "rd-mlist"); list.id = "rd-mlist";
  pg.append(head, list);
  return pg;
}

// sound: the three bands as a stereo's faders, 0 to 10
function soundPage() {
  const pg = h("section", "rd-page rd-sound"); pg.dataset.k = "sound";
  const faders = h("div", "rd-faders"); faders.id = "rd-faders";
  for (const [band, label] of [["bass", "Bass"], ["mids", "Mids"], ["highs", "Highs"]]) {
    const f = h("div", "rd-fader"); f.dataset.band = band;
    const val = h("b", "rd-fv", "5");
    const track = h("div", "rd-ft"); const fl = h("i", "rd-ff"); const knob = h("span", "rd-fk"); track.append(fl, knob);
    for (let i = 0; i <= 10; i++) { const tk = h("em", "rd-tick" + (i === 5 ? " mid" : "")); tk.style.bottom = `${i * 10}%`; track.append(tk); }
    const setFrom = (e) => {
      const v = Math.round(along(e, track, "up") * 20) / 2;
      if (v === eq.values[band]) return;
      eq.engageIfNeeded(); eq.set(band, v); bus.emit("eq-set", { band, v }); paintSound();
    };
    track.addEventListener("pointerdown", (e) => { track.setPointerCapture && track.setPointerCapture(e.pointerId); setFrom(e); });
    track.addEventListener("pointermove", (e) => { if (e.buttons || e.pointerType !== "mouse") if (track.hasPointerCapture && track.hasPointerCapture(e.pointerId)) setFrom(e); });
    f.append(val, track, h("span", "rd-fl", label));
    faders.append(f);
  }
  const side = h("div", "rd-sside");
  const flat = btn("rd-pill", null); flat.textContent = "Flat (all at 5)";
  flat.onclick = () => { eq.engageIfNeeded(); for (const b of ["bass", "mids", "highs"]) { eq.set(b, 5); bus.emit("eq-set", { band: b, v: 5 }); } paintSound(); };
  side.append(h("b", "", "Sound"), flat);
  pg.append(faders, side);
  return pg;
}

// ---------------------------------------------------------------------------------------------------- painting
function paintAll() { paintLock(); paintNow(); paintTransport(); paintTime(); paintVol(); paintPresets(); paintNext(); paintPage(); paintSound(); paintBatt(); }
function paintPage() {
  if (!R.el) return;
  R.el.querySelectorAll(".rd-navb[data-k]").forEach((b) => b.classList.toggle("on", b.dataset.k === R.page));
  R.el.querySelectorAll(".rd-page").forEach((p) => (p.hidden = p.dataset.k !== R.page));
  if (R.page === "music") { if (player.current && R.musicFor !== player.current.id) { R.musicFor = player.current.id; R.kind = player.current.kind || "song"; } paintMusic(); }
}
async function paintNow() {
  const t = player.current;
  marquee(document.getElementById("rd-title"), t ? t.title : "Nothing playing");
  marquee(document.getElementById("rd-artist"), t ? subOf(t) : "Pick a song in Music");
  const u = await coverOf(t);
  if (player.current !== t) return;
  document.getElementById("rd-art").src = u;
  if (R.cover !== u) { R.cover = u; document.getElementById("rd-bg").style.backgroundImage = `url("${u}")`; document.getElementById("rd-artglow").style.backgroundImage = `url("${u}")`; }
  paintNext();
}
function paintTransport() {
  const pl = document.getElementById("rd-play"); if (!pl) return;
  const on = player.playing;
  pl.querySelector("use").setAttribute("href", on ? "#i-pause" : "#i-play"); pl.setAttribute("aria-label", on ? "Pause" : "Play");
  const s = document.getElementById("np-shuffle"), r = document.getElementById("np-repeat");
  document.getElementById("rd-shuf").classList.toggle("on", !!(s && s.classList.contains("on")));
  const rp = document.getElementById("rd-rep");
  rp.classList.toggle("on", !!(r && r.classList.contains("on")));
  rp.querySelector("use").setAttribute("href", r && r.querySelector("use")?.getAttribute("href") === "#i-repeat1" ? "#i-repeat1" : "#i-repeat");
}
function paintTime() {
  const a = player.audio, d = a.duration || 0, c = a.currentTime || 0;
  const f = document.getElementById("rd-pfill"); if (!f) return;
  f.style.width = d ? `${(c / d) * 100}%` : "0";
  const [x, y] = document.getElementById("rd-times").children;
  x.textContent = fmtTime(c); y.textContent = d ? "-" + fmtTime(Math.max(0, d - c)) : "0:00";
}
function paintVol() {
  const v = Math.round(player.audio.volume * 10);
  document.querySelectorAll("#rd-vol .rd-vbar i").forEach((i, k) => i.classList.toggle("on", k < v));
}
function paintBatt() {
  const el = document.getElementById("rd-batt"), b = R.battery; if (!el || !b) return;
  el.hidden = false; el.replaceChildren();
  const cell = h("span", "rd-bcell"); const lvl = h("i"); lvl.style.width = `${Math.round(b.level * 100)}%`; cell.append(lvl);
  if (b.level <= 0.2 && !b.charging) cell.classList.add("low");
  el.append(cell, h("span", "", `${Math.round(b.level * 100)}%${b.charging ? " charging" : ""}`));
}
function tick() {
  const c = document.getElementById("rd-clock"); if (!c) return;
  const now = new Date();
  c.children[0].textContent = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M$/i, "");
  c.children[1].textContent = now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}
function presets() { try { const a = JSON.parse(get(PRESETS, "[]")); return Array.isArray(a) ? a : []; } catch { return []; } }
const presetTrack = (i) => { const id = presets()[i]; return id ? library.all().find((t) => t.id === id) || null : null; };
function savePreset(i) {
  const t = player.current;
  if (!t) { say("Play a song first, then hold a number to save it"); return; }
  const p = presets(); while (p.length < 6) p.push(null); p[i] = t.id; put(PRESETS, JSON.stringify(p));
  if (navigator.vibrate) try { navigator.vibrate(30); } catch {}
  say(`Saved to ${i + 1}: ${t.title}`, 1800); paintPresets();
}
async function paintPresets() {
  const box = document.getElementById("rd-presets"); if (!box) return;
  const cur = player.current;
  for (const p of box.children) {
    const i = +p.dataset.i, t = presetTrack(i);
    p.replaceChildren(h("b", "rd-pn", String(i + 1)));
    p.classList.toggle("on", !!(t && cur && t.id === cur.id));
    p.classList.toggle("empty", !t);
    if (t) {
      const im = h("img"); im.alt = ""; p.append(im, h("span", "rd-pt", t.title));
      coverOf(t).then((u) => (im.src = u));
    } else p.append(h("span", "rd-pt", "Hold to save"));
  }
}
function paintNext() {
  const box = document.getElementById("rd-nlist"); if (!box) return;
  box.replaceChildren();
  const up = player.upNext().slice(0, 3);
  if (!up.length) { box.append(h("small", "rd-empty", player.current ? "Nothing after this one" : "Nothing queued")); return; }
  for (const t of up) {
    const r = btn("rd-nrow"); const im = h("img"); im.alt = "";
    const tx = h("div"); tx.append(h("b", "", t.title), h("small", "", subOf(t)));
    r.append(im, tx); r.onclick = () => playTrack(t);
    coverOf(t).then((u) => (im.src = u));
    box.append(r);
  }
}
let musicObs = null;
function paintMusic() {
  const list = document.getElementById("rd-mlist"); if (!list) return;
  const songs = listOf(R.kind), cur = player.current;
  document.querySelectorAll("#rd-tabs .rd-tab").forEach((b) => { b.classList.toggle("on", b.dataset.k === R.kind); b.lastChild.textContent = String(listOf(b.dataset.k).length); });
  list.replaceChildren(); list.scrollTop = 0;
  if (!songs.length) { list.append(h("div", "rd-empty", R.kind === "song" ? "No songs yet. Add some in your Library." : R.kind === "rebass" ? "No rebassed songs yet. Make one in Rebass." : "No tones saved yet. Save one in Tones.")); return; }
  if (musicObs) musicObs.disconnect();
  musicObs = "IntersectionObserver" in window ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { const im = e.target; musicObs.unobserve(im); const t = songs.find((s) => s.id === im.dataset.id); coverOf(t).then((u) => (im.src = u)); } }, { root: list, rootMargin: "200px" }) : null;
  for (const t of songs) {
    const r = btn("rd-mrow" + (cur && cur.id === t.id ? " on" : ""));
    const im = h("img"); im.alt = ""; im.dataset.id = t.id;
    const tx = h("div"); tx.append(h("b", "", t.title), h("small", "", subOf(t)));
    r.append(im, tx, h("span", "rd-mdur", t.duration ? fmtTime(t.duration) : ""));
    r.onclick = () => { playTrack(t); R.page = "home"; paintPage(); };
    if (musicObs) musicObs.observe(im); else coverOf(t).then((u) => (im.src = u));
    list.append(r);
  }
}
function paintSound() {
  const v = eq.values;
  document.querySelectorAll("#rd-faders .rd-fader").forEach((f) => {
    const x = v[f.dataset.band] ?? 5, pc = `${x * 10}%`;
    f.querySelector(".rd-fv").textContent = Number.isInteger(x) ? String(x) : x.toFixed(1);
    f.querySelector(".rd-ff").style.height = pc; f.querySelector(".rd-fk").style.bottom = pc;
    f.classList.toggle("muted", eq.isMuted(f.dataset.band));
  });
  const lh = document.getElementById("rd-lvh");
  if (lh) lh.children[1].textContent = `Bass ${v.bass} · Mids ${v.mids} · Highs ${v.highs}`;
}

// the levels: the song's spectrum as one smooth, flowing line, bass on the left, filled below
function loop() {
  if (R.raf || !R.shown) return;
  const cv = document.getElementById("rd-cv"); if (!cv) return;
  const N = 56, F0 = 25, F1 = 16000;
  R.bars = R.bars || new Float32Array(N);
  let data = null;
  const frame = () => {
    R.raf = 0;
    if (!R.shown) return;
    const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
    if (!W || !H) { R.raf = requestAnimationFrame(frame); return; }
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = cv.getContext("2d"); g.clearRect(0, 0, W, H);
    // (the song's levels: read from the song itself where the knobs already have it on their path; otherwise from the
    // song's file, at the play position, so the music itself is never moved (moving it is a gap in the music))
    const live = player.playing ? eq.analyser(false) : null, an = live || (player.playing ? fileLevels() : null);
    let lv = null;
    if (an) {
      if (!data || data.length !== an.frequencyBinCount) data = new Uint8Array(an.frequencyBinCount);
      an.getByteFrequencyData(data);
      const nyq = an.context.sampleRate / 2;
      lv = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const fa = F0 * Math.pow(F1 / F0, i / N), fb = F0 * Math.pow(F1 / F0, (i + 1) / N);
        const a = Math.floor((fa / nyq) * data.length), b = Math.max(a + 1, Math.ceil((fb / nyq) * data.length));
        let m = 0, n = 0; for (let k = a; k < b && k < data.length; k++) { m += data[k]; n++; }
        lv[i] = n ? m / n / 255 : 0;
      }
      // (the analyser hears the song as the app sends it out; the speaker plays it a moment later (the phone's audio
      // delay, longer inside the Android app): shown when it's heard, not before)
      if (live) lv = heardLater(lv, heardDelay(live.context));
    }
    if (lv) for (let i = 0; i < N; i++) { const v = lv[i], cur = R.bars[i]; R.bars[i] = cur + (v - cur) * (v > cur ? 0.45 : 0.12); }   // (up quickly, down gently)
    else for (let i = 0; i < N; i++) R.bars[i] *= 0.9;
    // a little smoothing across neighbours, then one curve through it all
    const sm = new Float32Array(N);
    for (let i = 0; i < N; i++) sm[i] = (R.bars[Math.max(0, i - 1)] + 2 * R.bars[i] + R.bars[Math.min(N - 1, i + 1)]) / 4;
    const top = 6 * dpr, base = H - 2 * dpr;
    const pts = Array.from(sm, (v, i) => [(i / (N - 1)) * W, base - Math.min(1, v) * (base - top)]);
    const path = () => {
      g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < N - 1; i++) { const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2; g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my); }
      g.lineTo(pts[N - 1][0], pts[N - 1][1]);
    };
    const across = g.createLinearGradient(0, 0, W, 0); across.addColorStop(0, "#2f78ff"); across.addColorStop(0.55, "#7a4bff"); across.addColorStop(1, "#bb4dff");
    const down = g.createLinearGradient(0, top, 0, base); down.addColorStop(0, "rgba(150, 110, 255, 0.55)"); down.addColorStop(1, "rgba(47, 120, 255, 0.03)");
    g.beginPath(); path(); g.lineTo(W, base); g.lineTo(0, base); g.closePath(); g.fillStyle = down; g.fill();
    g.save(); g.beginPath(); path(); g.lineWidth = 2.5 * dpr; g.lineJoin = "round"; g.lineCap = "round"; g.strokeStyle = across;
    g.shadowColor = "rgba(160, 110, 255, 0.9)"; g.shadowBlur = 12 * dpr; g.stroke(); g.restore();
    g.fillStyle = "rgba(190, 196, 255, 0.12)"; g.fillRect(0, base, W, 1 * dpr);
    if (player.playing || R.bars.some((v) => v > 0.01)) R.raf = requestAnimationFrame(frame);
  };
  R.raf = requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------------------------------- in time with what's heard
/** How long after the app has the sound the phone plays it (seconds): its audio delay, as the phone says. */
function heardDelay(ctx) {
  const d = (+(ctx && ctx.outputLatency) || 0) + (+(ctx && ctx.baseLatency) || 0);
  return Math.min(0.6, Math.max(0, d));
}
/** The levels as they were `delay` seconds ago (kept a moment, so the graph moves with the sound, not ahead of it). */
const HL = [];
function heardLater(lv, delay) {
  const now = performance.now();
  HL.push({ t: now, lv });
  while (HL.length > 2 && HL[1].t <= now - delay * 1000) HL.shift();
  if (HL.length > 90) HL.splice(0, HL.length - 90);
  return HL[0].t <= now - delay * 1000 || delay <= 0 ? HL[0].lv : null;
}
/** Where the song is, to the frame: the player says where it is only every so often on some phones (inside the Android
 * app, a few times a second), so between those it's carried on from the last one at the speed it plays. */
const PC = { ct: -1, at: 0 };
function playPos() {
  const a = player.audio, ct = a.currentTime || 0, now = performance.now();
  if (ct !== PC.ct || a.paused) { PC.ct = ct; PC.at = now; return ct; }
  return ct + (Math.min(500, now - PC.at) / 1000) * (a.playbackRate || 1);
}

// ---------------------------------------------------------------------------------------------------- levels from the file
// The song playing, decoded once (one channel, 24 kHz: enough for the levels), and at each frame the spectrum of the
// moment it's at, like an analyser on the music would give, without touching the music.
const FL = { id: "", pcm: null, sr: 24000, busy: "", re: new Float32Array(2048), im: new Float32Array(2048), win: null };
function fileLevels() {
  const t = player.current;
  if (!t) return null;
  if (FL.id !== t.id) {
    if (FL.busy !== t.id) {
      FL.busy = t.id; FL.pcm = null;
      store.localBlob(t).then(async (blob) => {
        // (not on the phone yet, playing from the site: looked for again shortly)
        if (!blob) { setTimeout(() => { if (FL.busy === t.id && FL.id !== t.id) FL.busy = ""; }, 3000); return; }
        const ctx = new OfflineAudioContext(1, 1, FL.sr), buf = await ctx.decodeAudioData(await blob.arrayBuffer());
        const pcm = new Float32Array(buf.length);
        for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) pcm[i] += d[i] / buf.numberOfChannels; }
        if (FL.busy === t.id) { FL.pcm = pcm; FL.id = t.id; }
      }).catch(() => {});
    }
    return null;
  }
  const N = 2048;
  if (!FL.win) { FL.win = new Float32Array(N); for (let i = 0; i < N; i++) FL.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)); }
  return {
    frequencyBinCount: N / 2, context: { sampleRate: FL.sr },
    getByteFrequencyData(out) {
      // (the moment being heard in the middle of the window, as an analyser's would be)
      const end = Math.floor(playPos() * FL.sr) + N / 2, pcm = FL.pcm, re = FL.re, im = FL.im;
      for (let i = 0; i < N; i++) { const k = end - N + i; re[i] = (k >= 0 && k < pcm.length ? pcm[k] : 0) * FL.win[i]; im[i] = 0; }
      for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let x = re[i]; re[i] = re[j]; re[j] = x; x = im[i]; im[i] = im[j]; im[j] = x; } }
      for (let len = 2; len <= N; len <<= 1) {
        const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
        for (let i = 0; i < N; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) {
          const p = i + k, q = p + len / 2, vr = re[q] * cr - im[q] * ci, vi = re[q] * ci + im[q] * cr;
          re[q] = re[p] - vr; im[q] = im[p] - vi; re[p] += vr; im[p] += vi;
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } }
      }
      // (as an analyser shows it: -95 to -6 dB across 0 to 255)
      for (let k = 0; k < out.length; k++) { const m = Math.hypot(re[k], im[k]) / (N / 4), db = 20 * Math.log10(m + 1e-12); out[k] = Math.max(0, Math.min(255, Math.round(((db + 95) / 89) * 255))); }
    },
  };
}

export function initRadio() {
  if (!window.matchMedia) return;
  mq = matchMedia(SIDEWAYS);
  lockUpright();
  const on = () => check();
  mq.addEventListener ? mq.addEventListener("change", on) : mq.addListener(on);
  addEventListener("resize", on); addEventListener("orientationchange", on);
  document.addEventListener("fullscreenchange", on); document.addEventListener("webkitfullscreenchange", on);
  // (a stream, a video or the camera opening or closing: checked again)
  new MutationObserver(on).observe(document.body, { childList: true });
  addEventListener("deviceorientation", onTilt);
  if (isIOS() && !get(KEY + "-motion", "")) {
    const ask = () => { removeEventListener("click", ask, true); if (radioEnabled()) askMotion(); };
    addEventListener("click", ask, true);
  }
  setInterval(() => { if (mq.matches || R.side) check(); }, 1500);
  bus.on("eq-set", () => R.shown && paintSound());
  check();
}
