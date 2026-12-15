// Stories: a picture (text on it where you put it, storyedit.js) up for 24 hours, then gone. Posted from your own page (a tap on your picture,
// the + on it), seen in the row at the top of the feed and on people's pages (a ring round their picture while they
// have one up; dimmed once you've seen it all). Tapped, they play full screen: five seconds each, a bar a story along
// the top; a tap on the right goes on, on the left goes back, holding pauses, a swipe down closes.
//   Kept like Events: each story's picture on its own message, the list in a store of its own (social/config.json
// "stories"). Anything over a day old isn't shown, and the FifTeam server takes it down (out of the list, its picture
// deleted) every half hour; the list keeps it until then, so its picture is never left behind.
import { toast, confirmDialog } from "./ui.js";
import { hubAdmin } from "./hub.js";
import { api } from "./social.js";
import { jsonStore, canSee, blocked } from "./meta.js";
import { fitJpeg } from "./image.js";
import { openComposer } from "./storyedit.js";
import { isTeam } from "./ban.js";

export const STORY_MS = 24 * 3600e3;
const SHOW_MS = 5000, PHONE = /^[a-z0-9]{6,16}$/, ID = /^\d{5,25}$/;
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export function cleanStories(d) {
  const out = { v: 1, items: [] }, cut = Date.now() - 2 * STORY_MS, soon = Date.now() + 10 * 60e3;
  for (const x of (d && Array.isArray(d.items) ? d.items : []).slice(0, 3000)) {
    if (!x || !ID.test(x.id) || !PHONE.test(x.by)) continue;
    const at = +x.at || 0;
    if (at <= cut || at > soon) continue;
    out.items.push({ id: x.id, by: x.by, user: typeof x.user === "string" ? x.user.slice(0, 24) || "someone" : "someone", at, cap: typeof x.cap === "string" ? x.cap.slice(0, 120) : "" });
  }
  return out;
}
const store = jsonStore("stories", "stories.json", "FifTeam Stories", cleanStories, true);   // (low: never ahead of the feed or messages)
const ST = { items: [], at: 0, loading: null, fns: new Set(), seen: new Set(), mine: new Map(), removed: new Set() };
try { const c = JSON.parse(localStorage.getItem("fifteam-stories") || "null"); if (c && Array.isArray(c.items)) ST.items = cleanStories(c).items; } catch {}
try { ST.seen = new Set(JSON.parse(localStorage.getItem("fifteam-stories-seen") || "[]")); } catch {}
const keepCache = () => { try { localStorage.setItem("fifteam-stories", JSON.stringify({ items: ST.items })); } catch {} };
const changed = () => { keepCache(); for (const f of ST.fns) { try { f(); } catch {} } };
/** Told whenever the stories change (read fresh, posted, deleted). */
export const onStories = (fn) => { ST.fns.add(fn); return () => ST.fns.delete(fn); };

export async function loadStories(maxAge = 0) {
  if (ST.loading) return ST.loading;
  if (ST.at && Date.now() - ST.at < maxAge) return ST.items;
  ST.loading = (async () => {
    try {
      const d = await store.read(), sig = (l) => l.map((x) => x.id).join(",");
      // (a read that began before this phone posted or deleted one doesn't undo it: what it did here stands a while)
      const soon = Date.now() - 120e3;
      for (const [id, x] of ST.mine) if (x.at < soon) ST.mine.delete(id);
      const items = d.items.filter((x) => !ST.removed.has(x.id));
      for (const x of ST.mine.values()) if (!items.some((y) => y.id === x.id)) items.push(x);
      const was = sig(ST.items); ST.items = items; ST.at = Date.now();
      if (sig(ST.items) !== was) changed(); else keepCache();
      return ST.items;
    } finally { ST.loading = null; }
  })();
  return ST.loading;
}

// ---------------------------------------------------------------------------------------------------- who has one
const live = () => {
  const S = api.state, cut = Date.now() - STORY_MS;
  return ST.items.filter((x) => x.at > cut && !S.gone.has(x.id) && !api.hidden({ by: x.by }) && (x.by === S.me || (canSee(S.me, x.by) && !blocked(S.me, x.by))));
};
/** Someone's stories, oldest first. */
export const storiesOf = (phone) => live().filter((x) => x.by === phone).sort((a, b) => a.at - b.at);
export const hasStory = (phone) => !!phone && live().some((x) => x.by === phone);
/** Whether there's one of theirs this phone hasn't watched. */
export const unseen = (phone) => storiesOf(phone).some((x) => !ST.seen.has(x.id));
const markSeen = (id) => {
  if (ST.seen.has(id)) return;
  ST.seen.add(id);
  // (only the ones still up are worth remembering)
  const up = new Set(ST.items.map((x) => x.id));
  try { localStorage.setItem("fifteam-stories-seen", JSON.stringify([...ST.seen].filter((x) => up.has(x)).slice(-800))); } catch {}
};
/** Everyone with a story up, in the order the row shows them: yours first, then the ones not yet watched (newest
 * first), then the rest. */
