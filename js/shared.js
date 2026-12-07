// The rebasses the admins post for everyone: in every user's Rebassed (the web app and the Android app alike, the same
// list), next to the ones that come with the app.
//   An admin taps "Post to everyone's Rebassed" on a rebass of theirs (the Android app's admin tools): the song goes up
// as it is, in parts of up to 9 MB, each in a message of its own on the feed service (as the library on every device
// does, but not sealed: everyone plays it), its cover with the first part; the FifTeam server keeps the list, and every
// phone hears at once on its live connection. Each phone shows them in Rebassed and fetches one the first time it's
// played (then keeps it). Taken down by an admin: gone from everyone's Rebassed.
import * as store from "./store.js";
import { hubBase, hubAdmin } from "./hub.js";

const PART = 9 * 1024 * 1024, PREFIX = "shared-";
const social = () => import("./social.js").then((m) => m.api);
const S = { busy: false, at: 0, posted: new Map() };   // posted: the admin's own rebass (its id) -> the posted one's

/** A rebass the admins posted for everyone. */
export const isShared = (t) => !!(t && t.shared);
/** This phone's own rebass that's posted for everyone: the posted one's id (or ""). */
export const postedAs = (id) => S.posted.get(id) || "";

const rid = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");

/** The list from the server, made to agree with the library: new ones in, ones taken down out. */
export async function syncShared(refresh, force = false) {
  if (S.busy || (!force && Date.now() - S.at < 60e3)) return;
  S.busy = true;
  try {
    const base = await hubBase();
    if (!base) return;
    const r = await fetch(base + "/v1/shared", { cache: "no-store" });
    if (!r.ok) return;
    const list = ((await r.json()).list || []).filter((x) => x && /^[a-z0-9]{8,32}$/.test(String(x.id)) && Array.isArray(x.parts) && x.parts.length);
    S.at = Date.now();
    const local = await store.listTracks(), mine = new Set(local.filter((t) => !isShared(t)).map((t) => t.id));
    const have = new Map(local.filter(isShared).map((t) => [t.id, t]));
    S.posted = new Map(list.filter((x) => x.orig && mine.has(x.orig)).map((x) => [x.orig, x.id]));
    // (the admin who posted it has it already, as their own: not twice)
    const want = list.filter((x) => !(x.orig && mine.has(x.orig)));
    const ids = new Set(want.map((x) => PREFIX + x.id));
    let changed = false;
    for (const t of have.values()) if (!ids.has(t.id)) { await store.deleteTrack(t.id); changed = true; }
    for (const x of want) {
      const id = PREFIX + x.id, old = have.get(id);
      const sh = { parts: x.parts, ch: x.ch || "", art: (x.art && x.art.m) || "", size: +x.size || 0 };
      if (old && JSON.stringify(old.shared) === JSON.stringify(sh) && old.title === x.title && (old.note || "") === (x.note || "") && (old.artist || "") === (x.artist || "")) continue;
      const t = { ...(old || {}), id, kind: "rebass", title: String(x.title || "Rebass"), artist: x.artist || "", note: x.note || "", duration: +x.duration || 0, size: +x.size || 0,
        type: x.type || "audio/flac", fileName: x.fileName || "", added: +x.at || Date.now(), q: x.q, builtin: 1, shared: sh, hasArt: old ? !!old.hasArt : false };
      // (a new file: the old copy kept here goes, so the new one is fetched)
      if (old && JSON.stringify(old.shared.parts) !== JSON.stringify(sh.parts)) { try { await store.deleteTrack(id); } catch {} t.hasArt = false; }
      await store.updateTrack(t); changed = true;
    }
    if (changed && refresh) await refresh();
    // the covers (small): fetched now, so Rebassed shows them straight away
    const now = await store.listTracks();
    for (const t of now.filter((x) => isShared(x) && !x.hasArt && x.shared.art).slice(0, 20)) {
      try {
        const a = await social(); await a.config();
        const msg = await a.dc(`/messages/${t.shared.art}`, { ch: t.shared.ch }), c = (msg.attachments || []).find((f) => f.filename === "c-x.mp4");
        if (!c) continue;
        const rc = await fetch(c.url, { cache: "no-store" });
        if (!rc.ok) continue;
        await store.putArt(t.id, new Blob([await rc.arrayBuffer()], { type: "image/jpeg" }));
        t.hasArt = true; await store.updateTrack(t);
        if (refresh) await refresh();
      } catch {}
    }
  } catch { /* (offline: next time) */ }
  finally { S.busy = false; }
}

