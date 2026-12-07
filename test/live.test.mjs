// node test/live.test.mjs - two phones (Alice and Ben, headless Edge at phone size) using the app through the FifTeam
// server (tools/bot, in Cloudflare's runtime on this PC: wrangler dev), with stand-ins served here for the feed service,
// its files, the sign-in service and a push service. Checks how fast things are (Messages opening, a message arriving
// with no checking every few seconds), that phones don't ask the feed service for each post, real push notifications
// (sent to Alice's phone while her app is put away, opened here, then shown by her app's service worker), a comment's
// notification, and unlimited rebassing: the limit, the unlock sheet, the owner told, /premium, and it unlocking live.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { generateKeyPairSync, createSign, createECDH, createHmac, createDecipheriv, randomBytes, sign as edSign } from "node:crypto";
import { browser } from "./cdp.mjs";
// (every temp folder this test makes: deleted when it ends, however it ends)
const tmps = [];
const tmpDir = (prefix) => { const d = mkdtempSync(join(tmpdir(), prefix)); tmps.push(d); return d; };
process.on("exit", () => { for (const d of tmps) { try { rmSync(d, { recursive: true, force: true }); } catch {} } });

const HERE = dirname(fileURLToPath(import.meta.url)), BOT = join(HERE, "..", "tools", "bot");
const P = 8797, W = 8798, APP = 8799, ST = `http://127.0.0.1:${P}`, WK = `http://127.0.0.1:${W}`, SITE = `http://127.0.0.1:${APP}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${what}`); if (!ok) fails++; };
const b64u = (b) => Buffer.from(b).toString("base64url");
const log = (...a) => console.log(...a);
const NL = "\n", CRLF2 = "\r\n\r\n";

// ---------------------------------------------------------------------------------------------------- the stand-ins
const HOOK = "111", TOKEN = "hooktoken", PROJECT = "test-proj";
const msgs = new Map(), files = new Map(), pushes = [], replies = [], posted = [], direct = [], reports = [];
let nextId = 900000000000001000n;   // (a BigInt: past 2^53 a plain number stops counting)
const attach = (id, name, bytes) => { const url = `https://cdn.discordapp.com/attachments/1/${id}/${name}?ex=${Math.floor(Date.now() / 1000 + 86400).toString(16)}&is=0&hm=${Math.random().toString(16).slice(2)}`; files.set(`/attachments/1/${id}/${name}`, Buffer.from(bytes)); return { id: String(Math.random()).slice(2), filename: name, url }; };
const store = (id, name, data) => msgs.set(id, { id, attachments: [attach(id, name, JSON.stringify(data))] });
const IDS = { index: "900000000000000001", dm: "900000000000000002", meta: "900000000000000003", presence: "900000000000000004", mod: "900000000000000005", links: "900000000000000006", market: "900000000000000007", accounts: "900000000000000008" };
// (phone ids are 10 letters and numbers, as the app makes them)
const alice = "alicephone", ben = "benphone01", post1 = "900000000000000100";
const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");
store(IDS.index, "feed.json", { v: 1, posts: [{ id: post1, at: Date.now() - 60e3, user: "Alice", by: alice, text: "my first rebass picture", likes: [], comments: [], image: true }, { id: "900000000000000090", at: Date.now() - 86400e3, user: "Alice", text: "an old post from before", likes: [], comments: [] }], profiles: { [alice]: { name: "Alice", at: Date.now() }, [ben]: { name: "Ben", at: Date.now() } } });
store(IDS.dm, "dm.json", { v: 1, msgs: [] });
store(IDS.meta, "meta.json", { v: 1, votes: {}, follows: {}, about: {} });
store(IDS.presence, "presence.json", { v: 1, on: {} });
store(IDS.mod, "mod.json", { v: 1, bans: {}, nopic: {}, badges: {} });
store(IDS.links, "links.json", { v: 1, links: {} });
store(IDS.market, "market.json", { v: 1, items: [] });
store(IDS.accounts, "accounts.json", { v: 1, a: {} });
msgs.set(post1, { id: post1, attachments: [attach(post1, "picture.jpg", jpeg)] });

const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
function idToken(phone) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64u(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" })), p = b64u(JSON.stringify({ iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: "uid-" + phone, iat: now, exp: now + 3600, name: "ft:" + phone, email: phone + "@example.com", email_verified: true }));
  return `${h}.${p}.${b64u(createSign("RSA-SHA256").update(`${h}.${p}`).sign(rsa.privateKey))}`;
}
const vapid = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const vapidJwk = await crypto.subtle.exportKey("jwk", vapid.privateKey), vapidPub = b64u(new Uint8Array(await crypto.subtle.exportKey("raw", vapid.publicKey)));
const ed = generateKeyPairSync("ed25519"), edPub = ed.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
const botKey = await crypto.subtle.exportKey("jwk", (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"])).privateKey);
// Alice's phone's push keys (the browser's own push service can't be reached from here: the app's sign-up is given these)
const ua = createECDH("prime256v1"); ua.generateKeys(); const uaAuth = randomBytes(16);
const aliceSub = { endpoint: `${ST}/push/alice`, keys: { p256dh: b64u(ua.getPublicKey()), auth: b64u(uaAuth) } };
function openPush(body) {
  const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const hmac = (k, d) => createHmac("sha256", k).update(d).digest();
  const z = Buffer.from([0]), one = Buffer.from([1]);
  const ikm = hmac(hmac(uaAuth, ua.computeSecret(asPub)), Buffer.concat([Buffer.from("WebPush: info"), z, ua.getPublicKey(), asPub, one]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from("Content-Encoding: aes128gcm"), z, one])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from("Content-Encoding: nonce"), z, one])).subarray(0, 12);
  const d = createDecipheriv("aes-128-gcm", cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString());
}
function multipart(body, ctype) {
  const bnd = /boundary=(.+)$/.exec(ctype)[1], parts = {}, sep = Buffer.from("--" + bnd);
  let i = body.indexOf(sep);
  while (i >= 0) {
    const next = body.indexOf(sep, i + sep.length); if (next < 0) break;
    const part = body.subarray(i + sep.length + 2, next - 2), he = part.indexOf(CRLF2);
    const head = part.subarray(0, he).toString(), name = /name="([^"]+)"/.exec(head)[1], file = /filename="([^"]+)"/.exec(head);
    parts[name] = { data: part.subarray(he + 4), filename: file && file[1] };
    i = next;
  }
  return parts;
}
const cfg = { hook: HOOK, key: Buffer.from(TOKEN.split("").reverse().join("")).toString("base64"), ...IDS, auth: "x.y", firebase: { apiKey: "k", projectId: PROJECT }, push: vapidPub, api: WK };
/** The feed service, its files, the sign-in service: one handler, for the server (over HTTP) and the phones (through DevTools). */
function serve(method, url, headers, body, fromPhone) {
  const u = new URL(url), res = (status, o, type = "application/json") => ({ status, type, body: Buffer.isBuffer(o) ? o : Buffer.from(typeof o === "string" ? o : JSON.stringify(o)) });
  if (u.pathname.endsWith("/social/config.json") || u.pathname === "/config.json") return res(200, cfg);
  if (u.pathname === "/jwks") return res(200, { keys: [jwk] });
  if (u.host === "securetoken.googleapis.com") { const q = new URLSearchParams(body.toString()), ph = String(q.get("refresh_token")).replace(/^rf-/, ""); return res(200, { id_token: idToken(ph), refresh_token: "rf-" + ph, user_id: "uid-" + ph }); }
  if (u.host === "identitytoolkit.googleapis.com") return res(200, { users: [{ localId: "x", emailVerified: true }] });
  const path = u.host === "cdn.discordapp.com" ? u.pathname : u.pathname.startsWith("/cdn/") ? u.pathname.slice(4) : null;
  if (path) { const f = files.get(path); return f ? res(200, f, "application/octet-stream") : res(404, "no", "text/plain"); }
  if (u.pathname.startsWith("/push/")) { pushes.push({ to: u.pathname.slice(6), headers, body }); return res(201, ""); }
  if (u.pathname.startsWith("/api/v10/webhooks/app1/")) { replies.push(body.toString()); return res(200, {}); }
  if (u.pathname === "/api/v10/attachments/refresh-urls") return res(200, { refreshed_urls: [] });
  if (u.pathname === "/api/v10/guilds/1/channels") return res(200, [{ id: "52", type: 0, name: "reports" }]);
  if (u.pathname === "/api/v10/channels/52/messages") { reports.push(JSON.parse(body.toString())); return res(200, { id: "1" }); }
  const base = `/api/v10/webhooks/${HOOK}/${TOKEN}`;
  if (!u.pathname.startsWith(base)) return res(404, { message: "Unknown Webhook" });
  const rest = u.pathname.slice(base.length), m = /^\/messages\/(\d+)$/.exec(rest);
  if (fromPhone) direct.push(`${method} ${rest || "/"}`);
  if (method === "GET" && rest === "") return res(200, { guild_id: "1" });
  if (method === "GET" && m) return msgs.has(m[1]) ? res(200, msgs.get(m[1])) : res(404, { message: "Unknown Message" });
  if (method === "DELETE" && m) { msgs.delete(m[1]); return res(204, ""); }
  if ((method === "POST" && rest === "") || (method === "PATCH" && m)) {
    const ct = headers["content-type"] || headers["Content-Type"] || "";
    if (/json/.test(ct)) { const id = String(nextId++), j = JSON.parse(body.toString()); posted.push(j); msgs.set(id, { id, content: j.content, attachments: [] }); return res(200, msgs.get(id)); }
    const parts = multipart(body, ct), id = m ? m[1] : String(nextId++);
    msgs.set(id, { id, attachments: Object.entries(parts).filter(([k]) => k.startsWith("files[")).map(([, p]) => attach(id, p.filename, p.data)) });
    return res(200, msgs.get(id));
  }
  return res(405, {});
}
const srv = createServer((req, res) => { const c = []; req.on("data", (x) => c.push(x)); req.on("end", () => { const r = serve(req.method, ST + req.url, req.headers, Buffer.concat(c), false); res.writeHead(r.status, { "Content-Type": r.type }); res.end(r.body); }); }).listen(P);