export function people() {
  const me = api.state.me, by = new Map();
  for (const x of live()) { const o = by.get(x.by); if (!o || x.at > o.at) by.set(x.by, { by: x.by, user: x.user, at: x.at }); }
  const list = [...by.values()].filter((x) => x.by !== me);
  list.sort((a, b) => (unseen(b.by) - unseen(a.by)) || b.at - a.at);
  return list;
}
/** A picture with its story ring: { el, av } (the ring shows while they have one up; dimmed once watched). */
export function ringed(phone, size, url, name) {
  const el = h("span", "st-ring"), av = api.avatarEl(size, url, name);
  el.append(av); paintRing(el, phone);
  return { el, av };
}
export function paintRing(el, phone) {
  el.classList.toggle("on", hasStory(phone));
  el.classList.toggle("seen", hasStory(phone) && !unseen(phone) && phone !== api.state.me);
}

// ---------------------------------------------------------------------------------------------------- the row on the feed
export function storyTray() {
  const S = api.state, row = h("div", "st-tray"); row.setAttribute("aria-label", "Stories");
  const bubble = (phone, name, url, label, fn, plus) => {
    const b = h("button", "st-bub"); b.type = "button";
    const { el, av } = ringed(phone, 64, url, name);
    if (!url) api.showPicture(av, { by: phone, user: name, id: "" });
    if (plus) { const p = h("span", "st-plus"); p.append(api.icon("i-plus")); el.append(p); }
    b.append(el, h("span", "st-who", label)); b.onclick = fn;
    b.setAttribute("aria-label", plus && !hasStory(phone) ? "Add to your story" : `${name}'s story`);
    row.append(b);
    return b;
  };
  if (S.name) bubble(S.me, S.name, S.avatarUrl, "Your story", () => (hasStory(S.me) ? openStories([S.me, ...people().map((x) => x.by)], 0) : addStory()), true);
  const list = people();
  list.forEach((x, i) => bubble(x.by, (S.profiles[x.by] && S.profiles[x.by].name) || x.user, "", (S.profiles[x.by] && S.profiles[x.by].name) || x.user, () => openStories(list.map((y) => y.by), i)));
  return row;
}
/** What the row shows, as a string (it's drawn again only when this changes). */
export const traySig = () => [api.state.name, api.state.avatarUrl ? api.state.avatarUrl.length : 0, ...live().map((x) => x.id + (ST.seen.has(x.id) ? "s" : ""))].join("|");

