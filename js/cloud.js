// The library on every device: the songs on this phone (or computer) are kept for the account too, so signing in on
// another phone or a computer shows the same library, and each song plays there too (fetched the first time it's
// played, then kept on that device as well).
//   Each song goes up as it is (lossless stays lossless), sealed on the phone with the account's own key (AES-GCM 256,
// from the FifTeam server, which only gives it to that account) in parts of up to 9 MB, each in a message of its own
// on the feed service; its cover goes with the first part. The server keeps the account's list (each song's details,
// and where its parts are) and a note of songs deleted, so a song removed on one device goes from the others too.
//   Settings > Library: on (the start) or off. Uploads go one song at a time, in the background.
import * as store from "./store.js";
import { idToken } from "./account.js";
import { hubBase } from "./hub.js";

const PART = 9 * 1024 * 1024, ON = "fifteam-cloud";
const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));
const social = () => import("./social.js").then((m) => m.api);

/** Whether the library is kept on every device (Settings). */
export const cloudOn = () => ls.get(ON) !== "0";
export function setCloud(on) { ls.set(ON, on ? "1" : "0"); if (on) sync(); }

const C = { key: null, items: new Map(), gone: new Set(), busy: false, full: false, status: "", listeners: new Set(), uploading: null };
const tell = () => { for (const f of C.listeners) { try { f(); } catch {} } };
/** Told when anything changes (a song up, the list in). */
export const onCloud = (f) => C.listeners.add(f);
/** What it's doing, for Settings: "", or "Uploading 3 of 40", … */
export const cloudStatus = () => C.status;

async function call(path, body = {}) {
  const base = await hubBase();
  if (!base) throw new Error("offline");
  const tk = await idToken();
  if (!tk) throw new Error("account");
  const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tk, ...body }), cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || "server " + r.status); e.status = r.status; e.why = j.error; throw e; }
  return j;
}
async function list() {
  const r = await call("/v1/library");
  if (!C.key) C.key = await crypto.subtle.importKey("raw", unb64u(r.key), "AES-GCM", false, ["encrypt", "decrypt"]);
  C.items = new Map((r.items || []).map((x) => [x.id, x]));
  C.gone = new Set(r.gone || []);
  return r;
}
const seal = async (buf) => { const iv = crypto.getRandomValues(new Uint8Array(12)); return { iv: b64u(iv), data: await crypto.subtle.encrypt({ name: "AES-GCM", iv }, C.key, buf) }; };
const open = (iv, buf) => crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(iv) }, C.key, buf);

/** One song up (sealed, in parts), then on the account's list. */
async function upload(meta) {
  const blob = await store.getBlob(meta.id);
  if (!blob) return false;
  const a = await social(); await a.config();
  const parts = [], ivs = [];
  let art = null;
  // (into #flood when the app has it; songs that went up before stay where they are, and say which channel they're in)
  const ch = (await a.config()).flood ? "flood" : "";
  try {
    for (let off = 0, k = 0; off < blob.size; off += PART, k++) {
      const s = await seal(await blob.slice(off, off + PART).arrayBuffer());
      const files = [[`l${k}-x.mp4`, new Blob([s.data], { type: "application/octet-stream" })]];
      if (k === 0 && meta.hasArt) {
        const pic = await store.getArt(meta.id);
        if (pic && pic.size < 600e3) { const sa = await seal(await pic.arrayBuffer()); files.push(["c-x.mp4", new Blob([sa.data], { type: "application/octet-stream" })]); art = { iv: sa.iv }; }
      }
      const fd = new FormData();
      fd.append("payload_json", JSON.stringify({ content: "FifTeam library file (sealed: only its owner's account can open it)", username: "FifTeam", allowed_mentions: { parse: [] }, attachments: files.map(([n], i) => ({ id: i, filename: n })) }));
      files.forEach(([n, b], i) => fd.append(`files[${i}]`, b, n));
      const msg = await a.dc("?wait=true", { method: "POST", form: fd, low: true, ch });
      parts.push(msg.id); ivs.push(s.iv);
      if (k === 0 && art) art.m = msg.id;
    }
    const item = { id: meta.id, kind: meta.kind || "song", title: meta.title, artist: meta.artist || "", album: meta.album || "", duration: meta.duration || 0, size: blob.size,
      type: meta.type || blob.type || "", fileName: meta.fileName || "", added: meta.added || Date.now(), note: meta.note || "", parts, ivs, part: PART, ...(ch ? { ch } : {}), ...(art ? { art } : {}), ...(meta.q ? { q: meta.q } : {}) };
    await call("/v1/library/put", { item });
    C.items.set(item.id, item);
    meta.cloud = 1; await store.updateTrack(meta);
    return true;
  } catch (e) {
    // (not taken: the parts that went up come down again)
    for (const m of parts) a.dc(`/messages/${m}`, { method: "DELETE", low: true, ch }).catch(() => {});
    throw e;
  }
}

