// FifTeam Premium: one payment ($10, once) unlocks, for the account on every phone and computer it's signed in to:
//   - unlimited rebassing (free: 5 different songs every 3 hours; the same song again, with other settings, doesn't
//     count again)
//   - unlimited song downloads (free: 5 an hour: a song added to the library from Social or a message, or saved as a file)
//   - 4th and 6th-order bandpass boxes in Box (standard, series and hallway)
//   - a custom intro: the user's own voice before their rebassed songs, slowed and pitched (myintro.js)
//   - custom notes (the bass placed by hand, in Rebass), lossless playback (FLAC, WAV, AIFF, ALAC files added from the
//     phone), and My system (in Box)
// FifTeam Supporter: $20 once ($10 for someone who has Premium already): everything in Premium, the request page (ask
// for subs, features and anything else, sent straight to the team), and the Supporter tag (in place of Premium's).
// And "Buy me a coffee": a tip, any amount, through Cash App or PayPal.
// Paying is through PayPal or Cash App; the FifTeam team unlocks the account (/premium, /supporter) once the payment's in.
import { toast, openSheet } from "./ui.js";
import { isPremium, isSupporter, isTeam, canSaveFiles } from "./ban.js";
import { hubPremiumAsk, hubRequest } from "./hub.js";

export const LIMIT = 5, LIMIT_HOURS = 3, DL_LIMIT = 5, PRICE = 10, SUP_PRICE = 20, SUP_UPGRADE = 10;
const HOUR = 3600e3, KEY = "fifteam-rebass-hour", DL_KEY = "fifteam-dl-hour", ASKED = "fifteam-premium-asked", SUP_ASKED = "fifteam-supporter-asked";
const SALES = true;
const PAYPAL = "https://www.paypal.com/paypalme/lnewman21s", CASHAPP = "https://cash.app/$ThirdEyeDragon999", CASHTAG = "$ThirdEyeDragon999";
// (a PayPal checkout link for an amount, if there's one: it takes a card with no PayPal sign-in)
const CHECKOUT = {};
const payLink = (method, amount) => (method === "cash" ? `${CASHAPP}/${amount}` : CHECKOUT[amount] || `${PAYPAL}/${amount}USD`);
/** How a PayPal link is opened so people are already signed in: the PayPal app itself on Android (the page if it isn't
 * there); Safari, not the app's own mini browser (which forgets every sign-in), on an iPhone's home screen. */
