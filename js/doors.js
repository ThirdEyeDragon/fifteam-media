// Doors & walls (in Box): custom door panels and stunt walls built from a wood sheet, speakers placed on them, and the
// distance test: the car with 2 or 4 doors open (or the wall in the back), and you walking back from it, hearing how
// loud it is at the power you pick.
//   A panel: its shape (a preset outline, or corners dragged where you want them), its size and rounded corners, the
// wood (its thickness and finish), and its speakers (dragged where they go; "Fill" lays out a number of one kind).
// Kept on the phone (KEY). The numbers come from doormath.js; the speakers from speakers.js.
import { $, toast, openSheet, closeSheet, soundOn, soundOff, fill } from "./ui.js";
import { KINDS, allSpeakers, speaker, specLine, nameOf, saveMySpeaker, deleteMySpeaker, sizeName } from "./speakers.js";
import { SHAPES, PRESETS, outline, shapeOf, problems, layout, freeSpot, totals, placeAll, levelAt, levelBehind, likeOf, fadesAt, BANDS } from "./doormath.js";

const KEY = "fifteam-panels", UI = "fifteam-doorwalls";
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const icon = (id) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", "#" + id); s.append(u); return s; };
const btn = (cls, text, fn, ic) => { const b = h("button", cls); b.type = "button"; if (ic) b.append(icon(ic)); if (text) b.append(text); if (fn) b.onclick = fn; return b; };
const FT = 3.28084;
const inch = (x) => { const w = Math.floor(x + 1e-6), f = Math.round((x - w) * 8); return (f === 8 ? `${w + 1}` : f ? `${w ? w + " " : ""}${[0, "1/8", "1/4", "3/8", "1/2", "5/8", "3/4", "7/8"][f]}` : `${w}`) + "″"; };
const ftText = (m) => { const f = m * FT; return f >= 2640 ? `${(f / 5280).toFixed(1)} mi` : f < 100 ? `${f.toFixed(f < 10 ? 1 : 0)} ft` : `${Math.round(f).toLocaleString("en-US")} ft`; };
const mText = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : m < 10 ? `${m.toFixed(1)} m` : `${Math.round(m).toLocaleString("en-US")} m`);
const wText = (w) => `${Math.round(w).toLocaleString("en-US")} W`;
export const FINISHES = [["mdf", "MDF"], ["birch", "Birch"], ["black", "Black carpet"], ["gray", "Gray carpet"], ["red", "Red carpet"]];
const WOOD = { mdf: ["#c49d6e", "#a8814f"], birch: ["#e2c99c", "#c7a670"], black: ["#202027", "#17171c"], gray: ["#4b4c55", "#3c3d45"], red: ["#6e1f2b", "#561722"] };
const THICK = [[0.5, "1/2″"], [0.625, "5/8″"], [0.75, "3/4″"], [1, "1″"]];

// ---------------------------------------------------------------------------------------------------- what's kept
const rid = () => Math.random().toString(36).slice(2, 10);
function seed() {
  const door = { id: rid(), kind: "door", name: "Door 1", shape: "front", w: 40, h: 22, r: 1.5, t: 0.75, finish: "mdf", items: [] };
  door.items = layout(door, speaker("prv-audio-6mr500-ndy-4"), 4).map((p) => ({ spk: "prv-audio-6mr500-ndy-4", ...p }));
  const tw = speaker("ds18-pro-tw1l");
  for (let i = 0; i < 2; i++) { const f = freeSpot(door, tw); if (f) door.items.push({ spk: tw.id, ...f }); }
  const wall = { id: rid(), kind: "wall", name: "Wall 1", shape: "hatch", w: 56, h: 36, r: 2, t: 0.75, finish: "black", items: [] };
  wall.items = layout(wall, speaker("ds18-pro-x6.4m".replace(".", "-")), 10).map((p) => ({ spk: "ds18-pro-x6-4m", ...p }));
  return [door, wall];
}
function load() {
  let panels = null, ui = {};
  try { panels = JSON.parse(localStorage.getItem(KEY) || "null"); } catch {}
  try { ui = JSON.parse(localStorage.getItem(UI) || "{}") || {}; } catch {}
  if (!Array.isArray(panels) || !panels.length) panels = seed();
  panels = panels.filter((p) => p && p.id && (p.kind === "door" || p.kind === "wall"));
  const first = (k) => (panels.find((p) => p.kind === k) || {}).id || null;
  const t = ui.test || {};
  return {
    panels, tab: ["door", "wall", "test"].includes(ui.tab) ? ui.tab : "door", sel: -1, corners: false,
    cur: { door: panels.some((p) => p.id === (ui.cur || {}).door) ? ui.cur.door : first("door"), wall: panels.some((p) => p.id === (ui.cur || {}).wall) ? ui.cur.wall : first("wall") },
    test: { mode: ["2", "4", "wall"].includes(t.mode) ? t.mode : "2", front: t.front || first("door"), rear: t.rear || first("door"), wall: t.wall || first("wall"), power: typeof t.power === "number" ? t.power : null, dist: +t.dist > 0 ? +t.dist : 3 },
  };
}
let D = null, root = null;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(D.panels)); localStorage.setItem(UI, JSON.stringify({ tab: D.tab, cur: D.cur, test: D.test })); } catch {}
}
const panelOf = (id) => D.panels.find((p) => p.id === id) || null;
const curPanel = () => panelOf(D.cur[D.tab]) || D.panels.find((p) => p.kind === D.tab) || null;

