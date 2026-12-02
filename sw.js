// FifTeam Media's service worker: the app works offline, and audio files shared to it from other apps (Android) land in
// its inbox. Bump VERSION whenever the app's files change.
const VERSION = "fifteam-v91";
const SHELL = [
  "./", "index.html", "manifest.webmanifest", "css/app.css",
  "js/app.js", "js/ui.js", "js/store.js", "js/tags.js", "js/tilt.js", "js/player.js", "js/library.js",
  "js/rebass.js", "js/rebass-worker.js", "js/tones.js", "js/export.js", "js/dsp.js", "js/mp3-worker.js",
  "js/knob.js", "js/eq.js", "js/image.js", "js/limiter-worklet.js", "js/settings.js", "js/demo.js", "js/bassline.js", "js/share.js",
  "js/demucs.js", "js/social.js", "js/dms.js", "js/activity.js", "js/meta.js", "js/device.js", "js/ban.js", "js/profile.js", "js/categories.js", "js/limiter.js", "js/market.js", "js/filter.js", "js/account.js", "js/hub.js", "js/push.js", "js/premium.js", "js/report.js", "js/notes.js", "js/legal.js", "js/box.js", "js/boxmath.js", "js/box3d.js", "js/mysubs.js", "js/subtest.js", "js/ampsim.js", "js/boxcam.js", "js/radio.js", "js/builtins.js", "icons/woofer-lube.jpg", "js/subs.js", "js/system.js", "js/gate.js", "js/flac.js", "js/myintro.js", "js/live.js", "js/cloud.js", "js/quality.js", "js/separator.js", "js/sep-worker.js", "js/stems.js", "vendor/ort/ort.webgpu.min.mjs", "vendor/ort/ort-wasm-simd-threaded.asyncify.mjs",
  "icons/fm-192.png", "icons/logo-96.png", "icons/fm-badge-96.png", "icons/fm-512.png", "icons/fm-maskable-512.png", "icons/fm-apple-180.png",
];

self.addEventListener("install", (e) => {
  // straight from the server (not the browser's cache), so a new version is really new
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
// The rebassed songs that come with the app (keep in step with js/builtins.js): brought down with the update, into a
// store of their own that later updates keep, so each one comes down once, ever, and plays at once, offline too.
const SONG_CACHE = "fifteam-songs";
const SONGS = [
  "media/99-luftballons-15-22-slowed.flac",
  "media/99-luftballons-23-33.flac",
  "media/99-luftballons-26-40.flac",
  "media/perfect-yung-pinch-15-22-slowed.flac",
  "media/perfect-yung-pinch-23-33.flac",
  "media/perfect-yung-pinch-26-40.flac",
  "media/springsteen-18-23-slowed.flac",
  "media/springsteen-23-32.flac",
  "media/springsteen-28-36.flac",
];
let songsBusy = null;
function cacheSongs() {
  if (songsBusy) return songsBusy;
  songsBusy = (async () => {
    const c = await caches.open(SONG_CACHE), want = SONGS.map((s) => new URL(s, self.registration.scope).href);
    // (a song no longer with the app: gone from here too)
    for (const r of await c.keys()) if (!want.includes(r.url)) await c.delete(r);
    for (const url of want) {
      if (await c.match(url)) continue;
      try { const r = await fetch(url, { cache: "no-cache" }); if (!r.ok) break; await c.put(url, r); } catch { break; }
    }
  })().finally(() => { songsBusy = null; });
  return songsBusy;
}
self.addEventListener("message", (e) => { if (e.data && e.data.type === "songs") e.waitUntil(cacheSongs().catch(() => {})); });
self.addEventListener("activate", (e) => {
  // (the songs start coming down as the update takes over, without holding it up)
  cacheSongs().catch(() => {});
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== "fifteam-runtime" && k !== MEDIA && k !== "fifteam-flags" && k !== SONG_CACHE && !k.startsWith("fifteam-sep")).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// the same database the app uses (keep in step with js/store.js)
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("fifteam-media", 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of ["tracks", "blobs", "art"]) if (!db.objectStoreNames.contains(s)) s === "tracks" ? db.createObjectStore(s, { keyPath: "id" }) : db.createObjectStore(s);
      if (!db.objectStoreNames.contains("inbox")) db.createObjectStore("inbox", { autoIncrement: true });
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}

// the app's own pages and scripts are served "cross-origin isolated" (GitHub Pages can't send these headers itself):
// that lets the bass separator use several processor cores on a phone with no usable graphics chip. "credentialless"
// still lets the fonts and the MP3 encoder load from their sites (browsers that don't know it simply ignore it).
function isolated(r) {
  if (!r || r.type === "opaque" || r.type === "opaqueredirect" || !r.status) return r;
  const h = new Headers(r.headers);
  h.set("Cross-Origin-Embedder-Policy", "credentialless");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}

// a notification from the FifTeam server (the app closed, or in the background): a message, a like, a comment, a follow
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch {}
  e.waitUntil(self.registration.showNotification(String(d.title || "FifTeam Media").slice(0, 80), {
    body: String(d.body || "").slice(0, 200), tag: d.tag || undefined, renotify: !!d.tag, icon: self.registration.scope + "icons/fm-192.png", badge: self.registration.scope + "icons/fm-badge-96.png", data: d.data || {},
  }));
});
// a tap on a notification: the app, at that conversation (or that post, or the requests)
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const data = e.notification.data || {}, dm = data.dm, l = data.l || "", post = data.post || "", g = data.g || "";
  const msg = data.live ? { type: "open-live", live: data.live } : g ? { type: "open-group", g } : dm ? { type: "open-dm", dm, l } : post ? { type: "open-post", post, c: !!data.c, k: String(data.k || "") } : data.inbox ? { type: "open-inbox" } : { type: "open-activity" };
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const w = wins.find((c) => c.url.startsWith(self.registration.scope)) || wins[0];
    if (w) { try { await w.focus(); } catch {} w.postMessage(msg); return; }
    const q = data.live ? "?live=" + encodeURIComponent(data.live) : g ? "?g=" + encodeURIComponent(g) : dm ? "?dm=" + encodeURIComponent(dm) + (l ? "&l=" + encodeURIComponent(l) : "") : post ? "?post=" + encodeURIComponent(post) + (data.c ? "&c=1" : data.k ? "&k=" + encodeURIComponent(data.k) : "") : data.inbox ? "?inbox=1" : "?act=1";
    await self.clients.openWindow(self.registration.scope + q + "#social");
  })());
});

