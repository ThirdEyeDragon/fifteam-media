// node test/custombox.test.mjs - Custom box's own math: the air a build holds (closed or not, less the ports' room),
// the depth behind a sub cutout, the tuning, the code a post carries, the boxes kept on the phone, and the 8-foot
// boards its 2x4s and 2x6s come out of. (Its screen needs a browser; its browser imports are stood in for here.)
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

let failed = false;
const check = (ok, what) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${what}`); if (!ok) failed = true; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

const js = (f) => fileURLToPath(new URL(`../js/${f}`, import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "fifteam-cbx-"));
const src = `import { tuneOf } from ${JSON.stringify(pathToFileURL(js("boxmath.js")).href)};\n`
  + readFileSync(js("custombox.js"), "utf8").replace(/^import .*$/gm, "")
  + "\nconst meshDrawer = () => null, mul4 = () => 0, rotY = () => 0, trans = () => 0, persp = () => 0, toast = () => {}, openSheet = () => {}, closeSheet = () => {}, pushLayer = () => {}, dropLayer = () => {};\n";
writeFileSync(join(dir, "custombox.mjs"), src);
globalThis.localStorage = { m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = String(v); } };
globalThis.dispatchEvent = () => {}; globalThis.Event = class { constructor(t) { this.type = t; } };
const M = await import(pathToFileURL(join(dir, "custombox.mjs")).href);
rmSync(dir, { recursive: true, force: true });

// a box 24 x 15 x 15 outside, of 3/4 wood: 22 1/2 x 13 1/2 x 13 1/2 inside
const P = (id, ax, w, h, at, holes = []) => ({ id, w, h, t: 0.75, ax, sw: false, at, holes });
const box = (top = true) => ({ units: "in", pieces: [
  P("p1", 1, 24, 15, [0, 0.375, 0]), ...(top ? [P("p2", 1, 24, 15, [0, 14.625, 0])] : []),
  P("p3", 2, 24, 13.5, [0, 7.5, 7.125]), P("p4", 2, 24, 13.5, [0, 7.5, -7.125]),
  P("p5", 0, 13.5, 13.5, [11.625, 7.5, 0]), P("p6", 0, 13.5, 13.5, [-11.625, 7.5, 0])] });
const inside = 22.5 * 13.5 * 13.5;

console.log("the air inside");
const A = M.analyze(box());
check(A.closed && A.chambers === 1, "six panels joined: closed, one chamber");
check(near(A.gross, inside, inside * 0.02), `${A.gross.toFixed(0)} in³ inside (${inside.toFixed(0)})`);
check(!M.analyze(box(false)).closed, "no top: not closed");
const D = box();
D.pieces[2].holes = [{ id: "a", k: "sub", u: -4, v: 0, d: 11.125 }, { id: "b", k: "port", u: 8, v: 0, d: 4, L: 12 }];
const B = M.analyze(D);
check(B.closed && B.subs.length === 1 && B.ports.length === 1, "a sub cutout and a port: still closed (they're filled)");
check(near(B.portRoom, Math.PI * 2.125 ** 2 * 11.25, 1), `the port tube's room inside: ${B.portRoom.toFixed(1)} in³`);
check(near(B.net, B.gross - B.portRoom, 1e-9), "net: inside less the port");
check(near(B.subs[0].clear, 13.5, 0.6), `room behind the sub: ${B.subs[0].clear}″`);

console.log("tuning");
const fb = M.tuning(B);
check(fb > 28 && fb < 36, `2.3 ft³, a 4″ port 12″ long: ${fb.toFixed(1)} Hz`);
const D6 = JSON.parse(JSON.stringify(D)); D6.pieces[2].holes[1].L = 6;
check(M.tuning(M.analyze(D6)) > fb + 5, "a shorter port tunes higher");
const sim = M.forSim(B, 0.1 * 0.0283168);
check(sim.type === "ported" && sim.count === 1 && near(sim.V, B.net * 0.0254 ** 3 - 0.1 * 0.0283168, 1e-9) && near(sim.ports[0].len, 12 * 0.0254, 1e-9), "for the simulation: the air less the sub's room, the port in metres");
const S = JSON.parse(JSON.stringify(D)); S.pieces[2].holes.pop();
check(M.forSim(M.analyze(S)).type === "sealed" && M.tuning(M.analyze(S)) === 0, "no port: sealed");

