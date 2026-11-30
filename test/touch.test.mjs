// node test/touch.test.mjs [screenshot folder] (with node test/serve.mjs 8123 running) - the page can't be zoomed (a pinch
// or a double tap leaves it at its size); the custom-notes buttons repeat while held, one undo step for the hold, and a
// tap is one step; the Sundown ZV7 18 is in the box designer's subs.
import { browser } from "./cdp.mjs";
import { writeFileSync } from "node:fs";
const OUT = process.argv[2];
const b = await browser();
let fails = 0; const check = (ok, w) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${w}`); if (!ok) fails++; };
const shot = async (n) => { if (!OUT) return; const r = await b.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 390, height: 844, scale: 1.5 } }); writeFileSync(`${OUT}/${n}.png`, Buffer.from(r.result.data, "base64")); };
const unblock = `(() => { [...document.querySelectorAll('body > *')].filter(e => /Sign in to use|What should we call you/.test(e.textContent) && !e.querySelector('#app')).forEach(e => e.remove()); const a = document.getElementById('app'); if (a) a.inert = false; return 1; })()`;
await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await b.open("http://127.0.0.1:8123/?r#rebass", 4500);
await b.ev(unblock);
const touch = (type, pts) => b.send("Input.dispatchTouchEvent", { type, touchPoints: pts });

// ---- no zoom
const meta = await b.ev(`document.querySelector('meta[name=viewport]').content`);
const ta = await b.ev(`getComputedStyle(document.body).touchAction + ' / ' + getComputedStyle(document.documentElement).touchAction`);
console.log("viewport:", meta, "| touch-action:", ta);
check(/maximum-scale=1/.test(meta) && /user-scalable=no/.test(meta) && /manipulation/.test(ta), "the page says it isn't to be zoomed, and double taps go straight through");
// a pinch with two fingers on the page
await touch("touchStart", [{ x: 150, y: 400, id: 1 }, { x: 240, y: 400, id: 2 }]);
for (let i = 1; i <= 8; i++) await touch("touchMove", [{ x: 150 - i * 12, y: 400, id: 1 }, { x: 240 + i * 12, y: 400, id: 2 }]);
await touch("touchEnd", []); await b.sleep(500);
const s1 = await b.ev(`visualViewport.scale`);
// a double tap
for (let k = 0; k < 2; k++) { await touch("touchStart", [{ x: 200, y: 300 }]); await touch("touchEnd", []); await b.sleep(120); }
await b.sleep(600);
const s2 = await b.ev(`visualViewport.scale`);
console.log("after a pinch:", s1, "| after a double tap:", s2);
check(s1 === 1 && s2 === 1, "pinched or double-tapped, the page stays its size");

// ---- the notes buttons: held, they repeat
await b.ev(`import('/js/rebass.js').then(({ rebass }) => {
  window.__calls = [];
  rebass.state.ed = { nudge: (dLen, dSt, more) => window.__calls.push([dLen, dSt, !!more]), remove() {}, undo() {} };
  document.getElementById('rb-notes').hidden = false; document.getElementById('rb-ne-sel').hidden = false;
  document.getElementById('rb-ne-sel').scrollIntoView({ block: 'center' }); return 1; })`);
await b.sleep(400);
const at = async (a) => JSON.parse(await b.ev(`(() => { const r = document.querySelector('#rb-ne-sel button[data-a="${a}"]').getBoundingClientRect(); return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`));
let p = await at("longer");
await touch("touchStart", [{ x: p.x, y: p.y }]); await b.sleep(1600); await touch("touchEnd", []); await b.sleep(300);
const held = JSON.parse(await b.ev(`JSON.stringify(window.__calls)`));
await b.sleep(500);
const after = JSON.parse(await b.ev(`JSON.stringify(window.__calls)`)).length;
console.log(`held + for 1.6 s: ${held.length} steps (first ${JSON.stringify(held[0])}, then ${held.length - 1} more); still after letting go: ${after - held.length}`);
check(held.length >= 12 && held[0][0] === 0.05 && !held[0][2] && held.slice(1).every((c) => c[0] === 0.05 && c[2]), "holding + makes the note longer and keeps going (one undo step for the whole hold)");
check(after === held.length, "and stops the moment it's let go");
await b.ev(`(window.__calls = [], 1)`);
p = await at("shorter");
await touch("touchStart", [{ x: p.x, y: p.y }]); await touch("touchEnd", []); await b.sleep(700);
const tap = JSON.parse(await b.ev(`JSON.stringify(window.__calls)`));
console.log("a tap on −:", JSON.stringify(tap));
check(tap.length === 1 && tap[0][0] === -0.05, "a quick tap: one step");
await b.ev(`(window.__calls = [], 1)`);
p = await at("up");
await touch("touchStart", [{ x: p.x, y: p.y }]); await b.sleep(900); await touch("touchEnd", []); await b.sleep(300);
const up = JSON.parse(await b.ev(`JSON.stringify(window.__calls)`));
check(up.length >= 4 && up.every((c) => c[1] === 1), `holding ▲ moves it up and keeps going (${up.length} steps)`);
await shot("notes_buttons");

// ---- the ZV7 18
await b.ev(`(location.hash = '#box', 1)`); await b.sleep(2500);
await b.ev(`document.querySelector('.bx-pick').click(), 1`); await b.sleep(600);
await b.ev(`(() => { const i = document.querySelector('.bx-subsheet input[type=search]'); i.value = 'zv7'; i.dispatchEvent(new Event('input')); return 1; })()`); await b.sleep(400);
const rows = await b.ev(`[...document.querySelectorAll('.bx-subrow')].map((r) => r.querySelector('b').textContent + ' · ' + r.querySelector('small').textContent).join(' | ')`);
console.log("search 'zv7':", rows);
check(/Sundown Audio ZV7 18 · 18″ D2 · 3500 W RMS · Fs 27.25 · Qts 0.421/.test(rows) && /ZV7 18 · 18″ D1 · 3500 W RMS · Fs 23.483 · Qts 0.433/.test(rows), "the Sundown ZV7 18 (D1 and D2) in the box designer");
await shot("zv7_search");
await b.ev(`document.querySelector('.bx-subrow').click(), 1`); await b.sleep(2500);
const built = await b.ev(`document.getElementById('bx-3d-note') ? document.getElementById('bx-3d-note').textContent : ''`);
console.log("box for it:", built);
check(/ft³ outside/.test(built), "a box designed for it");
await shot("zv7_box");
const errs = b.errors.filter((e) => !/favicon|net::ERR|Failed to load resource/.test(e));
console.log("errors:", errs.join(" | ") || "none");
check(!errs.length, "no errors");
b.close();
console.log(fails ? "FAIL" : "PASS");