export function payHref(url, ua = navigator.userAgent, standalone = !!navigator.standalone) {
  const bare = url.replace(/^https:\/\//, "");
  if (/Android/.test(ua) && url.startsWith(PAYPAL)) return `intent://${bare}#Intent;scheme=https;package=com.paypal.android.p2pmobile;S.browser_fallback_url=${encodeURIComponent(url)};end`;
  const ios = /iPhone|iPod|iPad/.test(ua) && /OS (\d+)_/.exec(ua);
  if (ios && standalone && +ios[1] >= 17) return "x-safari-" + url;
  return url;
}
/** A PayPal button's link, and the plain one under it in case the phone won't open the first. */
function aimPayPal(a, plain, url) {
  const to = payHref(url);
  a.setAttribute("href", to);
  if (to === url) { a.target = "_blank"; a.rel = "noopener"; } else a.removeAttribute("target");
  plain.href = url; plain.hidden = to === url;
}
function plainLink() { const a = h("a", "pm-plain", "Didn't open? Tap here"); a.target = "_blank"; a.rel = "noopener"; a.hidden = true; return a; }
const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
const me = () => ls.get("fifteam-social-me") || "";
const myName = () => ls.get("fifteam-social-name") || "";
// (the app's own tests, run on this computer: Premium or Supporter switched on by hand)
const local = () => { try { return /^(127\.0\.0\.1|localhost)$/.test(location.hostname); } catch { return false; } };
const testing = () => local() && (ls.get("fifteam-test-premium") === "1" || ls.get("fifteam-test-supporter") === "1");
const testingSup = () => local() && ls.get("fifteam-test-supporter") === "1";
/** Supporter: Premium, and the request page. */
export const supporterNow = () => testingSup() || isSupporter(me()) || isTeam(me());
export const premiumNow = () => testing() || isPremium(me()) || supporterNow();
/** Saving songs as files, or handing them to other apps: only for people the team gives /download. */
export const filesAllowed = () => (local() && ls.get("fifteam-test-files") === "1") || canSaveFiles(me());

/** What Premium gives, for the sheet and Settings: [icon, title, what]. */
export const FEATURES = [
  ["i-bass", "Unlimited rebassing", `Rebass as many songs as you want (free: ${LIMIT} every ${LIMIT_HOURS} hours)`],
  ["i-lib", "Unlimited downloads", `Add and save as many songs as you want (free: ${DL_LIMIT} an hour)`],
  ["i-note", "Custom notes", "Place the bass yourself, note by note, in Rebass"],
  ["i-disc", "Lossless playback", "Play FLAC, WAV, AIFF and Apple Lossless files at full quality"],
  ["i-bolt", "My system", "Your whole system worked out and wired: fuses, wire, the bank, the diagram"],
  ["i-box", "4th-order boxes", "Bandpass boxes: standard and hallway, designed for your sub"],
  ["i-port", "6th-order boxes", "Standard, series and hallway 6th orders, the loudest builds"],
  ["i-vol", "Custom intro", "Your own voice before your songs: record it, slow it, pitch it"],
  ["i-tilt", "Build a sub", "Your own sub: its numbers, magnets, spiders, surround, cone, basket, a picture on the dust cap"],
  ["i-vol", "Meter this box", "Your box on an amp: the dials, the bass knob, the meter, your score on Social"],
];
/** What Supporter adds. */
export const SUP_FEATURES = [
  ["i-spark", "Everything in Premium", "Every Premium feature, on every device you sign in to"],
  ["i-send", "The request page", "Ask for subs, features and anything else: it goes straight to the developer"],
  ["i-heart", "The Supporter tag", "On your profile and posts (in place of the Premium tag)"],
];

// ---------------------------------------------------------------------------------------------------- counts
/** A count of things done in the last `win` ms, by key (kept in the app's cache too, so clearing one place isn't enough). */
function counter(key, cacheName, win) {
  let done = [];
  try { done = JSON.parse(ls.get(key) || "[]"); } catch {}
  const recent = () => (done = (Array.isArray(done) ? done : []).filter((x) => x && typeof x.k === "string" && Date.now() - x.at < win));
  (async () => { try { const r = await (await caches.open("fifteam-flags")).match(cacheName); const c = r ? await r.json() : []; if (Array.isArray(c)) { const ks = new Set(recent().map((x) => x.k)); for (const x of c) if (x && !ks.has(x.k)) done.push(x); } } catch {} })();
  const save = () => {
    const l = recent();
    ls.set(key, JSON.stringify(l));
    caches.open("fifteam-flags").then((c) => c.put(cacheName, new Response(JSON.stringify(l)))).catch(() => {});
  };
  return {
    recent,
    has: (k) => recent().some((x) => x.k === k),
    note(k) { if (!recent().some((x) => x.k === k)) { done.push({ k, at: Date.now() }); save(); } },
    /** Minutes until the oldest frees up. */
    next() { const l = recent().slice().sort((a, b) => a.at - b.at); return l.length ? Math.max(1, Math.ceil((l[0].at + win - Date.now()) / 60e3)) : 0; },
  };
}
// (the rebass count: kept under its old name, so what was done in the last hour still counts)
const rebasses = counter(KEY, "rebass-hour", LIMIT_HOURS * HOUR), downloads = counter(DL_KEY, "dl-hour", HOUR);
const inTime = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${min % 60 ? (min % 60) + " min" : ""}`.trim() : `${min} min`);

/** Rebasses left now (Infinity with Premium). */
export const leftThisHour = () => (premiumNow() ? Infinity : Math.max(0, LIMIT - rebasses.recent().length));
export const rebassesLeft = leftThisHour;
/** Whether this song can be rebassed now (a song already rebassed in the window always can). */
export const rebassAllowed = (k) => premiumNow() || rebasses.has(k) || rebasses.recent().length < LIMIT;
/** A song rebassed. */
export const noteRebass = (k) => rebasses.note(k);

/** Downloads left this hour (Infinity with Premium). */
export const downloadsLeft = () => (premiumNow() ? Infinity : Math.max(0, DL_LIMIT - downloads.recent().length));
/** Whether this song (or these songs: a playlist) can be downloaded now (one already downloaded this hour always can be
 * again). If not, the Premium sheet says why. */
export function downloadAllowed(k) {
  if (premiumNow()) return true;
  const fresh = (Array.isArray(k) ? k : [k]).filter((x) => !downloads.has(x)).length;
  if (fresh <= DL_LIMIT - downloads.recent().length) return true;
  openPremium("downloads");
  return false;
}
/** A song downloaded (added to the library, or saved as a file). */
export const noteDownload = (k) => { if (!premiumNow()) downloads.note(k); };

// ---------------------------------------------------------------------------------------------------- the sheets
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ico = (id) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", "#" + id); s.append(u); return s; };
const WHY = {
  rebass: () => `You've rebassed ${LIMIT} songs in the last ${LIMIT_HOURS} hours. The next one frees up in ${inTime(rebasses.next())}.`,
  downloads: () => `You've downloaded ${DL_LIMIT} songs in the last hour. The next one frees up in ${downloads.next()} min.`,
  bp4: () => "4th-order boxes are a Premium feature.",
  bp6: () => "6th-order boxes are a Premium feature.",
  bandpass: () => "Bandpass builds are a Premium feature.",
  intro: () => "A custom intro (your own voice before your songs) is a Premium feature.",
  notes: () => "Custom notes (placing the bass yourself, note by note) are a Premium feature.",
  lossless: () => "Lossless playback (FLAC, WAV, AIFF, Apple Lossless) is a Premium feature.",
  system: () => "My system (your whole system worked out and wired) is a Premium feature.",
  subbuild: () => "Building your own sub is a Premium feature.",
  meter: () => "Meter this box is a Premium feature.",
  requests: () => "The request page is for Supporters.",
};
function featureList(list = FEATURES) {
  const ul = h("ul", "pm-feats");
  for (const [i, t, w] of list) { const li = h("li", ""); const ic = h("span", "pm-fi"); ic.append(ico(i)); const tx = h("span", ""); tx.append(h("b", "", t), h("small", "", w)); li.append(ic, tx); ul.append(li); }
  return ul;
}
/** How they'll pay (PayPal or Cash App) and the pay button: tapping it tells the team (plan: "premium" or "supporter").
 * Cash App: their $cashtag first. PayPal: straight there, with their username copied for the note; the name they paid
 * from after, if they like. */
