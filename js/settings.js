// Settings (the gear, top right): the account (and signing out), privacy, notifications and radio mode.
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
import { adminMode } from "./android.js";

// (the app lock is gone: anything it left on a phone is cleared, so nobody stays locked out)
for (const k of ["fifteam-lock", "fifteam-locked", "fifteam-autolock", "fifteam-lock-wait", "fifteam-lock-fails"]) { try { localStorage.removeItem(k); } catch {} }

// ---------------------------------------------------------------------------------------------------- the sheet

function el(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }

export function openSettings() {
  openSheet((p) => {
    p.append(el('<h3>Settings</h3>'));
    // the account this phone is signed in to, and signing out of it
    const acc = account();
    const accSec = el(`<div class="set-sec" id="set-account">
      <div class="set-head"><svg><use href="#i-key"/></svg>Account</div>
      <span class="status set-email"></span>
      <button class="btn block danger" id="set-signout">Sign out</button>
    </div>`);
    accSec.querySelector(".set-email").textContent = acc ? `Signed in as ${acc.email}` : "Not signed in";
    p.append(accSec);
    // admins (the Android app): the Overview, every account as it comes in
    if (adminMode()) {
      const ov = el('<button class="set-sec set-link" id="set-overview"><span class="set-head"><svg><use href="#i-eye"/></svg>Overview<span class="set-go">›</span></span></button>');
      ov.onclick = () => import("./admin.js").then((m) => m.openOverview());
      p.append(ov);
    }
    accSec.querySelector("#set-signout").onclick = () => { if (confirm("Sign out of FifTeam Media on this phone? You'll need your email and password to sign in again.")) signOut(); };


    // radio mode: the phone on its side becomes a car stereo's screen
    const rdSec = el(`<div class="set-sec">
      <div class="set-head"><svg><use href="#i-disc"/></svg>Radio mode</div>
      <label class="switch"><span class="txt">When the phone is flipped utilize radio mode</span><input type="checkbox" id="set-radio"></label>
    </div>`);
    p.append(rdSec);
    const rdBox = rdSec.querySelector("#set-radio"); rdBox.checked = radioEnabled();
    rdBox.onchange = () => { if (rdBox.checked) askMotion(); setRadio(rdBox.checked); toast(rdBox.checked ? "Radio mode on: turn your phone sideways" : "Radio mode off", 1800); };

    // privacy: who can message you, and whether your posts are for everyone or only followers you let in
    const pvSec = el(`<div class="set-sec">
      <div class="set-head"><svg><use href="#i-lock"/></svg>Privacy</div>
      <span class="label">Who can message you</span>
      <div class="seg" id="set-dm" role="radiogroup"><button data-v="all">Everyone</button><button data-v="req">Requests</button><button data-v="off">Nobody</button></div>
      <span class="status" id="set-dm-why"></span>
      <label class="switch"><span class="txt">Private account</span><input type="checkbox" id="set-priv"></label>
      <span class="status" id="set-priv-why"></span>
      <label class="switch"><span class="txt">Show the posts I've liked on my page</span><input type="checkbox" id="set-lk"></label>
      <span class="status" id="set-lk-why"></span>
      <div id="set-blocked"></div>
    </div>`);
    p.append(pvSec);
    const paintPv = () => {
      if (!$("set-dm-why")) return;   // (Settings closed meanwhile)
      const me = api.state.me, pr = prefsOf(me);
      pvSec.querySelectorAll("#set-dm button").forEach((b) => { b.classList.toggle("on", b.dataset.v === pr.dm); b.setAttribute("aria-checked", String(b.dataset.v === pr.dm)); });
      $("set-dm-why").textContent = pr.dm === "all" ? "" : pr.dm === "req" ? "people have to ask first" : "nobody can message you";
      $("set-priv").checked = !!pr.priv;
      $("set-lk").checked = !!pr.lk;
      $("set-lk-why").textContent = "";
      // the people this phone has blocked: unblock from here (or from their page)
      const bx = $("set-blocked"); bx.replaceChildren();
      const bl = blocksOf(me);
      if (bl.length) {
        const lab = document.createElement("span"); lab.className = "label"; lab.textContent = "Blocked people"; bx.append(lab);
        for (const ph of bl) {
          const row = document.createElement("div"); row.className = "set-blockrow";
          const nm = document.createElement("span"); nm.textContent = (api.state.profiles[ph] && api.state.profiles[ph].name) || "Someone";
          const un = document.createElement("button"); un.className = "btn small"; un.textContent = "Unblock";
          un.onclick = async () => { un.disabled = true; if (!(await setBlock(ph, false))) toast("Couldn't save that. Try again."); paintPv(); api.render(); };
          row.append(nm, un); bx.append(row);
        }
      }
      $("set-priv-why").textContent = pr.priv ? "only followers you accept can see your page" : "";
    };
    paintPv();
    loadMeta(15000).then(paintPv, () => {});
    const savePv = async (next) => {
      if (!api.state.name) { toast("Pick a username in Social first"); paintPv(); return; }
      const job = setPrefs(next); paintPv();
      if (!(await job)) toast("Couldn't save that. Are you online?");
      paintPv();
      api.render();
    };
    pvSec.querySelector("#set-dm").onclick = (e) => { const b = e.target.closest("button"); if (b && b.dataset.v !== prefsOf(api.state.me).dm) savePv({ dm: b.dataset.v }); };
    $("set-priv").onchange = (e) => savePv({ priv: e.target.checked });
    $("set-lk").onchange = (e) => savePv({ lk: e.target.checked });

    // the library on every device
    const clSec = el(`<div class="set-sec">
      <div class="set-head"><svg><use href="#i-lib"/></svg>Library</div>
      <label class="switch"><span class="txt">My songs on all my devices</span><input type="checkbox" id="set-cloud"></label>
      <span class="status" id="set-cloud-why"></span>
    </div>`);
    p.append(clSec);
    import("./cloud.js").then((cl) => {
      const why = () => {
        const st = cl.cloudStatus();
        $("set-cloud-why").textContent = cl.cloudOn() ? st || "" : "";
      };
      $("set-cloud").checked = cl.cloudOn();
      $("set-cloud").onchange = (e) => { cl.setCloud(e.target.checked); why(); };
      cl.onCloud(() => { if (document.getElementById("set-cloud-why")) why(); });
      why();
    });

    // notifications for new messages
    const ntSec = el(`<div class="set-sec">
      <div class="set-head"><svg><use href="#i-bell"/></svg>Notifications<span class="pill" id="set-nt-pill"></span></div>
      <label class="switch"><span class="txt">New messages</span><input type="checkbox" id="set-nt"></label>
      <label class="switch"><span class="txt">Likes, comments and follows</span><input type="checkbox" id="set-act"></label>
      <span class="status" id="set-nt-why"></span>
    </div>`);
    p.append(ntSec);
    const paintNt = () => {
      const perm = canNotify() ? Notification.permission : "none", on = notifyWanted() && perm === "granted";
      $("set-nt").checked = on;
      $("set-act").checked = actWanted() && perm === "granted";
      const pill = $("set-nt-pill"); pill.textContent = on ? "On" : "Off"; pill.classList.toggle("on", on);
      $("set-nt-why").textContent = perm === "none"
        ? (isIOS() ? "add the app to your home screen first (share, add to home screen)" : "this browser can't do notifications")
        : perm === "denied" ? "notifications are blocked, turn them on in your phone settings" : "";
    };
    paintNt();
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

    // Premium: what it unlocks, and (free) what's left
    const pmSec = el(`<div class="set-sec" id="set-premium">
      <div class="set-head"><svg><use href="#i-spark"/></svg>Premium<span class="pill ${premiumNow() ? "on" : ""}">${supporterNow() ? "Supporter" : premiumNow() ? "Unlocked" : `$${PRICE} once`}</span></div>
      <ul class="pm-feats pm-mini"></ul>
      <span class="status"></span>
    </div>`);
    const fl = pmSec.querySelector(".pm-feats");
    for (const [i, t] of FEATURES) { const li = el(`<li><span class="pm-fi"><svg><use href="#${i}"/></svg></span><span><b></b></span></li>`); li.querySelector("b").textContent = t; fl.append(li); }
    pmSec.querySelector(".status").textContent = premiumNow() ? "everything's unlocked, thank you"
      : `${leftThisHour()} of ${LIMIT} rebasses left (every ${LIMIT_HOURS} hours), ${downloadsLeft()} of ${DL_LIMIT} downloads this hour`;
    if (!premiumNow()) { const b = el(`<button class="btn primary block" id="set-unlock">Get Premium</button>`); b.onclick = () => openPremium(""); pmSec.append(b); }
    p.append(pmSec);

    // Supporter: the request page (or how to become one)
    const supSec = el(`<div class="set-sec" id="set-supporter">
      <div class="set-head"><svg><use href="#i-heart"/></svg>Supporter<span class="pill ${supporterNow() ? "on" : ""}">${supporterNow() ? "Yours" : premiumNow() ? `$${SUP_UPGRADE} upgrade` : `$${SUP_PRICE} once`}</span></div>
      <span class="status"></span>
    </div>`);
    supSec.querySelector(".status").textContent = supporterNow() ? "thank you, ask for subs and features on the request page"
      : "everything in Premium, the request page and the Supporter tag";
    const sb = el(`<button class="btn ${supporterNow() ? "primary" : ""} block" id="set-sup"></button>`);
    sb.textContent = supporterNow() ? "Open the request page" : premiumNow() ? `Upgrade to Supporter ($${SUP_UPGRADE})` : "Become a Supporter";
    sb.onclick = () => (supporterNow() ? openRequests() : openSupporter());
    supSec.append(sb);
    p.append(supSec);
    // a donation, any amount
    const cfBtn = el('<button class="set-sec set-link" id="set-coffee"><span class="set-head"><svg><use href="#i-cup"/></svg>Donate<span class="set-go">›</span></span></button>');
    cfBtn.onclick = openCoffee;
    p.append(cfBtn);

    // the rules and legal terms
    const lgBtn = el('<button class="set-sec set-link" id="set-terms"><span class="set-head"><svg><use href="#i-info"/></svg>Rules and legal<span class="set-go">›</span></span></button>');
    lgBtn.onclick = openTerms;
    p.append(lgBtn);

    p.append(el(`<p class="set-foot">FifTeam Media ${APP_VERSION}</p>`));
  });
}

export function initSettings() {
  $("btn-settings").onclick = openSettings;
}
