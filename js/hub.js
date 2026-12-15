// The FifTeam server (social/config.json "api"): the app's data in one place online, so a phone gets what it needs in
// one quick request instead of asking the feed service for each piece (which only lets each phone make 5 requests every
// 2 seconds, and made things like Messages slow to open). Changes are sent with the version they were made on, so two
// people at once can't write over each other. A live connection hears at once when anything changes.
//   If the server can't be reached, the app goes straight to the feed service as before (hubOn() says which).
import { idToken } from "./account.js";

let cfgP = null;
function config() {
  cfgP = cfgP || fetch(new URL("../social/config.json", import.meta.url), { cache: "no-cache" }).then((r) => r.json());
  cfgP.catch(() => { cfgP = null; });
  return cfgP;
}
let downUntil = 0;
const down = () => { downUntil = Date.now() + 60e3; };
/** The server's address, if the app is to use it now ("" otherwise: not set up, or not answering a moment ago). */
export async function hubBase() { try { const c = await config(); return Date.now() > downUntil && c.api ? String(c.api).replace(/\/+$/, "") : ""; } catch { return ""; } }
export async function hubOn() { return !!(await hubBase()); }
const unavailable = () => { const e = new Error("You're offline, or the feed can't be reached."); e.down = true; return e; };
// (quiet: something in the background, like a view or a chat read; its failing doesn't mark the server down, so the
// live connection and everything else carry on trying as usual)
async function call(path, opt = {}, quiet = false) {
  const b = await hubBase();
  if (!b) throw unavailable();
  let r;
  try { r = await fetch(b + path, { cache: "no-store", ...opt }); } catch { if (navigator.onLine !== false && !quiet) down(); throw unavailable(); }
  if (r.status >= 500) { if (!quiet) down(); throw unavailable(); }
  return r;
}

// ---------------------------------------------------------------------------------------------------- stores
// (the last copy of each store, with its version: the server only sends a store again when it has changed)
const have = new Map();
let pending = new Map(), timer = 0;
/** A store, fresh: { v (its version), d (its data, the phone's own copy to change) }. Reads asked for at the same
 * moment go in one request. */
export function hubRead(k) {
  return new Promise((res, rej) => {
    if (!pending.has(k)) pending.set(k, []);
    pending.get(k).push({ res, rej });
    if (!timer) timer = setTimeout(readNow, 0);
  });
}
async function readNow() {
  const asked = pending; pending = new Map(); timer = 0;
  const keys = [...asked.keys()];
  const known = keys.filter((k) => have.has(k)).map((k) => `${k}:${have.get(k).v}`).join(",");
  try {
    const r = await call(`/v1/stores?k=${keys.join(",")}${known ? `&have=${known}` : ""}`);
    if (!r.ok) throw new Error(`Couldn't reach the feed (${r.status}). Try again.`);
    const got = (await r.json()).s || {};
    for (const k of keys) {
      const x = got[k];
      if (x && "d" in x) have.set(k, { v: x.v, d: x.d });
      const h = have.get(k);
      for (const w of asked.get(k)) h ? w.res({ v: h.v, d: structuredClone(h.d) }) : w.rej(new Error("no such store"));
    }
  } catch (e) { for (const k of keys) for (const w of asked.get(k)) w.rej(e); }
}
/** A change to a store, made on version v. Its new version; a "busy" error with .conflict if someone changed it first
 * (then read it again and make the change again). */
export async function hubWrite(k, v, d) {
  const body = JSON.stringify(d), headers = { "Content-Type": "application/json" };
  // (messages and stories: with this phone's account, so the server knows who's changing a group chat or taking a story down)
  if (k === "dm" || k === "stories") { try { const tk = await idToken(); if (tk) headers["X-FT-Auth"] = tk; } catch {} }
  const r = await call(`/v1/store/${k}?v=${v}`, { method: "PUT", headers, body });
  if (r.status === 409) { const e = new Error("The feed was busy. Try again."); e.conflict = true; have.delete(k); throw e; }
  if (r.status === 413) throw new Error("That's too big to save.");
  if (!r.ok) throw new Error(`Couldn't save that (${r.status}). Try again.`);
  const { v: nv, fixed } = await r.json();
  // (the server kept something as it was, or put something back: its copy is read next time, not this one)
  if (fixed) have.delete(k); else have.set(k, { v: nv, d: JSON.parse(body) });
  return nv;
}
/** The version of a store this phone last saw. */
export const hubVersion = (k) => (have.get(k) || {}).v || 0;

// ---------------------------------------------------------------------------------------------------- files
let fileAsk = new Map(), fileTimer = 0;
/** A post's (or picture's) files: [{ filename, url }], null if it's gone. Asked for together, many in one request. */
export function hubFiles(id) {
  return new Promise((res, rej) => {
    if (!fileAsk.has(id)) fileAsk.set(id, []);
    fileAsk.get(id).push({ res, rej });
    if (!fileTimer) fileTimer = setTimeout(filesNow, 25);
  });
}
async function filesNow() {
  const asked = fileAsk; fileAsk = new Map(); fileTimer = 0;
  const ids = [...asked.keys()];
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    try {
      const r = await call("/v1/files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: part }) });
      if (!r.ok) throw new Error(`Couldn't load (${r.status})`);
      const got = (await r.json()).files || {};
      for (const id of part) for (const w of asked.get(id)) id in got ? w.res(got[id]) : w.rej(new Error("not loaded yet"));
    } catch (e) { for (const id of part) for (const w of asked.get(id)) w.rej(e); }
  }
}

