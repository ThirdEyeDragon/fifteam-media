// node test/lyrics.test.mjs (with node test/serve.mjs 8123 running) - Live lyrics, from LRCLIB: a song's name tidied to
// look it up by (the way rebasses and phones name songs), how much slower a copy plays worked out from its name or its
// length against the original's, the right record picked from several, LRC read into lines with every word timed.
// Then in headless Edge with everything off this computer blocked and LRCLIB stood in for inside the page: the switch
// in Settings, a slowed rebass played, its lines over the cover exactly that much later, the cover back between verses,
// moved around the song, kept for next time, a song with none, no internet, and gone with the switch off.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { browser } from "./cdp.mjs";

let fails = 0; const check = (ok, w) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${w}`); if (!ok) fails++; };
const dir = mkdtempSync(join(tmpdir(), "fifteam-lyr-"));
writeFileSync(join(dir, "lyrics.mjs"), readFileSync(fileURLToPath(new URL("../js/lyrics.js", import.meta.url)), "utf8").replace(/^import .*$/gm, "") + "\nconst $ = () => null, bus = { on() {} };\n");
const Ly = await import(pathToFileURL(join(dir, "lyrics.mjs")).href);
rmSync(dir, { recursive: true, force: true });

console.log("the song's name");
const names = [
  ["song name 23-28 -5db", "song name"], ["Freak No More (Slowed 80%, Rebass 18-23Hz -5dB)", "Freak No More"], ["freak-no-more-18-23-slowed-v4", "freak no more"],
  ["99-luftballons-23-33-v4", "99 luftballons"], ["Ocean Eyes slowed 80% 18-23Hz -5dB.flac", "Ocean Eyes"], ["Sweater Weather - slowed + reverb", "Sweater Weather"],
  ["Lose Control [Official Video]", "Lose Control"], ["Heartless - 2009 Remaster", "Heartless"], ["Song 2", "Song 2"], ["Never Gonna Give You Up", "Never Gonna Give You Up"],
  ["Gimme (feat. Someone)", "Gimme (feat. Someone)"],
];
const bad = names.filter(([a, b]) => Ly.cleanTitle(a) !== b);
check(!bad.length, `rebass and file names tidied to the song's own, real names left alone (${bad.map(([a]) => `"${a}" -> "${Ly.cleanTitle(a)}"`).join(", ") || `${names.length} names`})`);
check(Ly.speedOf({ title: "Night Drive (Slowed 85% + Reverb, Rebass 23-33Hz -5dB)" }) === 0.85 && Math.abs(Ly.speedOf({ title: "x (Slowed 80%, Rebass 18Hz -5dB) (Slowed 90%, Rebass 20Hz -5dB)" }) - 0.72) < 1e-9 && Ly.speedOf({ title: "Song (Rebass 23-33Hz -5dB)" }) === 0,
  "how slow, from the name (a rebass of a slowed rebass: both); not said: worked out from the length");
const q1 = Ly.lookupOf({ title: "Perfect Yung Pinch (Slowed 80%, Rebass 15-22Hz -5dB)", artist: "Mr FifTeam", kind: "rebass", duration: 276.9 });
check(q1.title === "Perfect Yung Pinch" && q1.artist === "" && q1.speed === 0.8, "the app's own name for who made it isn't taken as who sang it");
const q2 = Ly.lookupOf({ title: "Nas - N.Y. State of Mind", artist: "", duration: 294 });
check(q2.artist === "Nas" && q2.title === "N.Y. State of Mind", "\"Artist - Title\" with no artist: split");
check(Ly.lookupOf({ kind: "tone", title: "40 Hz" }) === null && Ly.lookupOf({ id: "builtin-woofer-lube-12", title: "Woofer Lube (12–22 Hz) (-5dB)" }) === null, "a tone, a bass test track: nothing to look up");

