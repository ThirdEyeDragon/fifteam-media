// Settings (the menu button, top right): your account, privacy, notifications, radio mode, live lyrics, songs on every device,
// Premium and Supporter, donating, the rules, and signing out.
import { $, toast, closeSheet, openSheet } from "./ui.js";
import { demo } from "./demo.js";
import { APP_VERSION } from "./app.js";
import { canNotify, notifyWanted, setNotify } from "./dms.js";
import { isIOS } from "./export.js";
import { account, signOut } from "./account.js";
import { loadMeta, prefsOf, setPrefs, blocksOf, setBlock } from "./meta.js";
import { api } from "./social.js";
import { actWanted, setActWanted, syncPush, canPush } from "./push.js";
import { premiumNow, supporterNow, leftThisHour, downloadsLeft, openPremium, openSupporter, openRequests, openCoffee, LIMIT, LIMIT_HOURS, DL_LIMIT, PRICE, SUP_PRICE, SUP_UPGRADE, FEATURES } from "./premium.js";
import { openTerms } from "./legal.js";
import { radioEnabled, setRadio, askMotion } from "./radio.js";
import { lyricsOn, setLyrics, lyricsReady, lyricsStatus, DOWNLOAD_MB } from "./lyrics.js";
import { adminMode } from "./android.js";

// (the app lock is gone: anything it left on a phone is cleared, so nobody stays locked out)
for (const k of ["fifteam-lock", "fifteam-locked", "fifteam-autolock", "fifteam-lock-wait", "fifteam-lock-fails"]) { try { localStorage.removeItem(k); } catch {} }

// ---------------------------------------------------------------------------------------------------- the sheet
// One list, grouped (your account; the app; Premium; more), each row opening a page of its own that slides in over
// it, with a back arrow (the way the social apps lay theirs out). Switches that are one tap stay on the list itself.