console.log("not sealed: the gap tested as a port");
check(A.sealed && !A.leaks.length, "six panels joined: sealed, no gaps");
// an end panel 2″ short at the top: a slot 13 1/2 x 2 through the 3/4″ wall
const gapBox = () => { const g = box(); Object.assign(g.pieces[4], { h: 11.5, at: [11.625, 6.5, 0] }); return g; };
let t0 = performance.now();
const Gp = M.analyze(gapBox()), gapMs = performance.now() - t0;
check(Gp.closed && !Gp.sealed && Gp.leaks.length === 1, `an end panel 2″ short: tested, not sealed, one gap (${gapMs.toFixed(0)} ms)`);
const lk = Gp.leaks[0] || { S: 0, len: 0, lo: [0, 0, 0], hi: [0, 0, 0] };
check(near(lk.S, 27, 6) && lk.len < 2, `the gap as a port: ${lk.S.toFixed(1)} in² (27), ${lk.len.toFixed(2)}″ long`);
check(lk.lo[0] > 10.5 && lk.hi[0] < 12.6 && lk.lo[1] > 12 && lk.hi[1] < 14.6, `where it is: x ${lk.lo[0].toFixed(2)}–${lk.hi[0].toFixed(2)}, y ${lk.lo[1].toFixed(2)}–${lk.hi[1].toFixed(2)}`);
check(near(Gp.gross, inside, inside * 0.04), `the air inside still: ${Gp.gross.toFixed(0)} in³`);
check(Gp.ports.some((q) => q.k === "gap") && M.tuning(Gp) > 0 && M.forSim(Gp).type === "ported", `tested ported: ${M.tuning(Gp).toFixed(1)} Hz`);
// the port shaped with the wood: a board inside 2″ under the top, from that gap 13 1/4″ in
const wp = gapBox(); wp.pieces.push(P("p7", 1, 13.25, 13.5, [4.625, 11.875, 0]));
const Wp = M.analyze(wp), wl = Wp.leaks[0] || { S: 0, len: 0 };
check(Wp.closed && !Wp.sealed && Wp.leaks.length === 1 && near(wl.S, 27, 6) && near(wl.len, 14, 2.5), `a port made of wood: ${wl.S.toFixed(1)} in², ${wl.len.toFixed(1)}″ long (27, 14)`);
const sl = box(); sl.pieces[2].holes = [{ id: "s", k: "slot", u: 0, v: 0, w: 13.5, h: 2, L: 14 }];
const fWood = M.tuning(Wp), fSlot = M.tuning(M.analyze(sl));
check(fWood > 0 && Math.abs(fWood - fSlot) / fSlot < 0.25, `tunes near the same slot cut as a port: ${fWood.toFixed(1)} Hz, ${fSlot.toFixed(1)} Hz`);
check(!M.analyze(box(false)).closed, "a whole panel off is still too open to test");

console.log("posting");
const code = M.encodeCustom({ ...D, name: "Test" });
check(M.isCustomCode(code) && code.length < 8000 && /^[A-Za-z0-9_-]+$/.test(code), `a code for the post (${code.length} characters), told from a Box design`);
const back = M.decodeCustom(code);
check(back.name === "Test" && back.pieces.length === 6 && back.pieces[2].holes[1].L === 12 && back.pieces[2].holes[0].k === "sub", "opened from the post as it was");
check(near(M.analyze(back).net, B.net, 1e-6), "the same air");
let bad = 0;
for (const o of [{ c: 1, p: [[1, 2, 3, 9, 0, 0, 0, 0, "", []]] }, { c: 1, p: [[-1, 2, 3, 1, 0, 0, 0, 0, "", []]] }, { c: 2, p: [] }]) {
  try { M.decodeCustom(Buffer.from(JSON.stringify(o)).toString("base64url")); } catch { bad++; }
}
check(bad === 3, "a code with a bad panel isn't opened");

console.log("kept on the phone");
const id = M.saveCustom({ ...D, name: "One" });
check(M.savedCustom().length === 1 && M.savedCustom()[0].id === id, "saved");
M.saveCustom({ ...D, id, name: "One again" });
check(M.savedCustom().length === 1 && M.savedCustom()[0].name === "One again", "saved again over itself");
M.saveCustom({ ...D, name: "Two" });
check(M.savedCustom().length === 2 && M.savedCustom()[0].name === "Two", "another, first in the list");
M.deleteCustom(id);
check(M.savedCustom().length === 1, "deleted");

console.log("lumber");
const L = M.lumberOf({ pieces: [{ lum: "2x4", w: 48 }, { lum: "2x4", w: 48 }, { lum: "2x4", w: 60 }, { lum: "2x6", w: 120 }, { w: 24 }] });
check(L["2x4"].boards === 3, "2x4s of 60, 48, 48: three 8-foot boards (a saw cut each)");
check(L["2x6"].boards === 2, "a 2x6 10 feet long: two boards");
check(!("undefined" in L) && M.LUMBER["2x4"][0] === 3.5 && M.LUMBER["2x6"][0] === 5.5 && M.LUMBER["2x4"][1] === 1.5, "real sizes: 3 1/2 and 5 1/2 across, 1 1/2 thick");

console.log(failed ? "\nFAILED" : "\nall ok");
process.exit(failed ? 1 : 0);
