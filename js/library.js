// The library screen: songs copied in from the phone, the rebasses and tones made here, search, and each track's menu.
import * as store from "./store.js";
import { readTags } from "./tags.js";
import { $, toast, openSheet, closeSheet, fmtTime, artUrl, forgetArt, placeholderArt, bus, onSeg, segValue } from "./ui.js";
import { player, losslessLocked } from "./player.js";
import { premiumNow, filesAllowed } from "./premium.js";
import { sizeText, isIOS, saveFile } from "./export.js";
import { pickImage } from "./image.js";
import { lockedPart } from "./share.js";
import { categories, coverUrl, newCategory, chooseCategories, editCategory } from "./categories.js";

let tracks = [];
let kind = "song";
let cat = null;   // the category open in Rebassed (null: all of them)

import * as cloud from "./cloud.js";
import { ensureBuiltins, isBuiltin, preloadSongs, warmSongLinks, songLink } from "./builtins.js";
import { qualityOf, qualityText } from "./quality.js";
import { syncShared, isShared, postedAs, sharedIdOf, postRebass, unpostRebass, fetchShared } from "./shared.js";
import { adminMode } from "./android.js";
export const library = {
  all: () => tracks,
  songs: () => tracks.filter((t) => (t.kind || "song") === "song").sort(byTitle),
  async refresh() {
    tracks = await store.listTracks();
    categories.prune(new Set(tracks.map((t) => t.id)));
    player.setTracks(tracks);
    render();
  },
  async add(meta, blob, art) {
    if (!meta.q && blob) meta.q = await qualityOf(blob, meta.fileName || "", blob.type);
    await store.putTrack(meta, blob, art);
    await this.refresh();
    cloud.sync(() => this.refresh());
  },
};
const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" });

function durationOf(blob) {
  return new Promise((res) => {
    const a = new Audio(), u = URL.createObjectURL(blob);
    const done = (d) => { URL.revokeObjectURL(u); res(isFinite(d) ? d : 0); };
    a.preload = "metadata";
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(0);
    setTimeout(() => done(a.duration || 0), 8000);
    a.src = u;
  });
}

const AUDIO_EXT = /\.(mp3|m4a|m4b|mp4|aac|wav|wave|flac|ogg|oga|opus|weba|webm|aif|aiff|aifc|caf|3gp|amr)$/i;
export async function importFiles(files) {
  // audio by its type or its name; some phones hand files over with no type at all, so anything not clearly something
  // else is given a try (if the phone can't play it, it is skipped)
  const all = Array.from(files);
  const list = all.filter((f) => /^(audio|video)\//.test(f.type) || AUDIO_EXT.test(f.name) || !f.type || f.type === "application/octet-stream");
  if (!list.length) { toast("Those files aren't audio files"); return []; }
  // a locked file from an older version of the app (opened with a code): those can't be opened any more, so it isn't
  // added (it would only be a second of silence)
  let locked = 0;
  for (const f of list.slice()) if ((/wav|wave/i.test(f.type) || /\.wav$/i.test(f.name)) && (await lockedPart(f))) { locked++; list.splice(list.indexOf(f), 1); }
  if (locked) {
    toast(locked > 1 ? "Those are locked files from an older version of the app. They can't be opened any more." : "That's a locked file from an older version of the app. It can't be opened any more.", 4500);
    if (!list.length) return [];
  }
  const have = new Set(tracks.map((t) => `${t.fileName}|${t.size}`));
  let added = 0, skipped = 0;
  const ids = [];
  store.askPersist();
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    if (have.has(`${f.name}|${f.size}`)) { skipped++; continue; }
    toast(`Adding ${i + 1} of ${list.length}: ${f.name}`, 60000);
    const tags = await readTags(f);
    const q = await qualityOf(f, f.name, f.type);
    const duration = await durationOf(f);
    if (!duration) { skipped++; toast(q && q.codec === "ALAC" ? `This browser can't play Apple Lossless (${f.name}). A FLAC copy of it will play.` : `This phone can't play ${f.name}`, 4000); continue; }
    const meta = {
      id: store.newId(), kind: "song", title: tags.title, artist: tags.artist, album: tags.album,
      duration, size: f.size, type: f.type || "audio/mpeg", fileName: f.name, added: Date.now(), hasArt: !!tags.art, ...(q ? { q } : {}),
    };
    try { await store.putTrack(meta, f, tags.art); added++; ids.push(meta.id); }
    catch (e) { toast("Your phone ran out of room for more songs."); break; }
  }
  await library.refresh();
  // (lossless files: kept, and they play with Premium)
  const ll = !premiumNow() && list.some((f) => /\.(flac|wav|aiff?|alac)$/i.test(f.name || ""));
  toast(added ? `Added ${added} song${added > 1 ? "s" : ""}${skipped ? ` (${skipped} already here)` : ""}${ll ? ". Lossless files play with Premium" : ""}` : "Those songs are already in your library", ll ? 4500 : undefined);
  if (added) cloud.sync(() => library.refresh());
  return ids;
}

