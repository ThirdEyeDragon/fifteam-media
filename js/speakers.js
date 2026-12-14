// Real door, stunt-wall and pro speakers and their published numbers (from each maker's catalog, datasheets and spec
// pages, or the retailers that carry them, named on each row), for Doors & walls: midbass, midrange, 2-way and multi-way
// coaxials, components, tweeters (dome, bullet, super tweeter) and pro compression drivers on horns, 3″ to 10″ and 6x9.
//   A size and kind give what it takes on a panel (the frame across, the hole, the depth): the maker's own cutout and
// depth where published.
//   People's own speakers (typed in) are kept on the phone with the others.

export const KINDS = {
  midbass: { name: "Midbass", short: "Midbass" },
  mid: { name: "Midrange", short: "Mid" },
  coax2: { name: "2-way", short: "2-way" },
  coax3: { name: "3-way", short: "3-way" },
  comp: { name: "Component set", short: "Component" },
  tweeter: { name: "Tweeter", short: "Tweeter" },
  horn: { name: "Horn", short: "Horn" },
};
export const SIZES = ["3", "4", "5.25", "6.5", "6x9", "8", "10", "1", "1.5"];
const SIZE_NAME = { 3: "3″", 4: "4″", 5.25: "5.25″", 6.5: "6.5″", "6x9": "6x9", 8: "8″", 10: "10″", 1: "1″", 1.5: "1.5″" };
export const sizeName = (s) => SIZE_NAME[s] || `${s}″`;

// What a size takes on a panel (inches): the frame across (w × h; a 6x9 is oval), the hole, the depth.
const FOOT = {
  3: { w: 3.4, h: 3.4, cut: 2.8, depth: 1.6 }, 4: { w: 4.4, h: 4.4, cut: 3.7, depth: 1.9 }, 5.25: { w: 5.7, h: 5.7, cut: 4.6, depth: 2.3 },
  6.5: { w: 6.9, h: 6.9, cut: 5.6, depth: 2.8 }, "6x9": { w: 9.2, h: 6.3, cut: 8.2, cutH: 5.6, depth: 3.2, oval: true },
  8: { w: 8.6, h: 8.6, cut: 7.2, depth: 3.6 }, 10: { w: 10.6, h: 10.6, cut: 9.2, depth: 4.4 },
};
const TW_FOOT = { dome: { w: 2.2, h: 2.2, cut: 1.9, depth: 1.0 }, bullet: { w: 3.6, h: 3.6, cut: 2.6, depth: 2.4 }, super: { w: 4.0, h: 4.0, cut: 2.9, depth: 2.8 }, horn: { w: 4.6, h: 4.6, cut: 3.9, depth: 4.2 } };
/** Where its sound is (relative to its sensitivity, dB): lows (about 60–250 Hz), mids (250 Hz–3.5 kHz), highs. */
const BANDS = { midbass: [0, -1, -16], mid: [-5, 0, -7], coax2: [-3, 0, 0], coax3: [-3, 0, 0.5], comp: [-2, 0, 0], tweeter: [-40, -14, 0], horn: [-40, -8, 0] };
const SIZE_LOWS = { 3: -9, 4: -6, 5.25: -3, 6.5: 0, "6x9": 1, 8: 1.5, 10: 2.5 };
// how much it beams off to the side (dB lost straight sideways, mids and highs)
const BEAM = { midbass: [2, 8], mid: [3, 9], coax2: [3, 7], coax3: [3, 7], comp: [3, 7], tweeter: [4, 8], horn: [8, 16] };

// Each row: brand, model, kind, size, power (W), sensitivity (dB) and what it was measured at ("1W", or "2.83V" / "2V"
// at the speaker's impedance: turned into 1 W here, so they all compare), ohms, tweeter type (tweeters), the cutout
// (inches; a 6x9's is its width and height) and the mounting depth (inches), and where the numbers come from. null
// where the maker doesn't publish it: the size's typical cutout or depth is used.
//   Power is the maker's continuous rating: RMS, or AES / nominal for pro drivers. PRV calls its figure "continuous
// program power (RMS)", printed here as PRV prints it.
const PRV = "PRV Audio's 2024 catalog (prvaudio.com)", DS = "ds18.com", PI = "usa.pioneer", RF = "rockfordfosgate.com", RFC = "crutchfield.com (Rockford's listing)",
  JB = "JBL's Club spec sheet and owner's manual", KI = "kicker.com", AL = "Alpine's distributors (alpine.com.au, sonicelectronix.com)", JL = "crutchfield.com (JL Audio's listing)",
  FO = "Focal's spec sheets", HE = "hertz-audio.com", BC = "B&C's datasheets (bcspeakers.com)", FA = "faitalpro.com and thomann.de", ES = "eighteensound.it datasheets",
  BY = "beyma.com", SK = "bestbuy.ca (Skar's listing)";
