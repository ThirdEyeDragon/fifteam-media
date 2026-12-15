// The FifTeam bot and server, online (Cloudflare Workers, free): nothing runs on a PC.
//   /                Discord sends each slash command here (the application's Interactions Endpoint URL); the
//                    commands are in core.mjs
//   /v1/stores       the app's data, any number of stores in one request (hub.mjs keeps them)
//   /v1/store/<k>    a change to one store (with the version it was made on)
//   /v1/files        the current links to posts' files, for many posts at once
//   /v1/file         one sealed message file (a song, cover, picture or video sent in a message), passed through
//   /v1/live         a live connection: the app hears at once when something changes
//   /v1/push         a phone signing up for notifications (with proof of its account), /v1/push/off to stop
//   /v1/premium      "Get Premium" tapped: the owner is told (in #payments)
//   /v1/report       a report about a user (or a post or comment of theirs): to #reports
//   /v1/admin        an admin in the Android app (one the owner made with /admin): ban someone, take a post or comment
//                    down; checked against the admin list every time, logged in #admin-log
//   /v1/apk          the Android app's own updates: its latest version (/v1/apk) and the file (/v1/apk/file), only for
//                    the app itself (it sends its key, APK_KEY); anyone else gets nothing
//   /v1/shared       the rebasses the admins posted for everyone (in every phone's Rebassed); posted and taken down
//                    through /v1/admin (post-rebass, unpost-rebass), which also gives admins the Overview (new accounts)
//   /v1/library      the account's library on every device: its list and key; /put a song, /del one
//   /v1/dmkey        the account's message keys (the same on every device it signs in on)
//   /v1/request      a Supporter's request (a sub, a feature, anything): to #requests
//   /v1/stream/...   live streams: start, end (the video itself goes on the live connection); /v1/streams who's live
//   /v1/song/ticket  the songs that come with the app: a signed-in account (not banned) gets a link to each, good for a
//                    quarter of an hour; /v1/song/<file> plays it from the private store (R2, "SONGS"), in pieces as the
//                    player asks for them. Without the store (not set up yet): no links, and the app plays the site's.
// And on a timer (the crons in wrangler.toml): every minute, anything older apps wrote merged in; every half hour, the
// file links refreshed and stories over a day old taken down.
//   Secrets (wrangler secret put, never in the project): BOT_TOKEN, BOT_KEY (the bot's private key, for the sealed
// emails), VAPID_KEY (the notifications' private key), APK_KEY (the Android app's update key). Settings (wrangler.toml): PUBLIC_KEY (the application's public key,
// to check a request really comes from Discord), CONFIG_URL (the app's social/config.json), FIREBASE_JWKS.
import { makeBot } from "./core.mjs";
import { Hub, checkIdToken, STORES } from "./hub.mjs";
export { Hub };

const hex = (s) => Uint8Array.from(String(s).match(/.{2}/g) || [], (b) => parseInt(b, 16));
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, HEAD, PUT, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-FT-Auth, Range", "Access-Control-Max-Age": "86400" };
const json = (o, status = 200, cors = false) => new Response(typeof o === "string" ? o : JSON.stringify(o), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...(cors ? CORS : {}) } });

/** Whether Discord signed this request (Ed25519 over the timestamp and the body). */
async function fromDiscord(env, req, body) {
  const sig = req.headers.get("X-Signature-Ed25519"), ts = req.headers.get("X-Signature-Timestamp");
  if (!sig || !ts || !/^[0-9a-f]{128}$/i.test(sig) || !/^[0-9a-f]{64}$/i.test(env.PUBLIC_KEY || "")) return false;
  try {
    const key = await crypto.subtle.importKey("raw", hex(env.PUBLIC_KEY), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, hex(sig), new TextEncoder().encode(ts + body));
  } catch { return false; }
}