// ---------------------------------------------------------------------------------------------------- the server and the site
const dir = tmpDir("ft-live-");
for (const f of ["core.mjs", "hub.mjs", "worker.mjs"]) copyFileSync(join(BOT, f), join(dir, f));
writeFileSync(join(dir, "wrangler.toml"), ['name = "fifteam-live-test"', 'main = "worker.mjs"', 'compatibility_date = "2025-06-01"', "[[durable_objects.bindings]]", 'name = "HUB"', 'class_name = "Hub"', "[[migrations]]", 'tag = "v1"', 'new_sqlite_classes = ["Hub"]', ""].join(NL));
writeFileSync(join(dir, ".dev.vars"), [`PUBLIC_KEY=${edPub}`, `CONFIG_URL=${ST}/config.json`, `DISCORD_API=${ST}/api/v10`, `CDN_BASE=${ST}/cdn`, `FIREBASE_JWKS=${ST}/jwks`, `REPLY_API=${ST}/api/v10`, "BOT_TOKEN=test", `VAPID_KEY='${JSON.stringify(vapidJwk)}'`, `BOT_KEY='${JSON.stringify(botKey)}'`, ""].join(NL));
let out = "";
const startDev = () => { const d = spawn("npx", ["-y", "wrangler@4", "dev", "--port", String(W), "--ip", "127.0.0.1", "--persist-to", join(dir, "state")], { cwd: dir, shell: true, stdio: ["ignore", "pipe", "pipe"] }); d.stdout.on("data", (x) => (out += x)); d.stderr.on("data", (x) => (out += x)); return d; };
let dev = startDev();
const site = spawn(process.execPath, [join(HERE, "serve.mjs"), String(APP)], { stdio: "ignore" });
const signed = (body) => { const ts = String(Math.floor(Date.now() / 1000)); return fetch(WK + "/", { method: "POST", headers: { "Content-Type": "application/json", "X-Signature-Ed25519": edSign(null, Buffer.from(ts + body), ed.privateKey).toString("hex"), "X-Signature-Timestamp": ts }, body }); };
const hubStore = async (k) => (await (await fetch(`${WK}/v1/stores?k=${k}`)).json()).s[k];

/** A phone, signed in as `ph` with username `name`, everything it asks the outside world for answered by the stand-ins. */
async function phone(ph, name) {
  // (a pretend camera and microphone, for going live)
  const b = await browser({ profile: tmpDir("ft-lv-"), flags: ["--use-fake-device-for-media-stream=device-count=2", "--use-fake-ui-for-media-stream"] });
  const CORS = [{ name: "Access-Control-Allow-Origin", value: "*" }, { name: "Access-Control-Allow-Headers", value: "Content-Type" }, { name: "Access-Control-Allow-Methods", value: "GET, POST, PATCH, DELETE, OPTIONS" }];
  b.on(async (m) => {
    if (m.method !== "Fetch.requestPaused") return;
    const { requestId, request } = m.params;
    if (request.method === "OPTIONS") { await b.send("Fetch.fulfillRequest", { requestId, responseCode: 204, responseHeaders: CORS }, m.sessionId); return; }
    let body = Buffer.alloc(0);
    if (request.postDataEntries) body = Buffer.concat(request.postDataEntries.map((e) => Buffer.from(e.bytes || "", "base64"))); else if (request.postData) body = Buffer.from(request.postData);
    const r = serve(request.method, request.url, request.headers, body, true);
    await b.send("Fetch.fulfillRequest", { requestId, responseCode: r.status, responseHeaders: [...CORS, { name: "Content-Type", value: r.type }], body: r.body.toString("base64") }, m.sessionId);
  });
  const patterns = [{ urlPattern: "https://discord.com/*" }, { urlPattern: "https://cdn.discordapp.com/*" }, { urlPattern: "*social/config.json*" }, { urlPattern: "https://identitytoolkit.googleapis.com/*" }, { urlPattern: "https://securetoken.googleapis.com/*" }];
  await b.send("Fetch.enable", { patterns });
  b.on((m) => { if (m.method === "Target.attachedToTarget" && m.params.targetInfo.type === "service_worker") b.send("Fetch.enable", { patterns }, m.params.sessionId); });
  await b.send("Browser.grantPermissions", { permissions: ["notifications"], origin: SITE });
  await b.open(`${SITE}/#social`, 1500);
  await b.ev(`(() => { localStorage.setItem('fifteam-social-me', ${JSON.stringify(ph)}); localStorage.setItem('fifteam-social-name', ${JSON.stringify(name)}); localStorage.setItem('fifteam-account', JSON.stringify({ email: ${JSON.stringify(ph + "@example.com")}, uid: ${JSON.stringify(ph)}, token: ${JSON.stringify("rf-" + ph)}, fid: ${JSON.stringify("fid" + ph)}, at: Date.now(), checked: Date.now() })); return 1; })()`);
  await b.open(`${SITE}/?go#social`, 3500);
  b.until = async (expr, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await b.ev(expr).catch(() => false)) return Date.now() - t; await sleep(50); } return -1; };
  return b;
}

