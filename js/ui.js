// Small things every screen uses: finding elements, a message at the bottom, a sheet sliding up, times, the shared
// audio engine, cover art, and a little event bus between the screens.
export const $ = (id) => document.getElementById(id);
export const dbToLinSafe = (db) => Math.pow(10, db / 20);

let toastT = 0;
export function toast(msg, ms = 3200) {
  const t = $("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), ms);
}

// ---------------------------------------------------------------------------------------------------- going back
// Each layer on top of the app (an open sheet, the full-screen viewer) is one step in the history: the phone's own back
// (Android's gesture or button) and a swipe in from the left edge close the top one; with none open, back goes to the
// screen before. A layer the app closes itself takes its step back out again.
const layers = [], dropping = new Set();
let skipPops = 0;
export const openLayers = () => layers.length;
export function pushLayer(name, close) {
  if (dropping.has(name)) { dropping.delete(name); layers.push({ name, close }); return; }   // (closed and opened again at once: the same step)
  if (layers.some((l) => l.name === name)) return;
  layers.push({ name, close });
  try { history.pushState({ ftLayer: name }, ""); } catch {}
}
export function dropLayer(name) {
  const i = layers.findIndex((l) => l.name === name);
  if (i < 0) return;
  layers.splice(i, 1);
  dropping.add(name);
  // (only while that step is still the current one: if the app has moved to another screen meanwhile, going back
  // would undo that, so the step is left where it is)
  setTimeout(() => { if (dropping.delete(name) && history.state && history.state.ftLayer === name) { skipPops++; history.back(); } }, 0);
}
addEventListener("popstate", () => {
  if (skipPops) { skipPops--; return; }
  const top = layers.pop();
  if (top) top.close(true);
});

export function openSheet(build) {
  const s = $("sheet"), p = $("sheet-panel");
  p.className = "sheet-panel"; p.innerHTML = '<div class="grabber"></div>'; p.style.removeProperty("background-image");
  build(p);
  s.classList.add("open");
  pushLayer("sheet", () => s.classList.remove("open"));
  s.onclick = (e) => { if (e.target === s) closeSheet(); };
  return closeSheet;
}
export const closeSheet = () => { $("sheet").classList.remove("open"); dropLayer("sheet"); };

// ---------------------------------------------------------------------------------------------------- asking first
// The app's own "are you sure?" and "type a name": a small card over everything, in the app's look (never the
// browser's own box, which shows the site's address and looks like a warning from somewhere else). Cancel, a tap
// outside, Escape or the phone's back all say no.
let asking = null;
function dialog({ title, text = "", ok = "OK", cancel = "Cancel", danger = false, field = null }) {
  if (asking) asking(null);
  return new Promise((done) => {
    const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
    const root = mk("div", "ask"), card = mk("div", "ask-card");
    root.setAttribute("role", "alertdialog"); root.setAttribute("aria-modal", "true");
    const t = mk("h3", "ask-t", title); t.id = "ask-t"; root.setAttribute("aria-labelledby", "ask-t");
    card.append(t);
    if (text) { const p = mk("p", "ask-m", text); p.id = "ask-m"; root.setAttribute("aria-describedby", "ask-m"); card.append(p); }
    let inp = null;
    if (field) {
      inp = mk("input", "input ask-in"); inp.type = "text"; inp.value = field.value || ""; inp.maxLength = field.max || 60;
      inp.placeholder = field.placeholder || ""; inp.setAttribute("aria-label", field.label || title); inp.autocomplete = "off";
      card.append(inp);
    }
    const row = mk("div", "ask-row"), no = mk("button", "btn ask-no", cancel), yes = mk("button", `btn ask-yes ${danger ? "danger" : "primary"}`, ok);
    no.type = yes.type = "button";
    row.append(no, yes); card.append(row); root.append(card);
    const prevFocus = document.activeElement;
    let over = false;
    const finish = async (v, fromBack) => {
      if (over) return; over = true; asking = null;
      document.removeEventListener("keydown", onKey, true);
      root.classList.remove("open"); setTimeout(() => root.remove(), 180);
      try { if (prevFocus && prevFocus.focus) prevFocus.focus({ preventScroll: true }); } catch {}
      if (!fromBack) {
        // (answered once its step in the history is gone, the browser done going back: whatever the answer closes next
        // (the menu it was asked from, say) then takes its own step back, never one too many)
        const ours = history.state && history.state.ftLayer === "ask";
        const back = new Promise((r) => { const on = () => { removeEventListener("popstate", on); r(); }; addEventListener("popstate", on); setTimeout(on, 600); });
        dropLayer("ask");
        if (ours) { await back; await new Promise((r) => setTimeout(r, 30)); }
      }
      done(v);
    };
    const answer = () => { if (!inp) return finish(true); const v = inp.value.replace(/\s+/g, " ").trim(); if (!v && field.need !== false) { inp.focus(); return; } finish(v); };
    // (while it's up, no key reaches the screen under it: typing in the box, Tab between buttons and Enter on Cancel still work)
    function onKey(e) {
      e.stopImmediatePropagation();
      if (e.key === "Escape") { e.preventDefault(); finish(field ? null : false); }
      else if (e.key === "Enter" && (!inp || e.target === inp || e.target === yes)) { e.preventDefault(); answer(); }
    }
    document.addEventListener("keydown", onKey, true);
    no.onclick = () => finish(field ? null : false);
    yes.onclick = answer;
    root.onclick = (e) => { if (e.target === root) finish(field ? null : false); };
    asking = (v) => finish(v === null && !field ? false : v);
    document.body.append(root);
    pushLayer("ask", () => finish(field ? null : false, true));
    requestAnimationFrame(() => { root.classList.add("open"); (inp || yes).focus({ preventScroll: true }); if (inp) inp.select(); });
  });
}
/** Ask first: true for the main button, false for Cancel (or a tap outside, Escape, back).
 *  ok: the main button's words (1 to 3); danger: it deletes or takes something away (shown in red). */
export const confirmDialog = (title, { text = "", ok = "OK", cancel = "Cancel", danger = false } = {}) => dialog({ title, text, ok, cancel, danger });
/** Ask for a word or a name: what was typed (tidied), or null for Cancel. */
export const textDialog = (title, { value = "", placeholder = "", ok = "Save", cancel = "Cancel", max = 60, text = "" } = {}) =>
  dialog({ title, text, ok, cancel, field: { value, placeholder, max } });

/** Puts `text` in `el`. If it doesn't fit, it glides slowly to the left, round and round, so all of it can be read. */
export function marquee(el, text) {
  if (el._mq === text && el.firstElementChild) { fitMarquee(el); return; }
  el._mq = text;
  el.classList.add("mq-host");
  el.title = text;
  const track = document.createElement("span"), a = document.createElement("span");
  track.className = "mq"; a.textContent = text;
  track.append(a); el.replaceChildren(track);
  fitMarquee(el);
  if (!el._mqRO && "ResizeObserver" in window) { el._mqRO = new ResizeObserver(() => fitMarquee(el)); el._mqRO.observe(el); }
}
function fitMarquee(el) {
  const track = el.firstElementChild;
  if (!track || !el.clientWidth) return;               // not on screen yet: measured when it shows
  el.classList.remove("mq-on");
  while (track.children.length > 1) track.lastElementChild.remove();
  const first = track.firstElementChild;
  // (layout widths, not the box on screen: right inside something drawn turned, like radio mode on its side)
  if (first.offsetWidth <= el.clientWidth + 1) return;
  const copy = first.cloneNode(true); copy.setAttribute("aria-hidden", "true"); track.append(copy);
  el.classList.add("mq-on");
  // one lap: the title and the gap after it, at about 38 px a second, after a short rest at the start
  const dist = first.offsetWidth;
  el.style.setProperty("--mq-dist", `${-dist}px`);
  el.style.setProperty("--mq-dur", `${(dist / 38 / 0.84).toFixed(2)}s`);
}

export function fmtTime(s) {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  return `${m}:${r < 10 ? "0" : ""}${r}`;
}

export function fill(range) {
  const min = +range.min, max = +range.max, v = +range.value;
  range.style.setProperty("--p", `${((v - min) / (max - min)) * 100}%`);
}

let ctx = null;
/** One audio engine for the app, made on the first tap (phones only allow sound after one). */
export function getCtx() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "playback" });
  // (an iPhone's is "interrupted" after a call, Siri or another app's sound: it needs the same nudge)
  if (ctx.state === "suspended" || ctx.state === "interrupted") ctx.resume().catch(() => {});
  return ctx;
}
// An iPhone plays a page's own sound (the meter's, the tones') as a ringer sound: silent with the phone on silent,
// which is most of the time. As media it plays: a playback session (iOS 16.4 on), or on older ones a silent track
// playing alongside it (media is what an iPhone lets through). On at a tap, off when the sound stops.
const iOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let keepEl = null, keepers = 0;
function silence() {
  const n = 8000, b = new Uint8Array(44 + n), v = new DataView(b.buffer), w = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  w(0, "RIFF"); v.setUint32(4, 36 + n, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, "data"); v.setUint32(40, n, true);
  b.fill(128, 44);
  return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
}
/** Sound about to play (called straight from the tap): heard on an iPhone on silent too. The engine. */
export function soundOn() {
  try { if (navigator.audioSession && navigator.audioSession.type !== "playback") navigator.audioSession.type = "playback"; } catch {}
  const c = getCtx();
  if (!navigator.audioSession && iOS()) {
    keepers++;
    try {
      if (!keepEl) { keepEl = new Audio(); keepEl.loop = true; keepEl.setAttribute("playsinline", ""); keepEl.src = silence(); }
      if (keepEl.paused) { const p = keepEl.play(); if (p) p.catch(() => {}); }
    } catch {}
  }
  return c;
}
/** That sound stopped. */
export function soundOff() { if (keepers > 0 && --keepers === 0 && keepEl) try { keepEl.pause(); } catch {} }

