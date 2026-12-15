// A story before it's shared: the picture full screen, as it will be seen (9:16), and text put on it. Text is typed,
// then dragged where it goes, pinched bigger or smaller and turned with two fingers (or the wheel, on a computer);
// a tap on it types again. Each has a font, a colour, and a box behind it if you like. Dragged onto the bin at the
// bottom, it's gone. Shared, the picture and its text are drawn as one picture (1080 x 1920) and posted.
import { pushLayer, dropLayer, toast, confirmDialog } from "./ui.js";
import { offensive, OFFENSIVE } from "./filter.js";

const W = 1080, H = 1920, LH = 1.2, PADX = 0.4, PADY = 0.1, RAD = 0.28;
export const FONTS = [
  { k: "classic", name: "Classic", fam: "Inter, system-ui, sans-serif", w: 700 },
  { k: "strong", name: "Strong", fam: "Sora, 'Segoe UI', system-ui, sans-serif", w: 700 },
  { k: "tall", name: "Tall", fam: "Oswald, 'Arial Narrow', sans-serif", w: 600, up: true },
  { k: "neon", name: "Neon", fam: "Sora, 'Segoe UI', system-ui, sans-serif", w: 600, neon: true },
  { k: "type", name: "Type", fam: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace", w: 600 },
];
export const COLORS = ["#ffffff", "#111111", "#8b5cff", "#ff4fd8", "#ffcf5a", "#4fd2ff", "#ff4d6a", "#3ee08f"];
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const icon = (id) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", "#" + id); s.append(u); return s; };
const fontOf = (L) => FONTS.find((f) => f.k === L.font) || FONTS[0];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** Dark text on a light colour, light on a dark one. */
function ink(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 150 ? "#111111" : "#ffffff";
}
/** How a piece of text looks: its letters' colour, what's behind it, its glow or shadow. */
function looks(L) {
  const F = fontOf(L), neon = F.neon && !L.bg;
  return {
    F, fill: L.bg === 1 ? ink(L.color) : neon ? "#ffffff" : L.color,
    back: L.bg === 1 ? L.color : L.bg === 2 ? "rgba(0, 0, 0, 0.6)" : "",
    glow: neon ? L.color : "", shadow: !L.bg && !neon,
  };
}
const linesOf = (L) => { const t = fontOf(L).up ? L.text.toUpperCase() : L.text; return t.split("\n"); };

/** A piece of text drawn on the screen (fw: the picture's width there, in css pixels). */
function paintText(el, L, fw) {
  const s = looks(L);
  Object.assign(el.style, {
    left: `${L.x * 100}%`, top: `${L.y * 100}%`, transform: `translate(-50%, -50%) rotate(${L.rot}rad)`,
    fontSize: `${L.size * fw}px`, fontFamily: s.F.fam, fontWeight: String(s.F.w), color: s.fill,
    textShadow: s.glow ? `0 0 0.06em ${s.glow}, 0 0 0.25em ${s.glow}, 0 0 0.6em ${s.glow}` : s.shadow ? "0 0.03em 0.2em rgba(0, 0, 0, 0.45)" : "none",
  });
  el.replaceChildren(...linesOf(L).map((t) => { const ln = h("span", "stc-ln", t || "​"); ln.style.background = s.back; return ln; }));
}

/** The picture and its text as one picture, 9:16: the photo whole on a blur of itself, the text on top. */
export async function compose(photo, layers) {
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(photo); });
  await Promise.all(layers.map((L) => { const F = fontOf(L); return document.fonts && document.fonts.load(`${F.w} 48px ${F.fam}`).catch(() => {}); }));
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  // (the blur behind: the photo drawn tiny, then large)
  const t = document.createElement("canvas"); t.width = 18; t.height = 32;
  const cover = Math.max(18 / img.width, 32 / img.height), tg = t.getContext("2d");
  tg.drawImage(img, (18 - img.width * cover) / 2, (32 - img.height * cover) / 2, img.width * cover, img.height * cover);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  g.drawImage(t, -40, -70, W + 80, H + 140);
  g.fillStyle = "rgba(0, 0, 0, 0.5)"; g.fillRect(0, 0, W, H);
  const fit = Math.min(W / img.width, H / img.height), iw = img.width * fit, ih = img.height * fit;
  g.drawImage(img, (W - iw) / 2, (H - ih) / 2, iw, ih);
  URL.revokeObjectURL(img.src);
  for (const L of layers) {
    const s = looks(L), fs = L.size * W, lines = linesOf(L), box = (LH + 2 * PADY) * fs, top = -(lines.length * box) / 2;
    g.save(); g.translate(L.x * W, L.y * H); g.rotate(L.rot);
    g.font = `${s.F.w} ${fs}px ${s.F.fam}`; g.textAlign = "center"; g.textBaseline = "middle";
    lines.forEach((ln, i) => {
      const y = top + i * box;
      if (s.back && ln) {
        const w = g.measureText(ln).width + 2 * PADX * fs;
        g.fillStyle = s.back; g.beginPath();
        if (g.roundRect) g.roundRect(-w / 2, y, w, box, RAD * fs); else g.rect(-w / 2, y, w, box);
        g.fill();
      }
    });
    lines.forEach((ln, i) => {
      const y = top + i * box + box / 2;
      g.fillStyle = s.fill;
      if (s.glow) for (const b of [0.6, 0.25, 0.06]) { g.shadowColor = s.glow; g.shadowBlur = b * fs * 2; g.fillText(ln, 0, y); }
      else if (s.shadow) { g.shadowColor = "rgba(0, 0, 0, 0.45)"; g.shadowBlur = 0.4 * fs; g.shadowOffsetY = 0.03 * fs; }
      g.fillText(ln, 0, y);
      g.shadowColor = "transparent"; g.shadowBlur = 0; g.shadowOffsetY = 0;
    });
    g.restore();
  }
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Couldn't make the picture"))), "image/jpeg", 0.9));
}

