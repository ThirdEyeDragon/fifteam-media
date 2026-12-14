// Events, inside Social: car audio meets and shows. Kept apart from the feed (a store of their own, like Audio Market).
// An event is a picture (a flyer or a photo), its name and description, where it is (an address or a place, found on
// the map when it's posted) and when (a date, a start time, an end time if it has one). Each shows like the top of a
// group's page: the picture, the description joined under it, then where, when, who's hosting and how far it is.
// People comment on it; Directions opens Apple Maps on an iPhone or iPad, Google Maps anywhere else.
//   Two views: the list, and a map of the world with every meet on it. The search bar finds a state, town or address
// and shows the meets there, or, if there are none, the closest ones to it.
//   The events are kept in a store message of their own (social/config.json "events"); each event's picture is on its
// own message, like a listing's photos. Places are looked up on OpenStreetMap (Nominatim, only when someone searches or
// posts); the map is MapLibre with OpenFreeMap's tiles, loaded the first time the map is opened.
import { $, toast, openSheet, closeSheet } from "./ui.js";
import { api } from "./social.js";
import { jsonStore } from "./meta.js";
import { openProfile } from "./profile.js";
import { fitJpeg } from "./image.js";
import { offensive, OFFENSIVE } from "./filter.js";
import { market } from "./market.js";
import { isTeam } from "./ban.js";

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const PHONE = /^[a-z0-9]{6,16}$/, ID = /^\d{5,25}$/, CID = /^[a-z0-9]{6,20}$/, DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{2}:\d{2}$/;
const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
const num = (v, lo, hi) => { const x = +v; return v != null && v !== "" && isFinite(x) ? Math.max(lo, Math.min(hi, x)) : null; };
const MAPLIB = "https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl", STYLE = "https://tiles.openfreemap.org/styles/liberty";
const GEO = "https://nominatim.openstreetmap.org";
// (a meet on the map)
const PIN = '<svg viewBox="0 0 32 42" aria-hidden="true"><defs><linearGradient id="ev-pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f78ff"/><stop offset=".55" stop-color="#7a4dff"/><stop offset="1" stop-color="#bb4dff"/></linearGradient></defs><path d="M16 40.5S29 28 29 16.5a13 13 0 0 0-26 0C3 28 16 40.5 16 40.5z" fill="url(#ev-pg)" stroke="#fff" stroke-width="2.4"/><circle cx="16" cy="16.5" r="5.2" fill="#fff"/></svg>';

export function cleanEvents(d) {
  const out = { v: 1, items: [] };
  for (const x of (d && Array.isArray(d.items) ? d.items : []).slice(0, 400)) {
    if (!x || !ID.test(x.id) || !PHONE.test(x.by) || !DATE.test(x.date)) continue;
    const lat = num(x.lat, -90, 90), lon = num(x.lon, -180, 180);
    if (lat == null || lon == null) continue;
    const comments = (Array.isArray(x.comments) ? x.comments : []).filter((c) => c && CID.test(c.id) && PHONE.test(c.by) && typeof c.text === "string" && c.text.trim())
      .slice(-300).map((c) => ({ id: c.id, by: c.by, user: str(c.user, 24) || "someone", text: str(c.text, 500), at: +c.at || 0 }));
    out.items.push({
      id: x.id, by: x.by, user: str(x.user, 24) || "someone", title: str(x.title, 80) || "Meet", desc: str(x.desc, 1500),
      place: str(x.place, 120), town: str(x.town, 60), lat, lon, date: x.date, time: TIME.test(x.time) ? x.time : "", end: TIME.test(x.end) ? x.end : "",
      ts: +x.ts || 0, te: +x.te || 0, at: +x.at || 0, comments,
    });
  }
  return out;
}
const store = jsonStore("events", "events.json", "FifTeam Events", cleanEvents);
const E = { items: [], at: 0, loading: null, view: "list", sort: "soon", mine: false, q: "", focus: null, map: null, marks: [] };
try { const c = JSON.parse(localStorage.getItem("fifteam-events") || "null"); if (c && Array.isArray(c.items)) E.items = cleanEvents(c).items; } catch {}
try { const f = JSON.parse(localStorage.getItem("fifteam-events-view") || "{}"); if (f.view === "map") E.view = "map"; if (f.sort === "near") E.sort = "near"; } catch {}
const saveView = () => { try { localStorage.setItem("fifteam-events-view", JSON.stringify({ view: E.view, sort: E.sort })); } catch {} };