const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function itemHtml(t) {
  const qb = (t.q && t.q.lossless ? `<span class="badge q-ll" title="${esc(qualityText(t.q))}">Lossless${losslessLocked(t) ? '<span class="pm-lock" aria-label="Premium"><svg><use href="#i-lock"/></svg></span>' : ""}</span>` : "") + (t.remote ? `<span class="badge q-cloud" title="On your other device: plays from your library online">online</span>` : "");
  const sub = qb + (t.kind === "rebass" ? `<span class="badge">Rebass</span>${esc(t.note)}` : t.kind === "tone" ? `<span class="badge">Tone</span>${esc(t.note)}` : esc(t.artist || "Unknown artist"));
  return `<div class="thumb" data-art="${t.id}"></div>
    <div class="meta"><div class="t"></div><div class="a">${sub} · ${fmtTime(t.duration)}</div></div>
    <button class="icon-btn more" aria-label="More for this song"><svg><use href="#i-more"/></svg></button>`;
}

async function paintThumb(el, t) {
  let u = null;
  if (t.hasArt) u = artUrl(t.id, await store.getArt(t.id));
  el.style.backgroundImage = `url("${u || placeholderArt(t.title, t.kind || "song")}")`;
}

/** The rebasses' categories: a row of covers to open one (and a tile to make one); an open one, its name and menu. */
function paintCats() {
  const box = $("lib-cats");
  box.hidden = kind !== "rebass";
  if (box.hidden) return;
  if (cat && !categories.get(cat)) cat = null;
  box.replaceChildren();
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  if (cat) {
    const c = categories.get(cat);
    const head = el("div", "cat-open");
    const back = el("button", "btn small", "‹ All"); back.onclick = () => { cat = null; render(); };
    const th = el("span", "cat-th big"); coverUrl(c).then((u) => { th.style.backgroundImage = `url("${u}")`; });
    const nm = el("span", "cat-cn"); nm.append(el("b", "", c.name), el("small", "", `${c.ids.length} song${c.ids.length === 1 ? "" : "s"}`));
    const more = el("button", "icon-btn more"); more.setAttribute("aria-label", `${c.name}: rename, cover, delete`); more.innerHTML = `<svg><use href="#i-more"/></svg>`;
    more.onclick = () => editCategory(c, (x) => { if (x === null) cat = null; render(); });
    head.append(back, th, nm, more);
    box.append(head);
    return;
  }
  const strip = el("div", "cat-strip");
  const add = el("button", "cat-tile cat-new"); add.append(el("span", "cat-cov", "+"), el("b", "", "New"), el("small", "", "category"));
  add.onclick = () => newCategory(() => render());
  strip.append(add);
  for (const c of categories.all()) {
    const tile = el("button", "cat-tile"); tile.dataset.cat = c.id;
    const cov = el("span", "cat-cov"); coverUrl(c).then((u) => { cov.style.backgroundImage = `url("${u}")`; });
    tile.append(cov, el("b", "", c.name), el("small", "", `${c.ids.length} song${c.ids.length === 1 ? "" : "s"}`));
    tile.onclick = () => { cat = c.id; render(); };
    strip.append(tile);
  }
  box.append(strip);
}
/** What the list shows: this kind, the open category (in Rebassed), and the search. */
function shownList() {
  const q = $("lib-search").value.trim().toLowerCase();
  const inCat = kind === "rebass" && cat ? new Set((categories.get(cat) || { ids: [] }).ids) : null;
  return tracks.filter((t) => (t.kind || "song") === kind)
    .filter((t) => !inCat || inCat.has(t.id))
    .filter((t) => !q || `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q))
    .sort(kind === "song" ? byTitle : (a, b) => b.added - a.added);
}
function render() {
  paintCats();
  const q = $("lib-search").value.trim().toLowerCase();
  const list = tracks.filter((t) => (t.kind || "song") === kind)
    .filter((t) => !(kind === "rebass" && cat) || (categories.get(cat) || { ids: [] }).ids.includes(t.id))
    .filter((t) => !q || `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q))
    .sort(kind === "song" ? byTitle : (a, b) => b.added - a.added);
  const ul = $("lib-list");
  ul.innerHTML = "";
  const io = new IntersectionObserver((ents) => ents.forEach((e) => {
    if (!e.isIntersecting) return;
    io.unobserve(e.target);
    paintThumb(e.target, tracks.find((x) => x.id === e.target.dataset.art));
  }), { rootMargin: "300px" });
  const cur = player.current;
  for (const t of list) {
    const li = document.createElement("li");
    li.className = "item"; li.dataset.id = t.id; li.innerHTML = itemHtml(t);
    li.querySelector(".t").textContent = t.title;
    const th = li.querySelector(".thumb");
    if (cur && cur.id === t.id) th.classList.add("playing");
    io.observe(th);
    ul.appendChild(li);
  }
  const empty = $("lib-empty");
  empty.hidden = list.length > 0;
  if (!list.length) {
    const msgs = {
      song: ["No songs yet", "add songs from your phone"],
      rebass: ["No rebasses yet", "make one in rebass and add it to your library"],
      tone: ["No tones yet", "make one in tones and add it to your library"],
    };
    const [h, p] = kind === "rebass" && cat && !q ? [`Nothing in ${(categories.get(cat) || {}).name || "this category"} yet`, "tap the dots on a rebass and pick categories"] : q ? ["Nothing matches", `No ${kind === "song" ? "songs" : kind === "rebass" ? "rebasses" : "tones"} match "${q}".`] : msgs[kind];
    $("lib-empty-h").textContent = h; $("lib-empty-p").textContent = p;
    $("lib-add-2").hidden = $("lib-add-dir").hidden = kind !== "song" || !!q;
  }
  const n = tracks.filter((t) => (t.kind || "song") === "song").length;
  store.storageUse().then((u) => { $("lib-foot").textContent = (n || u ? `${n} song${n === 1 ? "" : "s"} · ${sizeText(u)} kept on this device · ` : "") + "FifTeam Media 2.81"; });
}

