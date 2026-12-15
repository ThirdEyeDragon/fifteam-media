// Someone's page on FifTeam Social (a tap on their picture or name): their picture, username, followers and who they
// follow, their "about me", Follow and Message, and what they've posted, in tabs: their feed (every post, words alone
// too, to scroll through), pictures, videos, rebassed songs, and (if they let others see it) what they've liked. Your own
// page has Change picture, Change username and Edit about me instead, and two more tabs: your private posts (only you see
// them), and what you've liked. Holding one of your own posts down there makes it private, or public again.
import { hubViews } from "./hub.js";
import { toast, openSheet, closeSheet, confirmDialog } from "./ui.js";
import { pickImage } from "./image.js";
import { api } from "./social.js";
import { openChat, talkedWith } from "./dms.js";
import { offensive, OFFENSIVE } from "./filter.js";
import { openReport } from "./report.js";
import { ringed, hasStory, addStory, openStories, loadStories, onStories } from "./stories.js";
import { adminMode, adminBan } from "./admin.js";
import { loadMeta, followersOf, followingOf, aboutOf, setupOf, setFollow, setAbout, votesOf, followState, setFollowRequest, canSee, prefsOf, dmState, requestDm, blocksOf, blocked, setBlock, postNotesOn, setPostNotes } from "./meta.js";

const PHONE = /^[a-z0-9]{6,16}$/;
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const P = { phone: "", user: "", tab: "feed", editing: false, shown: 10, cards: new Map() };
// (a story posted or gone: the ring round their picture brought up to date)
onStories(() => { if (!P.editing) paint(); });

