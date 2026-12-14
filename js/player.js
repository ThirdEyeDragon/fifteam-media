// The music player: one <audio> element (so it keeps playing with the screen off and shows on the lock screen), a queue,
// shuffle and repeat, the now-playing screen with the tilting cover, and the mini player above the tabs.
import * as store from "./store.js";
import { $, fmtTime, fill, artUrl, placeholderArt, bus, toast, marquee, softArt } from "./ui.js";
import { makeTilt } from "./tilt.js";
import { makeKnob } from "./knob.js";
import { eq, describe, GEQ_F, GEQ_MAX, geqResponse } from "./eq.js";
import { qualityText } from "./quality.js";
import { premiumNow, openPremium } from "./premium.js";
import { playingFromSite, playingAhead, songLinkNow, songLink } from "./builtins.js";
import { initLyrics } from "./lyrics.js";
/** A lossless file of the user's own (FLAC, WAV, AIFF, ALAC added from the phone): Premium to play. */
let premiumChecked = false;
export const losslessLocked = (t) => !!(t && t.q && t.q.lossless && (t.kind || "song") === "song" && t.from !== "locked" && !premiumNow());

const audio = new Audio();
audio.preload = "auto";
// (a song that comes with the app plays from the server: asked for openly, so the EQ and the levels can still hear it)
audio.crossOrigin = "anonymous";
const P = { tracks: new Map(), queue: [], order: [], pos: -1, shuffle: false, repeat: "off", cur: null, url: null, seeking: false };

export const player = {
  get current() { return P.cur; },
  get audio() { return audio; },
  get playing() { return !audio.paused; },
  pause() { audio.pause(); },
  setTracks(list) { P.tracks = new Map(list.map((t) => [t.id, t])); },
  /** Play `id`, with `ids` as the queue around it. */
  async playFrom(ids, id) {
    P.queue = ids.slice();
    buildOrder(id);
    await load(id, true);
  },
  toggle() {
    if (!P.cur) return;
    if (audio.paused) audio.play().catch(() => {}); else audio.pause();
  },
  next(auto = false) {
    if (!P.order.length) return;
    if (auto && P.repeat === "one") { audio.currentTime = 0; audio.play().catch(() => {}); return; }
    let i = P.pos + 1;
    if (i >= P.order.length) { if (P.repeat === "all" || !auto) i = 0; else { audio.pause(); audio.currentTime = 0; return; } }
    P.pos = i; load(P.order[i], true);
  },
  prev() {
    if (!P.order.length) return;
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    P.pos = (P.pos - 1 + P.order.length) % P.order.length;
    load(P.order[P.pos], true);
  },
  upNext() { return P.order.slice(P.pos + 1).concat(P.repeat === "all" ? P.order.slice(0, P.pos) : []).map((id) => P.tracks.get(id)).filter(Boolean); },
  playNext(id) {
    if (!P.cur) { this.playFrom([id], id); return; }
    const j = P.order.indexOf(id); if (j >= 0 && j !== P.pos) { P.order.splice(j, 1); if (j < P.pos) P.pos--; }
    P.order.splice(P.pos + 1, 0, id);
    if (!P.queue.includes(id)) P.queue.push(id);
  },
  forget(id) {
    const j = P.order.indexOf(id);
    if (j >= 0) { P.order.splice(j, 1); if (j < P.pos) P.pos--; }
    P.queue = P.queue.filter((x) => x !== id);
    if (P.cur && P.cur.id === id) { audio.pause(); audio.removeAttribute("src"); P.cur = null; render(); }
  },
};

function buildOrder(startId) {
  if (P.shuffle) {
    const rest = P.queue.filter((x) => x !== startId);
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    P.order = [startId, ...rest]; P.pos = 0;
  } else { P.order = P.queue.slice(); P.pos = Math.max(0, P.order.indexOf(startId)); }
}

