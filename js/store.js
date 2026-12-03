// The library on this phone: songs (and the rebasses and tones made here) are copied into the app's own database, so they
// are still here next time. IndexedDB: track details, the audio itself, cover art, and an inbox for files shared to the app.
export const DB_NAME = "fifteam-media", DB_VERSION = 1;

let dbp = null;
export function openDB() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("tracks")) db.createObjectStore("tracks", { keyPath: "id" });
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
      if (!db.objectStoreNames.contains("art")) db.createObjectStore("art");
      if (!db.objectStoreNames.contains("inbox")) db.createObjectStore("inbox", { autoIncrement: true });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

function tx(stores, mode, fn) {
  return openDB().then((db) => new Promise((res, rej) => {
    const t = db.transaction(stores, mode);
    let out;
    Promise.resolve(fn(...stores.map((s) => t.objectStore(s)))).then((v) => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error("Storage refused the change"));
  }));
}
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export async function putTrack(meta, blob, art) {
  await tx(["tracks", "blobs", "art"], "readwrite", (t, b, a) => {
    t.put(meta); if (blob) b.put(blob, meta.id);
    if (art) a.put(art, meta.id);
  });
  return meta;
}
/** The songs that come with the app: their own store (the update brings them down; the app's offline worker keeps it). */
export const SONG_CACHE = "fifteam-songs";
/** A song that comes with the app, if it's on the phone already (null if not). */
export async function cachedSong(t) {
  if (!t || !t.src) return null;
  try {
    const c = await caches.open(SONG_CACHE), url = songUrl(t), r = await c.match(url, { ignoreVary: true });
    if (!r) return null;
    const b = await r.blob();
    // (not all there: out, to be fetched again)
    if (t.size && b.size !== t.size) { await c.delete(url); return null; }
    // (always called FLAC: the site calls it "audio/x-flac", which iPhones don't all take)
    return b.slice(0, b.size, "audio/flac");
  } catch { return null; }
}
/** Where a song that comes with the app is on the site (it can be played straight from there). */
export const songUrl = (t) => new URL(t.src, document.baseURI).href;
/** Takes a song that comes with the app out of its store (its copy there couldn't be played). */
export async function dropSong(t) { try { await (await caches.open(SONG_CACHE)).delete(songUrl(t)); } catch {} }
/** A song's audio if it's on this phone already (the library, or the songs' own store): null if not. */
export async function localBlob(t) { return (t && ((await getBlob(t.id)) || (await cachedSong(t)))) || null; }
/** A song's audio: on this device, or (a song that comes with the app) from its store, or fetched now and kept there. */
export async function blobFor(t) {
  let b = await getBlob(t.id);
  if (b || !t || !t.src) return b || null;
  b = await cachedSong(t);
  if (b) return b;
  const url = new URL(t.src, document.baseURI).href;
  let r; try { r = await fetch(url); } catch { r = null; }
  if (!r || !r.ok) throw new Error("Couldn't get that song. Are you online?");
  b = await r.blob();
  if (t.size && b.size !== t.size) throw new Error("Couldn't get that song. Are you online?");
  b = b.slice(0, b.size, "audio/flac");
  try { await (await caches.open(SONG_CACHE)).put(url, new Response(b, { headers: { "Content-Type": "audio/flac" } })); } catch {}
  return b;
}
/** A song's audio taken off this device's library store (it's kept elsewhere now). */
export const deleteBlob = (id) => tx(["blobs"], "readwrite", (b) => { b.delete(id); });
/** A song's audio on its own (a song fetched from the account onto this device). */
export const putBlob = (id, blob) => tx(["blobs"], "readwrite", (b) => { b.put(blob, id); });
export const listTracks = () => tx(["tracks"], "readonly", (t) => req(t.getAll()));
export const getBlob = (id) => tx(["blobs"], "readonly", (b) => req(b.get(id)));
export const getArt = (id) => tx(["art"], "readonly", (a) => req(a.get(id)));
export const putArt = (id, blob) => tx(["art"], "readwrite", (a) => { a.put(blob, id); });
export const deleteArt = (id) => tx(["art"], "readwrite", (a) => { a.delete(id); });
export const updateTrack = (meta) => tx(["tracks"], "readwrite", (t) => { t.put(meta); });
export const deleteTrack = (id) => tx(["tracks", "blobs", "art"], "readwrite", (t, b, a) => { t.delete(id); b.delete(id); a.delete(id); });

/** Files another app shared to FifTeam Media (Android's share sheet), waiting to be taken in. */
export async function takeInbox() {
  return tx(["inbox"], "readwrite", async (s) => {
    const all = await req(s.getAll());
    s.clear();
    return all;
  });
}

export async function storageUse() {
  try {
    const e = await navigator.storage.estimate();
    return e.usage || 0;
  } catch { return 0; }
}
export async function askPersist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch {}
  return false;
}
