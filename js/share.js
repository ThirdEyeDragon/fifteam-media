// Sharing a finished rebass or tone: the file itself, handed to the phone's share sheet (or saved to the phone when it
// can't be shared). Also: spotting a locked file from an older version of the app (they can't be opened any more), and
// a song file's fingerprint (Rebass keeps a song's separated bass under it).
import { toast, openSheet } from "./ui.js";
import { SHARE_MAX, sizeText, saveFile } from "./export.js";

// ---------------------------------------------------------------------------------------------------- old locked files
const TAG = "fT1k";
/** Where a locked file's sealed part sits, or null if it isn't one. */
export async function lockedPart(file) {
  if (!file || file.size < 64) return null;
  const head = new DataView(await file.slice(0, 12).arrayBuffer());
  const s4 = (dv, o) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
  if (s4(head, 0) !== "RIFF" || s4(head, 8) !== "WAVE") return null;
  let o = 12;
  while (o + 8 <= file.size) {
    const dv = new DataView(await file.slice(o, o + 8).arrayBuffer());
    const id = s4(dv, 0), len = dv.getUint32(4, true);
    if (id === TAG) return { start: o + 8, len };
    o += 8 + len + (len & 1);
  }
  return null;
}
/** The fingerprint of a song file: the start of its SHA-256. */
export async function fingerprint(blob) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));
  return Array.from(h.slice(0, 10), (b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------------------------------------------- the screens
function el(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }

/** The Share sheet. opts: { what ("song" | "tone"), name, build({ maxBytes }) -> { file, fresh, swapped } }
 * build() makes the file in the chosen format, or as an MP3 (swapped) when that format would be too big to share. */
export function openShareSheet(opts) {
  openSheet((p) => {
    p.append(el(`<h3>Share ${opts.what === "tone" ? "this tone" : "your rebass"}</h3>`));
    const plain = el('<button class="menu-item"><svg><use href="#i-share"/></svg><span>Send the file<small>Any app</small></span></button>');
    p.append(plain);
    const out = el('<div class="share-out" hidden></div>');
    p.append(out);
    const busy = (b, on, label) => { b.disabled = on; if (label) b.querySelector("small").textContent = label; };
    plain.onclick = async () => {
      const t0 = Date.now();
      busy(plain, true, "Getting it ready…");
      try {
        const { file, swapped } = await opts.build({ maxBytes: SHARE_MAX });
        busy(plain, false, "Any app");
        if (swapped) toast("As a WAV it's too big to share (50 MB most), so it's going as an MP3 320.", 4500);
        await sendFile(file, opts.name(), out, t0);
      } catch (e) { busy(plain, false, "Any app"); toast("Couldn't make the file. " + (e.message || "")); }
    };
  });
}

/** Hands a file to the phone's share sheet.
 * - Over the share sheet's limit (50 MB on Android) or a phone that can't share files: saved to the phone instead.
 * - Making a file can outlast the tap that asked for it (a phone gives a tap about 5 s): then a button appears to send
 *   it with a fresh tap.
 * - The sheet closed by the person: nothing more. Any other failure: saved to the phone instead, and said so. */
export async function sendFile(file, title, out, t0 = Date.now()) {
  const instead = async (why) => {
    toast(`${why} Saving it to your phone instead, so you can send it from your files.`, 6000);
    try { await saveFile(file); } catch {}
    return "saved";
  };
  if (file.size > SHARE_MAX) return instead(`It's ${sizeText(file.size)}, more than a share sheet takes (50 MB).`);
  const can = (() => { try { return !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch { return false; } })();
  if (!can) return instead("This phone can't share files from here.");
  const go = () => navigator.share({ files: [file], title });
  const closed = (e) => e && e.name === "AbortError" && !/fail/i.test(e.message || "");
  try { await go(); return "shared"; }
  catch (e) {
    if (closed(e)) return "closed";
    const expired = e && e.name === "NotAllowedError" && (/gesture|activation/i.test(e.message || "") || Date.now() - t0 > 4000);
    const box = out || document.querySelector(".share-out");
    if (expired && box) {
      box.hidden = false;
      const b = el('<button class="btn primary block">Ready: tap to send</button>');
      b.onclick = async () => {
        b.remove();
        try { await go(); } catch (err) { if (!closed(err)) instead("Sharing didn't go through."); }
      };
      box.prepend(b);
      return "ready";
    }
    return instead("Sharing didn't go through.");
  }
}