const artUrls = new Map();
export function artUrl(id, blob) {
  if (artUrls.has(id)) return artUrls.get(id);
  const u = blob ? URL.createObjectURL(blob) : null;
  artUrls.set(id, u);
  return u;
}
export function forgetArt(id) { const u = artUrls.get(id); if (u) URL.revokeObjectURL(u); artUrls.delete(id); }

/**
 * A soft copy of a cover for the glows behind things: small, blurred and a little more saturated, made once. (A big
 * image blurred on screen costs the graphics chip on every frame; a small blurred one scaled up looks the same.)
 * pad: a clear margin round it, as a share of the size, so its edges fade out like a glow.
 */
const softs = new Map();
export function softArt(src, { size = 64, pad = 0, blur = 4, sat = 1.6 } = {}) {
  const key = `${src}|${size}|${pad}|${blur}|${sat}`;
  if (softs.has(key)) return softs.get(key);
  const p = new Promise((ok) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas"); c.width = c.height = size;
        const g = c.getContext("2d", { willReadFrequently: true });
        const s = Math.min(img.naturalWidth, img.naturalHeight), sx = (img.naturalWidth - s) / 2, sy = (img.naturalHeight - s) / 2;
        const m = Math.round(size * pad);
        g.drawImage(img, sx, sy, s, s, m, m, size - 2 * m, size - 2 * m);
        const d = g.getImageData(0, 0, size, size), px = d.data, f = new Float32Array(px.length);
        // premultiplied, so a clear margin blurs into a soft edge without darkening the colours
        for (let i = 0; i < px.length; i += 4) { const a = px[i + 3] / 255; f[i] = px[i] * a; f[i + 1] = px[i + 1] * a; f[i + 2] = px[i + 2] * a; f[i + 3] = px[i + 3]; }
        for (let k = 0; k < 3; k++) boxBlur(f, size, blur);                 // three box blurs: close to a gaussian
        for (let i = 0; i < px.length; i += 4) {
          const a = f[i + 3], q = a > 0 ? 255 / a : 0;
          let r = f[i] * q, gr = f[i + 1] * q, b = f[i + 2] * q;
          const l = 0.299 * r + 0.587 * gr + 0.114 * b;
          px[i] = l + (r - l) * sat; px[i + 1] = l + (gr - l) * sat; px[i + 2] = l + (b - l) * sat; px[i + 3] = a;
        }
        g.putImageData(d, 0, 0);
        ok(c.toDataURL("image/png"));
      } catch { ok(src); }
    };
    img.onerror = () => ok(src);
    img.src = src;
  });
  softs.set(key, p);
  if (softs.size > 24) softs.delete(softs.keys().next().value);
  return p;
}
function boxBlur(f, n, r) {
  r = Math.max(1, Math.round(r));
  const line = new Float32Array(n), w = 2 * r + 1;
  for (const [stride, step] of [[4, n * 4], [n * 4, 4]]) {           // the rows, then the columns
    for (let a = 0; a < n; a++) for (let ch = 0; ch < 4; ch++) {
      const off = a * step + ch;
      let acc = 0;
      for (let i = -r; i <= r; i++) acc += f[off + Math.min(n - 1, Math.max(0, i)) * stride];
      for (let i = 0; i < n; i++) { line[i] = acc / w; acc += f[off + Math.min(n - 1, i + r + 1) * stride] - f[off + Math.max(0, i - r) * stride]; }
      for (let i = 0; i < n; i++) f[off + i * stride] = line[i];
    }
  }
}