// ---------------------------------------------------------------------------------------------------- the screen
export function mountDoors(el) {
  root = el; D = load(); save();
  el.replaceChildren();
  const tabs = h("div", "seg dw-tabs"); tabs.id = "dw-tabs";
  for (const [k, t] of [["door", "Doors"], ["wall", "Stunt wall"], ["test", "Distance test"]]) { const b = btn(D.tab === k ? "on" : "", t, () => { if (D.tab === k) return; stopWalk(); stopHear(); D.tab = k; D.sel = -1; D.corners = false; save(); paint(); }); b.dataset.k = k; tabs.append(b); }
  const body = h("div", "dw-body"); body.id = "dw-body";
  el.append(tabs, body);
  paint();
  addEventListener("resize", () => { if (root && root.isConnected && !root.closest("[hidden]")) redraw(); });
}
export const doors = { get state() { return D; }, paint: () => paint(), levelAt, placeAll };
function paint() {
  if (!root) return;
  root.querySelectorAll("#dw-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.k === D.tab));
  const body = $("dw-body"); body.replaceChildren();
  if (D.tab === "test") paintTest(body); else paintEditor(body);
}
function redraw() { if (D.tab === "test") drawScene(); else drawPanel(); }

// ---------------------------------------------------------------------------------------------------- a door or wall
function paintEditor(body) {
  const kind = D.tab, p = curPanel();
  // which one: the saved ones of this kind, and a new one
  const bar = h("div", "dw-pick");
  const list = h("div", "dw-chips");
  for (const q of D.panels.filter((x) => x.kind === kind)) { const c = btn("chip" + (p && q.id === p.id ? " on" : ""), q.name, () => { D.cur[kind] = q.id; D.sel = -1; D.corners = false; save(); paint(); }); list.append(c); }
  list.append(btn("chip dw-new", kind === "door" ? "New door" : "New wall", () => newPanel(kind), "i-plus"));
  const more = btn("icon-btn dw-more", "", () => p && panelMenu(p), "i-more"); more.setAttribute("aria-label", "Rename, copy or delete");
  bar.append(list, more);
  body.append(bar);
  if (!p) return;

  // the panel, to scale
  const stage = h("div", "dw-stage");
  const cv = h("canvas", "dw-canvas"); cv.id = "dw-canvas";
  stage.append(cv);
  const selBar = h("div", "dw-selbar"); selBar.id = "dw-selbar";
  body.append(stage, selBar);
  hookPanel(cv);

  const acts = h("div", "dw-acts");
  acts.append(btn("btn primary", "Add speaker", () => pickSpeaker((s) => addOne(p, s)), "i-plus"), btn("btn", "Fill", () => fillSheet(p), "i-box"));
  body.append(acts);

  // shape and size
  const shape = h("div", "dw-sec");
  shape.append(h("div", "dw-h", "Shape"));
  const chips = h("div", "dw-chips wrap");
  for (const [k, t] of SHAPES[kind]) chips.append(btn("chip" + (p.shape === k ? " on" : ""), t, () => { p.shape = k; delete p.pts; D.corners = false; changed(); }));
  if (p.shape === "custom") chips.append(btn("chip on", "Custom"));
  shape.append(chips);
  const dims = h("div", "dw-grid3");
  dims.append(num("Width", "in", p.w, 8, 120, (v) => { scaleItems(p, v / p.w, 1); p.w = v; }), num("Height", "in", p.h, 6, 96, (v) => { scaleItems(p, 1, v / p.h); p.h = v; }), num("Corners", "in", p.r || 0, 0, 12, (v) => { p.r = v; }));
  shape.append(dims);
  const edit = h("label", "switch"); const et = h("span", "txt", "Move corners"); const ei = h("input"); ei.type = "checkbox"; ei.checked = D.corners; ei.id = "dw-corners";
  ei.onchange = () => { D.corners = ei.checked; D.sel = -1; drawPanel(); paintSel(); }; edit.append(et, ei);
  shape.append(edit);
  body.append(shape);

  // the wood
  const wood = h("div", "dw-sec");
  wood.append(h("div", "dw-h", "Wood"));
  const th = h("div", "seg dw-seg");
  for (const [v, t] of THICK) th.append(btn(Math.abs((p.t || 0.75) - v) < 1e-3 ? "on" : "", t, () => { p.t = v; changed(); }));
  const fin = h("div", "dw-chips wrap");
  for (const [k, t] of FINISHES) { const c = btn("chip dw-fin" + (p.finish === k ? " on" : ""), "", () => { p.finish = k; changed(); }); const sw = h("span", "dw-swatch"); sw.style.background = WOOD[k][0]; c.append(sw, t); fin.append(c); }
  wood.append(th, fin);
  body.append(wood);

  // the cut list
  const cut = h("div", "dw-sec dw-cut"); cut.id = "dw-cut";
  body.append(cut);
  paintCut();
  requestAnimationFrame(() => { drawPanel(); paintSel(); });
}
function num(label, unit, v, lo, hi, set) {
  const w = h("label", "dw-num");
  const top = h("span", "dw-numl"); top.append(h("span", "", label), h("small", "", unit));
  const i = h("input", "input"); i.type = "number"; i.inputMode = "decimal"; i.step = "0.25"; i.min = lo; i.max = hi; i.value = String(+(+v).toFixed(2));
  i.onchange = () => { const x = +i.value; if (!(x >= lo && x <= hi)) { i.value = String(+(+v).toFixed(2)); toast(`${label}: ${lo}–${hi} in`); return; } set(x); changed(); };
  w.append(top, i);
  return w;
}
function scaleItems(p, kx, ky) { for (const it of p.items) { it.x *= kx; it.y *= ky; } }
function changed() { save(); paint(); }
function newPanel(kind) {
  const n = D.panels.filter((x) => x.kind === kind).length + 1;
  const p = kind === "door" ? { id: rid(), kind, name: `Door ${n}`, shape: "front", w: 40, h: 22, r: 1.5, t: 0.75, finish: "mdf", items: [] } : { id: rid(), kind, name: `Wall ${n}`, shape: "rect", w: 56, h: 36, r: 2, t: 0.75, finish: "black", items: [] };
  D.panels.push(p); D.cur[kind] = p.id; D.sel = -1; changed();
}
function panelMenu(p) {
  openSheet((s) => {
    s.append(h("h3", "", p.name));
    const name = h("input", "input"); name.value = p.name; name.maxLength = 30; name.setAttribute("aria-label", "Name");
    const go = btn("btn primary block", "Save name", () => { const v = name.value.trim(); if (v) { p.name = v; closeSheet(); changed(); } });
    s.append(name, go,
      btn("menu-item", "Make a copy", () => { const q = JSON.parse(JSON.stringify(p)); q.id = rid(); q.name = `${p.name} copy`.slice(0, 30); D.panels.push(q); D.cur[p.kind] = q.id; closeSheet(); changed(); }, "i-plus"),
      btn("menu-item danger", "Delete", () => {
        if (D.panels.filter((x) => x.kind === p.kind).length < 2) { toast("Keep at least one"); return; }
        if (!confirm(`Delete ${p.name}?`)) return;
        D.panels = D.panels.filter((x) => x.id !== p.id); D.cur[p.kind] = (D.panels.find((x) => x.kind === p.kind) || {}).id; closeSheet(); changed();
      }, "i-trash"));
  });
}
function addOne(p, s) {
  const f = freeSpot(p, s);
  if (!f) { toast("No room left for that one"); return; }
  p.items.push({ spk: s.id, x: f.x, y: f.y }); D.sel = p.items.length - 1; changed();
}
function fillSheet(p) {
  const from = p.items[D.sel] || p.items[p.items.length - 1];
  let s = speaker(from ? from.spk : "typical-mid-6-5"), n = (() => { const c = p.items.filter((x) => x.spk === s.id).length; return c >= 2 ? c : p.kind === "door" ? 4 : 12; })(), replace = true;
  openSheet((sh) => {
    sh.classList.add("dw-fillp");
    sh.append(h("h3", "", "Fill"));
    const who = btn("dw-spkrow", "", () => pickSpeaker((x) => { s = x; paintWho(); }));
    const paintWho = () => { who.replaceChildren(spkThumb(s), (() => { const t = h("span", "dw-spkt"); t.append(h("b", "", nameOf(s)), h("small", "", specLine(s))); return t; })(), icon("i-next")); };
    paintWho();
    const cnt = h("div", "dw-count");
    const out = h("b", "dw-countn", String(n));
    cnt.append(btn("btn icon", "−", () => { n = Math.max(1, n - 1); out.textContent = n; }), out, btn("btn icon", "+", () => { n = Math.min(80, n + 1); out.textContent = n; }));
    const mode = h("div", "seg");
    for (const [k, t] of [[true, "Replace all"], [false, "Add to it"]]) mode.append(btn(replace === k ? "on" : "", t, (e) => { replace = k; mode.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.currentTarget)); }));
    const go = btn("btn primary block", "Fill", () => {
      let pts;
      if (replace) pts = layout(p, s, n);
      else { pts = []; const tmp = { ...p, items: p.items.slice() }; for (let i = 0; i < n; i++) { const f = freeSpot(tmp, s); if (!f) break; tmp.items.push({ spk: s.id, ...f }); pts.push(f); } }
      if (!pts.length) { toast("Nothing fits"); return; }
      p.items = (replace ? [] : p.items).concat(pts.map((q) => ({ spk: s.id, x: q.x, y: q.y })));
      D.sel = -1; closeSheet(); changed();
      const pr = problems(p);
      if (pr.out.size || pr.hit.size) toast("Too many for this size: the red ones don't fit", 3500);
      else if (!replace && pts.length < n) toast(`Room for ${pts.length}`);
    });
    sh.append(who, h("span", "label", "How many"), cnt, mode, go);
  });
}