function menu(t) {
  openSheet((p) => {
    const h = document.createElement("h3"); h.textContent = t.title; p.appendChild(h);
    const add = (icon, label, fn, cls = "") => {
      const b = document.createElement("button"); b.className = "menu-item " + cls;
      b.innerHTML = `<svg><use href="#${icon}"/></svg><span></span>`; b.querySelector("span").textContent = label;
      b.onclick = () => { closeSheet(); fn(); }; p.appendChild(b);
    };
    add("i-play", "Play", () => playIn(t));
    add("i-queue", "Play next", () => { player.playNext(t.id); toast("Plays next"); });
    if ((t.kind || "song") !== "tone") add("i-bass", "Rebass this song", () => bus.emit("rebass", t));
    if (t.kind === "rebass") add("i-send", "Send in a message", () => bus.emit("dm-send-track", t));
    // (saving the song as a file: only for people given /download)
    if (filesAllowed()) add("i-save", "Save to phone", () => saveToPhone(t));
    if (t.kind === "rebass") add("i-folder", categories.of(t.id).length ? `Categories: ${categories.of(t.id).map((c) => c.name).join(", ")}`.slice(0, 60) : "Add to a category", () => chooseCategories(t, render));
    // (admins, in the Android app: a rebass of theirs into everyone's Rebassed, or a posted one out again)
    if (adminMode() && t.kind === "rebass" && (isShared(t) || !isBuiltin(t))) {
      const sid = isShared(t) ? sharedIdOf(t) : postedAs(t.id);
      if (sid) add("i-trash", "Take out of everyone's Rebassed", () => unpostSheet(t, sid), "danger");
      else add("i-send", "Post to everyone's Rebassed", () => postSheet(t));
    }
    // (Woofer Lube and the app's other own tracks: kept as they are, for good)
    if (!isBuiltin(t)) add("i-image", t.hasArt ? "Change cover image" : "Add a cover image", async () => {
      const b = await pickImage(); if (!b) return;
      await store.putArt(t.id, b);
      t.hasArt = true; await store.updateTrack(t);
      forgetArt(t.id); await library.refresh(); bus.emit("art", t.id);
      toast("Cover updated");
    });
    if (!isBuiltin(t)) add("i-trash", "Remove from library", async () => {
      player.forget(t.id); forgetArt(t.id);
      await store.deleteTrack(t.id); await library.refresh(); toast(t.cloud ? "Removed (from your other devices too)" : "Removed");
      if (t.cloud) cloud.removeSong(t.id);
    }, "danger");
  });
}