function payForm(p, plan, price, askedKey) {
  const name = myName() || "your username";
  const PAYKEY = "fifteam-premium-pay";
  let saved = {}; try { saved = JSON.parse(ls.get(PAYKEY) || "{}") || {}; } catch {}
  let method = saved.method === "cash" ? "cash" : "paypal";
  const form = h("div", "pm-form");
  const seg = h("div", "seg pm-method");
  for (const [k, t] of [["paypal", "PayPal"], ["cash", "Cash App"]]) { const b = h("button", "", t); b.type = "button"; b.dataset.k = k; seg.append(b); }
  const lab = h("label", "pm-label");
  const inp = h("input", "input pm-payname"); inp.maxLength = 60; inp.autocomplete = "off"; inp.value = saved.pay || "";
  const hint = h("small", "status pm-hint");
  lab.append(h("span", "", ""), inp);
  form.append(seg, lab, hint);
  const pay = h("a", "btn primary block pm-pay"), plain = plainLink();
  const after = h("div", "pm-form pm-after"), sent = h("button", "btn block pm-sent", "I paid"); sent.type = "button";
  const s1 = h("li", "", "Pick how you'll pay, and put the name you'll pay from."), s2 = h("li", "");
  const paint = () => {
    seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.k === method));
    const cash = method === "cash";
    lab.firstChild.textContent = cash ? "Your Cash App $cashtag" : "Name you paid with";
    inp.placeholder = cash ? "$yourcashtag" : "First and last name";
    if (cash !== inp.value.startsWith("$")) inp.value = (saved.method === "cash") === cash ? saved.pay || "" : "";
    hint.hidden = !cash; hint.textContent = `The $cashtag you'll pay from, so we know the $${price} is yours.`;
    // (Cash App: asked first; PayPal: after, once they've gone to pay)
    if (cash) form.append(lab, hint); else after.prepend(lab);
    after.hidden = cash || !ls.get(askedKey);
    s1.hidden = s2.hidden = !cash;
    pay.textContent = method === "cash" ? `Pay $${price} with Cash App (${CASHTAG})` : `Pay $${price} with PayPal`;
    if (cash) { pay.href = payLink(method, price); pay.target = "_blank"; pay.rel = "noopener"; plain.hidden = true; } else aimPayPal(pay, plain, payLink(method, price));
    pay.classList.toggle("pm-cash", method === "cash");
  };
  seg.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; method = b.dataset.k; paint(); if (method === "cash") inp.focus(); };
  const steps = h("ol", "pm-steps");
  s2.append(`Pay $${price}. In the note (Cash App: "For"), put your username too: `);
  const nm = h("b", "pm-name", name); s2.append(nm);
  const cp = h("button", "btn small pm-copy", "Copy"); cp.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(name).then(() => toast("Copied", 1200), () => {}); };
  s2.append(" ", cp);
  const s3 = h("li", "", "It unlocks by itself once the payment's confirmed (usually within a day). You'll see a note here when it does.");
  steps.append(s1, s2, s3);
  // (told at once; if the phone's switched to PayPal before it got through, again on the way back)
  const tell = (v) => {
    const go = () => hubPremiumAsk({ method, pay: v, plan });
    ls.set(askedKey, String(Date.now()));
    go().catch(() => document.addEventListener("visibilitychange", function again() { if (document.visibilityState !== "visible") return; document.removeEventListener("visibilitychange", again); go().catch(() => {}); }));
  };
  const toPayPal = () => {
    tell(inp.value.trim());
    try { navigator.clipboard && navigator.clipboard.writeText(name).then(() => toast("Username copied for the note", 2500), () => {}); } catch {}
    setTimeout(() => { after.hidden = false; const w = document.querySelector("#sheet-panel .pm-wait"); if (w) w.hidden = false; }, 800);
  };
  plain.onclick = toPayPal;
  sent.onclick = () => {
    const v = inp.value.replace(/\s+/g, " ").trim();
    if (v.length < 2) { inp.focus(); inp.classList.add("bad"); return; }
    inp.value = v; inp.classList.remove("bad");
    saved = { method, pay: v }; ls.set(PAYKEY, JSON.stringify(saved));
    tell(v); toast("Got it, thank you", 2000);
  };
  pay.onclick = (e) => {
    if (method === "paypal") { toPayPal(); return; }
    let v = inp.value.replace(/\s+/g, " ").trim();
    if (v && !v.startsWith("$")) v = "$" + v;
    if (!/^\$[A-Za-z0-9_-]{1,20}$/.test(v)) { e.preventDefault(); toast("Put the $cashtag you'll pay from first", 2500); inp.focus(); inp.classList.add("bad"); return; }
    inp.value = v; inp.classList.remove("bad");
    saved = { method, pay: v }; ls.set(PAYKEY, JSON.stringify(saved));
    tell(v);
    setTimeout(() => { const w = document.querySelector("#sheet-panel .pm-wait"); if (w) w.hidden = false; }, 800);
  };
  const wait = h("p", "status pm-wait", "Thanks! We'll unlock it as soon as the payment's in.");
  wait.hidden = !ls.get(askedKey);
  after.append(sent);
  paint();
  p.append(form, pay, plain, after, steps, wait);
}

