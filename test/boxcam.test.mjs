// node test/boxcam.test.mjs [screenshot folder] (with node test/serve.mjs 8123 running) - the box in the camera's picture: the
// phone's turn read right, the box where the screen aims and at its real size, staying put as the phone turns; drag, turn, photo.
import { browser } from "./cdp.mjs";
import { writeFileSync } from "node:fs";
const OUT = process.argv[2];
const b = await browser({ flags: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const shot = async (n) => { if (!OUT) return; const r = await b.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 390, height: 844, scale: 1.5 } }); writeFileSync(`${OUT}/${n}.png`, Buffer.from(r.result.data, "base64")); };
const unblock = `(() => { [...document.querySelectorAll('body > *')].filter(e => /Sign in to use|What should we call you/.test(e.textContent) && !e.querySelector('#app')).forEach(e => e.style.display = 'none'); const a = document.getElementById('app'); if (a) a.inert = false; return 1; })()`;
let fails = 0; const check = (ok, w) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${w}`); if (!ok) fails++; };
const near = (a, c, e = 1e-6) => Math.abs(a - c) < e;
const bounds = `(() => { const cv = document.querySelector('#bcam .bc-gl'), gl = cv.getContext('webgl'), w = cv.width, h = cv.height, px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); let x0 = w, x1 = -1, y0 = h, y1 = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return JSON.stringify({ w, h, x0, x1, y0: h - 1 - y1, y1: h - 1 - y0 }); })()`;
const turn = (a, be, g) => b.ev(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: ${a}, beta: ${be}, gamma: ${g} })), 1`);

