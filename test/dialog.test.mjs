// node test/dialog.test.mjs (with node test/serve.mjs 8123 running) - the app's own "are you sure?" and "type a name"
// (js/ui.js confirmDialog, textDialog), in headless Edge with everything off this computer blocked: a category renamed
// and deleted from its menu, each asked in the app's own card (never the browser's box with the site's address on it):
// its words and buttons, Escape, a tap outside and the phone's back all saying no (and leaving the menu under it open),
// Enter and the main button saying yes, and the history left as it was. Pictures of it: test/shots-dialog/ (not kept).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { browser } from "./cdp.mjs";

let fails = 0; const check = (ok, w) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${w}`); if (!ok) fails++; };
const shots = process.env.SHOTS || join(tmpdir(), "fifteam-dialog-shots"); mkdirSync(shots, { recursive: true });
const b = await browser({ flags: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"] });
// (the browser's own boxes: counted, and answered no so nothing waits on them)
let native = 0;
b.on((m) => { if (m.method === "Page.javascriptDialogOpening") { native++; b.send("Page.handleJavaScriptDialog", { accept: false }); } });
const key = async (k, code, vk) => { for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, ...(type === "keyDown" && k === "Enter" ? { text: "\r" } : {}) }); };
const shot = async (name) => { const r = await b.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(shots, name), Buffer.from(r.result.data, "base64")); };
const card = async () => JSON.parse(await b.ev(`JSON.stringify((() => { const a = document.querySelector('.ask'); if (!a) return null; const q = (s) => a.querySelector(s); return { open: a.classList.contains('open'), title: (q('.ask-t') || {}).textContent || '', text: (q('.ask-m') || {}).textContent || '', no: (q('.ask-no') || {}).textContent || '', yes: (q('.ask-yes') || {}).textContent || '', danger: q('.ask-yes').classList.contains('danger'), input: q('.ask-in') ? q('.ask-in').value : null, focus: document.activeElement === q('.ask-in') || document.activeElement === q('.ask-yes'), z: +getComputedStyle(a).zIndex, role: a.getAttribute('role') }; })())`));
const sheetOpen = () => b.ev(`document.getElementById('sheet').classList.contains('open')`);
const cats = async () => JSON.parse(await b.ev(`import('/js/categories.js').then((m) => JSON.stringify(m.categories.all().map((c) => c.name)))`));
const menu = (label) => b.ev(`(() => { const x = [...document.querySelectorAll('#sheet-panel .menu-item')].find((e) => e.textContent.trim() === ${JSON.stringify(label)}); if (!x) return 0; x.click(); return 1; })()`);
const openMenu = (name) => b.ev(`import('/js/categories.js').then((m) => { const c = m.categories.all().find((x) => x.name === ${JSON.stringify(name)}); m.editCategory(c, () => {}); return 1; })`);
const gone = async () => { for (let i = 0; i < 30 && (await b.ev(`!!document.querySelector('.ask')`)); i++) await b.sleep(50); return !(await b.ev(`!!document.querySelector('.ask')`)); };

await b.open("http://127.0.0.1:8123/#library", 4000);
// (the browser reloads it, not the page: after a reload the page asks for itself, going back from a step it pushed can
// land on the page from before the reload, kept in the back/forward cache)
await b.ev(`localStorage.setItem('fifteam-test-premium', '1'), 1`); await b.send("Page.reload", {});
await b.sleep(3500);
await b.ev(`(() => { const s = document.createElement('style'); s.textContent = '#acct,#gate{display:none!important}'; document.head.append(s); return 1; })()`);
await b.ev(`import('/js/categories.js').then((m) => m.createCategory('Late Night', [])).then(() => 1)`);
const depth0 = await b.ev(`history.length`);

console.log("typing a name");
await openMenu("Late Night"); await b.sleep(400);
await menu("Rename"); await b.sleep(350);
const r1 = await card();
await shot("rename.png");
check(r1 && r1.open && r1.role === "alertdialog" && r1.title === "Rename category" && r1.input === "Late Night" && r1.no === "Cancel" && r1.yes === "Save" && r1.focus, `the app's own card, its name in the box, ready to type (${JSON.stringify(r1)})`);
check(r1 && r1.z > 2000, `over everything, full-screen views too (z ${r1 && r1.z})`);
await b.ev(`(() => { const i = document.querySelector('.ask-in'); i.value = '  Car   Mix '; i.dispatchEvent(new Event('input')); return 1; })()`);
await key("Enter", "Enter", 13);
check((await gone()) && (await cats()).includes("Car Mix") && !(await cats()).includes("Late Night"), `Enter: saved, tidied ("Car Mix")`);
await b.sleep(400);

console.log("are you sure?");
await openMenu("Car Mix"); await b.sleep(400);
await menu("Delete category"); await b.sleep(350);
const d1 = await card();
await shot("delete.png");
check(d1 && d1.title === "Delete Car Mix?" && d1.text === "Its songs stay in your library." && d1.no === "Cancel" && d1.yes === "Delete" && d1.danger, `asks first: what, why it's safe, Cancel and Delete (in red) (${JSON.stringify(d1)})`);
await key("Escape", "Escape", 27);
check((await gone()) && (await cats()).includes("Car Mix") && (await sheetOpen()), "Escape: no; the category kept, its menu still open under it");
await menu("Delete category"); await b.sleep(350);
await b.ev(`(() => { const a = document.querySelector('.ask'), r = a.getBoundingClientRect(); a.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 5 })); return 1; })()`);
check((await gone()) && (await cats()).includes("Car Mix") && (await sheetOpen()), "a tap outside the card: no");
await menu("Delete category"); await b.sleep(350);
await b.ev(`history.back(), 1`); await b.sleep(400);
check((await gone()) && (await cats()).includes("Car Mix") && (await sheetOpen()), "the phone's back: closes only the question, the menu stays");
await menu("Delete category"); await b.sleep(350);
await b.ev(`(document.querySelector('.ask-no').click(), 1)`);
check((await gone()) && (await cats()).includes("Car Mix"), "Cancel: no");
await menu("Delete category"); await b.sleep(350);
await b.ev(`(document.querySelector('.ask-yes').click(), 1)`);
await gone(); await b.sleep(500);
check(!(await cats()).includes("Car Mix") && !(await sheetOpen()), "Delete: gone, and the menu closed");
await b.sleep(400);
const st = await b.ev(`JSON.stringify({ state: history.state, len: history.length })`), hs = JSON.parse(st);
check(!(hs.state && hs.state.ftLayer), `nothing left in the history (the phone's back goes where it did before) (${st}, ${depth0} at the start)`);
check(native === 0, `the browser's own box never shown (${native})`);
b.close();
console.log(`(pictures: ${shots})`);
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