// ---------------------------------------------------------------------------------------------------- the panel, drawn
const PV = { scale: 1, ox: 0, oy: 0, drag: null };
function drawPanel() {
  const cv = $("dw-canvas"), p = curPanel();
  if (!cv || !p) return;
  const dpr = Math.min(3, devicePixelRatio || 1), W = cv.parentElement.clientWidth || 340;
  const pad = 26, maxH = Math.min(460, innerHeight * 0.5);
  const scale = Math.min((W - pad * 2) / p.w, (maxH - pad * 2) / p.h);
  const H = Math.round(p.h * scale + pad * 2);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + "px";
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  PV.scale = scale; PV.ox = (W - p.w * scale) / 2; PV.oy = pad;
  const X = (x) => PV.ox + x * scale, Y = (y) => PV.oy + y * scale;
  const poly = shapeOf(p);
  // the sheet
  const path = new Path2D(); poly.forEach(([x, y], i) => (i ? path.lineTo(X(x), Y(y)) : path.moveTo(X(x), Y(y)))); path.closePath();
  g.save(); g.shadowColor = "rgba(0,0,0,0.45)"; g.shadowBlur = 18; g.shadowOffsetY = 6; g.fillStyle = WOOD[p.finish || "mdf"][0]; g.fill(path); g.restore();
  g.save(); g.clip(path); texture(g, p, X, Y, scale); g.restore();
  g.lineWidth = Math.max(1.5, (p.t || 0.75) * scale * 0.5); g.strokeStyle = "rgba(0,0,0,0.35)"; g.stroke(path);
  // its size
  g.fillStyle = "rgba(200,205,240,0.7)"; g.font = "600 11px Inter, system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(inch(p.w), X(p.w / 2), PV.oy - 13);
  g.save(); g.translate(PV.ox - 13, Y(p.h / 2)); g.rotate(-Math.PI / 2); g.fillText(inch(p.h), 0, 0); g.restore();
  // the speakers
  const pr = problems(p);
  p.items.forEach((it, i) => drawSpeaker(g, speaker(it.spk), X(it.x), Y(it.y), scale, i === D.sel, pr.out.has(i) || pr.hit.has(i)));
  // its corners, to drag
  if (D.corners) for (const [x, y] of outline(p)) { g.beginPath(); g.arc(X(x), Y(y), 9, 0, 7); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 3; g.strokeStyle = "#7a4dff"; g.stroke(); }
}
// (seeded, so the grain doesn't move each time it's drawn)
function rng(seedStr) { let s = 0; for (const c of seedStr) s = (s * 31 + c.charCodeAt(0)) >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function texture(g, p, X, Y, scale) {
  const r = rng(p.id), [, dark] = WOOD[p.finish || "mdf"];
  if (p.finish === "birch" || p.finish === "mdf") {
    // grain: long faint lines across (birch), or fine fibres (MDF)
    const lines = p.finish === "birch" ? 34 : 70;
    for (let i = 0; i < lines; i++) {
      const y = r() * p.h, amp = 0.4 + r() * 1.2, ph = r() * 6;
      g.beginPath();
      for (let x = -1; x <= p.w + 1; x += 1) { const yy = y + Math.sin(x / (6 + r() * 2) + ph) * amp * (p.finish === "birch" ? 1 : 0.2); x < 0 ? g.moveTo(X(x), Y(yy)) : g.lineTo(X(x), Y(yy)); }
      g.strokeStyle = p.finish === "birch" ? `rgba(120,80,30,${0.08 + r() * 0.12})` : `rgba(90,60,25,${0.04 + r() * 0.06})`; g.lineWidth = p.finish === "birch" ? 1 + r() * 1.5 : 0.7; g.stroke();
    }
  } else {
    // carpet: a fine speckle
    const n = Math.min(4000, Math.round(p.w * p.h * 1.2));
    for (let i = 0; i < n; i++) { g.fillStyle = r() > 0.5 ? "rgba(255,255,255,0.05)" : dark; g.fillRect(X(r() * p.w), Y(r() * p.h), 1.2, 1.2); }
  }
  // a soft light from the top left
  const lg = g.createLinearGradient(X(0), Y(0), X(p.w), Y(p.h)); lg.addColorStop(0, "rgba(255,255,255,0.10)"); lg.addColorStop(1, "rgba(0,0,0,0.18)");
  g.fillStyle = lg; g.fillRect(X(0), Y(0), p.w * scale, p.h * scale);
}
/** A speaker, from the front, to scale: its frame, surround, cone and cap (a tweeter's dome, bullet or horn). */
function drawSpeaker(g, s, cx, cy, k, sel, bad) {
  const ring = (rx, ry, fill) => { g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); };
  const isTw = s.kind === "tweeter" || s.kind === "horn";
  let cxW = cx;
  if (s.kind === "comp") cxW = cx - 1.4 * k;           // (the woofer left, its tweeter right)
  const wrx = ((s.kind === "comp" ? s.w - 2.8 : s.w) / 2) * k, wry = (s.h / 2) * k;
  g.save();
  if (sel || bad) { g.beginPath(); g.ellipse(cx, cy, (s.w / 2) * k + 5, wry + 5, 0, 0, Math.PI * 2); g.lineWidth = 3; g.strokeStyle = bad ? "#ff5f7a" : (() => { const gr = g.createLinearGradient(cx - wrx, cy - wry, cx + wrx, cy + wry); gr.addColorStop(0, "#2f78ff"); gr.addColorStop(1, "#bb4dff"); return gr; })(); g.stroke(); }
  g.shadowColor = "rgba(0,0,0,0.5)"; g.shadowBlur = 6; g.shadowOffsetY = 2;
  if (s.tw === "horn") {
    // a horn: its mouth, flaring to the driver's throat
    const r0 = wrx, rr = r0 * 0.28;
    g.beginPath(); g.roundRect ? g.roundRect(cx - r0, cy - r0, r0 * 2, r0 * 2, r0 * 0.35) : g.rect(cx - r0, cy - r0, r0 * 2, r0 * 2); g.fillStyle = "#1a1a20"; g.fill();
    g.shadowColor = "transparent";
    const hg = g.createRadialGradient(cx, cy, rr * 0.5, cx, cy, r0); hg.addColorStop(0, "#050507"); hg.addColorStop(1, "#34343e"); g.beginPath(); g.ellipse(cx, cy, r0 * 0.86, r0 * 0.86, 0, 0, 7); g.fillStyle = hg; g.fill();
    ring(rr, rr, "#0a0a0c");
    g.restore(); return;
  }
  if (isTw) {
    const r0 = wrx;
    ring(r0, r0, "#17171c"); g.shadowColor = "transparent";
    ring(r0 * 0.78, r0 * 0.78, "#2b2b33");
    if (s.tw === "dome") { const dg = g.createRadialGradient(cx - r0 * 0.2, cy - r0 * 0.25, 1, cx, cy, r0 * 0.6); dg.addColorStop(0, "#9a9aa8"); dg.addColorStop(1, "#1d1d24"); ring(r0 * 0.55, r0 * 0.55, dg); }
    else {
      const bg = g.createRadialGradient(cx, cy, 1, cx, cy, r0 * 0.7); bg.addColorStop(0, "#0d0d10"); bg.addColorStop(1, "#3a3a44"); ring(r0 * 0.66, r0 * 0.66, bg);
      const pg = g.createRadialGradient(cx - r0 * 0.12, cy - r0 * 0.15, 1, cx, cy, r0 * 0.3); pg.addColorStop(0, "#f4f4f8"); pg.addColorStop(1, "#6d6d7a"); ring(r0 * 0.26, r0 * 0.26, pg);
    }
    g.restore(); return;
  }
  // a woofer: frame, bolt holes, surround, cone, cap
  const wx = cxW, sx = wrx / Math.max(1e-6, (s.w / 2) * k);
  g.beginPath(); g.ellipse(wx, cy, wrx, wry, 0, 0, Math.PI * 2); g.fillStyle = "#16161b"; g.fill();
  g.shadowColor = "transparent";
  const holes = s.oval ? 4 : 6;
  for (let i = 0; i < holes; i++) { const a = (i / holes) * Math.PI * 2 + Math.PI / holes; g.beginPath(); g.arc(wx + Math.cos(a) * wrx * 0.9, cy + Math.sin(a) * wry * 0.9, Math.max(1, 0.12 * k), 0, 7); g.fillStyle = "#56565f"; g.fill(); }
  g.beginPath(); g.ellipse(wx, cy, wrx * 0.83, wry * 0.83, 0, 0, Math.PI * 2); g.fillStyle = "#26262e"; g.fill();
  const cg = g.createRadialGradient(wx - wrx * 0.15, cy - wry * 0.2, 2, wx, cy, Math.max(wrx, wry) * 0.75);
  const pro = s.kind === "mid" || s.kind === "midbass";
  cg.addColorStop(0, pro ? "#4a4a52" : "#3a3a42"); cg.addColorStop(1, "#0f0f13");
  g.beginPath(); g.ellipse(wx, cy, wrx * 0.72, wry * 0.72, 0, 0, Math.PI * 2); g.fillStyle = cg; g.fill();
  if (s.kind === "coax2" || s.kind === "coax3") {
    // (its tweeter on a bridge across the middle)
    g.strokeStyle = "#5c5c68"; g.lineWidth = Math.max(1.5, 0.25 * k); g.beginPath(); g.moveTo(wx - wrx * 0.55, cy); g.lineTo(wx + wrx * 0.55, cy); g.stroke();
    const tr = Math.min(wrx, wry) * (s.kind === "coax3" ? 0.22 : 0.26), tg = g.createRadialGradient(wx - tr * 0.3, cy - tr * 0.3, 1, wx, cy, tr); tg.addColorStop(0, "#d9d9e3"); tg.addColorStop(1, "#4a4a55");
    g.beginPath(); g.arc(wx, cy, tr, 0, 7); g.fillStyle = tg; g.fill();
    if (s.kind === "coax3") { g.beginPath(); g.arc(wx + wrx * 0.42, cy - wry * 0.3, tr * 0.5, 0, 7); g.fillStyle = "#8d8d9a"; g.fill(); }
  } else {
    const cr = Math.min(wrx, wry) * 0.28, dg = g.createRadialGradient(wx - cr * 0.35, cy - cr * 0.4, 1, wx, cy, cr); dg.addColorStop(0, "#55555f"); dg.addColorStop(1, "#121216");
    g.beginPath(); g.arc(wx, cy, cr, 0, 7); g.fillStyle = dg; g.fill();
  }
  if (s.kind === "comp") { const tx = cx + ((s.w / 2) * k) - 1.25 * k, r0 = 1.05 * k; ring(0, 0, "transparent"); g.beginPath(); g.arc(tx, cy, r0, 0, 7); g.fillStyle = "#17171c"; g.fill(); const dg = g.createRadialGradient(tx - r0 * 0.2, cy - r0 * 0.25, 1, tx, cy, r0 * 0.7); dg.addColorStop(0, "#9a9aa8"); dg.addColorStop(1, "#1d1d24"); g.beginPath(); g.arc(tx, cy, r0 * 0.6, 0, 7); g.fillStyle = dg; g.fill(); }
  void sx;
  g.restore();
}
function hookPanel(cv) {
  const at = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left - PV.ox) / PV.scale, (e.clientY - r.top - PV.oy) / PV.scale]; };
  cv.onpointerdown = (e) => {
    const p = curPanel(); if (!p) return;
    const [x, y] = at(e);
    if (D.corners) {
      const pts = outline(p), i = pts.findIndex(([px, py]) => Math.hypot(px - x, py - y) * PV.scale < 22);
      if (i >= 0) { if (p.shape !== "custom") { p.pts = (PRESETS[p.shape] || PRESETS.rect).map((q) => q.slice()); p.shape = "custom"; } PV.drag = { corner: i }; cv.setPointerCapture(e.pointerId); }
      return;
    }
    // the top-most speaker under the finger
    let hit = -1;
    p.items.forEach((it, i) => { const s = speaker(it.spk), dx = (x - it.x) / (s.w / 2 + 0.4), dy = (y - it.y) / (s.h / 2 + 0.4); if (dx * dx + dy * dy <= 1) hit = i; });
    D.sel = hit;
    if (hit >= 0) { PV.drag = { i: hit, dx: x - p.items[hit].x, dy: y - p.items[hit].y, moved: false }; cv.setPointerCapture(e.pointerId); }
    drawPanel(); paintSel();
  };
  cv.onpointermove = (e) => {
    const p = curPanel(); if (!p || !PV.drag) return;
    const [x, y] = at(e);
    if (PV.drag.corner != null) {
      p.pts[PV.drag.corner] = [Math.max(0, Math.min(1, x / p.w)), Math.max(0, Math.min(1, y / p.h))];
      drawPanel(); return;
    }
    const it = p.items[PV.drag.i], s = speaker(it.spk), snap = (v) => Math.round(v * 4) / 4;
    it.x = snap(Math.max(s.w / 2, Math.min(p.w - s.w / 2, x - PV.drag.dx))); it.y = snap(Math.max(s.h / 2, Math.min(p.h - s.h / 2, y - PV.drag.dy)));
    PV.drag.moved = true; drawPanel();
  };
  const end = () => { if (PV.drag) { PV.drag = null; save(); paintCut(); paintSel(); if (D.corners) paint(); } };
  cv.onpointerup = end; cv.onpointercancel = end;
  cv.style.touchAction = "none";
}
function paintSel() {
  const bar = $("dw-selbar"), p = curPanel();
  if (!bar || !p) return;
  bar.replaceChildren();
  const it = p.items[D.sel];
  if (D.corners) { bar.append(h("span", "dw-hint", "Drag the corners")); return; }
  if (!it) { const t = totals(p); bar.append(h("span", "dw-sum", t.n ? `${t.n} speaker${t.n === 1 ? "" : "s"} · ${wText(t.rms)} rated` : "No speakers yet")); return; }
  const s = speaker(it.spk);
  const info = h("span", "dw-spkt"); info.append(h("b", "", nameOf(s)), h("small", "", specLine(s)));
  bar.append(info,
    btn("icon-btn", "", () => pickSpeaker((x) => { it.spk = x.id; changed(); }), "i-list"),
    btn("icon-btn", "", () => { const f = freeSpot(p, s); if (!f) { toast("No room left for another"); return; } p.items.push({ spk: s.id, ...f }); D.sel = p.items.length - 1; changed(); }, "i-plus"),
    btn("icon-btn", "", () => { p.items.splice(D.sel, 1); D.sel = -1; changed(); }, "i-trash"));
  const [sw, cp, rm] = bar.querySelectorAll(".icon-btn");
  sw.setAttribute("aria-label", "Swap"); cp.setAttribute("aria-label", "Copy"); rm.setAttribute("aria-label", "Remove");
}
function paintCut() {
  const el = $("dw-cut"), p = curPanel();
  if (!el || !p) return;
  el.replaceChildren(h("div", "dw-h", "Cut list"));
  const t = totals(p), pr = problems(p);
  const rows = h("div", "dw-rows");
  const row = (a, b) => { const r = h("div", "dw-row"); r.append(h("span", "", a), h("b", "", b)); rows.append(r); };
  row("Sheet", `${inch(p.w)} × ${inch(p.h)} · ${(THICK.find(([v]) => Math.abs(v - (p.t || 0.75)) < 1e-3) || [0, "3/4″"])[1]} ${p.finish === "birch" ? "birch" : "MDF"}`);
  if (!["mdf", "birch"].includes(p.finish)) row("Cover", FINISHES.find(([k]) => k === p.finish)[1]);
  for (const x of t.holes) row(`${x.n} hole${x.n === 1 ? "" : "s"}`, x.oval ? x.k.split("x").map(Number).map(inch).join(" × ") : inch(+x.k));
  row("Rated power", wText(t.rms));
  el.append(rows);
  if (pr.out.size) el.append(h("p", "dw-warn", `${pr.out.size} off the edge`));
  if (pr.hit.size) el.append(h("p", "dw-warn", `${pr.hit.size} overlapping`));
}

