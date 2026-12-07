// The FifTeam Android app (the APK the owner gives to the people they trust): this same app, from the site, inside a
// native shell that adds what a web page can't do there:
//   the phone's own media controls (lock screen, Bluetooth, a wired car stereo) and Android Auto: the library to browse
//   in the car (Songs, Rebassed and its categories, Tones), play, pause, skip and seek; this player stays the one that
//   plays (the EQ and the knobs and everything else as ever), the shell only shows it and passes the buttons on
//   notifications (the server sends this app its notes even in the background, as it can't get web ones)
//   saving and sharing files (Save to phone, Share), which a page inside an app can't do on its own
//   the admin tools, for the people the owner made admins with /admin (the server checks again every time)
// Everywhere else (a browser, an iPhone, the installed web app) window.FifTeamAndroid isn't there and none of this runs.
import { player } from "./player.js";
import * as store from "./store.js";
import { bus, toast } from "./ui.js";
import { isAdmin } from "./ban.js";
import { categories } from "./categories.js";

const A = window.FifTeamAndroid;
export const inAndroidApp = !!A;
const me = () => { try { return localStorage.getItem("fifteam-social-me") || ""; } catch { return ""; } };
/** The admin tools: only in the Android app, only for an admin (made one with /admin). */
export const adminMode = () => inAndroidApp && isAdmin(me());
const call = (name, ...args) => { try { return A[name](...args); } catch (e) { console.log("android:", name, e && e.message); return null; } };

// ---------------------------------------------------------------------------------------------------- the library
// what Android Auto shows: each kind of track as a folder (and the rebass categories inside Rebassed), the covers small
const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
let sentLib = "";
function sendLibrary(list) {
  const item = (t) => ({ id: t.id, title: t.title, artist: t.artist || "", note: t.note || "", kind: t.kind || "song", d: Math.round(t.duration || 0), art: !!t.hasArt });
  const of = (k) => list.filter((t) => (t.kind || "song") === k);
  const lib = {
    songs: of("song").sort(byTitle).map(item),
    rebass: of("rebass").sort((a, b) => b.added - a.added).map(item),
    tones: of("tone").sort((a, b) => b.added - a.added).map(item),
    cats: categories.all().map((c) => ({ id: c.id, name: c.name, ids: c.ids.filter((id) => list.some((t) => t.id === id)) })).filter((c) => c.ids.length),
  };
  const text = JSON.stringify(lib);
  if (text === sentLib) return;
  sentLib = text;
  call("library", text);
  sendArt(list).catch(() => {});
}
/** A cover as a small square JPEG (base64), for the car's screen and the lock screen. */
async function jpeg(blob, size) {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(bmp.width, bmp.height), c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high";
  g.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
  bmp.close && bmp.close();
  return c.toDataURL("image/jpeg", 0.88).split(",")[1];
}
let artBusy = null;
async function sendArt(list, force) {
  if (artBusy) await artBusy;
  artBusy = (async () => {
    let have = new Set();
    try { have = new Set(JSON.parse(call("artIds") || "[]")); } catch {}
    for (const t of list) {
      if (!t.hasArt || (have.has(t.id) && !(force && force.has(t.id)))) continue;
      // (big enough for the car's full-screen player, behind the controls)
      try { const b = await store.getArt(t.id); if (b) call("art", t.id, await jpeg(b, 720)); } catch {}
    }
  })();
  try { await artBusy; } finally { artBusy = null; }
}

// ---------------------------------------------------------------------------------------------------- what's playing
function sendNow(t) {
  if (!t) return;
  call("nowPlaying", JSON.stringify({ id: t.id, title: t.title, artist: t.artist || "FifTeam Media", album: t.kind === "rebass" ? "Rebassed" : t.kind === "tone" ? "Tones" : t.album || "FifTeam Media", art: !!t.hasArt }));
  if (t.hasArt) sendArt([t]).catch(() => {});
}
let lastState = "";
function sendState() {
  const a = player.audio, t = player.current, d = a.duration;
  const st = { id: t ? t.id : "", playing: !!t && !a.paused && !a.ended, pos: Math.round((a.currentTime || 0) * 1000), dur: d && isFinite(d) ? Math.round(d * 1000) : 0, buffering: !!t && !a.paused && a.readyState < 3, next: player.upNext().length > 0 };
  const text = JSON.stringify(st);
  if (text !== lastState) { lastState = text; call("playback", text); }
}

