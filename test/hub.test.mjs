// node test/hub.test.mjs - the FifTeam server (tools/bot/hub.mjs and worker.mjs) in Cloudflare's own runtime on this PC
// (wrangler dev), against stand-ins served here: the feed service, its files, Firebase's signing keys, a push service
// and Discord's reply address. Checks: the stores in one request, changes taken only on the latest version, nothing
// for phones to write in the bot's stores, the copy back to the feed service, what an older app writes there merged in,
// the live connection, push notifications (encrypted for the phone, checked here by decrypting them), no push while the
// app is on screen, files for many posts at once, the unlock request, and the bot's /premium through the server.
import { spawn, execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { generateKeyPairSync, createSign, createECDH, createHmac, createDecipheriv, randomBytes, sign as edSign, createPublicKey, verify as cverify } from "node:crypto";
// (every temp folder this test makes: deleted when it ends, however it ends)
const tmps = [];
const tmpDir = (prefix) => { const d = mkdtempSync(join(tmpdir(), prefix)); tmps.push(d); return d; };
process.on("exit", () => { for (const d of tmps) { try { rmSync(d, { recursive: true, force: true }); } catch {} } });

const HERE = dirname(fileURLToPath(import.meta.url)), BOT = join(HERE, "..", "tools", "bot");
const P = 8795, W = 8796, ST = `http://127.0.0.1:${P}`, WK = `http://127.0.0.1:${W}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${what}`); if (!ok) fails++; };
const b64u = (b) => Buffer.from(b).toString("base64url");

// ---------------------------------------------------------------------------------------------------- the stand-ins
const HOOK = "111", TOKEN = "hooktoken", PROJECT = "test-proj";
const msgs = new Map(), files = new Map(), pushes = [], replies = [], posted = [], payments = [], reports = [], requests = [], made = [];
let nextId = 900000000000001000;
const attach = (id, name, text) => { const url = `https://cdn.discordapp.com/attachments/1/${id}/${name}?ex=${Math.floor(Date.now() / 1000 + 86400).toString(16)}&is=0&hm=${Math.random().toString(16).slice(2)}`; files.set(`/attachments/1/${id}/${name}`, Buffer.from(text)); return { id: String(Math.random()).slice(2), filename: name, url }; };
const store = (id, name, data) => msgs.set(id, { id, attachments: [attach(id, name, JSON.stringify(data))] });
const read = (id) => { const a = msgs.get(id).attachments[0]; return JSON.parse(files.get(new URL(a.url).pathname).toString()); };
const IDS = { index: "900000000000000001", dm: "900000000000000002", meta: "900000000000000003", presence: "900000000000000004", mod: "900000000000000005", links: "900000000000000006", market: "900000000000000007", accounts: "900000000000000008", events: "900000000000000009", stories: "900000000000000012" };
const alice = "alicephone1", ben = "benphone001";
const cara = "caraphone01";
const post1 = "900000000000000100", pic = "900000000000000200";
store(IDS.index, "feed.json", { v: 1, posts: [{ id: post1, at: Date.now() - 60e3, user: "Alice", by: alice, text: "my rebass", likes: [], comments: [], image: true }], profiles: { [alice]: { name: "Alice", at: 1 }, [ben]: { name: "Ben", at: 1 } } });
store(IDS.dm, "dm.json", { v: 1, msgs: [] });
store(IDS.meta, "meta.json", { v: 1, votes: {}, follows: {}, about: {} });
store(IDS.presence, "presence.json", { v: 1, on: {} });
store(IDS.mod, "mod.json", { v: 1, bans: {}, nopic: {}, badges: {} });
store(IDS.links, "links.json", { v: 1, links: {} });
store(IDS.market, "market.json", { v: 1, items: [] });
store(IDS.events, "events.json", { v: 1, items: [] });
store(IDS.accounts, "accounts.json", { v: 1, a: {} });
// (Stories: one from yesterday, its picture still up)
const oldStory = "900000000000000400";
store(IDS.stories, "stories.json", { v: 1, items: [{ id: oldStory, by: ben, user: "Ben", at: Date.now() - 26 * 3600e3, cap: "" }] });
msgs.set(oldStory, { id: oldStory, attachments: [attach(oldStory, "story.jpg", "jpeg-bytes")] });
msgs.set(post1, { id: post1, attachments: [attach(post1, "picture.jpg", "jpeg-bytes")] });
msgs.set(pic, { id: pic, attachments: [attach(pic, "avatar.jpg", "jpeg")] });