/** FifTeam Premium: why it opened (a locked feature, or a limit reached), what it gives, and how to get it. */
export function openPremium(why = "") {
  if (!SALES && !premiumNow()) { toast("That's a Premium feature. Premium isn't available right now.", 3500); return; }
  openSheet((p) => {
    p.classList.add("pm-panel", "pm-premium");
    const hero = h("div", "pm-hero");
    const badge = h("span", "pm-badge"); badge.append(ico("i-spark"), "Premium");
    hero.append(badge, h("h3", "", premiumNow() ? "You have Premium" : "Try FifTeam Premium"));
    if (premiumNow()) {
      hero.append(h("p", "pm-done", supporterNow() ? "You're a Supporter: everything's unlocked on this account. Thank you!" : "Everything's unlocked on this account. Thank you for supporting FifTeam Media!"));
      p.append(hero, featureList());
      if (!supporterNow()) p.append(supporterTeaser());
      return;
    }
    hero.append(h("p", "pm-pitch", "Try our premium plan with a one-time payment for access to these dope features!"));
    if (WHY[why]) hero.append(h("p", "pm-why", WHY[why]()));
    p.append(hero, featureList());
    const card = h("div", "pm-card");
    card.append(h("b", "pm-price", `$${PRICE}`), h("span", "pm-once", "one time, for good"), h("span", "pm-what", "No subscription. Every feature above, on every device you sign in to."));
    p.append(card);
    payForm(p, "premium", PRICE, ASKED);
    p.append(supporterTeaser());
  });
}
function supporterTeaser() {
  const b = h("button", "btn block pm-sup-go");
  b.type = "button"; b.append(ico("i-heart"), premiumNow() ? `Become a Supporter ($${SUP_UPGRADE} upgrade)` : `Or become a Supporter ($${SUP_PRICE}): Premium and more`);
  b.onclick = () => openSupporter();
  return b;
}