/** A song that's on the account but not on this device: fetched (its parts opened and put together), kept here too. */
export async function fetchSong(meta, onProgress) {
  if (!C.key || !C.items.has(meta.id)) await list();
  const it = C.items.get(meta.id);
  if (!it) throw new Error("That song isn't in your library any more.");
  const a = await social(); await a.config();
  const chunks = [];
  for (let k = 0; k < it.parts.length; k++) {
    onProgress && onProgress(k, it.parts.length);
    const msg = await a.dc(`/messages/${it.parts[k]}`, { ch: it.ch || "" });
    const f = (msg.attachments || []).find((x) => x.filename && x.filename.startsWith(`l${k}-`));
    if (!f) throw new Error("Part of that song is missing.");
    const r = await fetch(f.url, { cache: "no-store" });
    if (!r.ok) throw new Error("Couldn't download that song. Are you online?");
    chunks.push(await open(it.ivs[k], await r.arrayBuffer()));
    if (k === 0 && it.art && !meta.artIn) {
      const c = (msg.attachments || []).find((x) => x.filename === "c-x.mp4");
      if (c) { try { const rc = await fetch(c.url, { cache: "no-store" }); if (rc.ok) { await store.putArt(meta.id, new Blob([await open(it.art.iv, await rc.arrayBuffer())], { type: "image/jpeg" })); meta.hasArt = true; } } catch {} }
    }
  }
  const blob = new Blob(chunks, { type: it.type || meta.type || "audio/mpeg" });
  await store.putBlob(meta.id, blob);
  meta.remote = 0; meta.cloud = 1; meta.artIn = 1;
  await store.updateTrack(meta);
  tell();
  return blob;
}

/** A song removed here: off the account too (and so from the account's other devices). */
export async function removeSong(id) {
  if (!cloudOn()) return;
  try {
    const r = await call("/v1/library/del", { id });
    const a = await social(); await a.config();
    for (const m of r.parts || []) a.dc(`/messages/${m}`, { method: "DELETE", low: true, ch: r.ch || "" }).catch(() => {});
    C.items.delete(id);
  } catch {}
}

/** The library and the account's list, made to agree: songs from other devices shown here (to fetch when played),
 * songs removed on another device removed here, and this device's songs put up, one at a time. refresh: the library
 * drawn again after. */
export async function sync(refresh) {
  if (!cloudOn() || C.busy) return;
  C.busy = true;
  try {
    await list();
    const local = await store.listTracks(), have = new Map(local.map((t) => [t.id, t]));
    let changed = false;
    // removed on another device
    for (const t of local) if (C.gone.has(t.id) && (t.cloud || t.remote)) { await store.deleteTrack(t.id); have.delete(t.id); changed = true; }
    // on the account, not here: shown (fetched when played; its cover now, if it's small)
    for (const it of C.items.values()) {
      if (have.has(it.id)) continue;
      const t = { id: it.id, kind: it.kind, title: it.title, artist: it.artist, album: it.album, duration: it.duration, size: it.size, type: it.type, fileName: it.fileName, added: it.added, note: it.note, q: it.q, hasArt: false, remote: 1, cloud: 1 };
      await store.updateTrack(t); have.set(t.id, t); changed = true;
    }
    // (a song only here, on the list as a placeholder from before, but gone from the account: not shown any more)
    for (const t of local) if (t.remote && !C.items.has(t.id) && have.has(t.id)) { await store.deleteTrack(t.id); have.delete(t.id); changed = true; }
    if (changed && refresh) await refresh();
    // covers for songs from other devices (small, a few at a time)
    fetchCovers([...have.values()].filter((t) => t.remote && !t.artIn && C.items.get(t.id)?.art).slice(0, 12), refresh);
    // this device's songs, up
    // (not the app's own tracks: every phone has those already)
    const todo = [...have.values()].filter((t) => !t.remote && !t.builtin && (!t.cloud || !C.items.has(t.id)));
    let n = 0, up = 0;
    for (const t of todo) {
      if (!cloudOn() || C.full) break;
      C.status = `Uploading ${++n} of ${todo.length}: ${t.title}`; tell();
      try { if (await upload(t)) { up++; if (refresh && up % 5 === 1) refresh(); } }
      catch (e) {
        if (e.status === 413) { C.full = true; C.status = e.why === "songs" ? "Your online library is full (3,000 songs)." : "Your online library is full (5 GB)."; tell(); break; }
        if (e.status === 401 || /offline|account/.test(e.message)) break;
      }
    }
    if (!C.full) C.status = "";
    if (up && refresh) await refresh();
    tell();
  } catch { /* (offline, or not signed in: next time) */ }
  finally { C.busy = false; }
}
async function fetchCovers(list, refresh) {
  if (!list.length) return;
  const a = await social(); await a.config();
  for (const t of list) {
    const it = C.items.get(t.id);
    try {
      const msg = await a.dc(`/messages/${it.art.m}`, { ch: it.ch || "" }), c = (msg.attachments || []).find((x) => x.filename === "c-x.mp4");
      if (!c) continue;
      const r = await fetch(c.url, { cache: "no-store" });
      if (!r.ok) continue;
      await store.putArt(t.id, new Blob([await open(it.art.iv, await r.arrayBuffer())], { type: "image/jpeg" }));
      t.hasArt = true; t.artIn = 1; await store.updateTrack(t);
    } catch {}
  }
  if (refresh) await refresh();
}
/** (for checks) the account's list as this device last saw it */
export const cloudItems = () => [...C.items.values()];