/** Cover for songs without one: the brand gradient with the first letter of the title. */
const placeholders = new Map();
export function placeholderArt(title = "", kind = "song") {
  // (a rebass with no cover of its own: the app's logo)
  if (kind === "rebass") return new URL("../icons/fm-512.png", import.meta.url).href;
  const key = (title[0] || "#").toUpperCase() + kind;
  if (placeholders.has(key)) return placeholders.get(key);
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d");
  const h = [...title].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 60;
  const gr = g.createLinearGradient(0, 0, 512, 512);
  gr.addColorStop(0, `hsl(${222 + h * 0.3}, 92%, 58%)`); gr.addColorStop(0.55, `hsl(${255 + h * 0.4}, 88%, 63%)`); gr.addColorStop(1, `hsl(${280 + h * 0.3}, 90%, 62%)`);
  g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  g.globalAlpha = 0.16; g.strokeStyle = "#fff"; g.lineWidth = 3;
  for (let r = 60; r < 760; r += 44) { g.beginPath(); g.arc(512, 512, r, 0, Math.PI * 2); g.stroke(); }
  g.globalAlpha = 0.95; g.fillStyle = "#fff";
  if (kind === "song") { g.font = "700 240px Oswald, Sora, system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(key[0], 256, 270); }
  else {
    g.lineWidth = 16; g.lineCap = "round"; g.beginPath();
    for (let x = 96; x <= 416; x += 4) { const y = 256 + Math.sin((x - 96) / 320 * Math.PI * (kind === "tone" ? 4 : 2)) * (kind === "tone" ? 70 : 110) * (kind === "tone" ? 1 : Math.exp(-((x - 256) ** 2) / 26000)); x === 96 ? g.moveTo(x, y) : g.lineTo(x, y); }
    g.strokeStyle = "#fff"; g.stroke();
  }
  const u = c.toDataURL("image/png");
  placeholders.set(key, u);
  return u;
}

const subs = {};
export const bus = {
  on(ev, fn) { (subs[ev] = subs[ev] || []).push(fn); },
  emit(ev, data) { (subs[ev] || []).forEach((f) => f(data)); },
};

export function segValue(seg) { const b = seg.querySelector("button.on"); return b ? b.dataset.k : null; }
export function onSeg(seg, fn) {
  seg.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b || !seg.contains(b)) return;
    seg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    fn(b.dataset.k, b);
  });
}
export function setSeg(seg, k) { seg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x.dataset.k === k)); }

