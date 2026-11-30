// The box in your car or room: the camera's picture with the box drawn into it at its real size.
//   - Phones with AR (most Android phones, in Chrome): the phone finds the floor (or the trunk floor, a seat) and the box
//     sits on it, true to size, staying put as you walk around it.
//   - Everywhere else (iPhones, computers): the camera with the box over it, kept in place as you turn the phone (its
//     motion sensor), sized from how high you're holding the phone above where the box sits.
import { meshOf, meshDrawer, mul4, rotY, trans, persp } from "./box3d.js";
import { toast } from "./ui.js";

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const icon = (id) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", "#" + id); s.append(u); return s; };
const PREF = "fifteam-boxcam";
const prefs = () => { try { return JSON.parse(localStorage.getItem(PREF) || "{}") || {}; } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem(PREF, JSON.stringify(p)); } catch {} };
// (a phone's main camera sees about 67° across the long side of its picture: a 26 mm-equivalent lens)
const LENS = (67 * Math.PI) / 180;
const D2R = Math.PI / 180;

/** Whether this phone does real AR (checked once, ahead of time, so the button can start it straight from the tap). */
let arOK = null;
export function arSupport() {
  if (arOK === null) {
    arOK = false;
    try { if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported("immersive-ar").then((ok) => (arOK = !!ok), () => {}); } catch {}
  }
  return arOK;
}

// ---------------------------------------------------------------------------------------------------- the phone's turn
/** The camera's turn in the world (y up) from the motion sensor's angles (in degrees) and the screen's turn: a 3x3, R,
 * with world = R x camera (its columns: the camera's right, up and back, in the world). */
export function camRotation(alpha, beta, gamma, screenAngle = 0) {
  const a = alpha * D2R, b = beta * D2R, g = gamma * D2R, t = -screenAngle * D2R;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g), ct = Math.cos(t), st = Math.sin(t);
  // device -> earth (x east, y north, z up): Rz(alpha) Rx(beta) Ry(gamma), then the screen's turn Rz(-angle)
  const Rz = [[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]], Rx = [[1, 0, 0], [0, cb, -sb], [0, sb, cb]], Ry = [[cg, 0, sg], [0, 1, 0], [-sg, 0, cg]], Rs = [[ct, -st, 0], [st, ct, 0], [0, 0, 1]];
  const mm = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const E = mm(mm(mm(Rz, Rx), Ry), Rs);
  // earth -> world (y up): (east, up, south)
  return [E[0], E[2], E[1].map((v) => -v)];
}
/** A camera tipped down by `pitch` radians (no motion sensor: a computer, or a phone that won't say). */
const tipped = (pitch) => { const c = Math.cos(pitch), s = Math.sin(pitch); return [[1, 0, 0], [0, c, -s], [0, s, c]]; };
/** The world -> camera matrix for a camera at the origin turned by R (columns). */
const viewOf = (R) => { const m = new Float32Array(16); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[j * 4 + i] = R[j][i]; m[15] = 1; return m; };

/** How tall the picture's view is (radians), for a camera picture vw x vh shown covering a cw x ch screen, the lens
 * nudged by `k` (above 1: things look bigger). */
export function fovFor(vw, vh, cw, ch, k = 1) {
  const f = (Math.max(vw, vh) / 2) / Math.tan(LENS / 2), s = Math.max(cw / vw, ch / vh);
  return 2 * Math.atan(ch / 2 / (f * s * k));
}
/** Where a point on the screen (CSS px) lands on the floor `below` metres down: [x, z] in the world, or null. */
export function floorHit(R, fovY, cw, ch, px, py, below) {
  const t = Math.tan(fovY / 2), asp = cw / ch, x = ((px / cw) * 2 - 1) * t * asp, y = (1 - (py / ch) * 2) * t;
  const d = [R[0][0] * x + R[0][1] * y - R[0][2], R[1][0] * x + R[1][1] * y - R[1][2], R[2][0] * x + R[2][1] * y - R[2][2]];
  if (d[1] > -1e-3) return null;
  const k = -below / d[1];
  return k > 0 && k < 30 ? [d[0] * k, d[2] * k] : null;
}

// ---------------------------------------------------------------------------------------------------- the screen
/** Opens the camera view for the box `L` as the 3D view shows it (`look`: { mode, finish, paint }); `opts`: { title,
 * dims (its size, in words), len(m) (a length in the design's units) }. */
