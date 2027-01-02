/** Records the VS Code part of the demo video: real VS Code with the packaged extension, in a window nobody sees.
 *  The clipboard is not touched. Needs Icarus Verilog. Usage: node design/video/record.mjs <work folder>, then render.mjs. */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { _electron } from "playwright-core";

const work = resolve(process.argv[2]);
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const home = join(process.env.LOCALAPPDATA, "Programs", "Microsoft VS Code");
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VSCODE_|ELECTRON_)/.test(k)));
const dir = (...p) => { const d = join(work, ...p); mkdirSync(d, { recursive: true }); return d; };
for (const d of ["frames", "user", "apb-slave"]) rmSync(join(work, d), { recursive: true, force: true });
const shots = dir("frames"), project = dir("apb-slave");

// The project on screen: a small APB slave, really simulated.
cpSync("design/video/apb_slave.v", join(dir("apb-slave", "rtl"), "apb_slave.v"));
cpSync("design/video/apb_tb.v", join(dir("apb-slave", "sim"), "apb_tb.v"));
writeFileSync(join(dir("apb-slave", "docs"), "notes.md"), "# Notes\n");
writeFileSync(join(project, "README.md"), "# APB slave\n");
const sim = join(project, "sim");
execFileSync("iverilog", ["-g2012", "-o", join(work, "apb.vvp"), "apb_tb.v", "../rtl/apb_slave.v"], { cwd: sim });
console.log(execFileSync("vvp", [join(work, "apb.vvp")], { cwd: sim, encoding: "utf8" }).trim());
// Same data, with the signals listed in the order of the APB specification.
const vcd = readFileSync(join(sim, "apb.vcd"), "utf8"), vars = vcd.match(/^\$var.*$/gm);
const order = ["pclk", "presetn", "state", "psel", "penable", "pwrite", "paddr", "pwdata", "prdata", "pready"];
const sorted = [...order.map((n) => vars.find((v) => v.split(/\s+/)[4] === n)), ...vars.filter((v) => !order.includes(v.split(/\s+/)[4]))];
let next = 0;
writeFileSync(join(sim, "apb.vcd"), vcd.replace(/^\$var.*$/gm, () => sorted[next++]));