/** A posted rebass, the first time it's played: its parts fetched and put together, then kept on this phone. */
export async function fetchShared(t, onProgress) {
  const sh = t.shared, a = await social(); await a.config();
  const chunks = [];
  for (let k = 0; k < sh.parts.length; k++) {
    onProgress && onProgress(k, sh.parts.length);
    const msg = await a.dc(`/messages/${sh.parts[k]}`, { ch: sh.ch || "" });
    const f = (msg.attachments || []).find((x) => x.filename && x.filename.startsWith(`r${k}-`));
    if (!f) throw new Error("Part of that rebass is missing.");
    const r = await fetch(f.url, { cache: "no-store" });
    if (!r.ok) throw new Error("Couldn't download that rebass. Are you online?");
    chunks.push(await r.arrayBuffer());
  }
  const blob = new Blob(chunks, { type: t.type || "audio/flac" });
  if (sh.size && blob.size !== sh.size) throw new Error("Couldn't download all of that rebass. Try again.");
  await store.putBlob(t.id, blob);
  return blob;
}

/** A small square JPEG of a cover (for the first part's message). */
async function smallCover(b) {
  if (b.size < 600e3 && /jpe?g/.test(b.type)) return b;
  const bmp = await createImageBitmap(b), s = Math.min(bmp.width, bmp.height), c = document.createElement("canvas");
  c.width = c.height = Math.min(720, s);
  c.getContext("2d").drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, c.width, c.height);
  bmp.close && bmp.close();
  return await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
}

/** An admin's rebass, posted to everyone's Rebassed (progress(k, n) as its parts go up). */
export async function postRebass(t, progress) {
  const blob = await store.localBlob(t);
  if (!blob) throw new Error("That rebass's audio isn't on this phone.");
  const a = await social(), cfg = await a.config(), ch = cfg.flood ? "flood" : "";
  const parts = [], n = Math.ceil(blob.size / PART);
  let art = "";
  try {
    for (let off = 0, k = 0; off < blob.size; off += PART, k++) {
      progress && progress(k, n);
      const files = [[`r${k}-x.mp4`, new Blob([await blob.slice(off, off + PART).arrayBuffer()], { type: "application/octet-stream" })]];
      if (k === 0 && t.hasArt) { try { const pic = await store.getArt(t.id); const sm = pic && (await smallCover(pic)); if (sm && sm.size < 900e3) files.push(["c-x.mp4", new Blob([await sm.arrayBuffer()], { type: "application/octet-stream" })]); } catch {} }
      const fd = new FormData();
      fd.append("payload_json", JSON.stringify({ content: "FifTeam rebass, posted for everyone", username: "FifTeam", allowed_mentions: { parse: [] }, attachments: files.map(([nm], i) => ({ id: i, filename: nm })) }));
      files.forEach(([nm, b], i) => fd.append(`files[${i}]`, b, nm));
      const msg = await a.dc("?wait=true", { method: "POST", form: fd, low: true, ch });
      parts.push(msg.id);
      if (k === 0 && files.length > 1) art = msg.id;
    }
    const item = { id: rid(16), orig: t.id, title: t.title, artist: t.artist || "", note: t.note || "", duration: t.duration || 0, size: blob.size,
      type: (blob.type && blob.type !== "application/octet-stream" ? blob.type : "") || t.type || "audio/flac", fileName: t.fileName || "", parts, part: PART, ...(ch ? { ch } : {}), ...(art ? { art: { m: art } } : {}), ...(t.q ? { q: t.q } : {}) };
    await hubAdmin("post-rebass", { item });
    S.posted.set(t.id, item.id);
    return item.id;
  } catch (e) {
    // (not posted: the parts that went up come down again)
    for (const m of parts) a.dc(`/messages/${m}`, { method: "DELETE", low: true, ch }).catch(() => {});
    throw e;
  }
}

/** A posted rebass taken out of everyone's Rebassed (by its posted id). */
export async function unpostRebass(sharedId) {
  const r = await hubAdmin("unpost-rebass", { id: sharedId });
  const a = await social(); await a.config();
  for (const m of [...(r.parts || []), ...(r.art ? [r.art] : [])]) a.dc(`/messages/${m}`, { method: "DELETE", low: true, ch: r.ch || "" }).catch(() => {});
  for (const [k, v] of S.posted) if (v === sharedId) S.posted.delete(k);
  return true;
}

/** Its id as the server knows it (a posted rebass in the library: "shared-<id>"). */
export const sharedIdOf = (t) => (isShared(t) ? String(t.id).slice(PREFIX.length) : "");