// ---------------------------------------------------------------------------------------------------- watching
const V = { el: null, list: [], pi: 0, si: 0, t0: 0, held: 0, paused: false, asking: false, raf: 0, urls: new Map() };
/** Watch the stories of these people, starting with the i-th. */
export function openStories(phones, i = 0) {
  phones = phones.filter((p) => hasStory(p));
  if (!phones.length) return;
  closeViewer();
  V.list = phones; V.pi = Math.max(0, Math.min(phones.length - 1, i)); V.si = 0;
  // (start at the first one not yet watched)
  const first = storiesOf(V.list[V.pi]).findIndex((x) => !ST.seen.has(x.id));
  if (first > 0) V.si = first;
  const el = h("div", "st-view"); el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Story");
  V.el = el; document.body.append(el);
  document.addEventListener("keydown", onKey);
  requestAnimationFrame(() => el.classList.add("open"));
  show();
}
function closeViewer() {
  cancelAnimationFrame(V.raf); V.raf = 0;
  document.removeEventListener("keydown", onKey);
  if (V.el) { const el = V.el; el.classList.remove("open"); setTimeout(() => el.remove(), 200); }
  V.el = null;
}
const onKey = (e) => { if (e.key === "Escape") closeViewer(); else if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1); };
const cur = () => storiesOf(V.list[V.pi])[V.si];
function urlOf(x) {
  if (!V.urls.has(x.id)) V.urls.set(x.id, api.message(x.id).then((m) => { const f = api.fileOf(m, "story.jpg"); if (!f) throw new Error("gone"); return f.url; }));
  return V.urls.get(x.id);
}
function show() {
  const el = V.el; if (!el) return;
  const mine = storiesOf(V.list[V.pi]), x = mine[V.si];
  if (!x) { closeViewer(); return; }
  const S = api.state, name = (S.profiles[x.by] && S.profiles[x.by].name) || x.user;
  el.replaceChildren();
  const blur = h("div", "st-blur"), img = h("img", "st-img"); img.alt = x.cap || `${name}'s story`; img.draggable = false;
  const bars = h("div", "st-bars");
  mine.forEach((y, i) => { const b = h("span", "st-bar"); const f = h("i", ""); f.style.width = i < V.si ? "100%" : "0%"; b.append(f); bars.append(b); });
  const head = h("div", "st-head");
  const av = api.avatarEl(34, x.by === S.me ? S.avatarUrl : "", name); if (x.by !== S.me) api.showPicture(av, { by: x.by, user: name, id: "" });
  const who = h("button", "st-name"); who.type = "button"; who.append(av, h("b", "", name), h("small", "", api.ago(x.at)));
  who.onclick = () => { closeViewer(); import("./profile.js").then((m) => m.openProfile({ by: x.by, user: name })); };
  head.append(who);
  // (deleting: only whoever posted it; an admin (or the developer) can take someone else's down, which the server checks
  // and logs in #admin-log. The server refuses anyone else, whatever their app does.)
  const own = x.by === S.me;
  if (own || isTeam(S.me)) {
    const del = h("button", "st-btn st-del"); del.type = "button"; del.setAttribute("aria-label", own ? "Delete story" : "Take down story"); del.append(api.icon("i-trash"));
    del.onclick = async (e) => {
      e.stopPropagation();
      // (held still while it asks: picked up where it was if not)
      V.asking = true; cancelAnimationFrame(V.raf); if (!V.paused) V.held = performance.now() - V.t0;
      const sure = await confirmDialog(own ? "Delete this story?" : `Take down ${name}'s story?`, { text: own ? "" : "It's removed for everyone, and shows in the admin log.", ok: own ? "Delete" : "Take down", danger: true });
      V.asking = false;
      if (!sure) { if (V.el === el && cur() === x && !V.paused) { V.t0 = performance.now() - V.held; tick(); } return; }
      // (gone from here at once, the viewer moving on; the deleting finishes behind it, and it comes back if that fails)
      const done = own ? removeStory(x) : takeDownStory(x);
      if (V.el !== el) { const r = await done; toast(r === true ? (own ? "Story deleted" : "Story taken down") : r || "Couldn't delete it. Try again."); return; }
      if (!storiesOf(V.list[V.pi]).length) { V.list.splice(V.pi, 1); V.si = 0; if (V.pi >= V.list.length) closeViewer(); else show(); }
      else { V.si = Math.min(V.si, storiesOf(V.list[V.pi]).length - 1); show(); }
      const r = await done;
      toast(r === true ? (own ? "Story deleted" : "Story taken down") : r || "Couldn't delete it. Try again.");
    };
    head.append(del);
  }
  const close = h("button", "st-btn st-close"); close.type = "button"; close.setAttribute("aria-label", "Close"); close.append(api.icon("i-close"));
  close.onclick = (e) => { e.stopPropagation(); closeViewer(); };
  head.append(close);
  el.append(blur, img, bars, head);
  if (x.cap) el.append(h("p", "st-cap", x.cap));
  if (x.by === S.me && V.si === mine.length - 1) {
    const add = h("button", "st-add"); add.type = "button"; add.append(api.icon("i-plus"), "Add to story");
    add.onclick = (e) => { e.stopPropagation(); closeViewer(); addStory(); };
    el.append(add);
  }
  // the picture: shown once it's in; the timer starts then
  V.paused = true; V.held = 0;
  urlOf(x).then((u) => {
    if (V.el !== el || cur() !== x) return;
    img.onload = () => { if (V.el !== el || cur() !== x) return; el.classList.add("ready"); markSeen(x.id); V.paused = false; V.t0 = performance.now(); tick(); };
    img.src = u; blur.style.backgroundImage = `url("${u}")`;
    // (and the next one, ready)
    const nx = mine[V.si + 1] || (V.list[V.pi + 1] && storiesOf(V.list[V.pi + 1])[0]);
    if (nx) urlOf(nx).then((n) => { const p = new Image(); p.src = n; }, () => {});
  }, (e) => { if (e && e.status === 404) api.state.gone.add(x.id); if (V.el === el) step(1); });
  // taps: right side on, left side back; holding pauses; a swipe down closes
  let down = null;
  el.onpointerdown = (e) => {
    if (e.target.closest("button")) return;
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (!V.paused) { V.paused = true; V.held = performance.now() - V.t0; cancelAnimationFrame(V.raf); }
    el.classList.add("held");
  };
  el.onpointerup = (e) => {
    if (!down) return;
    el.classList.remove("held");
    const d = down; down = null;
    const dy = e.clientY - d.y, long = performance.now() - d.t > 280;
    if (dy > 90) { closeViewer(); return; }
    if (long) { V.paused = false; V.t0 = performance.now() - V.held; tick(); return; }
    step(e.clientX > innerWidth * 0.33 ? 1 : -1);
  };
  el.onpointercancel = () => { down = null; el.classList.remove("held"); V.paused = false; V.t0 = performance.now() - V.held; tick(); };
}
function tick() {
  cancelAnimationFrame(V.raf);
  if (!V.el || V.paused || V.asking) return;
  const f = V.el.querySelectorAll(".st-bar i")[V.si], k = Math.min(1, (performance.now() - V.t0) / SHOW_MS);
  if (f) f.style.width = (k * 100).toFixed(2) + "%";
  if (k >= 1) { step(1); return; }
  V.raf = requestAnimationFrame(tick);
}
function step(d) {
  const n = storiesOf(V.list[V.pi]).length;
  if (d > 0) { if (V.si + 1 < n) V.si++; else if (V.pi + 1 < V.list.length) { V.pi++; V.si = 0; } else { closeViewer(); changed(); return; } }
  else { if (V.si > 0) V.si--; else if (V.pi > 0) { V.pi--; V.si = Math.max(0, storiesOf(V.list[V.pi]).length - 1); } else V.si = 0; }
  show(); changed();
}