/** FifTeam Supporter: what it gives, and how to get it ($20, or $10 on top of Premium). */
export function openSupporter(why = "") {
  if (!SALES && !supporterNow()) { toast("Supporter isn't available right now.", 3500); return; }
  openSheet((p) => {
    p.classList.add("pm-panel", "pm-premium", "pm-supporter");
    const hero = h("div", "pm-hero");
    const badge = h("span", "pm-badge pm-badge-sup"); badge.append(ico("i-heart"), "Supporter");
    hero.append(badge, h("h3", "", supporterNow() ? "You're a Supporter" : "Become a FifTeam Supporter"));
    if (supporterNow()) {
      hero.append(h("p", "pm-done", "Thank you! Everything's unlocked, and the request page is yours."));
      const go = h("button", "btn primary block", "Open the request page"); go.onclick = () => openRequests();
      p.append(hero, featureList(SUP_FEATURES), go);
      return;
    }
    const up = premiumNow();
    hero.append(h("p", "pm-pitch", up ? "You have Premium: upgrade to Supporter for half price." : "Support the app, get everything in Premium, and tell us what to build next."));
    if (WHY[why]) hero.append(h("p", "pm-why", WHY[why]()));
    p.append(hero, featureList(SUP_FEATURES));
    const price = up ? SUP_UPGRADE : SUP_PRICE;
    const card = h("div", "pm-card pm-card-sup");
    card.append(h("b", "pm-price", `$${price}`), h("span", "pm-once", up ? "upgrade from Premium, once" : "one time, for good"), h("span", "pm-what", up ? `Supporter is $${SUP_PRICE}; with Premium already, it's $${SUP_UPGRADE}. Your Premium tag becomes the Supporter tag.` : "No subscription. Premium and everything above, on every device you sign in to."));
    p.append(card);
    payForm(p, "supporter", price, SUP_ASKED);
  });
}

