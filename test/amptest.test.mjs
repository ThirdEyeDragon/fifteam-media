// node test/amptest.test.mjs [screenshot folder] (with node test/serve.mjs 8123 running) - the amp test on the Box
// screen: hooking the amp up, a tone (the meter, the cones moving, the bass knob, the boost clipping the amp), a sweep,
// a burp (the score kept), a song, and closing it. Nothing here reaches Social (sharing a score is in social.test).
import { browser } from "./cdp.mjs";
import { writeFileSync } from "node:fs";
const OUT = process.argv[2];
const b = await browser({ flags: ["--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const shot = async (n) => { if (!OUT) return; const r = await b.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 390, height: 844, scale: 1.5 } }); writeFileSync(`${OUT}/${n}.png`, Buffer.from(r.result.data, "base64")); };
const unblock = `(() => { [...document.querySelectorAll('body > *')].filter(e => /Sign in to use|What should we call you/.test(e.textContent) && !e.querySelector('#app')).forEach(e => e.style.display = 'none'); const a = document.getElementById('app'); if (a) a.inert = false; return 1; })()`;
let fails = 0; const check = (ok, w) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${w}`); if (!ok) fails++; };
const T = (expr) => b.ev(`(() => { const T = document.getElementById('amptest')._t; return JSON.stringify(${expr}); })()`).then((s) => JSON.parse(s));
const click = (sel) => b.ev(`document.querySelector(${JSON.stringify(sel)}).click(), 1`);
const segBtn = (label) => b.ev(`[...document.querySelectorAll('#amptest .at-seg button')].find((x) => x.textContent === ${JSON.stringify(label)}).click(), 1`);
try {
  await b.open("http://127.0.0.1:8123/#box", 3000);
  await b.ev(`(localStorage.setItem('fifteam-box-cat', 'design'), localStorage.removeItem('fifteam-amptest'), 1)`);
  await b.open("http://127.0.0.1:8123/?r#box", 4000);
  await b.ev(unblock);
  check(await b.ev(`!!document.getElementById('bx-amptest')`), "the Box screen has a Hook up an amp and test it button");
  await click("#bx-amptest"); await b.sleep(1500);
  const open = JSON.parse(await b.ev(`JSON.stringify({ open: !!document.getElementById('amptest'), play: document.querySelector('#amptest .at-play').textContent, power: document.querySelector('#amptest .at-led.p').classList.contains('on'), demo: document.querySelector('#amptest .at-demo').textContent })`));
  check(open.open && /Hook up the amp/.test(open.play) && !open.power && open.demo === "Demo", "it opens full screen, the amp not hooked up yet, marked a demo");
  await click("#amptest .at-play"); await b.sleep(500);
  check((await T(`T.on`)) && (await b.ev(`document.querySelector('#amptest .at-led.p').classList.contains('on')`)) && /Play/.test(await b.ev(`document.querySelector('#amptest .at-play').textContent`)), "hooked up: its power light on, ready to play");
  await shot("a1_hooked_up");
  // a tone at 40 Hz, the knob at half
  await click("#amptest .at-play"); await b.sleep(1800);
  const t1 = await T(`({ playing: T.playing, meter: T.meter, X: T.X, xr: T.r && T.r.xr, f: T.fNow2, frame: document.getElementById('amptest')._view.state.frameMs, motion: !!document.getElementById('amptest')._view.state.motion, db: document.querySelector('#amptest .at-db').textContent, gx: document.querySelector('#amptest .at-g b').textContent })`);
  console.log("tone, knob at half:", JSON.stringify(t1));
  check(t1.playing && t1.meter > 80 && t1.X > 0.0005 && t1.motion && t1.frame > 0 && /\d+\.\d/.test(t1.db), "a tone: the meter reads it, the cones move (drawn each frame)");
  await shot("a2_tone");
  // the knob all the way up: louder, the cones further
  await b.ev(`(() => { const k = document.querySelector('#amptest .at-knob'); for (let i = 0; i < 30; i++) k.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); return 1; })()`); await b.sleep(1200);
  const t2 = await T(`({ meter: T.meter, X: T.X, knob: T.knob, clip: document.querySelector('#amptest .at-led.c').classList.contains('on') })`);
  console.log("knob all the way up:", JSON.stringify(t2));
  check(t2.knob === 1 && t2.meter > t1.meter + 4 && t2.X > t1.X * 1.5, "the bass knob up: louder, more travel");
  // +18 dB of boost: the amp clips
  await segBtn("+18 dB"); await b.sleep(900);
  const t3 = await T(`({ meter: T.meter, clip: T.r.clip, led: document.querySelector('#amptest .at-led.c').classList.contains('on'), hot: document.querySelector('#amptest .at-lcd').classList.contains('hot') })`);
  console.log("boost +18:", JSON.stringify(t3));
  check(t3.clip > 0.5 && t3.led, "boosted past the amp's power: it clips (its CLIP light on)");
  await shot("a3_clipping");
  await segBtn("Off");
  // stop: the cones settle, the drawing stops
  await click("#amptest .at-play"); await b.sleep(1500);
  const t4 = await T(`({ playing: T.playing, X: T.X, motion: !!document.getElementById('amptest')._view.state.motion })`);
  check(!t4.playing && t4.X === 0 && !t4.motion, "stopped: the cones settle back and the drawing stops");
  // a sweep: up through the bass
  await segBtn("Sweep"); await click("#amptest .at-play"); await b.sleep(2600);
  const f1 = await T(`T.fNow2`); await b.sleep(2000); const f2 = await T(`T.fNow2`);
  console.log("sweep:", f1.toFixed(1), "Hz then", f2.toFixed(1), "Hz");
  check(f1 > 21 && f2 > f1 + 3, "a sweep: rising through the bass");
  await click("#amptest .at-play"); await b.sleep(400);
  // a burp: 3 seconds at the loudest frequency, then stops; the score kept for this box
  await segBtn("Burp"); await click("#amptest .at-play"); await b.sleep(4200);
  const t5 = await T(`({ playing: T.playing, best: T.best, kept: localStorage.getItem('fifteam-amptest'), shown: document.querySelector('#amptest .at-bestt').textContent, share: !document.querySelector('#amptest .at-share').disabled })`);
  console.log("burp:", JSON.stringify(t5.best), "|", t5.shown);
  check(!t5.playing && t5.best && t5.best.db > 100 && t5.best.hz >= 22 && t5.best.hz <= 90 && /dB/.test(t5.shown) && t5.share && JSON.stringify(JSON.parse(t5.kept)).includes(String(t5.best.db)), "a burp: plays 3 seconds at its loudest frequency, stops, the score kept and ready to share");
  await shot("a4_burp");
  // a song (one that comes with the app)
  await segBtn("Song"); await b.sleep(400);
  const songs = await b.ev(`document.querySelectorAll('#amptest .at-song option').length`);
  if (songs > 0 && (await b.ev(`!!document.querySelector('#amptest .at-song option').value`))) {
    await click("#amptest .at-play"); await b.sleep(4500);
    const t6 = await T(`({ playing: T.playing, meter: T.meter, f: T.fdom, X: T.X, song: !!T.song })`);
    console.log("song:", JSON.stringify(t6));
    check(t6.playing && t6.song && t6.f >= 18 && t6.f <= 120, "a song through the subs: its bass read for the meter and the cones");
    await click("#amptest .at-play"); await b.sleep(300);
  } else console.log("  (no songs in this browser's library: song skipped)");
  // the whole box, then closed
  await click("#amptest .at-camb"); await b.sleep(400);
  await shot("a5_whole_box");
  await click("#amptest .at-x"); await b.sleep(500);
  check(!(await b.ev(`!!document.getElementById('amptest')`)) && !(await b.ev(`document.documentElement.classList.contains('at-on')`)), "closed: gone, the page scrolls again");
  console.log(b.errors.length ? "ERRORS:\n" + b.errors.join("\n") : "errors: none");
  check(!b.errors.filter((e) => !/Failed to load resource|play\(\)|NotSupportedError|no supported source/i.test(e)).length, "browser errors");
} finally { b.close(); }
console.log(fails ? "FAIL" : "PASS");
process.exit(fails ? 1 : 0);