/** The story screen for a picture; share(blob) posts it (and throws with what to say if it couldn't). */
export function openComposer(photo, share) {
  document.getElementById("stc")?.remove();
  const url = URL.createObjectURL(photo), layers = [];
  const root = h("div", "stc"); root.id = "stc";
  const top = h("div", "stc-top");
  const x = h("button", "stc-btn stc-x"); x.type = "button"; x.setAttribute("aria-label", "Close"); x.append(icon("i-close"));
  const aa = h("button", "stc-btn stc-aa", "Aa"); aa.type = "button"; aa.setAttribute("aria-label", "Add text");
  top.append(x, aa);
  const stage = h("div", "stc-stage"), frame = h("div", "stc-frame");
  const bg = h("div", "stc-bg"); bg.style.backgroundImage = `url("${url}")`;
  const im = h("img", "stc-img"); im.src = url; im.alt = ""; im.draggable = false;
  const texts = h("div", "stc-texts");
  frame.append(bg, im, texts); stage.append(frame);
  const bin = h("div", "stc-bin"); bin.append(icon("i-trash"));
  const bot = h("div", "stc-bot");
  const go = h("button", "btn primary stc-share"); go.type = "button"; go.append(h("span", "", "Share to your story"), icon("i-send"));
  const err = h("p", "stc-err");
  bot.append(err, go);
  // typing: the text big in the middle, its size down the side, fonts and colours along the bottom
  const ed = h("div", "stc-ed"); ed.hidden = true;
  const edTop = h("div", "stc-edtop");
  const boxB = h("button", "stc-btn stc-boxb"); boxB.type = "button"; boxB.setAttribute("aria-label", "Background"); boxB.append(h("span", "", "A"));
  const done = h("button", "stc-done", "Done"); done.type = "button";
  edTop.append(boxB, done);
  const size = h("input", "stc-size"); size.type = "range"; size.min = "0.03"; size.max = "0.2"; size.step = "0.002"; size.setAttribute("aria-label", "Size");
  const ta = h("textarea", "stc-ta"); ta.maxLength = 200; ta.rows = 1; ta.spellcheck = true; ta.setAttribute("aria-label", "Text"); ta.enterKeyHint = "enter";
  const tools = h("div", "stc-tools");
  const fonts = h("div", "stc-fonts"), cols = h("div", "stc-cols");
  for (const F of FONTS) { const b = h("button", "stc-font", F.name); b.type = "button"; b.dataset.k = F.k; b.style.fontFamily = F.fam; b.style.fontWeight = String(F.w); if (F.up) b.style.textTransform = "uppercase"; fonts.append(b); }
  for (const c of COLORS) { const b = h("button", "stc-col"); b.type = "button"; b.dataset.c = c; b.style.background = c; b.setAttribute("aria-label", "Colour " + c); cols.append(b); }
  tools.append(fonts, cols);
  const edMid = h("div", "stc-edmid"); edMid.append(ta);
  ed.append(edTop, size, edMid, tools);
  root.append(stage, top, bin, bot, ed);
  document.body.append(root);
  requestAnimationFrame(() => root.classList.add("open"));

  let fw = 0, fh = 0, editing = null, closed = false, sharing = false;
  const els = new Map();
  /** The picture as big as fits, 9:16; the text sized to it. */
  function fitFrame() {
    const r = stage.getBoundingClientRect();
    fw = Math.max(1, Math.min(r.width, (r.height * 9) / 16)); fh = (fw * 16) / 9;
    frame.style.width = fw + "px"; frame.style.height = fh + "px";
    for (const L of layers) paintText(els.get(L), L, fw);
  }
  const paint = (L) => paintText(els.get(L), L, fw);

  // ------------------------------------------------------------------ typing
  function styleTa() {
    const L = editing; if (!L) return;
    const s = looks(L);
    Object.assign(ta.style, {
      fontFamily: s.F.fam, fontWeight: String(s.F.w), textTransform: s.F.up ? "uppercase" : "none", color: s.fill,
      fontSize: `${clamp(L.size * fw, 20, 54)}px`, background: s.back || "transparent",
      textShadow: s.glow ? `0 0 0.06em ${s.glow}, 0 0 0.25em ${s.glow}, 0 0 0.6em ${s.glow}` : s.shadow ? "0 0.03em 0.2em rgba(0, 0, 0, 0.45)" : "none",
    });
    fonts.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.k === L.font));
    cols.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.c === L.color));
    boxB.dataset.bg = String(L.bg); boxB.classList.toggle("on", !!L.bg);
    size.value = String(L.size);
    grow();
  }
  const grow = () => { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; };
  function edit(L) {
    editing = L;
    const el = els.get(L); if (el) el.style.visibility = "hidden";
    ta.value = L.text; ed.hidden = false; root.classList.add("typing");
    styleTa(); fitKeyboard();
    ta.focus({ preventScroll: true });
    try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch {}
  }
  function stopEdit() {
    const L = editing; if (!L) return;
    editing = null; ed.hidden = true; root.classList.remove("typing"); ta.blur();
    L.text = ta.value.split("\n").map((s) => s.replace(/\s+$/, "")).join("\n").replace(/^\n+|\n+$/g, "");
    if (!L.text.trim()) { remove(L); return; }
    let el = els.get(L);
    if (!el) { el = h("div", "stc-t"); el._L = L; els.set(L, el); texts.append(el); }
    el.style.visibility = ""; paint(L);
    // (too wide for the picture: made smaller till it fits)
    const wide = el.offsetWidth;
    if (wide > fw * 0.94) { L.size *= (fw * 0.94) / wide; paint(L); }
  }
  function remove(L) {
    const i = layers.indexOf(L); if (i >= 0) layers.splice(i, 1);
    const el = els.get(L); if (el) el.remove(); els.delete(L);
  }
  function addText(at) {
    const last = layers[layers.length - 1];
    const L = { text: "", x: 0.5, y: at ? clamp(at, 0.1, 0.9) : 0.42, size: 0.085, rot: 0, color: last ? last.color : COLORS[0], font: last ? last.font : FONTS[0].k, bg: last ? last.bg : 0 };
    layers.push(L);
    edit(L);
  }
  aa.onclick = () => { if (!editing) addText(); };
  done.onclick = () => stopEdit();
  edMid.addEventListener("pointerdown", (e) => { if (e.target === edMid) { e.preventDefault(); stopEdit(); } });
  ta.oninput = () => { if (editing) editing.text = ta.value; grow(); };
  fonts.onclick = (e) => { const b = e.target.closest("button"); if (!b || !editing) return; editing.font = b.dataset.k; styleTa(); ta.focus({ preventScroll: true }); };
  cols.onclick = (e) => { const b = e.target.closest("button"); if (!b || !editing) return; editing.color = b.dataset.c; styleTa(); ta.focus({ preventScroll: true }); };
  boxB.onclick = () => { if (!editing) return; editing.bg = (editing.bg + 1) % 3; styleTa(); ta.focus({ preventScroll: true }); };
  size.oninput = () => { if (!editing) return; editing.size = +size.value; styleTa(); };
  // (the keyboard up: what's left of the screen is where the typing goes)
  const vv = window.visualViewport;
  function fitKeyboard() { ed.style.height = vv ? `${vv.height}px` : ""; ed.style.top = vv ? `${vv.offsetTop}px` : ""; }
  if (vv) vv.addEventListener("resize", fitKeyboard);

  // ------------------------------------------------------------------ moving it
  const ptrs = new Map();
  let G = null;
  const pts = () => [...ptrs.values()];
  const overBin = (p) => { const r = bin.getBoundingClientRect(); return p.x > r.left - 16 && p.x < r.right + 16 && p.y > r.top - 16 && p.y < r.bottom + 16; };
  const pinchStart = () => {
    const [a, b] = pts(), L = G.L;
    G.pinch = { d0: Math.hypot(b.x - a.x, b.y - a.y) || 1, a0: Math.atan2(b.y - a.y, b.x - a.x), s0: L.size, r0: L.rot, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, x0: L.x, y0: L.y };
  };
  frame.addEventListener("pointerdown", (e) => {
    if (editing || sharing) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { frame.setPointerCapture(e.pointerId); } catch {}
    if (!G) {
      const el = e.target.closest(".stc-t");
      G = el ? { L: el._L, el, sx: e.clientX, sy: e.clientY, x0: el._L.x, y0: el._L.y, t0: performance.now(), moved: false }
        : { sx: e.clientX, sy: e.clientY, t0: performance.now(), moved: false };
      if (G.L) { el.classList.add("held"); texts.append(el); layers.push(...layers.splice(layers.indexOf(G.L), 1)); }
    }
    if (G.L && ptrs.size === 2) pinchStart();
  });
  frame.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId) || !G) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Math.hypot(e.clientX - G.sx, e.clientY - G.sy) > 6) G.moved = true;
    const L = G.L; if (!L) return;
    if (G.pinch && ptrs.size >= 2) {
      const [a, b] = pts(), P = G.pinch, d = Math.hypot(b.x - a.x, b.y - a.y);
      L.size = clamp((P.s0 * d) / P.d0, 0.025, 0.32);
      let r = P.r0 + Math.atan2(b.y - a.y, b.x - a.x) - P.a0;
      r = Math.atan2(Math.sin(r), Math.cos(r)); if (Math.abs(r) < 0.05) r = 0;
      L.rot = r;
      L.x = clamp(P.x0 + ((a.x + b.x) / 2 - P.mx) / fw, 0, 1); L.y = clamp(P.y0 + ((a.y + b.y) / 2 - P.my) / fh, 0, 1);
    } else if (G.moved) {
      L.x = clamp(G.x0 + (e.clientX - G.sx) / fw, 0, 1); L.y = clamp(G.y0 + (e.clientY - G.sy) / fh, 0, 1);
      root.classList.add("moving");
      const hot = overBin({ x: e.clientX, y: e.clientY });
      bin.classList.toggle("hot", hot); G.el.classList.toggle("doomed", hot);
    }
    paint(L);
  });
  const up = (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (!G) return;
    if (G.pinch && ptrs.size === 1) {
      // (one finger left: it drags on from where it is)
      const [a] = pts(); G.pinch = null; G.sx = a.x; G.sy = a.y; G.x0 = G.L.x; G.y0 = G.L.y; G.moved = true;
      return;
    }
    if (ptrs.size) return;
    const g0 = G; G = null;
    root.classList.remove("moving"); bin.classList.remove("hot");
    const quick = performance.now() - g0.t0 < 400;
    if (g0.L) {
      g0.el.classList.remove("held");
      if (g0.el.classList.contains("doomed")) { remove(g0.L); return; }
      if (!g0.moved && quick && e.type === "pointerup") edit(g0.L);
    } else if (!g0.moved && quick && e.type === "pointerup") {
      const r = frame.getBoundingClientRect();
      addText((e.clientY - r.top) / r.height);
    }
  };
  frame.addEventListener("pointerup", up);
  frame.addEventListener("pointercancel", up);
  frame.addEventListener("wheel", (e) => {
    const el = e.target.closest(".stc-t"); if (!el || editing) return;
    e.preventDefault();
    const L = el._L; L.size = clamp(L.size * Math.exp(-e.deltaY * 0.0015), 0.025, 0.32); paint(L);
  }, { passive: false });

  // ------------------------------------------------------------------ sharing, closing
  go.onclick = async () => {
    if (editing) stopEdit();
    if (sharing) return;
    if (layers.some((L) => offensive(L.text))) { err.textContent = OFFENSIVE; return; }
    err.textContent = ""; sharing = true; go.disabled = true; go.firstChild.textContent = "Sharing…";
    try {
      const pic = layers.length ? await compose(photo, layers) : photo;
      await share(pic);
      close(false); toast("Added to your story");
    } catch (e2) {
      err.textContent = (e2 && e2.message) || "Couldn't share it. Try again.";
      sharing = false; go.disabled = false; go.firstChild.textContent = "Share to your story";
    }
  };
  async function close(fromBack) {
    if (closed) return;
    if (!fromBack && !sharing && layers.length && !(await confirmDialog("Discard this story?", { text: "Your changes to it are lost.", ok: "Discard", danger: true }))) return;
    if (closed) return;
    closed = true;
    removeEventListener("resize", fitFrame); removeEventListener("keydown", onKey);
    if (vv) vv.removeEventListener("resize", fitKeyboard);
    root.classList.remove("open");
    setTimeout(() => { root.remove(); URL.revokeObjectURL(url); }, 200);
    if (!fromBack) dropLayer("storypost");
  }
  const onKey = (e) => {
    if (e.key === "Escape") { if (editing) stopEdit(); else close(false); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && editing) stopEdit();
  };
  x.onclick = () => close(false);
  addEventListener("resize", fitFrame);
  addEventListener("keydown", onKey);
  pushLayer("storypost", () => close(true));
  fitFrame();
  im.decode?.().then(fitFrame, () => {});
  return { root, layers, addText, edit, stopEdit, close, compose: () => compose(photo, layers) };
}