// ---------------------------------------------------------------------------------------------------- when, where
const pad = (n) => String(n).padStart(2, "0");
const dayOf = (date) => { const [y, m, d] = date.split("-").map(Number); return new Date(y, m - 1, d); };
const dateText = (date) => dayOf(date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
const timeText = (t) => { if (!t) return ""; const [hh, mm] = t.split(":").map(Number); return `${((hh + 11) % 12) + 1}:${pad(mm)} ${hh < 12 ? "AM" : "PM"}`; };
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** "Today", "Tomorrow", "In 5 days", or nothing. */
function soonText(x) {
  const days = Math.round((dayOf(x.date) - dayOf(todayStr())) / 864e5);
  return days === 0 ? "Today" : days === 1 ? "Tomorrow" : days > 1 && days < 7 ? `In ${days} days` : "";
}
/** When it's over (it leaves the list then): its end, or four hours after it starts, or the end of its day. */
const overAt = (x) => x.te || (x.ts ? x.ts + 4 * 3600e3 : dayOf(x.date).getTime() + 864e5);
const upcoming = (x) => overAt(x) > Date.now();
const here = () => market.here;
const milesText = (m) => (m == null ? "" : m < 1 ? "under a mile" : m < 10 ? `${m.toFixed(1)} mi` : `${Math.round(m).toLocaleString("en-US")} mi`);
const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
/** Directions to it in the phone's own maps: Apple Maps on an iPhone or iPad, Google Maps everywhere else. */
export const mapsLink = (x) => (apple()
  ? `https://maps.apple.com/?daddr=${x.lat},${x.lon}&q=${encodeURIComponent(x.title)}`
  : `https://www.google.com/maps/dir/?api=1&destination=${x.lat},${x.lon}`);

/** Places, from OpenStreetMap (Nominatim): a state, a town, an address. [{ lat, lon, name, full, box, kind }] */
const geoCache = new Map();
export async function findPlace(q) {
  q = String(q || "").trim().slice(0, 140);
  if (!q) return [];
  if (geoCache.has(q.toLowerCase())) return geoCache.get(q.toLowerCase());
  const r = await fetch(`${GEO}/search?format=jsonv2&limit=6&addressdetails=1&accept-language=en&q=${encodeURIComponent(q)}`, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error("Couldn't look that up. Try again in a moment.");
  const list = (await r.json()).filter((x) => isFinite(+x.lat) && isFinite(+x.lon)).map((x) => {
    const a = x.address || {}, iso = a["ISO3166-2-lvl4"] || "", us = a.country_code === "us";
    const town = a.city || a.town || a.village || a.hamlet || a.suburb || a.municipality || a.county || "";
    const region = us && iso.startsWith("US-") ? iso.slice(3) : a.state || "";
    const name = (x.addresstype === "state" ? a.state || x.name : x.addresstype === "country" ? a.country || x.name : [town || x.name, region || (us ? "" : a.country)].filter(Boolean).join(", ")) || x.display_name;
    const bb = (x.boundingbox || []).map(Number);
    return { lat: +x.lat, lon: +x.lon, name: String(name).slice(0, 60), full: String(x.display_name || name).slice(0, 160), town: [town, region || a.country].filter(Boolean).join(", ").slice(0, 60),
      box: bb.length === 4 && bb.every(isFinite) ? bb : null, kind: x.addresstype || x.type || "" };
  });
  geoCache.set(q.toLowerCase(), list);
  return list;
}
/** How far around a searched place counts as "there": a state or country, its whole area; a town, 30 miles or so. */
function within(p, x) {
  if (!p) return true;
  if (p.box && /^(state|country|province|region)$/.test(p.kind)) { const [s, n, w, e] = p.box; return x.lat >= s && x.lat <= n && x.lon >= w && x.lon <= e; }
  let r = 30;
  if (p.box) { const [s, n, w, e] = p.box; r = Math.max(r, (market.miles({ lat: s, lon: w }, { lat: n, lon: e }) || 0) / 2); }
  return market.miles(p, x) <= r;
}

// ---------------------------------------------------------------------------------------------------- reading
export async function loadEvents(maxAge = 0) {
  if (E.loading) return E.loading;
  if (E.at && Date.now() - E.at < maxAge) return E.items;
  E.loading = (async () => {
    try { const d = await store.read(); E.items = d.items; E.at = Date.now(); try { localStorage.setItem("fifteam-events", JSON.stringify({ items: E.items })); } catch {} return E.items; }
    finally { E.loading = null; }
  })();
  return E.loading;
}
export const eventItem = (id) => E.items.find((x) => x.id === id) || null;
const visible = (x) => !api.hidden({ by: x.by }) && !api.state.gone.has(x.id);
const canRemove = (by) => by === api.state.me || isTeam(api.state.me);

/** What the list shows: upcoming (or, for "Yours", all of this phone's), in the searched place, in order. With a search
 * that finds nothing there: the closest ones to that place instead ({ near: true }). */
function shown() {
  let list = E.items.filter((x) => visible(x) && (E.mine ? x.by === api.state.me : upcoming(x)));
  const me = here();
  for (const x of list) { x._mi = market.miles(me, x); x._fq = E.focus ? market.miles(E.focus, x) : null; }
  let near = false;
  if (E.focus) {
    const inside = list.filter((x) => within(E.focus, x));
    if (inside.length) list = inside;
    else { near = true; list = list.slice().sort((a, b) => a._fq - b._fq).slice(0, 5); return { list, near }; }
  }
  if (E.sort === "near" && me) list.sort((a, b) => (a._mi ?? 1e9) - (b._mi ?? 1e9));
  else list.sort((a, b) => (a.ts || dayOf(a.date).getTime()) - (b.ts || dayOf(b.date).getTime()));
  return { list, near };
}

// ---------------------------------------------------------------------------------------------------- the events screen
export function renderEvents() {
  const box = $("ev-body");
  if (!box) return;
  const keepMap = E.view === "map" && E.map && box.querySelector(".ev-map");
  if (keepMap) { paintTop(box); paintMapMarks(); paintList(); return; }
  box.replaceChildren();
  paintTop(box);
  if (E.view === "map") { const m = h("div", "ev-map"); m.id = "ev-map"; box.append(m, h("div", "ev-maplist")); openMap(); }
  else box.append(h("div", "ev-list"));
  paintList();
}
/** The search bar, Post, the list/map switch and the chips (painted again in place, the map left as it is). */
function paintTop(box) {
  let top = box.querySelector(".ev-topbox");
  const fresh = !top;
  if (fresh) { top = h("div", "ev-topbox"); box.prepend(top); }
  top.replaceChildren();
  const row = h("div", "mk-top ev-top");
  const sw = h("form", "search mk-search ev-search"); sw.append(api.icon("i-search"));
  const q = h("input", "input"); q.type = "search"; q.enterKeyHint = "search"; q.placeholder = "Search a town or state"; q.value = E.q; q.setAttribute("aria-label", "Search a state, town or address");
  sw.onsubmit = (e) => { e.preventDefault(); q.blur(); search(q.value); };
  q.oninput = () => { E.q = q.value; };
  sw.append(q);
  const post = h("button", "btn small primary ev-post"); post.type = "button"; post.append(api.icon("i-plus"), "Post"); post.onclick = () => postSheet();
  row.append(sw, post);
  const seg = h("div", "seg ev-views");
  for (const [k, t, ic] of [["list", "List", "i-list"], ["map", "Map", "i-map"]]) { const b = h("button", E.view === k ? "on" : ""); b.type = "button"; b.dataset.k = k; b.append(api.icon(ic), t); b.onclick = () => { if (E.view === k) return; E.view = k; saveView(); closeMap(); renderEvents(); }; seg.append(b); }
  const chips = h("div", "mk-chips ev-chips");
  const chip = (label, on, fn) => { const c = h("button", "chip" + (on ? " on" : ""), label); c.type = "button"; c.onclick = fn; chips.append(c); };
  const me = here();
  chip(me ? `Near ${me.place || "you"}` : "Set your location", false, () => locSheet());
  if (E.view === "list") { chip("Soonest", E.sort === "soon", () => { E.sort = "soon"; saveView(); renderEvents(); }); chip("Closest", E.sort === "near", () => { if (!here()) { locSheet(); return; } E.sort = "near"; saveView(); renderEvents(); }); }
  chip("Yours", E.mine, () => { E.mine = !E.mine; renderEvents(); });
  top.append(row, seg, chips);
  if (E.focus) {
    const f = h("div", "ev-focus");
    f.append(api.icon("i-mappin"), h("span", "", E.focus.name));
    const x = h("button", "ev-focus-x"); x.type = "button"; x.setAttribute("aria-label", "Clear the search"); x.append(api.icon("i-close"));
    x.onclick = () => { E.focus = null; E.q = ""; renderEvents(); };
    f.append(x); top.append(f);
  }
}
async function search(q) {
  E.q = q;
  if (!q.trim()) { E.focus = null; renderEvents(); return; }
  const list = $("ev-body").querySelector(".ev-list, .ev-maplist");
  if (list) list.replaceChildren(h("p", "status ev-wait", "Looking it up…"));
  try {
    const found = await findPlace(q);
    if (!found.length) { E.focus = null; toast(`Couldn't find "${q.trim()}". Try a town and state.`, 3500); renderEvents(); return; }
    E.focus = found[0];
  } catch (e) { toast(e.message || "Couldn't look that up.", 3500); }
  renderEvents();
  if (E.map && E.focus) fitTo(E.focus);
}
function paintList() {
  const el = $("ev-body") && $("ev-body").querySelector(E.view === "map" ? ".ev-maplist" : ".ev-list");
  if (!el) return;
  el.replaceChildren();
  const { list, near } = shown();
  if (E.focus) {
    const head = h("div", "ev-head");
    head.append(h("b", "", near ? `No meets in ${E.focus.name} yet` : `${list.length} meet${list.length === 1 ? "" : "s"} in ${E.focus.name}`));
    if (near && list.length) head.append(h("small", "", `The closest ones to ${E.focus.name}`));
    el.append(head);
  }
  if (!list.length) {
    if (E.focus) return;
    const e = h("div", "mk-empty ev-empty");
    e.append(h("b", "", E.loading && !E.items.length ? "Loading…" : E.mine ? "You haven't posted a meet yet" : "No meets coming up"), h("p", "status", E.mine ? "Tap Post to put one up." : "Tap Post to put one up."));
    el.append(e);
    return;
  }
  for (const x of list.slice(0, E.view === "map" ? 30 : 100)) el.append(card(x, near));
}

/** An event, like the top of a group's page: the picture, the description joined to it, then where and when. */
function card(x, near, full = false) {
  const c = h("article", "ev-card" + (full ? " ev-full" : "")); c.dataset.id = x.id;
  const cover = h("button", "ev-cover"); cover.type = "button"; cover.setAttribute("aria-label", full ? "See the picture" : `Open ${x.title}`);
  const img = h("img", "ev-img"); img.alt = ""; img.decoding = "async";
  cover.append(h("span", "ev-blur"), img);
  const soon = soonText(x); if (soon && upcoming(x)) cover.append(h("span", "ev-soon", soon));
  loadPhoto(cover, x);
  cover.onclick = () => { if (!full) openEvent(x.id); else if (img.src) api.openViewer({ src: img.src }); };
  const body = h("div", "ev-body");
  const title = h("h3", "ev-title", x.title);
  body.append(title);
  if (x.desc) { const d = h("p", "ev-desc", x.desc); if (!full) d.classList.add("clamp"); body.append(d); }
  const facts = h("div", "ev-facts");
  const fact = (ic, main, sub) => { const r = h("div", "ev-fact"); r.append(api.icon(ic)); const t = h("span", ""); t.append(h("b", "", main)); if (sub) t.append(h("small", "", sub)); r.append(t); facts.append(r); };
  const mi = near && E.focus ? x._fq : market.miles(here(), x);
  const dist = mi != null ? (near && E.focus ? `${milesText(mi)} from ${E.focus.name}` : `${milesText(mi)} away`) : "";
  fact("i-mappin", x.place || x.town || "On the map", [x.place && x.town && !x.place.includes(x.town) ? x.town : "", dist].filter(Boolean).join(" · "));
  fact("i-cal", dateText(x.date), "");
  if (x.time) fact("i-clock", x.end ? `${timeText(x.time)} – ${timeText(x.end)}` : timeText(x.time), "");
  body.append(facts);
  // who's hosting
  const host = h("button", "ev-host"); host.type = "button";
  const name = api.nameOf({ by: x.by, user: x.user });
  const av = api.avatarEl(28, "", name); api.showPicture(av, { by: x.by, user: name, id: "" });
  const hn = h("span", "ev-hostname"); hn.append(h("small", "", "Hosted by"), api.nameLine(name, x.by));
  host.append(av, hn); host.onclick = () => openProfile({ by: x.by, user: x.user });
  body.append(host);
  const acts = h("div", "ev-acts");
  const dir = h("a", "btn small ev-dir"); dir.href = mapsLink(x); dir.target = "_blank"; dir.rel = "noopener"; dir.append(api.icon("i-mappin"), "Directions");
  acts.append(dir);
  if (!full) { const cm = h("button", "btn small ev-cm"); cm.type = "button"; cm.append(api.icon("i-chat"), x.comments.length ? `Comments · ${x.comments.length}` : "Comment"); cm.onclick = () => openEvent(x.id, true); acts.append(cm); }
  body.append(acts);
  c.append(cover, body);
  return c;
}
function loadPhoto(cover, x) {
  api.message(x.id).then((m) => {
    const f = api.fileOf(m, "photo0.jpg"); if (!f) return;
    cover.querySelector(".ev-img").src = f.url; cover.querySelector(".ev-blur").style.backgroundImage = `url("${f.url}")`;
  }).catch((e) => { if (e && e.status === 404) { api.state.gone.add(x.id); cover.closest(".ev-card")?.remove(); } });
}

// ---------------------------------------------------------------------------------------------------- your location
function locSheet() {
  openSheet((p) => {
    p.append(h("h3", "", "Your location"));
    const me = here();
    p.append(h("p", "status", me ? `Distances are measured from ${me.place || "your rough location"}.` : "Set your location to see how far away each meet is."));
    const b = h("button", "btn primary block"); b.type = "button"; b.append(me ? "Update my location" : "Use my location");
    b.onclick = async () => { b.disabled = true; try { await market.locate(); toast("Location set"); closeSheet(); renderEvents(); } catch (e) { toast(e.message, 3500); b.disabled = false; } };
    p.append(b);
  });
}

// ---------------------------------------------------------------------------------------------------- the map
let libP = null;
function mapLib() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  if (libP) return libP;
  libP = new Promise((res, rej) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = MAPLIB + ".css"; document.head.append(css);
    const s = document.createElement("script"); s.src = MAPLIB + ".js"; s.async = true;
    const t = setTimeout(() => rej(new Error("slow")), 20000);
    s.onload = () => { clearTimeout(t); window.maplibregl ? res(window.maplibregl) : rej(new Error("map")); };
    s.onerror = () => { clearTimeout(t); rej(new Error("map")); };
    document.head.append(s);
  }).catch((e) => { libP = null; throw e; });
  return libP;
}
async function openMap() {
  const el = $("ev-map"); if (!el) return;
  el.replaceChildren(h("p", "status ev-mapwait", "Loading the map…"));
  let ml;
  try { ml = await mapLib(); } catch { if (el.isConnected) el.replaceChildren(h("p", "status ev-mapwait", "The map couldn't load. Check your connection and try again.")); return; }
  if (!el.isConnected || E.view !== "map") return;
  el.replaceChildren();
  try {
    E.map = new ml.Map({ container: el, style: STYLE, center: [-96, 38], zoom: 2.4, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, cooperativeGestures: false });
  } catch { el.replaceChildren(h("p", "status ev-mapwait", "The map needs a newer phone or browser.")); E.map = null; return; }
  E.map.touchZoomRotate.disableRotation();
  E.map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
  E.map.on("load", () => { paintMapMarks(); if (E.focus) fitTo(E.focus); else fitAll(); });
}
function closeMap() { if (E.map) { try { E.map.remove(); } catch {} E.map = null; E.marks = []; } }
function paintMapMarks() {
  if (!E.map || !window.maplibregl) return;
  for (const m of E.marks) m.remove();
  E.marks = [];
  const ml = window.maplibregl;
  const list = E.items.filter((x) => visible(x) && (E.mine ? x.by === api.state.me : upcoming(x)));
  for (const x of list) {
    const pin = h("button", "ev-pin"); pin.type = "button"; pin.setAttribute("aria-label", x.title); pin.innerHTML = PIN;
    const pop = h("div", "ev-pop");
    const t = h("b", "", x.title), w = h("small", "", [dateText(x.date), x.time ? timeText(x.time) : "", x.town || x.place].filter(Boolean).join(" · "));
    const go = h("button", "btn small primary", "Open"); go.type = "button"; go.onclick = () => openEvent(x.id);
    pop.append(t, w, go);
    const mk = new ml.Marker({ element: pin, anchor: "bottom" }).setLngLat([x.lon, x.lat]).setPopup(new ml.Popup({ offset: 26, closeButton: false, maxWidth: "240px" }).setDOMContent(pop)).addTo(E.map);
    E.marks.push(mk);
  }
  if (E.focus) {
    const dot = h("span", "ev-here");
    E.marks.push(new ml.Marker({ element: dot }).setLngLat([E.focus.lon, E.focus.lat]).addTo(E.map));
  }
}
function fitTo(p) {
  if (!E.map) return;
  if (p.box) { const [s, n, w, e] = p.box; E.map.fitBounds([[w, s], [e, n]], { padding: 40, maxZoom: 11, duration: 900 }); }
  else E.map.flyTo({ center: [p.lon, p.lat], zoom: 9 });
  // (nothing there: wide enough to take in the closest ones too)
  const { list, near } = shown();
  if (near && list.length) {
    const pts = [p, ...list.slice(0, 3)];
    const lons = pts.map((x) => x.lon), lats = pts.map((x) => x.lat);
    E.map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 60, maxZoom: 10, duration: 900 });
  }
}
function fitAll() {
  if (!E.map) return;
  const me = here(), list = E.items.filter((x) => visible(x) && upcoming(x));
  if (me && list.some((x) => market.miles(me, x) < 300)) { E.map.jumpTo({ center: [me.lon, me.lat], zoom: 6.5 }); return; }
  if (!list.length) return;
  const lons = list.map((x) => x.lon), lats = list.map((x) => x.lat);
  E.map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 50, maxZoom: 9, duration: 0 });
}