let A = null, B = null;
try {
  for (let i = 0; i < 120; i++) { try { await fetch(WK + "/"); break; } catch { await sleep(1000); } }
  A = await phone(alice, "Alice"); B = await phone(ben, "Ben");
  // both phones put their message keys on their profiles (through the server)
  const keyed = async () => { const p = (await hubStore("index")).d.profiles; return !!(p[alice] && p[alice].pk && p[ben] && p[ben].pk); };
  for (let i = 0; i < 60 && !(await keyed()); i++) await sleep(250);
  check(await keyed(), "both phones' profiles saved through the server");
  if (!(await keyed())) { log("profiles on the server:", JSON.stringify((await hubStore("index")).d.profiles).slice(0, 300)); log("Alice's errors:", A.errors.join(" | ").slice(0, 800)); }
  const live = (await A.until(`import('./js/hub.js').then(m => m.live.on)`, 8000)) >= 0 && (await B.until(`import('./js/hub.js').then(m => m.live.on)`, 8000)) >= 0;
  check(live, "both phones have a live connection to the server");
  const feed = await A.until(`!!document.querySelector('#so-body .so-post img.so-img')`, 10000);
  log("Alice's feed with its picture:", feed >= 0 ? "shown" : "not shown");
  check(feed >= 0, "the feed and its picture load through the server");
  // the post on Alice's screen for a second counts one view (each phone once); its author's own screen doesn't
  {
    const pid = await A.ev(`(() => { const c = document.querySelector('#so-body .so-post img.so-img').closest('.so-post'); c.scrollIntoView({ block: 'center' }); return c.dataset.id; })()`);
    let n = 0;
    for (let i = 0; i < 40 && !n; i++) { await sleep(250); n = ((await (await fetch(`${WK}/v1/views?ids=${pid}`)).json()).views || {})[pid] || 0; }
    await A.ev(`document.getElementById('view-social').scrollTop = 0, 1`); await sleep(1200);
    await A.ev(`(() => { document.querySelector('#so-body .so-post[data-id="${pid}"]').scrollIntoView({ block: 'center' }); return 1; })()`); await sleep(4500);
    const again = ((await (await fetch(`${WK}/v1/views?ids=${pid}`)).json()).views || {})[pid];
    log(`views on that post: ${n}, after Alice saw it again: ${again}`);
    check(n === 1 && again === 1, "a post on screen for a second counts one view; seeing it again doesn't count twice");
  }
  direct.length = 0;

  // Ben messages Alice: it reaches her phone at once (no checking every few seconds)
  await B.ev(`import('./js/dms.js').then(m => m.openChat(${JSON.stringify(alice)})).then(() => 1)`);
  await B.until(`!!document.querySelector('#sheet-panel .dm-form')`, 5000);
  await B.ev(`(() => { const f = document.querySelector('#sheet-panel .dm-form'); f.querySelector('input').value = 'hey Alice, nice picture'; f.requestSubmit(); return 1; })()`);
  const sentAt = Date.now();
  const arrived = await A.until(`!document.getElementById('dm-badge').hidden && document.getElementById('dm-badge').textContent === '1'`, 10000);
  log(`Ben's message on Alice's phone (her badge) after ${arrived < 0 ? "never" : Date.now() - sentAt + " ms"}`);
  check(arrived >= 0 && Date.now() - sentAt < 4000, "a message reaches the other phone within a few seconds, by itself");
  // Messages opens at once, and the chat with it
  let t0 = Date.now();
  await A.ev(`document.getElementById('btn-dms').click(), 1`);
  const inbox = await A.until(`[...document.querySelectorAll('#sheet-panel .dm-row')].some(r => r.textContent.includes('Ben'))`, 10000);
  const inboxMs = Date.now() - t0;
  t0 = Date.now();
  if (inbox >= 0) await A.ev(`[...document.querySelectorAll('#sheet-panel .dm-row')].find(r => r.textContent.includes('Ben')).click(), 1`);
  const chat = await A.until(`[...document.querySelectorAll('#sheet-panel .dm-bubble')].some(b => b.textContent.includes('nice picture'))`, 10000);
  const chatMs = Date.now() - t0;
  log(`Alice taps Messages: the list in ${inboxMs} ms; taps Ben: the message in ${chatMs} ms`);
  check(inbox >= 0 && inboxMs < 1500 && chat >= 0 && chatMs < 1500, "Messages and the chat open in well under two seconds");
  // Alice has read it: "Seen" under Ben's message on his phone, by itself
  const seenOnBen = await B.until(`(() => { const s = document.querySelector('#sheet-panel .dm-seen'); return !!s && s.previousElementSibling.textContent.includes('nice picture'); })()`, 6000);
  log(`"Seen" on Ben's phone after ${seenOnBen} ms`);
  check(seenOnBen >= 0 && seenOnBen < 4000, "Seen: once Alice opens the chat, Ben sees Seen under his message within seconds");
  await A.ev(`(() => { const f = document.querySelector('#sheet-panel .dm-form'); f.querySelector('input').value = 'thanks Ben!'; f.requestSubmit(); return 1; })()`);
  const back = await B.until(`[...document.querySelectorAll('#sheet-panel .dm-bubble')].some(b => b.textContent.includes('thanks Ben'))`, 8000);
  log(`Alice's reply in Ben's open chat after ${back} ms`);
  check(back >= 0 && back < 4000, "a reply shows in the open chat within seconds");
  const benSeenGone = await B.until(`!document.querySelector('#sheet-panel .dm-seen')`, 3000);
  const seenOnAlice = await A.until(`(() => { const s = document.querySelector('#sheet-panel .dm-seen'); return !!s && s.previousElementSibling.textContent.includes('thanks Ben'); })()`, 6000);
  check(benSeenGone >= 0 && seenOnAlice >= 0, "Seen moves on: under Alice's reply once Ben's read it (and not under Ben's any more)");
  log("requests the phones made straight to the feed service meanwhile:", direct.length ? direct.join(", ") : "none");
  check(!direct.some((x) => x.startsWith("GET")), "no reading the feed service directly: everything comes from the server");
  await A.ev(`document.getElementById('sheet').classList.remove('open'), 1`);

  // push notifications: Alice's phone signs up; with her app put away, Ben's message comes as a real push
  await A.ev(`(() => {
    const sub = { endpoint: ${JSON.stringify(aliceSub.endpoint)}, toJSON() { return ${JSON.stringify(aliceSub)}; }, unsubscribe: async () => true };
    let has = null; PushManager.prototype.getSubscription = async function () { return has; }; PushManager.prototype.subscribe = async function () { has = sub; return sub; };
    return 1; })()`);
  await A.ev(`import('./js/push.js').then(m => m.syncPush(true)).then(() => 1)`);
  log("Alice's push sign-up:", await A.ev(`localStorage.getItem('fifteam-push') ? 'sent' : 'not sent'`));
  await A.ev(`(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); return 1; })()`);
  await sleep(500);
  pushes.length = 0;
  await B.ev(`(() => { const f = document.querySelector('#sheet-panel .dm-form'); f.querySelector('input').value = 'you there?'; f.requestSubmit(); return 1; })()`);
  t0 = Date.now();
  for (let i = 0; i < 80 && !pushes.length; i++) await sleep(100);
  const p1 = pushes[0] ? openPush(pushes[0].body) : null;
  log(`push to Alice's phone after ${pushes.length ? Date.now() - t0 : "-"} ms:`, JSON.stringify(p1));
  check(!!p1 && p1.title === "Ben" && p1.body === "Sent you a message" && p1.data.dm === ben, "app put away: Ben's message arrives as a real push notification");
  // her app's service worker shows it (delivered the way the phone's push service would)
  const regs = [];
  A.on((m) => { if (m.method === "ServiceWorker.workerRegistrationUpdated") regs.push(...m.params.registrations); });
  await A.send("ServiceWorker.enable"); await sleep(800);
  const reg = regs.find((r) => r.scopeURL.startsWith(SITE));
  if (reg && p1) await A.send("ServiceWorker.deliverPushMessage", { origin: SITE, registrationId: reg.registrationId, data: JSON.stringify(p1) });
  await sleep(1200);
  const shown = await A.ev(`navigator.serviceWorker.ready.then(r => r.getNotifications()).then(n => n.map(x => x.title + ': ' + x.body + ' (' + (x.data && x.data.dm) + ')').join(' | '))`);
  log("notifications on Alice's phone:", shown || "none");
  check(shown.includes(`Ben: Sent you a message (${ben})`), "her phone shows it as a notification (a tap opens that chat)");
  // a comment on her post: a push too
  pushes.length = 0;
  await B.ev(`document.getElementById('sheet').classList.remove('open'), 1`); await sleep(300);
  await B.ev(`[...document.querySelectorAll('#so-body .so-post')].find(p => p.dataset.id === ${JSON.stringify(post1)}).querySelector('.so-cbtn').click(), 1`);
  await B.until(`!!document.querySelector('#sheet-panel .cs-row input')`, 5000);
  await B.ev(`(() => { const i = document.querySelector('#sheet-panel .cs-row input'); i.value = 'this goes hard'; i.closest('form').requestSubmit(); return 1; })()`);
  for (let i = 0; i < 80 && !pushes.length; i++) await sleep(100);
  const p2 = pushes[0] ? openPush(pushes[0].body) : null;
  log("Ben comments; push to Alice:", JSON.stringify(p2));
  check(!!p2 && p2.title === "Ben" && p2.body === "Commented: this goes hard" && p2.data.post === post1, "a comment on her post notifies her");
  await A.ev(`(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); return 1; })()`);

  // unlimited rebassing: 10 songs this hour, then the unlock sheet; the owner told; /premium; unlocked live
  await A.ev(`(() => { localStorage.setItem('fifteam-rebass-hour', JSON.stringify(Array.from({ length: 10 }, (_, i) => ({ k: 'song' + i, at: Date.now() - i * 1000 })))); return 1; })()`);
  await A.ev(`location.reload(), 1`); await sleep(3500);
  const lim = await A.ev(`import('./js/premium.js').then(m => JSON.stringify({ again: m.rebassAllowed('song3'), next: m.rebassAllowed('a new song'), left: m.leftThisHour() }))`);
  log("after 10 songs this hour:", lim);
  check(lim === '{"again":true,"next":false,"left":0}', "10 songs an hour: the same song again is fine, an eleventh isn't");
  await A.ev(`import('./js/premium.js').then(m => { m.openUnlock(); return 1; })`); await sleep(500);
  const sj = JSON.parse(await A.ev(`(() => { const p = document.getElementById('sheet-panel'); const a = p.querySelector('.pm-pay'); return JSON.stringify({ text: p.textContent.replace(/ +/g, ' ').slice(0, 3000), href: a && a.href }); })()`));
  log("the unlock sheet:", JSON.stringify(sj));
  check(/\$10/.test(sj.text) && /Alice/.test(sj.text) && sj.href === "https://www.paypal.com/paypalme/lnewman21s/10USD", "the unlock sheet: $10 once, PayPal, and her username for the note");
  // (PayPal: one tap, no form first: the owner's told who; the name they paid with after)
  await A.ev(`(() => { const a = document.querySelector('#sheet-panel .pm-pay'); a.addEventListener('click', (e) => e.preventDefault()); return 1; })()`);
  const formFirst = await A.ev(`(() => { const i = document.querySelector('#sheet-panel .pm-payname'); return !!(i && i.offsetParent); })()`);
  await A.ev(`document.querySelector('#sheet-panel .pm-pay').click(), 1`);
  for (let i = 0; i < 40 && !posted.some((p) => /Alice.* wants Premium/.test(p.content || "")); i++) await sleep(150);
  const tapTold = (posted.find((p) => /wants Premium/.test(p.content || "")) || {}).content || "";
  await sleep(1000);
  const afterShown = await A.ev(`(() => { const i = document.querySelector('#sheet-panel .pm-after .pm-payname'); return !!(i && i.offsetParent); })()`);
  await A.ev(`(() => { const i = document.querySelector('#sheet-panel .pm-payname'); i.value = 'Alice Smith'; document.querySelector('#sheet-panel .pm-sent').click(); return 1; })()`);
  for (let i = 0; i < 40 && !posted.some((p) => /Premium request/.test(p.content || "")); i++) await sleep(150);
  const told = (posted.find((p) => /Premium request/.test(p.content || "")) || {}).content || "";
  const n0 = posted.length;
  await A.ev(`(() => { document.querySelector('#sheet-panel .pm-payname').value = ''; document.querySelector('#sheet-panel .pm-pay').click(); return 1; })()`); await sleep(1500);
  const again = posted.slice(n0).filter((p) => /Premium/.test(p.content || "")).length;
  log("PayPal tapped:", JSON.stringify({ formFirst, tapTold, afterShown, again }), "| then:", JSON.stringify(told));
  check(!formFirst && /Alice/.test(tapTold) && afterShown && !again, "PayPal: one tap, nothing to fill in first; the owner's told at once (not twice)");
  check(/Username:\*\* Alice/.test(told) && /alicephone\\?@example\.com/.test(told) && /PayPal as \*\*Alice Smith/.test(told), "the name they paid with, after: the owner gets it, their username and email");
  const L = JSON.parse(await A.ev(`import('./js/premium.js').then((m) => { const u = 'https://www.paypal.com/paypalme/lnewman21s/10USD'; return JSON.stringify({ android: m.payHref(u, 'Mozilla/5.0 (Linux; Android 15; Pixel 9)', false), home: m.payHref(u, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X)', true), old: m.payHref(u, 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X)', true), safari: m.payHref(u, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X)', false), pc: m.payHref(u, 'Mozilla/5.0 (Windows NT 10.0)', false), other: m.payHref('https://www.paypal.com/ncp/payment/ABC', 'Mozilla/5.0 (Linux; Android 15)', false) }); })`));
  log("PayPal links:", JSON.stringify(L));
  const U = "https://www.paypal.com/paypalme/lnewman21s/10USD";
  check(L.android.startsWith("intent://www.paypal.com/paypalme/lnewman21s/10USD#Intent;scheme=https;package=com.paypal.android.p2pmobile;") && L.android.includes(encodeURIComponent(U)) && L.home === "x-safari-" + U && L.old === U && L.safari === U && L.pc === U && L.other === "https://www.paypal.com/ncp/payment/ABC", "PayPal opens in its own app on Android (the page if it isn't there), in Safari from an iPhone's home screen, and plainly anywhere else");
  // (Cash App: the $cashtag)
  await A.ev(`(() => { document.querySelector('#sheet-panel .pm-method button[data-k="cash"]').click(); const i = document.querySelector('#sheet-panel .pm-payname'); i.value = 'alicecash'; document.querySelector('#sheet-panel .pm-pay').click(); return 1; })()`);
  for (let i = 0; i < 40 && !posted.some((p) => /Cash App as \*\*\\?\$alicecash/.test(p.content || "")); i++) await sleep(150);
  const cashTold = (posted.filter((p) => /Premium request/.test(p.content || "")).pop() || {}).content || "";
  const cashHref = await A.ev(`document.querySelector('#sheet-panel .pm-pay').href`);
  log("Cash App:", JSON.stringify(cashTold), cashHref);
  check(/Cash App as \*\*\\?\$alicecash/.test(cashTold) && cashHref === "https://cash.app/$ThirdEyeDragon999/10", "Cash App: her $cashtag to the owner, and the Cash App link");
  await A.ev(`document.getElementById('sheet').classList.remove('open'), 1`);
  await signed(JSON.stringify({ type: 2, id: "2", token: "t2", application_id: "app1", data: { name: "premium", options: [{ name: "user", value: alice }] }, member: { user: { id: "1", username: "owner" } } }));
  t0 = Date.now();
  const unlocked = await A.until(`import('./js/premium.js').then(m => m.rebassAllowed('a new song'))`, 10000);
  const toastNow = await A.ev(`document.getElementById('toast').textContent`);
  log(`/premium Alice: unlocked on her phone after ${unlocked < 0 ? "never" : Date.now() - t0 + " ms"} | toast: ${toastNow}`);
  check(unlocked >= 0 && /unlocked/i.test(toastNow), "/premium unlocks her phone at once, with a thank-you");
  if (unlocked < 0) { log("bot replied:", replies.map((r) => { try { return JSON.parse(r).content; } catch { return r.slice(0, 200); } }).join(" | ")); log("mod on the server:", JSON.stringify((await hubStore("mod")).d)); log("her phone's premium list:", await A.ev(`localStorage.getItem('fifteam-bans-premium')`), "| live:", await A.ev(`import('./js/hub.js').then(m => m.live.on)`)); }
  // tags: /tag-founder Alice; everyone's feed shows it at once, on her new post and her old one (no phone id on it)
  await signed(JSON.stringify({ type: 2, id: "3", token: "t3", application_id: "app1", data: { name: "tag-founder", options: [{ name: "user", value: alice }] }, member: { user: { id: "1", username: "owner" } } }));
  const tagged = await B.until(`(() => { const t = (id) => { const c = document.querySelector('#so-body .so-post[data-id="' + id + '"]'); return c && c.querySelector('.so-head .tag-founder'); }; return !!(t(${JSON.stringify(post1)}) && t('900000000000000090')); })()`, 10000);
  log(`Ben's feed: Alice's founder tag after ${tagged} ms, on`, await B.ev(`[...document.querySelectorAll('#so-body .so-post')].filter(c => c.querySelector('.tag-founder')).map(c => c.querySelector('.so-text') ? c.querySelector('.so-text').textContent : c.dataset.id).join(' | ')`));
  check(tagged >= 0, "a tag shows for everyone at once, on new and old posts");
  await B.ev(`import('./js/profile.js').then(m => { m.openProfile({ by: ${JSON.stringify(alice)}, user: 'Alice' }); return 1; })`); await sleep(800);
  const pfTag = await B.ev(`(document.querySelector('#sheet-panel .pf-name .tag-founder') || {}).textContent || ''`);
  log("on her page:", pfTag);
  check(pfTag === "FifTeam Founder", "and on her page");
  // Ben reports Alice's post (the post's ⋯ menu), with a reason and his own words: it reaches #reports
  await B.ev(`document.getElementById('sheet').classList.remove('open'), 1`); await sleep(300);
  await B.ev(`[...document.querySelectorAll('#so-body .so-post')].find(p => p.dataset.id === ${JSON.stringify(post1)}).querySelector('.so-more').click(), 1`); await sleep(400);
  const menu = await B.ev(`[...document.querySelectorAll('#sheet-panel .menu-item')].map(b => b.textContent).join(' | ')`);
  log("Ben's ⋯ on Alice's post:", menu);
  await B.ev(`document.querySelector('#sheet-panel .so-report').click(), 1`); await sleep(400);
  await B.ev(`(() => { [...document.querySelectorAll('#sheet-panel .rp-reason')].find(b => b.dataset.k === 'spam').click(); document.querySelector('#sheet-panel .rp-text').value = 'posting the same thing over and over'; document.querySelector('#sheet-panel .rp-send').click(); return 1; })()`);
  for (let i = 0; i < 60 && !reports.length; i++) await sleep(100);
  const toastR = await B.ev(`document.getElementById('toast').textContent`);
  log("in #reports:", (reports[0] || {}).content, "| Ben sees:", toastR);
  const rc = (reports[0] || {}).content || "";
  check(/Report: Spam/.test(rc) && rc.includes("Alice (`alicephone`)") && rc.includes("By:** Ben") && rc.includes("my first rebass picture") && rc.includes("posting the same thing over and over") && /Thanks/.test(toastR), "Ben's report reaches #reports with the reason, the post and his message");
  // ---------------------------------------------------------------- private posts, liked posts, shares, photos in messages
  await A.ev(`document.getElementById('sheet').classList.remove('open'), 1`); await B.ev(`document.getElementById('sheet').classList.remove('open'), 1`); await sleep(300);
  // Alice makes her post private: gone from Ben's feed and her page (as he sees it); in her own Private tab
  await A.ev(`import('./js/social.js').then(m => m.api.setPostPrivate(m.api.state.feed.find(p => p.id === ${JSON.stringify(post1)}), true)).then(() => 1)`);
  const goneForBen = await B.until(`![...document.querySelectorAll('#so-body .so-post')].some(p => p.dataset.id === ${JSON.stringify(post1)})`, 8000);
  await B.ev(`import('./js/profile.js').then(m => { m.openProfile({ by: ${JSON.stringify(alice)}, user: 'Alice' }); return 1; })`); await sleep(700);
  const benSeesHer = await B.ev(`document.getElementById('sheet-panel').textContent`);
  await A.ev(`import('./js/profile.js').then(m => { m.openProfile({ by: ${JSON.stringify(alice)}, user: 'Alice' }); return 1; })`); await sleep(700);
  await A.ev(`[...document.querySelectorAll('#sheet-panel .pf-seg button')].find(b => b.textContent.includes('Private')).click(), 1`); await sleep(400);
  const herPrivate = await A.ev(`[...document.querySelectorAll('#sheet-panel .pf-row')].map(r => r.textContent).join(' | ')`);
  log(`private: gone from Ben's feed after ${goneForBen} ms | Ben's view of her page has it: ${/my first rebass picture/.test(benSeesHer)} | her Private tab: ${herPrivate}`);
  check(goneForBen >= 0 && herPrivate.includes("my first rebass picture") && !/Private ·/.test(benSeesHer), "a private post: only she sees it, in her Private tab");
  // and public again, by holding it down there
  await A.ev(`document.querySelector('#sheet-panel .pf-row').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })), 1`); await sleep(400);
  await A.ev(`document.querySelector('#sheet-panel .so-privacy').click(), 1`);
  const backForBen = await B.until(`(document.getElementById('sheet').classList.remove('open'), [...document.querySelectorAll('#so-body .so-post')].some(p => p.dataset.id === ${JSON.stringify(post1)}))`, 8000);
  log(`held down, made public: back in Ben's feed after ${backForBen} ms`);
  check(backForBen >= 0, "held down on her page: public again");
  // Ben likes it; his likes are his own unless he shows them
  await B.ev(`document.querySelector('#so-body .so-post[data-id="${post1}"] .so-like').click(), 1`); await sleep(1200);
  const tabsOf = async () => { await A.ev(`import('./js/profile.js').then(m => { m.openProfile({ by: ${JSON.stringify(ben)}, user: 'Ben' }); return 1; })`); await sleep(700); return A.ev(`[...document.querySelectorAll('#sheet-panel .pf-seg button')].map(b => b.textContent).join(' | ')`); };
  const before = await tabsOf();
  await B.ev(`document.getElementById('btn-settings').click(), 1`); await sleep(500);
  await B.ev(`document.getElementById('set-lk').click(), 1`);
  for (let i = 0; i < 40 && !(((await hubStore("meta")).d.prefs || {})[ben] || {}).lk; i++) await sleep(200);
  await sleep(800);
  const after = await tabsOf();
  if (after.includes("Liked")) await A.ev(`[...document.querySelectorAll('#sheet-panel .pf-seg button')].find(b => b.textContent.includes('Liked')).click(), 1`);
  await sleep(300);
  const likedList = await A.ev(`[...document.querySelectorAll('#sheet-panel .pf-row')].map(r => r.textContent).join(' | ')`);
  log("Ben's page, as Alice sees it: before", JSON.stringify(before), "| after he shows his likes:", JSON.stringify(after), "|", likedList);
  check(!before.includes("Liked") && after.includes("Liked") && likedList.includes("Alice"), "liked posts: hidden by default; shown on his page once he switches it on");
  // an app from before 2.16 writing the feed and the settings can't undo a private post or the likes setting (the server keeps them)
  await A.ev(`import('./js/social.js').then(m => m.api.setPostPrivate(m.api.state.feed.find(p => p.id === ${JSON.stringify(post1)}), true)).then(() => 1)`);
  const ix = await hubStore("index"), oldFeed = { ...ix.d, posts: ix.d.posts.map(({ priv, shares, ...rest }) => rest) };
  const mt = await hubStore("meta"), oldMeta = { ...mt.d, prefs: Object.fromEntries(Object.entries(mt.d.prefs || {}).filter(([, v]) => v.dm !== "all" || v.priv)) };
  await fetch(`${WK}/v1/store/index?v=${ix.v}`, { method: "PUT", body: JSON.stringify(oldFeed) });
  await fetch(`${WK}/v1/store/meta?v=${mt.v}`, { method: "PUT", body: JSON.stringify(oldMeta) });
  const kept = { priv: (await hubStore("index")).d.posts.find((p) => p.id === post1).priv, lk: (((await hubStore("meta")).d.prefs || {})[ben] || {}).lk };
  log("after an older app's writes:", JSON.stringify(kept));
  check(kept.priv === 1 && kept.lk === 1, "an older app's write can't undo a private post or the likes setting");
  await A.ev(`import('./js/social.js').then(m => m.api.setPostPrivate(m.api.state.feed.find(p => p.id === ${JSON.stringify(post1)}), false)).then(() => 1)`); await sleep(800);
  // Ben shares her post (Send, to Alice herself): she hears about it
  await A.ev(`document.getElementById('sheet').classList.remove('open'), 1`); await B.ev(`document.getElementById('sheet').classList.remove('open'), 1`);
  await A.ev(`(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); return 1; })()`); await sleep(400);
  pushes.length = 0;
  await B.until(`[...document.querySelectorAll('#so-body .so-post')].some(p => p.dataset.id === ${JSON.stringify(post1)})`, 6000);
  await B.ev(`document.querySelector('#so-body .so-post[data-id="${post1}"] .so-send').click(), 1`);
  await B.until(`[...document.querySelectorAll('#sheet-panel .dm-row')].some(r => r.textContent.includes('Alice') && r.querySelector('button.primary'))`, 8000);
  await B.ev(`[...document.querySelectorAll('#sheet-panel .dm-row')].find(r => r.textContent.includes('Alice')).querySelector('button').click(), 1`);
  for (let i = 0; i < 80 && !pushes.some((p) => /Shared/.test(openPush(p.body).body)); i++) await sleep(100);
  const sh = pushes.map((p) => openPush(p.body)).find((n) => /Shared/.test(n.body));
  log("Ben shares her post; to Alice:", JSON.stringify(sh));
  check(!!sh && sh.title === "Ben" && sh.body === "Shared your post" && sh.data.post === post1, "a share notifies the post's owner");
  await A.ev(`(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); return 1; })()`);
  // a photo in a message: Ben picks one (the real picker), Alice sees it in the chat
  await B.ev(`document.getElementById('sheet').classList.remove('open'), 1`); await sleep(200);
  await B.ev(`import('./js/dms.js').then(m => m.openChat(${JSON.stringify(alice)})).then(() => 1)`);
  await B.until(`!!document.querySelector('#sheet-panel .dm-attach')`, 6000);
  // (the chat's header: their page, and ⋯ to report or block)
  await B.ev(`document.querySelector('#sheet-panel .dm-more').click(), 1`); await sleep(300);
  const moreMenu = await B.ev(`[...document.querySelectorAll('.dm-act .menu-item')].map(b => b.textContent).join(' | ')`);
  await B.ev(`[...document.querySelectorAll('.dm-act .menu-item')].find(b => b.textContent === 'Cancel').click(), 1`);
  log("the chat's ⋯:", moreMenu);
  check(moreMenu.includes("See their page") && moreMenu.includes("Report Alice") && moreMenu.includes("Block Alice"), "in a chat: ⋯ to see their page, report or block them");
  await B.send("Page.setInterceptFileChooserDialog", { enabled: true });
  let chooser = null; B.on((m) => { if (m.method === "Page.fileChooserOpened") chooser = m.params; });
  await B.ev(`document.querySelector('#sheet-panel .dm-attach').click(), 1`); await sleep(300); await B.ev(`[...document.querySelectorAll('.media-pick-item')].find((x) => /Choose from your phone/.test(x.textContent)).click(), 1`);
  for (let i = 0; i < 40 && !chooser; i++) await sleep(100);
  const picFile = join(dir, "photo.jpg");
  const png = await B.ev(`(() => { const c = document.createElement('canvas'); c.width = 320; c.height = 240; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 320, 0); gr.addColorStop(0, '#2f78ff'); gr.addColorStop(1, '#bb4dff'); g.fillStyle = gr; g.fillRect(0, 0, 320, 240); g.fillStyle = '#fff'; g.font = 'bold 60px sans-serif'; g.fillText('FT', 110, 140); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; })()`);
  writeFileSync(picFile, Buffer.from(png, "base64"));
  if (chooser) await B.send("DOM.setFileInputFiles", { backendNodeId: chooser.backendNodeId, files: [picFile] });
  await B.send("Page.setInterceptFileChooserDialog", { enabled: false });
  const sentPic = await B.until(`[...document.querySelectorAll('#sheet-panel .dm-bubble.me .dm-pic img')].some(i => i.naturalWidth > 0)`, 15000);
  await A.ev(`import('./js/dms.js').then(m => m.openChat(${JSON.stringify(ben)})).then(() => 1)`);
  const gotPic = await A.until(`[...document.querySelectorAll('#sheet-panel .dm-bubble.them .dm-pic img')].some(i => i.naturalWidth > 0)`, 15000);
  const size = await A.ev(`(() => { const i = [...document.querySelectorAll('#sheet-panel .dm-bubble.them .dm-pic img')].pop(); return i.naturalWidth + 'x' + i.naturalHeight; })()`);
  const bins = [...msgs.values()].flatMap((x) => (x.attachments || []).filter((a) => /^m(\.bin|-x\.mp4)$/.test(a.filename))).map((a) => files.get(new URL(a.url).pathname));
  const sealedOnServer = bins.length > 0 && bins.every((b) => b && !(b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff));
  log(`photo: on Ben's side after ${sentPic} ms, on Alice's after ${gotPic} ms, ${size} | sent sealed: ${sealedOnServer}`);
  check(sentPic >= 0 && gotPic >= 0 && size === "320x240" && sealedOnServer, "a photo sent in a message, sealed, and seen in the chat");
  // the name in the chat opens their page
  await A.ev(`document.querySelector('#sheet-panel .dm-who').click(), 1`); await sleep(600);
  const pageOpen = await A.ev(`!!document.querySelector('#sheet-panel.pf-panel') && document.querySelector('#sheet-panel .pf-name').textContent`);
  log("Alice taps Ben's name in the chat:", pageOpen);
  check(/Ben/.test(pageOpen || ""), "tapping their name in a chat opens their page");
  await A.ev(`document.getElementById('sheet').classList.remove('open'), 1`); await B.ev(`document.getElementById('sheet').classList.remove('open'), 1`);

  // ---------------------------------------------------------------- live streaming
  // Alice can't go live until the owner lets her (/allow streaming); then a Go live button; Ben watches, chats, likes
  const goBtn = `!!document.querySelector('#so-body .so-qlive')`;
  check(!(await A.ev(goBtn)), "nobody can go live until the owner lets them");
  replies.length = 0;
  await signed(JSON.stringify({ type: 2, id: "10", token: "t10", application_id: "app1", data: { name: "allow", options: [{ type: 1, name: "streaming", options: [{ name: "user", value: alice }] }] }, member: { user: { id: "1", username: "owner" } } }));
  const canGo = await A.until(`(location.hash !== '#social' && (location.hash = '#social'), ${goBtn})`, 10000);
  log(`/allow streaming Alice: her Go live button after ${canGo} ms | bot: ${replies.map((r) => { try { return JSON.parse(r).content; } catch { return r; } }).join(" ")}`);
  check(canGo >= 0 && !(await B.ev(goBtn)), "/allow streaming: a Go live button for her (not for Ben)");
  const carl = "carlphone1";
  const carlSub = { ...aliceSub, endpoint: `${ST}/push/carl` };
  const cs = await fetch(`${WK}/v1/push`, { method: "POST", body: JSON.stringify({ tk: idToken(carl), sub: carlSub, prefs: { msg: false, act: false } }) });
  check(cs.status === 200, "(a third phone signs up for notifications, every kind off)");
  pushes.length = 0;
  // (LIVE_WEBM=1: a phone that can't record MP4, so it streams WebM)
  if (process.env.LIVE_WEBM) await A.ev(`(() => { const f = MediaRecorder.isTypeSupported.bind(MediaRecorder); MediaRecorder.isTypeSupported = (t) => !/mp4/.test(t) && f(t); return 1; })()`);
  await A.ev(`(window.confirm = () => true, document.querySelector('#so-body .so-qlive').click(), 1)`);
  const cam = await A.until(`(() => { const v = document.querySelector('.lv .lv-v.on'); return !!v && v.videoWidth > 0 && !!document.querySelector('.lv-pre'); })()`, 10000);
  check(cam >= 0, "Go live: the camera shows, with a title to type and Go live");
  await A.ev(`(() => { document.querySelector('.lv-tin').value = 'Late night bass'; document.querySelector('.lv-pre').requestSubmit(); return 1; })()`);
  const onAir = await A.until(`document.querySelector('.lv-badge').textContent === 'LIVE'`, 8000);
  const inRow = await B.until(`[...document.querySelectorAll('#so-body .lv-prev')].some(b => b.textContent.includes('Alice'))`, 10000);
  log(`live: Alice on air after ${onAir} ms; her preview in Ben's feed after ${inRow} ms`);
  check(onAir >= 0 && inRow >= 0, "she's live: her stream's preview at the top of Ben's feed");
  // everyone's told: Ben (app open) a banner; Carl (app closed, every notification switched off) a notification anyway
  await sleep(1500);
  const banner = (await B.ev(`!!document.getElementById('lv-banner') || /is live/.test(document.getElementById('toast').textContent)`)) ? -1 : 0;
  for (let i = 0; i < 60 && !pushes.some((x) => x.to === "carl"); i++) await sleep(150);
  const carlNote = pushes.filter((x) => x.to === "carl").map((x) => openPush(x.body))[0];
  log(`told: Ben's banner after ${banner} ms | Carl's notification:`, JSON.stringify(carlNote));
  check(banner >= 0, "going live: no box on Ben's open screen (the notification, the LIVE button and the preview tell him)");
  check(!!carlNote && /Alice is live/.test(carlNote.title) && carlNote.data.live === alice, "going live: everyone gets a notification, whatever their settings");
  await B.ev(`(document.getElementById('lv-banner') && document.getElementById('lv-banner').remove(), 1)`);
  // the preview plays in the feed (muted), and LIVE sits at the top of the app on every screen
  const prevPlays = await B.until(`(() => { const c = document.querySelector('#so-body .lv-prev'); const v = c && c.querySelector('.lv-pv.on'); return !!c && c.classList.contains('playing') && !!v && v.currentTime > 0.3 && v.muted; })()`, 15000);
  const chip = await B.ev(`(document.getElementById('lv-chip') || {}).textContent || ''`);
  await B.ev(`(location.hash = '#library', 1)`); await sleep(500);
  const chipElsewhere = await B.ev(`!!document.getElementById('lv-chip') && document.getElementById('lv-chip').offsetWidth > 0`);
  const prevStopped = await B.until(`!document.querySelector('#so-body .lv-prev').classList.contains('playing')`, 4000);
  await B.ev(`(location.hash = '#social', 1)`); await sleep(500);
  log(`preview playing after ${prevPlays} ms | top bar: "${chip}" (on Library too: ${chipElsewhere}) | preview stops off screen: ${prevStopped >= 0}`);
  check(prevPlays >= 0, "the preview at the top of the feed plays the stream (muted)");
  check(/LIVE/.test(chip) && /Alice/.test(chip) && chipElsewhere, "a LIVE button with her name at the top of the app, on every screen");
  check(prevStopped >= 0, "the preview stops when it's not on screen (no data used)");
  const t1 = Date.now();
  await B.ev(`[...document.querySelectorAll('#so-body .lv-prev')].find(b => b.textContent.includes('Alice')).click(), 1`);
  const playing = await B.until(`(() => { const v = document.querySelector('.lv .lv-v.on'); return !!v && !v.paused && v.currentTime > 0.3 && v.videoWidth > 0; })()`, 15000);
  log(`Ben taps it: playing after ${playing < 0 ? "never" : Date.now() - t1 + " ms"} | how: ${await B.ev(`(() => { const v = document.querySelector('.lv .lv-v.on'); return v ? (v.src.startsWith('blob:') ? 'blob ' : '') + v.videoWidth + 'x' + v.videoHeight : 'none'; })()`)}`);
  check(playing >= 0, "Ben watches her stream: the video plays");
  // (smooth: it keeps going, close to live)
  const q0 = await B.ev(`document.querySelector(".lv .lv-v.on").currentTime`); await sleep(6000);
  const q1 = await B.ev(`document.querySelector(".lv .lv-v.on").currentTime`);
  const lag = await B.ev(`(() => { const v = document.querySelector('.lv .lv-v.on'); try { return v.buffered.end(v.buffered.length - 1) - v.currentTime; } catch { return -1; } })()`);
  log(`six seconds on: played ${(q1 - q0).toFixed(2)} s more; ${lag.toFixed(2)} s buffered ahead`);
  check(q1 - q0 > 4.8, "it keeps playing without stalling (one piece straight after another)");
  const fetched = await B.ev(`performance.getEntriesByType('resource').filter((e) => e.name.includes('/v1/stream/seg')).length`);
  log("pieces Ben fetched one request each:", fetched);
  check(fetched === 0, "the pieces come down the live connection (no request for each one)");
  const viewers = await A.until(`document.querySelector('.lv .lv-eye').textContent === '1'`, 6000);
  check(viewers >= 0, "Alice sees 1 watching");
  // the camera: not cropped (a normal 16:9 picture, turned upright by the phone), and flipping while live
  const camSet = await A.ev(`JSON.stringify(document.querySelector('.lv .lv-v.on').srcObject.getVideoTracks()[0].getSettings())`);
  const cam0 = await A.ev(`document.querySelector('.lv .lv-v.on').srcObject.getVideoTracks()[0].label`);
  await A.ev(`document.querySelector('.lv-tools .lv-tool').click(), 1`);
  const flipped = await A.until(`(() => { const v = document.querySelector('.lv .lv-v.on'), t = v.srcObject.getVideoTracks()[0]; return t.readyState === 'live' && t.label !== ${JSON.stringify(cam0)} && !v.classList.contains('mirror') && v.videoWidth > 0; })()`, 8000);
  const cam1 = await A.ev(`document.querySelector('.lv .lv-v.on').srcObject.getVideoTracks()[0].label`);
  // (the flip starts a new recording, its clock from 0: watched as moving or not, every 200 ms for 6 s)
  let prevT = null, still = 0, longest = 0, movingAtEnd = 0;
  for (let i = 0; i < 30; i++) {
    const t = await B.ev(`document.querySelector(".lv .lv-v.on").currentTime`);
    if (prevT != null && t === prevT) { still += 200; longest = Math.max(longest, still); } else still = 0;
    if (i >= 22 && prevT != null && t !== prevT) movingAtEnd++;
    prevT = t; await sleep(200);
  }
  const f0 = 0, f1 = movingAtEnd >= 6 && longest <= 2600 ? 5 : 0;
  log(`camera: ${camSet} | flipped from ${cam0} to ${cam1} after ${flipped} ms; the picture paused at most ${(longest / 1000).toFixed(1)} s, then played on (${movingAtEnd}/7 at the end)`);
  check(JSON.parse(camSet).width >= 1280, "the camera gives a full 16:9 picture (not a cropped, zoomed one)");
  check(flipped >= 0 && f1 - f0 > 3.5, "flipping cameras while live: the other camera opens; the viewer's picture pauses only a moment, then carries on");
  // chat both ways
  await B.ev(`(() => { document.querySelector('.lv-in').value = 'this hits hard'; document.querySelector('.lv-bar').requestSubmit(); return 1; })()`);
  const said = await A.until(`[...document.querySelectorAll('.lv-msg')].some(m => m.textContent === 'Ben this hits hard')`, 6000);
  await A.ev(`(() => { document.querySelector('.lv-bar .lv-in').value = 'thanks Ben!'; document.querySelector('.lv-bar').requestSubmit(); return 1; })()`);
  const back2 = await B.until(`[...document.querySelectorAll('.lv-msg')].some(m => m.textContent === 'Alice thanks Ben!')`, 6000);
  log(`chat: Ben's message on Alice's screen after ${said} ms; hers on his after ${back2} ms`);
  check(said >= 0 && back2 >= 0, "chat: messages go both ways, at the bottom of the stream");
  await B.ev(`(() => { const i = document.querySelector('.lv-in'); i.focus(); i.value = 'yo @Ali'; i.setSelectionRange(7, 7); i.dispatchEvent(new Event('input')); return 1; })()`); await sleep(300);
  const sugg = await B.ev(`[...document.querySelectorAll('.mn-box .mn-row')].map((r) => r.textContent).join(' | ')`);
  await B.ev(`(() => { const r = document.querySelector('.mn-box .mn-row'); r && r.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); return 1; })()`); await sleep(200);
  const filled = await B.ev(`document.querySelector('.lv-in').value`);
  await sleep(1100);
  await B.ev(`(() => { const i = document.querySelector('.lv-in'); i.value += 'this is fire'; document.querySelector('.lv-bar').requestSubmit(); return 1; })()`);
  const linked = await A.until(`[...document.querySelectorAll('.lv-msg .mention')].some((m) => m.textContent === '@Alice')`, 6000);
  log(`@ in the chat: suggested "${sugg}" | picked: "${filled}" | a link on Alice's screen after ${linked} ms`);
  check(/Alice/.test(sugg) && filled === "yo @Alice " && linked >= 0, "@names: suggested while typing, and highlighted (tappable) once sent");
  // likes: hearts and the count, on both
  await B.ev(`(() => { const l = document.querySelector('.lv-like'); l.click(); return 1; })()`); await sleep(250);
  await B.ev(`document.querySelector('.lv-like').click(), 1`);
  const likes = await A.until(`document.querySelector('.lv .lv-likes').textContent === '2' && document.querySelectorAll('.lv-fh').length > 0`, 6000);
  log(`likes: on Alice's screen after ${likes} ms (${await A.ev(`document.querySelector('.lv .lv-likes').textContent`)})`);
  check(likes >= 0, "likes: hearts float up on her screen, the count goes up");
  // she takes a message down
  const mid = await A.ev(`[...document.querySelectorAll('.lv-msg')].find(m => m.textContent.includes('this hits hard')).dataset.id`);
  const sid = await A.ev(`import('./js/live.js').then(m => m.streamsNow().find(s => s.by === ${JSON.stringify(alice)}).id)`);
  await A.ev(`import('./js/hub.js').then(m => m.liveSend({ t: 'unsay', s: ${JSON.stringify(sid)}, id: ${JSON.stringify(mid)} }))`);
  const gone = await B.until(`![...document.querySelectorAll('.lv-msg')].some(m => m.textContent.includes('this hits hard'))`, 5000);
  check(gone >= 0, "the streamer can take a chat message down (gone for everyone)");
  // how close to live, and the pace (one recording, one timeline: nothing to stitch)
  const st1 = JSON.parse(await B.ev(`import('./js/live.js').then((m) => JSON.stringify(m.liveStats()))`));
  const recAt = await A.ev(`window.__liveRecAt`), bt = await B.ev(`document.querySelector(".lv .lv-v.on").currentTime`);
  const behindLive = (Date.now() - recAt) / 1000 - bt;
  log(`close to live: ${behindLive.toFixed(2)} s behind the camera (${st1.lag.toFixed(2)} s of video in hand, playing at ${st1.rate}x)`);
  check(behindLive < 3, "it plays within about two seconds of the camera");
  // ---- nobody's kicked: whatever drops, the stream carries on for the viewer
  const plays = (ms) => B.until(`(() => { const v = document.querySelector('.lv .lv-v.on'); if (!v) return false; const t = v.currentTime; return new Promise((r) => setTimeout(() => r(v.currentTime > t + 0.3 && !v.paused), 600)); })()`, ms);
  const endedShown = () => B.ev(`/has ended/.test((document.querySelector('.lv .lv-wait') || {}).textContent || '')`);
  // (1) the viewer's connection drops: back in seconds, the video carries on
  await B.ev(`import('./js/hub.js').then((m) => { m.live.ws.close(); return 1; })`);
  const r1 = await plays(15000);
  log(`Ben's connection dropped: playing again after ${r1} ms`);
  check(r1 >= 0 && !(await endedShown()), "the viewer's connection drops: back within seconds, still watching (not kicked)");
  // (2) the viewer's connection goes quiet without closing (a phone switching networks): noticed, and a fresh one
  await B.ev(`import('./js/hub.js').then((m) => { m.live.ws.onmessage = () => {}; return 1; })`);
  // (what was already in hand plays out first: the picture stops, then the app has to notice)
  const stopped = await B.until(`(() => { const v = document.querySelector('.lv .lv-v.on'); const t = v.currentTime; return new Promise((r) => setTimeout(() => r(v.currentTime === t), 700)); })()`, 10000);
  const t2 = Date.now(); const r2 = (await plays(30000)) >= 0 ? Date.now() - t2 : -1;
  log(`(the picture stopped after ${stopped} ms)`);
  log(`Ben's connection went silent: playing again after ${r2} ms`);
  check(r2 >= 0 && !(await endedShown()), "the viewer's connection goes silent: noticed, reconnected, still watching");
  // (3) the streamer goes back by accident (the back gesture or button): asked first; kept, the stream carries on
  await A.ev(`(window.__asked = 0, window.confirm = () => { window.__asked++; return false; }, history.back(), 1)`); await sleep(1500);
  const asked = await A.ev(`window.__asked`), stillLive = await A.ev(`document.querySelector('.lv-badge').textContent`);
  const r3 = await plays(5000);
  log(`Alice's back by accident: asked ${asked} time(s); her badge "${stillLive}"; Ben still playing: ${r3 >= 0}`);
  check(asked === 1 && stillLive === "LIVE" && r3 >= 0 && !(await endedShown()), "the streamer's back gesture by accident: asked first, and kept, the stream carries on for everyone");
  await A.ev(`(window.confirm = () => true, 1)`);
  // (4) the streamer's upload stops for 16 seconds (a weak signal): viewers see it reconnecting, never "ended"; then it plays on
  await A.ev(`import('./js/hub.js').then((m) => { const ws = m.live.ws, send = ws.send.bind(ws); window.__drop = true; ws.send = (d) => (typeof d === 'string' || !window.__drop ? send(d) : undefined); return 1; })`);
  let sawWait = false, sawEnd = false;
  for (let i = 0; i < 32; i++) { await sleep(500); const w = await B.ev(`(document.querySelector('.lv .lv-wait') || {}).textContent || ''`); if (/Reconnecting/.test(w)) sawWait = true; if (/has ended/.test(w)) sawEnd = true; }
  await A.ev(`(window.__drop = false, 1)`);
  const r4 = await plays(15000);
  log(`Alice's upload stopped 16 s: Ben saw "Reconnecting": ${sawWait}, "ended": ${sawEnd}; playing again after ${r4} ms`);
  check(sawWait && !sawEnd && r4 >= 0, "the streamer's connection drops for a while: viewers see it reconnecting (not ended), then it plays on");
  // (5) the server restarts mid-stream: the stream's still there after; both phones reconnect; Ben watches on
  spawn("taskkill", ["/pid", String(dev.pid), "/t", "/f"], { stdio: "ignore", shell: true });
  await sleep(2500);
  dev = startDev();
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${WK}/v1/streams`)).ok) break; } catch {} await sleep(500); }
  let endDuring = false;
  const r5 = await (async () => { const t0 = Date.now(); while (Date.now() - t0 < 45000) { if (await endedShown()) endDuring = true; if ((await plays(1500)) >= 0) return Date.now() - t0; } return -1; })();
  const listAfter = await (await fetch(`${WK}/v1/streams`)).json().catch(() => null);
  log(`the server restarted: Ben playing again after ${r5} ms; "ended" shown: ${endDuring}; live after: ${JSON.stringify(listAfter)}`);
  check(r5 >= 0 && !endDuring, "the server restarts mid-stream: the stream carries on (not ended), the viewer watches on");
  // a phone that can't play live video: said so (not a black screen)
  await B.ev(`document.querySelector('.lv-x').click(), 1`); await sleep(500);
  await B.ev(`(window.MediaSource = undefined, window.ManagedMediaSource = undefined, [...document.querySelectorAll('#so-body .lv-prev')].find(b => b.textContent.includes('Alice')).click(), 1)`);
  const noMse = await B.until(`/can't play live video/.test(document.querySelector('.lv .lv-wait').textContent)`, 8000);
  log("without Media Source:", noMse >= 0 ? "told to update" : await B.ev(`document.querySelector('.lv .lv-wait').textContent`));
  check(noMse >= 0, "a phone that can't play live video is told to update (not left on a black screen)");
  // she ends it: Ben is told, the circle goes
  await A.ev(`document.querySelector('.lv-x').click(), 1`);
  const ended = await B.until(`/has ended/.test(document.querySelector('.lv-wait').textContent)`, 8000);
  const rowGone = await B.until(`(document.querySelector('.lv') && document.querySelector('.lv-wait button') && document.querySelector('.lv-wait button').click(), !document.querySelector('#so-body .lv-prev') && !document.getElementById('lv-chip'))`, 8000);
  log(`ended: Ben told after ${ended} ms; the circle gone after ${rowGone} ms`);
  check(ended >= 0 && rowGone >= 0, "she ends it: Ben sees it's ended; the preview and the LIVE button go");
  // /streamers, then /allow streaming remove
  replies.length = 0;
  await signed(JSON.stringify({ type: 2, id: "11", token: "t11", application_id: "app1", data: { name: "streamers" }, member: { user: { id: "1", username: "owner" } } }));
  for (let i = 0; i < 40 && !replies.length; i++) await sleep(150);
  const sl = replies.map((r) => { try { return JSON.parse(r).content; } catch { return r; } }).join(" ");
  await signed(JSON.stringify({ type: 2, id: "12", token: "t12", application_id: "app1", data: { name: "allow", options: [{ type: 1, name: "streaming", options: [{ name: "user", value: alice }, { name: "remove", value: true }] }] }, member: { user: { id: "1", username: "owner" } } }));
  const noGo = await A.until(`!document.querySelector('#so-body .so-qlive')`, 10000);
  log("/streamers:", JSON.stringify(sl), "| removed: Go live gone after", noGo, "ms");
  check(/alicephone/.test(sl) && /1 of 1 allowed/.test(sl) && noGo >= 0, "/streamers lists who may go live; /allow streaming remove takes it away");
  // only allowed people: a phone that isn't can't start one on the server either
  const forged = await fetch(`${WK}/v1/stream/start`, { method: "POST", body: JSON.stringify({ tk: idToken(ben), title: "x" }) });
  check(forged.status === 403, "the server refuses a stream from anyone not allowed");
  // ---------------------------------------------------------------- the library on every device
  // Alice adds a lossless song on her phone; on her computer (the same account) it's in her library, plays (fetched
  // then), and is the same file bit for bit; removed on her phone, it goes from the computer too
  await A.ev(`document.getElementById('sheet').classList.remove('open'), 1`);
  const made = await A.ev(`(async () => {
    const sr = 44100, n = sr * 2, b = new DataView(new ArrayBuffer(44 + n * 4));
    const w = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); b.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 2, true); b.setUint32(24, sr, true); b.setUint32(28, sr * 4, true); b.setUint16(32, 4, true); b.setUint16(34, 16, true); w(36, 'data'); b.setUint32(40, n * 4, true);
    for (let i = 0; i < n; i++) { const v = Math.round(9000 * Math.sin(2 * Math.PI * 55 * i / sr)); b.setInt16(44 + i * 4, v, true); b.setInt16(46 + i * 4, v, true); }
    const f = new File([b.buffer], 'Sync Test.wav', { type: 'audio/wav' });
    const lib = await import('./js/library.js'); await lib.importFiles([f]);
    const t = lib.library.all().find((x) => x.title === 'Sync Test' || x.fileName === 'Sync Test.wav');
    const d = new Uint8Array(await f.arrayBuffer()); let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) >>> 0;
    return JSON.stringify({ id: t && t.id, q: t && t.q, size: f.size, hash: h });
  })()`);
  const mine = JSON.parse(made);
  log("on Alice's phone:", made);
  const upped = await A.until(`import('./js/library.js').then((m) => { const t = m.library.all().find((x) => x.id === ${JSON.stringify(mine.id)}); return !!(t && t.cloud); })`, 20000);
  const sealedUp = [...msgs.values()].filter((m) => (m.attachments || []).some((x) => x.filename === "l0-x.mp4"));
  const plainInStore = sealedUp.some((m) => { const f = files.get(new URL(m.attachments[0].url).pathname); return f && f.subarray(0, 4).toString() === "RIFF"; });
  log(`uploaded after ${upped} ms: ${sealedUp.length} sealed part(s); readable on the file service: ${plainInStore}`);
  check(upped >= 0 && sealedUp.length >= 1 && !plainInStore && mine.q && mine.q.lossless && mine.q.codec === "WAV", "a lossless song added on the phone goes up to the account, sealed (its quality read: lossless WAV)");
  // her computer: the same account
  // her picture, set on her phone (before her computer has ever opened the app)
  await A.ev(`(() => { const c = document.createElement('canvas'); c.width = c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#e0337a'; g.fillRect(0, 0, 40, 40); g.fillStyle = '#fff'; g.fillRect(10, 10, 20, 20); localStorage.setItem('fifteam-social-avatar', c.toDataURL('image/jpeg', 0.9)); localStorage.removeItem('fifteam-social-avatar-sent'); return 1; })()`);
  await A.send("Page.reload", { ignoreCache: false }); await sleep(3500);
  const picUp = async () => { const p = (await hubStore("index")).d.profiles; return !!(p[alice] && p[alice].av); };
  for (let i = 0; i < 60 && !(await picUp()); i++) await sleep(250);
  check(await picUp(), "her picture, set on her phone, on her profile");
  const PC = await phone(alice, "Alice");
  const seen = await PC.until(`import('./js/library.js').then((m) => { const t = m.library.all().find((x) => x.id === ${JSON.stringify(mine.id)}); return !!(t && t.remote); })`, 20000);
  const row = await PC.ev(`(location.hash = '#library', new Promise((r) => setTimeout(() => r((document.querySelector('#lib-list .item[data-id="${mine.id}"]') || {}).textContent || ''), 600)))`);
  log(`on her computer after ${seen} ms: "${row}"`);
  check(seen >= 0 && /Lossless/i.test(row), "on her other device (same account): the song's in her library, marked lossless");
  await PC.ev(`import('./js/player.js').then((m) => { m.player.playFrom([${JSON.stringify(mine.id)}], ${JSON.stringify(mine.id)}); return 1; })`);
  const got = await PC.until(`import('./js/library.js').then((m) => { const t = m.library.all().find((x) => x.id === ${JSON.stringify(mine.id)}); return !!(t && !t.remote); })`, 20000);
  const same = await PC.ev(`(async () => { const st = await import('./js/store.js'); const b = await st.getBlob(${JSON.stringify(mine.id)}); if (!b) return 'none'; const d = new Uint8Array(await b.arrayBuffer()); let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) >>> 0; return d.length + ':' + h; })()`);
  const npq = await PC.ev(`(document.getElementById('np-q') || {}).textContent || ''`);
  log(`played on the computer: fetched after ${got} ms; same file: ${same === mine.size + ":" + mine.hash} | player says: "${npq}"`);
  check(got >= 0 && same === mine.size + ":" + mine.hash && /LOSSLESS/.test(npq), "played there: fetched and opened, bit for bit the same file; the player shows it's lossless");
  // removed on her phone: gone from the computer too
  await A.ev(`(async () => { const st = await import('./js/store.js'); const lib = await import('./js/library.js'); const cl = await import('./js/cloud.js'); await st.deleteTrack(${JSON.stringify(mine.id)}); await cl.removeSong(${JSON.stringify(mine.id)}); await lib.library.refresh(); return 1; })()`);
  await PC.ev(`import('./js/cloud.js').then(async (cl) => { const lib = await import('./js/library.js'); await cl.sync(() => lib.library.refresh()); return 1; })`);
  const goneThere = await PC.until(`import('./js/library.js').then((m) => !m.library.all().some((x) => x.id === ${JSON.stringify(mine.id)}))`, 10000);
  check(goneThere >= 0, "removed on her phone: gone from her other device too");
  // her messages: the conversation with Ben (sealed on her phone) opens on her computer, and what she sends from there
  // opens on her phone and Ben's
  const keys = async () => (await hubStore("index")).d.profiles[alice];
  await PC.ev(`document.getElementById('sheet').classList.remove('open'), location.hash = '#social', 1`);
  await PC.ev(`import('./js/dms.js').then(m => m.openChat(${JSON.stringify(ben)})).then(() => 1)`);
  const both = await PC.until(`(() => { const t = [...document.querySelectorAll('#sheet-panel .dm-bubble')].map(b => b.textContent).join(' | '); return t.includes('nice picture') && t.includes('thanks Ben'); })()`, 15000);
  const pcSays = await PC.ev(`[...document.querySelectorAll('#sheet-panel .dm-bubble')].map(b => b.textContent).join(' | ')`);
  log(`Alice's computer, the chat with Ben after ${both} ms: "${pcSays.slice(0, 160)}" | her profile's key: ${JSON.stringify(await keys()).slice(0, 80)}…`);
  check(both >= 0 && !/sealed message/i.test(pcSays), "on her computer (same account): her messages with Ben open, both his and hers (no \"sealed message\")");
  await PC.ev(`(() => { const f = document.querySelector('#sheet-panel .dm-form'); f.querySelector('input').value = 'typed on my computer'; f.requestSubmit(); return 1; })()`);
  await B.ev(`import('./js/dms.js').then(m => m.openChat(${JSON.stringify(alice)})).then(() => 1)`);
  const onBen = await B.until(`[...document.querySelectorAll('#sheet-panel .dm-bubble')].some(b => b.textContent.includes('typed on my computer'))`, 10000);
  await A.ev(`import('./js/dms.js').then(m => m.openChat(${JSON.stringify(ben)})).then(() => 1)`);
  const onPhone = await A.until(`[...document.querySelectorAll('#sheet-panel .dm-bubble')].some(b => b.textContent.includes('typed on my computer'))`, 10000);
  log(`sent from her computer: on Ben's phone after ${onBen} ms, on her own phone after ${onPhone} ms`);
  check(onBen >= 0 && onPhone >= 0, "sent from her computer: Ben reads it, and so does her phone");
  // her picture on her computer, from her phone
  const pcPic = await PC.until(`(localStorage.getItem('fifteam-social-avatar') || '').startsWith('data:image/jpeg')`, 10000);
  const samePic = await PC.ev(`localStorage.getItem('fifteam-social-avatar-sent')`) === (await keys()).av;
  log(`her picture on her computer after ${pcPic} ms (the same one: ${samePic})`);
  check(pcPic >= 0 && samePic, "her profile picture (set on her phone) shows on her computer");
  PC.close();
  // a profile background: Alice puts one up; Ben opens her page and it's behind it
  const bgOk = await A.ev(`(async () => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#2266ff'; g.fillRect(0, 0, 600, 400); const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8)); const m = await import('./js/social.js'); return await m.api.setBackground(new File([b], 'bg.jpg', { type: 'image/jpeg' })); })()`);
  const bgId = async () => ((await hubStore("index")).d.profiles[alice] || {}).bg;
  for (let i = 0; i < 40 && !(await bgId()); i++) await sleep(250);
  await B.ev(`document.getElementById('sheet').classList.remove('open'), 1`);
  await B.until(`import('./js/social.js').then(async (m) => { await m.api.ensureProfiles(true); return !!(m.api.state.profiles[${JSON.stringify(alice)}] || {}).bg; })`, 15000);
  await B.ev(`import('./js/profile.js').then((m) => { m.openProfile({ by: ${JSON.stringify(alice)}, user: 'Alice' }); return 1; })`);
  const bgShown = await B.until(`(() => { const p = document.querySelector('#sheet.open #sheet-panel.pf-panel'); return !!(p && p.classList.contains('has-bg') && p.style.backgroundImage.includes('url(')); })()`, 10000);
  const bgKept = await (async () => { const before = await bgId(); await A.ev(`import('./js/social.js').then(m => m.setName('Alice')).then(() => 1)`); await sleep(1500); return before && (await bgId()) === before; })();
  log(`background: set ${bgOk}, on her profile ${await bgId()}, on Ben's view of her page after ${bgShown} ms; kept when her profile's saved again: ${bgKept}`);
  check(bgOk && bgShown >= 0 && bgKept, "a profile background: put up, shown behind her page for others, and kept when the rest of her profile changes");

  log("errors:", [...A.errors, ...B.errors].filter((e) => !/favicon|ERR_|Failed to load resource/i.test(e)).join(" | ").slice(0, 600) || "none");
} catch (e) { log("STOPPED:", e.stack); fails++; }
finally {
  try { if (A) A.close(); if (B) B.close(); } catch {}
  srv.close(); site.kill();
  spawn("taskkill", ["/pid", String(dev.pid), "/t", "/f"], { stdio: "ignore", shell: true });
  if (fails && /error|✘/i.test(out)) log("wrangler said:" + NL + out.split(NL).filter((l) => /error|✘|exception/i.test(l)).slice(0, 12).join(NL));
  setTimeout(() => { try { rmSync(dir, { recursive: true, force: true }); } catch {} log(fails ? `FAIL (${fails})` : "PASS"); process.exit(fails ? 1 : 0); }, 1500);
}