// ---------------------------------------------------------------------------------------------------- picking a speaker
const FILTERS = [["all", "All"], ["6.5", "6.5″"], ["8", "8″"], ["6x9", "6x9"], ["coax2", "2-way"], ["coax3", "3-way"], ["comp", "Component"], ["mid", "Midrange"], ["midbass", "Midbass"], ["tweeter", "Tweeters"], ["horn", "Horns"], ["small", "3–5.25″"], ["10", "10″"], ["mine", "Yours"]];
function pickSpeaker(done) {
  let f = "all", q = "";
  openSheet((p) => {
    p.classList.add("dw-picker");
    p.append(h("h3", "", "Speakers"));
    const sw = h("div", "search"); sw.append(icon("i-search"));
    const inp = h("input", "input"); inp.type = "search"; inp.placeholder = "Search"; inp.setAttribute("aria-label", "Search speakers");
    sw.append(inp);
    const chips = h("div", "dw-chips dw-filters");
    const list = h("div", "dw-list");
    const paintList = () => {
      const ql = q.toLowerCase();
      const all = allSpeakers().filter((s) => {
        if (f === "mine" && !s.id.startsWith("mine-")) return false;
        if (["6.5", "8", "6x9", "10"].includes(f) && s.size !== f) return false;
        if (f === "small" && !["3", "4", "5.25"].includes(s.size)) return false;
        if (KINDS[f] && s.kind !== f) return false;
        return !ql || `${s.brand} ${s.model} ${KINDS[s.kind].name} ${sizeName(s.size)}`.toLowerCase().includes(ql);
      });
      list.replaceChildren();
      for (const s of all.slice(0, 400)) {
        const r = btn("dw-spkrow", "", () => { closeSheet(); done(s); });
        const t = h("span", "dw-spkt"); t.append(h("b", "", nameOf(s)), h("small", "", specLine(s)));
        r.append(spkThumb(s), t);
        if (s.id.startsWith("mine-")) { const x = btn("icon-btn dw-del", "", (e) => { e.stopPropagation(); if (confirm(`Delete ${nameOf(s)}?`)) { deleteMySpeaker(s.id); paintList(); } }, "i-trash"); x.setAttribute("aria-label", "Delete"); r.append(x); }
        list.append(r);
      }
      if (!all.length) list.append(h("p", "status", "No matches"));
    };
    for (const [k, t] of FILTERS) { const c = btn("chip" + (k === f ? " on" : ""), t, () => { f = k; chips.querySelectorAll(".chip").forEach((x) => x.classList.toggle("on", x === c)); paintList(); }); chips.append(c); }
    inp.oninput = () => { q = inp.value.trim(); paintList(); };
    p.append(sw, chips, list, btn("btn block dw-own", "Add your own", () => ownSpeaker(done), "i-plus"));
    paintList();
  });
}
function spkThumb(s) {
  const c = h("canvas", "dw-thumb"), dpr = Math.min(3, devicePixelRatio || 1), S = 40;
  c.width = S * dpr; c.height = S * dpr;
  const g = c.getContext("2d"); g.scale(dpr, dpr);
  const k = (S - 6) / Math.max(s.w, s.h);
  drawSpeaker(g, s, S / 2, S / 2, k, false, false);
  return c;
}
function ownSpeaker(done) {
  openSheet((p) => {
    p.append(h("h3", "", "Your speaker"));
    const name = h("input", "input"); name.placeholder = "Make and model"; name.maxLength = 40; name.setAttribute("aria-label", "Make and model");
    const sel = (opts, v) => { const s = h("select", "input"); for (const [k, t] of opts) { const o = h("option", "", t); o.value = k; s.append(o); } s.value = v; return s; };
    const kind = sel(Object.entries(KINDS).map(([k, x]) => [k, x.name]), "mid");
    const size = sel([["3", "3″"], ["4", "4″"], ["5.25", "5.25″"], ["6.5", "6.5″"], ["6x9", "6x9"], ["8", "8″"], ["10", "10″"], ["1", "1″ tweeter"], ["1.5", "1.5″ tweeter"]], "6.5");
    const tw = sel([["dome", "Dome"], ["bullet", "Bullet"], ["super", "Super tweeter"]], "bullet");
    const n = (ph, v) => { const i = h("input", "input"); i.type = "number"; i.inputMode = "decimal"; i.placeholder = ph; i.value = v; i.setAttribute("aria-label", ph); return i; };
    const rms = n("RMS (W)", "150"), sens = n("Sensitivity (dB)", "95"), ohms = n("Ohms", "4");
    const twRow = h("label", "dw-lab"); twRow.append(h("span", "label", "Tweeter type"), tw);
    const sync = () => { twRow.hidden = kind.value !== "tweeter"; };
    kind.onchange = sync; sync();
    const lab = (t, el) => { const w = h("label", "dw-lab"); w.append(h("span", "label", t), el); return w; };
    const grid = h("div", "dw-grid3"); grid.append(lab("RMS", rms), lab("Sensitivity", sens), lab("Ohms", ohms));
    const go = btn("btn primary block", "Save", () => {
      const r = +rms.value, se = +sens.value, o = +ohms.value;
      if (!name.value.trim()) { toast("Name it"); return; }
      if (!(r > 0 && r <= 5000) || !(se >= 70 && se <= 125) || !(o > 0 && o <= 16)) { toast("Check the numbers"); return; }
      const isTw = kind.value === "tweeter" || kind.value === "horn";
      const id = saveMySpeaker({ brand: "Mine", model: name.value.trim(), kind: kind.value, size: isTw ? (size.value === "1.5" ? "1.5" : "1") : ["1", "1.5"].includes(size.value) ? "6.5" : size.value, rms: r, sens: se, ohms: o, tw: kind.value === "horn" ? "horn" : kind.value === "tweeter" ? tw.value : "" });
      closeSheet(); done(speaker(id));
    });
    p.append(name, lab("Kind", kind), lab("Size", size), twRow, grid, go);
  });
}

