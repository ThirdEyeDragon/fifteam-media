// node test/lyrics.test.mjs (with node test/serve.mjs 8123 running) - Live lyrics: a song's name tidied to look it up
// by, LRC read into lines in time, a slowed rebass's lines stretched to match; then in headless Edge, with LRCLIB stood
// in for inside the page (nothing goes out): the switch in Settings, a song played, its lines coming up in time over
// the cover and lighting up as they're sung, kept for next time, and gone with the switch off.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { browser } from "./cdp.mjs";

let fails = 0; const check = (ok, w) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${w}`); if (!ok) fails++; };

// ---- the lookup (its browser imports stood in for)
const dir = mkdtempSync(join(tmpdir(), "fifteam-lyr-"));
writeFileSync(join(dir, "lyrics.mjs"), readFileSync(fileURLToPath(new URL("../js/lyrics.js", import.meta.url)), "utf8").replace(/^import .*$/gm, "") + "\nconst $ = () => null, bus = { on() {} };\n");
const Ly = await import(pathToFileURL(join(dir, "lyrics.mjs")).href);
rmSync(dir, { recursive: true, force: true });
console.log("looking a song up");
check(Ly.cleanTitle("Night Drive (Slowed 85% + Reverb, Custom bass -3dB)") === "Night Drive", "a rebass's name: the song's own");
check(Ly.cleanTitle("Lose Control [Official Video]") === "Lose Control" && Ly.cleanTitle("Song (Remastered 2011).mp3") === "Song", "\"[Official Video]\", \"(Remastered)\", the file's ending: off");
check(Ly.cleanTitle("Gimme (feat. Someone)") === "Gimme (feat. Someone)", "who's featured: kept (the second try leaves it out)");
const q = Ly.lookupOf({ title: "Test Artist - Night Drive", artist: "", duration: 200 });
check(q.artist === "Test Artist" && q.title === "Night Drive" && q.dur === 200 && !q.album, "\"Artist - Title\" with no artist: split");
const slow = { kind: "rebass", title: "Night Drive (Slowed 80%, Custom bass -3dB)", artist: "A", album: "Rebassed", duration: 250 };
check(Ly.speedOf(slow) === 0.8 && Ly.lookupOf(slow).dur === 200 && !Ly.lookupOf(slow).album, "slowed to 80%: looked up as the song's own length (200 s), not as \"Rebassed\"");
check(Ly.lookupOf({ kind: "tone", title: "40 Hz" }) === null, "a tone: nothing to look up");
const lines = Ly.parseLrc("[ar:Someone]\n[00:12.50]First line\n[00:15.00][01:15.00]Twice\n[00:20.10]\n[00:21.7]Last");
check(lines.length === 5 && lines[0].t === 12.5 && lines[0].text === "First line" && lines[1].text === "Twice" && lines[4].t === 75 && lines[2].text === "" && lines[3].text === "Last", "LRC: in order, a line sung twice at both times, a pause kept empty");

// ---- the screen
const b = await browser();
const unblock = `(() => { const s = document.createElement('style'); s.textContent = '#acct,#gate{display:none!important}'; document.head.append(s); return 1; })()`;
await b.open("http://127.0.0.1:8123/#library", 4000);
await b.ev(`localStorage.setItem('fifteam-test-premium', '1'), localStorage.removeItem('fifteam-lyrics'), localStorage.removeItem('fifteam-lyrics-cache'), location.reload(), 1`);
await b.sleep(3500); await b.ev(unblock);
// (LRCLIB, stood in for: what it was asked, and lines a second and a half apart)
await b.ev(`(() => {
  window.__asked = [];
  const real = window.fetch;
  window.fetch = (u, o) => {
    const s = String(u);
    if (!s.startsWith('https://lrclib.net/')) return real(u, o);
    window.__asked.push({ url: s, client: (o && o.headers && o.headers['Lrclib-Client']) || '' });
    const body = { id: 1, trackName: 'Night Drive', artistName: 'Test Artist', duration: 6, instrumental: false, plainLyrics: 'Low end rolling\\nWindows shaking\\nAll night long', syncedLyrics: '[00:00.40]Low end rolling\\n[00:02.00]Windows shaking\\n[00:03.60]All night long' };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  };
  return 1;
})()`);
// (a song: six seconds of a low tone, named the way phones often name files)
await b.ev(`(async () => {
  const sr = 8000, n = sr * 6, head = new ArrayBuffer(44), v = new DataView(head), w4 = (o, t) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  w4(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w4(8, 'WAVE'); w4(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w4(36, 'data'); v.setUint32(40, n * 2, true);
  const pcm = new Int16Array(n); for (let i = 0; i < n; i++) pcm[i] = Math.sin(i / sr * 2 * Math.PI * 55) * 6000;
  const L = await import('/js/library.js'); await L.importFiles([new File([head, pcm], 'Test Artist - Night Drive.wav', { type: 'audio/wav' })]); return 1;
})()`); await b.sleep(800);
// the switch, in Settings under Radio mode
await b.ev(`document.getElementById('btn-settings').click(), 1`); await b.sleep(800);
const order = await b.ev(`[...document.querySelectorAll('.set-row')].map((r) => r.querySelector('input[type=checkbox]') ? r.querySelector('input[type=checkbox]').id : '').filter(Boolean).join(',')`);
check(/set-radio,set-lyrics/.test(order) && !(await b.ev(`document.getElementById('set-lyrics').checked`)), `Live lyrics: a switch right under Radio mode, off to start (${order})`);
await b.ev(`(() => { const c = document.getElementById('set-lyrics'); c.checked = true; c.dispatchEvent(new Event('change')); return 1; })()`); await b.sleep(300);
await b.ev(`document.getElementById('sheet').classList.remove('open'), 1`); await b.sleep(300);
check(await b.ev(`localStorage.getItem('fifteam-lyrics') === 'on'`), "switched on, and kept");
// play it, on the Player
await b.ev(`(async () => { const L = await import('/js/library.js'), P = await import('/js/player.js'); const s = L.library.songs().find((x) => /Night Drive/.test(x.title)); location.hash = '#player'; await P.player.playFrom([s.id], s.id); return 1; })()`);
await b.sleep(1300);
const a1 = await b.ev(`JSON.stringify(window.__asked)`), asked = JSON.parse(a1)[0] || { url: "" }, u = new URL(asked.url || "https://x/");
check(u.pathname === "/api/get" && u.searchParams.get("track_name") === "Night Drive" && u.searchParams.get("artist_name") === "Test Artist" && u.searchParams.get("duration") === "6" && /FifTeam Media/.test(asked.client), `asked LRCLIB by title, artist and length, saying who's asking (${u.search})`);
const now1 = await b.ev(`(document.querySelector('#np-lyrics .lyr-ln.now') || {}).textContent || ''`);
check(await b.ev(`document.getElementById('view-player').classList.contains('lyr-on')`) && /Low end rolling/.test(now1), `the first line over the cover (${now1.trim()})`);
await b.sleep(1400);
const s2 = await b.ev(`JSON.stringify({ now: (document.querySelector('#np-lyrics .lyr-ln.now') || {}).textContent, past: (document.querySelector('#np-lyrics .lyr-ln.past') || {}).textContent, next: (document.querySelector('#np-lyrics .lyr-ln.next') || {}).textContent, sung: document.querySelectorAll('#np-lyrics .lyr-ln.now .lyr-w.sung').length, t: document.querySelector('audio') ? 0 : 0 })`);
const v2 = JSON.parse(s2);
check(/Windows shaking/.test(v2.now) && /Low end rolling/.test(v2.past || "") && /All night long/.test(v2.next || ""), `in time: the next line up, the one before above it, the one after below (${(v2.now || "").trim()})`);
check(v2.sung >= 1, `the words lighting up as they're sung (${v2.sung})`);
// kept: the same song again doesn't ask again
await b.ev(`(async () => { const L = await import('/js/library.js'), P = await import('/js/player.js'); const s = L.library.songs().find((x) => /Night Drive/.test(x.title)); await P.player.playFrom([s.id], s.id); return 1; })()`);
await b.sleep(900);
check((await b.ev(`window.__asked.length`)) === 1 && /Low end rolling|Windows shaking/.test(await b.ev(`(document.querySelector('#np-lyrics .lyr-ln.now') || {}).textContent || ''`)), "played again: from the phone, not asked again");
// off
await b.ev(`import('/js/lyrics.js').then((m) => m.setLyrics(false)).then(() => 1)`); await b.sleep(300);
check(!(await b.ev(`document.getElementById('view-player').classList.contains('lyr-on') || !!document.querySelector('#np-lyrics .lyr-ln')`)), "switched off: gone, the cover as it was");
await b.ev(`import('/js/player.js').then((m) => m.player.pause()).then(() => 1)`);
b.close();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
