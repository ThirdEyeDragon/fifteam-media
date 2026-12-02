// node test/amptest.test.mjs [screenshot folder] (with node test/serve.mjs 8123 running) - Meter this box on the Box
// screen: playing at once (no hooking up), a tone (the meter, the cones moving), the amp's dials (the gain giving the
// most right before the clip light, past it less; the subsonic filter keeping the cone in; the low-pass), the bass
// knob's remote turned with a finger without anything on the screen moving, a sweep, a burp (the score kept), a song,
// closing it. Nothing here reaches Social (posting a score is in social.test).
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
// (a dial by its label: turned with its arrow keys, n steps of 2%)
const turn = (label, n) => b.ev(`(() => { const d = [...document.querySelectorAll('#amptest .at-dial')].find((x) => x.querySelector('.at-dlab').textContent === ${JSON.stringify(label)}); const k = d.querySelector('.at-dknob'); for (let i = 0; i < Math.abs(${n}); i++) k.dispatchEvent(new KeyboardEvent('keydown', { key: ${n} > 0 ? 'ArrowUp' : 'ArrowDown', bubbles: true })); return d.querySelector('.at-dval').textContent; })()`);
try {
  await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await b.open("http://127.0.0.1:8123/#box", 3000);
  await b.ev(`(localStorage.setItem('fifteam-box-cat', 'design'), localStorage.removeItem('fifteam-amptest'), localStorage.removeItem('fifteam-test-premium'), 1)`);
  await b.open("http://127.0.0.1:8123/?r#box", 4000);
  await b.ev(unblock);
  check((await b.ev(`(document.getElementById('bx-amptest') || {}).textContent`)) === "Meter this boxPremium" && (await b.ev(`!!document.querySelector('#bx-amptest .pm-badge')`)), "the Box screen has a Meter this box button, marked Premium");
  // (without Premium: the Premium sheet, saying why, not the meter)
  await click("#bx-amptest"); await b.sleep(900);
  const gate = JSON.parse(await b.ev(`JSON.stringify({ meter: !!document.getElementById('amptest'), sheet: document.getElementById('sheet').classList.contains('open'), why: document.getElementById('sheet-panel').textContent })`));
  check(!gate.meter && gate.sheet && /Meter this box is a Premium feature/.test(gate.why), "without Premium it opens the Premium sheet (why: Meter this box is a Premium feature), not the meter");
  await b.ev(`import('./js/ui.js').then((u) => (u.closeSheet(), localStorage.setItem('fifteam-test-premium', '1'), 1))`); await b.sleep(500);
  await click("#bx-amptest"); await b.sleep(1500);
  const open = JSON.parse(await b.ev(`JSON.stringify({ open: !!document.getElementById('amptest'), play: document.querySelector('#amptest .at-play').getAttribute('aria-label'), deck: [...document.querySelectorAll('#amptest .at-deck button')].map((x) => x.getAttribute('aria-label') + ':' + x.textContent.trim()).join(' '), power: document.querySelector('#amptest .at-led.p').classList.contains('on'), dials: [...document.querySelectorAll('#amptest .at-dlab')].map((x) => x.textContent), lcd: !!document.querySelector('#amptest .at-lcd'), title: document.querySelector('#amptest .at-ttl b').textContent })`));
  console.log("opened:", JSON.stringify(open));
  check(open.open && open.title === "Meter this box" && open.play === "Play" && open.power && !open.lcd, "it opens ready to play (no hooking up), the amp's power light on");
  check(open.deck === "Previous: Play: Next:", "a media player's buttons, icons only: previous, play, next");
  check(["Bass", "Gain", "LPF", "Subsonic", "Bass boost"].every((d) => open.dials.includes(d)), "the amp's dials (gain, LPF, subsonic, bass boost) and the bass knob's remote");
  const plain = JSON.parse(await b.ev(`JSON.stringify({ words: [...document.querySelectorAll('#amptest .at-how, #amptest .at-note, #amptest .at-now, #amptest .status')].map((x) => x.textContent), cam: !!document.querySelector('#amptest .at-camb') || /Whole box|Close up/.test(document.getElementById('amptest').textContent), gap: document.querySelector('#amptest .at-tone').getBoundingClientRect().top - document.querySelector('#amptest .at-meter').getBoundingClientRect().bottom, inCtl: !!document.querySelector('#amptest .at-ctl .at-tone') })`));
  console.log("no descriptions:", JSON.stringify(plain));
  check(!plain.words.length && !plain.cam && plain.gap >= 0 && plain.gap <= 12 && !plain.inCtl, "no descriptions and no Whole box button; the frequency slider right under the meter");
  await shot("m1_open");
  // a tone at 40 Hz
  await click("#amptest .at-play"); await b.sleep(1800);
  const t1 = await T(`({ playing: T.playing, meter: T.meter, X: T.X, f: T.fNow2, motion: !!document.getElementById('amptest')._view.state.motion, db: document.querySelector('#amptest .at-db').textContent, cone: document.querySelector('#amptest .at-g b').textContent })`);
  console.log("tone:", JSON.stringify(t1));
  check(t1.playing && t1.meter > 80 && t1.X > 0.0003 && t1.motion && /\d+\.\d/.test(t1.db) && /mm$/.test(t1.cone), "a tone: the meter reads it, the cones move (drawn each frame)");
  // next and previous: the test frequencies up and down; pause shows while it plays
  const fA = await T(`T.f`); await click("#amptest .at-next"); await b.sleep(150); const fB = await T(`T.f`); await click("#amptest .at-prev"); await click("#amptest .at-prev"); await b.sleep(150); const fC = await T(`T.f`);
  const pauseShown = await b.ev(`document.querySelector('#amptest .at-play').getAttribute('aria-label')`);
  console.log("next/prev:", fA, "->", fB, "->", fC, "| play button:", pauseShown);
  check(fB > fA && fC < fA && pauseShown === "Pause", "next and previous step the tone up and down; the play button shows pause while it plays");
  await b.ev(`(() => { const R = document.querySelector('#amptest .at-tone input'); R.value = '40'; R.dispatchEvent(new Event('input')); return 1; })()`); await b.sleep(500);
  // the gain, up a step at a time: louder until the clip light, then less
  await turn("Gain", -30); await b.sleep(600);
  const steps = [];
  for (let i = 0; i < 34; i++) {
    const volts = await turn("Gain", 1); await b.sleep(380);
    steps.push(await T(`({ m: T.meter, clip: T.r.clip > 0, led: document.querySelector('#amptest .at-led.c').classList.contains('on'), v: T.v, volts: ${JSON.stringify(volts)} })`));
  }
  const firstClip = steps.findIndex((s) => s.clip), best = steps.reduce((k, s, i) => (s.m > steps[k].m ? i : k), 0);
  console.log("gain steps:", steps.map((s) => `${s.volts} ${s.m.toFixed(1)}${s.clip ? "!" : ""}`).join(" | "));
  check(firstClip > 2 && steps[firstClip].led && !steps[firstClip - 1].led, `the clip light: off up to ${steps[firstClip - 1] && steps[firstClip - 1].volts}, on from ${steps[firstClip] && steps[firstClip].volts}`);
  check(firstClip > 0 && Math.abs(best - (firstClip - 1)) <= 1 && steps[steps.length - 1].m < steps[best].m - 0.5, `the most right before it clips (${steps[best].m.toFixed(1)} dB at ${steps[best].volts}); turned past it, less (${steps[steps.length - 1].m.toFixed(1)} dB)`);
  await shot("m2_clipping");
  await turn("Gain", -40); await turn("Gain", Math.max(0, firstClip - 2) + 0); await b.sleep(500);
  // the bass knob's remote, turned with a finger: nothing on the screen moves or scrolls
  const layout = `JSON.stringify({ s: document.querySelector('#amptest .at-ctl').scrollTop, m: document.querySelector('#amptest .at-meter').getBoundingClientRect().height, d: document.querySelector('#amptest .at-amp').getBoundingClientRect().top, p: document.querySelector('#amptest .at-play').getBoundingClientRect().top, html: document.scrollingElement.scrollTop })`;
  const before = JSON.parse(await b.ev(layout)), k0 = await T(`T.knob`);
  const ring = JSON.parse(await b.ev(`JSON.stringify(document.querySelector('#amptest .at-remote .at-dring').getBoundingClientRect())`));
  const cx = ring.x + ring.width / 2, cy = ring.y + ring.height / 2, rr = ring.width * 0.4;
  const pt = (a) => ({ x: cx + rr * Math.sin(a), y: cy - rr * Math.cos(a) });
  const touch = (type, p) => b.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: p.x, y: p.y }] });
  await touch("touchStart", pt(-0.6));
  const moves = [];
  for (let i = 1; i <= 16; i++) { await touch("touchMove", pt(-0.6 - i * 0.05)); if (i % 4 === 0) moves.push(JSON.parse(await b.ev(layout))); }
  await touch("touchEnd");
  await b.sleep(300);
  const after = JSON.parse(await b.ev(layout)), k1 = await T(`T.knob`);
  console.log("bass knob turned by finger:", k0.toFixed(2), "->", k1.toFixed(2), "| layout before", JSON.stringify(before), "during", JSON.stringify(moves[moves.length - 1]), "after", JSON.stringify(after));
  check(k1 < k0 - 0.05 && [...moves, after].every((l) => JSON.stringify(l) === JSON.stringify(before)), "the bass knob turned with a finger: nothing scrolls or moves while it turns, while it plays");
  // the subsonic filter: at 20 Hz it keeps the cone in
  const r = await b.ev(`(() => { const R = document.querySelector('#amptest .at-tone input'); R.value = '20'; R.dispatchEvent(new Event('input')); return 1; })()`);
  await turn("Subsonic", -50); await b.sleep(900); const xLo = await T(`T.r.xr`);
  await turn("Subsonic", 50); await b.sleep(900); const xHi = await T(`T.r.xr`);
  console.log(`subsonic at 10 Hz: cone ${xLo.toFixed(2)} of Xmax at 20 Hz; at 60 Hz: ${xHi.toFixed(2)}`);
  check(xHi < xLo * 0.3, "the subsonic filter turned up keeps the cone in below it");
  await turn("Subsonic", -24);
  // the low-pass: the chart's level above it falls
  const lp = async () => b.ev(`(() => { const T = document.getElementById('amptest')._t; return T.lpf; })()`);
  await turn("LPF", -50); const lpLo = await lp(); await turn("LPF", 50); const lpHi = await lp();
  check(Math.round(lpLo) === 40 && Math.round(lpHi) === 250, `the low-pass from ${Math.round(lpLo)} to ${Math.round(lpHi)} Hz`);
  await turn("LPF", -32);
  // stop: the cones settle, the drawing stops, the meter holds its reading
  await click("#amptest .at-play"); await b.sleep(1500);
  const t4 = await T(`({ playing: T.playing, X: T.X, motion: !!document.getElementById('amptest')._view.state.motion, db: document.querySelector('#amptest .at-db').textContent })`);
  check(!t4.playing && t4.X === 0 && !t4.motion && /\d+\.\d/.test(t4.db), "stopped: the cones settle back, the drawing stops, the meter holds its last reading");
  // a sweep
  await segBtn("Sweep"); await click("#amptest .at-play"); await b.sleep(2600);
  const f1 = await T(`T.fNow2`); const s1 = +(await b.ev(`document.querySelector('#amptest .at-tone input').value`)); await b.sleep(2000); const f2 = await T(`T.fNow2`); const s2 = +(await b.ev(`document.querySelector('#amptest .at-tone input').value`));
  check(s2 > s1 + 3 && (await b.ev(`document.querySelector('#amptest .at-tone input').disabled`)), `the slider follows the sweep (${s1} then ${s2} Hz)`);
  check(f1 > 21 && f2 > f1 + 3, `a sweep: rising through the bass (${f1.toFixed(1)} then ${f2.toFixed(1)} Hz)`);
  await click("#amptest .at-play"); await b.sleep(400);
  // a burp: 3 seconds at the loudest frequency, then stops; the score kept for this box
  await segBtn("Burp"); await click("#amptest .at-play"); await b.sleep(4200);
  const t5 = await T(`({ playing: T.playing, best: T.best, kept: localStorage.getItem('fifteam-amptest'), shown: document.querySelector('#amptest .at-bestt').textContent, share: !document.querySelector('#amptest .at-share').disabled })`);
  console.log("burp:", JSON.stringify(t5.best), "|", t5.shown);
  check(!t5.playing && t5.best && t5.best.db > 100 && /dB/.test(t5.shown) && t5.share && JSON.stringify(JSON.parse(t5.kept)).includes(String(t5.best.db)), "a burp: plays 3 seconds, stops, the score kept and ready to share");
  await shot("m3_burp");
  // a song (one that comes with the app)
  await segBtn("Song"); await b.sleep(400);
  if (await b.ev(`!!(document.querySelector('#amptest .at-song option') || {}).value`)) {
    await click("#amptest .at-play"); await b.sleep(4500);
    const t6 = await T(`({ playing: T.playing, f: T.fdom, song: !!T.song })`);
    console.log("song:", JSON.stringify(t6));
    check(t6.playing && t6.song && t6.f >= 18 && t6.f <= 120, "a song through the amp's filters: its bass read for the meter and the cones");
    const s0 = await b.ev(`document.querySelector('#amptest .at-song select').value`); await click("#amptest .at-next"); await b.sleep(2500);
    const s1 = JSON.parse(await b.ev(`JSON.stringify({ v: document.querySelector('#amptest .at-song select').value, n: document.querySelectorAll('#amptest .at-song option').length, playing: document.getElementById('amptest')._t.playing })`));
    check(s1.n < 2 || (s1.v !== s0 && s1.playing), "next: the next song, playing");
    await click("#amptest .at-play"); await b.sleep(300);
  } else console.log("  (no songs in this browser's library: song skipped)");
  await b.ev(`document.querySelector('#amptest .at-ctl').scrollTop = 99999, 1`); await b.sleep(200); await shot("m4_lower");
  await click("#amptest .at-x"); await b.sleep(500);
  check(!(await b.ev(`!!document.getElementById('amptest')`)) && !(await b.ev(`document.documentElement.classList.contains('at-on')`)), "closed: gone, the page scrolls again");
  console.log(b.errors.length ? "ERRORS:\n" + b.errors.join("\n") : "errors: none");
  check(!b.errors.filter((e) => !/Failed to load resource|play\(\)|NotSupportedError|no supported source/i.test(e)).length, "browser errors");
} finally { b.close(); }
console.log(fails ? "FAIL" : "PASS");
process.exit(fails ? 1 : 0);