// ---------------------------------------------------------------------------------------------------- the distance test
const T = { src: [], ref: null, heat: null, heatKey: "", walk: 0, raf: 0, last: 0, held: 0, hear: null };
const doorsOf = () => D.panels.filter((p) => p.kind === "door"), wallsOf = () => D.panels.filter((p) => p.kind === "wall");
function cfg() { const t = D.test; return { mode: t.mode, front: panelOf(t.front) || doorsOf()[0], rear: panelOf(t.rear) || doorsOf()[0], wall: panelOf(t.wall) || wallsOf()[0], power: t.power }; }
function rated() { return T.src.reduce((a, o) => a + o.s.rms, 0); }
function paintTest(body) {
  const t = D.test;
  const mode = h("div", "seg dw-mode"); mode.id = "dw-mode";
  for (const [k, l] of [["2", "2 doors"], ["4", "4 doors"], ["wall", "Stunt wall"]]) { const b = btn(t.mode === k ? "on" : "", l, () => { t.mode = k; save(); paint(); }); b.dataset.k = k; mode.append(b); }
  body.append(mode);
  // which ones
  const pick = h("div", "dw-rows dw-which");
  const select = (label, list, id, set) => {
    const r = h("label", "dw-row dw-selrow"); const s = h("select", "dw-select");
    for (const p of list) { const o = h("option", "", p.name); o.value = p.id; s.append(o); }
    s.value = id && list.some((p) => p.id === id) ? id : (list[0] || {}).id || "";
    s.onchange = () => { set(s.value); save(); rebuild(); };
    r.append(h("span", "", label), s); pick.append(r);
  };
  if (t.mode === "wall") select("Wall", wallsOf(), t.wall, (v) => (t.wall = v));
  else { select(t.mode === "4" ? "Front doors" : "Doors", doorsOf(), t.front, (v) => (t.front = v)); if (t.mode === "4") select("Rear doors", doorsOf(), t.rear, (v) => (t.rear = v)); }
  body.append(pick);

  // the readout and the scene
  const stage = h("div", "dw-test");
  const top = h("div", "dw-read");
  const big = h("div", "dw-db"); big.id = "dw-db";
  const like = h("div", "dw-like"); like.id = "dw-like";
  const where = h("div", "dw-where"); where.id = "dw-where";
  top.append(big, like, where);
  const cv = h("canvas", "dw-scene"); cv.id = "dw-scene";
  const bands = h("div", "dw-bands"); bands.id = "dw-bands";
  stage.append(cv, bands);
  body.append(top, stage);
  hookScene(cv);

  // walking
  const walk = h("div", "dw-walk");
  const closer = btn("btn dw-step", "Closer", null, "i-prev"), back = btn("btn primary dw-step", "Walk back", null, "i-next");
  holdToWalk(closer, -1); holdToWalk(back, 1);
  walk.append(closer, back);
  const dist = h("input", "dw-range"); dist.type = "range"; dist.min = "0"; dist.max = "1000"; dist.step = "1"; dist.id = "dw-dist"; dist.setAttribute("aria-label", "Distance");
  dist.oninput = () => { t.dist = fromSlider(+dist.value); update(); };
  dist.onchange = () => save();
  body.append(walk, dist);

  // power
  const pw = h("div", "dw-sec");
  const ph = h("div", "dw-powh"); const pv = h("b", "dw-powv"); pv.id = "dw-powv";
  const rb = btn("chip" + (t.power == null ? " on" : ""), "Rated", () => { t.power = null; save(); rebuild(); }); rb.id = "dw-rated";
  ph.append(h("span", "dw-h", "Amp power"), pv, rb);
  const pr = h("input", "dw-range"); pr.type = "range"; pr.min = "0"; pr.max = "1000"; pr.step = "1"; pr.id = "dw-power"; pr.setAttribute("aria-label", "Amp power");
  pr.oninput = () => { t.power = Math.round(fromPower(+pr.value)); rb.classList.remove("on"); rebuild(true); };
  pr.onchange = () => save();
  const pnote = h("p", "dw-note"); pnote.id = "dw-pnote";
  pw.append(ph, pr, pnote);
  body.append(pw);

  const hear = btn("btn block dw-hear", "Hear it", () => (T.hear ? stopHear() : startHear()), "i-play"); hear.id = "dw-hear";
  const fade = h("p", "dw-note dw-fade"); fade.id = "dw-fade";
  body.append(hear, fade);
  requestAnimationFrame(() => rebuild());
}
// (the distance slider: 1 ft to 1,000 ft, finer up close)
const MIN_M = 0.3, MAX_M = 305;
const fromSlider = (v) => MIN_M * Math.pow(MAX_M / MIN_M, v / 1000);
const toSlider = (m) => Math.round((1000 * Math.log(m / MIN_M)) / Math.log(MAX_M / MIN_M));
const powMax = () => Math.max(2000, Math.ceil((rated() * 3) / 1000) * 1000);
const fromPower = (v) => 10 * Math.pow(powMax() / 10, v / 1000);
const toPower = (w) => Math.round((1000 * Math.log(Math.max(10, w) / 10)) / Math.log(powMax() / 10));
function rebuild(keepHeat) {
  if (!$("dw-scene")) return;
  const A = placeAll(cfg());
  T.src = A.src; T.scene = A;
  T.ref = T.src.length ? levelBehind(T.src, 1) : null;
  if (!keepHeat) T.heatKey = "";
  else T.heatKey = "";
  const t = D.test, pv = $("dw-powv"), pr = $("dw-power"), pn = $("dw-pnote");
  const total = t.power == null ? rated() : t.power;
  if (pv) pv.textContent = wText(total);
  if (pr) { if (document.activeElement !== pr) pr.value = String(toPower(total)); fill(pr); }
  if (pn) {
    const over = t.power != null && t.power > rated() * 1.05;
    pn.textContent = !T.src.length ? "No speakers on it yet" : over ? `Over the ${wText(rated())} they're rated for` : `${T.src.length} speaker${T.src.length === 1 ? "" : "s"} · ${wText(rated())} rated`;
    pn.classList.toggle("dw-warn", over);
  }
  const fd = $("dw-fade");
  if (fd) { const m = T.src.length ? fadesAt(T.src) : null; fd.textContent = !T.src.length ? "" : m == null ? "Over traffic noise past 3 miles" : `Lost in traffic noise at ${ftText(m)} · ${mText(m)}`; }
  update();
}
function update() {
  const t = D.test, m = t.dist;
  const sl = $("dw-dist"); if (sl) { if (document.activeElement !== sl) sl.value = String(toSlider(m)); fill(sl); }
  const L = T.src.length ? levelBehind(T.src, m) : { db: 0, bands: [0, 0, 0] };
  const db = $("dw-db");
  if (db) { db.replaceChildren(h("span", "dw-dbn", T.src.length ? L.db.toFixed(1) : "–"), h("span", "dw-dbu", "dB")); db.classList.toggle("hot", L.db >= 120); }
  const lk = $("dw-like"); if (lk) lk.textContent = T.src.length ? likeOf(L.db) : "";
  const wh = $("dw-where"); if (wh) wh.textContent = `${ftText(m)} behind the car · ${mText(m)}`;
  const bd = $("dw-bands");
  if (bd) {
    bd.replaceChildren();
    BANDS.forEach((name, i) => {
      const v = L.bands[i], r = h("div", "dw-band");
      const bar = h("span", "dw-bar"), fill = h("i", ""); fill.style.width = `${Math.max(0, Math.min(100, ((v - 50) / 90) * 100))}%`; bar.append(fill);
      r.append(h("span", "dw-bandn", name), bar, h("b", "", isFinite(v) && T.src.length ? v.toFixed(0) : "–"));
      bd.append(r);
    });
  }
  drawScene();
  hearUpdate(L);
}