function el(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
/** A row on the list: an icon, its name, what it's set to now, and an arrow (go) or a switch (id). */
const row = (ic, name, { go = "", id = "", value = "", sub = "", sw = "" } = {}) => sw
  ? `<label class="set-row switch"${id ? ` id="${id}"` : ""}><span class="set-ic"><svg><use href="#${ic}"/></svg></span><span class="set-rt"><span class="txt">${name}</span>${sub ? `<small>${sub}</small>` : ""}</span><input type="checkbox" id="${sw}"></label>`
  : `<button class="set-row" type="button"${go ? ` data-go="${go}"` : ""}${id ? ` id="${id}"` : ""}><span class="set-ic"><svg><use href="#${ic}"/></svg></span><span class="set-rt"><span class="txt">${name}</span>${sub ? `<small>${sub}</small>` : ""}</span><span class="set-val">${value}</span><svg class="set-chev"><use href="#i-chev"/></svg></button>`;
const page = (k, title) => el(`<div class="set-page" data-p="${k}"><div class="set-bar"><button class="set-back" type="button" aria-label="Back"><svg><use href="#i-back"/></svg></button><h3>${title}</h3><span></span></div><div class="set-pbody"></div></div>`);

export function openSettings() {
  openSheet((p) => {
    p.classList.add("set-panel");
    const app = el('<div class="set-app"></div>');
    const main = el('<div class="set-page on" data-p="main"><div class="set-bar"><span></span><h3>Settings</h3><span></span></div><div class="set-pbody"></div></div>');
    const mb = main.querySelector(".set-pbody");
    app.append(main); p.append(app);
    const pages = {};
    const go = (k) => { const pg = pages[k]; if (!pg) return; app.querySelectorAll(".set-page").forEach((x) => x.classList.toggle("on", x === pg)); main.classList.add("under"); p.scrollTop = 0; app.scrollTop = 0; };
    const back = () => { app.querySelectorAll(".set-page").forEach((x) => x.classList.toggle("on", x === main)); main.classList.remove("under"); paintMain(); };
    const addPage = (k, title) => { const pg = page(k, title); pg.querySelector(".set-back").onclick = back; pages[k] = pg; app.append(pg); return pg.querySelector(".set-pbody"); };

    // you: your picture and name (your page)
    const S = api.state, acc = account();
    const me = el(`<button class="set-me" type="button"><span class="set-meav"></span><span class="set-rt"><b></b><small></small></span><svg class="set-chev"><use href="#i-chev"/></svg></button>`);
    me.querySelector(".set-meav").append(api.avatarEl(52, S.avatarUrl, S.name || "?"));
    me.querySelector("b").textContent = S.name || "Pick a username";
    me.querySelector("small").textContent = S.name ? "Your profile" : "Then post, follow and message";
    me.onclick = () => { closeSheet(); if (S.name) import("./profile.js").then((m) => m.openProfile({ by: S.me, user: S.name })); else api.editName(); };
    mb.append(me);

    // your account
    const g1 = el(`<div class="set-group"><span class="set-gt">Your account</span>${row("i-key", "Account", { go: "account", value: acc ? "Signed in" : "Not signed in" })}${row("i-lock", "Privacy", { go: "privacy", value: '<span id="set-pv-val"></span>' })}${row("i-bell", "Notifications", { go: "notes", value: '<span class="pill" id="set-nt-pill"></span>' })}</div>`);
    mb.append(g1);
    // the app
    const g2 = el(`<div class="set-group"><span class="set-gt">The app</span>${row("i-disc", "Radio mode", { sw: "set-radio", sub: "Turns on when you flip the phone sideways" })}${row("i-lyrics", "Live lyrics", { sw: "set-lyrics", sub: '<span id="set-lyrics-why"></span>' })}${row("i-lib", "Songs on all my devices", { sw: "set-cloud", sub: '<span id="set-cloud-why"></span>' })}</div>`);
    mb.append(g2);
    // Premium
    const g3 = el(`<div class="set-group"><span class="set-gt">Premium</span>${row("i-spark", "Premium", { go: "premium", value: `<span class="pill ${premiumNow() ? "on" : ""}">${supporterNow() ? "Supporter" : premiumNow() ? "Unlocked" : `$${PRICE} once`}</span>` })}${row("i-heart", "Supporter", { go: "supporter", value: `<span class="pill ${supporterNow() ? "on" : ""}">${supporterNow() ? "Yours" : premiumNow() ? `$${SUP_UPGRADE} upgrade` : `$${SUP_PRICE} once`}</span>` })}${row("i-cup", "Donate", { id: "set-coffee" })}</div>`);
    mb.append(g3);
    // more
    const g4 = el(`<div class="set-group"><span class="set-gt">More</span>${adminMode() ? row("i-eye", "Overview", { id: "set-overview" }) : ""}${row("i-info", "Rules and legal", { id: "set-terms" })}</div>`);
    mb.append(g4);
    const out = el('<button class="set-out" type="button" id="set-signout">Sign out</button>');
    mb.append(out, el(`<p class="set-foot">FifTeam Media ${APP_VERSION}</p>`));
    mb.querySelectorAll(".set-row[data-go]").forEach((b) => (b.onclick = () => go(b.dataset.go)));
    out.onclick = () => { if (confirm("Sign out of FifTeam Media on this phone? You'll need your email and password to sign in again.")) signOut(); };
    out.hidden = !acc;
    const ov = mb.querySelector("#set-overview"); if (ov) ov.onclick = () => import("./admin.js").then((m) => m.openOverview());
    mb.querySelector("#set-coffee").onclick = openCoffee;
    mb.querySelector("#set-terms").onclick = openTerms;

    // ---- Account: who this phone is signed in as, your username and picture
    const ab = addPage("account", "Account");
    const accSec = el(`<div class="set-group" id="set-account"><div class="set-info"><span class="set-ic"><svg><use href="#i-key"/></svg></span><span class="set-rt"><span class="txt">Email</span><small class="set-email"></small></span></div>${row("i-user", "Username", { id: "set-name", value: esc(S.name || "None yet") })}${row("i-image", "Profile picture", { id: "set-pic" })}</div>`);
    accSec.querySelector(".set-email").textContent = acc ? `Signed in as ${acc.email}` : "Not signed in";
    accSec.querySelector("#set-name").onclick = () => api.editName();
    accSec.querySelector("#set-pic").onclick = async () => { await api.pickAvatar(); };
    ab.append(accSec);

    // ---- Privacy: who can message you, private account, your likes, who you've blocked
    const pb = addPage("privacy", "Privacy");
    const pvSec = el(`<div class="set-pv">
      <div class="set-group"><span class="set-gt">Who can message you</span>
        <div class="seg" id="set-dm" role="radiogroup"><button data-v="all">Everyone</button><button data-v="req">Requests</button><button data-v="off">Nobody</button></div>
        <span class="status" id="set-dm-why"></span></div>
      <div class="set-group">${row("i-lock", "Private account", { sw: "set-priv", sub: "Only followers you approve see your posts" })}<span class="status" id="set-priv-why"></span>${row("i-heart", "Show posts I've liked", { sw: "set-lk", sub: "A Likes tab on your page" })}<span class="status" id="set-lk-why"></span></div>
      <div class="set-group" id="set-blocked"></div>
    </div>`);
    pb.append(pvSec);
    const paintPv = () => {
      if (!$("set-dm-why")) return;   // (Settings closed meanwhile)
      const meP = api.state.me, pr = prefsOf(meP);
      pvSec.querySelectorAll("#set-dm button").forEach((b) => { b.classList.toggle("on", b.dataset.v === pr.dm); b.setAttribute("aria-checked", String(b.dataset.v === pr.dm)); });
      $("set-dm-why").textContent = pr.dm === "all" ? "" : pr.dm === "req" ? "People have to ask first" : "Nobody can message you";
      $("set-priv").checked = !!pr.priv;
      $("set-lk").checked = !!pr.lk;
      $("set-lk-why").textContent = ""; $("set-priv-why").textContent = "";
      const v = $("set-pv-val"); if (v) v.textContent = pr.priv ? "Private" : pr.dm === "off" ? "No messages" : pr.dm === "req" ? "Requests" : "Public";
      // the people this phone has blocked: unblock from here (or from their page)
      const bx = $("set-blocked"); bx.replaceChildren();
      const bl = blocksOf(meP);
      bx.hidden = !bl.length;
      if (bl.length) {
        const lab = document.createElement("span"); lab.className = "set-gt"; lab.textContent = "Blocked"; bx.append(lab);
        for (const ph of bl) {
          const r = document.createElement("div"); r.className = "set-blockrow";
          const nm = document.createElement("span"); nm.textContent = (api.state.profiles[ph] && api.state.profiles[ph].name) || "Someone";
          const un = document.createElement("button"); un.className = "btn small"; un.textContent = "Unblock";
          un.onclick = async () => { un.disabled = true; if (!(await setBlock(ph, false))) toast("Couldn't save that. Try again."); paintPv(); api.render(); };
          r.append(api.avatarEl(36, "", nm.textContent), nm, un); bx.append(r);
        }
      }
    };
    loadMeta(15000).then(paintPv, () => {});
    const savePv = async (next) => {
      if (!api.state.name) { toast("Pick a username in Social first"); paintPv(); return; }
      const job = setPrefs(next); paintPv();
      if (!(await job)) toast("Couldn't save that. Are you online?");
      paintPv();
      api.render();
    };
    pvSec.querySelector("#set-dm").onclick = (e) => { const b = e.target.closest("button"); if (b && b.dataset.v !== prefsOf(api.state.me).dm) savePv({ dm: b.dataset.v }); };
    pvSec.querySelector("#set-priv").onchange = (e) => savePv({ priv: e.target.checked });
    pvSec.querySelector("#set-lk").onchange = (e) => savePv({ lk: e.target.checked });

    // ---- Notifications
    const nb = addPage("notes", "Notifications");
    const ntSec = el(`<div class="set-group">${row("i-chat", "New messages", { sw: "set-nt" })}${row("i-heart", "Likes, comments and follows", { sw: "set-act" })}<span class="status" id="set-nt-why"></span></div>`);
    nb.append(ntSec);
    const paintNt = () => {
      const perm = canNotify() ? Notification.permission : "none", on = notifyWanted() && perm === "granted";
      $("set-nt").checked = on;
      $("set-act").checked = actWanted() && perm === "granted";
      const pill = $("set-nt-pill"); pill.textContent = on ? "On" : "Off"; pill.classList.toggle("on", on);
      $("set-nt-why").textContent = perm === "none"
        ? (isIOS() ? "Add the app to your home screen first (Share, Add to Home Screen)" : "This browser can't do notifications")
        : perm === "denied" ? "Notifications are blocked. Turn them on in your phone's settings." : "";
    };
    $("set-nt").onchange = async (e) => {
      if (!e.target.checked) { setNotify(false); paintNt(); return; }
      if (!canNotify()) { paintNt(); return; }
      let perm = Notification.permission;
      if (perm === "default") { try { perm = await Notification.requestPermission(); } catch { perm = "denied"; } }
      setNotify(perm === "granted");
      paintNt();
      syncPush(true);
      if (perm === "granted") toast("Message notifications on");
    };
    $("set-act").onchange = async (e) => {
      if (!e.target.checked) { setActWanted(false); paintNt(); syncPush(true); return; }
      if (!canNotify()) { paintNt(); return; }
      let perm = Notification.permission;
      if (perm === "default") { try { perm = await Notification.requestPermission(); } catch { perm = "denied"; } }
      setActWanted(perm === "granted");
      paintNt(); syncPush(true);
    };

    // ---- Premium: what it unlocks, and (free) what's left
    const prb = addPage("premium", "Premium");
    const pmSec = el(`<div class="set-group" id="set-premium"><div class="set-hero"><span class="set-heroic"><svg><use href="#i-spark"/></svg></span><b>${premiumNow() ? (supporterNow() ? "You're a Supporter" : "Premium is on") : "Premium"}</b><small></small></div><ul class="pm-feats pm-mini"></ul></div>`);
    const fl = pmSec.querySelector(".pm-feats");
    for (const [i, t] of FEATURES) { const li = el(`<li><span class="pm-fi"><svg><use href="#${i}"/></svg></span><span><b></b></span></li>`); li.querySelector("b").textContent = t; fl.append(li); }
    pmSec.querySelector(".set-hero small").textContent = premiumNow() ? "Everything below is yours" : `$${PRICE} once. ${leftThisHour()} of ${LIMIT} rebasses left (every ${LIMIT_HOURS} hours), ${downloadsLeft()} of ${DL_LIMIT} downloads this hour`;
    if (!premiumNow()) { const b = el(`<button class="btn primary block" id="set-unlock">Get Premium</button>`); b.onclick = () => openPremium(""); pmSec.append(b); }
    prb.append(pmSec);

    // ---- Supporter: the request page (or how to become one)
    const sub = addPage("supporter", "Supporter");
    const supSec = el(`<div class="set-group" id="set-supporter"><div class="set-hero"><span class="set-heroic"><svg><use href="#i-heart"/></svg></span><b>${supporterNow() ? "You're a Supporter" : "Become a Supporter"}</b><small>${supporterNow() ? "Your requests go straight to the team" : "Premium, the request page and the Supporter tag"}</small></div></div>`);
    const sb = el(`<button class="btn ${supporterNow() ? "" : "primary"} block" id="set-sup"></button>`);
    sb.textContent = supporterNow() ? "Open the request page" : premiumNow() ? `Upgrade to Supporter ($${SUP_UPGRADE})` : `Become a Supporter ($${SUP_PRICE})`;
    sb.onclick = () => (supporterNow() ? openRequests() : openSupporter());
    supSec.append(sb);
    sub.append(supSec);

    // the switches on the list
    const rdBox = $("set-radio"); rdBox.checked = radioEnabled();
    rdBox.onchange = () => { if (rdBox.checked) askMotion(); setRadio(rdBox.checked); toast(rdBox.checked ? "Radio mode on: turn your phone sideways" : "Radio mode off", 1800); };
    const lyBox = $("set-lyrics"); lyBox.checked = lyricsOn();
    const lyWhy = () => { const w = $("set-lyrics-why"); if (w) w.textContent = lyricsStatus() || "Heard from the song as it plays"; };
    lyWhy();
    lyBox.onchange = async () => {
      const on = lyBox.checked, ready = on && (await lyricsReady());
      setLyrics(on); lyWhy();
      toast(!on ? "Live lyrics off" : ready ? "Live lyrics on" : `Live lyrics on. Getting it ready (${DOWNLOAD_MB} MB, once)`, ready || !on ? 1500 : 3500);
    };
    import("./cloud.js").then((cl) => {
      const why = () => { const w = $("set-cloud-why"); if (w) w.textContent = cl.cloudOn() ? cl.cloudStatus() || "On" : "Off"; };
      $("set-cloud").checked = cl.cloudOn();
      $("set-cloud").onchange = (e) => { cl.setCloud(e.target.checked); why(); };
      cl.onCloud(() => { if (document.getElementById("set-cloud-why")) why(); });
      why();
    });
    // (each group's name above its box)
    app.querySelectorAll(".set-group > .set-gt:first-child").forEach((gt) => { const g = gt.parentElement; if (g.id === "set-blocked") return; const w = el('<div class="set-sect"></div>'); g.before(w); w.append(gt, g); });
    const paintMain = () => { paintPv(); paintNt(); };
    paintMain();
  });
}

export function initSettings() {
  $("btn-settings").onclick = openSettings;
}