console.log("picking the record");
const recs = [
  { trackName: "Springsteen", artistName: "Someone Else", duration: 200, syncedLyrics: "other" },
  { trackName: "Springsteen", artistName: "Eric Church", duration: 272, syncedLyrics: "edit" },
  { trackName: "Springsteen", artistName: "Eric Church", duration: 263, syncedLyrics: "album" },
  { trackName: "Springsteen (Live)", artistName: "Eric Church", duration: 300, syncedLyrics: "live" },
  { trackName: "Springsteen", artistName: "Eric Church", duration: 263, plainLyrics: "no timing" },
];
const p1 = Ly.pickOf(recs, Ly.lookupOf({ title: "Springsteen (Slowed 80%, Rebass 18-23Hz -5dB)", kind: "rebass", duration: 329.24 }));
check(p1 && p1.rec.syncedLyrics === "album" && p1.k === 0.8, `slowed 80% (its name says): the one whose length is 80% of this copy's, timed 0.8 (${p1 && p1.rec.syncedLyrics} ${p1 && p1.k})`);
const p2 = Ly.pickOf(recs, Ly.lookupOf({ title: "Springsteen slowed + reverb", duration: 329.24 }));
check(p2 && p2.rec.syncedLyrics === "album" && p2.k === 0.8, `slowed, not saying how much: worked out from the lengths, 263 s against 329 s: 0.8 (${p2 && p2.rec.syncedLyrics} ${p2 && p2.k})`);
const p3 = Ly.pickOf(recs, Ly.lookupOf({ title: "Springsteen (Rebass 23-32Hz -5dB)", kind: "rebass", duration: 263.39 }));
check(p3 && p3.rec.syncedLyrics === "album" && p3.k === 1, `not slowed: the same length, as it is (${p3 && p3.rec.syncedLyrics} ${p3 && p3.k})`);
const p4 = Ly.pickOf([{ trackName: "Perfect", artistName: "Ed Sheeran", duration: 263, syncedLyrics: "ed" }, { trackName: "Perfect", artistName: "Yung Pinch", duration: 221, syncedLyrics: "pinch" }], Ly.lookupOf({ title: "Perfect Yung Pinch (Rebass 23-33Hz -5dB)", kind: "rebass", duration: 221.52 }));
check(p4 && p4.rec.syncedLyrics === "pinch", "the singer in the title: the song of that name by them, not someone else's");
const p5 = Ly.pickOf([{ trackName: "Déjà Vu", artistName: "Beyoncé", duration: 240, syncedLyrics: "dv" }], Ly.lookupOf({ title: "Deja Vu", artist: "Beyonce", duration: 240.4 }));
check(p5 && p5.rec.syncedLyrics === "dv" && p5.score >= 4.5, "accents or none: the same name");
check(!Ly.pickOf([{ trackName: "Other Song", artistName: "Eric Church", duration: 263, syncedLyrics: "x" }], Ly.lookupOf({ title: "Springsteen", duration: 263 })), "another song: none (no words rather than the wrong ones)");

console.log("lines in time");
const lrc = Ly.parseLrc("[ar:Someone]\n[offset:+500]\n[00:12.50]First line\n[00:15.00][01:15.00]Twice\n[00:20.10]\n[00:21.7]Last\n[00:30.00]♪");
check(lrc.length === 6 && lrc[0].t === 12 && lrc[1].text === "Twice" && lrc[5].t === 74.5 && lrc[2].text === "" && lrc[4].text === "", "LRC: in order, a line sung twice at both times, the file's offset, a pause or a ♪ kept empty");
const ls = Ly.linesOf(Ly.parseLrc("[00:10.00]Hello there my friend\n[00:12.00]Second line\n[00:30.00]After the break, a much longer line that needs splitting"), 0.8);
check(Math.abs(ls[0].t0 - 12.5) < 1e-9 && Math.abs(ls[1].t0 - 15) < 1e-9 && Math.abs(ls[2].t0 - 37.5) < 1e-9, "slowed to 80%: every line 1.25 times as far in");
check(ls[0].words.every((w, i, a) => w.t1 > w.t0 && (!i || w.t0 >= a[i - 1].t1 - 1e-9)) && ls[0].words[3].t1 <= 15, "each word timed, one after another, all before the next line");
check(ls.length >= 4 && ls.slice(2).every((l) => l.words.map((w) => w.w).join(" ").length <= 34), "a long line split for the screen");
const enh = Ly.linesOf(Ly.parseLrc("[00:05.00]<00:05.00>Each <00:05.50>word <00:06.20>timed"), 1)[0].words;
check(enh[1].t0 === 5.5 && enh[2].t0 === 6.2, "where the LRC times each word itself: its own timing");

