// node test/lyrics.test.mjs (with node test/serve.mjs 8123 running) - Live lyrics, heard from the sound itself: Whisper
// on a spoken recording (Windows' own voice, made here), its words and where each is said; the same slowed to 80% (lower
// and slower, the way a slowed rebass is) with every word landing that much later; a tone with nobody on it, nothing.
// Then in headless Edge with everything off this computer blocked: the switch in Settings, a recording named the way
// phones name rebasses played, its words over the cover filling in as they're said, the cover back while nobody's
// talking, kept for next time, nothing asked of anywhere, and gone with the switch off.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { gunzipSync } from "node:zlib";
import { pathToFileURL, fileURLToPath } from "node:url";
import { browser } from "./cdp.mjs";

let fails = 0; const check = (ok, w) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${w}`); if (!ok) fails++; };
const root = (p) => fileURLToPath(new URL("../" + p, import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "fifteam-lyr-"));

// ---- a recording to hear: two lines said by Windows' own voice (16 kHz), made here
const say = (text, file) => execFileSync("powershell", ["-NoProfile", "-Command",
  `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono); $s.SetOutputToWaveFile('${file}', $f); $s.Speak('${text}'); $s.Dispose()`]);
const readWav = (file) => { const b = readFileSync(file); let p = 12; while (b.toString("ascii", p, p + 4) !== "data") p += 8 + b.readUInt32LE(p + 4); const n = b.readUInt32LE(p + 4) / 2, x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = b.readInt16LE(p + 8 + 2 * i) / 32768; return x; };
say("Turn it up a little louder. The bass is hitting the trunk so hard tonight.", join(dir, "a.wav"));
say("We drove across the city with the windows down.", join(dir, "b.wav"));
const A = readWav(join(dir, "a.wav")), B = readWav(join(dir, "b.wav"));

// ---- the screen's lines (browser imports stood in for)
writeFileSync(join(dir, "lyrics.mjs"), readFileSync(root("js/lyrics.js"), "utf8").replace(/^import .*$/gm, "") + "\nconst $ = () => null, bus = { on() {} }, toast = () => {};\n");
const Ly = await import(pathToFileURL(join(dir, "lyrics.mjs")).href);
console.log("lines for the screen");
const W = (w, t0, t1) => ({ w, t0, t1 });
const long = Ly.linesOf([{ t0: 1, t1: 6, words: [W("We", 1, 1.2), W("drove", 1.2, 1.6), W("across", 1.6, 2), W("the", 2, 2.1), W("city", 2.1, 2.5), W("with", 3.4, 3.6), W("the", 3.6, 3.7), W("windows", 3.7, 4.2), W("down", 4.2, 4.8)] }]);
check(long.length === 2 && long[0].words.map((w) => w.w).join(" ") === "We drove across the city" && long[1].t0 === 3.4, `a long phrase split where the voice stops (${long.map((l) => l.words.map((w) => w.w).join(" ")).join(" / ")})`);
check(JSON.stringify(Ly.addCover([[0, 10], [20, 30]], 9, 21)) === "[[0,30]]" && JSON.stringify(Ly.gapsOf([[5, 10]], 20)) === "[[0,5],[10,20]]", "what's been heard and what hasn't, kept as stretches");
// a stretch heard after a jump that runs on into words already heard: only its new words kept (never the same line twice)
const over = Ly.trimTo([{ t0: 8, t1: 12, text: "a b c d", words: [W("a", 8, 9), W("b", 9, 9.8), W("c", 10.2, 11), W("d", 11, 12)] }, { t0: 13, t1: 14, words: [W("e", 13, 14)] }], [[10, 20]]);
check(over.length === 1 && over[0].words.map((x) => x.w).join(" ") === "a b" && over[0].t1 === 9.8, `a stretch running into one already heard: only its new words (${over.map((s) => s.words.map((x) => x.w).join(" ")).join(" | ")})`);

// ---- Whisper itself, in Node, on the app's own files
console.log("hearing it (Whisper, on this computer)");
const ort = await import(pathToFileURL(root("vendor/ort/ort.webgpu.min.mjs")).href);
ort.env.wasm.wasmBinary = gunzipSync(readFileSync(root("vendor/ort/ort-wasm-simd-threaded.asyncify.wasm.gz"))); ort.env.wasm.numThreads = 1; ort.env.logLevel = "error";
const { Whisper, highPass } = await import(pathToFileURL(root("js/whisper.js")).href);
const { Hearing, speedUp } = await import(pathToFileURL(root("js/hearing.js")).href);
const w = await Whisper.load(ort, { enc: gunzipSync(readFileSync(root("models/whisper-enc.onnx.gz"))), dec: gunzipSync(readFileSync(root("models/whisper-dec.onnx.gz"))), meta: JSON.parse(gunzipSync(readFileSync(root("models/whisper-base.json.gz")))) });
const hearAll = async (pcm) => { const h = new Hearing(w, highPass(Float32Array.from(pcm))); const out = []; for (let at = 0; at < h.dur - 0.5; ) { const r = await h.at(at); out.push(...r.segs); at = r.next; } return { segs: out, k: h.speed }; };
const t0 = Date.now(), plain = await hearAll(A), took = Date.now() - t0;
const words = plain.segs.flatMap((s) => s.words), text = words.map((x) => x.w).join(" ");
const trunk = words.find((x) => /trunk/i.test(x.w)), turn = words.find((x) => /turn/i.test(x.w));
check(/bass/i.test(text) && /trunk/i.test(text) && /louder/i.test(text), `the words, from the sound alone: "${text}" (${took} ms)`);
check(words.every((x, i) => x.t1 >= x.t0 && (!i || x.t0 >= words[i - 1].t0 - 0.05)) && turn && turn.t0 < 0.6 && trunk && trunk.t0 > 2 && trunk.t0 < A.length / 16000 - 0.5, `each word where it's said, in order ("Turn" ${turn && turn.t0.toFixed(2)} s, "trunk" ${trunk && trunk.t0.toFixed(2)} s)`);
// slowed to 80%, the tape way (slower and lower): every word 1.25 times as far in
const slowed = new Float32Array(Math.floor(A.length / 0.8)); for (let i = 0; i < slowed.length; i++) { const p = i * 0.8, j = Math.floor(p), f = p - j; slowed[i] = A[j] * (1 - f) + (A[j + 1] || 0) * f; }
const sl = await hearAll(slowed), trunk2 = sl.segs.flatMap((s) => s.words).find((x) => /trunk/i.test(x.w));
check(trunk && trunk2 && Math.abs(trunk2.t0 - trunk.t0 / 0.8) < 0.35, `slowed to 80%: "trunk" at ${trunk2 && trunk2.t0.toFixed(2)} s, where it's said now (${trunk && (trunk.t0 / 0.8).toFixed(2)} s), not where it was`);
check(speedUp(new Float32Array(16000), 1.25).length === 12800, "a stretch sped back up by 1.25 is 80% as long");
check(words.every((x) => x.c >= 0 && x.c <= 1) && words.filter((x) => x.c >= 0.35).length >= words.length * 0.7, `how sure it is of each word, plain speech mostly sure (${words.map((x) => `${x.w} ${x.c}`).slice(0, 6).join(", ")} ...)`);
// what came before as context: the next line heard with the words before it, still right, still where it's said
{ const ctx = plain.segs.flatMap((s) => s.ids || []), hb = new Hearing(w, highPass(Float32Array.from(B))), rb = await hb.at(0, ctx), tb = rb.segs.flatMap((s) => s.words).map((x) => x.w).join(" ");
  check(ctx.length > 5 && /windows/i.test(tb) && /city/i.test(tb), `the next line heard knowing the words before it: "${tb}"`); }