const hubOf = (env) => env.HUB.get(env.HUB.idFromName("fifteam"));
// (the songs' links: signed with a key only the server has, so a link can't be made up or kept past its time)
const SONG = /^[a-z0-9-]{3,80}\.flac$/;
const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function songSig(env, f, until) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("fifteam-songs|" + (env.BOT_TOKEN || "") + "|" + (env.BOT_KEY || "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(f + "|" + until)))).slice(0, 32);
}
const sameStr = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
let cfgMemo = null;
async function config(env) {
  if (cfgMemo && Date.now() - cfgMemo.at < 300e3) return cfgMemo.c;
  const r = await fetch(env.CONFIG_URL, { cf: { cacheTtl: 60 } });
  if (!r.ok) throw new Error("config " + r.status);
  cfgMemo = { at: Date.now(), c: await r.json() };
  return cfgMemo.c;
}
let made = null;
/** The bot, its stores kept by the hub (made again every ten minutes, so a change to the app's config reaches it). */
async function botFor(env) {
  if (made && Date.now() - made.at < 600e3) return made.bot;
  const cfg = await config(env);
  // (a connection to the hub belongs to one request: a new one each time)
  const hub = new Proxy({}, { get: (_, name) => (...args) => hubOf(env)[name](...args) });
  let key = null;
  const priv = async () => (key = key || (await crypto.subtle.importKey("jwk", JSON.parse(env.BOT_KEY), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveKey"])));
  const notes = {
    get: async () => (env.NOTES ? JSON.parse((await env.NOTES.get("ban-notes")) || "{}") : {}),
    set: async (n) => { if (env.NOTES) await env.NOTES.put("ban-notes", JSON.stringify(n)); },
  };
  const parse = (raw) => { try { return JSON.parse(raw); } catch { return null; } };
  const stores = {
    read: async (k) => parse((await hub.read([k]))[k].raw),
    async change(k, fn) {
      for (let i = 0; i < 6; i++) {
        const r = (await hub.read([k]))[k], d = parse(r.raw) || {};
        fn(d);
        const w = await hub.write(k, r.v, JSON.stringify(d), "bot");
        if (w.status === 200) return d;
      }
      throw new Error("couldn't save the change (busy); try again");
    },
    put: async (k, d) => { await hub.write(k, null, JSON.stringify(d), "bot"); },
    premiumAsks: () => hub.premiumAsks(), premiumDone: (phones) => hub.premiumDone(phones), tellPayments: (text) => hub.tellPayments(text), tellAdmin: (text) => hub.tellAdmin(text),
    endStreamsOf: (phones) => hub.endStreamsOf(phones), streams: () => hub.streamList(),
    ipMatches: (phones) => hub.ipMatches(phones),
    sharedPut: (item, by) => hub.sharedPut(item, by), sharedDel: (id) => hub.sharedDel(id),
  };
  const bot = makeBot({ cfg, priv, notes, stores, token: env.BOT_TOKEN || "", log: (...a) => console.log(...a), ...(env.FIREBASE_AUTH ? { authApi: env.FIREBASE_AUTH } : {}), ...(env.DISCORD_API ? { api: env.DISCORD_API } : {}) });
  made = { at: Date.now(), bot };
  return bot;
}
/** Proof of the phone's account (a Firebase ID token): its phone id. */
async function phoneOf(env, tk) { return (await accountOf(env, tk)).phone; }
// (the client's IP, scrambled with a key so the real address is never kept or shown: only sameness can be seen)
let ipK = null;
async function ipHash(env, ip) {
  ipK = ipK || (await crypto.subtle.importKey("raw", new TextEncoder().encode("fifteam-ip|" + (env.BOT_TOKEN || "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]));
  const mac = await crypto.subtle.sign("HMAC", ipK, new TextEncoder().encode(String(ip).trim()));
  return [...new Uint8Array(mac).slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const clientIp = (req) => req.headers.get("CF-Connecting-IP") || (req.headers.get("X-Forwarded-For") || "").split(",")[0].trim() || "";
async function noteIp(env, req, phone) { try { const ip = clientIp(req); if (phone && ip) await hubOf(env).noteIp(phone, await ipHash(env, ip)); } catch {} }
/** Two keys the same (compared as their hashes, so how long it takes says nothing about the key). */
async function sameKey(a, b) {
  const h = async (x) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(x))));
  const [x, y] = [await h(a), await h(b)];
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0 && !!a;
}
async function accountOf(env, tk) { const c = await config(env); return checkIdToken(tk, c.firebase.projectId, env.FIREBASE_JWKS); }

async function app(req, env, url) {
  const hub = hubOf(env), path = url.pathname;
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (path === "/v1/live") return hub.fetch(req);
  if (path === "/v1/stores" && req.method === "GET") {
    const keys = String(url.searchParams.get("k") || "").split(",").filter((k) => STORES[k]);
    const have = Object.fromEntries(String(url.searchParams.get("have") || "").split(",").map((x) => x.split(":")).filter(([k, v]) => STORES[k] && /^\d+$/.test(v || "")).map(([k, v]) => [k, +v]));
    const got = await hub.read(keys, have);
    // (the stores' JSON as it is, not read and written again)
    return json(`{"s":{${Object.entries(got).map(([k, x]) => `"${k}":{"v":${x.v}${x.raw != null ? `,"d":${x.raw}` : ""}}`).join(",")}}}`, 200, true);
  }
  const m = /^\/v1\/store\/([a-z]+)$/.exec(path);
  if (m && req.method === "PUT") {
    const v = url.searchParams.get("v");
    // (messages and stories: which account wrote, so the server knows who may change a group chat or take a story down)
    let who = "";
    if ((m[1] === "dm" || m[1] === "stories") && req.headers.get("X-FT-Auth")) { try { who = await phoneOf(env, req.headers.get("X-FT-Auth")); } catch {} }
    const r = await hub.write(m[1], v == null ? null : +v, await req.text(), "phone", who);
    return json(r.status === 200 ? { v: r.v, ...(r.fixed ? { fixed: true } : {}) } : r.status === 409 ? { conflict: true, v: r.v } : { error: r.status }, r.status, true);
  }
  if (path === "/v1/file" && req.method === "GET") {
    const r = await hub.sealedFile(String(url.searchParams.get("id") || ""), String(url.searchParams.get("name") || ""), env.BOT_TOKEN || "");
    if (r.status !== 200) return json({ error: r.status }, r.status, true);
    return new Response(r.body, { status: 200, headers: { ...CORS, "Content-Type": "application/octet-stream", "Cache-Control": "private, max-age=3600" } });
  }
  if (path === "/v1/files" && req.method === "POST") {
    const { ids } = await req.json().catch(() => ({}));
    return json({ files: await hub.files(Array.isArray(ids) ? ids.map(String) : [], env.BOT_TOKEN || "") }, 200, true);
  }
  if (path === "/v1/push" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    let phone; try { phone = await phoneOf(env, b.tk); } catch (e) { return json({ error: "account: " + e.message }, 401, true); }
    await noteIp(env, req, phone);
    try { await hub.subscribe(phone, b.sub, b.prefs); } catch (e) { return json({ error: e.message }, 400, true); }
    return json({ ok: true }, 200, true);
  }
  if (path === "/v1/push/off" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    if (typeof b.endpoint === "string") await hub.unsubscribe(b.endpoint);
    return json({ ok: true }, 200, true);
  }
  if (path === "/v1/report" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    let phone; try { phone = await phoneOf(env, b.tk); } catch (e) { return json({ error: "account: " + e.message }, 401, true); }
    const r = await hub.report(phone, b);
    return json(r.status === 200 ? { ok: true } : { error: r.status }, r.status, true);
  }
  if ((path === "/v1/apk" || path === "/v1/apk/file") && req.method === "GET") {
    // (the Android app asking for its own update: only with its key, and nobody else learns there's an app at all)
    if (!env.APK_KEY || !env.NOTES || !(await sameKey(req.headers.get("X-FT-App") || "", env.APK_KEY))) return json({ error: 404 }, 404);
    if (path === "/v1/apk") return json((await env.NOTES.get("apk-info")) || '{"code":0}');
    const f = await env.NOTES.get("apk-file", "arrayBuffer");
    if (!f) return json({ error: 404 }, 404);
    return new Response(f, { headers: { "Content-Type": "application/vnd.android.package-archive", "Cache-Control": "no-store" } });
  }
  if (path === "/v1/admin" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    let phone; try { phone = await phoneOf(env, b.tk); } catch (e) { return json({ error: "account: " + e.message }, 401, true); }
    const r = await (await botFor(env)).adminAct(phone, String(b.act || ""), b);
    return json(r.status === 200 ? { ok: true, text: r.text, ...(r.data ? r.data : {}) } : { error: r.error || r.status }, r.status, true);
  }
  if (path === "/v1/premium" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    let acc; try { acc = await accountOf(env, b.tk); } catch (e) { return json({ error: "account: " + e.message }, 401, true); }
    await hub.premiumAsk(acc.phone, { method: b.method, pay: b.pay, email: acc.email, plan: b.plan });
    return json({ ok: true }, 200, true);
  }
  if (path === "/v1/request" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    let phone; try { phone = await phoneOf(env, b.tk); } catch (e) { return json({ error: "account: " + e.message }, 401, true); }
    const r = await hub.request(phone, b);
    return json(r.status === 200 ? { ok: true } : { error: r.status }, r.status, true);
  }
  if (path === "/v1/dmkey" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    let acc; try { acc = await accountOf(env, b.tk); } catch (e) { return json({ error: "account: " + e.message }, 401, true); }
    if (!acc.uid) return json({ error: "account" }, 401, true);
    await noteIp(env, req, acc.phone);
    return json(await hub.dmKeys(acc.uid, b.add), 200, true);
  }
  // the library on every device (the account's own list and key)
  if (path.startsWith("/v1/library") && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    let acc; try { acc = await accountOf(env, b.tk); } catch (e) { return json({ error: "account: " + e.message }, 401, true); }
    if (!acc.uid) return json({ error: "account" }, 401, true);
    if (path === "/v1/library") return json(await hub.libGet(acc.uid), 200, true);
    if (path === "/v1/library/put") { const r = await hub.libPut(acc.uid, b.item); return json(r.status === 200 ? { ok: true } : { error: r.why || r.status }, r.status, true); }
    if (path === "/v1/library/del") return json(await hub.libDel(acc.uid, b.id), 200, true);
  }
  // messages an account deleted for itself
  if (path === "/v1/dmhide" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    let phone; try { phone = await phoneOf(env, b.tk); } catch (e) { return json({ error: "account: " + e.message }, 401, true); }
    return json({ ids: await hub.dmHide(phone, b.add) }, 200, true);
  }
  // a chat read (so the other phone can show "Seen"), and how far the other phones have read theirs
  if ((path === "/v1/seen" || path === "/v1/seen/of" || path === "/v1/views/add") && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    let phone; try { phone = await phoneOf(env, b.tk); } catch (e) { return json({ error: "account: " + e.message }, 401, true); }
    if (path === "/v1/seen/of") return json({ seen: await hub.seenOf(phone, b.chats) }, 200, true);
    const r = path === "/v1/seen" ? await hub.seenMark(phone, String(b.o || ""), String(b.l || ""), +b.at || 0) : await hub.viewsAdd(phone, b.ids);
    return json(r.status === 200 ? { ok: true } : { error: r.status }, r.status, true);
  }
  // the songs that come with the app: links for a signed-in account, and the songs themselves
  if (path === "/v1/song/ticket" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    let phone; try { phone = await phoneOf(env, b.tk); } catch (e) { return json({ error: "account: " + e.message }, 401, true); }
    await noteIp(env, req, phone);
    if (!env.SONGS) return json({ urls: {} }, 200, true);
    const mod = (await hubOf(env).readOne("mod")) || {};
    if (mod.bans && typeof mod.bans === "object" && mod.bans[phone]) return json({ error: "banned" }, 403, true);
    const until = Math.floor(Date.now() / 1000) + 900, urls = {};
    for (const f of (Array.isArray(b.fs) ? b.fs : []).map(String).filter((x) => SONG.test(x)).slice(0, 40)) urls[f] = `${url.origin}/v1/song/${f}?e=${until}&s=${await songSig(env, f, until)}`;
    return json({ urls, until: until * 1000 }, 200, true);
  }
  const sm = /^\/v1\/song\/([a-z0-9-]{3,80}\.flac)$/.exec(path);
  if (sm && (req.method === "GET" || req.method === "HEAD")) {
    const f = sm[1], until = +url.searchParams.get("e") || 0, sig = String(url.searchParams.get("s") || "");
    if (!env.SONGS || until * 1000 < Date.now() || !sameStr(sig, await songSig(env, f, until))) return new Response("no", { status: 403, headers: CORS });
    const obj = await env.SONGS.get(f, { range: req.headers });
    if (!obj) return new Response("no", { status: 404, headers: CORS });
    const h = { ...CORS, "Content-Type": "audio/flac", "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=600", "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges", ETag: obj.httpEtag };
    const r = obj.range, part = r && req.headers.has("Range");
    const off = part ? (r.offset != null ? r.offset : obj.size - r.suffix) : 0, len = part ? (r.length != null ? r.length : obj.size - off) : obj.size;
    if (part) h["Content-Range"] = `bytes ${off}-${off + len - 1}/${obj.size}`;
    h["Content-Length"] = String(len);
    return new Response(req.method === "HEAD" ? null : obj.body, { status: part ? 206 : 200, headers: h });
  }
  // how many people have seen these posts
  if (path === "/v1/views" && req.method === "GET") return json({ views: await hub.viewCounts(String(url.searchParams.get("ids") || "").split(",")) }, 200, true);
  // live streams
  // the rebasses the admins posted for everyone (in every phone's Rebassed)
  if (path === "/v1/shared" && req.method === "GET") return json({ list: await hub.sharedList() }, 200, true);
  if (path === "/v1/streams" && req.method === "GET") return json({ list: await hub.streamList() }, 200, true);
  if (path === "/v1/stream/start" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    let phone; try { phone = await phoneOf(env, b.tk); } catch (e) { return json({ error: "account: " + e.message }, 401, true); }
    const r = await hub.streamStart(phone, b.title);
    return json(r.status === 200 ? r : { error: r.status }, r.status, true);
  }
  if (path === "/v1/stream/end" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    const r = await hub.streamEnd(String(b.s || ""), String(b.k || ""));
    return json({ ok: r.status === 200 }, 200, true);
  }
  return json({ error: "not here" }, 404, true);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/v1/")) { try { return await app(req, env, url); } catch (e) { console.log(url.pathname, e.message); return json({ error: "server: " + e.message }, 503, true); } }
    if (req.method !== "POST") return new Response("FifTeam bot", { status: 200, headers: { "Content-Type": "text/plain" } });
    const body = await req.text();
    if (!(await fromDiscord(env, req, body))) return new Response("invalid request signature", { status: 401 });
    const it = JSON.parse(body);
    if (it.type === 1) return json({ type: 1 });                                   // (Discord checking the address)
    const bot = await botFor(env);
    if (it.type === 4) return json({ type: 8, data: { choices: await bot.choices(it) } });   // autocomplete
    if (it.type === 2) {
      // "thinking…" at once (only the person who typed it sees it), then the answer in its place
      ctx.waitUntil((async () => { await bot.reply(it, await bot.run(it), env.REPLY_API || undefined); await bot.settle(); })().catch((e) => console.log("answer failed:", e.message)));
      return json({ type: 5, data: { flags: 64 } });
    }
    return json({ type: 1 });
  },
  async scheduled(ev, env, ctx) {
    ctx.waitUntil((async () => {
      // every minute: what apps from before the server wrote, merged in; every half hour: the file links refreshed
      try { await hubOf(env).sync(); } catch (e) { console.log("sync:", e.message); }
      if (ev.cron !== "* * * * *") {
        try { console.log("file links refreshed:", await (await botFor(env)).refreshLinks()); } catch (e) { console.log("file links:", e.message); }
        // (and stories over a day old taken down)
        try { const n = await (await botFor(env)).cleanStories(); if (n) console.log("stories taken down:", n); } catch (e) { console.log("stories:", e.message); }
      }
    })());
  },
};
