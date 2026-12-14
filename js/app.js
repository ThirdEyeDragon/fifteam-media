// FifTeam Media: wiring the screens together.
import { $, bus, toast, openLayers } from "./ui.js";
import { player } from "./player.js";

export const APP_VERSION = "2.93";
import * as store from "./store.js";
import { initPlayer } from "./player.js";
import { initAndroid } from "./android.js";
import { initLibrary, library, importFiles } from "./library.js";
import { initRebass, rebass, checkLight } from "./rebass.js";
import { initTones } from "./tones.js";
import { initBox } from "./box.js";
import { initRadio } from "./radio.js";
import { initSettings } from "./settings.js";
import { initPush } from "./push.js";
import { initPremium } from "./premium.js";
import { initDemo } from "./demo.js";
import { initSocial, openSolo, closeSolo } from "./social.js";
import { initBan } from "./ban.js";
import { initAccount } from "./account.js";
import { initPresence } from "./meta.js";
import { installGate, nameGate } from "./gate.js";

const VIEWS = ["player", "library", "rebass", "social", "tones", "box"];
function route() {
  // (an old link with a rebass code in it: just the library now)
  if (/^#code=/.test(location.hash)) history.replaceState(null, "", location.pathname + "#library");
  // (a post's picture or video in a tab of its own: the media full screen, nothing of the app around it)
  const see = location.hash.match(/^#see\/([^/]+)\/?(\d*)/);
  if (see) { if (!document.getElementById("solo")) openSolo(decodeURIComponent(see[1]), +see[2] || 0); return; }
  if (document.body.classList.contains("solo")) { closeSolo(); document.body.classList.remove("solo"); }
  let v = location.hash.slice(1);
  if (!VIEWS.includes(v)) v = "player";
  for (const k of VIEWS) $("view-" + k).classList.toggle("active", k === v);
  document.querySelectorAll("#tabs a").forEach((a) => a.classList.toggle("on", a.dataset.v === v));
  bus.emit("view", v);
}

/** The top bar (the name, your picture, the bell, messages, settings) slides away while scrolling down, to show more of
 * the screen, and comes straight back at the smallest scroll up (or at the top). It sits over the screens, which keep
 * its height clear at their top. */
function topBar() {
  const top = document.querySelector(".top");
  if (!top) return;
  const fit = () => document.documentElement.style.setProperty("--top-h", top.offsetHeight + "px");
  fit();
  if ("ResizeObserver" in window) new ResizeObserver(fit).observe(top); else addEventListener("resize", fit);
  const last = new WeakMap();
  const show = (on) => top.classList.toggle("hide", !on);
  document.addEventListener("scroll", (e) => {
    const v = e.target;
    if (!(v instanceof Element) || !v.classList.contains("view") || !v.classList.contains("active")) return;
    const y = v.scrollTop, prev = last.has(v) ? last.get(v) : y;
    last.set(v, y);
    top.classList.toggle("solid", y > 4);
    if (y < 40) show(true);
    else if (y - prev > 4) show(false);
    else if (prev - y > 0.5) show(true);
  }, { capture: true, passive: true });
  bus.on("view", (name) => { show(true); const v = $("view-" + name); top.classList.toggle("solid", !!v && v.scrollTop > 4); });
}

/** Back with a swipe in from the left edge (the way an iPhone app goes back; Android's own back gesture and button work
 * too): the top layer closes (the full-screen viewer, then an open sheet), or with none open, the screen before. An
 * arrow follows the finger and goes once it's far enough. */
// (the screens moved through inside the app, so a swipe back never leaves it: going back to the one before pops one off)
const visited = [location.hash || "#player"];
let trail = 0;
function swipeBack() {
  addEventListener("hashchange", () => {
    const h = location.hash || "#player";
    if (visited.length > 1 && visited[visited.length - 2] === h) visited.pop(); else if (visited[visited.length - 1] !== h) visited.push(h);
    trail = visited.length - 1;
  });
  const arrow = document.createElement("div"); arrow.className = "swipe-back"; arrow.setAttribute("aria-hidden", "true"); arrow.textContent = "‹";
  document.body.appendChild(arrow);
  let x0 = null, y0 = 0, dx = 0, off = false;
  addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    x0 = e.touches.length === 1 && t.clientX < 24 && (openLayers() || trail > 0) ? t.clientX : null; y0 = t.clientY; dx = 0; off = false;
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (x0 == null) return;
    const t = e.touches[0]; dx = t.clientX - x0;
    if (Math.abs(t.clientY - y0) > 60 && dx < 40) { off = true; x0 = null; arrow.style.opacity = "0"; return; }
    const k = Math.max(0, Math.min(1, dx / 90));
    arrow.style.opacity = String(k); arrow.style.transform = `translate3d(${(k * 34 - 34).toFixed(1)}px, -50%, 0) scale(${(0.7 + k * 0.3).toFixed(2)})`;
    arrow.classList.toggle("go", dx > 70);
  }, { passive: true });
  const end = () => {
    if (x0 == null) return;
    const go = !off && dx > 70;
    x0 = null; arrow.style.opacity = "0"; arrow.classList.remove("go");
    if (go) history.back();
  };
  addEventListener("touchend", end); addEventListener("touchcancel", end);
}