// ---------------------------------------------------------------------------------------------------- the buttons
// from the car, the lock screen, a Bluetooth stereo or the notification
function command(raw) {
  let c = {}; try { c = typeof raw === "string" ? JSON.parse(raw) : raw || {}; } catch {}
  const a = player.audio, all = () => store.listTracks();
  switch (c.c) {
    case "play":
      if (player.current) a.play().catch(() => {});
      else all().then((l) => { const s = l.filter((t) => (t.kind || "song") === "rebass").sort((x, y) => y.added - x.added); const first = s[0] || l[0]; if (first) player.playFrom((s.length ? s : l).map((t) => t.id), first.id); });
      break;
    case "pause": a.pause(); break;
    case "stop": a.pause(); break;
    case "next": player.next(); break;
    case "prev": player.prev(); break;
    case "seek": if (isFinite(+c.ms)) a.currentTime = Math.max(0, +c.ms / 1000); break;
    case "playId": if (c.id) player.playFrom(Array.isArray(c.list) && c.list.includes(c.id) ? c.list : [c.id], c.id); break;
    case "search": {
      const q = String(c.q || "").trim().toLowerCase();
      all().then((l) => {
        const hit = q ? l.find((t) => t.title.toLowerCase() === q) || l.find((t) => t.title.toLowerCase().includes(q)) || l.find((t) => (t.artist || "").toLowerCase().includes(q)) : null;
        if (hit) player.playFrom(l.filter((t) => (t.kind || "song") === (hit.kind || "song")).map((t) => t.id), hit.id); else command({ c: "play" });
      });
      break;
    }
    case "open": {
      // (a notification tapped: the same as a web one, to the chat or post it's about)
      const data = c.data || {}, dm = data.dm, l = data.l || "", post = data.post || "", g = data.g || "";
      const msg = data.live ? { type: "open-live", live: data.live } : g ? { type: "open-group", g } : dm ? { type: "open-dm", dm, l } : post ? { type: "open-post", post, c: !!data.c, k: String(data.k || "") } : data.inbox ? { type: "open-inbox" } : { type: "open-activity" };
      if ("serviceWorker" in navigator) navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: msg }));
      break;
    }
    case "import": {
      // (a song shared to the app from another one: handed over by the shell at a link only it answers)
      fetch(c.url).then((r) => r.blob()).then(async (b) => {
        const f = new File([b], String(c.name || "song"), { type: String(c.type || b.type || "") });
        (await import("./library.js")).importFiles([f]);
      }).catch(() => toast("Couldn't bring that song in. Try again."));
      break;
    }
  }
  setTimeout(sendState, 300);
}

// ---------------------------------------------------------------------------------------------------- files
/** A file handed to the shell in pieces (base64), to save in Downloads or to share with another app. */
async function sendFile(kind, file, name) {
  const tok = call("fileBegin", kind, name || file.name || "file", file.type || "application/octet-stream");
  if (!tok) throw new Error("file");
  const STEP = 3 * 256 * 1024;   // (a multiple of 3: each piece's base64 stands on its own)
  for (let at = 0; at < file.size; at += STEP) {
    const buf = new Uint8Array(await file.slice(at, at + STEP).arrayBuffer());
    let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    if (call("fileChunk", tok, btoa(s)) !== "ok") throw new Error("file");
  }
  if (call("fileEnd", tok) !== "ok") throw new Error("file");
}
function fileShims() {
  // Save to phone: straight into Downloads (export.js asks for a save picker; this is the shell's)
  window.showSaveFilePicker = async (o = {}) => ({
    createWritable: async () => {
      const parts = [];
      return { write: async (d) => { parts.push(d); }, close: async () => { const b = new Blob(parts, { type: (parts[0] && parts[0].type) || "" }); await sendFile("save", b, o.suggestedName || "song"); } };
    },
  });
  // (a plain download link to a file made here, a Box Camera picture say: saved the same way)
  document.addEventListener("click", (e) => {
    const a = e.target && e.target.closest && e.target.closest("a[download]");
    if (!a || !/^(blob|data):/.test(a.href)) return;
    e.preventDefault();
    const name = a.getAttribute("download") || "file";
    fetch(a.href).then((r) => r.blob()).then((b) => sendFile("save", b, name)).then(() => toast("Saved to Downloads", 1800)).catch(() => toast("Couldn't save it. Try again."));
  }, true);
  // Share: the phone's own share sheet
  navigator.canShare = (d) => !!d && (Array.isArray(d.files) ? d.files.length > 0 : !!(d.url || d.text));
  navigator.share = async (d = {}) => {
    if (Array.isArray(d.files) && d.files.length) { await sendFile("share", d.files[0], d.files[0].name); return; }
    call("shareText", String(d.title || ""), String(d.text || ""), String(d.url || ""));
  };
}