export function openProfile({ by, user }) {
  P.phone = by && PHONE.test(by) ? by : api.findPhone(user);
  P.user = user || ""; P.tab = "feed"; P.editing = false; P.shown = 10; P.cards = new Map();
  openSheet((panel) => { panel.classList.add("pf-panel"); panel.append(h("div", "pf-body")); });
  P.bgShown = "";
  paint();
  // the latest followers and abouts (and the feed, if it hasn't been read yet)
  Promise.all([loadMeta(20000), api.state.loadedAt ? null : api.ensureProfiles()]).then(paint, paint);
  loadStories(30000).then(paint, () => {});
}
const nameNow = () => (P.phone && api.state.profiles[P.phone] && api.state.profiles[P.phone].name) || P.user || "Someone";
function postsOf() {
  const S = api.state, name = nameNow();
  const self = !!P.phone && P.phone === S.me;
  return S.feed.filter((x) => !S.gone.has(x.id) && !api.hidden(x) && (!x.priv || self) && (P.phone ? x.by === P.phone || (!x.by && x.user === name) : x.user === P.user));
}
/** The posts this person has liked (that this phone can see). */
const likedBy = (phone) => api.state.feed.filter((x) => !api.state.gone.has(x.id) && x.likes.includes(phone) && api.visible(x));
// holding a post down (your own page): private or public
function onHold(el, fn) {
  let t = 0, x0 = 0, y0 = 0, held = 0;
  const stop = () => { clearTimeout(t); t = 0; el.classList.remove("holding"); };
  el.addEventListener("pointerdown", (e) => { if (e.button > 0) return; x0 = e.clientX; y0 = e.clientY; el.classList.add("holding"); t = setTimeout(() => { t = 0; el.classList.remove("holding"); held = Date.now(); try { navigator.vibrate && navigator.vibrate(12); } catch {} fn(); }, 480); });
  el.addEventListener("pointermove", (e) => { if (t && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) stop(); });
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) el.addEventListener(ev, stop);
  el.addEventListener("contextmenu", (e) => { e.preventDefault(); if (Date.now() - held > 900) { stop(); held = Date.now(); fn(); } });
  el.addEventListener("click", (e) => { if (Date.now() - held < 900) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}
function privacyMenu(x) {
  const back = { by: P.phone, user: P.user };
  openSheet((p) => {
    p.append(h("h3", "", x.priv ? "Private post" : "Your post"));
    p.append(h("p", "status", x.priv ? "Only you can see this post." : "Everyone can see this post."));
    const b = h("button", "menu-item so-privacy"); b.append(api.icon("i-lock"), h("span", "", x.priv ? "Make public (everyone sees it)" : "Make private (only you see it)"));
    b.onclick = async () => { closeSheet(); await api.setPostPrivate(x, !x.priv); openProfile(back); };
    const s = h("button", "menu-item"); s.append(api.icon("i-social"), h("span", "", "See the post"));
    s.onclick = () => api.showPost(x.id);
    p.append(b, s);
  });
}

/** Their background picture, behind the whole page (dimmed further down, so the words stay readable). */
function paintBackground() {
  const panel = document.querySelector("#sheet.open #sheet-panel.pf-panel");
  if (!panel) return;
  const pr = (P.phone && api.state.profiles[P.phone]) || {}, id = pr.bg && !api.noPicPhones().has(P.phone) ? pr.bg : "";
  if (id === P.bgShown) return;
  P.bgShown = id;
  if (!id) { panel.style.removeProperty("background-image"); panel.classList.remove("has-bg"); return; }
  api.message(id).then((m) => {
    const f = api.fileOf(m, "background.jpg");
    if (!f || P.bgShown !== id || !panel.isConnected) return;
    panel.classList.add("has-bg");
    panel.style.backgroundImage = `linear-gradient(180deg, rgba(12, 10, 34, 0.25) 0, rgba(12, 10, 34, 0.7) 240px, rgba(14, 12, 40, 0.93) 520px), url("${f.url}")`;
  }, () => {});
}
function paint() {
  const box = document.querySelector("#sheet.open #sheet-panel.pf-panel .pf-body");
  if (!box) return;
  const S = api.state, self = !!P.phone && P.phone === S.me, name = nameNow();
  box.replaceChildren();
  paintBackground();
  // who
  const head = h("div", "pf-head");
  // their picture, ringed while they have a story up (tapped, it plays); yours has a + for adding to your story
  const { el: ring, av } = ringed(P.phone, 88, self ? S.avatarUrl : "", name); api.showPicture(av, { by: P.phone, user: name, id: "" });
  const avb = h("button", "pf-avbtn"); avb.type = "button"; avb.append(ring);
  if (self) {
    const plus = h("span", "pf-avplus"); plus.append(api.icon("i-plus")); plus.setAttribute("role", "button"); plus.setAttribute("aria-label", "Add to your story");
    plus.onclick = (e) => { e.stopPropagation(); addStory(); };
    avb.append(plus);
    avb.setAttribute("aria-label", hasStory(S.me) ? "Your story" : "Add to your story");
    avb.onclick = () => (hasStory(S.me) ? openStories([S.me]) : addStory());
  } else if (hasStory(P.phone)) { avb.setAttribute("aria-label", `${name}'s story`); avb.onclick = () => openStories([P.phone]); }
  else { avb.setAttribute("aria-label", name); avb.classList.add("still"); }
  const title = h("h3", "pf-name"); title.append(api.nameLine(name, P.phone));
  head.append(avb, title);
  if (P.phone && prefsOf(P.phone).priv) head.append(h("span", "pf-private", "Private account"));
  if (P.phone) {
    const fol = followersOf(P.phone).filter((x) => !api.hidden({ by: x })), ing = followingOf(P.phone);
    const counts = h("div", "pf-counts");
    const a = h("button", "pf-count"); a.append(h("b", "", String(fol.length)), document.createTextNode(fol.length === 1 ? " follower" : " followers"));
    a.onclick = () => people(`${name}'s followers`, fol);
    const b = h("button", "pf-count"); b.append(h("b", "", String(ing.length)), document.createTextNode(" following"));
    b.onclick = () => people(`${name} follows`, ing);
    counts.append(a, h("span", "pf-dot", "·"), b);
    head.append(counts);
    // the likes they've received on their posts, from other people (not their own; not their comments)
    let likes = 0;
    const from = (l) => l.filter((w) => w !== P.phone).length;
    for (const x of S.feed) {
      if (S.gone.has(x.id)) continue;
      if (x.by === P.phone || (!x.by && x.user === name)) likes += from(x.likes);
    }
    const lk = h("div", "pf-likes"); lk.append(h("b", "", String(likes)), document.createTextNode(likes === 1 ? " like" : " likes"));
    counts.append(lk);
  }
  // about me, and their setup (subs, amps, vehicle, their loudest)
  const about = P.phone ? aboutOf(P.phone) : "", setup = P.phone ? setupOf(P.phone) : null;
  if (self && P.editing) {
    const f = h("form", "pf-aboutform");
    const t = h("textarea", "input"); t.rows = 3; t.maxLength = 160; t.value = about; t.placeholder = "A line or two about you"; t.setAttribute("aria-label", "About me");
    const su = setup || {}, fields = {};
    const grid = h("div", "pf-setupform");
    for (const [k, label, ph] of [["subs", "Subs", "2 × 15″ Skar VXF"], ["amps", "Amps", "Sundown SFB-5000D"], ["vehicle", "Vehicle", "2015 Chevy Tahoe"], ["db", "dB", "148.6"]]) {
      const l = h("label", "pf-sf"); l.append(h("span", "", label));
      const i = h("input", "input"); i.maxLength = k === "db" ? 6 : 60; i.placeholder = ph; i.value = su[k] != null ? String(su[k]) : ""; i.autocomplete = "off";
      if (k === "db") { i.inputMode = "decimal"; }
      fields[k] = i; l.append(i); grid.append(l);
    }
    const row = h("div", "row"), save = h("button", "btn small primary", "Save"), cancel = h("button", "btn small", "Cancel");
    save.type = "submit"; cancel.type = "button"; cancel.onclick = () => { P.editing = false; paint(); };
    row.append(save, cancel); f.append(t, h("span", "label", "My setup"), grid, row);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const words = [t.value, fields.subs.value, fields.amps.value, fields.vehicle.value];
      if (offensive(...words)) { toast(OFFENSIVE, 3500); return; }
      const db = fields.db.value.trim().replace(",", ".");
      if (db && !(+db > 0 && +db < 200)) { toast("dB: a number like 148.6", 3000); return; }
      P.editing = false;
      const job = setAbout(t.value, { subs: fields.subs.value, amps: fields.amps.value, vehicle: fields.vehicle.value, db: db ? +db : 0 });
      paint(); if (!(await job)) toast("Couldn't save that. Try again."); paint();
    };
    head.append(f);
    setTimeout(() => t.focus(), 50);
  } else {
    if (about) head.append(h("p", "pf-about", about));
    else if (self && !setup) head.append(h("p", "pf-about dim", "Nothing about you yet."));
    if (setup) {
      const box = h("div", "pf-setup");
      for (const [k, label] of [["subs", "Subs"], ["amps", "Amps"], ["vehicle", "Vehicle"], ["db", "dB"]]) if (setup[k] != null) { const r = h("div", "pf-srow"); r.append(h("small", "", label), h("b", "", k === "db" ? `${setup.db} dB` : setup[k])); box.append(r); }
      head.append(box);
    }
  }
  // the buttons
  const btns = h("div", "pf-btns");
  if (self) {
    const pic = h("button", "btn small", "Change picture"); pic.onclick = async () => { await api.pickAvatar(); paint(); };
    const nm = h("button", "btn small", "Change username"); nm.onclick = () => api.editName();
    const hasBg = !!((S.profiles[S.me] || {}).bg);
    const bgb = h("button", "btn small", hasBg ? "Change background" : "Add a background");
    bgb.onclick = async () => {
      const f = await pickImage(); if (!f) return;
      bgb.disabled = true; bgb.textContent = "Putting it up…";
      try { if (await api.setBackground(f)) toast("Background set"); } catch { toast("Couldn't set that picture. Try again."); }
      P.bgShown = ""; paint();
    };
    btns.append(bgb);
    if (hasBg) {
      const rm = h("button", "btn small", "Remove background");
      rm.onclick = async () => { rm.disabled = true; try { await api.setBackground(null); toast("Background removed"); } catch { toast("Couldn't remove it. Try again."); } P.bgShown = ""; paint(); };
      btns.append(rm);
    }
    const ab = h("button", "btn small", about || setup ? "Edit about me" : "Add about me"); ab.onclick = () => { P.editing = true; paint(); };
    btns.append(pic, nm, ab);
  } else if (P.phone) {
    // Follow (a private account: a request, until they let you in)
    const st = followState(S.me, P.phone), priv = !!prefsOf(P.phone).priv;
    const fo = h("button", "btn small pf-follow" + (st ? "" : " primary"), st === "following" ? "Following" : st === "requested" ? "Requested" : "Follow");
    fo.setAttribute("aria-pressed", String(!!st));
    fo.onclick = async () => {
      if (!S.name) { toast("Pick a username in Social first"); return; }
      const job = st === "requested" || (!st && priv) ? setFollowRequest(P.phone, !st) : setFollow(P.phone, !st);
      paint();
      if (!(await job)) toast("Couldn't save that. Try again.");
      else if (!st && priv) toast(`Asked ${name}. You'll see their posts once they say yes.`);
      paint();
    };
    // Message (or ask to, or not at all: their choice in Settings)
    const ms = dmState(S.me, P.phone, talkedWith(P.phone));
    const msg = h("button", "btn small pf-msg"); msg.append(api.icon("i-chat"), ms === "ok" ? "Message" : ms === "request" ? "Ask to message" : ms === "requested" ? "Asked to message" : "Not taking messages");
    msg.disabled = ms === "requested" || ms === "off";
    msg.onclick = async () => {
      if (ms === "ok") { openChat(P.phone); return; }
      if (!S.name) { toast("Pick a username in Social first"); return; }
      msg.disabled = true;
      if (await requestDm(P.phone)) toast(`Asked ${name}. You can message them once they say yes.`); else toast("Couldn't send that. Try again.");
      paint();
    };
    // blocking (either way keeps them apart)
    const iBlocked = blocksOf(S.me).includes(P.phone), theyBlocked = !iBlocked && blocked(S.me, P.phone);
    if (theyBlocked) { fo.disabled = true; }
    const bl = h("button", "btn small pf-block" + (iBlocked ? "" : " danger"), iBlocked ? "Unblock" : "Block");
    bl.onclick = async () => {
      if (!iBlocked && !(await confirmDialog(`Block ${name}?`, { text: "You won't see each other's posts or comments, and they can't message you or follow you.", ok: "Block", danger: true }))) return;
      const job = setBlock(P.phone, !iBlocked); paint();
      if (!(await job)) toast("Couldn't save that. Try again.");
      else toast(iBlocked ? `Unblocked ${name}` : `Blocked ${name}`);
      paint(); api.render();
    };
    // reporting them (to the FifTeam team, with what for)
    const rp = h("button", "btn small pf-report", "Report");
    rp.onclick = () => openReport({ who: P.phone, name });
    // (following them: a bell to hear when they post, on to start; tapped, off for them alone)
    let bell = null;
    if (st === "following") {
      const on = postNotesOn(P.phone);
      bell = h("button", "btn small pf-bell" + (on ? " on" : ""));
      bell.append(api.icon("i-bell"));
      bell.setAttribute("aria-pressed", String(on));
      bell.setAttribute("aria-label", on ? `Notifications on for ${name}'s posts: tap to turn off` : `Notifications off for ${name}'s posts: tap to turn on`);
      bell.title = on ? "Notified when they post" : "Not notified when they post";
      if (!on) bell.classList.add("off");
      bell.onclick = async () => {
        const job = setPostNotes(P.phone, !on); paint();
        if (!(await job)) toast("Couldn't save that. Try again.");
        else toast(on ? `You won't be notified when ${name} posts` : `You'll be notified when ${name} posts`, 2200);
        paint();
      };
    }
    // (an admin, in the Android app: ban them)
    let ab = null;
    if (adminMode()) { ab = h("button", "btn small danger adm-act", "Ban"); ab.onclick = () => adminBan(P.phone, name); }
    if (iBlocked) { btns.append(...[bl, rp, ab].filter(Boolean)); head.append(h("p", "pf-about dim", `You've blocked ${name}. They can't see your posts or message you.`)); }
    else btns.append(...[fo, bell, msg, bl, rp, ab].filter(Boolean));
  }
  if (btns.childElementCount) head.append(btns);
  box.append(head);
  // what they've posted (a private account: only for the followers it has let in)
  if (P.phone && blocked(S.me, P.phone)) { box.append(h("p", "status pf-none", "No posts to show.")); return; }
  if (P.phone && !canSee(S.me, P.phone)) {
    const lock = h("div", "pf-locked"); lock.append(h("b", "", "This account is private"), h("p", "status", followState(S.me, P.phone) === "requested" ? "you asked to follow, their posts show once they accept" : "Follow them to ask to see their posts."));
    box.append(lock);
    return;
  }
  const all = postsOf(), posts = all.filter((x) => !x.priv), pics = posts.filter((x) => x.image || (x.media && x.media.includes("i"))), vids = posts.filter((x) => x.video || (x.media && x.media.some((k) => k !== "i"))), songs = posts.filter((x) => x.song || x.playlist);
  const showLikes = self || (P.phone && prefsOf(P.phone).lk);
  const priv = self ? all.filter((x) => x.priv) : [], liked = showLikes && P.phone ? likedBy(P.phone) : [];
  const seg = h("div", "seg pf-seg pf-seg4");
  const tab = (k, label) => { const b = h("button", P.tab === k ? "on" : "", label); b.onclick = () => { P.tab = k; const x = seg.scrollLeft; paint(); const s2 = document.querySelector("#sheet-panel .pf-seg"); if (s2) s2.scrollLeft = x; }; seg.append(b); };
  tab("feed", "Feed"); tab("pics", "Pictures"); tab("vids", "Videos"); tab("songs", "Songs");
  if (self) tab("private", "Private");
  if (showLikes) tab("liked", "Liked");
  box.append(seg);
  const none = (t) => box.append(h("p", "status pf-none", t));
  if (P.tab === "feed") {
    if (!posts.length) { none("No posts yet"); return; }
    const feed = h("div", "pf-feed");
    box.append(feed);
    // (each card kept while the page is open, so nothing reloads when the page is drawn again)
    const more = (from) => {
      for (const x of posts.slice(from, P.shown)) {
        const sig = [x.text, x.edited, x.priv, x.image, x.video, x.media.join()].join("|"), old = P.cards.get(x.id);
        let c = old && old._pfsig === sig ? old : null;
        if (c) api.paintCount(c, x); else { c = api.pageCard(x); c._pfsig = sig; P.cards.set(x.id, c); }
        feed.append(c);
      }
      if (P.shown >= posts.length || !("IntersectionObserver" in window)) return;
      const end = h("div", "pf-end"); feed.append(end);
      new IntersectionObserver((es, ob) => { if (!es.some((e) => e.isIntersecting)) return; ob.disconnect(); end.remove(); if (!feed.isConnected) return; const n = P.shown; P.shown += 10; more(n); }, { root: document.getElementById("sheet-panel"), rootMargin: "900px" }).observe(end);
    };
    more(0);
    feed.addEventListener("click", (e) => { if (e.target.closest(".so-scom, .so-cbtn, .so-more")) comeBack(); }, true);   // (before it opens over the page)
    return;
  }
  if (P.tab === "private" || P.tab === "liked") {
    const list = P.tab === "private" ? priv : liked;
    if (!list.length) { none(P.tab === "private" ? "No private posts" : "No liked posts"); return; }
    const grid = h("div", "pf-list");
    for (const x of list) grid.append(postRow(x, self && P.tab === "private"));
    box.append(grid);
    return;
  }
  if (P.tab === "pics" || P.tab === "vids") {
    const media = P.tab === "pics" ? pics : vids;
    if (!media.length) { none(P.tab === "pics" ? "No pictures yet" : "No videos yet"); return; }
    const grid = h("div", "pf-grid");
    for (const x of media) {
      const many = x.media && x.media.length > 1;
      // (a post with both: its first picture under Pictures, its first video under Videos)
      const at = x.media && x.media.length ? Math.max(0, x.media.findIndex((k) => (P.tab === "pics") === (k === "i"))) : -1;
      const tile = h("button", "pf-tile" + (P.tab === "vids" ? " vid" : "") + (x.music ? " mus" : "") + (many ? " many" : "")); tile.setAttribute("aria-label", x.text ? x.text.slice(0, 60) : x.video ? "A video" : "A picture");
      tile.onclick = () => api.openViewer({ post: x });   // (watched right here, over their page)
      if (self) onHold(tile, () => privacyMenu(x));
      const still = at >= 0 ? (x.media[at] === "i" ? `m${at}.jpg` : `m${at}.poster.jpg`) : x.video ? "poster.jpg" : "picture.jpg";
      api.message(x.id).then((m) => { const f = api.fileOf(m, still); if (f) tile.style.backgroundImage = `url("${f.url}")`; }).catch(() => {});
      const vn = h("span", "pf-views"); vn.dataset.id = x.id; vn.hidden = true; tile.append(vn);
      grid.append(tile);
    }
    box.append(grid);
    showViews(grid);
  } else {
    if (!songs.length) { none("No songs yet"); return; }
    const list = h("div", "pf-songs");
    for (const x of songs) {
      if (x.playlist) {
        const row = h("button", "dm-row pf-plrow"); const cov = h("span", "dm-lph");
        api.message(x.id).then((m) => { const c = api.fileOf(m, "cover.jpg"); if (c) cov.style.backgroundImage = `url("${c.url}")`; }).catch(() => {});
        const t = h("span", "dm-mid"); t.append(h("small", "dm-mktag", "Playlist"), h("b", "", x.playlist.name), h("small", "", `${x.playlist.items.length} songs · ${api.ago(x.at)}`));
        row.append(cov, t); row.onclick = () => api.showPost(x.id);
        list.append(row);
        continue;
      }
      const b = api.songBlock(x);
      api.message(x.id).then((m) => { const c = api.fileOf(m, "cover.jpg"); if (c) b.querySelector(".so-cover").style.backgroundImage = `url("${c.url}")`; }).catch(() => {});
      const v = votesOf(x.id).length;
      const line = h("button", "pf-songline", `${v ? `${v} vote${v === 1 ? "" : "s"} · ` : ""}${x.likes.length ? `${x.likes.length} like${x.likes.length === 1 ? "" : "s"} · ` : ""}${api.ago(x.at)} · see the post`);
      line.onclick = () => api.showPost(x.id);
      const vn = h("span", "pf-vn"); vn.dataset.id = x.id; line.prepend(vn);
      const w = h("div", "pf-song"); w.append(b, line);
      if (self) onHold(line, () => privacyMenu(x));
      list.append(w);
    }
    box.append(list);
    showViews(list);
  }
}
/** Something opened over the page from a post in its feed (its comments, its menu, Send): closing it comes back to the
 * page, where it was. */
