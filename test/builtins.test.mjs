// node test/builtins.test.mjs [screenshot folder] (with node test/serve.mjs 8123 running) - the app's own tracks: Woofer
// Lube by Mr FifTeam in three ranges, in Rebassed on every fresh copy of the app, each a sweep only within its range, with
// its cover; they can't be removed, come back if they're gone, and are never sent up to an account.
import { browser } from "./cdp.mjs";
import { writeFileSync } from "node:fs";
const OUT = process.argv[2];
const b = await browser();
let fails = 0; const check = (ok, w) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${w}`); if (!ok) fails++; };
const shot = async (n) => { if (!OUT) return; const r = await b.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 390, height: 844, scale: 1.5 } }); writeFileSync(`${OUT}/${n}.png`, Buffer.from(r.result.data, "base64")); };
const unblock = `(() => { [...document.querySelectorAll('body > *')].filter(e => /Sign in to use|What should we call you/.test(e.textContent) && !e.querySelector('#app')).forEach(e => e.remove()); const a = document.getElementById('app'); if (a) a.inert = false; return 1; })()`;
const mine = () => b.ev(`import('/js/store.js').then(async (s) => JSON.stringify((await s.listTracks()).filter((t) => t.builtin).sort((a, c) => a.id.localeCompare(c.id)).map((t) => ({ id: t.id, title: t.title, artist: t.artist, kind: t.kind, note: t.note, d: t.duration, art: t.hasArt, size: t.size }))))`);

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
// never sent up to an account
const src = await (await fetch("http://127.0.0.1:8123/js/cloud.js")).text();
check(/!t\.builtin/.test(src), "the account's library sync leaves them out");
const errs = b.errors.filter((e) => !/favicon|net::ERR|Failed to load resource/.test(e));
console.log("errors:", errs.join(" | ") || "none");
check(!errs.length, "no errors");
b.close();
console.log(fails ? "FAIL" : "PASS");
