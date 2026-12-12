// node test/builtins.test.mjs [screenshot folder] (with node test/serve.mjs 8123 running) - the app's own tracks: Woofer
// Lube by Mr FifTeam in three ranges, in Rebassed on every fresh copy of the app, each a sweep only within its range, with
// its cover; they can't be removed, come back if they're gone, and are never sent up to an account.
import { browser } from "./cdp.mjs";
import { writeFileSync, readFileSync } from "node:fs";
// (the Springsteen 23-32 file's size, as the app lists it)
const nycSize = +readFileSync(new URL("../js/builtins.js", import.meta.url), "utf8").match(/builtin-nyc-23".*?size: (\d+)/)[1];
const OUT = process.argv[2];
const b = await browser();
let fails = 0; const check = (ok, w) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${w}`); if (!ok) fails++; };
const shot = async (n) => { if (!OUT) return; const r = await b.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 390, height: 844, scale: 1.5 } }); writeFileSync(`${OUT}/${n}.png`, Buffer.from(r.result.data, "base64")); };
const unblock = `(() => { [...document.querySelectorAll('body > *')].filter(e => /Sign in to use|What should we call you/.test(e.textContent) && !e.querySelector('#app')).forEach(e => e.remove()); const a = document.getElementById('app'); if (a) a.inert = false; return 1; })()`;
const mine = () => b.ev(`import('/js/store.js').then(async (s) => JSON.stringify((await s.listTracks()).filter((t) => t.builtin && t.id.startsWith('builtin-woofer')).sort((a, c) => a.id.localeCompare(c.id)).map((t) => ({ id: t.id, title: t.title, artist: t.artist, kind: t.kind, note: t.note, d: t.duration, art: t.hasArt, size: t.size }))))`);

await b.open("http://127.0.0.1:8123/?r#library", 5000);
await b.ev(unblock);
let list = [];
for (let i = 0; i < 20 && list.length < 3; i++) { list = JSON.parse(await mine()); if (list.length < 3) await b.sleep(500); }
console.log(list.map((t) => `${t.title} · ${t.artist} · ${t.kind} · ${t.d} s · art ${t.art} · ${(t.size / 1e6).toFixed(1)} MB`).join("\n"));
check(list.length === 3 && list.every((t) => t.kind === "rebass" && t.artist === "Mr FifTeam" && /^Woofer Lube \(/.test(t.title) && t.art && t.d > 179.9 && t.d <= 180), "a fresh copy of the app: three Woofer Lubes by Mr FifTeam in Rebassed, with the cover, 3 minutes each");
check(list.map((t) => t.title).join(" | ") === "Woofer Lube (12–22 Hz) (-5dB) | Woofer Lube (23–33 Hz) (-5dB) | Woofer Lube (34–44 Hz) (-5dB)", "12–22, 23–33 and 34–44 Hz, each titled (-5dB)");
// each one's sound: its frequency (from the zero crossings, a cycle at a time), never outside its range
const ranges = JSON.parse(await b.ev(`import('/js/store.js').then(async (s) => {
  const out = [];
  for (const id of ['builtin-woofer-lube-12', 'builtin-woofer-lube-23', 'builtin-woofer-lube-34']) {
    const blob = await s.getBlob(id), v = new DataView(await blob.arrayBuffer()), rate = v.getUint32(24, true), n = (v.byteLength - 44) / 2;
    let last = -1, lo = 1e9, hi = 0, peak = 0, cyc = 0, quiet = 1e9;
    for (let i = 1; i < n; i++) { const a = v.getInt16(44 + (i - 1) * 2, true), c = v.getInt16(44 + i * 2, true); peak = Math.max(peak, Math.abs(c)); cyc = Math.max(cyc, Math.abs(c));
      if (a < 0 && c >= 0) { quiet = Math.min(quiet, cyc); cyc = 0; if (last > 0 && i > rate * 4 && i < n - rate * 4) { const f = rate / (i - last); lo = Math.min(lo, f); hi = Math.max(hi, f); } last = i; } }
    const db = (x) => +(20 * Math.log10(x / 32768)).toFixed(4);
    out.push({ id, rate, secs: n / rate, lo: +lo.toFixed(2), hi: +hi.toFixed(2), peak: db(peak), quietest: db(quiet), first: v.getInt16(44, true), last: v.getInt16(44 + (n - 1) * 2, true) });
  }
  return JSON.stringify(out);
})`));
console.log(JSON.stringify(ranges));
const want = [[12, 22], [23, 33], [34, 44]];
check(ranges.every((r, i) => r.lo >= want[i][0] - 0.4 && r.hi <= want[i][1] + 0.4 && r.lo <= want[i][0] + 0.5 && r.hi >= want[i][1] - 0.5), "each sweeps its whole range and never goes outside it");
check(ranges.every((r) => r.peak <= -5 && r.peak > -5.01), "peaks at -5 dB on the mark, never above");
check(ranges.every((r) => r.quietest > -5.01), "the whole track at -5 dB: every cycle's peak there, start to finish (no fades)");
check(ranges.every((r) => r.first === 0 && Math.abs(r.last) < 400), "starts and stops at a zero crossing (no click)");
// in the library's Rebassed list, with the cover, and no Remove in its menu
await b.ev(`document.querySelector('#lib-seg button[data-k="rebass"]').click(), 1`); await b.sleep(800);
const rows = await b.ev(`[...document.querySelectorAll('#lib-list .item')].map((li) => li.querySelector('.t').textContent).join(' | ')`);
console.log("Rebassed:", rows);
check(/Woofer Lube \(12–22 Hz\)/.test(rows) && /23–33/.test(rows) && /34–44/.test(rows), "Library > Rebassed lists them");
await shot("builtins_library");
await b.ev(`document.querySelector('#lib-list .item[data-id="builtin-woofer-lube-23"] .more').click(), 1`); await b.sleep(600);
const menu = await b.ev(`[...document.querySelectorAll('#sheet.open .menu-item')].map((m) => m.textContent).join(' | ')`);
console.log("its menu:", menu);
check(!/Remove|cover/i.test(menu) && /Play/.test(menu), "its menu: play it, no Remove and no cover change");
await shot("builtins_menu");
await b.ev(`import('/js/ui.js').then((u) => (u.closeSheet(), 1))`); await b.sleep(400);
// it plays
await b.ev(`document.querySelector('#lib-list .item[data-id="builtin-woofer-lube-34"]').click(), 1`); await b.sleep(1500);
const pl = JSON.parse(await b.ev(`import('/js/player.js').then(({ player }) => JSON.stringify({ playing: player.playing, title: player.current && player.current.title, artist: player.current && player.current.artist }))`));
check(pl.playing && pl.title === "Woofer Lube (34–44 Hz) (-5dB)" && pl.artist === "Mr FifTeam", "it plays (Mr FifTeam as the artist)");
await b.ev(`import('/js/player.js').then(({ player }) => (player.pause(), 1))`);
// gone (storage cleared, say): back next time the app opens
await b.ev(`import('/js/store.js').then(async (s) => { await s.deleteTrack('builtin-woofer-lube-12'); return 1; })`);
await b.send("Page.reload", { ignoreCache: false }); await b.sleep(4000); await b.ev(unblock);
check(JSON.parse(await mine()).length >= 2, "(reloaded)");
list = []; for (let i = 0; i < 20 && list.length < 3; i++) { list = JSON.parse(await mine()); if (list.length < 3) await b.sleep(500); }
check(list.length === 3, "one missing: made again when the app opens");
// Now Your Country, rebassed three ways by Mr FifTeam: in Rebassed with its cover at once; its song fetched the first
// time it's played (not before), then kept
const nyc = () => b.ev(`import('/js/store.js').then(async (s) => JSON.stringify(await Promise.all((await s.listTracks()).filter((t) => t.id.startsWith('builtin-nyc')).sort((a, c) => a.id.localeCompare(c.id)).map(async (t) => ({ id: t.id, title: t.title, artist: t.artist, kind: t.kind, art: t.hasArt, src: t.src, blob: !!(await s.getBlob(t.id)) || !!(await s.cachedSong(t)) })))))`);
let N = []; for (let i = 0; i < 20 && N.length < 3; i++) { N = JSON.parse(await nyc()); if (N.length < 3) await b.sleep(500); }
console.log(N.map((t) => `${t.title} · ${t.artist} · art ${t.art} · fetched ${t.blob}`).join(" / "));
check(N.length === 3 && N.every((t) => t.kind === "rebass" && t.artist === "Mr FifTeam" && t.art) && N.map((t) => t.title).join(" | ") === "Springsteen (Slowed 80%, Rebass 18-23Hz -5dB) | Springsteen (Rebass 23-32Hz -5dB) | Springsteen (Rebass 28-36Hz -5dB)", "Now Your Country: three rebasses by Mr FifTeam with the cover, in Rebassed with the cover");
await b.ev(`import('/js/ui.js').then((u) => (u.closeSheet(), 1))`);
await b.ev(`document.querySelector('#lib-seg button[data-k="rebass"]').click(), 1`); await b.sleep(500);
await b.ev(`document.querySelector('#lib-list .item[data-id="builtin-nyc-23"]').click(), 1`);
let np = null; for (let i = 0; i < 40; i++) { np = JSON.parse(await b.ev(`import('/js/player.js').then(({ player }) => JSON.stringify({ playing: player.playing, title: player.current && player.current.title, d: player.duration || (document.querySelector('audio') || {}).duration || 0 }))`)); if (np.playing) break; await b.sleep(500); }
const kept = JSON.parse(await nyc()).find((t) => t.id === "builtin-nyc-23");
// every song Mr FifTeam made comes as FLAC: says Lossless in the library, and the file really is FLAC (its header)
const all = JSON.parse(await b.ev(`import('/js/store.js').then(async (s) => JSON.stringify(await Promise.all((await s.listTracks()).filter((t) => t.builtin).map(async (t) => ({ id: t.id, title: t.title, q: t.q && t.q.lossless, fmt: t.id === 'builtin-nyc-23' ? new TextDecoder().decode(new Uint8Array(await (await s.blobFor(t)).slice(0, 4).arrayBuffer())) : '' })))))`));
const badges = await b.ev(`[...document.querySelectorAll('#lib-list .item')].filter((li) => /^builtin-/.test(li.dataset.id)).map((li) => /Lossless/i.test(li.textContent)).every(Boolean)`);
console.log("built-ins:", all.length, "| all lossless:", all.every((t) => t.q), "| the played file starts:", all.find((t) => t.fmt).fmt, "| badges:", badges);
check(all.length === 15 && all.every((t) => t.q) && all.find((t) => t.fmt).fmt === "fLaC" && badges && all.filter((t) => /^99 Luftballons/.test(t.title)).length === 3 && all.filter((t) => /^Freak No More/.test(t.title)).length === 3, "all fifteen built-in rebasses say Lossless, the songs are real FLAC files; 99 Luftballons and Freak No More in three versions");
console.log("played:", JSON.stringify(np), "| kept:", kept.blob);
check(np.playing && np.title === "Springsteen (Rebass 23-32Hz -5dB)" && kept.blob, "played: fetched from the app, plays, and kept for next time");
await b.ev(`import('/js/player.js').then(({ player }) => (player.pause(), 1))`);
await shot("builtins_nyc");
// in the background, every song that comes as a file is fetched and kept (they play at once, offline too)
const got = async () => JSON.parse(await b.ev(`import('/js/store.js').then(async (s) => JSON.stringify(await Promise.all((await s.listTracks()).filter((t) => t.src).map(async (t) => !!(await s.cachedSong(t)) && !(await s.getBlob(t.id))))))`));
let have = []; for (let i = 0; i < 90 && !((have = await got()).length && have.every(Boolean)); i++) await b.sleep(1000);
console.log("fetched in the background:", have.filter(Boolean).length, "of", have.length);
check(have.length === 12 && have.every(Boolean), "all twelve songs that come as files come down with the app by themselves, into their own store (not the library's: no copy twice)");
// one not on the phone yet: plays straight from the site, at once; the next one tapped wins; a broken copy is replaced
const pick = (id) => b.ev(`Promise.all([import('/js/player.js'), import('/js/library.js')]).then(([{ player }, { library }]) => { player.setTracks(library.all()); return player.playFrom(['${id}'], '${id}').then(() => 1); })`);
const on = async () => JSON.parse(await b.ev(`import('/js/player.js').then(({ player: p }) => JSON.stringify({ playing: p.playing, t: p.audio.currentTime, src: p.audio.src.slice(0, 5), id: p.current.id }))`));
await b.ev(`import('/js/store.js').then(async (s) => { const t = (await s.listTracks()).find((x) => x.id === 'builtin-luft-23'); await s.dropSong(t); return 1; })`);
await pick("builtin-luft-23"); await b.sleep(2500); const a1 = await on();
await b.ev(`import('/js/store.js').then(async (s) => { const t = (await s.listTracks()).find((x) => x.id === 'builtin-nyc-28'); await (await caches.open(s.SONG_CACHE)).put(s.songUrl(t), new Response(new Uint8Array(t.size))); return 1; })`);
await pick("builtin-nyc-28"); await b.sleep(3000); const a2 = await on();
await b.ev(`import('/js/store.js').then(async (s) => { const t = (await s.listTracks()).find((x) => x.id === 'builtin-pinch-23'); await (await caches.open(s.SONG_CACHE)).put(s.songUrl(t), new Response(new Uint8Array(1000))); return 1; })`);
const shortOut = await b.ev(`import('/js/store.js').then(async (s) => !(await s.cachedSong((await s.listTracks()).find((x) => x.id === 'builtin-pinch-23'))))`);
pick("builtin-pinch-26"); await pick("builtin-woofer-lube-12"); await b.sleep(1500); const a3 = await on();
console.log("not on the phone:", JSON.stringify(a1), "| a broken copy:", JSON.stringify(a2), "| two tapped:", JSON.stringify(a3));
check(a1.playing && a1.src === "http:" && a1.t > 0.5, "a song not on the phone yet plays straight from the site");
check(a2.playing && a2.src === "http:" && a2.t > 0.5 && shortOut, "a copy that won't play, or isn't all there, is dropped: the song plays from the site");
check(a3.playing && a3.id === "builtin-woofer-lube-12", "two tapped one after the other: the last one plays");
await b.ev(`import('/js/player.js').then(({ player }) => (player.pause(), 1))`);
check(!/fetch\(url, \{ cache/.test(await (await fetch("http://127.0.0.1:8123/sw.js")).text()), "the offline worker leaves the songs to the app");
// saving a rebass as a file, or sending the file to other apps: only for people given /download
await b.ev(`(location.hash = '#rebass', 1)`); await b.sleep(600);
const rbState = () => b.ev(`['rb-save', 'rb-share', 'rb-format'].map((id) => document.getElementById(id).hidden).join() + '|' + ['rb-save', 'rb-share'].map((id) => !!document.getElementById(id).querySelector('.pm-lock')).join()`);
const rbHidden = await rbState();
await b.ev(`(localStorage.setItem('fifteam-test-files', '1'), dispatchEvent(new Event('fifteam-files')), 1)`); await b.sleep(200);
const rbShown = await rbState();
await b.ev(`(localStorage.removeItem('fifteam-test-files'), dispatchEvent(new Event('fifteam-files')), location.hash = '#library', 1)`);
console.log("Rebass's Save and Share (hidden|locked): free", rbHidden, "| unlocked", rbShown);
check(rbHidden === "false,false,false|true,true" && rbShown === "false,false,false|false,false", "Rebass: Save to phone and Share shown to everyone, locked until Premium (or /download)");
// Library > Rebassed: Save to phone in a song's menu, only for people given /download; it saves the song itself
const menuItems = () => b.ev(`new Promise((r) => { location.hash = '#library'; setTimeout(() => { document.querySelector('#lib-list .item[data-id="builtin-nyc-23"] .more, #lib-list .item[data-id="builtin-nyc-23"] [data-act="more"], #lib-list .item[data-id="builtin-nyc-23"] button').click(); setTimeout(() => { const m = [...document.querySelectorAll('.menu-item')].map((x) => x.textContent.trim()); document.querySelector('.menu-item') && import('/js/ui.js').then((u) => u.closeSheet()); r(m.join(' | ')); }, 500); }, 500); })`);
const noSave = await menuItems();
await b.ev(`(localStorage.setItem('fifteam-test-files', '1'), window.__saved = null, window.showSaveFilePicker = async (o) => ({ createWritable: async () => ({ write: async (f) => { window.__saved = { name: o.suggestedName, size: f.size, type: f.type, head: new TextDecoder().decode(new Uint8Array(await f.slice(0, 4).arrayBuffer())) }; }, close: async () => {} }) }), 1)`);
const withSave = await menuItems();
await b.ev(`new Promise((r) => { document.querySelector('#lib-list .item[data-id="builtin-nyc-23"] .more, #lib-list .item[data-id="builtin-nyc-23"] [data-act="more"], #lib-list .item[data-id="builtin-nyc-23"] button').click(); setTimeout(() => { [...document.querySelectorAll('.menu-item')].find((x) => /Save to phone/.test(x.textContent)).click(); r(1); }, 500); })`);
let saved = null; for (let i = 0; i < 40 && !(saved = JSON.parse(await b.ev(`JSON.stringify(window.__saved)`))); i++) await b.sleep(500);
await b.ev(`(localStorage.removeItem('fifteam-test-files'), 1)`);
console.log("library menu:", noSave, "|| with /download:", withSave, "|| saved:", JSON.stringify(saved));
check(/Save to phone/.test(noSave) && /Save to phone/.test(withSave) && saved && saved.name === "Springsteen (Rebass 23-32Hz -5dB).flac" && saved.head === "fLaC" && saved.size === nycSize, "Library: Save to phone in every menu (Premium to use), and it saves the whole lossless song");
// never sent up to an account
const src = await (await fetch("http://127.0.0.1:8123/js/cloud.js")).text();
check(/!t\.builtin/.test(src), "the account's library sync leaves them out");
const errs = b.errors.filter((e) => !/favicon|net::ERR|Failed to load resource/.test(e));
console.log("errors:", errs.join(" | ") || "none");
check(!errs.length, "no errors");
b.close();
console.log(fails ? "FAIL" : "PASS");
