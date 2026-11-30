// node test/tones.test.mjs [screenshot folder] (with node test/serve.mjs 8123 running) - the tone scope draws the real
// wave, whole cycles of it, more of them the higher the tone, and it moves as it waves; and the code system is gone
// (no Code button, an old code link just opens the library, an old locked file is turned away with a note).
import { browser } from "./cdp.mjs";
import { writeFileSync } from "node:fs";
const OUT = process.argv[2];
const b = await browser();
let fails = 0; const check = (ok, w) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${w}`); if (!ok) fails++; };
const shot = async (n) => { if (!OUT) return; const r = await b.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 390, height: 844, scale: 1.5 } }); writeFileSync(`${OUT}/${n}.png`, Buffer.from(r.result.data, "base64")); };
const unblock = `(() => { [...document.querySelectorAll('body > *')].filter(e => /Sign in to use|What should we call you/.test(e.textContent) && !e.querySelector('#app')).forEach(e => e.remove()); const a = document.getElementById('app'); if (a) a.inert = false; return 1; })()`;

// ---- the code system: gone
await b.open("http://127.0.0.1:8123/?r#code=FT1.abcdefghijklmnopqrstuvwxyz0123456789", 4000);
await b.ev(unblock);
check((await b.ev(`location.hash`)) === "#library" && !(await b.ev(`!!document.querySelector('#sheet.open')`)), "an old code link: just the library, nothing to open");
check(!(await b.ev(`!!document.getElementById('lib-code')`)), "no Code button in the Library");
const toastOf = () => b.ev(`[...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')`);
const before = await b.ev(`import('/js/library.js').then((L) => L.library.all().length)`);
await b.ev(`(async () => {
  // an old locked file: a WAV with the sealed part in a chunk of its own
  const head = new ArrayBuffer(44), v = new DataView(head), w4 = (o, t) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  const extra = new Uint8Array(200), data = 16000;
  w4(0, 'RIFF'); v.setUint32(4, 4 + 24 + 8 + data + 8 + extra.length, true); w4(8, 'WAVE'); w4(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w4(36, 'data'); v.setUint32(40, data, true);
  const ch = new Uint8Array(8); 'fT1k'.split('').forEach((c, i) => (ch[i] = c.charCodeAt(0))); new DataView(ch.buffer).setUint32(4, extra.length, true);
  const f = new File([head, new Uint8Array(data), ch, extra], 'Old song (locked).wav', { type: 'audio/wav' });
  const L = await import('/js/library.js'); await L.importFiles([f]); return 1;
})()`);
await b.sleep(500);
const t1 = await toastOf();
console.log("locked file:", t1);
check(/older version/.test(t1) && (await b.ev(`import('/js/library.js').then((L) => L.library.all().length)`)) === before, "an old locked file: a note that it can't be opened, and nothing added");
const share = await b.ev(`import('/js/share.js').then((s) => { s.openShareSheet({ what: 'song', name: () => 'x', build: async () => ({ file: new File(['x'], 'x.wav') }) }); return [...document.querySelectorAll('#sheet.open .menu-item')].map((m) => m.textContent).join(' | '); })`);
console.log("share sheet:", share);
check(share === "Send the fileAny app", "sharing a rebass: just the file (no locked file, no rebass code)");
await b.ev(`import('/js/ui.js').then((u) => (u.closeSheet(), 1))`);

// ---- the scope
await b.ev(`location.hash = '#tones', 1`); await b.sleep(1200);
const setF = async (want) => {
  // the frequency slider, moved until the number reads the frequency wanted
  let lo = 0, hi = 1000;
  for (let k = 0; k < 14; k++) {
    const mid = Math.round((lo + hi) / 2);
    const f = parseFloat(await b.ev(`(() => { const r = document.getElementById('tg-freq'); r.value = ${mid}; r.dispatchEvent(new Event('input')); return document.getElementById('tg-num').textContent; })()`));
    if (f < want) lo = mid; else hi = mid;
  }
  return parseFloat(await b.ev(`document.getElementById('tg-num').textContent`));
};
// the wave as drawn: for each column, where its line is (the middle of the bright pixels there)
const curve = () => b.ev(`(() => { const c = document.getElementById('tg-scope'), g = c.getContext('2d'), W = c.width, H = c.height, d = g.getImageData(0, 0, W, H).data, ys = [];
  for (let x = 0; x < W; x += 2) { let s = 0, n = 0; for (let y = 0; y < H; y++) { const i = (y * W + x) * 4; if (d[i + 3] > 160 && d[i + 2] > 150) { s += y; n++; } } ys.push(n ? s / n / H : null); }
  return JSON.stringify(ys); })()`);
// (whole waves across: each time the line climbs to its top part, after having been down in its bottom part)
const peaks = (ys) => { const v = ys.filter((y) => y != null), lo = Math.min(...v), hi = Math.max(...v), up = lo + (hi - lo) * 0.3, down = lo + (hi - lo) * 0.7; let n = 0, state = 0; for (const y of v) { if (state <= 0 && y < up) { n++; state = 1; } else if (state >= 0 && y > down) state = -1; } return hi - lo > 0.02 ? n : 0; };
const f20 = await setF(20);
await b.ev(`document.getElementById('tg-play').click(), 1`); await b.sleep(1200);
const a20 = JSON.parse(await curve()); await b.sleep(300); const a20b = JSON.parse(await curve());
await shot("scope_20hz");
const f40 = await setF(40); await b.sleep(900);
const a40 = JSON.parse(await curve());
await shot("scope_40hz");
const f120 = await setF(120); await b.sleep(900);
const a120 = JSON.parse(await curve());
await b.ev(`document.getElementById('tg-play').click(), 1`);
const p20 = peaks(a20), p40 = peaks(a40), p120 = peaks(a120);
console.log(`peaks on screen: ${f20} Hz ${p20}, ${f40} Hz ${p40}, ${f120} Hz ${p120}`);
check(p20 >= 1 && p20 <= 3, `20 Hz: about 2 whole waves on screen (${p20})`);
check(p40 >= 3 && p40 <= 5 && p40 > p20, `40 Hz: about 4, twice as many (${p40})`);
check(p120 >= 7 && p120 <= 9, `120 Hz: 8 (${p120})`);
const moved = a20.reduce((s, y, i) => s + (y != null && a20b[i] != null ? Math.abs(y - a20b[i]) : 0), 0) / a20.length;
console.log("moved between two looks 0.3 s apart:", moved.toFixed(3));
check(moved > 0.02, "it moves: the wave travels as it waves");
const errs = b.errors.filter((e) => !/favicon|net::ERR|Failed to load resource/.test(e));
console.log("errors:", errs.join(" | ") || "none");
check(!errs.length, "no errors");
b.close();
console.log(fails ? "FAIL" : "PASS");