let loads = 0;
async function load(id, autoplay) {
  const t = P.tracks.get(id);
  if (!t) return;
  // (the last one asked for is the one that plays, however long an earlier one takes)
  const mine = ++loads, late = () => mine !== loads;
  // (a new device may not have heard yet that the account has Premium: asked once before saying no)
  if (losslessLocked(t)) {
    if (!premiumChecked) { premiumChecked = true; try { await (await import("./ban.js")).checkBans(); } catch {} }
    if (losslessLocked(t)) { openPremium("lossless"); return; }
  }
  let blob = await store.localBlob(t);
  if (late()) return;
  // (a song that comes with the app, not on the phone yet: straight from the site, at once)
  if (!blob && t.src) { playingFromSite(id); const now = songLinkNow(t), u = now || (await songLink(t)); if (late()) return; start(t, u, "site", autoplay); return; }
  if (!blob && t.remote) {
    // (on the account, from another device: fetched now, kept here after)
    try { blob = await (await import("./cloud.js")).fetchSong(t, (k, n) => toast(n > 1 ? `Getting it from your library… ${Math.round((k / n) * 100)}%` : "Getting it from your library…", 60000)); toast("Ready", 900); }
    catch (e) { toast(e.message || "Couldn't get that song. Are you online?", 3000); return; }
    if (late()) return;
  }
  if (!blob && t.shared) {
    // (a rebass the admins posted for everyone: fetched the first time, kept here after)
    try { blob = await (await import("./shared.js")).fetchShared(t, (k, n) => toast(n > 1 ? `Getting the rebass… ${Math.round((k / n) * 100)}%` : "Getting the rebass…", 60000)); toast("Ready", 900); }
    catch (e) { toast(e.message || "Couldn't get that rebass. Are you online?", 3000); return; }
    if (late()) return;
  }
  if (!blob) { toast("That song's audio is missing. Add it again from your files."); return; }
  start(t, URL.createObjectURL(blob), "phone", autoplay);
}
function start(t, url, from, autoplay) {
  if (P.url && P.url.startsWith("blob:")) URL.revokeObjectURL(P.url);
  P.url = url; P.from = from;
  P.cur = t;
  audio.src = url;
  render();
  bus.emit("now", t);
  if (autoplay) audio.play().catch(() => toast("Tap play to start"));
}

async function coverFor(t) {
  if (!t) return new URL("../icons/fm-512.png", import.meta.url).href;
  if (t.hasArt) { const b = await store.getArt(t.id); const u = artUrl(t.id, b); if (u) return u; }
  return placeholderArt(t.title, t.kind || "song");
}

let tilt;
async function render() {
  const t = P.cur;
  marquee($("np-title"), t ? t.title : "Nothing playing");
  marquee($("np-artist"), t ? (t.artist || "Unknown artist") : "");
  const qn = $("np-q");
  if (qn) { const q = t && t.q; qn.hidden = !q; qn.replaceChildren(); if (q) { if (q.lossless) { const b = document.createElement("b"); b.textContent = "LOSSLESS"; qn.append(b, " "); } qn.append(qualityText(q)); } }
  const cover = await coverFor(t);
  $("art-img").src = cover;
  const amb = $("ambient");
  // the glow behind the art and the colour behind every screen: soft copies of the cover, made once per cover
  softArt(cover, { size: 96, pad: 0.21, blur: 6 }).then((u) => { if (P.cur === t) $("art-glow").style.backgroundImage = `url("${u}")`; });
  softArt(cover, { size: 64, blur: 5, sat: 1.7 }).then((u) => { if (P.cur === t) amb.style.backgroundImage = `url("${u}")`; });
  amb.classList.toggle("on", !!t);
  $("mini").classList.toggle("hide", !t || location.hash === "#player" || location.hash === "");
  if (t) {
    $("mini-thumb").style.backgroundImage = `url("${cover}")`;
    marquee($("mini-t"), t.title); $("mini-a").textContent = t.artist || "Unknown artist";
  }
  $("np-rebass").hidden = !t || t.kind === "tone";
  if ("mediaSession" in navigator && t) {
    const album = t.album || (t.kind === "rebass" ? "Rebassed" : t.kind === "tone" ? "Tones" : "FifTeam Media");
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist || "FifTeam Media", album, artwork: [{ src: cover, sizes: "512x512" }] });
    // then the cover as proper square images in the sizes lock screens, car screens and watches ask for
    const art = await sessionArtwork(t.id, cover);
    if (P.cur === t && art.length) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist || "FifTeam Media", album, artwork: art });
  }
}