// ---------------------------------------------------------------------------------------------------- live
// While the app is open: a connection to the server, which says at once when a store changes ("hub:<store>" events on
// window, with { v, to }) and passes on notifications for this phone while it's on screen ("hub:note").
// (live.fast: a stream open on this phone, so a dropped connection comes back within seconds, not after a long wait)
export const live = { on: false, ws: null, fast: false };
let tries = 0, retry = 0, pinger = 0;
// (on screen; or in the Android app, which keeps it on in the background too: it's how its notifications arrive)
const keepOn = () => document.visibilityState === "visible" || !!window.FifTeamAndroid;
export async function startLive() {
  // (the server's address even while it's marked down a moment: the connection coming back is what says it's up again)
  let b = ""; try { const c = await config(); b = c.api ? String(c.api).replace(/\/+$/, "") : ""; } catch {}
  if (!b || live.ws || !keepOn() || typeof WebSocket === "undefined") return;
  let ws;
  try { ws = new WebSocket(b.replace(/^http/, "ws") + "/v1/live"); } catch { return; }
  live.ws = ws;
  ws.binaryType = "arraybuffer";
  ws.onopen = async () => {
    live.on = true; tries = 0; downUntil = 0;
    dispatchEvent(new Event("hub:open"));
    let tk = ""; try { tk = await idToken(); } catch {}
    // (nat: the Android app, which can't get web notifications: the server sends it its notes even when it's in the
    // background, and it shows them as the phone's own)
    try { ws.send(JSON.stringify({ t: "hi", tk, vis: document.visibilityState === "visible", ...(window.FifTeamAndroid ? { nat: true } : {}) })); } catch {}
    clearInterval(pinger); pinger = setInterval(() => { try { ws.send("ping"); } catch {} }, 25000);
  };
  ws.onmessage = (e) => {
    // (a slice of a live stream: a little header, its length first, then the video)
    if (e.data instanceof ArrayBuffer) {
      try {
        const n = new DataView(e.data).getUint32(0), head = JSON.parse(new TextDecoder().decode(new Uint8Array(e.data, 4, n)));
        head.data = e.data.slice(4 + n);
        dispatchEvent(new CustomEvent("hub:stream", { detail: head }));
      } catch {}
      return;
    }
    if (e.data === "pong") return;
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === "v" && m.k) { if (hubVersion(m.k) !== m.v) dispatchEvent(new CustomEvent("hub:" + m.k, { detail: { v: m.v, to: m.to || null } })); }
    else if (m.t === "note") dispatchEvent(new CustomEvent("hub:note", { detail: m }));
    else if (m.t === "seen") dispatchEvent(new CustomEvent("hub:seen", { detail: m }));
    else if (m.t === "shared") dispatchEvent(new Event("hub:shared"));   // (a rebass posted for everyone, or taken down)
    else if (["streams", "st", "chat", "like", "viewers", "end", "unsay", "upgone", "wait", "back"].includes(m.t)) dispatchEvent(new CustomEvent("hub:stream", { detail: m }));
  };
  ws.onclose = () => {
    clearInterval(pinger);
    const was = live.on; live.on = false; live.ws = null;
    if (was) dispatchEvent(new Event("hub:closed"));
    clearTimeout(retry);
    if (keepOn()) retry = setTimeout(startLive, live.fast ? Math.min(3000, 400 * 2 ** tries++) : Math.min(30000, 1000 * 2 ** tries++));
  };
  ws.onerror = () => { try { ws.close(); } catch {} };
}
document.addEventListener("visibilitychange", () => {
  const vis = document.visibilityState === "visible";
  if (live.ws && live.on) { try { live.ws.send(JSON.stringify({ t: "vis", vis, chat: live.chat || "" })); } catch {} }
  if (vis && !live.ws) { tries = 0; startLive(); }
});