const LIST = [
  // ---- PRV Audio
  ["PRV Audio", "6MR600X-NDY-4", "mid", "6.5", 600, 97.5, "1W", 4, "", null, 3.09, PRV], ["PRV Audio", "6MR500-NDY-4", "mid", "6.5", 500, 96, "1W", 4, "", null, 2.91, PRV],
  ["PRV Audio", "6MR500CF-NDY-4", "mid", "6.5", 500, 96, "1W", 4, "", null, 2.91, PRV], ["PRV Audio", "6MR400-4 BULLET", "mid", "6.5", 400, 95, "1W", 4, "", null, 2.62, PRV],
  ["PRV Audio", "6MR400-NDY-4 BULLET", "mid", "6.5", 400, 95.5, "1W", 4, "", null, 2.68, PRV], ["PRV Audio", "6MR250B-4 SLIM", "mid", "6.5", 250, 93.5, "1W", 4, "", null, 2.14, PRV],
  ["PRV Audio", "6MR200A", "mid", "6.5", 200, 94, "1W", 4, "", null, 2.24, PRV], ["PRV Audio", "6MB550FT", "midbass", "6.5", 550, 94.5, "1W", 4, "", null, 3.33, PRV],
  ["PRV Audio", "6MB400", "midbass", "6.5", 400, 94, "1W", 8, "", null, 2.75, PRV], ["PRV Audio", "6MB200 v2", "midbass", "6.5", 200, 93.5, "1W", 4, "", null, 2.6, PRV],
  ["PRV Audio", "5MR450-NDY", "mid", "5.25", 450, 94, "1W", 4, "", null, 2.6, PRV], ["PRV Audio", "4MR60-NDY-4", "mid", "4", 60, 91, "1W", 4, "", null, 1.75, PRV],
  ["PRV Audio", "4MR60-4", "mid", "4", 60, 90, "1W", 4, "", null, 2.2, PRV], ["PRV Audio", "3MR40-NDY-4", "mid", "3", 40, 91, "1W", 4, "", null, 1.59, PRV],
  ["PRV Audio", "8MR600X", "mid", "8", 600, 98, "1W", 4, "", null, 3.75, PRV], ["PRV Audio", "8MR500-NDY-4 BULLET", "mid", "8", 500, 97, "1W", 4, "", null, 3.13, PRV],
  ["PRV Audio", "8MR500-4 BULLET", "mid", "8", 500, 95, "1W", 4, "", null, 3.19, PRV], ["PRV Audio", "8MR450CF-4", "mid", "8", 450, 96, "1W", 4, "", null, 3.21, PRV],
  ["PRV Audio", "8MR400B-4 SLIM", "mid", "8", 400, 93.5, "1W", 4, "", null, 2.68, PRV], ["PRV Audio", "8MB500", "midbass", "8", 500, 95, "1W", 4, "", null, 3.35, PRV],
  ["PRV Audio", "8MB700FT", "midbass", "8", 700, 97, "1W", 8, "", null, 3.64, PRV], ["PRV Audio", "8MB450 v2", "midbass", "8", 450, 93.5, "1W", 4, "", null, 3.37, PRV],
  ["PRV Audio", "10MR650A", "mid", "10", 650, 97.5, "1W", 4, "", null, 3.9, PRV], ["PRV Audio", "10W650A", "midbass", "10", 650, 97, "1W", 4, "", null, 4.3, PRV],
  ["PRV Audio", "10MR1000 PRO", "mid", "10", 1000, 100, "1W", 8, "", null, 4.31, PRV], ["PRV Audio", "69MR500-4 BULLET", "mid", "6x9", 500, 96, "1W", 4, "", null, 3.48, PRV],
  ["PRV Audio", "MT6CX580-NDY-4", "coax2", "6.5", 500, 95, "1W", 4, "", null, 3.93, PRV], ["PRV Audio", "RS65-CX", "coax2", "6.5", 80, 90, "1W", 4, "", null, 2.4, PRV],
  ["PRV Audio", "8CX380-4 SLIM", "coax2", "8", 380, 97, "1W", 4, "", null, 2.93, PRV], ["PRV Audio", "69CX380-4", "coax2", "6x9", 380, 97, "1W", 4, "", null, 3.69, PRV],
  ["PRV Audio", "RS69-CX", "coax2", "6x9", 100, 90, "1W", 4, "", null, 3.43, PRV],
  ["PRV Audio", "TW350Ti-4", "tweeter", "1", 120, 105, "1W", 4, "super", null, null, PRV], ["PRV Audio", "TW350Ti-4 SLIM", "tweeter", "1", 120, 104, "1W", 4, "super", null, null, PRV],
  ["PRV Audio", "TW400Ti-Nd-4 v2", "tweeter", "1", 120, 106, "1W", 4, "super", null, null, PRV], ["PRV Audio", "TW450Ti-Nd-4", "tweeter", "1", 120, 107, "1W", 4, "super", null, null, PRV],
  ["PRV Audio", "TW700Ti-4 SLIM", "tweeter", "1.5", 200, 105, "1W", 4, "super", null, null, PRV], ["PRV Audio", "TW150SD-4", "tweeter", "1", 120, 94, "1W", 4, "dome", null, null, PRV],
  ["PRV Audio", "TW100SD-4", "tweeter", "1", 100, 92, "1W", 4, "dome", null, null, PRV],
  ["PRV Audio", "D270Ph-S", "horn", "1", 150, 107.5, "1W", 8, "horn", null, null, PRV], ["PRV Audio", "D275Ph-S", "horn", "1", 200, 107, "1W", 8, "horn", null, null, PRV],
  ["PRV Audio", "D280Ti-S", "horn", "1", 160, 109, "1W", 8, "horn", null, null, PRV], ["PRV Audio", "D250Ti-S", "horn", "1", 100, 105, "1W", 8, "horn", null, null, PRV],
  // ---- DS18
  ["DS18", "PRO-X6.4BM", "mid", "6.5", 250, 96, "1W", 4, "", 5.7, 2.58, DS], ["DS18", "PRO-X6.4M", "mid", "6.5", 250, 95, "1W", 4, "", null, 2.58, DS],
  ["DS18", "6XL650N-4", "mid", "6.5", 325, 98.5, "1W", 4, "", 5.9, 2.83, DS], ["DS18", "PRO-X8M", "mid", "8", 275, 97, "1W", 8, "", 7.16, 3.38, DS],
  ["DS18", "PRO-X8.4BM", "mid", "8", 275, 97, "1W", 4, "", 7.16, 3.2, DS], ["DS18", "PRO-SM8.4", "mid", "8", 250, 97, "1W", 4, "", 7, 2.5, DS],
  ["DS18", "PRO-HY6.4MSL", "coax2", "6.5", 150, 97, "1W", 4, "", 5.65, 2.82, DS], ["DS18", "PRO-ZT6", "coax2", "6.5", 225, 96, "1W", 4, "", null, 3, DS],
  ["DS18", "PRO-TW1L", "tweeter", "1", 120, 103, "1W", 4, "bullet", null, null, DS], ["DS18", "PRO-TWX2", "tweeter", "1", 120, 103.5, "1W", 4, "bullet", 2.83, 2.56, DS],
  ["DS18", "PRO-TW120B", "tweeter", "1", 60, 103, "1W", 4, "bullet", 2.83, 1.65, DS], ["DS18", "PRO-TWX6", "tweeter", "1.5", 120, 112, "1W", 8, "super", 3.5, 2.5, DS],
  ["DS18", "PRO-TWN5", "tweeter", "1", 100, 107, "1W", 4, "super", 2.75, 1.27, DS], ["DS18", "ZXI-T1", "tweeter", "1", 50, 92, "1W", 4, "dome", 1.89, 0.78, DS],
  ["DS18", "CXT", "tweeter", "1", 30, 87, "1W", 4, "dome", 1.92, 0.7, DS],
  // ---- Skar Audio
  ["Skar Audio", "FSX65-4", "mid", "6.5", 150, 92.5, "1W", 4, "", 5.75, 2.64, SK], ["Skar Audio", "FSX65-8", "mid", "6.5", 150, 91.5, "1W", 8, "", null, null, SK],
  ["Skar Audio", "FSX8-4", "mid", "8", 150, 94.5, "1W", 4, "", null, null, SK], ["Skar Audio", "FSX10-8", "mid", "10", 150, 95.8, "1W", 8, "", null, null, SK],
  // ---- pro drivers: B&C, Faital Pro, Eighteen Sound, Beyma
  ["B&C", "6NDL38", "mid", "6.5", 150, 92, "1W", 8, "", null, null, BC], ["B&C", "8NDL51-4", "mid", "8", 150, 94, "1W", 4, "", null, null, BC],
  ["B&C", "8PE21", "midbass", "8", 200, 98, "1W", 8, "", null, null, BC], ["B&C", "10NDL64", "midbass", "10", 250, 97, "1W", 8, "", null, null, BC],
  ["B&C", "DE250", "horn", "1", 60, 108.5, "1W", 8, "horn", null, null, BC],
  ["Faital Pro", "6FE200", "mid", "6.5", 130, 95, "1W", 8, "", null, null, FA], ["Faital Pro", "8PR200", "midbass", "8", 200, 95, "1W", 8, "", null, null, FA],
  ["Faital Pro", "10PR310", "midbass", "10", 300, 98, "1W", 8, "", null, null, FA],
  ["Eighteen Sound", "6ND410", "mid", "6.5", 180, 102, "1W", 8, "", null, null, ES], ["Eighteen Sound", "8NMB420", "midbass", "8", 280, 95, "1W", 8, "", null, null, ES],
  ["Eighteen Sound", "10NMB420", "midbass", "10", 350, 99, "1W", 8, "", null, null, ES],
  ["Beyma", "6MI100", "mid", "6.5", 250, 94, "2.83V", 8, "", null, null, BY], ["Beyma", "6MCF200Nd", "mid", "6.5", 200, 97, "2.83V", 8, "", null, null, BY],
  ["Beyma", "8MI100", "mid", "8", 250, 96, "2.83V", 8, "", null, null, BY], ["Beyma", "8MC500Nd", "mid", "8", 500, 98, "2.83V", 8, "", null, null, BY],
  ["Beyma", "8P300Fe/N", "midbass", "8", 300, 94, "2.83V", 8, "", null, null, BY], ["Beyma", "10G40", "midbass", "10", 400, 95, "2.83V", 8, "", null, null, BY],
  ["Beyma", "10MI100", "mid", "10", 350, 98, "2.83V", 8, "", null, null, BY], ["Beyma", "10MC700Nd", "mid", "10", 700, 97, "2.83V", 8, "", null, null, BY],
  ["Beyma", "CD-11Nd", "horn", "1", 70, 111, "2.83V", 8, "horn", null, null, BY], ["Beyma", "CP-385Nd", "horn", "1", 70, 109, "2.83V", 8, "horn", null, null, BY],
  ["Beyma", "CD-10Fe/N", "horn", "1", 70, 109, "2.83V", 8, "horn", null, null, BY],
  // ---- coaxials and components (the speakers most doors come with, and their upgrades)
  ["Pioneer", "TS-A653FH", "coax2", "6.5", 75, 91, "1W", 4, "", null, null, PI], ["Pioneer", "TS-A1681F", "coax3", "6.5", 80, 91, "1W", 4, "", null, null, PI],
  ["Pioneer", "TS-G1620F", "coax2", "6.5", 40, 89, "1W", 4, "", 5, 1.63, PI], ["Pioneer", "TS-D65F", "coax2", "6.5", 90, 85, "1W", 4, "", null, null, PI],
  ["Pioneer", "TS-Z65F", "coax2", "6.5", 110, 85, "1W", 4, "", null, null, PI], ["Pioneer", "TS-A6991FH", "coax3", "6x9", 150, 93, "1W", 4, "", null, null, PI],
  ["Pioneer", "TS-A6971F", "coax3", "6x9", 100, 92, "1W", 4, "", null, null, PI], ["Pioneer", "TS-A6961F", "coax3", "6x9", 90, 92, "1W", 4, "", [8.75, 6], 2.88, PI],
  ["Pioneer", "TS-F6935R", "coax3", "6x9", 30, 88, "1W", 4, "", [8.75, 6], 2.63, PI], ["Pioneer", "TS-6900PRO", "coax2", "6x9", 100, 92, "1W", 4, "", [8.75, 6], 3.5, PI],
  ["Rockford Fosgate", "R165X3", "coax3", "6.5", 45, 91, "1W", 4, "", null, 2.15, RF], ["Rockford Fosgate", "R169X3", "coax3", "6x9", 65, 90, "1W", 4, "", null, 2.85, RF],
  ["Rockford Fosgate", "R169X2", "coax2", "6x9", 65, 90, "1W", 4, "", null, 2.85, RF], ["Rockford Fosgate", "R1675-S", "comp", "6.5", 40, 89, "1W", 4, "", null, 2.0, RF],
  ["Rockford Fosgate", "P1650", "coax2", "6.5", 55, 88, "1W", 4, "", null, 2.31, RFC], ["Rockford Fosgate", "T1650", "coax2", "6.5", 75, 88, "1W", 4, "", null, 2.52, RFC],
  ["JBL", "Club 64", "coax2", "6.5", 60, 93, "2.83V", 3, "", null, null, JB], ["JBL", "Club 6520", "coax2", "6.5", 50, 92, "2.83V", 3, "", null, 1.81, JB],
  ["JBL", "Club 9632", "coax3", "6x9", 85, 93, "2.83V", 3, "", null, 3.13, JB],
  ["Kicker", "KSC650", "coax2", "6.5", 100, 90, "1W", 4, "", null, 1.81, KI], ["Kicker", "CSC654", "coax2", "6.5", 100, 90, "1W", 4, "", null, 1.69, KI],
  ["Kicker", "DSC650", "coax2", "6.5", 60, 90, "1W", 4, "", null, 1.69, KI],
  ["Alpine", "S2-S65", "coax2", "6.5", 80, 88, "1W", 4, "", 5.07, 2.27, AL], ["Alpine", "R2-S65", "coax2", "6.5", 100, 88, "1W", 4, "", null, 2.5, AL],
  ["JL Audio", "C2-650x", "coax2", "6.5", 60, 91, "1W", 4, "", null, null, JL], ["JL Audio", "C1-650x", "coax2", "6.5", 50, 90.5, "1W", 4, "", null, 2.13, JL],
  ["Focal", "ACX 165", "coax2", "6.5", 60, 91.5, "2.83V", 4, "", null, null, FO], ["Focal", "ACX 165 S", "coax2", "6.5", 55, 91, "2.83V", 4, "", null, 1.91, FO],
  ["Focal", "ICU 165", "coax2", "6.5", 70, 93, "2.83V", 4, "", null, 1.92, FO],
  ["Hertz", "DCX 165.3", "coax2", "6.5", 60, 93, "2.83V", 4, "", null, null, HE],
];
// typical ones of each kind and size (for someone who hasn't picked a make yet): the middle of the real ones above
const TYPICAL = [
  ["midbass", "6.5", 300, 94, 4], ["midbass", "8", 400, 95, 4], ["midbass", "10", 400, 97, 8],
  ["mid", "3", 40, 90, 4], ["mid", "4", 60, 90, 4], ["mid", "5.25", 200, 93, 4], ["mid", "6.5", 250, 95, 4], ["mid", "8", 300, 96, 4],
  ["coax2", "6.5", 60, 89, 4], ["coax2", "8", 150, 92, 4], ["coax3", "6.5", 60, 90, 4], ["coax3", "6x9", 90, 91, 4], ["coax2", "6x9", 100, 91, 4],
  ["comp", "6.5", 60, 89, 4], ["tweeter", "1", 60, 91, 4, "dome"], ["tweeter", "1", 100, 103, 4, "bullet"], ["tweeter", "1", 120, 105, 4, "super"], ["horn", "1", 100, 107, 8, "horn"],
];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// (a sensitivity at 2.83 V or 2 V turned into one at 1 W: the power that voltage puts into the speaker's impedance)
const at1W = (sens, ref, ohms) => +(ref === "2.83V" ? sens - 10 * Math.log10(8 / ohms) : ref === "2V" ? sens - 10 * Math.log10(4 / ohms) : sens).toFixed(1);
function make(brand, model, kind, size, rms, sens, ohms, tw, id, cut = null, depth = null, src = "") {
  const isTw = kind === "tweeter" || kind === "horn";
  let f = isTw ? TW_FOOT[tw || (kind === "horn" ? "horn" : "dome")] : FOOT[size] || FOOT["6.5"];
  // (a component set: its woofer, and its tweeter beside it)
  if (kind === "comp") f = { ...f, w: f.w + 2.8 };
  f = { ...f };
  if (Array.isArray(cut)) { f.cut = cut[0]; f.cutH = cut[1]; } else if (cut) { f.cut = cut; if (!f.oval) f.cutH = cut; }
  if (depth) f.depth = depth;
  const b = BANDS[kind].slice();
  if (!isTw) b[0] += SIZE_LOWS[size] || 0;
  // (a dome is a soft tweeter: less of the highs than a bullet's, and far less in the mids)
  if (tw === "dome") b[1] -= 4;
  return { id: id || slug(`${brand}-${model}`), brand, model, kind, size: String(size), rms, sens, ohms, tw: isTw ? tw || (kind === "horn" ? "horn" : "dome") : "", w: f.w, h: f.h, cut: f.cut, cutH: f.cutH || f.cut, depth: f.depth, oval: !!f.oval, bands: b, beam: BEAM[kind], src };
}
export const SPEAKERS = [
  ...LIST.map(([brand, model, kind, size, rms, sens, ref, ohms, tw, cut, depth, src]) => make(brand, model, kind, size, rms, at1W(sens, ref, ohms), ohms, tw, "", cut, depth, src)),
  ...TYPICAL.map(([kind, size, rms, sens, ohms, tw]) => make("Typical", `${sizeName(size)} ${tw && kind === "tweeter" ? { dome: "dome tweeter", bullet: "bullet tweeter", super: "super tweeter" }[tw] : KINDS[kind].name.toLowerCase()}`, kind, size, rms, sens, ohms, tw, `typical-${kind}-${slug(size)}${tw ? "-" + tw : ""}`)),
];