function comeBack() {
  const s = document.getElementById("sheet"), p = document.getElementById("sheet-panel");
  if (!p.classList.contains("pf-panel")) return;
  const back = { by: P.phone, user: P.user, tab: P.tab, shown: P.shown, cards: P.cards, top: p.scrollTop, hash: location.hash };
  setTimeout(() => {
    if (!s.classList.contains("open") || p.classList.contains("pf-panel")) return;
    const mo = new MutationObserver(() => {
      if (s.classList.contains("open")) return;
      mo.disconnect();
      if (p.classList.contains("pf-panel") || location.hash !== back.hash) return;
      openProfile({ by: back.by, user: back.user });
      P.tab = back.tab; P.shown = back.shown; P.cards = back.cards; paint();
      p.scrollTop = back.top;
    });
    mo.observe(s, { attributes: true, attributeFilter: ["class"] });
  }, 0);
}
/** How many people have seen each post on the page (from the server; nothing shows if it can't be reached). */
const fmtViews = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace(/\.0$/, "") + "M" : n >= 1e3 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, "") + "k" : String(n));
function showViews(el) {
  const spots = [...el.querySelectorAll("[data-id].pf-views, [data-id].pf-vn")];
  if (!spots.length) return;
  hubViews([...new Set(spots.map((x) => x.dataset.id))]).then((v) => {
    for (const x of spots) {
      const n = +v[x.dataset.id] || 0;
      if (x.classList.contains("pf-views")) { x.replaceChildren(api.icon("i-eye"), document.createTextNode(fmtViews(n))); x.hidden = false; }
      else x.textContent = `${fmtViews(n)} view${n === 1 ? "" : "s"} · `;
    }
  }).catch(() => {});
}
/** A post in a list (private posts, liked posts): its picture, who, its words; a tap shows it, a hold (yours) changes who sees it. */
function postRow(x, mine) {
  const row = h("button", "dm-row pf-row");
  const th = h("span", "dm-lph");
  const still = x.media && x.media.length ? (x.media[0] === "i" ? "m0.jpg" : "m0.poster.jpg") : x.video ? "poster.jpg" : x.image ? "picture.jpg" : x.song || x.playlist ? "cover.jpg" : "";
  if (still) api.message(x.id).then((m) => { const f = api.fileOf(m, still); if (f) th.style.backgroundImage = `url("${f.url}")`; }).catch(() => {});
  const nm = api.nameOf(x);
  const what = x.text || (x.song ? x.song.title : x.playlist ? `Playlist: ${x.playlist.name}` : x.video || (x.media && x.media.some((k) => k !== "i")) ? "A video" : "Pictures");
  const mid = h("span", "dm-mid"); mid.append(h("b", "", mine ? what : nm), h("small", "", `${mine ? "only you · " : what + " · "}${x.likes.length ? `${x.likes.length} like${x.likes.length === 1 ? "" : "s"} · ` : ""}${api.ago(x.at)}`));
  row.append(th, mid);
  row.onclick = () => api.showPost(x.id);
  if (mine) onHold(row, () => privacyMenu(x));
  return row;
}
/** A list of people (followers, or who someone follows): each opens their page. */
function people(title, list) {
  const S = api.state;
  openSheet((panel) => {
    panel.classList.add("dm-panel");
    panel.append(h("h3", "", title));
    const box = h("div", "dm-list"); panel.append(box);
    if (!list.length) { box.append(h("p", "status", "Nobody yet.")); return; }
    for (const ph of list) {
      const nm = (S.profiles[ph] && S.profiles[ph].name) || "Someone";
      const row = h("button", "dm-row");
      const av = api.avatarEl(42, "", nm); api.showPicture(av, { by: ph, user: nm, id: "" });
      const mid = h("span", "dm-mid"); mid.append(h("b", "", nm));
      row.append(av, mid);
      row.onclick = () => openProfile({ by: ph, user: nm });
      box.append(row);
    }
  });
}

/** Your post (from a like or a share of it): your page, open on its tab, the post shown (a picture or video, full
 * screen over the page; a song, picked out in the list). */
export function openPostOnProfile(p) {
  openProfile({ by: p.by, user: p.user });
  const media = !!(p.image || p.video || (p.media && p.media.length));
  const pic = p.image || (p.media && p.media[0] === "i");
  P.tab = media ? (pic ? "pics" : "vids") : "songs";
  paint();
  setTimeout(() => {
    if (media) { api.openViewer({ post: p }); return; }
    const el = document.querySelector(`#sheet-panel .pf-vn[data-id="${p.id}"]`), w = el && el.closest(".pf-song");
    if (w) { w.scrollIntoView({ block: "center" }); w.classList.add("pf-flash"); }
  }, 450);
}