// the cover for the system's "now playing" (lock screen, Bluetooth car stereos, CarPlay): square JPEGs, six sizes
let artCache = { id: null, list: [] };
async function sessionArtwork(id, src) {
  if (artCache.id === id) return artCache.list;
  for (const a of artCache.list) URL.revokeObjectURL(a.src);
  artCache = { id, list: [] };
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
    const s = Math.min(img.naturalWidth, img.naturalHeight), sx = (img.naturalWidth - s) / 2, sy = (img.naturalHeight - s) / 2;
    const list = [];
    for (const size of [96, 128, 192, 256, 384, 512]) {
      const c = document.createElement("canvas"); c.width = c.height = size;
      const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(img, sx, sy, s, s, 0, 0, size, size);
      const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.9));
      if (b) list.push({ src: URL.createObjectURL(b), sizes: `${size}x${size}`, type: "image/jpeg" });
    }
    if (artCache.id === id) artCache.list = list; else list.forEach((a) => URL.revokeObjectURL(a.src));
    return list;
  } catch { return []; }
}

function setPlayIcons() {
  const icon = audio.paused ? "#i-play" : "#i-pause";
  for (const id of ["np-play", "mini-play"]) {
    const b = $(id); b.querySelector("use").setAttribute("href", icon);
    b.setAttribute("aria-label", audio.paused ? "Play" : "Pause");
  }
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = audio.paused ? "paused" : "playing";
}