async function boot() {
  // holding down anywhere (a picture, a link, a name): no copy, save or open menu; only where there's typing
  addEventListener("contextmenu", (e) => { if (!e.target.closest("input, textarea, [contenteditable], .selectable")) e.preventDefault(); });
  topBar();
  swipeBack();
  initBan();
  // (a browser tab: only how to install the app; it still registers its service worker, so the phone can install it)
  if (!installGate()) { registerWorker(); return; }
  // (signed in, or the sign-in screen over everything until then; then a username, if the account has none)
  initAccount().then((ok) => { if (ok) nameGate(); });
  addEventListener("fifteam-signed-in", () => nameGate());
  // (the download page offers "Open" rather than "Download" on a phone that has the app)
  try { if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) localStorage.setItem("fifteam-installed", "1"); } catch {}
  addEventListener("appinstalled", () => { try { localStorage.setItem("fifteam-installed", "1"); } catch {} });
  initPlayer();
  initAndroid();
  initLibrary();
  initRebass();
  checkLight(APP_VERSION);
  initTones();
  initBox();
  initSettings();
  initRadio();
  initDemo();
  initSocial();
  initPresence();
  initPush();
  initPremium();
  iconNote();
  await library.refresh().catch(() => toast("This browser is blocking storage, so songs won't be kept after you close the app."));
  addEventListener("hashchange", route);
  if (!location.hash) location.replace(library.songs().length ? "#player" : "#library");
  route();
  // files another app shared to FifTeam Media (Android's share sheet): into the library, and the first one onto the Rebass screen
  if (new URLSearchParams(location.search).has("shared")) {
    history.replaceState(null, "", location.pathname + location.hash);
    try {
      const files = (await store.takeInbox()).filter(Boolean);
      if (files.length) {
        await importFiles(files);
        location.hash = "#rebass";
        rebass.fromFile(files[0]);
      }
    } catch { toast("Couldn't open the shared file"); }
  }
  registerWorker();
}
// updates: a new version installs itself in the background (checked on every open and every half hour); when it takes
// over, the app refreshes into it at once, unless music is playing or a rebass is running (then: next time it opens)
function registerWorker() {
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register("sw.js").then((reg) => {
      setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
    }).catch(() => {});
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloading) return;
      const busy = player.playing || !!($("rb-busy") && !$("rb-busy").hidden);
      if (busy) { toast("FifTeam Media has an update. It switches over next time you open it.", 5000); return; }
      reloading = true; location.reload();
    });
  }
}
boot();

// The new logo on an Android home screen: Chrome swaps the installed app's icon by itself, but only when it next checks
// (about once a day) and, on newer Chrome, once it's okayed. Said once, on Android, in the installed app.
function iconNote() {
  try {
    if (!/Android/i.test(navigator.userAgent) || !matchMedia("(display-mode: standalone)").matches || localStorage.getItem("fifteam-icon-note") === "2") return;
    localStorage.setItem("fifteam-icon-note", "2");
  } catch { return; }
  setTimeout(() => import("./ui.js").then(({ openSheet, closeSheet }) => openSheet((p) => {
    const h = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x) e.textContent = x; return e; };
    const img = h("img", "acct-mark"); img.src = "icons/fm-192.png"; img.alt = ""; img.style.cssText = "width:72px;height:72px;margin:0 auto 6px;display:block";
    const ok = h("button", "btn primary block", "Got it"); ok.onclick = () => closeSheet();
    p.append(img, h("h3", "", "New logo"), h("p", "status", "Chrome changes the icon on your home screen to the new logo by itself within a day, and it might ask you to OK it. Still the old one after that? Hold the icon, tap Uninstall, then open the link in Chrome and install it again. If Chrome asks about clearing the site's data, say no so your library stays."), ok);
  })), 2500);
}