// ---------------------------------------------------------------------------------------------------- your own
const MINE = "fifteam-myspeakers";
export function mySpeakers() {
  try { return (JSON.parse(localStorage.getItem(MINE) || "[]") || []).filter((x) => x && x.id && KINDS[x.kind]).map((x) => make(x.brand || "Mine", x.model || "Speaker", x.kind, x.size, +x.rms || 50, +x.sens || 90, +x.ohms || 4, x.tw, x.id)); } catch { return []; }
}
export function saveMySpeaker(x) {
  const list = mySpeakers().filter((y) => y.id !== x.id).map(({ id, brand, model, kind, size, rms, sens, ohms, tw }) => ({ id, brand, model, kind, size, rms, sens, ohms, tw }));
  list.unshift({ id: x.id || "mine-" + Date.now().toString(36), brand: x.brand || "Mine", model: String(x.model || "Speaker").slice(0, 40), kind: x.kind, size: String(x.size), rms: +x.rms, sens: +x.sens, ohms: +x.ohms, tw: x.tw || "" });
  try { localStorage.setItem(MINE, JSON.stringify(list.slice(0, 60))); } catch {}
  return list[0].id;
}
export function deleteMySpeaker(id) {
  const list = mySpeakers().filter((y) => y.id !== id).map(({ id, brand, model, kind, size, rms, sens, ohms, tw }) => ({ id, brand, model, kind, size, rms, sens, ohms, tw }));
  try { localStorage.setItem(MINE, JSON.stringify(list)); } catch {}
}
export const allSpeakers = () => [...mySpeakers(), ...SPEAKERS];
export function speaker(id) { return allSpeakers().find((s) => s.id === id) || SPEAKERS.find((s) => s.id === "typical-mid-6-5"); }
/** "6.5″ midrange · 250 W · 98 dB" */
export const specLine = (s) => `${s.kind === "tweeter" || s.kind === "horn" ? (s.tw === "horn" ? "Horn" : { dome: "Dome", bullet: "Bullet", super: "Super tweeter" }[s.tw] || "Tweeter") : `${sizeName(s.size)} ${KINDS[s.kind].short.toLowerCase()}`} · ${s.rms} W · ${s.sens} dB · ${s.ohms} Ω`;
export const nameOf = (s) => (s.brand === "Typical" ? s.model.replace(/^./, (c) => c.toUpperCase()) : `${s.brand} ${s.model}`);
