// Build a sub (Premium): a sub of your own, named, with its numbers (size, coils, power, Fs, Xmax; Qts and Vas if you
// have them, otherwise typical ones for the size, and the designer says so) and how it's built: how many magnet slugs
// stacked, how many spiders, the surround, the cone, the dust cap (its colour, or a picture of your own on it) and the
// basket. It's drawn in 3D as you build it, and once saved the box designer designs for it like any sub on the list.
// Its mounting depth (unless you give it) comes from the build: the basket, the spiders, and the motor's stack.
// Kept on this phone (the picture too, small).
import { toast, openSheet, closeSheet, chooseMedia } from "./ui.js";
import { boxView, buildDepth, setCapImage, LOOK_OPTIONS } from "./box3d.js";
import { subFrom } from "./subs.js";
import { squareJpeg } from "./image.js";

const KEY = "fifteam-mysubs", CAP = "fifteam-capimg-", IN = 0.0254;
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } }, del(k) { try { localStorage.removeItem(k); } catch {} } };

export const SIZES = [8, 10, 12, 15, 18, 21, 24], COILS = ["S2", "S4", "D1", "D2", "D4"];
export const CAP_COLORS = ["#1c1c20", "#8a8d96", "#c8102e", "#1f5fd6", "#f2c230", "#e8e8ea", "#7a4bff"];

/** Your subs: [{ id, name, size, coils, rms, fs, xmax, qts, vas, cutout, depth, sq, look }]. */
export function mySubs() { try { const a = JSON.parse(ls.get(KEY) || "[]"); return Array.isArray(a) ? a.filter((x) => x && x.id && x.name) : []; } catch { return []; } }
export const mySub = (id) => mySubs().find((x) => x.id === id) || null;
function saveAll(list) { ls.set(KEY, JSON.stringify(list.slice(0, 40))); }
export const capUrl = (id) => ls.get(CAP + id) || "";
/** The picture on a sub's dust cap, ready for the 3D view (decoded once). */
export function loadCap(id) { const u = capUrl(id); if (u) setCapImage(id, u); }

/** Typical numbers for a size (what a sub you build starts with, and what fills in anything you leave out). */
export function typicalFor(size) {
  const { drv } = subFrom(["", "", "D2", size, null, null, null, null, null, null, null, null, null, null, null, null, null, ""]);
  return { fs: Math.round(drv.fs * 10) / 10, qts: Math.round(drv.qts * 100) / 100, vas: Math.round(drv.vas * 1e4) / 10, xmax: Math.round(drv.xmax * 1000), rms: drv.pe };
}
/** How deep it comes out (inches): what you gave, or worked out from how it's built. */
export function depthOf(m) {
  if (m.depth > 0) return m.depth;
  const cut = (m.cutout > 0 ? m.cutout : m.size * 0.925) * IN;
  return Math.round((buildDepth({ size: m.size * IN, cutout: cut, pe: m.rms, xmax: (m.xmax || 15) / 1000, slugs: m.look.slugs, spiders: m.look.spiders }) / IN) * 100) / 100;
}
/** The sub as a row of the sub list's (so the designer reads it exactly like the subs from the list). */
export function rowOf(m) {
  return ["My build", m.name, m.coils, m.size, m.rms, m.fs, m.qts > 0 ? m.qts : null, null, null, m.vas > 0 ? m.vas : null, null, null, null, m.xmax, m.cutout > 0 ? m.cutout : null, depthOf(m), null, "your build", m.sq ? "sq" : undefined];
}
/** Its look for the 3D view (the picture by the sub's id). */
export const lookFor = (m) => ({ ...m.look, capImg: m.look.capImg ? m.id : "" });

function blank() {
  const t = typicalFor(12);
  return { id: "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: "", size: 12, coils: "D2", rms: 2000, fs: t.fs, xmax: 28, qts: null, vas: null, cutout: null, depth: null, sq: false,
    look: { slugs: 3, spiders: 2, surround: "stitched", cone: "black", cap: "dome", capColor: "#1c1c20", capImg: false, basket: "cast" } };
}