export function initPlayer() {
  initLyrics(audio);
  tilt = makeTilt({ stage: $("art-stage"), art: $("art"), img: $("art-img"), glow: $("art-glow"), sheen: $("art-sheen") });
  const mb = $("np-motion");
  mb.onclick = async () => { const ok = await tilt.enable(); mb.hidden = ok; toast(ok ? "Tilt your phone" : "Motion access is off. Allow it in Settings, Apps, Safari, Motion & Orientation Access."); };
  let askT = 0;
  bus.on("view", (v) => {
    if (v === "player") {
      tilt.start();
      // offer the switch only to a phone that needs asking (an iPhone): others send motion on their own
      clearTimeout(askT); askT = setTimeout(() => { mb.hidden = !tilt.needsPermission || !matchMedia("(pointer: coarse)").matches; }, 1500);
    } else tilt.stop();
    $("mini").classList.toggle("hide", !P.cur || v === "player");
  });

  // the tone knobs: BASS, MIDS, HIGHS, 0 (that band off) to 10 (loudest), 5 the song as it is; hold one 3 s to mute it
  eq.attach(audio);
  const sub = describe;
  // the lock: on, the knobs can't be moved or muted by an accidental touch (remembered)
  let knobsLocked = false;
  try { knobsLocked = localStorage.getItem("fifteam-knob-lock") === "1"; } catch {}
  const lockBtn = $("np-knob-lock"), knobsBox = $("np-knobs");
  const paintLock = () => {
    knobsBox.classList.toggle("locked", knobsLocked);
    $("np-geq").classList.toggle("locked", knobsLocked);
    lockBtn.setAttribute("aria-pressed", String(knobsLocked));
    lockBtn.setAttribute("aria-label", knobsLocked ? "Unlock the knobs" : "Lock the knobs");
  };
  lockBtn.onclick = () => {
    knobsLocked = !knobsLocked;
    try { localStorage.setItem("fifteam-knob-lock", knobsLocked ? "1" : "0"); } catch {}
    paintLock(); toast(knobsLocked ? "Knobs and EQ locked" : "Knobs and EQ unlocked", 1400);
  };
  paintLock();
  const locked = () => knobsLocked, onLocked = () => toast("The knobs are locked. Tap the lock to change them.", 2000);
  geqGraph(locked, () => toast("The EQ is locked. Tap the lock by the knobs to change it.", 2000));
  const knobs = {};
  // (moved somewhere else, the radio's faders: the knobs follow)
  bus.on("eq-set", ({ band, v }) => { if (knobs[band]) knobs[band].set(v); });
  for (const [id, band, label] of [["kn-bass", "bass", "Bass"], ["kn-mids", "mids", "Mids"], ["kn-highs", "highs", "Highs"]])
    knobs[band] = makeKnob($(id), { label, value: eq.values[band], muted: eq.isMuted(band), sub, locked, onLocked, onInput: (v) => eq.set(band, v), onMute: (m) => { eq.setMute(band, m); eq.engageIfNeeded(); toast(`${label} ${m ? "muted" : "on"}`, 1400); } });
  audio.addEventListener("play", () => eq.engageIfNeeded());
  bus.on("art", (id) => { if (P.cur && P.cur.id === id) { artCache.id = null; render(); } });

  $("np-play").onclick = () => { if (!P.cur) { location.hash = "#library"; return; } player.toggle(); };
  $("mini-play").onclick = (e) => { e.stopPropagation(); player.toggle(); };
  $("mini-next").onclick = (e) => { e.stopPropagation(); player.next(); };
  $("mini").onclick = () => { location.hash = "#player"; };
  $("np-next").onclick = () => player.next();
  $("np-prev").onclick = () => player.prev();
  $("np-shuffle").onclick = () => {
    P.shuffle = !P.shuffle; $("np-shuffle").classList.toggle("on", P.shuffle);
    if (P.cur) buildOrder(P.cur.id);
    toast(P.shuffle ? "Shuffle on" : "Shuffle off", 1500);
  };
  $("np-repeat").onclick = () => {
    P.repeat = P.repeat === "off" ? "all" : P.repeat === "all" ? "one" : "off";
    const b = $("np-repeat"); b.classList.toggle("on", P.repeat !== "off");
    b.querySelector("use").setAttribute("href", P.repeat === "one" ? "#i-repeat1" : "#i-repeat");
    toast(P.repeat === "off" ? "Repeat off" : P.repeat === "all" ? "Repeat all" : "Repeat this song", 1500);
  };
  $("np-rebass").onclick = () => { if (P.cur) bus.emit("rebass", P.cur); };
  $("np-queue").onclick = () => bus.emit("queue");

  const seek = $("np-seek");
  seek.addEventListener("input", () => { P.seeking = true; fill(seek); $("np-cur").textContent = fmtTime((seek.value / 1000) * (audio.duration || 0)); });
  seek.addEventListener("change", () => { if (audio.duration) audio.currentTime = (seek.value / 1000) * audio.duration; P.seeking = false; });
  audio.addEventListener("timeupdate", () => {
    const d = audio.duration || 0;
    if (!P.seeking && d) { seek.value = Math.round((audio.currentTime / d) * 1000); fill(seek); $("np-cur").textContent = fmtTime(audio.currentTime); }
    $("mini-bar").style.width = d ? `${(audio.currentTime / d) * 100}%` : "0";
    if ("mediaSession" in navigator && d && navigator.mediaSession.setPositionState) {
      try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: 1 }); } catch {}
    }
  });
  audio.addEventListener("loadedmetadata", () => { $("np-dur").textContent = fmtTime(audio.duration); });
  audio.addEventListener("play", setPlayIcons);
  audio.addEventListener("pause", setPlayIcons);
  audio.addEventListener("ended", () => player.next(true));
  // (a song from the site: the phone's other song downloads wait until all of it is here, or it's paused or over, so
  // they never take from the music on a slow connection)
  const allHere = () => { const d = audio.duration, b = audio.buffered; return !!(d && isFinite(d) && b.length && b.start(0) <= 0.5 && b.end(b.length - 1) >= d - 0.5); };
  const siteCheck = () => { if (P.from !== "site" || audio.paused || audio.ended || allHere()) playingAhead(); else if (P.cur) playingFromSite(P.cur.id); };
  for (const e of ["progress", "canplaythrough", "play", "playing", "pause", "ended", "emptied"]) audio.addEventListener(e, siteCheck);
  audio.addEventListener("error", () => {
    const t = P.cur;
    if (!t || !t.src || !audio.error || !audio.getAttribute("src")) return;
    // (the copy kept on the phone won't play: out, and from the site instead)
    if (P.from === "phone") { const at = audio.currentTime || 0; store.dropSong(t); start(t, songLinkNow(t) || store.songUrl(t), "site", true); if (at > 1) audio.addEventListener("loadedmetadata", () => { audio.currentTime = at; }, { once: true }); return; }
    toast(navigator.onLine === false ? "You're offline" : "Couldn't play that song. Try again.", 3000);
  });
  audio.addEventListener("play", () => bus.emit("music-playing"));
  if ("mediaSession" in navigator) {
    const ms = navigator.mediaSession;
    const h = (a, f) => { try { ms.setActionHandler(a, f); } catch {} };
    h("play", () => audio.play()); h("pause", () => audio.pause());
    h("stop", () => { audio.pause(); audio.currentTime = 0; });
    h("nexttrack", () => player.next()); h("previoustrack", () => player.prev());
    h("seekto", (d) => { if (d.seekTime != null) audio.currentTime = d.seekTime; });
    h("seekbackward", (d) => { audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 10)); });
    h("seekforward", (d) => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (d.seekOffset || 10)); });
  }
  render();
  setPlayIcons();
}