// ---------------------------------------------------------------------------------------------------- the rest
/** Notifications with the app closed: this browser's push sign-up, for this account (proof: its ID token). */
export async function hubPush(sub, prefs) {
  const r = await call("/v1/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tk: await idToken(), sub, prefs }) });
  if (!r.ok) throw new Error("push " + r.status);
}
export async function hubPushOff(endpoint) { await call("/v1/push/off", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint }) }).catch(() => {}); }
/** A report about a user (who), and maybe one of their posts or comments: { who, reason, text, post, comment }. */
export async function hubReport(r) {
  const res = await call("/v1/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tk: await idToken(), ...r }) });
  if (res.status === 429) throw new Error("You've sent a lot of reports this hour. Try again later.");
  if (!res.ok) throw new Error("Couldn't send the report. Try again.");
}
/** An admin's action in the Android app (act: "ban" { who, name, reason, purge }, "unban", "delete-post" { id },
 * "delete-comment" { id: "post:comment" }): the server checks they're an admin, does it, and logs it for the owner. */
export async function hubAdmin(act, args = {}) {
  const r = await call("/v1/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tk: await idToken(), act, ...args }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof d.error === "string" ? d.error : "Couldn't do that. Try again.");
  return d;
}
/** "Unlock unlimited rebassing" tapped: the owner hears about it. */
export async function hubPremiumAsk(how = {}) { const r = await call("/v1/premium", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tk: await idToken(), method: how.method, pay: how.pay, plan: how.plan === "supporter" ? "supporter" : "premium" }) }); return r.ok; }
/** A Supporter's request (a sub, a feature, anything): to the team. */
export async function hubRequest(req = {}) {
  const r = await call("/v1/request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tk: await idToken(), kind: req.kind, text: req.text }) });
  if (r.status === 403) throw new Error("The request page is for Supporters.");
  if (r.status === 429) throw new Error("That's a lot of requests today. Try again tomorrow.");
  if (!r.ok) throw new Error("Couldn't send it. Are you online?");
  return true;
}
/** This account's message keys (the same on every device it signs in on): adds this device's, returns them all
 * ({ ring: [jwk…] }: the first is the one to use). */
export async function hubDmKeys(add) {
  const r = await call("/v1/dmkey", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tk: await idToken(), add }) });
  if (!r.ok) throw new Error("dmkey " + r.status);
  return r.json();
}

// ---------------------------------------------------------------------------------------------------- seen and views
const post = async (path, body) => call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tk: await idToken(), ...body }) }, true);
/** This phone has read its chat with o (about listing l) up to at (the newest message it has there). */
export async function hubSeen(o, l, at) { const r = await post("/v1/seen", { o, l, at }); if (!r.ok) throw new Error("seen " + r.status); }
/** How far each of these phones has read its chat with this one: { "phone|listing": at }. */
export async function hubSeenOf(chats) { const r = await post("/v1/seen/of", { chats }); if (!r.ok) throw new Error("seen " + r.status); return (await r.json()).seen || {}; }
/** Messages this account deleted for itself: add more, and get the whole list back. */
export async function hubHide(add) { const r = await post("/v1/dmhide", { add }); if (!r.ok) throw new Error("dmhide " + r.status); return (await r.json()).ids || []; }
/** Links to the songs that come with the app (fs: their file names): { urls: { name: link }, until } (none yet: {}). */
export async function hubSongLinks(fs) { const r = await post("/v1/song/ticket", { fs }); if (!r.ok) throw new Error("song " + r.status); return r.json(); }
/** These posts were on screen here (each counts this phone once). */
export async function hubViewsAdd(ids) { const r = await post("/v1/views/add", { ids }); if (!r.ok) throw new Error("views " + r.status); }
/** How many people have seen these posts: { id: n }. */
export async function hubViews(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 100) { const r = await call("/v1/views?ids=" + ids.slice(i, i + 100).join(","), {}, true); if (r.ok) Object.assign(out, (await r.json()).views || {}); }
  return out;
}

// ---------------------------------------------------------------------------------------------------- live streams
/** Going live: { id, key } (403: not allowed). */
export async function hubStreamStart(title) {
  const r = await call("/v1/stream/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tk: await idToken(), title }) });
  if (r.status === 403) { const e = new Error("You can't go live yet: ask the FifTeam team."); e.status = 403; throw e; }
  if (!r.ok) throw new Error("Couldn't start the stream. Try again.");
  return r.json();
}
export async function hubStreamEnd(s, key) { await call("/v1/stream/end", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ s, k: key }) }).catch(() => {}); }
export async function hubStreams() { const r = await call("/v1/streams"); return r.ok ? (await r.json()).list || [] : []; }
/** Something said on the live connection (watching a stream, chat, a like); false if it isn't open. */
/** The connection looks dead (nothing coming in where something should): closed, so it comes straight back. */
export function restartLive() {
  if (!live.ws) { tries = 0; startLive(); return; }
  tries = 0;
  try { live.ws.close(); } catch {}
}
export function liveSend(o) {
  if (o && o.t === "vis" && "chat" in o) live.chat = o.chat; if (!live.ws || !live.on) return false; try { live.ws.send(JSON.stringify(o)); return true; } catch { return false; } }
/** Bytes on the live connection (a slice of a live stream); false if it isn't open, or too much is still waiting to go
 * (a slow connection: the stream starts again once it has caught up, rather than falling further behind). */
export function liveSendBin(buf) { if (!live.ws || !live.on || live.ws.bufferedAmount > 3e6) return false; try { live.ws.send(buf); return true; } catch { return false; } }
/** How much is still waiting to go out on the live connection (bytes). */
export const liveBacklog = () => (live.ws ? live.ws.bufferedAmount : 0);