// Firebase: tokens signed with a test key (the server checks them against these keys)
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
function idToken(phone, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64u(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" })), p = b64u(JSON.stringify({ iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: "uid-" + phone, iat: now, exp: now + 3600, name: "ft:" + phone, email: phone + "@example.com", email_verified: true, ...extra }));
  const s = createSign("RSA-SHA256").update(`${h}.${p}`).sign(rsa.privateKey);
  return `${h}.${p}.${b64u(s)}`;
}
// the notifications' keys (VAPID), Discord's (Ed25519), and the bot's (ECDH, for sealed emails)
const vapid = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const vapidJwk = await crypto.subtle.exportKey("jwk", vapid.privateKey);
const vapidPub = b64u(new Uint8Array(await crypto.subtle.exportKey("raw", vapid.publicKey)));
const ed = generateKeyPairSync("ed25519"), edPub = ed.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
const botKey = await crypto.subtle.exportKey("jwk", (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"])).privateKey);
// a phone's push sign-up (a browser's keys)
function browserSub(name) { const e = createECDH("prime256v1"); e.generateKeys(); const auth = randomBytes(16); return { ecdh: e, auth, sub: { endpoint: `${ST}/push/${name}`, keys: { p256dh: b64u(e.getPublicKey()), auth: b64u(auth) } } }; }
/** A push, opened the way a browser does (RFC 8291). */
function openPush(b, body) {
  const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const shared = b.ecdh.computeSecret(asPub), ua = b.ecdh.getPublicKey();
  const hmac = (k, d) => createHmac("sha256", k).update(d).digest();
  const ikm = hmac(hmac(b.auth, shared), Buffer.concat([Buffer.from("WebPush: info\0"), ua, asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from("Content-Encoding: aes128gcm\0"), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from("Content-Encoding: nonce\0"), Buffer.from([1])])).subarray(0, 12);
  const d = createDecipheriv("aes-128-gcm", cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  let end = plain.length - 1; while (end > 0 && plain[end] === 0) end--;
  if (plain[end] !== 2) throw new Error("no last-record mark");
  return JSON.parse(plain.subarray(0, end).toString());
}
function multipart(body, ctype) {
  const bnd = /boundary=(.+)$/.exec(ctype)[1], parts = {}, sep = Buffer.from("--" + bnd);
  let i = body.indexOf(sep);
  while (i >= 0) {
    const next = body.indexOf(sep, i + sep.length); if (next < 0) break;
    const part = body.subarray(i + sep.length + 2, next - 2), he = part.indexOf("\r\n\r\n");
    const head = part.subarray(0, he).toString(), name = /name="([^"]+)"/.exec(head)[1], file = /filename="([^"]+)"/.exec(head);
    parts[name] = { data: part.subarray(he + 4), filename: file && file[1] };
    i = next;
  }
  return parts;
}
const resets = [];
const cfg = { hook: HOOK, key: Buffer.from(TOKEN.split("").reverse().join("")).toString("base64"), ...IDS, auth: "x.y", firebase: { apiKey: "k", projectId: PROJECT }, push: vapidPub, api: WK };
const srv = createServer((req, res) => {
  const chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => {
    const body = Buffer.concat(chunks), u = new URL(req.url, ST), send = (code, obj, type = "application/json") => { res.writeHead(code, { "Content-Type": type }); res.end(typeof obj === "string" || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj)); };
    if (u.pathname === "/config.json") return send(200, cfg);
    if (u.pathname === "/jwks") return send(200, { keys: [jwk] });
    if (u.pathname === "/auth/sendOobCode") { resets.push({ key: u.searchParams.get("key"), ...JSON.parse(body.toString()) }); return send(200, { email: "x" }); }
    if (u.pathname.startsWith("/cdn/")) { const f = files.get(u.pathname.slice(4)); return f ? send(200, f, "application/octet-stream") : send(404, "no"); }
    if (u.pathname.startsWith("/push/")) { pushes.push({ to: u.pathname.slice(6), headers: req.headers, body }); return send(u.pathname.endsWith("gone") ? 410 : 201, ""); }
    if (u.pathname === "/api/v10/attachments/refresh-urls") { const { attachment_urls } = JSON.parse(body.toString()); return send(200, { refreshed_urls: attachment_urls.map((x) => ({ original: x, refreshed: x.replace(/ex=[0-9a-f]+/, "ex=" + Math.floor(Date.now() / 1000 + 86400).toString(16)) })) }); }
    if (u.pathname.startsWith("/api/v10/webhooks/app1/")) { replies.push({ method: req.method, body: body.toString() }); return send(200, {}); }
    if (u.pathname === "/api/v10/guilds/1/channels" && req.method === "POST") { const j = JSON.parse(body.toString()); made.push(j); return send(201, { id: "53", type: 0, name: j.name }); }
    if (u.pathname === "/api/v10/guilds/1/channels") return send(200, [{ id: "50", type: 0, name: "general" }, { id: "51", type: 0, name: "payments" }, { id: "52", type: 0, name: "reports" }, ...made.map((m) => ({ id: "53", type: 0, name: m.name }))]);
    if (u.pathname === "/api/v10/channels/53/messages" && req.method === "POST") { requests.push(JSON.parse(body.toString())); return send(200, { id: "3" }); }
    if (u.pathname === "/api/v10/channels/52/messages" && req.method === "POST") { reports.push(JSON.parse(body.toString())); return send(200, { id: "2" }); }
    if (u.pathname === "/api/v10/channels/51/messages" && req.method === "POST") { payments.push({ auth: req.headers.authorization, ...JSON.parse(body.toString()) }); return send(200, { id: "1" }); }
    const base = `/api/v10/webhooks/${HOOK}/${TOKEN}`;
    if (!u.pathname.startsWith(base)) return send(404, { message: "Unknown Webhook" });
    const rest = u.pathname.slice(base.length), m = /^\/messages\/(\d+)$/.exec(rest);
    if (req.method === "GET" && rest === "") return send(200, { guild_id: "1" });
    if (req.method === "GET" && m) return msgs.has(m[1]) ? send(200, msgs.get(m[1])) : send(404, { message: "Unknown Message" });
    if (req.method === "DELETE" && m) { msgs.delete(m[1]); return send(204, ""); }
    if (req.method === "PATCH" && m) { const parts = multipart(body, req.headers["content-type"]); const f = parts["files[0]"]; msgs.set(m[1], { id: m[1], attachments: [attach(m[1], f.filename, f.data)] }); return send(200, msgs.get(m[1])); }
    if (req.method === "POST" && rest === "") { const id = String(nextId++); const j = /json/.test(req.headers["content-type"] || "") ? JSON.parse(body.toString()) : {}; posted.push(j); msgs.set(id, { id, content: j.content, attachments: [] }); return send(200, msgs.get(id)); }
    send(405, {});
  });
}).listen(P);

// ---------------------------------------------------------------------------------------------------- the server
const dir = tmpDir("ft-hub-");
for (const f of ["core.mjs", "hub.mjs", "worker.mjs"]) copyFileSync(join(BOT, f), join(dir, f));
writeFileSync(join(dir, "wrangler.toml"), `name = "fifteam-hub-test"\nmain = "worker.mjs"\ncompatibility_date = "2025-06-01"\n[[durable_objects.bindings]]\nname = "HUB"\nclass_name = "Hub"\n[[migrations]]\ntag = "v1"\nnew_sqlite_classes = ["Hub"]\n[[r2_buckets]]\nbinding = "SONGS"\nbucket_name = "fifteam-songs"\n[[kv_namespaces]]\nbinding = "NOTES"\nid = "0123456789abcdef0123456789abcdef"\n`);
// (the private song store, on this PC: one small song in it)
const songBytes = Buffer.alloc(300000); songBytes.write("fLaC"); for (let i = 4; i < songBytes.length; i++) songBytes[i] = (i * 31) & 255;
writeFileSync(join(dir, "test-song.flac"), songBytes);
execSync(`npx -y wrangler@4 r2 object put fifteam-songs/test-song.flac --file test-song.flac --content-type audio/flac --local --persist-to "${join(dir, "state")}"`, { cwd: dir, stdio: "ignore" });
writeFileSync(join(dir, ".dev.vars"), [`PUBLIC_KEY=${edPub}`, `CONFIG_URL=${ST}/config.json`, `DISCORD_API=${ST}/api/v10`, `CDN_BASE=${ST}/cdn`, `FIREBASE_JWKS=${ST}/jwks`, `FIREBASE_AUTH=${ST}/auth/`, `REPLY_API=${ST}/api/v10`, `BOT_TOKEN=test`, `VAPID_KEY='${JSON.stringify(vapidJwk)}'`, `BOT_KEY='${JSON.stringify(botKey)}'`, `APK_KEY=apktestkey0123456789abcdefABCDEF`].join("\n") + "\n");
const dev = spawn("npx", ["-y", "wrangler@4", "dev", "--port", String(W), "--ip", "127.0.0.1", "--persist-to", join(dir, "state"), "--test-scheduled"], { cwd: dir, shell: true, stdio: ["ignore", "pipe", "pipe"] });
let out = ""; dev.stdout.on("data", (d) => (out += d)); dev.stderr.on("data", (d) => (out += d));
const api = (path, opt = {}) => fetch(WK + path, opt);
const stores = async (k, have = "") => (await (await api(`/v1/stores?k=${k}${have ? "&have=" + have : ""}`)).json()).s;
const put = (k, v, d) => api(`/v1/store/${k}${v == null ? "" : "?v=" + v}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) });
// (as a signed-in account, the way the app writes messages and stories)
const putSigned = (k, v, d, who) => api(`/v1/store/${k}${v == null ? "" : "?v=" + v}`, { method: "PUT", headers: { "Content-Type": "application/json", "X-FT-Auth": idToken(who) }, body: JSON.stringify(d) });
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(150); } return false; };
const signed = (body) => { const ts = String(Math.floor(Date.now() / 1000)); return api("/", { method: "POST", headers: { "Content-Type": "application/json", "X-Signature-Ed25519": edSign(null, Buffer.from(ts + body), ed.privateKey).toString("hex"), "X-Signature-Timestamp": ts }, body }); };

try {
  for (let i = 0; i < 120; i++) { try { await fetch(WK + "/"); break; } catch { await sleep(1000); } }

  // the stores, several in one request
  let t0 = Date.now();
  const s1 = await stores("index,dm,meta,mod");
  console.log("first read (from the feed service):", Date.now() - t0, "ms |", Object.entries(s1).map(([k, x]) => `${k} v${x.v}`).join(", "));
  check(s1.index.d.posts[0].text === "my rebass" && Array.isArray(s1.dm.d.msgs) && s1.mod.v === 1, "four stores in one request");
  t0 = Date.now(); const s2 = await stores("index,dm,meta,mod", "index:1,dm:1,meta:1,mod:1"); const again = Date.now() - t0;
  console.log("read again (all unchanged):", again, "ms |", JSON.stringify(s2));
  check(!("d" in s2.index) && !("d" in s2.dm) && s2.dm.v === 1, "unchanged stores come back as just their version");

  // a change taken on the latest version only; the bot's stores closed to phones
  const dm1 = { v: 1, msgs: [{ id: "msg0000001", f: ben, t: alice, at: Date.now(), iv: "iv", c: "sealed" }], del: [] };
  const w1 = await put("dm", 1, dm1); const w1j = await w1.json();
  const w2 = await put("dm", 1, dm1); const w2j = await w2.json();
  console.log("write on v1:", w1.status, JSON.stringify(w1j), "| again on v1:", w2.status, JSON.stringify(w2j));
  check(w1.status === 200 && w1j.v === 2 && w2.status === 409 && w2j.conflict && w2j.v === 2, "a change on an old copy is refused (read again, change again)");
  const m1 = await put("mod", 1, { bans: { [alice]: { at: 1 } } }), m2 = await put("dm", null, dm1);
  check(m1.status === 403 && m2.status === 428, "phones can't write bans, and every change says which copy it was made on");
  check(await until(() => read(IDS.dm).msgs.length === 1, 6000), "copied back to the feed service within a few seconds");

  // what an app from before the server writes to the feed service directly: merged in
  store(IDS.dm, "dm.json", { v: 1, msgs: [...read(IDS.dm).msgs, { id: "oldapp0001", f: alice, t: ben, at: Date.now(), iv: "iv", c: "from-an-old-app" }] });
  await api("/__scheduled?cron=*/30+*+*+*+*");
  const merged = await until(async () => (await stores("dm")).dm.d.msgs.some((m) => m.id === "oldapp0001"), 8000);
  const now = (await stores("dm")).dm;
  console.log("after an older app wrote directly:", now.d.msgs.map((m) => m.id).join(", "), `(v${now.v})`);
  check(merged && now.d.msgs.some((m) => m.id === "msg0000001"), "what an older app wrote is merged in, nothing lost");

  // Events: a phone posts one and comments; copied back; a comment written to the feed service directly is merged in
  const evItem = { id: "900000000000000300", by: alice, user: "Alice", title: "Bass Wars", desc: "", place: "Lot", town: "Toledo, OH", lat: 41.65, lon: -83.55, date: "2027-06-01", time: "18:00", end: "", ts: 0, te: 0, at: Date.now(), comments: [{ id: "cmtben0001", by: ben, user: "Ben", text: "there", at: Date.now() }] };
  const ew = await put("events", 1, { v: 1, items: [evItem] });
  console.log("events write:", ew.status, "| copied back:", await until(() => (read(IDS.events).items || []).length === 1, 6000));
  check(ew.status === 200 && (read(IDS.events).items[0] || {}).title === "Bass Wars", "phones write Events; copied back to the feed service");
  { const d = read(IDS.events); d.items[0].comments.push({ id: "cmtold0001", by: cara, user: "Cara", text: "old app", at: Date.now() }); store(IDS.events, "events.json", d); }
  await api("/__scheduled?cron=*/30+*+*+*+*");
  const evMerged = await until(async () => (((await stores("events")).events.d.items[0] || {}).comments || []).length === 2, 8000);
  const evNow = (await stores("events")).events.d.items[0] || {};
  console.log("event comments after a direct write:", (evNow.comments || []).map((c) => c.id).join(", "));
  check(evMerged && evNow.comments.some((c) => c.id === "cmtben0001") && evNow.comments.some((c) => c.id === "cmtold0001"), "Events: a comment written directly is merged in, nothing lost");

  // Stories: a phone posts one; copied back; one written directly by an older copy is merged in; one over a day old
  // is left out, and taken down (picture and all) on the half-hour
  const stItem = { id: "900000000000000401", by: alice, user: "Alice", at: Date.now() - 60e3, cap: "Lot at 9" };
  const sw0 = await stores("stories");
  const sw = await putSigned("stories", sw0.stories.v, { v: 1, items: [...(sw0.stories.d.items || []), stItem] }, alice);
  console.log("stories write:", sw.status, "| copied back:", await until(() => (read(IDS.stories).items || []).some((x) => x.id === stItem.id), 6000));
  check(sw.status === 200 && (read(IDS.stories).items || []).some((x) => x.cap === "Lot at 9"), "phones write Stories; copied back to the feed service");
  { const d = read(IDS.stories); d.items.push({ id: "900000000000000402", by: cara, user: "Cara", at: Date.now() - 30e3, cap: "direct" }); store(IDS.stories, "stories.json", d); }
  await api("/__scheduled?cron=*/30+*+*+*+*");
  const stMerged = await until(async () => ((await stores("stories")).stories.d.items || []).some((x) => x.id === "900000000000000402"), 8000);
  const stGone = await until(async () => !((await stores("stories")).stories.d.items || []).some((x) => x.id === oldStory) && !msgs.has(oldStory), 30000);
  const stNow = (await stores("stories")).stories.d.items || [];
  console.log("stories now:", stNow.map((x) => x.cap || x.id).join(", "), "| yesterday's picture:", msgs.has(oldStory) ? "still there" : "deleted");
  check(stMerged && stNow.some((x) => x.id === stItem.id), "Stories: one written directly is merged in, nothing lost");
  if (!stGone) console.log("worker said:", out.split(/\r?\n/).filter((l) => /stories|file links|scheduled|rror/i.test(l)).slice(-12).join(" / "));
  check(stGone, "a story over a day old: out of the store, its picture deleted");
  // only whoever posted a story takes it down (checked against their account), and a new one goes up only as the account
  // itself, whatever a phone's app sends
  {
    const items = async () => (await stores("stories")).stories;
    const benStory = { id: "900000000000000403", by: ben, user: "Ben", at: Date.now() - 20e3, cap: "Ben's" };
    let s = await items();
    const asAlice = await (await putSigned("stories", s.v, { v: 1, items: [...s.d.items, { ...benStory, id: "900000000000000404", by: alice, user: "Alice" }] }, ben)).json();
    s = await items();
    const fakeUp = s.d.items.some((x) => x.id === "900000000000000404");
    const add = await (await putSigned("stories", s.v, { v: 1, items: [...s.d.items, benStory] }, ben)).json();
    s = await items();
    const benUp = s.d.items.some((x) => x.id === benStory.id);
    const steal = await (await putSigned("stories", s.v, { v: 1, items: s.d.items.filter((x) => x.id !== stItem.id) }, ben)).json();
    s = await items();
    const afterSteal = s.d.items.some((x) => x.id === stItem.id);
    const anon = await (await put("stories", s.v, { v: 1, items: s.d.items.filter((x) => x.id !== stItem.id) })).json();
    s = await items();
    const afterAnon = s.d.items.some((x) => x.id === stItem.id);
    const own = await (await putSigned("stories", s.v, { v: 1, items: s.d.items.filter((x) => x.id !== benStory.id) }, ben)).json();
    s = await items();
    const ownGone = !s.d.items.some((x) => x.id === benStory.id);
    console.log("story rules:", JSON.stringify({ asAlice, add, steal, anon, own }));
    check(asAlice.fixed && !fakeUp && benUp && !add.fixed, "a phone posts a story as its own account; one made out to be someone else's is refused");
    check(steal.fixed && afterSteal && anon.fixed && afterAnon, "someone else's story left out by another phone (signed in or not): put back, still up");
    check(!own.fixed && ownGone, "whoever posted a story takes it down");
  }

  // the live connection, and notifications
  const ws = new WebSocket(WK.replace("http", "ws") + "/v1/live"), heard = [];
  ws.onmessage = (e) => heard.push(JSON.parse(e.data));
  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({ t: "hi", tk: idToken(alice), vis: true }));
  await until(() => heard.some((x) => x.t === "ok"));
  console.log("live: signed in as Alice:", JSON.stringify(heard.find((x) => x.t === "ok")));
  const bad = await api("/v1/push", { method: "POST", body: JSON.stringify({ tk: idToken(alice).slice(0, -6) + "AAAAAA", sub: browserSub("x").sub }) });
  const expired = await api("/v1/push", { method: "POST", body: JSON.stringify({ tk: idToken(alice, { exp: 1 }), sub: browserSub("x").sub }) });
  const other = await api("/v1/push", { method: "POST", body: JSON.stringify({ tk: idToken(alice, { aud: "someone-else" }), sub: browserSub("x").sub }) });
  console.log("push sign-up with a forged token:", bad.status, "| expired:", expired.status, "| for another app:", other.status);
  check(bad.status === 401 && expired.status === 401 && other.status === 401, "push sign-ups need real proof of the account");
  const aliceB = browserSub("alice"), goneB = browserSub("gone");
  const ok = await api("/v1/push", { method: "POST", body: JSON.stringify({ tk: idToken(alice), sub: aliceB.sub, prefs: { msg: true, act: true } }) });
  await api("/v1/push", { method: "POST", body: JSON.stringify({ tk: idToken(alice), sub: goneB.sub }) });
  check(ok.status === 200, "Alice signs up for notifications");
  // Alice on screen: Ben's message comes over the live connection at once (the bell, the badge), and as a real
  // notification too (no box on the screen); but not while she has his chat open
  let cur = (await stores("dm")).dm;
  heard.length = 0; pushes.length = 0;
  await put("dm", cur.v, { ...cur.d, msgs: [...cur.d.msgs, { id: "msg0000002", f: ben, t: alice, at: Date.now(), iv: "iv", c: "x" }] });
  await until(() => heard.some((x) => x.t === "note"), 4000);
  await until(() => pushes.some((p) => p.to === "alice"), 4000);
  console.log("Alice on screen, heard:", heard.map((x) => x.t === "v" ? `v ${x.k} ${x.v} to ${x.to}` : `${x.t}: ${x.title} / ${x.body}`).join(" | "), "| pushes:", pushes.length);
  check(heard.some((x) => x.t === "v" && x.k === "dm" && x.to.includes(alice) && x.to.includes(ben)) && heard.some((x) => x.t === "note" && x.title === "Ben") && pushes.some((p) => p.to === "alice"), "on screen: told at once over the live connection, and a real notification too");
  await until(() => pushes.some((p) => p.to === "gone"), 2000);
  const sawGone = pushes.some((p) => p.to === "gone");
  // (his chat open on her screen: no notification for it)
  ws.send(JSON.stringify({ t: "vis", vis: true, chat: ben })); await sleep(300);
  cur = (await stores("dm")).dm; pushes.length = 0; heard.length = 0;
  await put("dm", cur.v, { ...cur.d, msgs: [...cur.d.msgs, { id: "msg0000012", f: ben, t: alice, at: Date.now(), iv: "iv", c: "x" }] });
  await until(() => heard.some((x) => x.t === "note"), 4000); await sleep(800);
  check(!pushes.some((p) => p.to === "alice"), "his chat open on her screen: no notification for it");
  ws.send(JSON.stringify({ t: "vis", vis: true, chat: "" })); await sleep(200);
  // Alice's app put away: a real push, encrypted for her phone
  ws.send(JSON.stringify({ t: "vis", vis: false })); await sleep(300);
  cur = (await stores("dm")).dm; pushes.length = 0;
  t0 = Date.now();
  await put("dm", cur.v, { ...cur.d, msgs: [...cur.d.msgs, { id: "msg0000003", f: ben, t: alice, at: Date.now(), iv: "iv", c: "x" }] });
  await until(() => pushes.filter((p) => p.to === "alice").length, 5000);
  const pa = pushes.find((p) => p.to === "alice");
  const note = pa ? openPush(aliceB, pa.body) : null;
  const auth = pa ? /vapid t=([^,]+), k=(.+)/.exec(pa.headers.authorization) : null;
  const [jh, jc, js] = auth ? auth[1].split(".") : [];
  const jwtOk = auth ? await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, vapid.publicKey, Buffer.from(js, "base64url"), Buffer.from(`${jh}.${jc}`)) : false;
  console.log(`push to Alice after ${Date.now() - t0} ms:`, JSON.stringify(note), "| encoding:", pa && pa.headers["content-encoding"], "| signed by the app's key:", jwtOk, "| audience:", jc && JSON.parse(Buffer.from(jc, "base64url")).aud);
  check(note && note.title === "Ben" && note.body === "Sent you a message" && note.data.dm === ben && pa.headers["content-encoding"] === "aes128gcm" && jwtOk && auth[2] === vapidPub, "app closed: a real push, encrypted for her phone (opened here), signed with the app's key");
  check(sawGone || (await until(() => pushes.some((p) => p.to === "gone"))), "the push service said one sign-up is gone (it's dropped)");
  pushes.length = 0;
  cur = (await stores("dm")).dm;
  await put("dm", cur.v, { ...cur.d, msgs: [...cur.d.msgs, { id: "msg0000004", f: ben, t: alice, at: Date.now(), iv: "iv", c: "x" }] });
  await until(() => pushes.length, 3000);
  check(pushes.length === 1 && pushes[0].to === "alice", "and isn't sent to again");
  // a comment and a like on Alice's post; a follow
  pushes.length = 0;
  const ix = (await stores("index")).index;
  ix.d.posts[0].likes = [ben]; ix.d.posts[0].comments = [{ id: "c1", by: ben, user: "Ben", text: "fire bass", at: Date.now(), likes: [] }];
  await put("index", ix.v, ix.d);
  await until(() => pushes.length >= 2, 5000);
  const acts = pushes.map((p) => openPush(aliceB, p.body)).map((n) => `${n.title}: ${n.body}`);
  const mt = (await stores("meta")).meta; mt.d.follows = { [ben]: [alice] };
  pushes.length = 0; await put("meta", mt.v, mt.d); await until(() => pushes.length, 4000);
  acts.push(...pushes.map((p) => openPush(aliceB, p.body)).map((n) => `${n.title}: ${n.body}`));
  console.log("Alice's activity notifications:", acts.join(" | "));
  check(acts.includes("Ben: Liked your post") && acts.includes("Ben: Commented: fire bass") && acts.includes("Ben: Started following you"), "likes, comments and follows notify the owner");
  // messages switched off in her notifications: none for messages, still for activity
  await api("/v1/push", { method: "POST", body: JSON.stringify({ tk: idToken(alice), sub: aliceB.sub, prefs: { msg: false, act: true } }) });
  cur = (await stores("dm")).dm; pushes.length = 0;
  await put("dm", cur.v, { ...cur.d, msgs: [...cur.d.msgs, { id: "msg0000005", f: ben, t: alice, at: Date.now(), iv: "iv", c: "x" }] });
  await sleep(1500);
  check(!pushes.length, "message notifications off: no push for a message");

  // files for many posts at once (a deleted one says so)
  t0 = Date.now();
  const fr = await (await api("/v1/files", { method: "POST", body: JSON.stringify({ ids: [post1, pic, "900000000000009999"] }) })).json();
  console.log("files:", Date.now() - t0, "ms |", JSON.stringify(Object.fromEntries(Object.entries(fr.files).map(([k, v]) => [k, v && v.map((a) => a.filename)]))));
  check(fr.files[post1][0].filename === "picture.jpg" && fr.files[pic][0].filename === "avatar.jpg" && fr.files["900000000000009999"] === null, "files for three posts in one request; a deleted one is null");
  t0 = Date.now(); await api("/v1/files", { method: "POST", body: JSON.stringify({ ids: [post1, pic] }) }); const fast = Date.now() - t0;
  check(fast < 400, `and from the server's own copy the second time (${fast} ms)`);

  // unlimited rebassing: Ben taps Pay; the owner is told; /premium unlocks him (through the server)
  const pr = await api("/v1/premium", { method: "POST", body: JSON.stringify({ tk: idToken(ben) }) });
  await until(() => payments.some((p) => /wants Premium/.test(p.content || "")));
  console.log("unlock asked:", pr.status, "| in #payments:", (payments[0] || {}).content, "| as the bot:", (payments[0] || {}).auth === "Bot test");
  check(pr.status === 200 && payments.some((p) => /\*\*Ben\*\* wants Premium/.test(p.content || "")) && !posted.some((p) => /unlimited/.test(p.content || "")), "tapping Pay tells the owner in #payments who to look for");
  const r1 = await signed(JSON.stringify({ type: 2, id: "1", token: "t1", application_id: "app1", data: { name: "premiums" }, member: { user: { id: "1", username: "owner" } } }));
  await until(() => replies.length >= 1, 8000);
  console.log("/premiums:", r1.status, (JSON.parse(replies[0].body).content || "").replace(/\n/g, " / "));
  await signed(JSON.stringify({ type: 2, id: "2", token: "t2", application_id: "app1", data: { name: "premium", options: [{ name: "user", value: "Ben" }] }, member: { user: { id: "1", username: "owner" } } }));
  await until(() => replies.length >= 2, 8000);
  const modNow = (await stores("mod")).mod.d;
  console.log("/premium Ben:", (JSON.parse(replies[1].body).content || "").slice(0, 80), "| in the bans store:", JSON.stringify(modNow.premium));
  check(/asked for Premium \(\$10\): \*\*Ben\*\*/.test(JSON.parse(replies[0].body).content) && modNow.premium && modNow.premium[ben] && heard.some((x) => x.t === "v" && x.k === "mod"), "/premium unlocks him, and every open app hears it at once");
  check(await until(() => (read(IDS.mod).premium || {})[ben], 6000), "and it's copied back to the feed service");
  console.log("#payments after /premium:", payments.map((p) => p.content).join(" | "));
  check(payments.some((p) => /Unlocked Premium for \*\*Ben\*\* \(by <@1>\)/.test(p.content)), "the unlock is recorded in #payments, with who did it");
  // an app from before 2.16 (which drops what it doesn't know) can't undo a private post, its shares, or the likes setting
  { const ix = (await stores("index")).index; ix.d.posts[0].priv = 1; ix.d.posts[0].shares = [ben]; ix.d.posts[0].box = "eyJ2IjoxLCJ0eXBlIjoicG9ydGVkIn0"; await put("index", ix.v, ix.d);
    const now = (await stores("index")).index, old = { ...now.d, posts: now.d.posts.map(({ priv, shares, box, ...rest }) => rest) };
    pushes.length = 0;
    const w = await put("index", now.v, old);
    const after = (await stores("index")).index.d.posts[0];
    const mt = (await stores("meta")).meta; mt.d.prefs = { ...(mt.d.prefs || {}), [ben]: { dm: "all", priv: 0, lk: 1 } }; await put("meta", mt.v, mt.d);
    const m2 = (await stores("meta")).meta, oldMeta = { ...m2.d, prefs: {} }; await put("meta", m2.v, oldMeta);
    const lk = (((await stores("meta")).meta.d.prefs || {})[ben] || {}).lk;
    console.log("older app's write:", w.status, "| post after:", JSON.stringify({ priv: after.priv, shares: after.shares }), "| likes setting after:", lk);
    check(after.priv === 1 && JSON.stringify(after.shares) === JSON.stringify([ben]) && after.box === "eyJ2IjoxLCJ0eXBlIjoicG9ydGVkIn0" && lk === 1, "an older app's write keeps a post private, its shares, its sub box design, and the likes setting");
    // someone's setup (subs, amps, vehicle, dB): an app from before it leaves the whole thing out; it's kept
    const m3 = (await stores("meta")).meta; m3.d.setup = { ...(m3.d.setup || {}), [ben]: { subs: "2x 15 Skar VXF", db: 148.6 } }; await put("meta", m3.v, m3.d);
    const m4 = (await stores("meta")).meta, noSetup = { ...m4.d }; delete noSetup.setup; await put("meta", m4.v, noSetup);
    const su = ((await stores("meta")).meta.d.setup || {})[ben];
    console.log("setup after an older app's write:", JSON.stringify(su));
    check(su && su.subs === "2x 15 Skar VXF" && su.db === 148.6, "an older app's write keeps everyone's setup (subs, amps, vehicle, dB)");
    await sleep(400);
    check(pushes.length === 0, "and putting them back notifies nobody"); }
  // a share: the post's owner hears about it
  { await api("/v1/push", { method: "POST", body: JSON.stringify({ tk: idToken(alice), sub: aliceB.sub, prefs: { msg: true, act: true } }) });
    ws.send(JSON.stringify({ t: "vis", vis: false })); await sleep(200);
    const ix = (await stores("index")).index; ix.d.posts[0].shares = [ben, "carlphone1"]; pushes.length = 0;
    await put("index", ix.v, ix.d);
    await until(() => pushes.some((p) => p.to === "alice"), 4000);
    const n = pushes.filter((p) => p.to === "alice").map((p) => openPush(aliceB, p.body));
    console.log("share notification:", JSON.stringify(n));
    check(n.some((x) => x.body === "Shared your post" && x.data.post === post1), "sharing a post notifies its owner"); }
  // reports: to #reports, with the reason, the post and their own words; not about yourself; at most 8 an hour
  const rep = (tk, body) => api("/v1/report", { method: "POST", body: JSON.stringify({ tk, ...body }) });
  const r1s = (await rep(idToken(ben), { who: alice, reason: "harass", text: "she keeps posting <@everyone> spam about me", post: post1 })).status;
  await until(() => reports.length, 4000);
  console.log("report:", r1s, "| in #reports:", (reports[0] || {}).content);
  const rc = (reports[0] || {}).content || "";
  check(r1s === 200 && /Report: Harassment or bullying/.test(rc) && /\*\*Reported:\*\* Alice \(`alicephone1`\)/.test(rc) && /\*\*By:\*\* Ben/.test(rc) && /"my rebass"/.test(rc) && /keeps posting \\<\\@everyone\\> spam/.test(rc) && JSON.stringify(reports[0].allowed_mentions) === '{"parse":[]}', "a report reaches #reports: reason, who, the post, their message (no pings)");
  const self = (await rep(idToken(ben), { who: ben, reason: "spam" })).status, noReason = (await rep(idToken(ben), { who: alice, reason: "nope" })).status, forged = (await rep("x.y.z", { who: alice, reason: "spam" })).status;
  const many = []; for (let i = 0; i < 8; i++) many.push((await rep(idToken(ben), { who: alice, reason: "spam" })).status);
  console.log("yourself:", self, "| no reason:", noReason, "| no account:", forged, "| 8 more:", many.join(","));
  check(self === 400 && noReason === 400 && forged === 401 && many.slice(0, 7).every((x) => x === 200) && many[7] === 429, "not about yourself, needs a reason and an account, at most 8 an hour");

  // group chats: what each account may change, checked here (the app sends its account with a message write)
  const putAs = (who, v, d) => api(`/v1/store/dm?v=${v}`, { method: "PUT", headers: { "Content-Type": "application/json", ...(who ? { "X-FT-Auth": idToken(who) } : {}) }, body: JSON.stringify(d) });
  const kk = (b) => ({ b, iv: "aaaaaaaaaaaaaaaa", c: "c" + b });
  const grp = { id: "ghubtest0001", name: "Bass heads", by: alice, at: Date.now(), members: [alice, ben], admins: [alice], kv: 1, keys: { 1: { [alice]: kk(alice), [ben]: kk(alice) } } };
  cur = (await stores("dm")).dm;
  const g1 = await (await putAs(alice, cur.v, { ...cur.d, groups: [grp] })).json();
  cur = (await stores("dm")).dm;
  check(!g1.fixed && cur.d.groups.length === 1 && cur.d.groups[0].name === "Bass heads", "a group made by its owner, with its account: kept");
  const g2 = await (await putAs(ben, cur.v, { ...cur.d, groups: [{ ...grp, name: "Ben's now" }] })).json();
  cur = (await stores("dm")).dm;
  check(g2.fixed === true && cur.d.groups[0].name === "Bass heads", "a member (not an admin) renaming it: put back, and the phone told to read it again");
  heard.length = 0; pushes.length = 0;
  await api("/v1/push", { method: "POST", body: JSON.stringify({ tk: idToken(alice), sub: aliceB.sub, prefs: { msg: true, act: true } }) });
  const gm = { id: "groupmsg0001", f: ben, g: grp.id, kv: 1, at: Date.now(), iv: "iv", c: "x" };
  await putAs(ben, cur.v, { ...cur.d, msgs: [...cur.d.msgs, gm] });
  cur = (await stores("dm")).dm;
  const gotLive = await until(() => heard.some((x) => x.t === "v" && x.k === "dm" && x.to && x.to.includes(alice) && x.to.includes(ben)), 4000);
  await until(() => pushes.filter((p) => p.to === "alice").length, 5000);
  const gp = pushes.find((p) => p.to === "alice"), gnote = gp ? openPush(aliceB, gp.body) : null;
  console.log("group push to Alice:", JSON.stringify(gnote));
  check(cur.d.msgs.some((m) => m.id === gm.id) && gotLive && gnote && gnote.title === "Bass heads" && gnote.body === "Ben sent a message" && gnote.data.g === grp.id, "a member's message to the group: kept, both told live, and Alice (app closed) a push titled with the group's name");
  await putAs("", cur.v, { ...cur.d, msgs: [...cur.d.msgs, { ...gm, id: "groupmsg0002" }] });
  cur = (await stores("dm")).dm;
  await putAs(alice, cur.v, { v: 1, msgs: cur.d.msgs.filter((m) => !m.g), del: cur.d.del });
  cur = (await stores("dm")).dm;
  check(!cur.d.msgs.some((m) => m.id === "groupmsg0002") && cur.d.groups.length === 1 && cur.d.msgs.some((m) => m.id === gm.id), "no account: its group message dropped; a write leaving the groups out (an older app): they're put back");
  // a sealed file sent in a message (the file service won't let the app read a .bin from another site): passed through
  // the server, as it is, with the header the app needs; nothing else is
  const sealedId = "900000000000000777", sealedBytes = "sealed-song-bytes-" + "x".repeat(300);
  msgs.set(sealedId, { id: sealedId, attachments: [attach(sealedId, "song.bin", sealedBytes), attach(sealedId, "notes.txt", "hello")] });
  const sf = await api(`/v1/file?id=${sealedId}&name=song.bin`, { headers: { Origin: "https://thirdeyedragon.github.io" } });
  const sfBody = await sf.text();
  const sfOther = (await api(`/v1/file?id=${sealedId}&name=notes.txt`)).status, sfMissing = (await api(`/v1/file?id=${sealedId}&name=cover.bin`)).status;
  console.log("sealed file through the server:", sf.status, sf.headers.get("access-control-allow-origin"), sfBody.length, "bytes | another kind of file:", sfOther, "| not there:", sfMissing);
  check(sf.status === 200 && sf.headers.get("access-control-allow-origin") === "*" && sfBody === sealedBytes && sfOther === 400 && sfMissing === 404, "a song sent in a message (an older .bin) comes through the server as it is, readable by the app; only sealed message files");
  // the library on every device: the account's own key and list; another account sees nothing of it; a song deleted is
  // noted for the account's other devices; a song not made right is refused
  {
    const lib = (path, body) => api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, j: await r.json().catch(() => ({})) }));
    const first = await lib("/v1/library", { tk: idToken(alice) }), again = await lib("/v1/library", { tk: idToken(alice) }), other = await lib("/v1/library", { tk: idToken(ben) });
    const song = { id: "abc123song", kind: "song", title: "Night Drive", artist: "Alice", duration: 201.5, size: 31e6, type: "audio/flac", parts: ["900000000000000901", "900000000000000902", "900000000000000903", "900000000000000904"], ivs: ["aaaa", "bbbb", "cccc", "dddd"], part: 9437184, q: { lossless: true, codec: "FLAC", bits: 24, rate: 96000 } };
    const put = await lib("/v1/library/put", { tk: idToken(alice), item: song });
    const listed = await lib("/v1/library", { tk: idToken(alice) }), bens = await lib("/v1/library", { tk: idToken(ben) });
    const broken = await lib("/v1/library/put", { tk: idToken(alice), item: { ...song, id: "x", ivs: ["a"] } }), noAcc = await lib("/v1/library", { tk: "nope" });
    const del = await lib("/v1/library/del", { tk: idToken(alice), id: song.id }), after = await lib("/v1/library", { tk: idToken(alice) });
    console.log("library:", JSON.stringify({ key: first.j.key && first.j.key.length, same: first.j.key === again.j.key, othersKey: other.j.key !== first.j.key, put: put.status, listed: (listed.j.items || []).map((x) => x.title + " " + x.q.codec), bens: (bens.j.items || []).length, broken: broken.status, noAcc: noAcc.status, delParts: (del.j.parts || []).length, after: (after.j.items || []).length, gone: after.j.gone }));
    check(first.status === 200 && first.j.key.length >= 40 && first.j.key === again.j.key && other.j.key !== first.j.key, "the library: each account has its own key, the same every time");
    check(put.status === 200 && listed.j.items.length === 1 && listed.j.items[0].q.codec === "FLAC" && bens.j.items.length === 0, "a song on the account's list (its details, lossless kept); another account sees nothing of it");
    check(broken.status === 400 && noAcc.status === 401, "a song not made right, or no account: refused");
    check(del.j.parts.length === 4 && after.j.items.length === 0 && after.j.gone.includes(song.id), "deleted: off the list, its parts handed back to delete, and noted for the account's other devices");
  }
  const post = (path, body) => api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, j: await r.json().catch(() => ({})) }));
  // the account's message keys, the same on every device: the phone's first, the PC's kept with it; nobody else's
  {
    const key = async () => { const k = await crypto.subtle.exportKey("jwk", (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"])).privateKey); return { kty: "EC", crv: "P-256", x: k.x, y: k.y, d: k.d }; };
    const phoneK = await key(), pcK = await key(), bensK = await key();
    const a1 = await post("/v1/dmkey", { tk: idToken(alice), add: [phoneK] });
    const a2 = await post("/v1/dmkey", { tk: idToken(alice), add: [pcK, { kty: "EC", crv: "P-256", x: "bad", y: "bad", d: "bad" }] });
    const a3 = await post("/v1/dmkey", { tk: idToken(alice), add: [] });
    const b1 = await post("/v1/dmkey", { tk: idToken(ben), add: [bensK] });
    const none = await post("/v1/dmkey", { tk: "nope", add: [phoneK] });
    console.log("message keys:", JSON.stringify({ phone: a1.j.ring && a1.j.ring.length, pc: a2.j.ring && a2.j.ring.map((k) => k.x === phoneK.x ? "phone" : k.x === pcK.x ? "pc" : "?"), again: a3.j.ring && a3.j.ring.length, ben: b1.j.ring && b1.j.ring.map((k) => k.x === bensK.x ? "ben's" : "?"), none: none.status }));
    check(a1.status === 200 && a1.j.ring.length === 1 && a1.j.ring[0].d === phoneK.d, "message keys: the first device's key is the account's");
    check(a2.j.ring.length === 2 && a2.j.ring[0].x === phoneK.x && a2.j.ring[1].x === pcK.x && a3.j.ring.length === 2, "a second device (the PC) gets the same key to use, its own kept (for what it sealed before); nothing broken taken");
    check(b1.j.ring.length === 1 && b1.j.ring[0].x === bensK.x && none.status === 401, "another account has its own; no account: refused");
  }
  // Supporter: asked for (an upgrade from Premium: $10), /supporter, then the request page to #requests (made for it)
  {
    payments.length = 0;
    const ask = await post("/v1/premium", { tk: idToken(ben), method: "cash", pay: "$bensCash", plan: "supporter" });
    await until(() => payments.some((p) => /Supporter request/.test(p.content)), 4000);
    console.log("#payments, Supporter asked:", payments.map((p) => p.content.replace(/\n/g, " / ")).join(" | ").slice(0, 300));
    check(ask.status === 200 && payments.some((p) => /Supporter request\*\* \(\$10: upgrade from Premium\)/.test(p.content) && /\$bensCash/.test(p.content) && /\/supporter Ben/.test(p.content)), "Supporter asked for: the owner sees it's a $10 upgrade (he has Premium), with how he's paying and his name there");
    const before = await post("/v1/request", { tk: idToken(ben), kind: "sub", text: "Please add the Sundown X-15" });
    replies.length = 0;
    await signed(JSON.stringify({ type: 2, id: "9", token: "t9", application_id: "app1", data: { name: "supporter", options: [{ name: "user", value: "Ben" }] }, member: { user: { id: "1", username: "owner" } } }));
    await until(() => replies.length, 6000);
    const modS = (await stores("mod")).mod.d;
    const r1 = await post("/v1/request", { tk: idToken(ben), kind: "sub", text: "Please add the Sundown X-15\nand the X-18" });
    await until(() => requests.length, 4000);
    console.log("/supporter Ben:", (JSON.parse(replies[0].body).content || "").slice(0, 90), "| channel made:", JSON.stringify(made), "| #requests:", requests.map((r) => r.content.replace(/\n/g, " / ")).join(" | "));
    check(before.status === 403 && modS.supporter && modS.supporter[ben], "the request page is for Supporters: refused before, /supporter makes him one");
    check(r1.status === 200 && made.length === 1 && made[0].name === "requests" && requests.length === 1 && /Sub request/.test(requests[0].content) && /Ben/.test(requests[0].content) && /X-18/.test(requests[0].content), "his request goes to #requests (made, since there wasn't one), with who sent it and what kind");
    let last = 0; for (let i = 0; i < 9; i++) last = (await post("/v1/request", { tk: idToken(ben), kind: "feature", text: "idea " + i })).status;
    const over = await post("/v1/request", { tk: idToken(ben), kind: "other", text: "one too many" });
    check(last === 200 && over.status === 429 && made.length === 1, "at most 10 a day; the channel's made once");
    replies.length = 0;
    await signed(JSON.stringify({ type: 2, id: "10", token: "t10", application_id: "app1", data: { name: "premiums" }, member: { user: { id: "1", username: "owner" } } }));
    await until(() => replies.length, 6000);
    const pl = JSON.parse(replies[0].body).content || "";
    console.log("/premiums:", pl.replace(/\n/g, " / ").slice(0, 200));
    check(/Supporter/.test(pl) && /Ben/.test(pl), "/premiums lists Supporters");
  }
  // a new post: everyone following its poster hears it (on screen, and a notification), unless they turned it off for them
  {
    let mt = (await stores("meta")).meta;
    mt.d.follows = { ...(mt.d.follows || {}), [alice]: [ben] };
    await put("meta", mt.v, mt.d);
    let ix = (await stores("index")).index;
    const pid = "900000000000000777";
    ix.d.posts = [{ id: pid, at: Date.now(), user: "Ben", by: ben, text: "new box build is done", likes: [], comments: [] }, ...ix.d.posts];
    ws.send(JSON.stringify({ t: "vis", vis: true, chat: "" })); await sleep(300);
    pushes.length = 0; heard.length = 0;
    await put("index", ix.v, ix.d);
    await until(() => pushes.some((p) => p.to === "alice") && heard.some((x) => x.t === "note"), 6000);
    const got = pushes.filter((p) => p.to === "alice").map((p) => openPush(aliceB, p.body));
    console.log("Ben posted; Alice:", JSON.stringify(got), "| on screen:", JSON.stringify(heard.filter((x) => x.t === "note").map((x) => x.kind + " " + x.title + ": " + x.body)));
    check(got.some((n) => n.title === "Ben" && /Posted: new box build/.test(n.body) && n.data && n.data.post === pid) && heard.some((x) => x.t === "note" && x.kind === "post"), "someone you follow posts: a notification (opening the post), and the bell hears it at once");
    // (turned off for Ben: an older app's write leaving it out keeps it)
    mt = (await stores("meta")).meta; mt.d.pmute = { [alice]: [ben] }; await put("meta", mt.v, mt.d);
    mt = (await stores("meta")).meta; const old = { ...mt.d }; delete old.pmute; await put("meta", mt.v, old);
    const kept = ((await stores("meta")).meta.d.pmute || {})[alice];
    ix = (await stores("index")).index;
    ix.d.posts = [{ id: "900000000000000778", at: Date.now(), user: "Ben", by: ben, text: "another one", likes: [], comments: [] }, ...ix.d.posts];
    pushes.length = 0;
    await put("index", ix.v, ix.d); await sleep(2500);
    check(Array.isArray(kept) && kept.includes(ben) && !pushes.some((p) => p.to === "alice"), "turned off for Ben: no notification when he posts (kept when an older app writes)");
  }
  // /ban-free: everyone but Premium (Ben has Premium; Alice doesn't). Without confirm, only how many; with it, Alice's
  // banned and Ben isn't; /unban-free lifts exactly those
  {
    const o = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
    const say = async (name, options) => { const n = replies.length; await signed(JSON.stringify({ type: 2, id: "bf" + n, token: "tbf" + n, application_id: "app1", data: { name, ...(options ? { options } : {}) }, member: { user: { id: "1", username: "owner" } } })); await until(() => replies.length > n, 8000); return JSON.parse(replies[replies.length - 1].body).content || ""; };
    const dry = await say("ban-free");
    const dryBans = o((await stores("mod")).mod.d.bans);
    const go = await say("ban-free", [{ name: "confirm", value: true }]);
    const bans = o((await stores("mod")).mod.d.bans);
    console.log("/ban-free:", dry.slice(0, 140), "| confirmed:", go.slice(0, 140), "| banned:", Object.keys(bans).join(", "));
    check(/would ban \*\*\d+\*\*/.test(dry) && !dryBans[alice], "/ban-free without confirm: only says how many, bans nobody");
    check(!!(bans[alice] && bans[alice].bulk && !bans[ben]), "/ban-free confirm:True: everyone but Premium banned (Alice), Premium kept (Ben)");
    // the server remembers (hashed) the IP each account first reached it from, so alts made from the same connection show
    {
      const ipTick = (phone, ip) => api("/v1/song/ticket", { method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip }, body: JSON.stringify({ tk: idToken(phone), fs: [] }) });
      await ipTick(ben, "203.0.113.7");
      await ipTick(alice, "203.0.113.7");   // Alice from the very same IP as Ben: a likely alt
      await ipTick(cara, "198.51.100.9");    // Cara from a different IP
      const m = await (await api("/v1/stores?k=mod")).json();   // (a read, to let the earlier writes settle)
      void m;
    }
    // /lookup: one person (Alice is banned by /ban-free just now; Ben has Premium): username, email, online, banned
    {
      const seal = async (email) => {
        const pub = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: botKey.x, y: botKey.y, ext: true }, { name: "ECDH", namedCurve: "P-256" }, false, []);
        const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
        const key = await crypto.subtle.deriveKey({ name: "ECDH", public: pub }, eph.privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
        const jwk = await crypto.subtle.exportKey("jwk", eph.publicKey), iv = crypto.getRandomValues(new Uint8Array(12));
        const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(email)));
        return JSON.stringify({ k: `${jwk.x}.${jwk.y}`, iv: b64u(iv), c: b64u(ct) });
      };
      const ac = (await stores("accounts")).accounts;
      await put("accounts", ac.v, { v: 1, a: { ...o(ac.d.a), fpben: { e: await seal("ben@test.invalid"), ok: 1, u: ben, c: Date.now() - 86400e3, at: Date.now() }, fpalice: { e: await seal("alice@test.invalid"), ok: 1, u: alice, c: Date.now() - 2 * 86400e3, at: Date.now() - 3600e3 } } });
      const pr = (await stores("presence")).presence;
      await put("presence", pr.v, { ...o(pr.d), on: { ...o(pr.d.on), [ben]: { n: "Ben", d: "iPhone (Safari)", v: "2.76", at: Date.now() }, [alice]: { n: "Alice", d: "Android (Chrome)", v: "2.75", at: Date.now() - 3 * 3600e3 } } });
      const lb = await say("lookup", [{ name: "user", value: "Ben" }]), la = await say("lookup", [{ name: "user", value: "alice@test.invalid" }]), ln = await say("lookup", [{ name: "user", value: "nobody-here" }]);
      console.log("/lookup Ben:", lb.replace(/\n/g, " / ").slice(0, 400));
      console.log("/lookup alice's email:", la.replace(/\n/g, " / ").slice(0, 400), "| nobody:", ln.slice(0, 80));
      const lc = await say("lookup", [{ name: "user", value: cara }]);
      console.log("/lookup IP — Ben:", (lb.match(/Same IP as:[^\n]*/) || [""])[0].slice(0, 160), "| Cara:", (lc.match(/Same IP as:[^\n]*/) || [""])[0].slice(0, 120));
      check(/Same IP as:\*\* \*\*Alice\*\* \(`alicephone1`\)/.test(lb) && /Same IP as:\*\* no other account/.test(lc), "/lookup: two accounts made from the same IP are flagged as each other's alt; one from a different IP isn't");
      check(/\*\*Ben\*\*/.test(lb) && lb.includes(ben) && /Status:\*\* online now/.test(lb) && /Banned:\*\* no/.test(lb) && lb.includes("ben@test.invalid") && /Premium/.test(lb) && /Passwords can't be looked up/.test(lb) && !/alice@/i.test(lb), "/lookup by username: username, phone id, online, not banned, email, Premium");
      const lr = await say("lookup", [{ name: "user", value: "Ben" }, { name: "send_reset", value: true }]);
      console.log("/lookup send_reset:", lr.split("\n").slice(-1)[0].slice(0, 200), "|", JSON.stringify(resets));
      check(/Password reset sent\*\* to `ben@test.invalid`/.test(lr) && resets.length === 1 && resets[0].requestType === "PASSWORD_RESET" && resets[0].email === "ben@test.invalid" && resets[0].key === "k" && !/reset/i.test(lb.split("Passwords")[0]), "/lookup send_reset: Firebase's reset email to their account's address (only when asked)");
      check(/\*\*Alice\*\*/.test(la) && /Status:\*\* offline, last seen 3 h ago/.test(la) && /Banned:\*\* yes/.test(la) && la.includes("alice@test.invalid") && /^Nobody goes by/.test(ln), "/lookup by email: offline (last seen), banned; somebody unknown: said so");
    }
    // /download: who may save songs as files
    const dlOn = await say("download", [{ name: "user", value: ben }]);
    const dlList = await say("downloaders");
    const dlD = o((await stores("mod")).mod.d.dl);
    const dlOff = await say("download", [{ name: "user", value: ben }, { name: "remove", value: true }]);
    const dlD2 = o((await stores("mod")).mod.d.dl);
    console.log("/download:", dlOn.slice(0, 90), "|", dlList.slice(0, 90), "|", dlOff.slice(0, 80));
    check(!!dlD[ben] && !dlD[alice] && /Ben/.test(dlList) && !dlD2[ben], "/download: lets someone save songs as files (and takes it away)");
    const un = await say("unban-free");
    const after = o((await stores("mod")).mod.d.bans);
    console.log("/unban-free:", un.slice(0, 140));
    check(!after[alice] && /Lifted \*\*\d+\*\*/.test(un), "/unban-free lifts the /ban-free bans");
    // the Android app's own updates: only with its key
    {
      const apkBytes = Buffer.alloc(5000); for (let i = 0; i < apkBytes.length; i++) apkBytes[i] = (i * 7) & 255;
      writeFileSync(join(dir, "app.apk"), apkBytes);
      execSync(`npx -y wrangler@4 kv key put apk-file --path app.apk --binding=NOTES --local --persist-to "${join(dir, "state")}"`, { cwd: dir, stdio: "ignore" });
      writeFileSync(join(dir, "apk-info.json"), JSON.stringify({ code: 2, name: "1.1", sha256: "ab".repeat(32), size: 5000 }));
      execSync(`npx -y wrangler@4 kv key put apk-info --path apk-info.json --binding=NOTES --local --persist-to "${join(dir, "state")}"`, { cwd: dir, stdio: "ignore" });
      const K = { "X-FT-App": "apktestkey0123456789abcdefABCDEF" };
      const info = await api("/v1/apk", { headers: K }), infoJ = await info.json().catch(() => ({}));
      const file = await api("/v1/apk/file", { headers: K }), fileB = Buffer.from(await file.arrayBuffer());
      const wrong = await api("/v1/apk", { headers: { "X-FT-App": "apktestkey0123456789abcdefABCDEX" } }), none = await api("/v1/apk/file");
      check(info.status === 200 && infoJ.code === 2 && infoJ.name === "1.1", "the Android app hears of its update (with its key)");
      check(file.status === 200 && fileB.equals(apkBytes) && /android\.package-archive/.test(file.headers.get("content-type")), "and gets the file, exactly");
      check(wrong.status === 404 && none.status === 404, "a wrong key, or none: nothing (" + wrong.status + ", " + none.status + ")");
    }
    // admins (the Android app): made with /admin; only they can ban or take things down, every time checked, logged
    {
      const adm = (who, act, body) => api("/v1/admin", { method: "POST", body: JSON.stringify({ tk: who ? idToken(who) : "nope", act, ...body }) });
      let ix = (await stores("index")).index;
      const ap = "900000000000000555", ap2 = "900000000000000556", now = Date.now();
      ix.d.posts = [{ id: ap, at: now, user: "Alice", by: alice, text: "buy followers here", likes: [], comments: [{ id: "spamc1", at: now, user: "Cara", by: cara, text: "dm me for free stuff", likes: [] }, { id: "okc1", at: now, user: "Ben", by: ben, text: "nice", likes: [] }] },
        { id: ap2, at: now, user: "Alice", by: alice, text: "second spam post", likes: [], comments: [] }, ...ix.d.posts];
      await put("index", ix.v, ix.d);
      const before = await adm(cara, "delete-post", { id: ap2 });
      const made = await say("admin", [{ name: "user", value: ben }]), list = await say("admins");
      const isAdm = !!o(o((await stores("mod")).mod.d).admin)[ben];
      reports.length = 0;
      const dc = await adm(ben, "delete-comment", { id: `${ap}:spamc1` }), dp = await adm(ben, "delete-post", { id: ap2 });
      const bn = await adm(ben, "ban", { who: cara, name: "Cara", reason: "spam DMs" });
      const self = await adm(ben, "ban", { who: ben }), noAcct = await adm(null, "ban", { who: cara });
      const reqBefore = await post("/v1/request", { tk: idToken(alice), kind: "feature", text: "an admin's idea" });
      await say("admin", [{ name: "user", value: alice }]);
      const reqAdmin = await post("/v1/request", { tk: idToken(alice), kind: "feature", text: "an admin's idea" });
      check(reqBefore.status === 403 && reqAdmin.status === 200, `an admin has everything unlocked, the Supporters' request page too (${reqBefore.status} before, ${reqAdmin.status} as an admin)`);
      check(!o(o((await stores("mod")).mod.d).supporter)[alice] && !o(o((await stores("mod")).mod.d).premium)[alice], "without being made Premium or a Supporter (no tag)");
      const banAdmin = await adm(ben, "ban", { who: alice });
      await until(() => reports.length >= 3, 6000);
      const feed = (await stores("index")).index.d.posts, p1 = feed.find((x) => x.id === ap), bans = o((await stores("mod")).mod.d.bans);
      const logs = reports.map((r) => r.content);
      console.log("admins:", made.slice(0, 120), "|", list.replace(/\n/g, " / ").slice(0, 160));
      console.log("admin acts:", JSON.stringify({ before: before.status, dc: dc.status, dp: dp.status, bn: bn.status, self: self.status, noAcct: noAcct.status, banAdmin: banAdmin.status }), "| log:", logs.join(" / ").slice(0, 400));
      check(before.status === 403 && isAdm && /Ben/.test(list), "/admin makes someone an admin (listed by /admins); before that, nothing they ask is done");
      check(dc.status === 200 && dp.status === 200 && p1 && !p1.comments.some((c) => c.id === "spamc1") && p1.comments.some((c) => c.id === "okc1") && !feed.some((x) => x.id === ap2), "an admin takes down a comment (only that one) and a post");
      check(bn.status === 200 && !!bans[cara], "an admin bans someone");
      check(self.status === 400 && noAcct.status === 401 && banAdmin.status === 403 && !bans[alice], "an admin can't ban themselves, another admin, or anything without their account");
      check(logs.some((l) => /\*\*Ben\*\* \(admin, `benphone001`\) banned \*\*Cara\*\*.*spam DMs/.test(l)) && logs.some((l) => /took down \*\*Alice\*\*'s post/.test(l)) && logs.some((l) => /took down \*\*Cara\*\*'s comment "dm me for free stuff"/.test(l)), "everything an admin does is logged for the owner");
      // the Overview (every account, for admins only), and a rebass posted for everyone, then taken down
      const ovR = await adm(ben, "overview", {}), ov = await ovR.json().catch(() => ({})), ovNo = await adm(cara, "overview", {});
      check(ovR.status === 200 && Array.isArray(ov.accounts) && typeof ov.total === "number" && ovNo.status === 403, `admins see the Overview (${ov.total} accounts); nobody else does (${ovNo.status})`);
      const item = { id: "sharedtest0001", orig: "myrebass1", title: "Test Rebass 25-40Hz", artist: "Ben", note: "25-40 Hz", duration: 180, size: 1234567, type: "audio/flac", parts: ["900000000000000777", "900000000000000778"], part: 9437184, art: { m: "900000000000000777" } };
      reports.length = 0;
      const pr = await adm(ben, "post-rebass", { item }), bad = await adm(ben, "post-rebass", { item: { id: "x" } }), notAdm = await adm(cara, "post-rebass", { item });
      const sh1 = await (await api("/v1/shared")).json();
      check(pr.status === 200 && bad.status === 400 && notAdm.status === 403, `an admin posts a rebass for everyone (${pr.status}); a broken one (${bad.status}) or someone else's try (${notAdm.status}): no`);
      check(sh1.list.length === 1 && sh1.list[0].id === "sharedtest0001" && sh1.list[0].orig === "myrebass1" && sh1.list[0].parts.length === 2 && sh1.list[0].by === ben, "everyone's phone gets it from /v1/shared, with its parts and cover");
      const un2 = await adm(ben, "unpost-rebass", { id: "sharedtest0001" }), unj = await un2.json().catch(() => ({})), sh2 = await (await api("/v1/shared")).json();
      check(un2.status === 200 && sh2.list.length === 0 && Array.isArray(unj.parts) && unj.parts.length === 2, "taken down: gone from everyone's, its parts handed back to be deleted");
      await until(() => reports.length >= 2, 6000);
      check(reports.some((r) => /posted the rebass \*\*Test Rebass 25-40Hz\*\*/.test(r.content)) && reports.some((r) => /took the posted rebass/.test(r.content)), "posting and taking down are logged for the owner");
      // stories: an admin takes someone's down (checked, logged); not another admin's or the team's; nobody else at all.
      // The developer (the owner's own account) may too. The owner's /stories and /delete-story do the same.
      {
        const st0 = (await stores("stories")).stories, caraStory = { id: "900000000000000405", by: cara, user: "Cara", at: Date.now() - 10e3, cap: "spam story" };
        await putSigned("stories", st0.v, { v: 1, items: [...st0.d.items, caraStory] }, cara);
        msgs.set(caraStory.id, { id: caraStory.id, attachments: [attach(caraStory.id, "story.jpg", "jpeg-bytes")] });
        const alices = ((await stores("stories")).stories.d.items || []).find((x) => x.by === alice);
        reports.length = 0;
        const sNo = await adm(cara, "delete-story", { id: caraStory.id }), sNoAcct = await adm(null, "delete-story", { id: caraStory.id });
        const sTeam = alices ? await adm(ben, "delete-story", { id: alices.id }) : { status: 0 };
        const sOk = await adm(ben, "delete-story", { id: caraStory.id }), sGone = await adm(ben, "delete-story", { id: caraStory.id });
        const after = (await stores("stories")).stories.d.items || [];
        await until(() => reports.length >= 1, 6000);
        console.log("admin stories:", JSON.stringify({ sNo: sNo.status, sNoAcct: sNoAcct.status, sTeam: sTeam.status, sOk: sOk.status, sGone: sGone.status }), "|", reports.map((r) => r.content).join(" / ").slice(0, 200));
        check(sNo.status === 403 && sNoAcct.status === 401, "someone who isn't an admin can't take a story down through the server (or without an account)");
        check(sOk.status === 200 && !after.some((x) => x.id === caraStory.id) && !msgs.has(caraStory.id) && sGone.status === 404, "an admin takes someone's story down: out of Stories, its picture deleted");
        check(sTeam.status === 403 && after.some((x) => x.id === alices.id), "but not another admin's (only the owner can)");
        check(reports.some((r) => /\*\*Ben\*\* \(admin, `benphone001`\) took down \*\*Cara\*\*'s story/.test(r.content)), "and the owner sees it in the admin log");
        // the developer: not an admin, but may take a story down
        const dan = "danphone001";
        const ix2 = (await stores("index")).index; ix2.d.profiles = { ...(ix2.d.profiles || {}), [dan]: { name: "Dan", at: Date.now() } }; await put("index", ix2.v, ix2.d);
        await say("tag-developer", [{ name: "user", value: dan }]);
        const sDev = alices ? await adm(dan, "delete-story", { id: alices.id }) : { status: 0 }, pDev = await adm(dan, "delete-post", { id: ap });
        check(sDev.status === 200 && pDev.status === 403, `the developer takes any story down (${sDev.status}); other admin tools stay the admins' (${pDev.status})`);
        await say("tag-developer", [{ name: "user", value: dan }, { name: "remove", value: true }]);
        // the owner's commands
        const st1 = (await stores("stories")).stories, benS = { id: "900000000000000406", by: ben, user: "Ben", at: Date.now() - 5e3, cap: "from Ben" };
        await putSigned("stories", st1.v, { v: 1, items: [...st1.d.items, benS] }, ben);
        const listed = await say("stories"), del = await say("delete-story", [{ name: "story", value: benS.id }]), again = await say("delete-story", [{ name: "story", value: benS.id }]);
        const left = (await stores("stories")).stories.d.items || [];
        console.log("/stories:", listed.replace(/\n/g, " / ").slice(0, 160), "| /delete-story:", del.slice(0, 100), "|", again.slice(0, 80));
        check(/from Ben/.test(listed) && new RegExp(benS.id).test(listed), "/stories lists the stories up, with their ids");
        check(/Took down \*\*Ben\*\*'s story/.test(del) && !left.some((x) => x.id === benS.id) && /There's no story/.test(again), "/delete-story takes one down");
      }
      await say("admin", [{ name: "user", value: ben }, { name: "remove", value: true }]); await say("admin", [{ name: "user", value: alice }, { name: "remove", value: true }]);
      const gone = await adm(ben, "unban", { who: cara });
      check(gone.status === 403, "/admin remove: the server stops taking anything from them at once");
      await say("unban", [{ name: "user", value: cara }]);
    }
  }
  // "Delete for you": kept per account, on the server; needs the account
  {
    const hide = (tk, add) => api("/v1/dmhide", { method: "POST", body: JSON.stringify({ tk, add }) });
    await hide(idToken(ben), ["hiddenmsg0001", "bad id!"]);
    const b2 = (await (await hide(idToken(ben), ["hiddenmsg0002"])).json()).ids, a2 = (await (await hide(idToken(alice), [])).json()).ids, bad = await hide(idToken(ben).slice(0, -6) + "AAAAAA", []);
    check(b2.join() === "hiddenmsg0001,hiddenmsg0002" && !a2.length && bad.status === 401, "Delete for you: an account's own list, kept on the server, nobody else's");
  }
  // the songs that come with the app: links only for a signed-in account, good for a while, and the song in pieces
  {
    const tick = (tk) => api("/v1/song/ticket", { method: "POST", body: JSON.stringify({ tk, fs: ["test-song.flac", "../etc.flac", "x"] }) });
    const t = await (await tick(idToken(ben))).json(), noAcct = await tick("nope"), link = t.urls && t.urls["test-song.flac"];
    const whole = link ? Buffer.from(await (await fetch(link)).arrayBuffer()) : Buffer.alloc(0);
    const part = link ? await fetch(link, { headers: { Range: "bytes=1000-1999" } }) : null, pb = part ? Buffer.from(await part.arrayBuffer()) : Buffer.alloc(0);
    const forged = link ? await fetch(link.replace(/s=[^&]+/, "s=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")) : null, stale = link ? await fetch(link.replace(/e=\d+/, "e=1000")) : null;
    console.log("song link:", JSON.stringify({ keys: Object.keys(t.urls || {}), whole: whole.length, part: part && part.status, range: part && part.headers.get("content-range"), cors: part && part.headers.get("access-control-allow-origin"), forged: forged && forged.status, stale: stale && stale.status, noAcct: noAcct.status }));
    check(Object.keys(t.urls || {}).join() === "test-song.flac" && whole.equals(songBytes) && part.status === 206 && pb.equals(songBytes.subarray(1000, 2000)) && /^bytes 1000-1999\/300000$/.test(part.headers.get("content-range")) && part.headers.get("access-control-allow-origin") === "*", "a song from the private store: a link for a signed-in account, the whole song or a piece of it");
    check(forged.status === 403 && stale.status === 403 && noAcct.status === 401, "a made-up or old link, or no account: no song");
  }
  // "Seen": Ben reads his chat with Alice; her open app hears it at once, and can ask later; it never goes back
  {
    const seen = (tk, b) => api("/v1/seen", { method: "POST", body: JSON.stringify({ tk, ...b }) });
    heard.length = 0;
    const r1 = await seen(idToken(ben), { o: alice, l: "", at: 1700000005000 });
    await until(() => heard.some((x) => x.t === "seen"), 3000);
    const told = heard.find((x) => x.t === "seen");
    await seen(idToken(ben), { o: alice, l: "", at: 1700000001000 });
    const of = await (await api("/v1/seen/of", { method: "POST", body: JSON.stringify({ tk: idToken(alice), chats: [{ o: ben, l: "" }] }) })).json();
    const forged = await seen(idToken(ben).slice(0, -6) + "AAAAAA", { o: alice, at: 1700000009000 });
    console.log("seen: told", JSON.stringify(told), "| asked:", JSON.stringify(of), "| forged:", forged.status);
    check(r1.status === 200 && told && told.by === ben && told.at === 1700000005000 && of.seen[ben + "|"] === 1700000005000 && forged.status === 401, "Seen: a chat read is told to the other phone at once, kept (never going back), and needs the account");
  }
  // views: each phone counts once a post, its author never; only posts that exist
  {
    let ix = (await stores("index")).index;
    const pid = "900000000000000901";
    ix.d.posts = [{ id: pid, at: Date.now(), user: "Ben", by: ben, text: "views", likes: [], comments: [] }, ...ix.d.posts];
    await put("index", ix.v, ix.d);
    const view = (who, ids) => api("/v1/views/add", { method: "POST", body: JSON.stringify({ tk: idToken(who), ids }) });
    await view(alice, [pid, "900000000000999999"]); await view(alice, [pid]); await view(ben, [pid]);
    const n1 = (await (await api(`/v1/views?ids=${pid},900000000000999999`)).json()).views;
    console.log("views:", JSON.stringify(n1));
    check(n1[pid] === 1 && n1["900000000000999999"] === 0, "views: Alice twice counts once, Ben's own view doesn't count, a post that isn't there isn't counted");
  }
  ws.close();
} catch (e) { console.log("STOPPED:", e.stack); fails++; }
finally {
  srv.close();
  spawn("taskkill", ["/pid", String(dev.pid), "/t", "/f"], { stdio: "ignore", shell: true });
  if (fails && /error|✘/i.test(out)) console.log("wrangler said:\n" + out.split("\n").filter((l) => /error|✘|exception/i.test(l)).slice(0, 12).join("\n"));
  setTimeout(() => { try { rmSync(dir, { recursive: true, force: true }); } catch {} console.log(fails ? `FAIL (${fails})` : "PASS"); process.exit(fails ? 1 : 0); }, 1500);
}