/** Posting a rebass to everyone's Rebassed (admins): asked first, then its parts go up with the progress shown. */
export const postToEveryone = (t) => postSheet(t);
function postSheet(t) {
  openSheet((p) => {
    const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    p.append(h("h3", "", "Post to everyone's Rebassed?"), h("p", "muted", `"${t.title}" goes into every FifTeam Media user's Rebassed, on the app and the web app. The owner sees it in the admin log.`));
    const st = h("p", "status"), go = h("button", "btn primary block", "Post it"), no = h("button", "btn block adm-cancel", "Cancel");
    no.onclick = () => closeSheet();
    go.onclick = async () => {
      go.disabled = true; no.disabled = true; st.textContent = "Uploading…";
      try {
        await postRebass(t, (k, n) => { st.textContent = n > 1 ? `Uploading… ${Math.round((k / n) * 100)}%` : "Uploading…"; });
        closeSheet(); toast("Posted to everyone's Rebassed", 2400);
        syncShared(() => library.refresh(), true);
      } catch (e) { st.textContent = e.message || "Couldn't post it. Try again."; go.disabled = false; no.disabled = false; }
    };
    p.append(st, go, no);
  });
}
function unpostSheet(t, sid) {
  openSheet((p) => {
    const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    p.append(h("h3", "", "Take it out of everyone's Rebassed?"), h("p", "muted", `"${t.title}" goes from every user's Rebassed.`));
    const st = h("p", "set-err"), go = h("button", "btn danger block", "Take it out"), no = h("button", "btn block adm-cancel", "Cancel");
    no.onclick = () => closeSheet();
    go.onclick = async () => {
      go.disabled = true; st.textContent = "";
      try { await unpostRebass(sid); closeSheet(); toast("Taken out of everyone's Rebassed", 2400); syncShared(() => library.refresh(), true); }
      catch (e) { st.textContent = e.message || "Couldn't do that. Try again."; go.disabled = false; }
    };
    p.append(st, go, no);
  });
}

/** Saves a song from the library to the phone as a file, for people given /download. Its audio: on this phone, or
 * (a song that comes with the app, not down yet) fetched now. A phone allows a save only soon after a tap, so a song
 * that took a while to come down gets a button to tap. */