/** The builder: a new sub, or one of yours to change. onSave(sub) when it's saved. */
export function openBuilder(editing, onSave) {
  const m = editing ? JSON.parse(JSON.stringify(editing)) : blank();
  let capData = editing ? capUrl(editing.id) : "";
  let view = null;
  const touched = new Set(editing ? ["fs", "xmax", "rms"] : []);
  openSheet((p) => {
    p.classList.add("mb-panel");
    p.append(h("h3", "", editing ? "Your sub" : "Build your own sub"));
    // the sub in 3D, as it's built
    const stage = h("div", "mb-stage"), cv = h("canvas", "mb-cv"); stage.append(cv); p.append(stage);
    const name = h("input", "input"); name.placeholder = "Name it"; name.maxLength = 40; name.value = m.name; name.setAttribute("aria-label", "Its name");
    name.oninput = () => { m.name = name.value; };
    p.append(name);
    const row = (label, el) => { const r = h("div", "mb-row"); r.append(h("span", "label", label), el); p.append(r); return r; };
    const pick = (items, cur, fn) => {
      const c = h("div", "chips");
      for (const [k, label] of items) { const b = h("button", "chip" + (String(k) === String(cur()) ? " on" : ""), label); b.type = "button"; b.onclick = () => { fn(k); c.querySelectorAll(".chip").forEach((x) => x.classList.toggle("on", x === b)); redraw(); }; c.append(b); }
      return c;
    };
    const num = (label, key, unit, o = {}) => {
      const l = h("label", "bx-f"), top = h("span", "bx-fl"); top.append(h("span", "", label), h("small", "", unit)); const i = h("input", "input");
      i.inputMode = "decimal"; i.autocomplete = "off"; i.value = m[key] > 0 ? String(m[key]) : ""; if (o.ph) i.placeholder = o.ph();
      i.oninput = () => { touched.add(key); const v = parseFloat(i.value.replace(",", ".")); const ok = !i.value.trim() ? !o.need : isFinite(v) && v >= o.min && v <= o.max; i.classList.toggle("bad", !ok); if (ok) { m[key] = i.value.trim() ? v : null; redraw(); } };
      l.append(top, i); l._i = i; l._ph = o.ph; return l;
    };
    row("Size", pick(SIZES.map((s) => [s, s + "″"]), () => m.size, (k) => {
      m.size = k;
      // (what you haven't typed yourself follows the size: a typical Fs, Xmax and power for it)
      const t = typicalFor(k), big = k >= 15 ? 1.4 : 1;
      if (!touched.has("fs")) { m.fs = t.fs; fFs._i.value = String(t.fs); }
      if (!touched.has("xmax")) { m.xmax = Math.round(28 * big); fX._i.value = String(m.xmax); }
      if (!touched.has("rms")) { m.rms = Math.round((k * k * 14) / 100) * 100; fRms._i.value = String(m.rms); }
      refreshPh();
    }));
    row("Voice coils", pick(COILS.map((c) => [c, c]), () => m.coils, (k) => { m.coils = k; }));
    const sqr = h("label", "switch"); const sqt = h("span", "txt", "Square"); sqt.append(h("small", "", "frame, cone and cutout")); const sqi = h("input"); sqi.type = "checkbox"; sqi.checked = !!m.sq; sqi.onchange = () => { m.sq = sqi.checked; redraw(); };
    sqr.append(sqt, sqi); p.append(sqr);
    const typ = () => typicalFor(m.size);
    const fRms = num("Power (RMS)", "rms", "W", { min: 50, max: 20000, need: true }), fFs = num("Fs", "fs", "Hz", { min: 10, max: 120, need: true }), fX = num("Xmax (one way)", "xmax", "mm", { min: 3, max: 80, need: true });
    const fQ = num("Qts", "qts", "", { min: 0.15, max: 1.5, ph: () => `typical ${typ().qts}` }), fV = num("Vas", "vas", "L", { min: 1, max: 1000, ph: () => `typical ${typ().vas}` });
    const g1 = h("div", "bx-grid"); g1.append(fRms, fFs, fX, fQ, fV); p.append(g1);
    p.append(h("small", "status mb-note", "leave Qts and Vas empty if you don't have them, typical ones for the size get used"));
    row("Magnets stacked", pick([1, 2, 3, 4, 5, 6].map((n) => [n, String(n)]), () => m.look.slugs, (k) => { m.look.slugs = k; refreshPh(); }));
    row("Spiders", pick([1, 2, 3, 4].map((n) => [n, String(n)]), () => m.look.spiders, (k) => { m.look.spiders = k; refreshPh(); }));
    row("Surround", pick(LOOK_OPTIONS.surround, () => m.look.surround, (k) => { m.look.surround = k; }));
    row("Cone", pick(LOOK_OPTIONS.cone, () => m.look.cone, (k) => { m.look.cone = k; }));
    row("Dust cap", pick(LOOK_OPTIONS.cap, () => m.look.cap, (k) => { m.look.cap = k; }));
    // the dust cap's colour, or a picture of your own on it
    const sw = h("div", "mb-swatches");
    const paintSw = () => sw.querySelectorAll(".mb-sw").forEach((b) => b.classList.toggle("on", !m.look.capImg && b.dataset.c === m.look.capColor));
    for (const c of CAP_COLORS) { const b = h("button", "mb-sw"); b.type = "button"; b.dataset.c = c; b.style.background = c; b.setAttribute("aria-label", "Dust cap colour " + c); b.onclick = () => { m.look.capColor = c; m.look.capImg = false; paintSw(); paintPic(); redraw(); }; sw.append(b); }
    const picB = h("button", "btn small mb-pic"); picB.type = "button";
    const picX = h("button", "btn small"); picX.type = "button"; picX.textContent = "Take the picture off";
    const paintPic = () => { picB.textContent = m.look.capImg ? "Change the picture" : "Put a picture on it"; picX.hidden = !m.look.capImg; };
    picB.onclick = async () => {
      const f = (await chooseMedia({ video: false }))[0]; if (!f) return;
      try { const b = await squareJpeg(f, 640); capData = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); }); m.look.capImg = true; setCapImage("preview-" + m.id + "-" + capData.length, capData); paintSw(); paintPic(); redraw(); }
      catch { toast("Couldn't read that picture"); }
    };
    picX.onclick = () => { m.look.capImg = false; capData = ""; paintSw(); paintPic(); redraw(); };
    const capRow = h("div", "row wrap mb-caprow"); capRow.append(picB, picX);
    p.append(sw, capRow); paintSw(); paintPic();
    row("Basket", pick(LOOK_OPTIONS.basket, () => m.look.basket, (k) => { m.look.basket = k; }));
    // fitting it in: the cutout and the depth (worked out from the build unless you give them)
    const fCut = num("Cutout", "cutout", "in", { min: 2, max: 30, ph: () => `typical ${(m.size * 0.925).toFixed(2)}` }), fDep = num("Mounting depth", "depth", "in", { min: 1, max: 30, ph: () => `from the build: ${depthOf({ ...m, depth: null })}` });
    const g2 = h("div", "bx-grid two"); g2.append(fCut, fDep); p.append(h("span", "label", "For fitting it in"), g2);
    function refreshPh() { for (const f of [fQ, fV, fCut, fDep]) f._i.placeholder = f._ph(); redraw(); }
    // save
    const save = h("button", "btn primary block", editing ? "Save the changes" : "Save it and design a box for it"); save.type = "button";
    save.onclick = () => {
      m.name = name.value.trim().slice(0, 40);
      if (!m.name) { toast("Give it a name"); name.focus(); return; }
      if (!(m.rms >= 50 && m.fs >= 10 && m.xmax >= 3)) { toast("Fill in its power, Fs and Xmax"); return; }
      if (m.look.capImg) { if (!ls.set(CAP + m.id, capData)) { toast("Not enough room on the phone for the picture"); return; } setCapImage(m.id, capData); } else ls.del(CAP + m.id);
      const list = mySubs().filter((x) => x.id !== m.id); list.unshift(m); saveAll(list);
      closeSheet(); onSave && onSave(m);
    };
    p.append(save);
    if (editing) {
      const del = h("button", "btn block mb-del", "Delete this sub"); del.type = "button";
      del.onclick = () => { if (!confirm(`Delete ${m.name}?`)) return; saveAll(mySubs().filter((x) => x.id !== m.id)); ls.del(CAP + m.id); closeSheet(); toast("Deleted"); };
      p.append(del);
    }
    // (the preview: just the sub, turned a little to show its motor)
    requestAnimationFrame(() => { view = boxView(cv, null); view.state.yaw = -0.75; view.state.pitch = 0.05; view.state.zoom = 1.3; redraw(); });
  });
  function redraw() {
    if (!view) return;
    const z = m.size * IN, look = { ...m.look, capImg: m.look.capImg ? (capData ? "preview-" + m.id + "-" + capData.length : m.id) : "" };
    if (m.look.capImg && !capData) loadCap(m.id);
    const cut = (m.cutout > 0 ? m.cutout : m.size * 0.925) * IN, depth = depthOf(m) * IN, Wd = z * 1.25;
    const sub = { at: [Wd / 2, Wd / 2, 0], dir: [0, 0, -1], size: z, frame: z * 1.04, cutout: cut, depth, pe: m.rms, xmax: (m.xmax || 15) / 1000, panel: 0.0005, sq: !!m.sq, look };
    view.show({ preview: true, parts: [], ports: [], subs: [sub], W: Wd, H: Wd, D: depth * 1.6, Dt: depth * 1.6 });
  }
}