// ---------------------------------------------------------------------------------------------------- the 20-band EQ
/** The EQ under the knobs: a graph from 20 Hz to 20 kHz, its 20 bands as points, dragged up or down (-12 to +12 dB;
 * a double tap puts one back to 0), with the curve they make. Locked with the knobs. Flat to start. */
function geqGraph(locked, onLocked) {
  const cv = $("geq-cv"), read = $("geq-read"), flatBtn = $("geq-flat");
  const g = cv.getContext("2d");
  // (the bands kept in from the edges: the 20 Hz and 20 kHz points and their labels whole)
  const F0 = 20, F1 = 20000, TOP = 10, BOT = 18, PAD = 14;
  let W = 0, H = 0, dpr = 1, active = -1, lastTap = { i: -1, at: 0 };
  const xOf = (f) => PAD + (Math.log(f / F0) / Math.log(F1 / F0)) * (W - 2 * PAD);
  const fOf = (x) => F0 * Math.pow(F1 / F0, Math.max(0, Math.min(1, (x - PAD) / (W - 2 * PAD))));
  const yOf = (db) => TOP + ((GEQ_MAX - db) / (2 * GEQ_MAX)) * (H - TOP - BOT);
  const dbOf = (y) => Math.round(((GEQ_MAX - ((y - TOP) / (H - TOP - BOT)) * 2 * GEQ_MAX)) * 2) / 2;
  const fmtF = (f) => (f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1).replace(/\.0$/, "")}k` : `${Math.round(f)}`);
  const say = (i) => {
    const v = eq.geq;
    if (i >= 0) read.textContent = `${fmtF(GEQ_F[i])} Hz  ${v[i] > 0 ? "+" : v[i] < 0 ? "−" : ""}${Math.abs(v[i]).toFixed(1)} dB`;
    else read.textContent = v.every((x) => !x) ? "Flat" : `${v.filter((x) => x).length} band${v.filter((x) => x).length === 1 ? "" : "s"} moved`;
  };
  const size = () => {
    dpr = Math.min(3, devicePixelRatio || 1);
    const r = cv.getBoundingClientRect(); W = r.width; H = r.height;
    if (!W || !H) return false;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  };
  const paint = () => {
    if (!W && !size()) return;
    const v = eq.geq;
    g.clearRect(0, 0, W, H);
    // the grid: 0 dB, +/-6, +/-12; and the frequencies
    g.font = "600 9.5px system-ui, sans-serif"; g.textBaseline = "middle";
    for (const db of [12, 6, 0, -6, -12]) {
      const y = yOf(db);
      g.strokeStyle = db === 0 ? "rgba(190,196,255,0.35)" : "rgba(190,196,255,0.1)"; g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
    }
    g.fillStyle = "rgba(170,176,224,0.7)"; g.textAlign = "center";
    for (const f of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) {
      const x = Math.max(11, Math.min(W - 13, xOf(f)));
      g.fillText(fmtF(f), x, H - 7);
    }
    // the curve the bands make
    const grad = g.createLinearGradient(0, 0, W, 0); grad.addColorStop(0, "#2f78ff"); grad.addColorStop(0.55, "#7a4bff"); grad.addColorStop(1, "#bb4dff");
    g.beginPath();
    for (let k = 0; k <= 160; k++) { const x = PAD + (k / 160) * (W - 2 * PAD), y = yOf(Math.max(-GEQ_MAX - 2, Math.min(GEQ_MAX + 2, geqResponse(v, fOf(x))))); k ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.strokeStyle = grad; g.lineWidth = 2.4; g.stroke();
    g.lineTo(W - PAD, yOf(0)); g.lineTo(PAD, yOf(0)); g.closePath();
    g.fillStyle = "rgba(122,75,255,0.12)"; g.fill();
    // the 20 points
    GEQ_F.forEach((f, i) => {
      const x = xOf(f), y = yOf(v[i]);
      g.beginPath(); g.arc(x, y, i === active ? 7 : 4.5, 0, 2 * Math.PI);
      g.fillStyle = i === active ? "#fff" : v[i] ? "#c9b6ff" : "rgba(201,182,255,0.55)"; g.fill();
    });
  };
  const near = (x) => { let best = 0, d = Infinity; GEQ_F.forEach((f, i) => { const dd = Math.abs(xOf(f) - x); if (dd < d) { d = dd; best = i; } }); return best; };
  const at = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  cv.addEventListener("pointerdown", (e) => {
    if (locked()) { onLocked(); return; }
    const p = at(e), i = near(p.x);
    const now = Date.now();
    if (lastTap.i === i && now - lastTap.at < 320) { eq.setGeq(i, 0); lastTap = { i: -1, at: 0 }; active = i; say(i); paint(); return; }
    lastTap = { i, at: now };
    active = i; cv.setPointerCapture && cv.setPointerCapture(e.pointerId);
    eq.engageIfNeeded();
    eq.setGeq(i, dbOf(p.y)); say(i); paint();
    e.preventDefault();
  });
  cv.addEventListener("pointermove", (e) => {
    if (active < 0 || !(e.buttons || e.pointerType !== "mouse") || locked()) return;
    eq.setGeq(active, dbOf(at(e).y)); say(active); paint();
  });
  const end = () => { if (active < 0) return; active = -1; setTimeout(() => { if (active < 0) { say(-1); paint(); } }, 900); };
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  cv.style.touchAction = "none";
  flatBtn.onclick = () => { if (locked()) { onLocked(); return; } eq.setGeq(new Array(20).fill(0)); say(-1); paint(); toast("EQ flat", 1200); };
  addEventListener("resize", () => { if (size()) paint(); });
  bus.on("view", (vw) => { if (vw === "player") requestAnimationFrame(() => { if (size()) paint(); }); });
  requestAnimationFrame(() => { if (size()) paint(); });
  say(-1);
}