// ---------------------------------------------------------------------------------------------------- posting one
/** Pick a picture, put text on it if you like, share it: up for 24 hours. */
export function addStory() {
  const S = api.state;
  if (!S.name) { toast("Pick a username first"); return; }
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
  inp.onchange = async () => {
    const f = (inp.files || [])[0]; if (!f) return;
    let photo;
    try { photo = await fitJpeg(f, 1440); } catch { toast("Couldn't read that picture"); return; }
    // (text goes on the picture itself, placed where you want it; no line under it)
    openComposer(photo, (pic) => postStory(pic, ""));
  };
  inp.click();
}
async function postStory(photo, cap) {
  const S = api.state, f = new FormData();
  f.append("payload_json", JSON.stringify({ content: `**${S.name}** added to their story`, username: `${S.name} · FifTeam`.replace(/discord|clyde/gi, "").slice(0, 80), allowed_mentions: { parse: [] }, attachments: [{ id: 0, filename: "story.jpg" }] }));
  f.append("files[0]", photo, "story.jpg");
  const m = await api.dc("?wait=true", { method: "POST", form: f });
  const entry = { id: m.id, by: S.me, user: S.name, at: Date.now(), cap };
  try { await store.change((d) => { if (!d.items.some((y) => y.id === m.id)) d.items.push(entry); }, (d) => d.items.some((y) => y.id === m.id)); }
  catch { api.dc(`/messages/${m.id}`, { method: "DELETE" }).catch(() => {}); throw new Error("Couldn't share it. Try again."); }
  const kept = cleanStories({ items: [entry] }).items[0];
  ST.items = [...ST.items.filter((y) => y.id !== m.id), kept]; ST.mine.set(m.id, kept);
  markSeen(m.id);
  changed();
}
async function removeStory(x) {
  const id = x.id, was = ST.mine.get(id);
  ST.items = ST.items.filter((y) => y.id !== id); ST.removed.add(id); ST.mine.delete(id);
  changed();
  try {
    await api.dc(`/messages/${id}`, { method: "DELETE" }).catch((e) => { if (e.status !== 404) throw e; });
    await store.change((d) => { d.items = d.items.filter((y) => y.id !== id); }, (d) => !d.items.some((y) => y.id === id));
  } catch {
    // (not deleted: back where it was)
    ST.removed.delete(id); if (was) ST.mine.set(id, was);
    if (!ST.items.some((y) => y.id === id)) ST.items = [...ST.items, x];
    changed();
    return false;
  }
  return true;
}
/** Someone else's story, taken down by an admin: through the server, which checks they're an admin and logs it in
 * #admin-log. true, or what went wrong. */
async function takeDownStory(x) {
  const id = x.id;
  ST.items = ST.items.filter((y) => y.id !== id); ST.removed.add(id);
  changed();
  try { await hubAdmin("delete-story", { id }); return true; }
  catch (e) {
    // (not taken down: back where it was)
    ST.removed.delete(id);
    if (!ST.items.some((y) => y.id === id)) ST.items = [...ST.items, x];
    changed();
    return (e && e.message) || "Couldn't take it down. Try again.";
  }
}
export const stories = { state: ST, cleanStories, storiesOf, hasStory, people };
