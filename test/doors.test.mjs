// node test/doors.test.mjs (with node test/serve.mjs 8123 running) - Doors & walls: the speakers (every one whole, no
// two alike), the panels (a layout that fits, problems found), the loudness (louder up close, with more power, with more
// doors; quieter behind a wall than in front of it), then the screen itself in headless Edge: a door and a wall drawn,
// a speaker added, Fill, and the distance test walked back.
import { SPEAKERS, KINDS, speaker, specLine } from "../js/speakers.js";
import { SHAPES, layout, problems, placeAll, levelBehind, levelAt, fadesAt, totals, likeOf, freeSpot } from "../js/doormath.js";
import { browser } from "./cdp.mjs";

let fails = 0; const check = (ok, w) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${w}`); if (!ok) fails++; };

// ---- the speakers
const ids = new Set(SPEAKERS.map((s) => s.id));
check(SPEAKERS.length >= 120 && ids.size === SPEAKERS.length, `${SPEAKERS.length} speakers, every id its own`);
check(SPEAKERS.every((s) => KINDS[s.kind] && s.rms > 0 && s.sens > 70 && s.sens < 125 && s.ohms > 0 && s.w > 0 && s.h > 0 && s.cut > 0 && s.bands.length === 3), "every speaker whole: kind, power, sensitivity, size, cutout, bands");
for (const [what, f] of [["6.5″", (s) => s.size === "6.5"], ["8″", (s) => s.size === "8"], ["2-way", (s) => s.kind === "coax2"], ["3-way", (s) => s.kind === "coax3"], ["midrange", (s) => s.kind === "mid"], ["midbass", (s) => s.kind === "midbass"], ["tweeters", (s) => s.kind === "tweeter"]])
  check(SPEAKERS.filter(f).length >= 6, `plenty of ${what} (${SPEAKERS.filter(f).length})`);
check(SPEAKERS.filter((s) => s.brand !== "Typical").every((s) => s.src), "every real speaker says where its numbers come from");
check(SPEAKERS.filter((s) => s.kind !== "tweeter" && s.kind !== "horn").every((s) => s.sens >= 84 && s.sens <= 103) && SPEAKERS.filter((s) => s.kind === "tweeter" || s.kind === "horn").every((s) => s.sens >= 85 && s.sens <= 113), "sensitivities in the range real speakers have (1 W, 1 m)");
check(speaker("jbl-club-64").sens < 90 && speaker("beyma-6mi100").sens === 94, "a 2.83 V rating turned into 1 W (a 3 ohm JBL loses 4.3 dB; an 8 ohm driver none)");
check(speaker("no-such-thing").id === "typical-mid-6-5" && /6\.5″ mid/.test(specLine(speaker("typical-mid-6-5"))), "an unknown speaker falls back to a typical 6.5″ mid");

// ---- the panels
const mid = speaker("prv-audio-6mr500-ndy-4"), eight = speaker("ds18-pro-x8m");
const door = { kind: "door", shape: "front", w: 40, h: 22, r: 1.5, items: layout({ kind: "door", shape: "front", w: 40, h: 22, r: 1.5 }, mid, 4).map((p) => ({ spk: mid.id, ...p })) };
let pr = problems(door);
check(door.items.length === 4 && !pr.out.size && !pr.hit.size, "4 mids laid out on a front door: all on it, none overlapping");
for (const [k] of SHAPES.wall) {
  const w = { kind: "wall", shape: k, w: 60, h: 40, r: 2 }; w.items = layout(w, eight, 12).map((p) => ({ spk: eight.id, ...p }));
  pr = problems(w);
  check(w.items.length === 12 && !pr.out.size && !pr.hit.size, `12 8″s on a 60″ × 40″ ${k} wall, clean`);
}
const crowded = { kind: "door", shape: "rect", w: 20, h: 10, r: 0, items: [{ spk: mid.id, x: 5, y: 5 }, { spk: mid.id, x: 8, y: 5 }, { spk: mid.id, x: 19, y: 5 }] };
pr = problems(crowded);
check(pr.hit.has(0) && pr.hit.has(1) && pr.out.has(2), "overlapping and off-the-edge speakers found");
check(freeSpot({ kind: "door", shape: "rect", w: 8, h: 8, r: 0, items: [{ spk: mid.id, x: 4, y: 4 }] }, mid) === null, "no free spot on a full panel");
const t = totals(door);
check(t.n === 4 && t.rms === 4 * mid.rms && t.holes.length === 1 && t.holes[0].n === 4, "the cut list: 4 holes of one size, the rated power added up");

// ---- loudness
const wall = { kind: "wall", shape: "rect", w: 60, h: 40, r: 2 }; wall.items = layout(wall, eight, 12).map((p) => ({ spk: eight.id, ...p }));
const two = placeAll({ mode: "2", front: door, rear: door, wall, power: null }).src, four = placeAll({ mode: "4", front: door, rear: door, wall, power: null }).src;
const w = placeAll({ mode: "wall", front: door, rear: door, wall, power: null }).src;
const at = (src, m) => levelBehind(src, m).db;
check(two.length === 8 && four.length === 16 && w.length === 12, "2 doors, 4 doors and the wall: the right number of speakers placed");
check(at(two, 1) > at(two, 10) && at(two, 10) > at(two, 100), "quieter the further back");
check(at(four, 3) > at(two, 3) + 2, "4 doors louder than 2");
check(at(placeAll({ mode: "2", front: door, power: 100 }).src, 3) < at(placeAll({ mode: "2", front: door, power: 2000 }).src, 3) - 6, "more power, louder");
check(levelAt(w, 0, 3).db > levelAt(w, 0, -8).db + 3, "louder behind the car (in front of the wall) than in front of the car");
check(at(two, 1) > 105 && at(two, 1) < 140, `2 doors at 1 m: ${at(two, 1).toFixed(1)} dB, a believable number`);
const f = fadesAt(two);
check(f == null || (f > 50 && at(two, f) < 66), `fades into traffic${f ? ` at ${Math.round(f)} m` : " past the range"}`);
check(typeof likeOf(130) === "string" && likeOf(130) !== likeOf(70), "a comparison for each level");

// ---- the screen
const b = await browser();
const unblock = `(() => { const s = document.createElement('style'); s.textContent = '#acct,#gate{display:none!important}'; document.head.append(s); return 1; })()`;
await b.open("http://127.0.0.1:8123/#box", 4000);
await b.ev(`localStorage.setItem('fifteam-box-cat', 'doors'), localStorage.removeItem('fifteam-panels'), localStorage.removeItem('fifteam-doorwalls'), location.reload(), 1`);
await b.sleep(4000); await b.ev(unblock); await b.sleep(600);
const st = () => b.ev(`JSON.parse(localStorage.getItem('fifteam-panels') || '[]').map((p) => p.kind + ':' + p.items.length).join(' ')`);
check(await b.ev(`document.getElementById('bx-root').classList.contains('dw-on') && getComputedStyle(document.getElementById('bx-3dcard')).display === 'none' && !!document.getElementById('dw-canvas') && document.getElementById('dw-canvas').height > 100`), "Doors & walls opens in Box, the box designer hidden, the door drawn");
check(/^door:\d+ wall:\d+$/.test(await st()), `a door and a wall to start with (${await st()})`);
await b.ev(`document.querySelector('#dw-tabs [data-k=wall]').click(), 1`); await b.sleep(400);
const n0 = await b.ev(`JSON.parse(localStorage.getItem('fifteam-panels')).find((p) => p.kind === 'wall').items.length`);
await b.ev(`document.querySelector('.dw-acts .btn.primary').click(), 1`); await b.sleep(500);
const rows = await b.ev(`document.querySelectorAll('.dw-list .dw-spkrow').length`);
await b.ev(`[...document.querySelectorAll('.dw-filters .chip')].find((c) => c.textContent === '3-way').click(), 1`); await b.sleep(200);
const coax3 = await b.ev(`[...document.querySelectorAll('.dw-list .dw-spkrow small')].every((s) => / 3-way /.test(' ' + s.textContent + ' ') || /3-way/.test(s.textContent))`);
check(rows > 120 && coax3, `the picker lists them all (${rows}), and a filter narrows them`);
await b.ev(`[...document.querySelectorAll('.dw-filters .chip')].find((c) => c.textContent === '6.5″').click(), 1`); await b.sleep(200);
await b.ev(`document.querySelector('.dw-list .dw-spkrow').click(), 1`); await b.sleep(400);
const n1 = await b.ev(`JSON.parse(localStorage.getItem('fifteam-panels')).find((p) => p.kind === 'wall').items.length`);
check(n1 === n0 + 1, "a speaker added to the wall");
await b.ev(`document.querySelector('.dw-acts .btn:not(.primary)').click(), 1`); await b.sleep(400);
await b.ev(`[...document.querySelectorAll('.sheet-panel .btn.primary')].pop().click(), 1`); await b.sleep(400);
const n2 = await b.ev(`JSON.parse(localStorage.getItem('fifteam-panels')).find((p) => p.kind === 'wall').items.length`);
check(n2 === 12 && /12 holes/.test(await b.ev(`document.getElementById('dw-cut').textContent`)), "Fill: 12 on the wall, 12 holes in the cut list");
await b.ev(`document.querySelector('#dw-tabs [data-k=test]').click(), 1`); await b.sleep(800);
const db = () => b.ev(`parseFloat(document.querySelector('#dw-db .dw-dbn').textContent)`);
const near = await db();
await b.ev(`(() => { const s = document.getElementById('dw-dist'); s.value = 800; s.dispatchEvent(new Event('input')); return 1; })()`); await b.sleep(300);
const far = await db();
check(near > 100 && far < near - 15 && /behind the car/.test(await b.ev(`document.getElementById('dw-where').textContent`)), `walking back: ${near} dB close, ${far} dB far`);
await b.ev(`document.querySelector('#dw-mode [data-k="4"]').click(), 1`); await b.sleep(600);
const four4 = await db();
await b.ev(`document.querySelector('#dw-mode [data-k="2"]').click(), 1`); await b.sleep(600);
check(four4 > (await db()) + 2, "4 doors open: louder than 2");
await b.ev(`(() => { const s = document.getElementById('dw-power'); s.value = 1000; s.dispatchEvent(new Event('input')); return 1; })()`); await b.sleep(300);
check(await b.ev(`document.getElementById('dw-pnote').classList.contains('dw-warn') && !document.getElementById('dw-rated').classList.contains('on')`), "past the rated power: a warning");
check(!(await b.ev(`!!document.querySelector('.dw-walk .btn, .dw-step')`)), "no Walk back / Closer buttons: a slider");
// (a song in the library: one second of a tone)
await b.ev(`(async () => {
  const sr = 8000, n = sr, head = new ArrayBuffer(44), v = new DataView(head), w4 = (o, t) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  w4(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w4(8, 'WAVE'); w4(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w4(36, 'data'); v.setUint32(40, n * 2, true);
  const pcm = new Int16Array(n); for (let i = 0; i < n; i++) pcm[i] = Math.sin(i / sr * 2 * Math.PI * 110) * 9000;
  const L = await import('/js/library.js'); await L.importFiles([new File([head, pcm], 'Door test.wav', { type: 'audio/wav' })]); return 1;
})()`); await b.sleep(800);
await b.ev(`document.querySelector('#dw-hear .dw-htxt').click(), 1`); await b.sleep(600);
const songs = await b.ev(`document.querySelectorAll('.dw-songs .dw-songrow').length`);
check(songs >= 1, `Hear it: picks from your library (${songs} song)`);
await b.ev(`document.querySelector('.dw-songs .dw-songrow').click(), 1`); await b.sleep(1200);
const on = await b.ev(`document.getElementById('dw-hear').classList.contains('on')`);
await b.ev(`location.hash = '#player', 1`); await b.sleep(400);
check(on && !(await b.ev(`document.getElementById('dw-hear').classList.contains('on')`)), "the song plays, and stops on leaving the screen");
b.close();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