export function openBoxCamera(L, look = {}, opts = {}) {
  if (document.getElementById("bcam")) return;
  const len = opts.len || ((m) => `${(m / 0.0254).toFixed(1)} in`);
  const pf = { h: 0.9, k: 1, ...prefs() };
  const S = { R: tipped(-0.5), gyro: false, P: null, turn: 0, raf: 0, stream: null, session: null, closed: false, xr: false, placed: false, found: false };
  const mesh = meshOf(L, look.mode === "open" ? "open" : look.mode === "see" ? "see" : "solid", look.finish || "mdf", look.paint);
  const cx = (mesh.lo[0] + mesh.hi[0]) / 2, cz = (mesh.lo[2] + mesh.hi[2]) / 2;
  const centre = trans(-cx, -mesh.lo[1], -cz);

  // the pieces
  const root = h("div", "bcam"); root.id = "bcam";
  const video = h("video", "bc-video"); video.muted = true; video.playsInline = true; video.setAttribute("playsinline", ""); video.autoplay = true;
  const cv = h("canvas", "bc-gl");
  const aim = h("div", "bc-aim");
  const top = h("div", "bc-top");
  const close = h("button", "bc-x"); close.type = "button"; close.setAttribute("aria-label", "Close the camera"); close.append(icon("i-close"));
  const ttl = h("div", "bc-ttl"); ttl.append(h("b", "", opts.title || "Your box"), h("small", "", opts.dims || ""));
  top.append(close, ttl);
  const panel = h("div", "bc-panel");
  const hint = h("div", "bc-hint", "Opening the camera…");
  const row = h("div", "bc-row");
  const btn = (ico, text, cls = "") => { const b = h("button", "btn small " + cls); b.type = "button"; b.append(icon(ico), text); return b; };
  const placeB = btn("i-pin", "Place here", "bc-place"), turnB = btn("i-repeat", "Turn 90°", "bc-turn"), shotB = btn("i-image", "Photo", "bc-shot"), moveB = btn("i-pin", "Move it", "bc-move");
  row.append(placeB, moveB, turnB, shotB);
  const slide = (label, min, max, step, val, show) => {
    const w = h("label", "bc-sl"), top2 = h("span", "bc-sll"), v = h("b", "", show(val)), r = h("input"); r.type = "range"; r.min = min; r.max = max; r.step = step; r.value = val;
    top2.append(h("span", "", label), v); w.append(top2, r);
    r.addEventListener("input", () => (v.textContent = show(+r.value)));
    return { w, r, v };
  };
  const hi = slide("Phone height above where the box sits", 0.15, 2, 0.01, pf.h, (m) => len(m));
  const ki = slide("Size match", 0.7, 1.3, 0.01, pf.k, (k) => `${Math.round(k * 100)}%`);
  const tune = h("div", "bc-tune"); tune.append(hi.w, ki.w);
  const HOW = "Hold the phone at that height and turn it to look around: the box stays put. If something you know the size of looks off next to the box, nudge Size match.";
  const how = h("small", "bc-how", HOW);
  tune.append(how);
  panel.append(hint, row, tune);
  root.append(video, cv, aim, top, panel);
  document.body.append(root);
  document.documentElement.classList.add("bcam-on");
  moveB.hidden = true;

  const done = () => {
    if (S.closed) return; S.closed = true;
    cancelAnimationFrame(S.raf);
    window.removeEventListener("deviceorientation", onTurn);
    window.removeEventListener("keydown", onKey);
    if (S.stream) S.stream.getTracks().forEach((t) => t.stop());
    if (S.session) S.session.end().catch(() => {});
    root.remove(); document.documentElement.classList.remove("bcam-on");
  };
  const onKey = (e) => { if (e.key === "Escape") done(); };
  window.addEventListener("keydown", onKey);
  close.onclick = done;

  // ------------------------------------------------------------------ the box's place (on the floor, in metres)
  const faceMe = (x, z) => Math.atan2(-x, -z);           // (its front toward the camera, at the middle of the world)
  const model = (floorY) => mul4(trans(S.P[0], floorY, S.P[1]), mul4(rotY(S.P[2] + S.turn), centre));
  turnB.onclick = () => { S.turn += Math.PI / 2; };

  // ------------------------------------------------------------------ real AR
  if (arSupport() && navigator.xr) {
    let req;
    try { req = navigator.xr.requestSession("immersive-ar", { requiredFeatures: ["hit-test"], optionalFeatures: ["dom-overlay"], domOverlay: { root } }); }
    catch { req = Promise.reject(new Error("no AR")); }
    req.then(startXR, () => startCamera(false));
  } else startCamera(true);

  async function startXR(session) {
    if (S.closed) { session.end().catch(() => {}); return; }
    S.session = session; S.xr = true; root.classList.add("xr");
    session.addEventListener("end", () => { S.session = null; done(); });
    let gl = null;
    try { gl = cv.getContext("webgl", { xrCompatible: true, alpha: true, antialias: true }); if (gl && gl.makeXRCompatible) await gl.makeXRCompatible(); } catch {}
    const dr = gl && meshDrawer(gl);
    if (!dr) { toast("This phone can't draw the box in AR."); done(); return; }
    dr.upload(mesh);
    session.updateRenderState({ baseLayer: new XRWebGLLayer(session, gl) });
    const space = await session.requestReferenceSpace("local");
    const viewer = await session.requestReferenceSpace("viewer");
    const src = await session.requestHitTestSource({ space: viewer });
    shotB.hidden = true; tune.hidden = true; placeB.hidden = true;
    hint.textContent = "Point the phone at the floor (or the trunk floor) and move it slowly, so it can find it.";
    // (taps on the buttons aren't taps on the world)
    panel.addEventListener("beforexrselect", (e) => e.preventDefault());
    top.addEventListener("beforexrselect", (e) => e.preventDefault());
    session.addEventListener("select", () => { if (S.found && !S.placed) setPlaced(true); });
    moveB.onclick = () => setPlaced(false);
    let floorY = 0;
    const frame = (t, fr) => {
      if (S.closed) return;
      session.requestAnimationFrame(frame);
      const pose = fr.getViewerPose(space); if (!pose) return;
      const layer = session.renderState.baseLayer;
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!S.placed) {
        const hits = fr.getHitTestResults(src);
        if (hits.length) {
          const p = hits[0].getPose(space).transform.position, c = pose.transform.position;
          S.P = [p.x, p.z, Math.atan2(c.x - p.x, c.z - p.z)]; floorY = p.y;
          if (!S.found) { S.found = true; hint.textContent = "Tap to set it down there. Two fingers turn it."; }
        }
      }
      if (!S.P) return;
      const M = model(floorY);
      for (const v of pose.views) {
        const vp = layer.getViewport(v); gl.viewport(vp.x, vp.y, vp.width, vp.height);
        const mv = mul4(v.transform.inverse.matrix, M);
        dr.draw(mv, mul4(v.projectionMatrix, mv));
      }
    };
    session.requestAnimationFrame(frame);
  }
  function setPlaced(on) {
    S.placed = on; moveB.hidden = !on;
    hint.textContent = on ? "That's its real size. Walk around it; Move it to put it somewhere else." : "Point at where it should go, then tap to set it down.";
  }

  // ------------------------------------------------------------------ the camera, with the box over it
  async function startCamera(direct) {
    if (S.closed) return;
    // (an iPhone asks before it gives the motion sensor: only straight from the tap)
    if (direct && typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      DeviceOrientationEvent.requestPermission().then((r) => { if (r === "granted") window.addEventListener("deviceorientation", onTurn); }, () => {});
    } else window.addEventListener("deviceorientation", onTurn);
    moveB.hidden = true;
    try {
      S.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    } catch (e) {
      hint.textContent = e && e.name === "NotAllowedError" ? "The camera's turned off for this app. Allow it in your browser's settings, then try again." : "Couldn't open a camera on this device.";
      root.classList.add("nocam");
      return;
    }
    if (S.closed) { S.stream.getTracks().forEach((t) => t.stop()); return; }
    video.srcObject = S.stream; try { await video.play(); } catch {}
    let gl = null;
    try { gl = cv.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: true }); } catch {}
    const dr = gl && meshDrawer(gl);
    if (!dr) { hint.textContent = "This device can't draw the box in 3D."; return; }
    dr.upload(mesh);
    hint.textContent = "Aim the middle at where it should go and tap Place here. Drag it to move it, two fingers to turn it.";
    setTimeout(() => { if (!S.gyro && !S.closed) how.textContent = "No motion sensor here, so the camera's taken as tipped a little down. Drag the box to move it; set the height to match."; }, 1500);
    const sizes = () => {
      const r = root.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      const w = Math.max(1, Math.round(r.width * dpr)), hh = Math.max(1, Math.round(r.height * dpr));
      if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
      const vw = video.videoWidth || (r.height > r.width ? 1080 : 1920), vh = video.videoHeight || (r.height > r.width ? 1920 : 1080);
      return { w, h: hh, cw: r.width, ch: r.height, fov: fovFor(vw, vh, r.width, r.height, +ki.r.value) };
    };
    S.view = sizes;
    const draw = () => {
      S.raf = requestAnimationFrame(draw);
      const z = sizes();
      if (!S.P) { const at = floorHit(S.R, z.fov, z.cw, z.ch, z.cw / 2, z.ch / 2, +hi.r.value) || [0, -1.2]; S.P = [at[0], at[1], faceMe(at[0], at[1])]; }
      gl.viewport(0, 0, z.w, z.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const mv = mul4(viewOf(S.R), model(-hi.r.value));
      dr.draw(mv, mul4(persp(z.fov, z.w / z.h, 0.03, 60), mv));
    };
    draw();
    placeB.onclick = () => { const z = sizes(), at = floorHit(S.R, z.fov, z.cw, z.ch, z.cw / 2, z.ch / 2, +hi.r.value); if (!at) { toast("Aim a little lower, at the floor"); return; } S.P = [at[0], at[1], faceMe(at[0], at[1])]; S.turn = 0; };
    const keep = () => savePrefs({ h: +hi.r.value, k: +ki.r.value });
    hi.r.addEventListener("change", keep); ki.r.addEventListener("change", keep);
    shotB.onclick = () => photo().catch(() => toast("Couldn't take the picture"));
  }
  function onTurn(e) {
    if (e.beta == null || e.gamma == null) return;
    const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    S.R = camRotation(e.alpha || 0, e.beta, e.gamma, ang);
    if (!S.gyro) { S.gyro = true; S.P = null; how.textContent = HOW; }   // (the first reading: put the box where the camera's aiming)
  }

  // dragging it about, turning it with two fingers
  const pts = new Map(); let grab = null, twist = null;
  const angle = () => { const [a, b] = [...pts.values()]; return Math.atan2(b[1] - a[1], b[0] - a[0]); };
  root.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button, input, label, .bc-panel, .bc-top")) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1 && !S.xr && S.view && S.P) {
      const z = S.view(), r = root.getBoundingClientRect(), at = floorHit(S.R, z.fov, z.cw, z.ch, e.clientX - r.left, e.clientY - r.top, +hi.r.value);
      grab = at ? { at, P: [...S.P] } : null;
    }
    if (pts.size === 2) { grab = null; twist = { a: angle(), turn: S.turn }; }
  });
  root.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (twist && pts.size === 2) S.turn = twist.turn - (angle() - twist.a);
    else if (grab && S.view) {
      const z = S.view(), r = root.getBoundingClientRect(), at = floorHit(S.R, z.fov, z.cw, z.ch, e.clientX - r.left, e.clientY - r.top, +hi.r.value);
      if (at) S.P = [grab.P[0] + at[0] - grab.at[0], grab.P[1] + at[1] - grab.at[1], grab.P[2]];
    }
  });
  const lift = (e) => { pts.delete(e.pointerId); if (pts.size < 2) twist = null; if (!pts.size) grab = null; };
  root.addEventListener("pointerup", lift); root.addEventListener("pointercancel", lift);

  // a picture of it: the camera's picture with the box in it, and its size under it
  async function photo() {
    const r = root.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d");
    const vw = video.videoWidth, vh = video.videoHeight;
    if (vw && vh) { const s = Math.max(W / vw, H / vh), dw = vw * s, dh = vh * s; g.drawImage(video, (W - dw) / 2, (H - dh) / 2, dw, dh); }
    g.drawImage(cv, 0, 0, W, H);
    const bar = Math.round(86 * dpr);
    g.fillStyle = "rgba(10, 8, 30, 0.78)"; g.fillRect(0, H - bar, W, bar);
    g.fillStyle = "#fff"; g.textBaseline = "middle"; g.font = `700 ${Math.round(17 * dpr)}px Sora, Inter, system-ui, sans-serif`;
    g.fillText((opts.title || "My box").slice(0, 40), 16 * dpr, H - bar + bar * 0.36);
    g.fillStyle = "rgba(220, 215, 255, 0.9)"; g.font = `500 ${Math.round(13.5 * dpr)}px Inter, system-ui, sans-serif`;
    g.fillText(`${opts.dims || ""} · FifTeam Media`, 16 * dpr, H - bar + bar * 0.7);
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.9));
    if (!blob) throw new Error("no picture");
    const file = new File([blob], "my-box.jpg", { type: "image/jpeg" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: opts.title || "My box" }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "my-box.jpg"; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Picture saved");
  }
  return { close: done, state: S };
}