const MEDIA = "fifteam-media-pics";
let mediaPuts = 0;
/** At most 600 pictures kept (the oldest go first). */
async function trimMedia(c) { const keys = await c.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - 600))) await c.delete(k); }
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method === "POST" && url.pathname.endsWith("/share-target")) {
    e.respondWith((async () => {
      try {
        const form = await req.formData();
        const files = form.getAll("audio").filter((f) => f && f.size);
        if (files.length) {
          const db = await openDB();
          await new Promise((res, rej) => {
            const t = db.transaction("inbox", "readwrite");
            files.forEach((f) => t.objectStore("inbox").add(f));
            t.oncomplete = res; t.onerror = () => rej(t.error);
          });
        }
      } catch {}
      return Response.redirect(new URL("./?shared=1#rebass", self.registration.scope).href, 303);
    })());
    return;
  }
  if (req.method !== "GET") return;
  if (url.origin === location.origin) {
    // the bass separator's big files (about 51 MB): the rebass worker downloads them once and keeps them itself
    if (/\/models\/|\.wasm(\.gz)?$/.test(url.pathname)) return;
    // the songs that come with the app: from their own store (the update brought them down), else from the site
    if (/\/media\/.*\.(mp3|flac)$/.test(url.pathname)) { e.respondWith(caches.open(SONG_CACHE).then((c) => c.match(req.url)).then((r) => r || fetch(req))); return; }
    // FifTeam Social's settings: always the latest
    if (/\/social\//.test(url.pathname)) return;
    // the app's own files: from the cache at once, refreshed in the background
    e.respondWith(caches.open(VERSION).then(async (c) => {
      const hit = await c.match(req, { ignoreSearch: true });
      const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
      return isolated(hit || (await net) || (await c.match("index.html")));
    }));
  } else if (url.host === "cdn.discordapp.com" && /\.(jpe?g|png|webp|gif)$/i.test(url.pathname)) {
    // Social's pictures (posts, profile pictures, covers, video stills): kept on the phone, so a picture seen once shows at
    // once after that. A file's address changes each time its link is renewed, but its path doesn't: that's the key.
    const key = url.origin + url.pathname;
    e.respondWith(caches.open(MEDIA).then(async (c) => {
      const hit = await c.match(key);
      if (hit) return hit;
      const r = await fetch(req.url, { mode: "cors", credentials: "omit" });
      if (r.ok) { await c.put(key, r.clone()); if (++mediaPuts % 40 === 0) trimMedia(c); }
      return r;
    }).catch(() => fetch(req)));
  } else if (/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com/.test(url.host)) {
    // fonts and the MP3 encoder: kept after the first use, so they work offline too
    e.respondWith(caches.open("fifteam-runtime").then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok || r.type === "opaque") c.put(req, r.clone());
      return r;
    }));
  }
});
