// node test/storyrules.test.mjs - Stories' rules on the server (tools/bot/hub.mjs guardStories): a story is taken down
// only by whoever posted it (an admin goes through /v1/admin instead, tested in hub.test.mjs), a new one only as the
// account itself, nobody changes one once it's up, and a story over a day old can be left out by anyone. (hub.mjs runs
// on Cloudflare: its import of the runtime is left out here, and the rules, which don't use it, are tested on their own.)
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(HERE, "..", "tools", "bot", "hub.mjs"), "utf8").replace(/^import .*cloudflare:workers.*$/m, "class DurableObject {}");
const { guardStories } = await import("data:text/javascript," + encodeURIComponent(src));
let fails = 0;
const check = (ok, what) => { console.log(`  ${ok ? "ok" : "FAIL"}: ${what}`); if (!ok) fails++; };
const clone = (x) => structuredClone(x);

const ben = "benphone001", cara = "caraphone01";
const now = Date.now();
const B1 = { id: "900000000000000501", by: ben, user: "Ben", at: now - 3600e3, cap: "" };
const C1 = { id: "900000000000000502", by: cara, user: "Cara", at: now - 600e3, cap: "lot at 9" };
const OLD = { id: "900000000000000503", by: cara, user: "Cara", at: now - 25 * 3600e3, cap: "" };
const base = () => ({ v: 1, items: [B1, C1, OLD] });
/** A write: the store before, what the phone sends, who sent it; the store as it's kept (and whether it was changed). */
const write = (prev, d, who) => { d = clone(d); const fixed = guardStories(clone(prev), d, who); return { d, fixed }; };
const ids = (r) => r.d.items.map((x) => x.id).sort().join(",");
const has = (r, x) => r.d.items.some((y) => y.id === x.id);

// someone else's story: never taken down by another phone, whatever its app sends
{
  const r = write(base(), { v: 1, items: [B1, OLD] }, ben);
  check(has(r, C1) && r.fixed, "Ben's phone leaves Cara's story out: put back");
  const n = write(base(), { v: 1, items: [B1, OLD] }, "");
  check(has(n, C1) && n.fixed, "a phone that doesn't say who it is: can't take any down");
  const all = write(base(), { v: 1, items: [] }, ben);
  check(has(all, C1) && !has(all, B1) && !has(all, OLD), "everything left out by Ben: only his own goes (and the day-old one)");
}
// your own: yours to take down
{
  const r = write(base(), { v: 1, items: [C1, OLD] }, ben);
  check(!has(r, B1) && has(r, C1) && ids(r) === [C1.id, OLD.id].sort().join(","), "Ben takes his own down");
}
// over a day old: anyone's app may leave it out (the bot deletes its picture)
{
  const r = write(base(), { v: 1, items: [B1, C1] }, ben);
  check(!has(r, OLD) && !r.fixed, "a story over a day old left out by any app: fine");
}
// new ones: only as the account itself
{
  const mine = { id: "900000000000000510", by: ben, user: "Ben", at: now, cap: "" };
  const fake = { id: "900000000000000511", by: cara, user: "Cara", at: now, cap: "posted as Cara" };
  const r = write(base(), { v: 1, items: [...base().items, mine, fake] }, ben);
  check(has(r, mine) && !has(r, fake) && r.fixed, "Ben posts his own; one made out to be Cara's is refused");
  const n = write(base(), { v: 1, items: [...base().items, mine] }, "");
  check(!has(n, mine), "a phone that doesn't say who it is: can't post one");
}
// one already up: nobody changes it
{
  const edited = { ...C1, cap: "changed by Ben", by: ben };
  const r = write(base(), { v: 1, items: [B1, edited, OLD] }, ben);
  check(r.d.items.find((x) => x.id === C1.id).cap === "lot at 9" && r.d.items.find((x) => x.id === C1.id).by === cara && r.fixed, "Cara's story, changed by Ben's app: put back as it was");
}
// nothing changed: kept as sent
{
  const r = write(base(), base(), cara);
  check(!r.fixed && ids(r) === base().items.map((x) => x.id).sort().join(","), "the same list written back: nothing to fix");
}
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