// ---- the screen
const b = await browser({ flags: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"] });
const unblock = `(() => { const s = document.createElement('style'); s.textContent = '#acct,#gate{display:none!important}'; document.head.append(s); return 1; })()`;
await b.open("http://127.0.0.1:8123/#library", 4000);
await b.ev(`localStorage.setItem('fifteam-test-premium', '1'), localStorage.removeItem('fifteam-lyrics'), localStorage.removeItem('fifteam-lyrics-2'), location.reload(), 1`);
await b.sleep(3500); await b.ev(unblock);
// (LRCLIB, stood in for: what it was asked; the song's lines 0.4, 2.0 and, after a break, 8.4 s into its 10 s; "no internet" for one song)
await b.ev(`(() => {
  window.__asked = []; window.__offline = false;
  const real = window.fetch;
  const rec = { id: 1, trackName: 'Night Drive', artistName: 'Test Artist', duration: 10, instrumental: false, plainLyrics: 'Low end rolling', syncedLyrics: '[00:00.40]Low end rolling\\n[00:02.00]Windows shaking\\n[00:04.80]\\n[00:08.40]All night long' };
  const json = (x, st = 200) => Promise.resolve(new Response(JSON.stringify(x), { status: st, headers: { 'Content-Type': 'application/json' } }));
  window.fetch = (u, o) => {
    const s = String(u);
    if (!s.startsWith('https://lrclib.net/')) return real(u, o);
    window.__asked.push({ url: s, client: (o && o.headers && o.headers['Lrclib-Client']) || '' });
    const p = new URL(s);
    if (window.__offline) return Promise.reject(new TypeError('Failed to fetch'));
    if (p.pathname === '/api/get') return /night drive/i.test(p.searchParams.get('track_name')) && +p.searchParams.get('duration') === 10 ? json(rec) : json({ code: 404 }, 404);
    return json(/night drive/i.test(p.searchParams.get('q') || p.searchParams.get('track_name') || '') ? [rec] : []);
  };
  return 1;
})()`);
// (songs: 12.5 s of a low tone, a slowed rebass named the way the app names them; and two more)
const addSong = (name, secs) => b.ev(`(async () => {
  const sr = 8000, n = sr * ${secs}, head = new ArrayBuffer(44), v = new DataView(head), w4 = (o, t) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  w4(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w4(8, 'WAVE'); w4(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w4(36, 'data'); v.setUint32(40, n * 2, true);
  const pcm = new Int16Array(n); for (let i = 0; i < n; i++) pcm[i] = Math.sin(i / sr * 2 * Math.PI * 55) * 6000;
  const L = await import('/js/library.js'); await L.importFiles([new File([head, pcm], ${JSON.stringify(name)}, { type: 'audio/wav' })]); return 1;
})()`);
await addSong("Test Artist - Night Drive (Slowed 80%, Rebass 23-33Hz -5dB).wav", 12.5); await b.sleep(500);
await addSong("Nothing Known 23-28 -5db.wav", 4); await b.sleep(500);
await addSong("Offline Song.wav", 4); await b.sleep(500);
// the switch, in Settings under Radio mode
await b.ev(`document.getElementById('btn-settings').click(), 1`); await b.sleep(800);
const order = await b.ev(`[...document.querySelectorAll('.set-row')].map((r) => r.querySelector('input[type=checkbox]') ? r.querySelector('input[type=checkbox]').id : '').filter(Boolean).join(',')`);
const sub = await b.ev(`((document.getElementById('set-lyrics').closest('.set-row') || {}).textContent || '').replace(/\\s+/g, ' ').trim()`);
check(/set-radio,set-lyrics/.test(order) && !(await b.ev(`document.getElementById('set-lyrics').checked`)) && /words in time/i.test(sub) && !/MB|download|heard/i.test(sub), `Live lyrics: a switch right under Radio mode, off to start, nothing to download ("${sub}")`);
await b.ev(`(() => { const c = document.getElementById('set-lyrics'); c.checked = true; c.dispatchEvent(new Event('change')); return 1; })()`); await b.sleep(300);
const toastText = await b.ev(`(document.getElementById('toast') || {}).textContent || ''`);
await b.ev(`document.getElementById('sheet').classList.remove('open'), 1`); await b.sleep(300);
check(await b.ev(`localStorage.getItem('fifteam-lyrics') === 'on'`) && !/MB/.test(toastText), `switched on, and kept ("${toastText.trim()}")`);
// play it, on the Player
const play = (re) => b.ev(`(async () => { const L = await import('/js/library.js'), P = await import('/js/player.js'); const s = L.library.songs().find((x) => ${re}.test(x.title)); location.hash = '#player'; await P.player.playFrom([s.id], s.id); P.player.pause(); return 1; })()`);
await play("/Night Drive/");
for (let i = 0; i < 40 && !(await b.ev(`import('/js/lyrics.js').then((m) => m.lyrics.state.lines.length)`)); i++) await b.sleep(150);
const asked = JSON.parse(await b.ev(`JSON.stringify(window.__asked)`)), u = new URL((asked[0] || {}).url || "https://x/");
check(asked.length === 1 && u.pathname === "/api/get" && u.searchParams.get("track_name") === "Night Drive" && u.searchParams.get("artist_name") === "Test Artist" && u.searchParams.get("duration") === "10" && /FifTeam Media/.test(asked[0].client),
  `asked LRCLIB once, for the song it came from: its title, artist and its own length (12.5 s at 80% = 10 s), saying who's asking (${u.search})`);
const st = JSON.parse(await b.ev(`import('/js/lyrics.js').then((m) => JSON.stringify({ k: m.lyrics.state.k, t0: m.lyrics.state.lines.map((l) => +l.t0.toFixed(3)) }))`));
check(st.k === 0.8 && st.t0.join() === "0.5,2.5,10.5", `its lines, slowed with it: 0.4, 2.0, 8.4 s in the song, ${st.t0.join(", ")} s in this copy`);
const playAt = (t) => b.ev(`import('/js/player.js').then((m) => { const a = m.player.audio; a.currentTime = ${t}; return a.play().then(() => 1); })`);
const look = async () => JSON.parse(await b.ev(`import('/js/player.js').then((m) => JSON.stringify({ t: m.player.audio.currentTime, on: document.getElementById('view-player').classList.contains('lyr-on'), rest: document.getElementById('np-lyrics').classList.contains('rest'), now: ((document.querySelector('#np-lyrics .lyr-ln.now') || {}).textContent || '').replace(/\\s+/g, ' ').trim(), past: ((document.querySelector('#np-lyrics .lyr-ln.past') || {}).textContent || '').trim(), next: ((document.querySelector('#np-lyrics .lyr-ln.next') || {}).textContent || '').trim(), p: [...document.querySelectorAll('#np-lyrics .lyr-ln.now .lyr-w')].map((w) => +w.style.getPropertyValue('--p') || 0), n: document.querySelectorAll('#np-lyrics .lyr-ln.now').length }))`));
await playAt(0.8); await b.sleep(250);
const v1 = await look();
check(v1.on && !v1.rest && v1.now === "Low end rolling" && /Windows shaking/.test(v1.next), `the first line over the blurred cover, the next one waiting below ("${v1.now}" at ${v1.t.toFixed(2)} s)`);
check(v1.p.some((p) => p > 0) && v1.p.some((p) => p < 1), `its words filling in as they're sung (${v1.p.map((p) => p.toFixed(2)).join(" ")})`);
await playAt(2.65); await b.sleep(250);
const v2 = await look();
check(v2.now === "Windows shaking" && /Low end rolling/.test(v2.past) && v2.n === 1, `2.5 s in, not 2.0: the second line, the first above it ("${v2.now}" at ${v2.t.toFixed(2)} s)`);
await playAt(7.4); await b.sleep(300);
const v3 = await look();
check(!v3.on && v3.rest, `between verses: the words step aside, the cover sharp again (${v3.t.toFixed(2)} s)`);
await playAt(9.8); await b.sleep(300);
const v4 = await look();
check(v4.on && v4.now === "All night long", `just before the next line: back ("${v4.now}" at ${v4.t.toFixed(2)} s)`);
await playAt(1.2); await b.sleep(300);
const v5 = await look();
check(v5.now === "Low end rolling" && v5.n === 1, `moved back: the line at the playhead ("${v5.now}" at ${v5.t.toFixed(2)} s)`);
await b.ev(`import('/js/player.js').then((m) => m.player.pause()).then(() => 1)`);
// kept: the same song again doesn't ask again
await play("/Night Drive/");
for (let i = 0; i < 20 && !(await b.ev(`import('/js/lyrics.js').then((m) => m.lyrics.state.lines.length)`)); i++) await b.sleep(100);
check((await b.ev(`window.__asked.length`)) === 1 && (await b.ev(`import('/js/lyrics.js').then((m) => m.lyrics.state.lines.length)`)) === 3, "played again: from the phone, not asked again");
// a song LRCLIB hasn't got: a quiet word, nothing made up
await play("/Nothing Known/"); await b.sleep(700);
const miss = JSON.parse(await b.ev(`JSON.stringify({ note: ((document.querySelector('#np-lyrics .lyr-note') || {}).textContent || ''), lines: document.querySelectorAll('#np-lyrics .lyr-ln').length, asked: window.__asked.slice(1).map((a) => new URL(a.url).searchParams.get('q') || new URL(a.url).searchParams.get('track_name')) })`));
check(/no lyrics/i.test(miss.note) && !miss.lines && miss.asked.length && miss.asked.every((x) => x === "Nothing Known"), `none found: "${miss.note}", and no words; asked for "${miss.asked[0]}"`);
// no internet: said, and not kept as having none
await b.ev(`window.__offline = true, 1`);
await play("/Offline Song/"); await b.sleep(700);
const off = JSON.parse(await b.ev(`JSON.stringify({ note: ((document.querySelector('#np-lyrics .lyr-note') || {}).textContent || ''), kept: Object.keys(JSON.parse(localStorage.getItem('fifteam-lyrics-2') || '{}')).filter((k) => /offline/.test(k)).length })`));
check(/internet|moment/i.test(off.note) && off.kept === 0, `couldn't ask: "${off.note}", and asked again later (not kept as having none)`);
await b.ev(`window.__offline = false, 1`);
// nothing of the old listener asked for
const old = await b.ev(`performance.getEntriesByType('resource').filter((r) => /whisper|lyrics-worker|hearing/.test(r.name)).length`);
check(old === 0, "no listening model downloaded, no worker started");
// off
await b.ev(`import('/js/lyrics.js').then((m) => m.setLyrics(false)).then(() => 1)`); await b.sleep(300);
check(!(await b.ev(`document.getElementById('view-player').classList.contains('lyr-on') || !!document.querySelector('#np-lyrics .lyr-ln')`)), "switched off: gone, the cover as it was");
b.close();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