await b.open("http://127.0.0.1:8123/#box", 3000);
await b.ev(`(localStorage.setItem('fifteam-box-cat', 'design'), 1)`);
await b.open("http://127.0.0.1:8123/?r#box", 4000);
await b.ev(unblock);
// the math
const m = JSON.parse(await b.ev(`import('/js/boxcam.js').then((c) => {
  const up = c.camRotation(0, 90, 0, 0), flat = c.camRotation(0, 0, 0, 0), land = c.camRotation(0, 0, -90, 90);
  const fov = c.fovFor(1080, 1920, 390, 844, 1), R = c.camRotation(0, 60, 0, 0);
  return JSON.stringify({ up, flatFwd: [-flat[0][2], -flat[1][2], -flat[2][2]], landUp: [land[0][1], land[1][1], land[2][1]], landFwd: [-land[0][2], -land[1][2], -land[2][2]], fov: fov * 180 / Math.PI,
    hitMid: c.floorHit(R, fov, 390, 844, 195, 422, 0.9), noHit: c.floorHit(up, fov, 390, 844, 195, 300, 0.9) });
})`));
console.log(JSON.stringify(m));
check(m.up.every((r, i) => r.every((v, j) => near(v, i === j ? 1 : 0))), "phone held upright: the camera looks straight ahead, level");
check(near(m.flatFwd[1], -1), "phone flat, screen up: the camera looks straight down");
check(near(m.landUp[1], 1, 1e-9) && near(m.landFwd[1], 0, 1e-9), "held sideways (landscape), upright: the picture's up is up, looking level");
check(m.fov > 55 && m.fov < 75, `the view's height on a portrait phone: ${m.fov.toFixed(1)}° (a phone camera's)`);
check(m.hitMid && near(m.hitMid[0], 0) && near(m.hitMid[1], -0.9 / Math.tan(Math.PI / 6), 1e-3), `tipped 30° down from 0.9 m up: the middle of the screen is ${m.hitMid && (-m.hitMid[1]).toFixed(3)} m away on the floor (0.9 / tan 30° = 1.559)`);
check(m.noHit === null, "above the horizon: not on the floor");
// open it
check(await b.ev(`!!document.getElementById('bx-cam')`), "the box screen has a See it in your car or room button");
await shot("box_button");
await b.ev(`document.getElementById('bx-cam').click(), 1`); await b.sleep(2500);
const st0 = JSON.parse(await b.ev(`JSON.stringify({ open: !!document.getElementById('bcam'), vw: document.querySelector('#bcam video').videoWidth, vh: document.querySelector('#bcam video').videoHeight, hint: document.querySelector('#bcam .bc-hint').textContent, ttl: document.querySelector('#bcam .bc-ttl').textContent })`));
console.log(JSON.stringify(st0));
check(st0.open && st0.vw > 0, "it opens the camera, full screen");
// tipped 30 degrees down: the box sits where the middle of the screen aims, at its real size
await turn(0, 60, 0); await b.sleep(300);
// (held higher, so the box is further off and all of it shows in this test camera's narrow, sideways picture)
await b.ev(`(() => { const r = document.querySelectorAll('#bcam .bc-sl input')[0]; r.value = 1.8; r.dispatchEvent(new Event('input')); document.querySelector('#bcam .bc-place').click(); return r.value; })()`); await b.sleep(500);
const sz = JSON.parse(await b.ev(bounds));
const lens = JSON.parse(await b.ev(`(async () => { const c = await import('/js/boxcam.js'), cv = document.querySelector('#bcam .bc-gl'), r = cv.getBoundingClientRect(), v = document.querySelector('#bcam video'); const fov = c.fovFor(v.videoWidth, v.videoHeight, r.width, r.height, 1); return JSON.stringify({ fov, f: (cv.height / 2) / Math.tan(fov / 2) }); })()`));
const dims = await b.ev(`document.querySelector('#bcam .bc-ttl small').textContent`);
const mm = /^(\d+)(?: (\d+)\/(\d+))?/.exec(dims), Wm = (+mm[1] + (mm[2] ? mm[2] / mm[3] : 0)) * 0.0254, wpx = sz.x1 - sz.x0, D = 1.8 / Math.tan(Math.PI / 6);
const expectNear = (Wm * lens.f) / (D - 0.25), expectFar = (Wm * lens.f) / (D + 0.25);
console.log(`drawn ${JSON.stringify(sz)} | ${dims} | ${wpx} px wide; a ${Wm.toFixed(3)} m wide box about ${D.toFixed(2)} m away: ${expectFar.toFixed(0)}-${expectNear.toFixed(0)} px`);
check(wpx > expectFar * 0.95 && wpx < expectNear * 1.15, "drawn at its real size for where it is");
check(Math.abs((sz.x0 + sz.x1) / 2 - sz.w / 2) < sz.w * 0.06 && sz.y0 < sz.h / 2 && sz.y1 > sz.h / 2 - 20, "and where the middle of the screen aims");
await shot("cam_placed");
// turning the phone left: the box stays put in the room, so on screen it moves right
await turn(5, 60, 0); await b.sleep(400);
const t2 = JSON.parse(await b.ev(bounds));
console.log("after turning left 5°:", JSON.stringify(t2));
check((t2.x0 + t2.x1) / 2 > (sz.x0 + sz.x1) / 2 + 60, "turning the phone left: the box stays where it is in the room (moves right on screen)");
// a lower phone: the same box looks bigger at the same aim
await turn(0, 60, 0); await b.sleep(300);
// drag it closer
const drag = async (x0, y0, x1, y1) => { await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0 }] }); for (let i = 1; i <= 6; i++) await b.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + ((x1 - x0) * i) / 6, y: y0 + ((y1 - y0) * i) / 6 }] }); await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
await drag(195, 430, 195, 540); await b.sleep(400);
const d2 = JSON.parse(await b.ev(bounds));
console.log("dragged down 110 px:", JSON.stringify(d2));
check(d2.x1 - d2.x0 > wpx * 1.08, "dragged toward you: it slides along the floor, closer (bigger, as it would be)");
await shot("cam_dragged");
await b.ev(`document.querySelector('#bcam .bc-place').click(), 1`); await b.sleep(300);
const d3 = JSON.parse(await b.ev(bounds));
check(Math.abs(d3.x1 - d3.x0 - wpx) < 6, "Place here: back where the middle aims");
await b.ev(`document.querySelector('#bcam .bc-turn').click(), 1`); await b.sleep(400);
const d4 = JSON.parse(await b.ev(bounds));
console.log("turned 90°:", JSON.stringify(d4));
check(Math.abs(d4.x1 - d4.x0 - wpx) > 8, "Turn 90°: it turns (its side to you now)");
await shot("cam_turned");
// a picture of it
const pic = await b.ev(`(async () => { navigator.canShare = undefined; let got = null; const o = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { got = this.download + ' ' + this.href.slice(0, 5); }; document.querySelector('#bcam .bc-shot').click(); await new Promise((r) => setTimeout(r, 1500)); HTMLAnchorElement.prototype.click = o; return got; })()`);
check(/^my-box\.jpg blob:/.test(pic || ""), "Photo: a picture of the box in the camera's picture (" + pic + ")");
await b.ev(`document.querySelector('#bcam .bc-x').click(), 1`); await b.sleep(500);
check(await b.ev(`!document.getElementById('bcam')`), "closing it takes the camera away");
console.log("errors:", b.errors.join(" | ") || "none");
check(!b.errors.length, "no errors");
b.close();
console.log(fails ? "FAIL" : "PASS");
