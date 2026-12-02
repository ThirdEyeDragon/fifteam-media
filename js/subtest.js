// The amp test: an amp hooked up to the box (a demo, nothing real is wired), its bass knob, and the subs playing in 3D:
// the cones moving as far as they really would for this box at that power, the surrounds flexing and wrinkling, the
// spiders and dust caps going with them; a meter (SPL, in the car or outside), a chart of the level across the bass, the
// cone's travel against its Xmax, the voice coil heating, the port's air speed; and the sound of it: the tone or the
// song, the amp clipping, the suspension past Xmax, the port chuffing, the cone slapping when it bottoms, the car
// rattling. The best score on each box is kept, and can be posted on Social with a picture of the box.
// The physics are in ampsim.js (from boxmath's model of this box and sub).
import { toast, getCtx, pushLayer, dropLayer } from "./ui.js";
import { boxView } from "./box3d.js";
import { freqs } from "./boxmath.js";
import * as A from "./ampsim.js";
import { player } from "./player.js";
import * as store from "./store.js";

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const icon = (id) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", "#" + id); s.append(u); return s; };
const fmtW = (w) => `${Math.round(w).toLocaleString("en-US")} W`;
const BEST = "fifteam-amptest";
const FR = freqs(12, 160, 150), CF = freqs(15, 120, 90);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** A short name for a box (its design code), for keeping its best score. */
const keyOf = (code) => { let x = 2166136261; for (let i = 0; i < code.length; i++) { x ^= code.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(36); };
function bests() { try { return JSON.parse(localStorage.getItem(BEST) || "{}") || {}; } catch { return {}; } }

/**
 * Opens the amp test. c: { L (the layout), look: { mode, finish, paint }, drv, count, power (the amp from the design, W),
 * type, sim(power, fr) (the box simulated at that power), title, what, box() (its design code, for sharing) }.
 */
export function openAmpTest(c) {
  if (document.getElementById("amptest")) return;
  const code = (() => { try { return c.box(); } catch { return ""; } })(), bkey = keyOf(code || c.title);
  const T = {
    on: false, playing: false, src: "tone", f: 40, knob: 0.5, boost: 0, car: true, ampW: Math.max(100, Math.round(c.power || 1000)),
    st: A.fresh(), sim: null, r: null, meter: 0, peak: 0, best: bests()[bkey] || null, t0: 0, last: 0, X: 0, ph: 0, wr: 0, fdom: 40, vdom: 0,
    sweep0: 0, burpUntil: 0, raf: 0, closed: false, song: null, tracks: [],
  };
  const xmax = c.drv.xmax, pe = c.drv.pe, N = Math.max(1, c.count | 0);
  const resim = () => { T.sim = c.sim(T.ampW, FR); };
  resim();

  // ------------------------------------------------------------------ the screen
  const root = h("div", "at"); root.id = "amptest"; root._t = T;
  const top = h("div", "at-top");
  const x = h("button", "at-x"); x.type = "button"; x.setAttribute("aria-label", "Close the amp test"); x.append(icon("i-close"));
  const ttl = h("div", "at-ttl"); ttl.append(h("b", "", c.title), h("small", "", c.what));
  top.append(x, ttl, h("span", "at-demo", "Demo"));
  const stage = h("div", "at-stage"), cv = h("canvas", "at-gl");
  const leds = h("div", "at-leds"), ledP = h("span", "at-led p", "Power"), ledC = h("span", "at-led c", "Clip"), ledX = h("span", "at-led x", "Xmax");
  leds.append(ledP, ledC, ledX);
  const camB = h("button", "btn small at-camb", "Whole box"); camB.type = "button";
  stage.append(cv, leds, camB);
  // the meter
  const meter = h("div", "at-meter");
  const lcd = h("div", "at-lcd"), dbN = h("b", "at-db", "--.-"), dbU = h("span", "at-dbu", "dB"), hzN = h("span", "at-hz", "-- Hz"), pk = h("span", "at-pk", "Peak --.-");
  lcd.append(dbN, dbU, hzN, pk);
  const gauges = h("div", "at-gauges");
  const gauge = (label) => { const g = h("div", "at-g"), top2 = h("div", "at-gl"), v = h("b", "", "-"); top2.append(h("span", "", label), v); const bar = h("div", "at-bar"), fill = h("i", ""), mark = h("u", ""); bar.append(fill, mark); g.append(top2, bar); gauges.append(g); return { g, v, fill, mark }; };
  const gX = gauge("Cone travel"), gT = gauge("Voice coil"), gP = gauge("Port air");
  gX.mark.style.left = `${(1 / 1.75) * 100}%`;
  meter.append(lcd, gauges);
  // the controls
  const ctl = h("div", "at-ctl");
  const knobRow = h("div", "at-krow");
  const knobW = h("div", "at-knobw"), knob = h("div", "at-knob"), knobCap = h("div", "at-kcap"), knobV = h("small", "at-kv", "");
  knob.setAttribute("role", "slider"); knob.setAttribute("aria-label", "Bass knob"); knob.tabIndex = 0; knob.setAttribute("aria-valuemin", "0"); knob.setAttribute("aria-valuemax", "100");
  knob.append(knobCap); knobW.append(knob, h("span", "at-kl", "Bass knob"), knobV);
  const play = h("button", "btn primary at-play"); play.type = "button";
  knobRow.append(knobW, play);
  const chart = h("canvas", "at-chart");
  const seg = (items, cur, fn) => { const s = h("div", "seg at-seg"); for (const [k, l] of items) { const b = h("button", "", l); b.type = "button"; b.dataset.k = k; b.onclick = () => { fn(k); paintSegs(); }; s.append(b); } s._cur = cur; return s; };
  const segs = [];
  const mkSeg = (items, cur, fn) => { const s = seg(items, cur, fn); segs.push(s); return s; };
  function paintSegs() { for (const s of segs) s.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.k === String(s._cur()))); }
  const srcSeg = mkSeg([["tone", "Tone"], ["sweep", "Sweep"], ["burp", "Burp"], ["song", "Song"]], () => T.src, (k) => { const was = T.playing; stopSound(); T.src = k; paintSrc(); if (was && k !== "burp") startSound(); });
  const toneRow = h("label", "at-tone"), toneTop = h("span", "at-tl"), toneV = h("b", "", ""), toneR = h("input"); toneR.type = "range"; toneR.min = "15"; toneR.max = "100"; toneR.step = "0.5"; toneR.value = String(T.f);
  toneTop.append(h("span", "", "Frequency"), toneV); toneRow.append(toneTop, toneR);
  toneR.oninput = () => { T.f = +toneR.value; toneV.textContent = `${T.f.toFixed(T.f < 30 ? 1 : 0)} Hz`; if (T.src === "tone" && T.osc) T.osc.frequency.setTargetAtTime(T.f, T.ctx.currentTime, 0.02); drawChart(); };
  const songRow = h("label", "at-song"), songSel = h("select", "input"); songRow.append(h("span", "label", "Song"), songSel);
  songSel.onchange = () => { const was = T.playing; stopSound(); if (was) startSound(); };
  const howSrc = h("small", "status at-how", "");
  const ampChips = h("div", "chips at-amps");
  const AMPS = [...new Set([T.ampW, 500, 1000, 2500, 5000, 10000, 20000])].sort((a, b) => a - b);
  for (const w of AMPS) { const b = h("button", "chip", w === T.ampW ? `${fmtW(w)} (yours)` : fmtW(w)); b.type = "button"; b.dataset.w = String(w); b.onclick = () => { T.ampW = w; resim(); paintAmps(); drawChart(); }; ampChips.append(b); }
  const paintAmps = () => ampChips.querySelectorAll(".chip").forEach((b) => b.classList.toggle("on", +b.dataset.w === T.ampW));
  const boostSeg = mkSeg([["0", "Off"], ["6", "+6 dB"], ["12", "+12 dB"], ["18", "+18 dB"]], () => String(T.boost), (k) => { T.boost = +k; if (T.eq) T.eq.gain.setTargetAtTime(T.boost, T.ctx.currentTime, 0.03); drawChart(); });
  const whereSeg = mkSeg([["car", "In the car"], ["out", "Outside, 1 m"]], () => (T.car ? "car" : "out"), (k) => { T.car = k === "car"; T.peak = 0; drawChart(); });
  const bestBox = h("div", "at-best"), bestT = h("div", "at-bestt"), share = h("button", "btn block at-share"); share.type = "button"; share.append(icon("i-share"), "Share your score on Social");
  bestBox.append(bestT, share);
  const note = h("small", "status at-note", "A demo, nothing's really wired: the numbers come from this box's own model with this sub at that power (the car's gain is a typical car's). A phone's speaker can't play deep bass, so you hear the harmonics, the port and the rattles; headphones or a car stereo play the real low end.");
  const lab = (t) => h("span", "label", t);
  ctl.append(knobRow, chart, lab("What it plays"), srcSeg, toneRow, songRow, howSrc, lab("Amp (RMS)"), ampChips, lab("Bass boost (at 45 Hz)"), boostSeg, lab("Where the meter is"), whereSeg, bestBox, note);
  root.append(top, stage, meter, ctl);
  document.body.append(root);
  document.documentElement.classList.add("at-on");
  pushLayer("amptest", () => close(true));

  // ------------------------------------------------------------------ the 3D: facing the subs, close up
  const view = boxView(cv, null); root._view = view;
  view.show(c.L); view.setMode(c.look.mode === "open" ? "solid" : c.look.mode || "solid"); view.setFinish(c.look.finish || "mdf", c.look.paint);
  const rad = 0.5 * Math.hypot(c.L.W, c.L.H, c.L.D);
  let close1 = true;
  const aim = () => {
    const s = view.subAt(0); if (!s) return;
    const d = s.dir, V = view.state;
    if (Math.abs(d[1]) > 0.7) { V.yaw = -0.4; V.pitch = d[1] > 0 ? 1.0 : -1.0; } else { V.yaw = Math.atan2(-d[0], d[2]) - 0.42; V.pitch = 0.16; }
    if (close1) {
      // (several subs: the middle of them all)
      const ps = c.L.subs.map((_, i) => view.subAt(i).p), m = [0, 1, 2].map((k) => ps.reduce((a, p) => a + p[k], 0) / ps.length);
      const span = Math.max(...ps.map((p) => Math.hypot(p[0] - m[0], p[1] - m[1], p[2] - m[2]))) * 2 + s.size * 1.25;
      view.setTarget(m); V.zoom = clamp((2.4 * rad) / span, 0.8, 7);
    } else { view.setTarget(null); V.zoom = 1; }
    camB.textContent = close1 ? "Whole box" : "Close up";
    view.redraw();
  };
  aim();
  camB.onclick = () => { close1 = !close1; aim(); };
  // the cones: where they are each frame (all the same signal), the surrounds' wrinkles
  const motion = () => {
    const x = T.X * Math.sin(T.ph), xr = T.X / xmax;
    const wr = clamp((xr - 0.55) / 0.8, 0, 1) * (0.35 + 0.65 * Math.max(0, -Math.sin(T.ph)));
    return { x: c.L.subs.map(() => x), wr: c.L.subs.map(() => wr), wph: T.ph * 0.5 };
  };

  // ------------------------------------------------------------------ the knob
  const paintKnob = () => {
    const a = -135 + 270 * T.knob;
    knob.style.setProperty("--a", `${a}deg`); knob.style.setProperty("--p", `${T.knob * 75}%`);
    knob.setAttribute("aria-valuenow", String(Math.round(T.knob * 100)));
    knobV.textContent = `${Math.round(T.knob * 100)}%`;
  };
  let kDrag = null;
  knob.addEventListener("pointerdown", (e) => { knob.setPointerCapture && knob.setPointerCapture(e.pointerId); kDrag = { y: e.clientY, k: T.knob, a: null }; e.preventDefault(); });
  knob.addEventListener("pointermove", (e) => {
    if (!kDrag) return;
    // (turned round like a real knob, or dragged up and down)
    const r = knob.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    if (Math.hypot(dx, dy) > r.width * 0.18) {
      const ang = (Math.atan2(dx, -dy) * 180) / Math.PI;
      if (kDrag.a == null) kDrag.a = ang;
      let da = ang - kDrag.a; if (da > 180) da -= 360; if (da < -180) da += 360;
      kDrag.a = ang; T.knob = clamp(T.knob + da / 270, 0, 1);
    } else T.knob = clamp(kDrag.k + (kDrag.y - e.clientY) / 180, 0, 1);
    paintKnob(); drawChart();
  });
  const kUp = () => { kDrag = null; };
  knob.addEventListener("pointerup", kUp); knob.addEventListener("pointercancel", kUp);
  knob.addEventListener("keydown", (e) => { const d = e.key === "ArrowUp" || e.key === "ArrowRight" ? 0.02 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -0.02 : 0; if (d) { e.preventDefault(); T.knob = clamp(T.knob + d, 0, 1); paintKnob(); drawChart(); } });

  // ------------------------------------------------------------------ the sound
  const NOISE = (ctx) => { const n = ctx.sampleRate * 2, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); let s = 7; for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; d[i] = s / 2147483648 - 1; } return b; };
  const curveOf = (fn, n = 2048) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = fn((i / (n - 1)) * 2 - 1); return a; };
  // (the amp: clean up to full, then squared off; its input is a quarter of the drive, so it has room to clip into)
  const clipF = (u) => { const a = Math.abs(u); return Math.sign(u) * (a < 0.85 ? a : 0.85 + 0.15 * Math.tanh((a - 0.85) / 0.15)); };
  // (the suspension and motor past Xmax: softly, and not the same both ways)
  const susF = (u) => Math.tanh(2.2 * u) / Math.tanh(2.2) + 0.1 * u * u;
  function graph() {
    if (T.ctx) return;
    const ctx = getCtx(); T.ctx = ctx;
    const master = ctx.createDynamicsCompressor(); master.threshold.value = -8; master.knee.value = 6; master.ratio.value = 8; master.attack.value = 0.003; master.release.value = 0.2;
    const out = ctx.createGain(); out.gain.value = 0.85; master.connect(out).connect(ctx.destination);
    const noise = ctx.createBufferSource(); noise.buffer = NOISE(ctx); noise.loop = true; noise.start();
    // the sub's own path: in (the drive) -> the amp -> the suspension -> out
    const ampIn = ctx.createGain(); ampIn.gain.value = 0.25;
    const amp = ctx.createWaveShaper(); amp.curve = curveOf((x) => clipF(4 * x)); amp.oversample = "4x";
    const susIn = ctx.createGain(), sus = ctx.createWaveShaper(); sus.curve = curveOf(susF); sus.oversample = "2x";
    const dc = ctx.createBiquadFilter(); dc.type = "highpass"; dc.frequency.value = 10; dc.Q.value = 0.5;
    const subOut = ctx.createGain(); subOut.gain.value = 0;
    ampIn.connect(amp).connect(susIn).connect(sus).connect(dc).connect(subOut).connect(master);
    // (the harmonics, so a phone's speaker can give an idea of it: what a real one's distortion adds, a little always)
    const rect = ctx.createWaveShaper(); rect.curve = curveOf((u) => Math.abs(u));
    const hHp = ctx.createBiquadFilter(); hHp.type = "highpass"; hHp.frequency.value = 110; const hLp = ctx.createBiquadFilter(); hLp.type = "lowpass"; hLp.frequency.value = 1400;
    const harm = ctx.createGain(); harm.gain.value = 0;
    sus.connect(rect).connect(hHp).connect(hLp).connect(harm).connect(master);
    // (the noises timed to the cone: the port's air chuffing each way, the cone slapping at the end of its travel, the
    // car's panels rattling)
    // ((the timing signal: the amp's output, brought to full size whatever the level, so the noises' timing is the
    // same quiet or loud; how loud they are is set each frame)
    const mod = ctx.createGain(); mod.gain.value = 1; amp.connect(mod); T.mod = mod;
    const sq = ctx.createWaveShaper(); sq.curve = curveOf((u) => u * u); mod.connect(sq);
    const spike = ctx.createWaveShaper(); spike.curve = curveOf((u) => Math.pow(Math.max(0, (Math.abs(u) - 0.88) / 0.12), 2)); mod.connect(spike);
    const noisy = (type, f, q, modNode) => {
      const bp = ctx.createBiquadFilter(); bp.type = type; bp.frequency.value = f; bp.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0; const depth = ctx.createGain(); depth.gain.value = 0;
      noise.connect(bp).connect(g).connect(master); modNode.connect(depth).connect(g.gain);
      return depth;
    };
    T.chuff = noisy("bandpass", 320, 0.8, sq);
    T.slap = noisy("highpass", 420, 0.7, spike);
    T.rattle = noisy("bandpass", 190, 5, sq); T.rattle2 = noisy("bandpass", 360, 7, sq);
    Object.assign(T, { master, ampIn, susIn, subOut, harm });
    // the song's path in: the rest of the car's system (the highs), and the subs' share (crossed over at 80 Hz, the boost)
    const lp1 = ctx.createBiquadFilter(); lp1.type = "lowpass"; lp1.frequency.value = 80; lp1.Q.value = 0.707;
    const lp2 = ctx.createBiquadFilter(); lp2.type = "lowpass"; lp2.frequency.value = 80; lp2.Q.value = 0.707;
    const eq = ctx.createBiquadFilter(); eq.type = "peaking"; eq.frequency.value = 45; eq.Q.value = 1.3; eq.gain.value = T.boost;
    const knobG = ctx.createGain(); knobG.gain.value = 0;
    const an = ctx.createAnalyser(); an.fftSize = 2048;
    lp1.connect(lp2).connect(eq).connect(knobG); knobG.connect(an); knobG.connect(ampIn);
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 90; hp.Q.value = 0.707;
    const highs = ctx.createGain(); highs.gain.value = 0.3; hp.connect(highs).connect(master);
    Object.assign(T, { lp1, hp, eq, knobG, an, buf: new Float32Array(an.fftSize) });
  }
  // the amp's turn-on thump (and the power light)
  function hookUp() {
    graph();
    const ctx = T.ctx; try { ctx.resume(); } catch {}
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(34, t); o.frequency.exponentialRampToValueAtTime(18, t + 0.25);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.7, t + 0.012); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(T.master); o.start(t); o.stop(t + 0.32);
    T.on = true; ledP.classList.add("on"); paintPlay();
    toast("Amp hooked up");
  }
  async function startSound() {
    if (!T.on) return;
    if (player.playing) player.pause();
    const ctx = T.ctx; try { await ctx.resume(); } catch {}
    const t = ctx.currentTime;
    T.st = T.st || A.fresh();
    if (T.src === "song") {
      const tr = T.tracks.find((x) => x.id === songSel.value);
      if (!tr) { toast("No songs on this phone yet"); return; }
      let blob; try { blob = await store.blobFor(tr); } catch (e) { toast(e.message || "Couldn't get that song"); return; }
      if (!blob) { toast("Couldn't get that song"); return; }
      const el = new Audio(); el.src = URL.createObjectURL(blob); el.loop = true; el.crossOrigin = "anonymous";
      const src = ctx.createMediaElementSource(el); src.connect(T.lp1); src.connect(T.hp);
      T.song = { el, src }; T.knobG.gain.setValueAtTime(A.knobLevel(T.knob), t);
      try { await el.play(); } catch { toast("Couldn't play that song"); stopSound(); return; }
    } else {
      const o = ctx.createOscillator(), g = ctx.createGain();
      let f = T.f;
      if (T.src === "sweep") { f = 20; o.frequency.setValueAtTime(20, t); o.frequency.exponentialRampToValueAtTime(100, t + 12); T.sweep0 = performance.now(); }
      if (T.src === "burp") { f = peakF(); T.burpUntil = performance.now() + 3200; }
      if (T.src !== "sweep") o.frequency.setValueAtTime(f, t);
      // (in smoothly, as a real tone comes in: no click)
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.04);
      o.connect(g).connect(T.ampIn); o.start(t);
      T.osc = o; T.oscG = g; T.fNow = f;
    }
    T.playing = true; T.t0 = performance.now(); T.peak = 0; T.hold = 0; paintPlay();
    view.setMotion(motion);
    loop();
  }
  function stopSound() {
    const ctx = T.ctx;
    if (T.osc) { const t = ctx.currentTime; try { T.oscG.gain.setTargetAtTime(0, t, 0.015); T.osc.stop(t + 0.1); } catch {} T.osc = null; }
    if (T.song) { try { T.song.el.pause(); T.song.src.disconnect(); URL.revokeObjectURL(T.song.el.src); } catch {} T.song = null; }
    T.playing = false; T.burpUntil = 0; paintPlay();
  }
  /** The loudest frequency for a burp: where the level peaks (as it is now: the knob, the boost, the meter's place). */
  function peakF() {
    const cvv = A.curve(T.st, opts(), CF, vOf);
    let k = 0; for (let i = 0; i < CF.length; i++) if (CF[i] >= 22 && CF[i] <= 90 && cvv.spl[i] > cvv.spl[k]) k = i;
    return CF[k];
  }
  const vOf = (f) => A.knobLevel(T.knob) * A.boostGain(f, T.boost);
  const opts = () => ({ sim: T.sim, xmax, pe, N, ampW: T.ampW, car: T.car });

  // ------------------------------------------------------------------ every frame: the physics, the meter, the sound
  function loop() {
    cancelAnimationFrame(T.raf);
    T.raf = requestAnimationFrame(frame);
  }
  function frame(now) {
    if (T.closed) return;
    const dt = clamp((now - (T.last || now)) / 1000, 0, 0.1); T.last = now;
    let f = T.f, v = 0;
    if (T.playing) {
      if (T.src === "sweep") { const e = (now - T.sweep0) / 1000; f = 20 * Math.pow(5, clamp(e / 12, 0, 1)); if (e > 12.3) stopSound(); }
      else if (T.src === "burp") { f = T.fNow; if (now > T.burpUntil) stopSound(); }
      if (T.src === "song" && T.song) {
        // (the subs' signal now: how strong (it's after the knob and the boost) and its main frequency)
        T.knobG.gain.setTargetAtTime(A.knobLevel(T.knob), T.ctx.currentTime, 0.03);
        T.an.getFloatTimeDomainData(T.buf);
        let pkv = 0, zc = 0; for (let i = 0; i < T.buf.length; i++) { const a = T.buf[i]; if (Math.abs(a) > pkv) pkv = Math.abs(a); if (i && (a >= 0) !== (T.buf[i - 1] >= 0)) zc++; }
        const fz = clamp((zc / 2) / (T.buf.length / T.ctx.sampleRate), 18, 120);
        T.fdom += (fz - T.fdom) * 0.15; T.vdom = pkv; f = T.fdom; v = pkv;
      } else if (T.playing) v = vOf(f) * Math.min(1, (now - T.t0) / 40);
    }
    if (T.playing || T.X > 1e-5) {
      const r = A.step(T.st, { ...opts(), f, v }, dt); T.r = r; T.fNow2 = f;
      // the meter: fast response (an eighth of a second), its peak held
      const target = T.playing && v > 0 ? r.spl : 0;
      if (T.meter && !target) T.hold = T.meter;            // (stopped: the meter holds its last reading, as a real one does)
      T.meter = target ? (T.meter ? T.meter + (target - T.meter) * (1 - Math.exp(-dt / 0.125)) : target) : 0;
      if (T.playing && now - T.t0 > 250 && T.meter > T.peak) T.peak = T.meter;
      if (T.playing && now - T.t0 > 250 && T.meter > 60 && (!T.best || T.meter > T.best.db + 0.05)) {
        T.best = { db: Math.round(T.meter * 10) / 10, hz: Math.round(f), w: T.ampW, car: T.car ? 1 : 0, knob: Math.round(T.knob * 100), boost: T.boost, x: Math.round(r.x * 10000) / 10, xmax: Math.round(xmax * 10000) / 10, at: Date.now() };
        const all = bests(); all[bkey] = T.best; try { localStorage.setItem(BEST, JSON.stringify(all)); } catch {}
        paintBest();
      }
      // the cones: their travel (eased, as a real one can't jump), shown at a camera's rate
      const xT = T.playing ? r.x : 0;
      T.X += (xT - T.X) * (1 - Math.exp(-dt / (xT > T.X ? 0.05 : 0.12)));
      T.ph += 2 * Math.PI * A.shownRate(f) * dt;
      sound(r, f, v);
      paintMeter(r, f);
    }
    if (!T.playing && T.X <= 1e-5) { T.X = 0; view.setMotion(null); paintMeter(null, f); }
    if (T.playing || T.X > 1e-5) { T.chartN = (T.chartN || 0) + 1; if (T.chartN % 4 === 0) drawChart(); loop(); }
    else drawChart();
  }
  function sound(r, f, v) {
    if (!T.ctx) return;
    const t = T.ctx.currentTime, set = (p, val, tc = 0.02) => p.setTargetAtTime(val, t, tc);
    if (!T.playing) { for (const p of [T.subOut.gain, T.harm.gain, T.chuff.gain, T.slap.gain, T.rattle.gain, T.rattle2.gain]) set(p, 0, 0.03); return; }
    if (T.src !== "song" && T.osc) set(T.oscG.gain, v * Math.min(1, (performance.now() - T.t0) / 40), 0.015);
    // (how loud it plays: from the level it makes, so more power, more boost, the car, all sound louder; a song by its
    // level at full drive)
    const splRef = T.src === "song" ? A.step({ T: T.st.T }, { ...opts(), f: 45, v: 1 }, 0).spl : r.spl;
    const aOut = clamp(0.42 * Math.pow(10, (splRef - 140) / 20), 0.02, 0.9);
    // (into the suspension: its travel for a full drive, half of it at Xmax, so it bends past there)
    const b = A.base(T.sim, f), per = (b.x / xmax) * (1 / (1 + 0.00393 * Math.max(0, T.st.T - 25)));
    const sIn = clamp(0.5 * per, 0.02, 1.4), aAmp = Math.abs(clipF(T.src === "song" ? 0.8 * A.knobLevel(T.knob) * A.boostGain(f, T.boost) : v));
    const yA = Math.max(0.03, Math.abs(susF(Math.min(1, aAmp * sIn))));
    set(T.susIn.gain, sIn); set(T.mod.gain, 1 / Math.max(0.05, T.src === "song" ? Math.max(0.05, Math.abs(clipF(T.vdom))) : aAmp));
    set(T.subOut.gain, Math.min(20, aOut / yA));
    const dist = r.clip + clamp(r.lin - 1, 0, 1.5);
    set(T.harm.gain, Math.min(20, aOut / yA) * (0.22 + 0.9 * dist));
    set(T.chuff.gain, r.chuff * 0.55 * (aOut + 0.15));
    set(T.slap.gain, r.bottom * 1.1);
    const rat = T.car ? clamp((r.spl - 124) / 22, 0, 1) * 0.3 : 0;
    set(T.rattle.gain, rat); set(T.rattle2.gain, rat * 0.6);
  }

  // ------------------------------------------------------------------ painting
  function paintMeter(r, f) {
    dbN.textContent = T.meter > 1 ? T.meter.toFixed(1) : T.hold ? T.hold.toFixed(1) : "--.-";
    lcd.classList.toggle("held", !(T.meter > 1) && !!T.hold);
    hzN.textContent = T.playing ? `${f.toFixed(f < 30 ? 1 : 0)} Hz` : "-- Hz";
    pk.textContent = T.peak ? `Peak ${T.peak.toFixed(1)}` : "Peak --.-";
    ledC.classList.toggle("on", !!(r && T.playing && r.clip > 0.02));
    ledX.classList.toggle("on", !!(r && T.playing && r.xr > 1));
    lcd.classList.toggle("hot", !!(r && T.playing && (r.clip > 0.02 || r.bottom > 0)));
    if (!r) { gX.v.textContent = "-"; gT.v.textContent = `${Math.round(T.st.T)}°C`; gP.v.textContent = "-"; for (const g of [gX, gP]) g.fill.style.width = "0%"; return; }
    const xmm = r.x * 1000;
    gX.v.textContent = r.bottom > 0.05 ? `${xmm.toFixed(1)} mm, bottoming out` : `${xmm.toFixed(1)} of ${(xmax * 1000).toFixed(1)} mm Xmax`;
    gX.fill.style.width = `${clamp((r.xr / 1.75) * 100, 0, 100)}%`; gX.g.classList.toggle("warn", r.xr > 0.9); gX.g.classList.toggle("bad", r.xr > 1.15);
    gT.v.textContent = r.T > 260 ? `${Math.round(r.T)}°C, a real one would burn up` : `${Math.round(r.T)}°C${r.comp > 0.5 ? `, losing ${r.comp.toFixed(1)} dB to heat` : ""}`;
    gT.fill.style.width = `${clamp(((r.T - 25) / 275) * 100, 0, 100)}%`; gT.g.classList.toggle("warn", r.T > 180); gT.g.classList.toggle("bad", r.T > 250);
    const hasPort = T.sim.vel && T.sim.vel.length;
    gP.g.hidden = !hasPort;
    if (hasPort) { gP.v.textContent = `${r.vel.toFixed(1)} m/s${r.chuff > 0.1 ? ", chuffing" : ""}`; gP.fill.style.width = `${clamp((r.vel / 35) * 100, 0, 100)}%`; gP.g.classList.toggle("warn", r.vel > 17); gP.g.classList.toggle("bad", r.vel > 25); }
  }
  gT.mark.style.left = `${((250 - 25) / 275) * 100}%`; gP.mark.style.left = `${(17 / 35) * 100}%`;
  function paintPlay() {
    play.replaceChildren();
    if (!T.on) { play.append(icon("i-bass"), "Hook up the amp"); return; }
    play.append(icon(T.playing ? "i-pause" : "i-play"), T.playing ? "Stop" : T.src === "burp" ? "Burp it" : "Play");
    play.classList.toggle("on", T.playing);
  }
  function paintSrc() {
    toneRow.hidden = T.src !== "tone"; songRow.hidden = T.src !== "song";
    howSrc.textContent = { tone: "A steady tone: turn the knob and slide the frequency while it plays.", sweep: "From 20 to 100 Hz in 12 seconds: see where it's loudest and where the cone moves most.", burp: "A 3 second burp at the box's loudest frequency, as in SPL competitions: the score that counts.", song: "A song from your library through the subs, crossed over at 80 Hz." }[T.src];
    paintSegs(); paintPlay(); drawChart();
  }
  function paintBest() {
    const b = T.best;
    bestT.replaceChildren();
    if (!b) { bestT.append(h("small", "", "Play it to set a score on this box")); share.disabled = true; return; }
    bestT.append(h("span", "label", "Best on this box"), h("b", "", `${b.db.toFixed(1)} dB`), h("small", "", `${b.hz} Hz · ${fmtW(b.w)} · ${b.car ? "in the car" : "outside, 1 m"}${b.boost ? ` · +${b.boost} dB boost` : ""}`));
    share.disabled = false;
  }
  function drawChart() {
    if (T.closed) return;
    const r0 = chart.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), W = Math.max(1, Math.round(r0.width * dpr)), H = Math.max(1, Math.round(r0.height * dpr));
    if (chart.width !== W || chart.height !== H) { chart.width = W; chart.height = H; }
    const g = chart.getContext("2d"); g.clearRect(0, 0, W, H);
    const o = opts(), cvv = A.curve(T.st, o, CF, T.src === "song" ? (f) => 0.8 * vOf(f) : vOf);
    const top2 = Math.ceil((Math.max(...cvv.spl, T.peak || 0) + 3) / 5) * 5, bot = top2 - 45;
    const L0 = 34 * dpr, R0 = 8 * dpr, T0 = 18 * dpr, B0 = 18 * dpr;
    const X = (f) => L0 + ((Math.log(f / CF[0]) / Math.log(CF[CF.length - 1] / CF[0])) * (W - L0 - R0)), Y = (db) => T0 + ((top2 - db) / (top2 - bot)) * (H - T0 - B0);
    g.font = `${10 * dpr}px Inter, system-ui, sans-serif`; g.fillStyle = "rgba(220,215,255,0.55)"; g.strokeStyle = "rgba(160,140,255,0.14)"; g.lineWidth = dpr;
    for (let db = bot; db <= top2; db += 10) { g.beginPath(); g.moveTo(L0, Y(db)); g.lineTo(W - R0, Y(db)); g.stroke(); g.textAlign = "right"; g.textBaseline = "middle"; g.fillText(String(db), L0 - 5 * dpr, Y(db)); }
    for (const f of [20, 30, 40, 50, 60, 80, 100]) { g.beginPath(); g.moveTo(X(f), T0); g.lineTo(X(f), H - B0); g.stroke(); g.textAlign = "center"; g.textBaseline = "top"; g.fillText(String(f), X(f), H - B0 + 4 * dpr); }
    g.textAlign = "left"; g.textBaseline = "top"; g.fillText(`dB ${T.car ? "in the car" : "at 1 m"} · Hz · red: past Xmax`, L0, 3 * dpr);
    // the level across the bass, red where the cone would go past Xmax
    g.lineWidth = 2.6 * dpr; g.lineJoin = "round";
    for (let i = 1; i < CF.length; i++) {
      const xr = Math.max(cvv.xr[i - 1], cvv.xr[i]);
      g.strokeStyle = xr > 1 ? "#ff4d6d" : xr > 0.85 ? "#ffb347" : "#9b7bff";
      g.beginPath(); g.moveTo(X(CF[i - 1]), Y(cvv.spl[i - 1])); g.lineTo(X(CF[i]), Y(cvv.spl[i])); g.stroke();
    }
    // where it's playing now, and the peak
    if (T.peak) { g.setLineDash([4 * dpr, 4 * dpr]); g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = dpr; g.beginPath(); g.moveTo(L0, Y(T.peak)); g.lineTo(W - R0, Y(T.peak)); g.stroke(); g.setLineDash([]); }
    if (T.playing && T.meter > 1) {
      const fx = X(clamp(T.fNow2 || T.f, CF[0], CF[CF.length - 1])), fy = Y(clamp(T.meter, bot, top2));
      g.fillStyle = "#fff"; g.beginPath(); g.arc(fx, fy, 4.5 * dpr, 0, 2 * Math.PI); g.fill();
      g.strokeStyle = "rgba(255,255,255,0.4)"; g.lineWidth = dpr; g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx, H - B0); g.stroke();
    }
  }

  // ------------------------------------------------------------------ going
  play.onclick = () => {
    if (!T.on) { hookUp(); return; }
    if (T.playing) stopSound(); else startSound();
  };
  share.onclick = async () => {
    const b = T.best; if (!b) return;
    stopSound();
    const where = b.car ? "in the car" : "outside, 1 m";
    let img = null; try { img = await view.snapshot(`${b.db.toFixed(1)} dB @ ${b.hz} Hz`, [c.title, c.what, `${fmtW(b.w)} amp · ${where} · amp test demo`]); } catch {}
    if (!img) { toast("Couldn't take a picture of the box"); return; }
    const score = { db: b.db, hz: b.hz, w: b.w, car: b.car, x: b.x, xmax: b.xmax, sub: c.title.slice(0, 80), what: c.what.slice(0, 80) };
    const text = `Hit ${b.db.toFixed(1)} dB at ${b.hz} Hz on my ${c.title} (${fmtW(b.w)}, ${where}) in the FifTeam amp test`;
    close();
    const { shareScorePost } = await import("./social.js");
    location.hash = "#social";
    setTimeout(() => shareScorePost({ img, box: code, text, score }), 250);
  };
  function close(fromBack) {
    if (T.closed) return; T.closed = true;
    try { stopSound(); } catch {}
    cancelAnimationFrame(T.raf);
    view.setMotion(null);
    if (T.ctx) setTimeout(() => { try { T.master.disconnect(); } catch {} }, 150);
    root.remove(); document.documentElement.classList.remove("at-on");
    window.removeEventListener("keydown", onKey);
    if (!fromBack) dropLayer("amptest");
  }
  const onKey = (e) => { if (e.key === "Escape") close(); };
  window.addEventListener("keydown", onKey);
  x.onclick = () => close();
  // the songs on this phone (the ones that come with the app first)
  store.listTracks().then((ts) => {
    T.tracks = (ts || []).filter((t) => t && t.id && (t.kind || "song") !== "tone").sort((a, b) => (b.id.startsWith("builtin-") ? 1 : 0) - (a.id.startsWith("builtin-") ? 1 : 0));
    songSel.replaceChildren(...T.tracks.map((t) => { const o = h("option", "", t.title + (t.artist ? ` · ${t.artist}` : "")); o.value = t.id; return o; }));
    if (!T.tracks.length) songSel.append(h("option", "", "No songs on this phone yet"));
  }).catch(() => {});
  toneR.oninput(); paintKnob(); paintAmps(); paintSrc(); paintBest(); paintMeter(null, T.f);
  requestAnimationFrame(drawChart);
  return { close, state: T, view };
}