// ---------------------------------------------------------------------------------------------------- an event
export function openEvent(id, toComments = false) {
  const x = eventItem(id);
  if (!x) { toast("That event is gone."); return; }
  const S = api.state;
  openSheet((p) => {
    p.classList.add("pf-panel", "ev-panel");
    p.append(card(x, false, true));
    if (canRemove(x.by)) {
      const del = h("button", "btn small danger ev-del", x.by === S.me ? "Delete event" : "Take down event"); del.type = "button";
      del.onclick = async () => {
        if (!confirm(x.by === S.me ? "Delete this event?" : `Take down ${api.nameOf({ by: x.by, user: x.user })}'s event for everyone?`)) return;
        del.disabled = true;
        if (await removeEvent(x.id)) { closeSheet(); toast("Event deleted"); renderEvents(); } else { toast("Couldn't delete it. Try again."); del.disabled = false; }
      };
      p.append(del);
    }
    // the comments
    const cs = h("div", "ev-comments");
    cs.append(h("h4", "ev-ch", x.comments.length ? `Comments · ${x.comments.length}` : "Comments"));
    const listEl = h("div", "ev-clist");
    const paintComments = () => {
      const now = eventItem(id) || x;
      listEl.replaceChildren();
      const shownC = now.comments.filter((c) => !api.hidden({ by: c.by }));
      if (!shownC.length) listEl.append(h("p", "status", "No comments yet."));
      for (const c of shownC) {
        const r = h("div", "ev-c");
        const nm = api.nameOf({ by: c.by, user: c.user });
        const av = api.avatarEl(32, "", nm); api.showPicture(av, { by: c.by, user: nm, id: "" });
        av.onclick = () => openProfile({ by: c.by, user: c.user });
        const mid = h("div", "ev-cmid");
        const top = h("div", "ev-ctop"); top.append(api.nameLine(nm, c.by), h("small", "", api.ago(c.at)));
        mid.append(top, h("p", "ev-ctext", c.text));
        if (c.by === S.me || canRemove(now.by)) {
          const d = h("button", "ev-cdel", "Delete"); d.type = "button";
          d.onclick = async () => { if (c.by !== S.me && !confirm(`Delete ${nm}'s comment?`)) return; d.disabled = true; if (await uncomment(id, c.id)) paintComments(); else { toast("Couldn't delete it. Try again."); d.disabled = false; } };
          mid.append(d);
        }
        r.append(av, mid); listEl.append(r);
      }
      cs.querySelector(".ev-ch").textContent = shownC.length ? `Comments · ${shownC.length}` : "Comments";
    };
    paintComments();
    const form = h("form", "ev-cform");
    const inp = h("input", "input"); inp.maxLength = 500; inp.placeholder = "Write a comment"; inp.setAttribute("aria-label", "Write a comment"); inp.enterKeyHint = "send";
    const send = h("button", "btn small primary", "Send"); send.type = "submit";
    form.append(inp, send);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const t = inp.value.trim(); if (!t) return;
      if (!S.name) { toast("Pick a username in Social first"); return; }
      if (offensive(t)) { toast(OFFENSIVE, 3500); return; }
      send.disabled = true;
      if (await comment(id, t)) { inp.value = ""; paintComments(); renderEvents(); } else toast("Couldn't send it. Try again.");
      send.disabled = false;
    };
    cs.append(listEl, form);
    p.append(cs);
    if (toComments) setTimeout(() => { cs.scrollIntoView({ block: "start", behavior: "smooth" }); }, 250);
  });
}
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
async function comment(id, text) {
  const S = api.state, c = { id: rid(), by: S.me, user: S.name, text: text.slice(0, 500), at: Date.now() };
  try {
    const d = await store.change((d) => { const it = d.items.find((y) => y.id === id); if (it && !it.comments.some((y) => y.id === c.id)) it.comments.push(c); },
      (d) => { const it = d.items.find((y) => y.id === id); return !it || it.comments.some((y) => y.id === c.id); });
    const it = d && d.items.find((y) => y.id === id);
    if (!it) { toast("That event is gone."); return false; }
    E.items = d.items;
  } catch { return false; }
  return true;
}
async function uncomment(id, cid) {
  try {
    const d = await store.change((d) => { const it = d.items.find((y) => y.id === id); if (it) it.comments = it.comments.filter((y) => y.id !== cid); },
      (d) => { const it = d.items.find((y) => y.id === id); return !it || !it.comments.some((y) => y.id === cid); });
    if (d) E.items = d.items;
  } catch { return false; }
  return true;
}
async function removeEvent(id) {
  try {
    await api.dc(`/messages/${id}`, { method: "DELETE" }).catch((e) => { if (e.status !== 404) throw e; });
    await store.change((d) => { d.items = d.items.filter((y) => y.id !== id); }, (d) => !d.items.some((y) => y.id === id));
  } catch { return false; }
  E.items = E.items.filter((y) => y.id !== id);
  return true;
}