const tone = new Float32Array(16000 * 8); for (let i = 0; i < tone.length; i++) tone[i] = 0.5 * Math.sin((2 * Math.PI * 40 * i) / 16000);
const tn = await hearAll(tone);
check(!tn.segs.length, `a 40 Hz tone, nobody on it: no words made up (${tn.segs.map((s) => s.text).join(" | ") || "none"})`);

// ---- the screen, in headless Edge: nothing off this computer reachable
const gap = 9, sr = 16000, rec = new Float32Array(A.length + gap * sr + B.length); rec.set(A); rec.set(B, A.length + gap * sr);
const bEnd = (A.length + gap * sr) / sr, aDur = A.length / sr;
const b = await browser({ flags: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"] });
const asked = [];
b.on((m) => {
  if (m.method === "Target.attachedToTarget") b.send("Network.enable", {}, m.params.sessionId);
  if (m.method === "Network.requestWillBeSent") asked.push(m.params.request.url);
});
await b.send("Network.enable");
const unblock = `(() => { const s = document.createElement('style'); s.textContent = '#acct,#gate{display:none!important}'; document.head.append(s); return 1; })()`;
await b.open("http://127.0.0.1:8123/#library", 4000);
await b.ev(`localStorage.setItem('fifteam-test-premium', '1'), localStorage.removeItem('fifteam-lyrics'), location.reload(), 1`);
await b.sleep(3500); await b.ev(unblock);
const i16 = Buffer.alloc(rec.length * 2); for (let i = 0; i < rec.length; i++) i16.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(rec[i] * 32767))), 2 * i);
await b.ev(`(async () => {
  const pcm = Uint8Array.from(atob('${i16.toString("base64")}'), (c) => c.charCodeAt(0)), sr = 16000, n = pcm.length / 2, head = new ArrayBuffer(44), v = new DataView(head), w4 = (o, t) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  w4(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w4(8, 'WAVE'); w4(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w4(36, 'data'); v.setUint32(40, n * 2, true);
  const L = await import('/js/library.js'); await L.importFiles([new File([head, pcm], 'night drive 23-28 -5db.wav', { type: 'audio/wav' })]); return 1;
})()`); await b.sleep(800);
// the switch, in Settings under Radio mode
await b.ev(`document.getElementById('btn-settings').click(), 1`); await b.sleep(800);
const order = await b.ev(`[...document.querySelectorAll('.set-row')].map((r) => r.querySelector('input[type=checkbox]') ? r.querySelector('input[type=checkbox]').id : '').filter(Boolean).join(',')`);
check(/set-radio,set-lyrics/.test(order) && !(await b.ev(`document.getElementById('set-lyrics').checked`)), `Live lyrics: a switch right under Radio mode, off to start (${order})`);
await b.ev(`(() => { window.__notes = []; const art = document.getElementById('art-stage'); new MutationObserver(() => { const n = art.querySelector('.lyr-note'); if (n && n.textContent && window.__notes[window.__notes.length - 1] !== n.textContent) window.__notes.push(n.textContent); }).observe(art, { subtree: true, childList: true, characterData: true }); return 1; })()`);
await b.ev(`(() => { const c = document.getElementById('set-lyrics'); c.checked = true; c.dispatchEvent(new Event('change')); return 1; })()`); await b.sleep(500);
const toastT = await b.ev(`(document.getElementById('toast') || {}).textContent || ''`);
check(/58 MB, once/.test(toastT), `switched on, saying what it downloads the first time ("${toastT}")`);
await b.ev(`document.getElementById('sheet').classList.remove('open'), 1`); await b.sleep(300);
// played (held at the start until it's heard the first stretch, so the check doesn't race the download)
await b.ev(`(async () => { const L = await import('/js/library.js'), P = await import('/js/player.js'); const s = L.library.songs().find((x) => /night drive/.test(x.title)); location.hash = '#player'; await P.player.playFrom([s.id], s.id); P.player.pause(); return 1; })()`);
for (let i = 0; i < 240 && !(await b.ev(`import('/js/lyrics.js').then((m) => m.lyrics.state.lines.length)`)); i++) await b.sleep(500);
const notes = JSON.parse(await b.ev(`JSON.stringify(window.__notes)`)), noteGone = !(await b.ev(`!!document.querySelector('#np-lyrics .lyr-note')`));
const getting = notes.filter((n) => /^Getting lyrics ready \d+%$/.test(n));
check(getting.length >= 2 && notes.every((n) => /^Getting lyrics ready \d+%$|^Listening$/.test(n)) && noteGone, `the first time, getting it ready, then listening, on the cover, then gone ("${notes[0]}" ... "${notes[notes.length - 1]}", ${notes.length} steps)`);
const heard = JSON.parse(await b.ev(`import('/js/lyrics.js').then((m) => JSON.stringify(m.lyrics.state.lines.map((l) => ({ t0: l.t0, t1: l.t1, text: l.words.map((w) => w.w).join(' ') }))))`));
console.log("  heard:", heard.map((l) => `[${l.t0.toFixed(1)}] ${l.text}`).join(" | "));
check(heard.some((l) => /bass|base/i.test(l.text)) && heard.some((l) => /windows/i.test(l.text) && l.t0 > bEnd - 0.5), `the words, from the recording itself, the second line after the pause (${heard.length} lines)`);
const playAt = async (t) => b.ev(`import('/js/player.js').then((m) => { const a = m.player.audio; a.currentTime = ${t}; return a.play().then(() => 1); })`);
const look = async () => JSON.parse(await b.ev(`JSON.stringify({ on: document.getElementById('view-player').classList.contains('lyr-on'), rest: document.getElementById('np-lyrics').classList.contains('rest'), now: ((document.querySelector('#np-lyrics .lyr-ln.now') || {}).textContent || '').trim(), next: ((document.querySelector('#np-lyrics .lyr-ln.next') || {}).textContent || '').trim(), p: [...document.querySelectorAll('#np-lyrics .lyr-ln.now .lyr-w')].map((w) => +w.style.getPropertyValue('--p') || 0) })`));
const bass = heard.find((l) => /bass|base/i.test(l.text)) || { t0: 2 };
await playAt(Math.max(0, bass.t0 + 0.6)); await b.sleep(250);
const v1 = await look();
check(v1.on && !v1.rest && /bass|base/i.test(v1.now), `while it's said: the line over the blurred cover ("${v1.now}")`);
check(v1.p.some((p) => p >= 1) && v1.p.some((p) => p < 1), `its words filling in as they're said (${v1.p.map((p) => p.toFixed(1)).join(" ")})`);
await playAt(aDur + 3); await b.sleep(400);
const v2 = await look();
check(!v2.on && v2.rest, "nobody talking for a while: the words step aside, the cover sharp again");
const win = heard.find((l) => /windows|drove/i.test(l.text)) || { t0: bEnd };
await playAt(win.t0 - 0.6); await b.sleep(250);
const v3 = await look();
check(v3.on && /windows|drove|city/i.test(v3.now), `just before the next line: back, the line in place ("${v3.now}")`);
// moved around the song: the line shown is always the one at the playhead (forward, back, paused, played again)
const expectAt = (t) => { let r = null; for (const l of heard) if (l.t0 <= t + 0.08) r = l; return r; };
// (the playhead read a frame after the screen was drawn: either side of a line's start, either line is right)
const fits = (s) => [0, -0.12, 0.12].some((d) => { const w = expectAt(s.t + d); return !!w && s.n === 1 && s.now === w.text; });
const atNow = async () => JSON.parse(await b.ev(`import('/js/player.js').then((m) => JSON.stringify({ t: m.player.audio.currentTime, now: ((document.querySelector('#np-lyrics .lyr-ln.now') || {}).textContent || '').replace(/\\s+/g, ' ').trim(), n: document.querySelectorAll('#np-lyrics .lyr-ln.now').length, sing: [...document.querySelectorAll('#np-lyrics .lyr-ln.now .lyr-w')].map((w) => w.className.includes('sung') ? 2 : w.className.includes('sing') ? 1 : 0).join('') }))`));
const seekTo = async (t) => b.ev(`import('/js/player.js').then((m) => { m.player.audio.currentTime = ${t}; return 1; })`);
let syncOk = true; const syncLog = [];
for (const [what, t, pause] of [["forward", win.t0 + 0.9, false], ["back", bass.t0 + 0.7, false], ["forward, paused", win.t0 + 1.2, true], ["back, paused", bass.t0 + 0.4, true]]) {
  if (pause) await b.ev(`import('/js/player.js').then((m) => m.player.pause()).then(() => 1)`);
  await seekTo(t); await b.sleep(350);
  const s = await atNow(), want = expectAt(s.t), ok = fits(s);
  syncOk &&= ok; syncLog.push(`${what} ${s.t.toFixed(1)} s: "${s.now}"${ok ? "" : ` (wanted "${want && want.text}")`}`);
  if (pause) {
    await b.sleep(700); const s2 = await atNow(), still = s2.now === s.now && s2.sing === s.sing && Math.abs(s2.t - s.t) < 0.01;
    await b.ev(`import('/js/player.js').then((m) => m.player.audio.play()).then(() => 1)`); await b.sleep(500);
    const s3 = await atNow(), on = fits(s3);
    syncOk &&= still && on; syncLog.push(`held while paused${still ? "" : ` NOT (${s.sing} -> ${s2.sing})`}, played on ${s3.t.toFixed(1)} s: "${s3.now}"${on ? "" : " WRONG"}`);
  }
}
check(syncOk, `moved around the song, the line shown is always the one being said (${syncLog.join("; ")})`);
const sg = await atNow();
check(/^2*1?0*$/.test(sg.sing), `words behind the voice sung, the one being said lit, the rest waiting (${sg.sing})`);
await b.ev(`import('/js/player.js').then((m) => m.player.pause()).then(() => 1)`);
for (let i = 0; i < 120 && !(await b.ev(`import('/js/lyrics.js').then((m) => m.lyrics.state.done)`)); i++) await b.sleep(500);
await b.sleep(1200);
// kept: played again, there at once
await b.ev(`(async () => { const L = await import('/js/library.js'), P = await import('/js/player.js'); const s = L.library.songs().find((x) => /night drive/.test(x.title)); await P.player.playFrom([s.id], s.id); P.player.pause(); return 1; })()`);
await b.sleep(700);
check(await b.ev(`import('/js/lyrics.js').then((m) => m.lyrics.state.done && m.lyrics.state.lines.some((l) => l.words.some((w) => /bass|base/i.test(w.w))))`), "played again: the words there at once, kept on the phone");
// another song: nothing of this one's words carried over
await b.ev(`(async () => { const L = await import('/js/library.js'), P = await import('/js/player.js'); let s = L.library.songs().find((x) => !/night drive/.test(x.title)); if (!s) { const n = 32000, head = new ArrayBuffer(44), v = new DataView(head), w4 = (o, t) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, t.charCodeAt(i)); }; w4(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w4(8, 'WAVE'); w4(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w4(36, 'data'); v.setUint32(40, n * 2, true); await L.importFiles([new File([head, new Uint8Array(n * 2)], 'quiet one.wav', { type: 'audio/wav' })]); s = L.library.songs().find((x) => !/night drive/.test(x.title)); } await P.player.playFrom([s.id], s.id); P.player.pause(); return 1; })()`); await b.sleep(400);
check(await b.ev(`import('/js/lyrics.js').then((m) => !m.lyrics.state.lines.some((l) => l.words.some((w) => /bass|windows/i.test(w.w))) && !document.querySelector('#np-lyrics .lyr-ln'))`), "the next song: none of the last one's words carried over");
// when it can't: said on the cover and in Settings, not left on "loading"
const failT = JSON.parse(await b.ev(`import('/js/lyrics.js').then((m) => { m.lyrics.state.w.onmessage({ data: { type: 'fail', why: 'download', msg: 'test' } }); return JSON.stringify({ note: ((document.querySelector('#np-lyrics .lyr-note') || {}).textContent || '').trim(), status: m.lyricsStatus() }); })`));
check(/couldn't download/i.test(failT.note) && /test/.test(failT.status), `when it can't get going, it says so ("${failT.note}" / "${failT.status}")`);
// (the app's own services, tried in the background and blocked here, are the only things off this computer it reaches
// for; only their names are shown)
const hostOf = (u) => { try { return new URL(u).host; } catch { return ""; } };
const own = /^(fonts\.googleapis\.com|fonts\.gstatic\.com|[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev|discord\.com)$/;
const outside = [...new Set(asked.filter((u) => /^https?:/.test(u) && !u.startsWith("http://127.0.0.1:8123/")).map(hostOf))];
check(outside.every((x) => own.test(x)) && !outside.some((x) => /lrclib|lyric|musixmatch|genius|shazam|acrcloud|audd/i.test(x)), `nothing asked of anywhere for the words, by name or by sound (off this computer only the app's own services, all blocked: ${outside.join(", ") || "none"})`);
// off
await b.ev(`import('/js/lyrics.js').then((m) => m.setLyrics(false)).then(() => 1)`); await b.sleep(300);
check(!(await b.ev(`document.getElementById('view-player').classList.contains('lyr-on') || !!document.querySelector('#np-lyrics .lyr-ln')`)), "switched off: gone, the cover as it was");
const errs = b.errors.filter((e) => !/favicon|ERR_NAME_NOT_RESOLVED|net::|Failed to fetch[\s\S]*sw\.js/i.test(e));
check(!errs.length, `no errors (${errs.slice(0, 3).join(" | ") || "none"})`);
b.close();
rmSync(dir, { recursive: true, force: true });
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