// the scene: from above, the car at the top (its front up), you below it
const SV = { k: 1, ox: 0, oy: 0, z0: 0 };
const HEAT = [[0, [10, 12, 42]], [0.25, [47, 120, 255]], [0.5, [122, 77, 255]], [0.72, [187, 77, 255]], [0.88, [255, 79, 135]], [1, [255, 196, 120]]];
function heatColor(v) {
  const x = Math.max(0, Math.min(1, v));
  for (let i = 1; i < HEAT.length; i++) if (x <= HEAT[i][0]) { const [a, ca] = HEAT[i - 1], [b, cb] = HEAT[i], f = (x - a) / (b - a); return ca.map((c, j) => c + (cb[j] - c) * f); }
  return HEAT[HEAT.length - 1][1];
}
// (the colour scale follows the system: its top a little over what it makes at 1 m, 60 dB below that the bottom)
const scaleOf = () => { const hi = T.ref ? Math.ceil((T.ref.db + 2) / 5) * 5 : 130; return [hi - 60, hi]; };
function drawScene() {
  const cv = $("dw-scene"); if (!cv) return;
  const dpr = Math.min(3, devicePixelRatio || 1), W = cv.parentElement.clientWidth || 340, H = Math.round(Math.min(440, Math.max(300, W * 1.05)));
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + "px"; T.heatKey = ""; }
  const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const m = D.test.dist;
  // what's in view: from just past the car's front to just past you (zoomed in steps, so the heat isn't redrawn every step)
  const span = Math.max(9, Math.pow(1.25, Math.ceil(Math.log((m + 6.5) * 1.12) / Math.log(1.25))));
  const zTop = -5.4, zBot = zTop + span, k = (H - 28) / span;
  SV.k = k; SV.ox = W / 2; SV.oy = 14 - zTop * k;
  const X = (x) => SV.ox + x * k, Z = (z) => SV.oy + z * k;
  // the heat
  const [DB_LO, DB_HI] = scaleOf();
  const key = `${DB_HI}|${span.toFixed(2)}|${W}|${H}|${D.test.mode}|${D.test.power}|${T.src.length}|${T.src.map((o) => o.s.id + o.pos.join()).join().length}`;
  if (T.heatKey !== key) {
    T.heatKey = key;
    const cols = 54, rows = Math.round((cols * H) / W), img = new ImageData(cols, rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = ((c + 0.5) / cols) * W, y = ((r + 0.5) / rows) * H;
      const wx = (x - SV.ox) / k, wz = (y - SV.oy) / k;
      const v = T.src.length ? levelAt(T.src, wx, wz).db : DB_LO;
      const col = heatColor((v - DB_LO) / (DB_HI - DB_LO)), o = (r * cols + c) * 4;
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
    }
    const off = document.createElement("canvas"); off.width = cols; off.height = rows; off.getContext("2d").putImageData(img, 0, 0);
    T.heat = off;
  }
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  g.drawImage(T.heat, 0, 0, W, H);
  g.fillStyle = "rgba(7,8,24,0.18)"; g.fillRect(0, 0, W, H);
  // rings every power of ten feet (a sense of how far)
  g.strokeStyle = "rgba(255,255,255,0.10)"; g.lineWidth = 1; g.font = "600 10px Inter, system-ui, sans-serif"; g.fillStyle = "rgba(255,255,255,0.55)"; g.textAlign = "left";
  for (const ft of [10, 25, 50, 100, 250, 500, 1000]) { const zz = ft / FT; if (zz > span - 6) break; g.beginPath(); g.moveTo(0, Z(zz)); g.lineTo(W, Z(zz)); g.stroke(); g.fillText(`${ft} ft`, 8, Z(zz) - 4); }
  // the car
  const A = T.scene || { car: { half: 0.93, len: 4.7 }, doors: [] }, car = A.car;
  g.save();
  const cw = car.half * 2 * k, cl = car.len * k, cx = X(-car.half), cz = Z(-car.len);
  g.beginPath(); g.roundRect ? g.roundRect(cx, cz, cw, cl, Math.min(cw, cl) * 0.22) : g.rect(cx, cz, cw, cl);
  g.fillStyle = "#0c0d1c"; g.fill(); g.lineWidth = 1.5; g.strokeStyle = "rgba(255,255,255,0.35)"; g.stroke();
  // (its glass)
  g.fillStyle = "rgba(120,140,255,0.16)";
  g.fillRect(cx + cw * 0.14, cz + cl * 0.2, cw * 0.72, cl * 0.14); g.fillRect(cx + cw * 0.14, cz + cl * 0.72, cw * 0.72, cl * 0.1);
  g.restore();
  // the doors, open, with their speakers
  for (const d of A.doors || []) {
    const x0 = X(d.hinge[0]), z0 = Z(d.hinge[2]), x1 = X(d.hinge[0] + d.d[0] * d.len), z1 = Z(d.hinge[2] + d.d[2] * d.len);
    g.lineCap = "round"; g.lineWidth = Math.max(3, 0.09 * k); g.strokeStyle = WOOD[d.p.finish || "mdf"][0]; g.beginPath(); g.moveTo(x0, z0); g.lineTo(x1, z1); g.stroke();
  }
  if (A.wall) { const w = A.wall.w * 0.0254; g.lineCap = "round"; g.lineWidth = Math.max(3, 0.09 * k); g.strokeStyle = WOOD[A.wall.finish || "black"][0] === "#202027" ? "#55556a" : WOOD[A.wall.finish][0]; g.beginPath(); g.moveTo(X(-w / 2), Z(car.wallZ)); g.lineTo(X(w / 2), Z(car.wallZ)); g.stroke(); }
  for (const o of T.src) { g.beginPath(); g.arc(X(o.pos[0]), Z(o.pos[2]), Math.max(1.6, Math.min(4, 0.05 * k)), 0, 7); g.fillStyle = "#fff"; g.fill(); }
  // you
  const yx = X(0), yz = Z(m);
  g.setLineDash([4, 5]); g.strokeStyle = "rgba(255,255,255,0.6)"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(yx, Z(0)); g.lineTo(yx, yz); g.stroke(); g.setLineDash([]);
  const pulse = 9 + Math.sin(performance.now() / 180) * (T.walk ? 2 : 0);
  g.beginPath(); g.arc(yx, yz, pulse + 5, 0, 7); g.fillStyle = "rgba(255,255,255,0.18)"; g.fill();
  const yg = g.createLinearGradient(yx - 9, yz - 9, yx + 9, yz + 9); yg.addColorStop(0, "#2f78ff"); yg.addColorStop(1, "#bb4dff");
  g.beginPath(); g.arc(yx, yz, 9, 0, 7); g.fillStyle = yg; g.fill(); g.lineWidth = 2.5; g.strokeStyle = "#fff"; g.stroke();
  g.font = "700 11px Inter, system-ui, sans-serif"; g.fillStyle = "#fff"; g.textAlign = "left"; g.fillText("You", yx + 15, yz + 4);
  // the colour scale
  const lw = Math.min(150, W * 0.42), lx = W - lw - 10, ly = H - 16;
  const lg = g.createLinearGradient(lx, 0, lx + lw, 0); HEAT.forEach(([s, c]) => lg.addColorStop(s, `rgb(${c.join(",")})`));
  g.fillStyle = lg; g.fillRect(lx, ly, lw, 5);
  g.font = "600 9.5px Inter, system-ui, sans-serif"; g.fillStyle = "rgba(255,255,255,0.75)"; g.textAlign = "left"; g.fillText(`${DB_LO}`, lx, ly - 4); g.textAlign = "right"; g.fillText(`${DB_HI} dB`, lx + lw, ly - 4);
}
function hookScene(cv) {
  // (drag anywhere on it to move yourself along)
  let y0 = null, d0 = 0;
  cv.style.touchAction = "none";
  cv.onpointerdown = (e) => { y0 = e.clientY; d0 = D.test.dist; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = (e) => { if (y0 == null) return; const r = cv.getBoundingClientRect(); const z = (e.clientY - r.top - SV.oy) / SV.k; D.test.dist = Math.max(MIN_M, Math.min(MAX_M, z)); void d0; update(); };
  const end = () => { if (y0 != null) { y0 = null; save(); } };
  cv.onpointerup = end; cv.onpointercancel = end;
}
function holdToWalk(b, dir) {
  b.onpointerdown = (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); startWalk(dir); };
  const end = () => stopWalk();
  b.onpointerup = end; b.onpointercancel = end; b.onlostpointercapture = end;
  b.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); step(dir); } };
}
function step(dir) { D.test.dist = Math.max(MIN_M, Math.min(MAX_M, D.test.dist + dir * 0.76)); save(); update(); }
// (holding: a walk that speeds up the longer it's held, from a stroll to a run to a drive, so far away is reachable)
function startWalk(dir) {
  stopWalk();
  T.walk = dir; T.held = performance.now(); T.last = T.held;
  const tick = (now) => {
    if (!T.walk) return;
    const dt = Math.min(0.1, (now - T.last) / 1000), held = (now - T.held) / 1000; T.last = now;
    const speed = 1.4 * (1 + Math.max(0, held - 0.6) * 1.6 + Math.max(0, held - 2.5) * 8);
    D.test.dist = Math.max(MIN_M, Math.min(MAX_M, D.test.dist + T.walk * speed * dt));
    update();
    if ((T.walk > 0 && D.test.dist >= MAX_M) || (T.walk < 0 && D.test.dist <= MIN_M)) { stopWalk(); return; }
    T.raf = requestAnimationFrame(tick);
  };
  T.raf = requestAnimationFrame(tick);
}
function stopWalk() { if (T.walk) { T.walk = 0; cancelAnimationFrame(T.raf); save(); drawScene(); } }