// ---------------------------------------------------------------------------------------------------- posting one
function postSheet() {
  const S = api.state;
  if (!S.name) { toast("Pick a username first"); return; }
  let photo = null, spot = null;
  openSheet((p) => {
    p.classList.add("ev-postp");
    p.append(h("h3", "", "Post an event"));
    // the picture
    const pic = h("button", "ev-pick"); pic.type = "button";
    const paintPic = () => {
      pic.replaceChildren();
      if (photo) { const im = h("img", ""); im.src = URL.createObjectURL(photo); im.alt = ""; pic.append(im, h("span", "ev-pick-change", "Change picture")); }
      else pic.append(h("b", "", "+"), h("span", "", "Add a picture or flyer"));
    };
    pic.onclick = () => {
      const i = document.createElement("input"); i.type = "file"; i.accept = "image/*";
      i.onchange = async () => { const f = (i.files || [])[0]; if (!f) return; try { photo = await fitJpeg(f, 1600); paintPic(); } catch { toast("Couldn't read that picture"); } };
      i.click();
    };
    paintPic();
    const title = h("input", "input ev-in-title"); title.maxLength = 80; title.placeholder = "Name of the meet"; title.setAttribute("aria-label", "Name of the meet");
    const desc = h("textarea", "input so-compose ev-in-desc"); desc.rows = 4; desc.maxLength = 1500; desc.placeholder = "What's happening: who it's for, what to bring, rules"; desc.setAttribute("aria-label", "Description");
    // where: typed, then found on the map and picked
    const where = h("div", "ev-where");
    const wrow = h("form", "ev-wrow");
    const loc = h("input", "input ev-in-place"); loc.maxLength = 120; loc.placeholder = "Address or place (e.g. 123 Main St, Toledo, OH)"; loc.setAttribute("aria-label", "Address or place"); loc.enterKeyHint = "search";
    const find = h("button", "btn small", "Find"); find.type = "submit";
    wrow.append(loc, find);
    const picks = h("div", "ev-picks");
    const paintSpot = () => {
      picks.replaceChildren();
      if (spot) { const s = h("div", "ev-spot"); s.append(api.icon("i-mappin")); const t = h("span", ""); t.append(h("b", "", spot.town || spot.name), h("small", "", spot.full)); s.append(t); picks.append(s); }
    };
    wrow.onsubmit = async (e) => {
      e.preventDefault();
      const q = loc.value.trim(); if (!q) return;
      spot = null; picks.replaceChildren(h("p", "status", "Looking it up…"));
      try {
        const found = await findPlace(q);
        picks.replaceChildren();
        if (!found.length) { picks.append(h("p", "status", "Couldn't find that. Add the town and state.")); return; }
        if (found.length === 1) { spot = found[0]; paintSpot(); return; }
        picks.append(h("small", "label", "Which one?"));
        for (const f of found) { const b = h("button", "menu-item ev-pickone"); b.type = "button"; b.append(h("span", "", f.full)); b.onclick = () => { spot = f; paintSpot(); }; picks.append(b); }
      } catch (er) { picks.replaceChildren(h("p", "status", er.message || "Couldn't look that up.")); }
    };
    loc.oninput = () => { if (spot) { spot = null; paintSpot(); } };
    where.append(wrow, picks);
    // when
    const date = h("input", "input ev-in-date"); date.type = "date"; date.min = todayStr(); date.setAttribute("aria-label", "Date");
    const start = h("input", "input ev-in-time"); start.type = "time"; start.setAttribute("aria-label", "Start time");
    const end = h("input", "input ev-in-end"); end.type = "time"; end.setAttribute("aria-label", "End time (if it has one)");
    const when = h("div", "ev-when");
    const lab = (t, el) => { const w = h("label", "ev-lab"); w.append(h("span", "label", t), el); return w; };
    when.append(lab("Date", date), lab("Starts", start), lab("Ends", end));
    const err = h("p", "set-err"), go = h("button", "btn primary block ev-go", "Post event"); go.type = "button";
    go.onclick = async () => {
      const miss = !photo ? "Add a picture or flyer." : !title.value.trim() ? "Give it a name." : !spot ? (loc.value.trim() ? "Tap Find, then pick the place." : "Add where it is.") : !DATE.test(date.value) ? "Pick the date." : "";
      if (miss) { err.textContent = miss; return; }
      if (offensive(title.value, desc.value, loc.value)) { err.textContent = OFFENSIVE; return; }
      err.textContent = ""; go.disabled = true;
      try {
        await postEvent({ title: title.value.trim(), desc: desc.value.trim(), place: loc.value.trim(), spot, date: date.value, time: TIME.test(start.value) ? start.value : "", end: TIME.test(end.value) ? end.value : "", photo }, (m) => { go.textContent = m; });
        closeSheet(); toast("Your event is up"); E.mine = false; E.focus = null; E.q = ""; renderEvents();
      } catch (e) { err.textContent = e.message || "Couldn't post it. Try again."; go.disabled = false; go.textContent = "Post event"; }
    };
    p.append(pic, title, desc, h("span", "label", "Where"), where, h("span", "label", "When"), when, err, go);
  });
}
async function postEvent(it, say) {
  const S = api.state;
  say("Uploading the picture…");
  const f = new FormData();
  const lines = [`**${S.name}** posted an event`, `${it.title} · ${dateText(it.date)}${it.time ? " · " + timeText(it.time) : ""}`, it.spot.town || it.place].filter(Boolean);
  f.append("payload_json", JSON.stringify({ content: lines.join("\n").slice(0, 1900), username: `${S.name} · FifTeam`.replace(/discord|clyde/gi, "").slice(0, 80), allowed_mentions: { parse: [] }, attachments: [{ id: 0, filename: "photo0.jpg" }] }));
  f.append("files[0]", it.photo, "photo0.jpg");
  const m = await api.dc("?wait=true", { method: "POST", form: f });
  say("Posting it…");
  const ts = new Date(`${it.date}T${it.time || "12:00"}`).getTime();
  let te = it.end ? new Date(`${it.date}T${it.end}`).getTime() : 0;
  if (te && it.time && te <= ts) te += 864e5;   // (ends after midnight)
  const entry = { id: m.id, by: S.me, user: S.name, title: it.title, desc: it.desc, place: it.place, town: it.spot.town || it.spot.name, lat: Math.round(it.spot.lat * 1e5) / 1e5, lon: Math.round(it.spot.lon * 1e5) / 1e5,
    date: it.date, time: it.time, end: it.end, ts: it.time ? ts : 0, te, at: Date.now(), comments: [] };
  try { await store.change((d) => { if (!d.items.some((y) => y.id === m.id)) d.items.unshift(entry); d.items = d.items.filter((y) => overAt(y) > Date.now() - 30 * 864e5).slice(0, 400); }, (d) => d.items.some((y) => y.id === m.id)); }
  catch { api.dc(`/messages/${m.id}`, { method: "DELETE" }).catch(() => {}); throw new Error("Couldn't post it. Try again."); }
  E.items = [cleanEvents({ items: [entry] }).items[0], ...E.items.filter((y) => y.id !== m.id)];
}

/** Events, at the top of Social (or not). */
export function showEvents(on) {
  const m = $("ev-body");
  if (!m) return;
  m.hidden = !on;
  if (on) {
    $("so-body").hidden = true;
    renderEvents(); loadEvents(20000).then(() => renderEvents(), () => renderEvents());
    const me = here();
    if (!me || !me.place || Date.now() - (me.at || 0) > 86400e3) market.locate().then(() => renderEvents(), () => {});
  } else closeMap();
}
export const eventsOpen = () => { const m = $("ev-body"); return !!m && !m.hidden; };
export const events = { state: E, findPlace, mapsLink, cleanEvents };