/** The request page (Supporters): a sub, a feature or anything else, sent straight to the team. */
export function openRequests() {
  if (!supporterNow()) { openSupporter("requests"); return; }
  openSheet((p) => {
    p.classList.add("pm-panel", "pm-req");
    const hero = h("div", "pm-hero");
    const badge = h("span", "pm-badge pm-badge-sup"); badge.append(ico("i-send"), "Requests");
    hero.append(badge, h("h3", "", "Ask for something"), h("p", "status", "Subs to add to Box, features, fixes, anything: it goes straight to the developer."));
    let kind = "feature";
    const seg = h("div", "seg pm-req-kind");
    for (const [k, t] of [["sub", "A sub"], ["feature", "A feature"], ["other", "Something else"]]) { const b = h("button", "", t); b.type = "button"; b.dataset.k = k; seg.append(b); }
    const ta = h("textarea", "input pm-req-text"); ta.maxLength = 1000; ta.rows = 5;
    const count = h("small", "status pm-req-count");
    const send = h("button", "btn primary block pm-req-send", "Send request"); send.type = "button";
    const paint = () => {
      seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.k === kind));
      ta.placeholder = kind === "sub" ? "The sub's brand and model (and its size, if you know it)" : kind === "feature" ? "What should the app do? The more detail, the better." : "What's on your mind?";
      count.textContent = `${ta.value.length} / 1000`;
    };
    seg.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; kind = b.dataset.k; paint(); ta.focus(); };
    ta.oninput = paint;
    send.onclick = async () => {
      const text = ta.value.replace(/\s+\n/g, "\n").trim();
      if (text.length < 3) { toast("Write your request first", 2000); ta.focus(); return; }
      send.disabled = true; send.textContent = "Sending…";
      try { await hubRequest({ kind, text }); ta.value = ""; paint(); toast("Request sent. Thank you!", 3000); }
      catch (e) { toast(e.message || "Couldn't send it. Try again.", 3000); }
      send.disabled = false; send.textContent = "Send request";
    };
    paint();
    p.append(hero, seg, ta, count, send);
  });
}

/** Buy me a coffee: a tip, any amount, through Cash App or PayPal. */
export function openCoffee() {
  if (!SALES) return;
  openSheet((p) => {
    p.classList.add("pm-panel", "pm-coffee");
    const hero = h("div", "pm-hero");
    const badge = h("span", "pm-badge pm-badge-coffee"); badge.append(ico("i-cup"), "Donate");
    hero.append(badge, h("h3", "", "Enjoying FifTeam Media?"), h("p", "status", "It's made by one person. If it's helped you out, a tip keeps it going. Any amount, nothing unlocks: it's just a thank you."));
    let amount = 5;
    const seg = h("div", "seg pm-amounts");
    for (const a of [3, 5, 10, 20]) { const b = h("button", "", `$${a}`); b.type = "button"; b.dataset.a = a; seg.append(b); }
    const other = h("input", "input pm-amount"); other.type = "number"; other.min = "1"; other.max = "500"; other.step = "1"; other.placeholder = "Other amount ($)";
    const cash = h("a", "btn block pm-pay pm-cash"), pp = h("a", "btn primary block pm-pay");
    cash.target = "_blank"; cash.rel = "noopener";
    const plain = plainLink();
    const paint = () => {
      seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", +b.dataset.a === amount && !other.value));
      cash.textContent = `Donate $${amount} with Cash App`; cash.href = payLink("cash", amount);
      pp.textContent = `Donate $${amount} with PayPal`; aimPayPal(pp, plain, payLink("paypal", amount));
    };
    seg.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; amount = +b.dataset.a; other.value = ""; paint(); };
    other.oninput = () => { const v = Math.round(+other.value); if (v >= 1 && v <= 500) amount = v; paint(); };
    const thanks = h("p", "status pm-thanks", "Thank you so much!"); thanks.hidden = true;
    for (const b of [cash, pp, plain]) b.addEventListener("click", () => { thanks.hidden = false; });
    paint();
    p.append(hero, seg, other, cash, pp, plain, thanks);
  });
}

/** (older name) The sheet, as it opens when the rebassing limit is reached (full) or from Settings. */
export const openUnlock = (full = true) => openPremium(full ? "rebass" : "");
/** A Premium feature: true if it's unlocked, otherwise the sheet opens (saying why) and false. */
export function requirePremium(why) { if (premiumNow()) return true; openPremium(why); return false; }

export function initPremium() {
  addEventListener("fifteam-premium", () => toast("Premium unlocked. Thank you for supporting FifTeam Media!", 5000));
  addEventListener("fifteam-supporter", () => toast("You're a Supporter now. Thank you! The request page is in Settings.", 5000));
}