// hearing it: pink noise through the system's three bands, as loud (relative to 1 m) and as dull (the air) as it is
// where you stand
function startHear() {
  if (!T.src.length) { toast("Add speakers first"); return; }
  const c = soundOn();
  const n = c.sampleRate * 4, buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926; }
  const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
  const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 55;
  const lo = c.createBiquadFilter(); lo.type = "lowshelf"; lo.frequency.value = 220;
  const mid = c.createBiquadFilter(); mid.type = "peaking"; mid.frequency.value = 1000; mid.Q.value = 0.6;
  const hi = c.createBiquadFilter(); hi.type = "highshelf"; hi.frequency.value = 3500;
  const air = c.createBiquadFilter(); air.type = "lowpass"; air.frequency.value = 18000;
  const gain = c.createGain(); gain.gain.value = 0;
  src.connect(hp).connect(lo).connect(mid).connect(hi).connect(air).connect(gain).connect(c.destination);
  src.start();
  T.hear = { c, src, lo, mid, hi, air, gain };
  const b = $("dw-hear"); if (b) { b.classList.add("on"); b.replaceChildren(icon("i-pause"), "Stop"); }
  hearUpdate(levelBehind(T.src, D.test.dist));
}
function hearUpdate(L) {
  const H = T.hear; if (!H || !T.ref) return;
  const t = H.c.currentTime, rel = Math.max(-60, L.db - T.ref.db);
  H.gain.gain.setTargetAtTime(0.5 * Math.pow(10, rel / 20), t, 0.05);
  const r = (i) => Math.max(-30, Math.min(12, L.bands[i] - T.ref.bands[i] - rel));
  H.lo.gain.setTargetAtTime(r(0), t, 0.05); H.mid.gain.setTargetAtTime(r(1) * 0.6, t, 0.05); H.hi.gain.setTargetAtTime(r(2), t, 0.05);
  H.air.frequency.setTargetAtTime(Math.max(2500, 18000 / (1 + D.test.dist / 90)), t, 0.05);
}
function stopHear() {
  const H = T.hear; if (!H) return;
  T.hear = null;
  try { H.gain.gain.setTargetAtTime(0, H.c.currentTime, 0.03); setTimeout(() => { try { H.src.stop(); } catch {} }, 150); } catch {}
  soundOff();
  const b = $("dw-hear"); if (b) { b.classList.remove("on"); b.replaceChildren(icon("i-play"), "Hear it"); }
}
/** Leaving the screen: the sound and the walk stop. */
export function leaveDoors() { stopWalk(); stopHear(); }
