// node test/radio.test.mjs [screenshot folder] (with node test/serve.mjs 8123 running) - radio mode: the phone on its
// side shows the car-stereo screen, upright shows the app; play, presets, music, the faders (the knobs follow), the
// levels; Exit; off in Settings; never over the box camera.
import { browser } from "./cdp.mjs";
import { writeFileSync } from "node:fs";
const OUT = process.argv[2];
const b = await browser({ flags: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
let fails = 0; const check = (ok, w) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${w}`); if (!ok) fails++; };
const sideways = async (on) => {
  await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await b.send("Emulation.setDeviceMetricsOverride", on ? { width: 844, height: 390, deviceScaleFactor: 3, mobile: true, screenOrientation: { type: "landscapePrimary", angle: 90 } } : { width: 390, height: 844, deviceScaleFactor: 3, mobile: true, screenOrientation: { type: "portraitPrimary", angle: 0 } });
  await b.sleep(700);
};
const shot = async (n, w = 844, hh = 390) => { if (!OUT) return; const r = await b.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: w, height: hh, scale: 1.5 } }); writeFileSync(`${OUT}/${n}.png`, Buffer.from(r.result.data, "base64")); };
const radioOn = () => b.ev(`!!document.getElementById('radio') && !document.getElementById('radio').hidden && getComputedStyle(document.getElementById('radio')).display !== 'none'`);
const rise = () => b.ev(`(() => { const c = document.getElementById('rd-cv'), g = c.getContext('2d'), W = c.width, H = c.height, d = g.getImageData(0, 0, W, H).data; let best = H; for (let x = 0; x < W; x += 2) for (let y = 0; y < H; y++) { const i = (y * W + x) * 4; if (d[i + 3] > 200) { if (y < best) best = y; break; } } return (H - best) / H; })()`);
const unblock = `(() => { [...document.querySelectorAll('body > *')].filter(e => /Sign in to use|What should we call you/.test(e.textContent) && !e.querySelector('#app')).forEach(e => e.remove()); const a = document.getElementById('app'); if (a) a.inert = false; return 1; })()`;
const tap = async (sel) => { const r = JSON.parse(await b.ev(`JSON.stringify(document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect())`)); const x = r.x + r.width / 2, y = r.y + r.height / 2; await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); return { x, y }; };

await b.open("http://127.0.0.1:8123/", 3000);
await b.ev(`(localStorage.setItem('fifteam-test-premium', '1'), 1)`);
await b.open("http://127.0.0.1:8123/?r#library", 4000);
await b.ev(unblock);
// two songs (short tones, as WAV files)
await b.ev(`(async () => {
  const wav = (f, secs) => { const sr = 44100, n = sr * secs, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf); const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin(2 * Math.PI * f * i / sr) * 12000 * (1 + Math.sin(i / 3000)) / 2, true); return new Blob([buf], { type: 'audio/wav' }); };
  const L = await import('/js/library.js');
  await L.importFiles([new File([wav(45, 20)], 'Bass Drop Test.wav', { type: 'audio/wav' }), new File([wav(60, 20)], 'Second Song.wav', { type: 'audio/wav' })]);
  return L.library.songs().length;
})()`);
await b.sleep(1500);
console.log("songs:", await b.ev(`import('/js/library.js').then((L) => L.library.songs().map((t) => t.title).join(', '))`));
// upright: the app
await sideways(false);
check(!(await radioOn()), "upright: the app as it is (no radio)");
// sideways: the radio
await sideways(true);
check(await b.ev(`matchMedia('(orientation: landscape) and (max-height: 540px) and (pointer: coarse)').matches`), "(this test phone counts as a phone on its side)");
check(await radioOn(), "turned sideways: radio mode");
await shot("radio_idle");
await tap("#rd-play"); await b.sleep(1200);
const st1 = JSON.parse(await b.ev(`import('/js/player.js').then(({ player }) => JSON.stringify({ playing: player.playing, cur: player.current && player.current.title, title: document.getElementById('rd-title').textContent, icon: document.querySelector('#rd-play use').getAttribute('href') }))`));
console.log(JSON.stringify(st1));
check(st1.playing && st1.title === st1.cur && st1.icon === "#i-pause", "Play: it plays, its name on the screen, the button turns to pause");
{ let r = 0; for (let i = 0; i < 16 && r < 0.25; i++) { await b.sleep(400); r = await rise(); }
  const route = await b.ev(`import('/js/eq.js').then(({ eq }) => eq.route + ' ' + JSON.stringify(eq.values))`);
  console.log("levels with nothing set:", r.toFixed(2), "of the height |", route);
  check(r > 0.25, "the levels move by themselves (no Sound setting changed first)");
  check(/^untouched/.test(route), "and the song plays as it is: not even moved onto a sound path (the levels come from its file)");
  await shot("radio_levels_default"); }
// hold preset 1: saved there
const p = await tap("#rd-presets .rd-pre"); await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] }); await b.sleep(900); await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await b.sleep(400);
const pre = await b.ev(`document.querySelector('#rd-presets .rd-pre').textContent`);
console.log("preset 1:", pre);
check(pre.includes(st1.cur), "hold 1: the song's saved to preset 1");
await tap("#rd-presets .rd-pre:nth-child(2)"); await b.sleep(300);
// next, then preset 1 brings it back
await tap(".rd-c[aria-label='Next']"); await b.sleep(900);
const after = await b.ev(`document.getElementById('rd-title').textContent`);
check(after !== st1.cur, `Next: the next song (${after})`);
await tap("#rd-presets .rd-pre"); await b.sleep(900);
check(await b.ev(`document.getElementById('rd-title').textContent`) === st1.cur, "tap 1: back to the saved song");
await shot("radio_home");
// music
await tap(".rd-navb[data-k='music']"); await b.sleep(500);
const rows = await b.ev(`document.querySelectorAll('#rd-mlist .rd-mrow').length`);
check(rows === 2, `Music: every song (${rows})`);
await shot("radio_music");
await tap("#rd-mlist .rd-mrow:nth-child(2)"); await b.sleep(900);
check(await b.ev(`document.querySelector('.rd-navb.on').dataset.k`) === "home" && (await b.ev(`document.getElementById('rd-title').textContent`)) === "Second Song", "a song tapped in Music plays, back on Home");
// a rebassed song and a tone in the library too: Music has a tab for each
await b.ev(`(async () => {
  const st = await import('/js/store.js'), L = await import('/js/library.js');
  const f = (L.library.songs()[0]); const blob = await st.getBlob(f.id);
  await st.putTrack({ id: 'rb' + Date.now(), title: 'My Rebass', kind: 'rebass', note: 'Rebassed · 38 Hz', added: Date.now(), duration: 20, size: blob.size, type: blob.type }, blob);
  await st.putTrack({ id: 'tn' + Date.now(), title: '40 Hz sine', kind: 'tone', note: '40 Hz · sine', added: Date.now(), duration: 20, size: blob.size, type: blob.type }, blob);
  await L.library.refresh(); return 1;
})()`);
await tap(".rd-navb[data-k='music']"); await b.sleep(500);
const tabs = await b.ev(`[...document.querySelectorAll('#rd-tabs .rd-tab')].map((t) => t.textContent).join(' | ')`);
console.log("Music tabs:", tabs);
check(tabs === "Songs2 | Rebassed16 | Tones1", "Music: Songs, Rebassed (with the fifteen built-in rebasses) and Tones tabs, each with how many");
await tap("#rd-tabs .rd-tab[data-k='rebass']"); await b.sleep(400);
const rb = await b.ev(`[...document.querySelectorAll('#rd-mlist .rd-mrow')].map((r) => r.querySelector('b').textContent + ' / ' + r.querySelector('small').textContent).join(', ')`);
console.log("Rebassed:", rb);
check(rb.startsWith("My Rebass / Rebassed · 38 Hz, ") && /Woofer Lube \(12–22 Hz\) \(-5dB\) \/ by Mr FifTeam/.test(rb), "Rebassed: the rebassed songs, newest first, and Woofer Lube by Mr FifTeam");
await shot("radio_rebassed");
await tap("#rd-mlist .rd-mrow"); await b.sleep(900);
check((await b.ev(`document.getElementById('rd-title').textContent`)) === "My Rebass", "a rebassed song plays from it");
await tap(".rd-navb[data-k='music']"); await b.sleep(400);
check((await b.ev(`document.querySelector('#rd-tabs .rd-tab.on').dataset.k`)) === "rebass", "Music opens on the playing song's tab");
await tap("#rd-tabs .rd-tab[data-k='tone']"); await b.sleep(400);
check((await b.ev(`document.querySelector('#rd-mlist .rd-mrow b').textContent`)) === "40 Hz sine", "Tones: the saved tones");
await tap("#rd-mlist .rd-mrow"); await b.sleep(900);
check((await b.ev(`document.getElementById('rd-title').textContent`)) === "40 Hz sine", "a tone plays from it");
// a long title glides to the left, smoothly, so all of it can be read
await b.ev(`(async () => { const st = await import('/js/store.js'), L = await import('/js/library.js'); const f = L.library.songs()[0]; const blob = await st.getBlob(f.id);
  await st.putTrack({ id: 'long1', title: 'Woofer Workout Mix With A Really Long Title That Never Fits On One Line', kind: 'tone', note: 'a long one', added: Date.now() - 1e6, duration: 20, size: blob.size, type: blob.type }, blob); await L.library.refresh(); return 1; })()`);
await b.ev(`import('/js/player.js').then(({ player }) => player.playFrom(['long1'], 'long1')).then(() => 1)`); await b.sleep(1000);
const mqState = () => b.ev(`(() => { const e = document.getElementById('rd-title'), m = e.querySelector('.mq'); return JSON.stringify({ on: e.classList.contains('mq-on'), anim: m ? getComputedStyle(m).animationName : '', x: m ? new DOMMatrix(getComputedStyle(m).transform).m41 : 0, full: e.title }); })()`);
{ const m1 = JSON.parse(await mqState()); await b.sleep(4500); const m2 = JSON.parse(await mqState());
  console.log("long title:", JSON.stringify(m1), "->", m2.x.toFixed(1));
  check(m1.on && m1.anim === "mq" && /Never Fits/.test(m1.full) && m2.x < m1.x - 20, "a long title glides to the left (smoothly, round and round) so all of it can be read");
  await shot("radio_long_title"); }
// tilting the phone: only the cover moves, the rest stays still
{ const look = () => b.ev(`JSON.stringify({ art: document.querySelector('.rd-artin').style.transform, card: getComputedStyle(document.querySelector('.rd-np')).transform, meta: getComputedStyle(document.querySelector('.rd-meta')).transform, side: getComputedStyle(document.querySelector('.rd-side')).transform, rail: getComputedStyle(document.querySelector('.rd-rail')).transform })`);
  for (let i = 0; i < 3; i++) { await b.ev(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 35, gamma: 30 })), 1`); await b.sleep(150); }
  await b.ev(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 47, gamma: 18 })), 1`); await b.sleep(500);
  const t = JSON.parse(await look()); console.log("tilted:", JSON.stringify(t));
  const m = /rotateX\((-?[\d.]+)deg\) rotateY\((-?[\d.]+)deg\)/.exec(t.art || "");
  check(m && Math.abs(+m[1]) + Math.abs(+m[2]) > 3, "tilting the phone: the cover turns with it");
  check(t.card === "none" && t.meta === "none" && t.side === "none" && t.rail === "none", "and nothing else moves");
  await shot("radio_tilt"); }
// the lock: radio mode stays on however the phone's held
await tap("#rd-lock"); await b.sleep(300);
check((await b.ev(`document.getElementById('rd-lock').textContent`)) === "Locked", "Lock: locked");
await sideways(false);
const lk = await b.ev(`document.getElementById('radio').style.transform`);
console.log("locked, screen turned upright:", lk);
check((await radioOn()) && /rotate\(90deg\)/.test(lk), "locked: the phone upright again, the radio stays (the same way up as it was)");
await shot("radio_locked_upright", 390, 844);
await b.ev(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 0, gamma: 0 })), 1`); await b.sleep(1000);
await b.ev(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 0, gamma: 0 })), 1`); await b.sleep(600);
check(await radioOn(), "locked: laid flat, it stays");
await sideways(true);
check((await radioOn()) && !(await b.ev(`document.getElementById('radio').style.transform`)), "locked, sideways again: drawn straight");
await tap("#rd-lock"); await b.sleep(300);
check((await b.ev(`document.getElementById('rd-lock').textContent`)) === "Lock", "Lock again: unlocked");
await sideways(false);
check(!(await radioOn()), "unlocked: upright, back to the app");
await sideways(true);
await tap(".rd-navb[data-k='home']"); await b.sleep(300);
await tap("#rd-presets .rd-pre:nth-child(1)"); await b.sleep(900);
// sound: drag the bass fader to the top
await tap(".rd-navb[data-k='sound']"); await b.sleep(500);
const fr = JSON.parse(await b.ev(`JSON.stringify(document.querySelector('.rd-fader[data-band=bass] .rd-ft').getBoundingClientRect())`));
await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: fr.x + fr.width / 2, y: fr.y + fr.height * 0.6 }] });
for (let i = 1; i <= 6; i++) await b.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: fr.x + fr.width / 2, y: fr.y + fr.height * (0.6 - 0.1 * i) }] });
await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await b.sleep(500);
const eqv = JSON.parse(await b.ev(`import('/js/eq.js').then(({ eq }) => JSON.stringify({ v: eq.values, route: eq.route, fv: document.querySelector('.rd-fader[data-band=bass] .rd-fv').textContent, knob: document.querySelector('#kn-bass .knob').getAttribute('aria-valuenow') }))`));
console.log(JSON.stringify(eqv));
check(eqv.v.bass === 10 && eqv.fv === "10", "the Bass fader to the top: Bass 10");
check(parseFloat(eqv.knob) === 10, `the player's Bass knob follows (${eqv.knob})`);
await shot("radio_sound");
// (this test browser's sound takes a moment to start through the EQ)
for (let i = 0; i < 12; i++) { if (await b.ev(`import('/js/eq.js').then(({ eq }) => { const an = eq.analyser(); if (!an) return false; const t = new Float32Array(an.fftSize); an.getFloatTimeDomainData(t); return Math.max(...t.map(Math.abs)) > 0.01; })`)) break; await b.sleep(500); }
// the levels draw now (the song runs through the EQ)
await tap(".rd-navb[data-k='home']"); await b.sleep(400);
check(await b.ev(`document.querySelector('.rd-navb.on').dataset.k`) === "home", "a tap straight after flicking a fader still lands (Home)");
// (a tap counts once: with two songs, Next counted twice would land back on the same one)
{ const before = await b.ev(`document.getElementById('rd-title').textContent`); await tap(".rd-c[aria-label='Next']"); await b.sleep(900);
  const now = await b.ev(`document.getElementById('rd-title').textContent`); console.log("Next:", before, "->", now);
  check(now !== before, "a tap counts once (Next moves one song on)"); }