writeFileSync(join(dir("user", "User"), "settings.json"), JSON.stringify({
  "telemetry.telemetryLevel": "off", "update.mode": "none", "extensions.autoUpdate": false, "extensions.autoCheckUpdates": false, "extensions.ignoreRecommendations": true,
  "workbench.startupEditor": "none", "workbench.enableExperiments": false, "workbench.secondarySideBar.defaultVisibility": "hidden", "chat.disableAIFeatures": true, "chat.commandCenter.enabled": false,
  "security.workspace.trust.enabled": false, "window.controlsStyle": "custom", "window.restoreWindows": "none", "editor.minimap.enabled": false, "workbench.hover.delay": 60000, "git.enabled": false,
}));
const own = ["--user-data-dir", join(work, "user"), "--extensions-dir", join(work, "ext")];
execFileSync("cmd", ["/c", join(home, "bin", "code.cmd"), ...own, "--force", "--install-extension", `releases\\openwave-${version}.vsix`], { env, stdio: "ignore" });
// Verilog colors, from a syntax extension on this PC if there is one.
const local = join(homedir(), ".vscode", "extensions"), syntax = readdirSync(local).find((n) => n.startsWith("leafvmaple.verilog-"));
const list = join(work, "ext", "extensions.json"), known = JSON.parse(readFileSync(list, "utf8"));
if (syntax && !known.some((e) => e.relativeLocation === syntax)) {
  cpSync(join(local, syntax), join(work, "ext", syntax), { recursive: true });
  // Only its colors, not its buttons.
  const about = join(work, "ext", syntax, "package.json"), pack = JSON.parse(readFileSync(about, "utf8"));
  const { languages, grammars } = pack.contributes;
  writeFileSync(about, JSON.stringify({ ...pack, main: undefined, activationEvents: undefined, contributes: { languages, grammars } }));
  const [id, v] = syntax.split(/-(?=\d)/);
  writeFileSync(list, JSON.stringify([...known, { identifier: { id }, version: v, location: { $mid: 1, path: `/${join(work, "ext", syntax).replaceAll("\\", "/")}`, scheme: "file" }, relativeLocation: syntax }]));
}
const app = await _electron.launch({ executablePath: join(home, "Code.exe"), env, timeout: 40000, args: [...own, "--disable-workspace-trust", "--skip-welcome", "--skip-release-notes", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-features=CalculateNativeWinOcclusion", project] });
try {
  // Fully transparent, and never takes the keyboard from whoever is using the PC.
  await app.evaluate(({ app, BrowserWindow }) => {
    const proto = BrowserWindow.prototype, { showInactive } = proto;
    proto.show = function () { this.setOpacity(0); showInactive.call(this); };
    proto.focus = () => {}; proto.maximize = () => {};
    const hide = (w) => { w.setOpacity(0); w.setSkipTaskbar(true); w.setIgnoreMouseEvents(true); w.setFocusable(false); w.blur(); };
    app.on("browser-window-created", (_, w) => hide(w));
    BrowserWindow.getAllWindows().forEach(hide);
  });
  const p = await app.firstWindow({ timeout: 30000 });
  await (await p.context().newCDPSession(p)).send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false });
  const file = (name) => p.locator(".explorer-folders-view .monaco-list-row", { hasText: name });
  const viewer = async (old) => {
    for (let i = 0; i < 60; i++) {
      for (const f of p.frames()) if (f !== old && (await f.locator(".app .name-row").count().catch(() => 0))) return f;
      await p.waitForTimeout(150);
    }
    throw new Error("the waveform did not open");
  };
  await file("rtl").click({ timeout: 20000 }); await file("apb_slave.v").click(); await p.waitForTimeout(600); await file("sim").click(); await p.waitForTimeout(600);
  // Opened once beforehand, with the signal bay closed to leave more room for the waves.
  await file("apb.vcd").click();
  const before = await viewer();
  await before.locator("[aria-label='Signal bay']").click(); await p.waitForTimeout(700);
  await p.keyboard.press("Control+F4"); await p.waitForTimeout(500);
  await file("apb_slave.v").click(); await p.waitForTimeout(1500);

  const FPS = 30, frames = [], marks = {};
  let at = { x: 470, y: 400 }, ring = 0, image = -1, key = "";
  await p.mouse.move(at.x, at.y);
  const push = (n = 1) => { for (let i = 0; i < n; i++) frames.push({ image, x: at.x, y: at.y, ring, key }); };
  const shot = async (n = 1) => { await p.screenshot({ path: join(shots, `${++image}.png`) }); push(n); };
  const mark = (name) => { marks[name] = frames.length; };
  const hold = (s) => shot(Math.round(s * FPS));
  const move = async (x, y, s) => {
    const from = at, n = Math.round(s * FPS);
    for (let i = 1; i <= n; i++) {
      const k = i / n, e = k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;
      at = { x: from.x + (x - from.x) * e, y: from.y + (y - from.y) * e };
      await p.mouse.move(at.x, at.y); await shot();
    }
  };
  const to = async (l, s) => { const b = await l.boundingBox(); await move(b.x + Math.min(b.width / 2, 70), b.y + b.height / 2, s); };
  const click = async () => { ring = 1; await p.mouse.down(); await shot(2); await p.mouse.up(); await shot(2); ring = 0; };

  await hold(0.3);
  await to(file("apb.vcd"), 0.8);
  mark("open"); await click();
  const f = await viewer(before);
  await p.waitForTimeout(500);
  // Set before the picture is taken, so the video does not need to spend time on it. Waits until the notice is gone.
  const item = (t) => f.locator(".menu-item", { hasText: t }).last(), button = f.locator("[aria-label='Export image']");
  await button.click(); await item("Light Background").click(); await p.mouse.move(at.x, at.y); await p.waitForTimeout(4200);
  await hold(0.8);
  mark("states");
  await to(f.locator('.name-row[data-row="state [1:0]"]'), 0.9);
  ring = 1; await p.mouse.down({ button: "right" }); await shot(2); await p.mouse.up({ button: "right" }); await shot(4); ring = 0;
  await to(item("Format"), 0.45); await click(); await shot(4);
  const states = await item("States").boundingBox();
  await move(states.x + 40, at.y, 0.4); await move(states.x + 60, states.y + states.height / 2, 0.6); await click(); await hold(0.6);
  const box = await f.locator("canvas").boundingBox();
  const row = (r) => box.y + 44 + 30 * (order.indexOf(r) + 0.5);
  const full = 225 * 1.015; // the viewer leaves a little room after the end
  let [start, end] = [0, full];
  const x = (t) => box.x + ((t - start) / (end - start)) * box.width;
  // In to the first read, around 130 ns.
  mark("zoom"); await move(x(130), row("paddr"), 0.9);
  const steps = 20, dy = Math.log(80 / full) / 0.0018 / steps;
  for (let i = 0; i < steps; i++) { await p.mouse.wheel(0, dy); await p.waitForTimeout(25); await shot(); }
  [start, end] = [130 - (130 / full) * 80, 130 + (1 - 130 / full) * 80];
  await hold(0.3);
  mark("markers");
  for (const [time, signal, name, color] of [[115, "psel", "Read", 1], [145, "pready", "Done"]]) {
    await move(x(time) + 2, row(signal), 1.07); await click();
    key = "Shift + M"; push(7);
    await p.keyboard.press("Shift+M"); key = "";
    const dialog = f.locator(".dialog"), input = dialog.getByLabel("Name", { exact: true });
    await input.waitFor({ timeout: 4000 }); await input.fill(""); await p.waitForTimeout(60); await shot(5);
    for (const c of name) { await p.keyboard.type(c); await shot(3); }
    if (color !== undefined) {
      await to(dialog.locator(".swatch").nth(color), 0.8); await click(); await shot(4);
      await to(dialog.locator("button[type=submit]"), 0.8); await click();
    } else { await shot(3); await p.keyboard.press("Enter"); }
    await p.waitForTimeout(120); await shot(9);
  }
  console.log("markers", await f.locator(".marker-chip").allInnerTexts(), await Promise.all((await f.locator(".marker-chip").all()).map((c) => c.getAttribute("title"))));
  // Catch the copied picture instead of replacing what is on the real clipboard.
  await f.evaluate(() => {
    navigator.clipboard.write = async ([item]) => {
      const blob = await item.getType("image/png"), r = new FileReader();
      window.copied = await new Promise((done) => { r.onload = () => done(r.result); r.readAsDataURL(blob); });
    };
  });
  await shot(10);
  mark("copy");
  await to(button, 1); await click(); await shot(4); await to(item("Copy Image"), 0.6); await shot(4); await click();
  await f.locator(".notice", { hasText: "Image copied" }).waitFor({ timeout: 4000 });
  await hold(0.6);
  writeFileSync(join(work, "copied.png"), Buffer.from((await f.evaluate(() => window.copied)).split(",")[1], "base64"));
  writeFileSync(join(work, "timeline.json"), JSON.stringify({ FPS, frames, marks }));
  console.log(`${(frames.length / FPS).toFixed(1)} s`, marks);
} catch (e) { console.log("FAIL", e.message); process.exitCode = 1; } finally {
  try { execFileSync("taskkill", ["/PID", String(app.process().pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* already closed */ }
}
process.exit();
