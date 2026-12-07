// A headless Edge driven through the DevTools protocol (no third-party packages), for the tests that need a browser.
//   const b = await browser(); await b.open(url); await b.ev("1 + 1"); b.close();
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function browser({ flags = [], profile } = {}) {
  const port = 9600 + Math.floor(Math.random() * 300);
  const prof = profile || mkdtempSync(join(tmpdir(), "ft-"));
  // (a throwaway profile, this one's or a test's own in the temp folder: deleted when it's done)
  const own = !profile || (join(prof, "..") === join(tmpdir(), ".") && /^ft-/.test(prof.split(/[\\/]/).pop()));
  const proc = spawn(EDGE, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--no-first-run", "--enable-automation",
    "--autoplay-policy=no-user-gesture-required", "--window-size=390,844", ...flags, "about:blank"], { stdio: "ignore" });
  // (Edge starts itself again under another process, so killing the one started here isn't enough: everything using this
  // test's own profile folder is stopped, when it's closed and when the test ends, however it ends. One left running
  // would stay signed in as its phone and write over the next run's.)
  let stopped = false;
  const stop = () => {
    if (stopped) return; stopped = true;
    try { proc.kill(); } catch {}
    const name = prof.split(/[\\/]/).pop();
    if (!/^ft-[A-Za-z0-9-]+$/.test(name)) return;
    spawnSync("powershell", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -match '--headless=new' -and $_.CommandLine -like '*\\${name}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`], { stdio: "ignore" });
    // (the throwaway profile itself, once nothing is using it: a few tries, as Edge lets go of its files a moment late)
    if (own) for (let k = 0; k < 10; k++) { try { rmSync(prof, { recursive: true, force: true }); break; } catch { spawnSync(process.execPath, ["-e", "setTimeout(() => {}, 300)"]); } }
  };
  process.on("exit", stop);
  let page;
  for (let i = 0; i < 80 && !page; i++) { await sleep(200); try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch {} }
  if (!page) { proc.kill(); throw new Error("Edge didn't start"); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0; const pend = new Map(); const errors = []; const listeners = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === "Runtime.exceptionThrown") errors.push("page: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === "Runtime.consoleAPICalled" && /error|warn/.test(m.params.type)) errors.push(`console(${m.params.type}): ` + m.params.args.map((a) => a.value || a.description).join(" ").slice(0, 300));
    if (m.method === "Target.attachedToTarget") {
      // (workers too, and the workers they start)
      const sid = m.params.sessionId;
      send("Runtime.enable", {}, sid);
      send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sid);
      send("Runtime.runIfWaitingForDebugger", {}, sid);
    }
    for (const l of listeners) l(m);
  });
  const send = (method, params = {}, sessionId) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    return r.result?.result?.value;
  };
  await send("Page.enable"); await send("Runtime.enable");
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  return {
    send, ev, errors, sleep, on: (f) => listeners.push(f),
    async open(url, wait = 2500) { await send("Page.navigate", { url }); await sleep(wait); },
    close() { try { ws.close(); } catch {} stop(); },
  };
}