await b.sleep(1100);
const lit = await rise();
console.log("lit level pixels:", lit, "|", await b.ev(`Promise.all([import('/js/eq.js'), import('/js/player.js')]).then(([{ eq }, { player }]) => { const an = eq.analyser(); let m = -1, tm = -1; if (an) { const d = new Uint8Array(an.frequencyBinCount); an.getByteFrequencyData(d); m = Math.max(...d); const t = new Float32Array(an.fftSize); an.getFloatTimeDomainData(t); tm = Math.max(...t.map(Math.abs)); } const c = document.getElementById('rd-cv'); return JSON.stringify({ playing: player.playing, t: player.audio.currentTime, m, cw: c.width, ch: c.height, route: eq.route, tm, state: an && an.context.state, paused: player.audio.paused, vol: player.audio.volume, muted: player.audio.muted }); })`));
check(lit > 0.25, "Levels: the song's curve rises");
await shot("radio_levels");
// exit; upright and back
await tap(".rd-out"); await b.sleep(400);
check(!(await radioOn()), "Exit: back to the app, still sideways");
await sideways(false); await sideways(true);
check(await radioOn(), "upright and back again: the radio again");
// upright: the app, and its knob shows the new bass
await sideways(false);
check(!(await radioOn()), "upright: the app");
// the box camera: no radio over it
await b.ev(`location.hash = '#box', 1`); await b.sleep(2500);
await b.ev(`document.getElementById('bx-cam').click(), 1`); await b.sleep(1500);
await sideways(true); await b.sleep(1600);
check(!(await radioOn()), "the box camera open: no radio over it");
await b.ev(`document.querySelector('#bcam .bc-x').click(), 1`); await b.sleep(1800);
check(await radioOn(), "camera closed: the radio");
// off in Settings
await b.ev(`import('/js/radio.js').then((r) => (r.setRadio(false), 1))`); await b.sleep(400);
check(!(await radioOn()), "turned off in Settings: no radio sideways");
await b.ev(`import('/js/radio.js').then((r) => (r.setRadio(true), 1))`); await b.sleep(400);
check(await radioOn(), "on again: the radio");
// the Settings switch
await sideways(false);
await b.ev(`import('/js/settings.js').then((s) => (s.openSettings(), 1))`); await b.sleep(800);
const sw = await b.ev(`(() => { const i = document.getElementById('set-radio'); return i ? i.checked : null; })()`);
check(sw === true, "Settings: a Radio mode switch (on)");
await b.ev(`document.getElementById('set-radio').scrollIntoView({ block: 'center' }), 1`); await b.sleep(300);
await shot("radio_setting", 390, 844);
// rotation lock on (or an install still told to stay upright): the screen stays upright, but the phone's motion sensor
// says it's held sideways: the radio shows, drawn a quarter turn
await b.ev(`import('/js/ui.js').then((u) => (u.closeSheet(), 1))`); await b.sleep(500);
const tilt = async (beta, gamma) => { for (let i = 0; i < 4; i++) { await b.ev(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: ${beta}, gamma: ${gamma} })), 1`); await b.sleep(300); } await b.sleep(300); };
const rotOf = () => b.ev(`document.getElementById('radio').style.transform`);
await tilt(90, 0);
check(!(await radioOn()), "held upright: the app");
await tilt(0, 90);                                       // (the phone's top turned to the right)
const g1 = JSON.parse(await b.ev(`JSON.stringify(document.getElementById('radio').getBoundingClientRect())`));
console.log("held sideways, screen upright:", await rotOf(), Math.round(g1.width) + "x" + Math.round(g1.height));
check((await radioOn()) && /rotate\(-90deg\)/.test(await rotOf()) && Math.abs(g1.width - 390) < 2 && Math.abs(g1.height - 844) < 2, "rotation lock on, phone sideways: the radio, turned to read sideways, filling the screen");
await tap(".rd-navb[data-k='home']"); await b.sleep(300);
const was = await b.ev(`import('/js/player.js').then(({ player }) => player.playing)`);
await tap("#rd-play"); await b.sleep(600);
check((await b.ev(`import('/js/player.js').then(({ player }) => player.playing)`)) !== was, "turned: Play/Pause still works by touch");
await b.ev(`import('/js/player.js').then(({ player }) => player.playFrom(['long1'], 'long1')).then(() => 1)`); await b.sleep(800);
{ const m1 = JSON.parse(await mqState()); await b.sleep(4500); const m2 = JSON.parse(await mqState());
  check(m1.on && m2.x < m1.x - 20, "turned: the long title still glides along"); }
await shot("radio_turned", 390, 844);
await tap(".rd-navb[data-k='sound']"); await b.sleep(400);
{ const r = JSON.parse(await b.ev(`JSON.stringify(document.querySelector('.rd-fader[data-band=mids] .rd-ft').getBoundingClientRect())`));
  // (turned this way, the fader's top is toward the screen's left: dragged to the right, it goes to the bottom)
  const y = r.y + r.height / 2;
  await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: r.x + r.width * 0.5, y }] });
  for (let i = 1; i <= 6; i++) await b.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: r.x + r.width * (0.5 + 0.1 * i), y }] });
  await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await b.sleep(400);
  const m = await b.ev(`import('/js/eq.js').then(({ eq }) => eq.values.mids)`);
  check(m === 0, `turned: the Mids fader follows the finger (dragged to its bottom: ${m})`);
  await shot("radio_turned_sound", 390, 844); }
await tilt(90, 0);
check(!(await radioOn()), "held upright again: the app");
await tilt(0, -90);                                      // (the top turned to the left)
check((await radioOn()) && /rotate\(90deg\)/.test(await rotOf()), "sideways the other way: turned the other way");
await tilt(0, 0);
check(!(await radioOn()), "laid flat: the app");
await sideways(false); await b.sleep(800);
// playing upright first: turned sideways, the music carries straight on (no gap: it's already on the path the radio's
// levels read, and the audio isn't moved)
await b.ev(`import('/js/player.js').then(({ player }) => { const L = player; return import('/js/library.js').then((Lib) => { const t = Lib.library.songs()[0]; player.playFrom([t.id], t.id); window.__au = player.audio; return 1; }); })`);
await b.sleep(1500);
const rBefore = JSON.parse(await b.ev(`import('/js/eq.js').then(({ eq }) => JSON.stringify({ route: eq.route, t: window.__au.currentTime }))`));
const gaps = await b.ev(`(() => { window.__gaps = 0; const a = window.__au; a.addEventListener('waiting', () => window.__gaps++); a.addEventListener('pause', () => window.__gaps++); return 1; })()`);
await sideways(true); await b.sleep(1500);
const rAfter = JSON.parse(await b.ev(`import('/js/eq.js').then(({ eq }) => JSON.stringify({ route: eq.route, t: window.__au.currentTime, gaps: window.__gaps, playing: !window.__au.paused }))`));
console.log("upright then sideways:", JSON.stringify(rBefore), "->", JSON.stringify(rAfter));
check(rAfter.route === rBefore.route && rAfter.playing && rAfter.gaps === 0 && rAfter.t > rBefore.t + 1, "playing, then turned to radio mode: the music carries straight on (the music isn't moved at all, no pause)");
await sideways(false); await b.sleep(500);
await b.ev(`import('/js/player.js').then(({ player }) => (player.pause(), 1))`); await b.sleep(300);
const errs = b.errors.filter((e) => !/favicon|net::ERR|Failed to load resource/.test(e));
console.log("errors:", errs.join(" | ") || "none");
check(!errs.length, "no errors");
b.close();
console.log(fails ? "FAIL" : "PASS");