// ---------------------------------------------------------------------------------------------------- the rest of a browser
// what Chrome does for an installed web app that a page inside an app can't do on its own: the phone's
function browserShims() {
  // Copy
  const clip = navigator.clipboard || {};
  const writeText = async (t) => { if (call("copy", String(t == null ? "" : t)) !== "ok") throw new Error("copy"); };
  try { Object.defineProperty(navigator, "clipboard", { configurable: true, value: Object.assign(Object.create(Object.getPrototypeOf(clip)), { writeText, readText: clip.readText ? clip.readText.bind(clip) : async () => "" }) }); } catch {}
  // the screen kept on (going live)
  const sentinel = () => { const s = new EventTarget(); s.released = false; s.type = "screen"; s.release = async () => { if (!s.released) { s.released = true; call("keepScreenOn", false); s.dispatchEvent(new Event("release")); } }; return s; };
  try { Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: async () => { call("keepScreenOn", true); return sentinel(); } } }); } catch {}
  // upright, or turning with the phone (Radio mode)
  const o = screen.orientation;
  if (o) {
    try { o.lock = async (m) => { call("orient", /portrait/.test(String(m)) ? "portrait" : "any"); }; } catch {}
    try { o.unlock = () => { call("orient", "any"); }; } catch {}
  }
}

// ---------------------------------------------------------------------------------------------------- notifications
function notes() {
  // (the server's notes come over the live connection; on screen the app shows them itself, in the background the
  // phone does)
  addEventListener("hub:note", (e) => {
    if (document.visibilityState === "visible") return;
    const m = e.detail || {};
    call("notify", JSON.stringify({ title: String(m.title || "FifTeam Media").slice(0, 80), body: String(m.body || "").slice(0, 200), tag: String((m.data && (m.data.post || m.data.dm || m.data.g)) || m.kind || ""), data: m.data || {} }));
  });
  // (the app's own notifications, a message arriving say: the phone's too)
  const show = (title, o = {}) => call("notify", JSON.stringify({ title: String(title || "FifTeam Media").slice(0, 80), body: String(o.body || "").slice(0, 200), tag: String(o.tag || ""), data: o.data || {} }));
  try { if (window.ServiceWorkerRegistration) ServiceWorkerRegistration.prototype.showNotification = async function (title, o) { show(title, o); }; } catch {}
  function N(title, o) { show(title, o); this.close = () => {}; }
  N.requestPermission = async () => call("askNotify") || "granted";
  Object.defineProperty(N, "permission", { get: () => call("notifyPermission") || "granted" });
  window.Notification = N;
}

export function initAndroid() {
  if (!A) return;
  document.documentElement.classList.add("android-app");
  fileShims();
  browserShims();
  notes();
  // the library, now and whenever it changes
  const set = player.setTracks.bind(player);
  player.setTracks = (list) => { set(list); sendLibrary(list); };
  bus.on("art", (id) => { store.listTracks().then((l) => sendArt(l.filter((t) => t.id === id), new Set([id]))).catch(() => {}); });
  // what's playing, and where it's up to
  bus.on("now", sendNow);
  const a = player.audio;
  for (const ev of ["play", "playing", "pause", "ended", "seeked", "loadedmetadata", "waiting", "canplay", "emptied", "durationchange"]) a.addEventListener(ev, sendState);
  setInterval(() => { if (!a.paused) sendState(); }, 5000);
  window.__ftNative = command;
  call("ready", "1");
}