const EXT = { "audio/flac": "flac", "audio/x-flac": "flac", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac", "audio/ogg": "ogg", "audio/opus": "opus", "audio/webm": "webm" };
async function saveToPhone(t) {
  if (!filesAllowed()) return;
  const t0 = Date.now();
  let b = null;
  try { b = await store.localBlob(t); } catch {}
  if (!b && t.shared) { toast("Getting the rebass…", 3000); try { b = await fetchShared(t); } catch {} }
  if (!b && t.src) {
    toast("Getting the song…", 3000);
    try { const r = await fetch(await songLink(t)); if (r.ok) b = await r.blob(); } catch {}
    if (b && t.size && b.size !== t.size) b = null;
  }
  if (!b) { toast("Couldn't get that song. Are you online?"); return; }
  const fromName = String(t.fileName || "").match(/\.([a-z0-9]{2,5})$/i);
  const type = (b.type && b.type !== "application/octet-stream" ? b.type : "") || t.type || (fromName && fromName[1].toLowerCase() === "flac" ? "audio/flac" : "audio/mpeg");
  const ext = EXT[type.split(";")[0]] || (fromName ? fromName[1].toLowerCase() : "audio");
  const name = (String(t.title || "Song").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Song") + "." + ext;
  const file = new File([b], name, { type });
  const go = async () => {
    let r = ""; try { r = await saveFile(file); } catch {}
    if (r && r !== "cancelled") toast(r === "ios-sheet" ? "Pick Save to Files to keep it" : "Saved to your phone");
  };
  if (Date.now() - t0 < 3500) return go();
  openSheet((p) => {
    const h = document.createElement("h3"); h.textContent = t.title; p.appendChild(h);
    const btn = document.createElement("button"); btn.className = "btn primary block";
    btn.innerHTML = `<svg><use href="#i-save"/></svg><span>Save to phone</span>`;
    btn.onclick = () => { closeSheet(); go(); }; p.appendChild(btn);
  });
}

function playIn(t) {
  // (from what's on screen: the open category, or every one of this kind)
  const shown = shownList().filter((x) => (x.kind || "song") === (t.kind || "song"));
  const ids = (shown.some((x) => x.id === t.id) ? shown : tracks.filter((x) => (x.kind || "song") === (t.kind || "song")).sort(kind === "song" ? byTitle : (a, b) => b.added - a.added)).map((x) => x.id);
  player.playFrom(ids, t.id);
}

/** Adding music: several songs at once from Files or Downloads (any file can be picked there, so the phone opens its
 * file browser, where several can be chosen; anything that isn't audio is left out), the phone's music picker (one
 * at a time on many phones), or a whole folder. */
let manyIn = null;
function pickMany() {
  if (!manyIn) {
    manyIn = document.createElement("input"); manyIn.type = "file"; manyIn.multiple = true; manyIn.hidden = true; manyIn.id = "many-in";
    manyIn.onchange = () => { const f = [...(manyIn.files || [])]; if (f.length) importFiles(f); };
    document.body.append(manyIn);
  }
  manyIn.value = ""; manyIn.click();
}
function openAdd() {
  const ios = isIOS();
  openSheet((p) => {
    p.classList.add("lib-addpanel");
    const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    p.append(h("h3", "", "Add music"), h("p", "status", "Add as many songs as you like at once."));
    const many = h("button", "btn primary block lib-many", "Choose songs (as many as you like)");
    many.onclick = () => { pickMany(); closeSheet(); };
    const how = h("ol", "lib-how");
    for (const t of ios
      ? ["Tap Choose songs, then Choose Files (Browse).", "Go to Downloads (or wherever your songs are).", "Tap Select at the top right, tap every song you want, then Open."]
      : ["Tap Choose songs, then Files (or Downloads).", "Press and hold one song, then tap all the others you want.", "Tap Select (or Open) at the top."]) how.append(h("li", "", t));
    const one = h("button", "btn block", "From the music picker");
    one.onclick = () => { const f = $("file-in"); f.value = ""; f.click(); closeSheet(); };
    p.append(many, how, one);
    if ("webkitdirectory" in document.createElement("input") && !ios) {
      const dir = h("button", "btn block", "A whole folder");
      dir.onclick = () => { const d = $("dir-in"); d.value = ""; d.click(); closeSheet(); };
      p.append(dir);
    }
  });
}

export function initLibrary() {
  const fileIn = $("file-in"), dirIn = $("dir-in");
  $("lib-add").onclick = openAdd; $("lib-add-2").onclick = openAdd;
  $("lib-add-dir").onclick = () => { dirIn.value = ""; dirIn.click(); };
  fileIn.onchange = () => importFiles(fileIn.files);
  dirIn.onchange = () => importFiles(dirIn.files);
  if (!("webkitdirectory" in document.createElement("input")) || isIOS()) $("lib-add-dir").hidden = true;
  // (a computer: songs dropped on the window go in the library)
  addEventListener("dragover", (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { e.preventDefault(); document.body.classList.add("dropping"); } });
  addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
  addEventListener("drop", (e) => {
    document.body.classList.remove("dropping");
    const files = e.dataTransfer && [...(e.dataTransfer.files || [])];
    if (!files || !files.length || e.defaultPrevented) return;
    e.preventDefault(); location.hash = "#library"; importFiles(files);
  });
  // the app's own tracks (Woofer Lube): put in if they're not here yet
  ensureBuiltins().then((n) => { if (n) library.refresh(); }, () => {}).then(() => { warmSongLinks(); setTimeout(() => preloadSongs().catch(() => {}), 1500); });
  // the library on every device: in step now, every quarter hour while open, and when the account's signed in
  const again = () => { cloud.sync(() => library.refresh()); syncShared(() => library.refresh()); };
  // the rebasses the admins posted for everyone: now, and the moment one's posted or taken down
  setTimeout(() => syncShared(() => library.refresh(), true), 1200);
  addEventListener("hub:shared", () => syncShared(() => library.refresh(), true));
  setTimeout(again, 3500);
  setInterval(() => { if (document.visibilityState === "visible") again(); }, 15 * 60e3);
  addEventListener("fifteam-signed-in", () => setTimeout(again, 1500));
  // (older songs: what they are, read once, a few at a time)
  setTimeout(async () => { for (const t of tracks.filter((x) => !x.q && !x.remote).slice(0, 60)) { const b = await store.getBlob(t.id); if (!b) continue; const q = await qualityOf(b, t.fileName || "", b.type); if (q) { t.q = q; await store.updateTrack(t); } } render(); }, 6000);
  $("lib-search").addEventListener("input", render);
  onSeg($("lib-seg"), (k) => { kind = k; if (k !== "rebass") cat = null; render(); });
  $("lib-list").addEventListener("click", (e) => {
    const li = e.target.closest(".item"); if (!li) return;
    const t = tracks.find((x) => x.id === li.dataset.id); if (!t) return;
    if (e.target.closest(".more")) menu(t); else playIn(t);
  });
  bus.on("now", () => render());
  bus.on("queue", () => openSheet((p) => {
    const h = document.createElement("h3"); h.textContent = "Up next"; p.appendChild(h);
    const next = player.upNext();
    if (!next.length) { const e = document.createElement("p"); e.className = "status"; e.textContent = "Nothing queued after this song."; p.appendChild(e); return; }
    const ul = document.createElement("ul"); ul.className = "list"; p.appendChild(ul);
    next.slice(0, 50).forEach((t) => {
      const li = document.createElement("li"); li.className = "item"; li.innerHTML = itemHtml(t);
      li.querySelector(".t").textContent = t.title; li.querySelector(".more").remove();
      paintThumb(li.querySelector(".thumb"), t);
      li.onclick = () => { closeSheet(); player.playFrom(player.upNext().map((x) => x.id), t.id); };
      ul.appendChild(li);
    });
  }));
  // installing: Android offers a prompt; on iPhone it is Share > Add to Home Screen
  let deferred = null;
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; $("btn-install").hidden = false; });
  $("btn-install").onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $("btn-install").hidden = true; };
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  $("ios-hint").hidden = !(isIOS() && !standalone);
}
