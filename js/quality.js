// What a song file is, read from the file itself: lossless (FLAC, WAV, AIFF, Apple Lossless) with its bit depth and
// sample rate, or lossy (MP3, AAC, Opus, Vorbis) with its bitrate where it says. Shown in the library and the player.
// Only the start and end of the file are read (an M4A can keep its description at the end).

const u32be = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u32le = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const u16le = (b, i) => b[i] | (b[i + 1] << 8);
const u16be = (b, i) => (b[i] << 8) | b[i + 1];
const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));
const find = (b, s) => { const t = [...s].map((c) => c.charCodeAt(0)); outer: for (let i = 0; i + t.length <= b.length; i++) { for (let k = 0; k < t.length; k++) if (b[i + k] !== t[k]) continue outer; return i; } return -1; };
/** An IEEE 754 80-bit float (AIFF's sample rate). */
function ext80(b, i) {
  const exp = ((b[i] & 0x7f) << 8) | b[i + 1], hi = u32be(b, i + 2), lo = u32be(b, i + 6);
  if (!exp && !hi && !lo) return 0;
  return (hi * Math.pow(2, exp - 16383 - 31) + lo * Math.pow(2, exp - 16383 - 63)) * (b[i] & 0x80 ? -1 : 1);
}
// MP3 bitrates (MPEG-1 layer III / MPEG-2 layer III), kbps
const MP3_K1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], MP3_K2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

/** { lossless, codec, bits, rate (Hz), ch, kbps } for a file (a Blob), or null if it can't tell. */
export async function qualityOf(blob, name = "", type = "") {
  try {
    const head = new Uint8Array(await blob.slice(0, 262144).arrayBuffer());
    const tail = blob.size > 262144 ? new Uint8Array(await blob.slice(Math.max(262144, blob.size - 262144)).arrayBuffer()) : new Uint8Array(0);
    const sig = ascii(head, 0, 4);
    // FLAC (maybe after an ID3 tag)
    let fl = sig === "fLaC" ? 0 : sig.startsWith("ID3") ? find(head.subarray(0, 65536), "fLaC") : -1;
    if (fl >= 0) {
      const s = fl + 8, rate = (head[s + 10] << 12) | (head[s + 11] << 4) | (head[s + 12] >> 4), ch = ((head[s + 12] >> 1) & 7) + 1, bits = (((head[s + 12] & 1) << 4) | (head[s + 13] >> 4)) + 1;
      return { lossless: true, codec: "FLAC", bits, rate, ch };
    }
    // WAV
    if (sig === "RIFF" && ascii(head, 8, 4) === "WAVE") {
      const f = find(head.subarray(0, 4096), "fmt ");
      if (f >= 0) {
        const fmt = u16le(head, f + 8), ch = u16le(head, f + 10), rate = u32le(head, f + 12), bits = u16le(head, f + 22);
        const sub = fmt === 0xfffe ? u16le(head, f + 32) : fmt;
        if (sub === 1 || sub === 3) return { lossless: true, codec: sub === 3 ? "WAV (float)" : "WAV", bits, rate, ch };
        return { lossless: false, codec: "WAV", rate, ch };
      }
    }
    // AIFF
    if (sig === "FORM" && /^AIF[FC]$/.test(ascii(head, 8, 4))) {
      const c = find(head.subarray(0, 8192), "COMM");
      if (c >= 0) return { lossless: true, codec: "AIFF", ch: u16be(head, c + 8), bits: u16be(head, c + 14), rate: Math.round(ext80(head, c + 16)) };
    }
    // MP4 / M4A: Apple Lossless, or AAC
    if (ascii(head, 4, 4) === "ftyp") {
      const both = [head, tail];
      for (const b of both) {
        const a = find(b, "alac");
        if (a >= 0) {
          // (the ALAC sample entry: its own 'alac' config follows, with the bit depth and rate)
          const cfg = find(b.subarray(a + 4), "alac");
          if (cfg >= 0) { const k = a + 4 + cfg + 4 + 4; return { lossless: true, codec: "ALAC", bits: b[k + 5], ch: b[k + 9], rate: u32be(b, k + 20) }; }
          return { lossless: true, codec: "ALAC" };
        }
      }
      for (const b of both) { if (find(b, "mp4a") >= 0) return { lossless: false, codec: "AAC" }; }
      return null;
    }
    // Ogg: Opus or Vorbis (lossy), or FLAC in Ogg
    if (sig === "OggS") {
      if (find(head.subarray(0, 512), "OpusHead") >= 0) return { lossless: false, codec: "Opus" };
      if (find(head.subarray(0, 512), "FLAC") >= 0) return { lossless: true, codec: "FLAC" };
      return { lossless: false, codec: "Vorbis" };
    }
    // MP3: the first frame's header (after any ID3 tag)
    let i = 0;
    if (sig.startsWith("ID3")) i = 10 + ((head[6] & 0x7f) << 21 | (head[7] & 0x7f) << 14 | (head[8] & 0x7f) << 7 | (head[9] & 0x7f));
    for (; i + 4 < head.length; i++) {
      if (head[i] === 0xff && (head[i + 1] & 0xe6) === 0xe2) {
        const v1 = (head[i + 1] & 0x18) === 0x18, k = (head[i + 2] >> 4) & 15, r = (head[i + 2] >> 2) & 3;
        if (k === 0 || k === 15 || r === 3) continue;
        const rates = v1 ? [44100, 48000, 32000] : [22050, 24000, 16000];
        // (a VBR file says so in its first frame)
        const vbr = find(head.subarray(i, i + 200), "Xing") >= 0 || find(head.subarray(i, i + 200), "VBRI") >= 0;
        return { lossless: false, codec: "MP3", rate: rates[r], kbps: vbr ? 0 : (v1 ? MP3_K1 : MP3_K2)[k] };
      }
    }
    if (/flac/i.test(type) || /\.flac$/i.test(name)) return { lossless: true, codec: "FLAC" };
    if (/wav/i.test(type) || /\.wav$/i.test(name)) return { lossless: true, codec: "WAV" };
    return null;
  } catch { return null; }
}
/** "FLAC · 24-bit · 96 kHz", "MP3 · 320 kbps", "AAC" … */
export function qualityText(q) {
  if (!q) return "";
  const parts = [q.codec];
  if (q.bits) parts.push(`${q.bits}-bit`);
  if (q.rate) parts.push(`${+(q.rate / 1000).toFixed(1)} kHz`);
  if (!q.lossless && q.kbps) parts.push(`${q.kbps} kbps`);
  return parts.join(" · ");
}
/** The file's kind as the player should be told it (so it decodes it as what it is). */
export function mimeFor(q, fallback) {
  if (!q) return fallback;
  return { FLAC: "audio/flac", WAV: "audio/wav", "WAV (float)": "audio/wav", AIFF: "audio/aiff", ALAC: "audio/mp4", AAC: "audio/mp4", MP3: "audio/mpeg", Opus: "audio/ogg", Vorbis: "audio/ogg" }[q.codec] || fallback;
}