/**
 * A photo or video for a post or a message: take a new one with the camera, or choose from the phone. `photo` and
 * `video` say which can be taken; `many` lets several be chosen. Resolves with the files (none if cancelled).
 */
export function chooseMedia({ photo = true, video = true, many = false } = {}) {
  return new Promise((res) => {
    const pick = (accept, capture) => {
      const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.multiple = many && !capture;
      if (capture) i.setAttribute("capture", "environment");
      let done = false; const end = (fs) => { if (!done) { done = true; res(fs); } };
      i.onchange = () => end([...(i.files || [])]); i.addEventListener("cancel", () => end([])); i.click();
    };
    const m = document.createElement("div"); m.className = "media-pick";
    const box = document.createElement("div"); box.className = "media-pick-box";
    const close = () => m.remove();
    const item = (label, ico, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "media-pick-item"; b.innerHTML = `<svg><use href="#${ico}"/></svg>`; b.append(label); b.onclick = () => { close(); fn(); }; box.append(b); };
    if (photo) item("Take a photo", "i-camera", () => pick("image/*", true));
    if (video) item("Record a video", "i-video", () => pick("video/*", true));
    item("Choose from your phone", "i-image", () => pick([photo && "image/*", video && "video/*"].filter(Boolean).join(","), false));
    const no = document.createElement("button"); no.type = "button"; no.className = "media-pick-item media-pick-no"; no.textContent = "Cancel"; no.onclick = () => { close(); res([]); }; box.append(no);
    m.append(box); m.onclick = (e) => { if (e.target === m) { close(); res([]); } };
    document.body.append(m);
  });
}
