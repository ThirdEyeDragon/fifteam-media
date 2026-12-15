// Doors & walls (in Box): custom door panels and stunt walls built from a wood sheet, speakers placed on them, and the
// distance test: how loud the car is with 2 or 4 doors open (or the wall in the back) at the power you pick, from 1 ft to
// 1,000 ft behind it, plotted as level against distance, and heard through a song of yours as it would sound there.
//   A panel: its shape (a preset outline, or corners dragged where you want them), its size and rounded corners, the
// wood (its thickness and finish), and its speakers (dragged where they go; "Fill" lays out a number of one kind).
// Kept on the phone (KEY). The numbers come from doormath.js; the speakers from speakers.js.
import { $, toast, openSheet, closeSheet, soundOn, soundOff, fill, confirmDialog } from "./ui.js";
import { KINDS, allSpeakers, speaker, specLine, nameOf, saveMySpeaker, deleteMySpeaker, sizeName } from "./speakers.js";
import { speakerSprite, surface, edge } from "./doorart.js";
import { SHAPES, PRESETS, outline, shapeOf, problems, layout, freeSpot, totals, placeAll, levelAt, levelBehind, likeOf, fadesAt, BANDS, STREET } from "./doormath.js";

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
  for (const [k, t] of [["door", "Doors"], ["wall", "Stunt wall"], ["test", "Distance test"]]) { const b = btn(D.tab === k ? "on" : "", t, () => { if (D.tab === k) return; stopHear(); D.tab = k; D.sel = -1; D.corners = false; save(); paint(); }); b.dataset.k = k; tabs.append(b); }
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
function redraw() { if (D.tab === "test") drawGraph(); else drawPanel(); }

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
      btn("menu-item danger", "Delete", async () => {
        if (D.panels.filter((x) => x.kind === p.kind).length < 2) { toast("Keep at least one"); return; }
        if (!(await confirmDialog(`Delete ${p.name}?`, { ok: "Delete", danger: true }))) return;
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
  const fin = p.finish || "mdf";
  g.save(); g.shadowColor = "rgba(0,0,0,0.5)"; g.shadowBlur = 22; g.shadowOffsetY = 8; g.fillStyle = WOOD[fin][1]; g.fill(path); g.restore();
  g.save(); g.clip(path); g.drawImage(surface(fin, p.w * scale * dpr, p.h * scale * dpr, scale * dpr, p.id), X(0), Y(0), p.w * scale, p.h * scale); g.restore();
  edge(g, path, fin, scale);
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
/** A speaker, from the front, to scale (drawn once per kind and size, then kept), with its shadow on the sheet. */
function drawSpeaker(g, s, cx, cy, k, sel, bad) {
  const dpr = g.getTransform().a || 1, w = s.w * k, hh = s.h * k;
  const img = speakerSprite(s, w * dpr, hh * dpr);
  g.save();
  g.shadowColor = "rgba(0,0,0,0.55)"; g.shadowBlur = Math.max(3, k * 0.5); g.shadowOffsetX = k * 0.08; g.shadowOffsetY = k * 0.16;
  g.drawImage(img, cx - w / 2, cy - hh / 2, w, hh);
  g.restore();
  if (sel || bad) {
    g.save(); g.beginPath();
    if (s.kind === "horn" || s.tw === "horn") g.roundRect(cx - w / 2 - 4, cy - hh / 2 - 4, w + 8, hh + 8, Math.min(w, hh) * 0.2);
    else g.ellipse(cx, cy, w / 2 + 4, hh / 2 + 4, 0, 0, Math.PI * 2);
    g.lineWidth = 2.5;
    if (bad) g.strokeStyle = "#ff5f7a";
    else { const gr = g.createLinearGradient(cx - w / 2, cy - hh / 2, cx + w / 2, cy + hh / 2); gr.addColorStop(0, "#2f78ff"); gr.addColorStop(1, "#bb4dff"); g.strokeStyle = gr; }
    g.stroke(); g.restore();
  }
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
        if (s.id.startsWith("mine-")) { const x = btn("icon-btn dw-del", "", async (e) => { e.stopPropagation(); if (await confirmDialog(`Delete ${nameOf(s)}?`, { ok: "Delete", danger: true })) { deleteMySpeaker(s.id); paintList(); } }, "i-trash"); x.setAttribute("aria-label", "Delete"); r.append(x); }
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
// Not a map any more: a level-against-distance plot, the way sound is measured: how loud the build is (dB SPL, at ear
// height on the car's middle line, outdoors) from 1 ft to 1,000 ft behind the car, its lows, mids and highs, and where
// it sinks into the noise of a busy street. Drag along it (or the fader) to stand somewhere. Every number is worked out
// from the speakers' rated sensitivity and power (doormath.js), and said to be an estimate.
const T = { src: [], ref: null, hear: null, curve: null, from: null, t0: 0, raf: 0, fade: null };
const doorsOf = () => D.panels.filter((p) => p.kind === "door"), wallsOf = () => D.panels.filter((p) => p.kind === "wall");
function cfg() { const t = D.test; return { mode: t.mode, front: panelOf(t.front) || doorsOf()[0], rear: panelOf(t.rear) || doorsOf()[0], wall: panelOf(t.wall) || wallsOf()[0], power: t.power }; }
function rated() { return T.src.reduce((a, o) => a + o.s.rms, 0); }
const BAND_C = ["#8b6bff", "#2f9bff", "#ff5fa8"];
function paintTest(body) {
  const t = D.test;
  const head = h("div", "dt-head");
  const mode = h("div", "seg dw-mode"); mode.id = "dw-mode";
  for (const [k, l] of [["2", "2 doors"], ["4", "4 doors"], ["wall", "Stunt wall"]]) { const b = btn(t.mode === k ? "on" : "", l, () => { t.mode = k; save(); paint(); }); b.dataset.k = k; mode.append(b); }
  head.append(mode);
  const pick = h("div", "dt-which");
  const select = (label, list, id, set) => {
    const r = h("label", "dt-sel"); const s = h("select", "dw-select");
    for (const p of list) { const o = h("option", "", p.name); o.value = p.id; s.append(o); }
    s.value = id && list.some((p) => p.id === id) ? id : (list[0] || {}).id || "";
    s.onchange = () => { set(s.value); save(); rebuild(); };
    r.append(h("span", "", label), s); pick.append(r);
  };
  if (t.mode === "wall") select("Wall", wallsOf(), t.wall, (v) => (t.wall = v));
  else { select(t.mode === "4" ? "Front" : "Doors", doorsOf(), t.front, (v) => (t.front = v)); if (t.mode === "4") select("Rear", doorsOf(), t.rear, (v) => (t.rear = v)); }
  head.append(pick);
  body.append(head);

  // the reading, the plot, the three bands
  const panel = h("div", "dt-panel");
  const read = h("div", "dt-read");
  const big = h("div", "dw-db"); big.id = "dw-db";
  const side = h("div", "dt-side");
  const like = h("div", "dw-like"); like.id = "dw-like";
  const where = h("div", "dw-where"); where.id = "dw-where";
  side.append(like, where);
  read.append(big, side);
  const cv = h("canvas", "dt-graph"); cv.id = "dw-graph"; cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Level against distance");
  const bands = h("div", "dt-bands"); bands.id = "dw-bands";
  BANDS.forEach((name, i) => {
    const c = h("div", "dt-band"); c.style.setProperty("--c", BAND_C[i]);
    const m = h("span", "dt-meter"); m.append(h("i", ""));
    c.append(h("b", "", "–"), m, h("span", "dt-bn", name)); bands.append(c);
  });
  panel.append(read, cv, bands);
  body.append(panel);
  hookGraph(cv);

  const walk = h("div", "dw-walk");
  const dist = h("input", "dw-range"); dist.type = "range"; dist.min = "0"; dist.max = "1000"; dist.step = "1"; dist.id = "dw-dist"; dist.setAttribute("aria-label", "Distance behind the car");
  dist.oninput = () => { t.dist = fromSlider(+dist.value); update(); };
  dist.onchange = () => save();
  const ends = h("div", "dw-ends"); for (const x of ["1 ft", "10 ft", "100 ft", "1,000 ft"]) ends.append(h("span", "", x));
  walk.append(dist, ends);
  body.append(walk);

  const pw = h("div", "dw-sec");
  const ph = h("div", "dw-powh"); const pv = h("b", "dw-powv"); pv.id = "dw-powv";
  const rb = btn("chip" + (t.power == null ? " on" : ""), "Rated", () => { t.power = null; save(); rebuild(); }); rb.id = "dw-rated";
  ph.append(h("span", "dw-h", "Amp power"), pv, rb);
  const pr = h("input", "dw-range"); pr.type = "range"; pr.min = "0"; pr.max = "1000"; pr.step = "1"; pr.id = "dw-power"; pr.setAttribute("aria-label", "Amp power");
  pr.oninput = () => { t.power = Math.round(fromPower(+pr.value)); rb.classList.remove("on"); rebuild(); };
  pr.onchange = () => save();
  const pnote = h("p", "dw-note"); pnote.id = "dw-pnote";
  pw.append(ph, pr, pnote);
  body.append(pw);

  const hear = h("div", "dw-hear"); hear.id = "dw-hear";
  const fade = h("p", "dw-note dw-fade"); fade.id = "dw-fade";
  body.append(hear, fade, h("p", "dt-basis", "Estimates from each speaker's rated sensitivity and power, outdoors, at ear height on the car's middle line."));
  paintHear();
  requestAnimationFrame(() => rebuild());
}
// (the distance: 1 ft to 1,000 ft, finer up close)
const MIN_M = 0.3, MAX_M = 305;
const fromSlider = (v) => MIN_M * Math.pow(MAX_M / MIN_M, v / 1000);
const toSlider = (m) => Math.round((1000 * Math.log(m / MIN_M)) / Math.log(MAX_M / MIN_M));
const powMax = () => Math.max(2000, Math.ceil((rated() * 3) / 1000) * 1000);
const fromPower = (v) => 10 * Math.pow(powMax() / 10, v / 1000);
const toPower = (w) => Math.round((1000 * Math.log(Math.max(10, w) / 10)) / Math.log(powMax() / 10));
const NPTS = 140;
const curveOf = () => T.src.length ? Array.from({ length: NPTS + 1 }, (_, i) => levelBehind(T.src, fromSlider((i / NPTS) * 1000))) : null;
function rebuild() {
  if (!$("dw-graph")) return;
  const A = placeAll(cfg());
  T.src = A.src;
  T.ref = T.src.length ? levelBehind(T.src, 1) : null;
  // (the plot eases from the old curve to the new one when the build or the power changes)
  T.from = T.curve; T.curve = curveOf(); T.t0 = performance.now();
  T.fade = T.src.length ? fadesAt(T.src) : null;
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
  if (fd) fd.textContent = !T.src.length ? "" : T.fade == null ? "Above street noise past 3 miles" : `Into street noise at ${ftText(T.fade)} · ${mText(T.fade)}`;
  update();
}
function update() {
  const t = D.test, m = t.dist;
  const sl = $("dw-dist"); if (sl) { if (document.activeElement !== sl) sl.value = String(toSlider(m)); fill(sl); }
  const L = T.src.length ? levelBehind(T.src, m) : { db: 0, bands: [0, 0, 0] };
  const db = $("dw-db");
  if (db) { db.replaceChildren(h("span", "dw-dbn", T.src.length ? L.db.toFixed(1) : "–"), h("span", "dw-dbu", "dB SPL")); db.classList.toggle("hot", L.db >= 120); }
  const lk = $("dw-like"); if (lk) lk.textContent = T.src.length ? likeOf(L.db) : "";
  const wh = $("dw-where"); if (wh) wh.textContent = `${ftText(m)} behind the car · ${mText(m)}`;
  const bd = $("dw-bands");
  if (bd) [...bd.children].forEach((c, i) => {
    const v = L.bands[i], ok = T.src.length && isFinite(v);
    c.querySelector("b").textContent = ok ? v.toFixed(0) : "–";
    c.querySelector("i").style.transform = `scaleY(${ok ? Math.max(0, Math.min(1, (v - 40) / 100)) : 0})`;
  });
  drawGraph();
  hearUpdate(L);
}
// the plot: level (dB SPL) up, distance across on a log scale; the whole system's curve, its three bands faint, the
// lines where it gets harmful to stand in for long (85 dB) and where a busy street drowns it (65 dB), you on the curve
const GV = { x0: 0, x1: 0 };
function drawGraph() {
  const cv = $("dw-graph"); if (!cv) return;
  cancelAnimationFrame(T.raf); T.raf = 0;
  const dpr = Math.min(3, devicePixelRatio || 1), W = cv.clientWidth || cv.parentElement.clientWidth || 340, H = Math.round(Math.min(300, Math.max(200, W * 0.62)));
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + "px"; }
  const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const e = !T.from || reduce ? 1 : Math.min(1, (performance.now() - T.t0) / 320), ease = 1 - Math.pow(1 - e, 3);
  const C = T.curve && T.from && T.from.length === T.curve.length && e < 1 ? T.curve.map((p, i) => ({ db: T.from[i].db + (p.db - T.from[i].db) * ease, bands: p.bands.map((b, j) => T.from[i].bands[j] + (b - T.from[i].bands[j]) * ease) })) : T.curve;
  const padL = 34, padR = 12, padT = 12, padB = 24, x0 = padL, x1 = W - padR, y0 = padT, y1 = H - padB;
  GV.x0 = x0; GV.x1 = x1;
  const top = T.ref ? Math.ceil((T.ref.db + 12) / 10) * 10 : 140, lo = 40;
  const X = (m) => x0 + (toSlider(m) / 1000) * (x1 - x0), Y = (db) => y1 - ((Math.max(lo, Math.min(top, db)) - lo) / (top - lo)) * (y1 - y0);
  g.font = "500 10px Inter, system-ui, sans-serif"; g.textBaseline = "middle";
  // the grid: every 10 dB, and 1, 10, 100, 1000 ft (3s fainter)
  for (let d = lo; d <= top; d += 10) { g.strokeStyle = "rgba(170,176,224,0.06)"; g.beginPath(); g.moveTo(x0, Math.round(Y(d)) + 0.5); g.lineTo(x1, Math.round(Y(d)) + 0.5); g.stroke(); if ((d - lo) % 20 === 0) { g.fillStyle = "rgba(170,176,224,0.5)"; g.textAlign = "right"; g.fillText(String(d), x0 - 8, Y(d)); } }
  g.textAlign = "center"; g.textBaseline = "top";
  for (const ft of [1, 3, 10, 30, 100, 300, 1000]) { const x = Math.round(X(ft / FT)) + 0.5, major = /^1/.test(String(ft)); g.strokeStyle = major ? "rgba(170,176,224,0.08)" : "rgba(170,176,224,0.035)"; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke(); g.fillStyle = major ? "rgba(170,176,224,0.55)" : "rgba(170,176,224,0.3)"; g.fillText(ft === 1000 ? "1000 ft" : String(ft), Math.min(x1 - 16, x), y1 + 7); }
  // the two lines
  // (labelled at the near end, under the line: the curve starts high there, so it never runs through the words)
  const line = (db, label, col) => { const y = Math.round(Y(db)) + 0.5; g.setLineDash([3, 4]); g.strokeStyle = col; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); g.setLineDash([]); g.fillStyle = col; g.textAlign = "left"; g.textBaseline = "top"; g.fillText(label, x0 + 6, y + 4); };
  line(85, "85 · hearing risk", "rgba(255,179,92,0.6)");
  line(STREET, `${STREET} · street noise`, "rgba(170,176,224,0.45)");
  if (C) {
    const xs = C.map((_, i) => x0 + (i / NPTS) * (x1 - x0));
    // the bands, faint
    for (let b = 0; b < 3; b++) { g.strokeStyle = BAND_C[b] + "55"; g.lineWidth = 1.2; g.beginPath(); C.forEach((p, i) => (i ? g.lineTo(xs[i], Y(p.bands[b])) : g.moveTo(xs[i], Y(p.bands[b])))); g.stroke(); }
    // the whole, with a soft fill under it
    const fillG = g.createLinearGradient(0, y0, 0, y1); fillG.addColorStop(0, "rgba(122,75,255,0.22)"); fillG.addColorStop(1, "rgba(122,75,255,0)");
    g.beginPath(); C.forEach((p, i) => (i ? g.lineTo(xs[i], Y(p.db)) : g.moveTo(xs[i], Y(p.db)))); g.lineTo(x1, y1); g.lineTo(x0, y1); g.closePath(); g.fillStyle = fillG; g.fill();
    const lg = g.createLinearGradient(x0, 0, x1, 0); lg.addColorStop(0, "#2f78ff"); lg.addColorStop(0.55, "#7a4bff"); lg.addColorStop(1, "#bb4dff");
    g.strokeStyle = lg; g.lineWidth = 2.25; g.lineJoin = "round"; g.beginPath(); C.forEach((p, i) => (i ? g.lineTo(xs[i], Y(p.db)) : g.moveTo(xs[i], Y(p.db)))); g.stroke();
    // where the street takes it
    if (T.fade != null && T.fade <= MAX_M) { const fx = X(T.fade), fy = Y(STREET); g.fillStyle = "#aab0e0"; g.beginPath(); g.arc(fx, fy, 2.5, 0, 7); g.fill(); }
    // you
    const m = D.test.dist, L = levelBehind(T.src, m), cx = X(m), cy = Y(L.db);
    g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 1; g.beginPath(); g.moveTo(Math.round(cx) + 0.5, y0); g.lineTo(Math.round(cx) + 0.5, y1); g.stroke();
    g.beginPath(); g.arc(cx, cy, 9, 0, 7); g.fillStyle = "rgba(187,77,255,0.22)"; g.fill();
    g.beginPath(); g.arc(cx, cy, 4.5, 0, 7); g.fillStyle = "#fff"; g.fill();
  } else { g.fillStyle = "rgba(170,176,224,0.6)"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = "500 13px Inter, system-ui, sans-serif"; g.fillText("No speakers on it yet", (x0 + x1) / 2, (y0 + y1) / 2); }
  if (e < 1) T.raf = requestAnimationFrame(drawGraph);
}
function hookGraph(cv) {
  // (drag across it to stand somewhere; up and down still scrolls the page)
  let on = false;
  cv.style.touchAction = "pan-y";
  const at = (e) => { const r = cv.getBoundingClientRect(), p = Math.max(0, Math.min(1, (e.clientX - r.left - GV.x0) / Math.max(1, GV.x1 - GV.x0))); D.test.dist = fromSlider(p * 1000); update(); };
  cv.onpointerdown = (e) => { on = true; cv.setPointerCapture(e.pointerId); at(e); };
  cv.onpointermove = (e) => { if (on) at(e); };
  const end = () => { if (on) { on = false; save(); } };
  cv.onpointerup = end; cv.onpointercancel = end;
}
// hearing it: a song from your library, through the system's three bands, as loud (against 1 m away) and as dull
// (the air) as it is where you stand
function paintHear() {
  const el = $("dw-hear"); if (!el) return;
  el.replaceChildren();
  const H = T.hear;
  const play = btn("dw-hplay" + (H ? " on" : ""), "", () => (H ? stopHear() : pickSong()), H ? "i-pause" : "i-play");
  play.setAttribute("aria-label", H ? "Stop" : "Play a song");
  const txt = h("button", "dw-htxt"); txt.type = "button"; txt.onclick = () => pickSong();
  if (H) txt.append(h("b", "", H.t.title || "Song"), h("small", "", H.t.artist || "Your library"));
  else txt.append(h("b", "", "Hear it"), h("small", "", "Play a song from your library"));
  el.append(play, txt);
  if (H) { const ch = btn("chip", "Change", () => pickSong()); el.append(ch); }
  el.classList.toggle("on", !!H);
}
async function pickSong() {
  if (!T.src.length) { toast("Add speakers first"); return; }
  const { library } = await import("./library.js");
  const songs = library.songs();
  if (!songs.length) { toast("Add songs to your Library first"); return; }
  let q = "";
  openSheet((p) => {
    p.classList.add("dw-songs");
    p.append(h("h3", "", "Pick a song"));
    const sw = h("div", "search"); sw.append(icon("i-search"));
    const inp = h("input", "input"); inp.type = "search"; inp.placeholder = "Search"; inp.setAttribute("aria-label", "Search songs"); sw.append(inp);
    const list = h("div", "dw-list");
    const paint = () => {
      list.replaceChildren();
      const ql = q.toLowerCase();
      for (const t of songs.filter((x) => !ql || `${x.title} ${x.artist || ""}`.toLowerCase().includes(ql)).slice(0, 200)) {
        const r = btn("dw-spkrow dw-songrow", "", () => { closeSheet(); startHear(t); });
        const tx = h("span", "dw-spkt"); tx.append(h("b", "", t.title), h("small", "", t.artist || ""));
        r.append(icon("i-note"), tx); list.append(r);
      }
      if (!list.children.length) list.append(h("p", "status", "No matches"));
    };
    inp.oninput = () => { q = inp.value.trim(); paint(); };
    p.append(sw, list); paint();
  });
}
async function startHear(t) {
  stopHear();
  const c = soundOn();
  const [{ blobFor }, { player }] = await Promise.all([import("./store.js"), import("./player.js")]);
  let b;
  try { b = await blobFor(t); } catch (e) { soundOff(); toast(e.message || "Couldn't open that song"); return; }
  if (!b) { soundOff(); toast("Couldn't open that song"); return; }
  if (player.playing) player.pause();
  const a = new Audio(); a.loop = true; a.preload = "auto"; const url = URL.createObjectURL(b); a.src = url;
  const src = c.createMediaElementSource(a);
  const lo = c.createBiquadFilter(); lo.type = "lowshelf"; lo.frequency.value = 220;
  const mid = c.createBiquadFilter(); mid.type = "peaking"; mid.frequency.value = 1000; mid.Q.value = 0.6;
  const hi = c.createBiquadFilter(); hi.type = "highshelf"; hi.frequency.value = 3500;
  const air = c.createBiquadFilter(); air.type = "lowpass"; air.frequency.value = 18000;
  const gain = c.createGain(); gain.gain.value = 0;
  src.connect(lo).connect(mid).connect(hi).connect(air).connect(gain).connect(c.destination);
  T.hear = { c, a, url, src, lo, mid, hi, air, gain, t };
  try { await a.play(); } catch { stopHear(); toast("Tap again to play"); return; }
  paintHear();
  hearUpdate(levelBehind(T.src, D.test.dist));
}
function hearUpdate(L) {
  const H = T.hear; if (!H || !T.ref) return;
  const t = H.c.currentTime, rel = Math.max(-60, L.db - T.ref.db);
  H.gain.gain.setTargetAtTime(0.9 * Math.pow(10, rel / 20), t, 0.05);
  const r = (i) => Math.max(-30, Math.min(12, L.bands[i] - T.ref.bands[i] - rel));
  H.lo.gain.setTargetAtTime(r(0), t, 0.05); H.mid.gain.setTargetAtTime(r(1) * 0.6, t, 0.05); H.hi.gain.setTargetAtTime(r(2), t, 0.05);
  H.air.frequency.setTargetAtTime(Math.max(2500, 18000 / (1 + D.test.dist / 90)), t, 0.05);
}
function stopHear() {
  const H = T.hear; if (!H) return;
  T.hear = null;
  try { H.gain.gain.setTargetAtTime(0, H.c.currentTime, 0.03); } catch {}
  setTimeout(() => { try { H.a.pause(); H.src.disconnect(); } catch {} URL.revokeObjectURL(H.url); }, 150);
  soundOff();
  paintHear();
}
/** Leaving the screen: the sound stops. */
export function leaveDoors() { stopHear(); }
