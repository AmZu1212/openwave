/** Installs the packaged extension into a throwaway VS Code profile and opens a waveform there.
 *  Usually started by tests/vscode.ps1. Usage: node tests/vscode.mjs <Code.exe> <file.vsix> <file.vcd> <empty work folder> */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright-core";

const [exe, vsix, vcd, work] = process.argv.slice(2, 6).map((p) => resolve(p));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VSCODE_|ELECTRON_)/.test(k)));
const isolated = ["--user-data-dir", join(work, "user"), "--extensions-dir", join(work, "extensions")];
mkdirSync(join(work, "user", "User"), { recursive: true });
mkdirSync(join(work, "files"), { recursive: true });
writeFileSync(join(work, "user", "User", "settings.json"), JSON.stringify({ "telemetry.telemetryLevel": "off", "update.mode": "none", "extensions.autoUpdate": false, "workbench.startupEditor": "none", "files.simpleDialog.enable": true, "security.workspace.trust.enabled": false, "chat.commandCenter.enabled": false }));
const file = join(work, "files", "copy.vcd");
copyFileSync(vcd, file);
for (const f of ["fsm.vcd", "fsm.fst", "fsm_bug.fst", "fsm.gtkw", "uart_vhdl.ghw"]) copyFileSync(join("test-files", f), join(work, "files", f));
writeFileSync(join(work, "files", "alone.gtkw"), readFileSync("test-files/fsm.gtkw", "utf8").replace("fsm.vcd", "gone.vcd"));
/** With "marker", only tries placing markers with M after each way the focus can end up elsewhere. */
const marker = process.argv[6] === "marker";
/** With "direct", reuses a profile that already has the extension and passes the file on the command line. */
const direct = process.argv[6] === "direct";
const cli = direct ? "using the installed extension" : execFileSync("cmd", ["/c", join(dirname(exe), "bin", "code.cmd"), ...isolated, "--install-extension", vsix], { env, encoding: "utf8" });
console.log(cli.trim().split("\n").at(-1));
const port = 9300 + Math.floor(Math.random() * 500);
const app = spawn(exe, [...isolated, `--remote-debugging-port=${port}`, "--disable-workspace-trust", "--skip-welcome", "--skip-release-notes", "--new-window", direct ? file : join(work, "files")], { env, stdio: "ignore" });
let browser;
try {
  for (let i = 0; i < 60 && !browser; i++) {
    await new Promise((r) => setTimeout(r, 500));
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => undefined);
  }
  assert.ok(browser, "VS Code started");
  let frame, page;
  const main = browser.contexts()[0].pages()[0];
  const log = [];
  for (const c of browser.contexts()) {
    c.on("console", (m) => ["error", "warning"].includes(m.type()) && log.push(`${m.type()}: ${m.text().slice(0, 400)}`));
    c.on("weberror", (e) => log.push(`uncaught: ${e.error().stack?.slice(0, 600)}`));
  }
  if (!direct) await main.locator(".explorer-folders-view .monaco-list-row", { hasText: "copy.vcd" })[marker ? "click" : "dblclick"]({ timeout: 15000 }).catch(() => console.log("the file was not in the Explorer"));
  for (let i = 0; i < 25 && !frame; i++) {
    for (const p of browser.contexts().flatMap((c) => c.pages()))
      for (const f of p.frames()) if (await f.locator(".app .name-row").count().catch(() => 0)) [frame, page] = [f, p];
    await new Promise((r) => setTimeout(r, 400));
  }
  if (!frame) {
    console.log(log.filter((l) => !/MCP|Copilot|chat/i.test(l)).slice(-12).join("\n"));
    for (const f of browser.contexts().flatMap((c) => c.pages()).flatMap((p) => p.frames())) console.log("frame", f.url().slice(0, 90), "|", await f.evaluate(() => document.body?.innerText.slice(0, 60)).catch((e) => e.message.slice(0, 80)));
  }
  if (!frame) await browser.contexts()[0].pages()[0]?.screenshot({ path: "test-output/vscode-failed.png" });
  assert.ok(frame, "the waveform opened in a VS Code tab");
  console.log("ok    opens in OpenWave:", await frame.locator(".status").innerText().then((t) => t.split("\n").at(-1)));
  if (direct) throw Object.assign(new Error("done"), { done: true });
  if (marker) {
    const canvas = await frame.locator("canvas").boundingBox();
    const at = (x) => [canvas.x + x, canvas.y + 100];
    const chips = () => frame.locator(".marker-chip").count();
    const focus = async () => `VS Code focus: ${await main.evaluate(() => document.activeElement?.tagName)}, viewer focus: ${await frame.evaluate(() => `${document.hasFocus()} ${document.activeElement?.tagName}`)}`;
    const tryIt = async (name, before, held) => {
      const had = await chips();
      await before();
      await main.waitForTimeout(400);
      await main.mouse.move(...at(120)); await main.mouse.down();
      if (!held) await main.mouse.up();
      await main.waitForTimeout(500);
      const state = await focus();
      await main.keyboard.press("m");
      await main.waitForTimeout(200);
      if (held) await main.mouse.up();
      await main.mouse.click(...at(260));
      await main.waitForTimeout(200);
      const ok = (await chips()) === had + 1;
      if (!ok) process.exitCode = 1;
      console.log(ok ? "ok   " : "FAIL ", name, "|", state);
    };
    const row = main.locator(".explorer-folders-view .monaco-list-row", { hasText: "copy.vcd" });
    await tryIt("right after opening", async () => {});
    await tryIt("focus in the file list", () => row.click());
    await tryIt("focus in the file list, button held", () => row.click(), true);
    await tryIt("focus in the search box", () => frame.locator("#search").click());
    await tryIt("focus in the search box, button held", () => frame.locator("#search").click(), true);
    await tryIt("second click in the waves", async () => { await main.mouse.click(...at(200)); });
    await main.screenshot({ path: `test-output/marker-${vsix.match(/[\d.]+(?=\.vsix)/)[0]}.png` });
    throw Object.assign(new Error("done"), { done: true });
  }
  // Straight from the file list to a click on the waves, as a person would.
  await frame.locator("canvas").click({ position: { x: 150, y: 100 } });
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("m"); await page.keyboard.press("+");
  assert.equal(await frame.locator(".marker-chip").count(), 1);
  await page.keyboard.press("Control+z");
  assert.equal(await frame.locator(".marker-chip").count(), 0);
  await page.keyboard.press("Control+y");
  assert.equal(await frame.locator(".marker-chip").count(), 1);
  console.log("ok    keyboard shortcuts, undo and redo reach the viewer");
  await page.screenshot({ path: "test-output/vscode.png" });
  const text = readFileSync(file, "utf8").trimEnd();
  const end = +text.match(/#(\d+)(?!.*#\d)/s)[1];
  writeFileSync(file, `${text}\n#${end * 2}\n`);
  await frame.locator(".notice", { hasText: "Reloaded" }).waitFor({ timeout: 10000 });
  assert.equal(await frame.locator(".marker-chip").count(), 1);
  console.log("ok    reloads when the file changes, now:", await frame.locator(".status").innerText().then((t) => t.split("\n").at(-1)));
  for (const [item, name] of [["Save as PNG", "copy.png"], ["Save as SVG", "copy.svg"]]) {
    await frame.locator("[aria-label='Export image']").click();
    await frame.locator(".menu-item", { hasText: item }).click();
    await page.locator(".quick-input-widget input").first().waitFor({ timeout: 5000 });
    await page.waitForTimeout(500);
    await page.keyboard.press("Enter");
    await frame.locator(".notice", { hasText: name }).waitFor({ timeout: 5000 });
    const bytes = readFileSync(join(work, "files", name));
    assert.equal(bytes.subarray(0, 4).toString("latin1"), name.endsWith("png") ? "\x89PNG" : "<svg");
    console.log(`ok    saves ${name}, ${bytes.length} bytes`);
  }
  await frame.locator("[aria-label='Export image']").click();
  await frame.locator(".menu-item", { hasText: "Copy Image" }).click();
  const copied = performance.now();
  await frame.locator(".notice", { hasText: "Image copied" }).waitFor({ timeout: 8000 });
  console.log(`ok    copies the image, after ${(performance.now() - copied).toFixed(0)} ms`);
  // Close the tab and open it again: the marker has to come back.
  await page.keyboard.press("Control+F4");
  // Keep VS Code's hover tip from covering the file.
  await main.mouse.move(700, 300);
  await page.waitForTimeout(700);
  await main.locator(".explorer-folders-view .monaco-list-row", { hasText: "copy.vcd" }).dblclick({ timeout: 8000 });
  let back;
  for (let i = 0; i < 25 && !back; i++) {
    for (const f of page.frames()) if (f !== frame && (await f.locator(".marker-chip").count().catch(() => 0))) back = f;
    await page.waitForTimeout(300);
  }
  assert.ok(back, "the layout came back after closing the tab");
  console.log("ok    the layout comes back after closing the tab");
  // FST files: the icon, opening, comparing, and loading a layout through VS Code's own file dialog.
  const row = (name) => main.locator(".explorer-folders-view .monaco-list-row", { hasText: name });
  const icon = (name) => row(name).locator(".monaco-icon-label").first().evaluate((e) => getComputedStyle(e, "::before").backgroundImage);
  const [vcdIcon, fstIcon, other] = [await icon("fsm.vcd"), await icon("fsm.fst"), await icon("copy.svg")];
  assert.match(vcdIcon, /vcd-dark|vcd-light/);
  assert.equal(fstIcon, vcdIcon);
  assert.equal(await icon("fsm.gtkw"), vcdIcon);
  assert.equal(await icon("uart_vhdl.ghw"), vcdIcon);
  assert.notEqual(other, vcdIcon);
  console.log("ok    .vcd, .fst, .ghw and .gtkw files have the wave icon");
  await page.keyboard.press("Control+F4");
  await row("fsm.fst").dblclick({ timeout: 8000 });
  let fst;
  for (let i = 0; i < 25 && !fst; i++) {
    for (const f of page.frames()) if (await f.locator('.name-row[data-row="rst_n"]').count().catch(() => 0)) fst = f;
    await page.waitForTimeout(300);
  }
  assert.ok(fst, "the FST file opened");
  console.log("ok    opens an FST file:", await fst.locator(".status").innerText().then((t) => t.split("\n").at(-1)));
  const pick = async (item, name) => {
    await fst.locator("[aria-label='Open other files']").click();
    await fst.locator(".menu-item", { hasText: item }).click();
    const input = page.locator(".quick-input-widget input[type=text]").first();
    await input.waitFor({ timeout: 5000 });
    await page.waitForTimeout(500);
    await input.fill(join(work, "files", name));
    await page.waitForTimeout(500);
    await page.keyboard.press("Enter");
  };
  await pick("Compare with", "fsm_bug.fst");
  await fst.locator(".compare-text", { hasText: "differ from fsm_bug.fst" }).waitFor({ timeout: 8000 });
  console.log("ok    compares:", await fst.locator(".compare-text").innerText());
  await pick("GTKWave Layout", "fsm.gtkw");
  await fst.locator(".notice", { hasText: "Loaded 6 signals" }).waitFor({ timeout: 8000 });
  console.log("ok    loads a GTKWave layout");
  await page.screenshot({ path: "test-output/vscode-fst.png" });
  // Clicking a layout opens its waveform. One without a waveform asks for it.
  const layoutTab = async (name) => {
    await page.keyboard.press("Control+F4");
    await page.waitForTimeout(700);
    await row(name).dblclick({ timeout: 8000 });
    for (let i = 0; i < 25; i++) {
      for (const f of page.frames()) if (f !== fst && (await f.locator('.name-row[data-row="Control"]').count().catch(() => 0))) return f;
      await page.waitForTimeout(300);
    }
  };
  let tab = await layoutTab("fsm.gtkw");
  assert.ok(tab, "the layout opened with its waveform");
  await tab.locator(".notice", { hasText: "Loaded 6 signals" }).waitFor({ timeout: 5000 });
  assert.deepEqual(await tab.locator(".marker-chip").allInnerTexts(), ["Start", "C"]);
  await page.screenshot({ path: "test-output/vscode-gtkw.png" });
  await tab.locator("canvas").click({ position: { x: 60, y: 100 } });
  await page.keyboard.press("m");
  await tab.locator(".marker-chip").nth(2).waitFor({ timeout: 3000 });
  await page.waitForTimeout(100);
  fst = tab;
  tab = await layoutTab("fsm.gtkw");
  assert.equal(await tab.locator(".marker-chip").count(), 3, "changes made in the tab are kept");
  console.log("ok    clicking a .gtkw opens its waveform, and keeps later changes");
  await page.keyboard.press("Control+F4");
  await row("alone.gtkw").dblclick({ timeout: 8000 });
  await page.getByRole("button", { name: "Choose Waveform..." }).click({ timeout: 8000 });
  const input = page.locator(".quick-input-widget input[type=text]").first();
  await input.waitFor({ timeout: 5000 });
  await page.waitForTimeout(500);
  await input.fill(join(work, "files", "fsm.fst"));
  await page.waitForTimeout(500);
  await page.keyboard.press("Enter");
  let chosen;
  for (let i = 0; i < 25 && !chosen; i++) {
    for (const f of page.frames()) if (f !== tab && (await f.locator('.name-row[data-row="Control"]').count().catch(() => 0))) chosen = f;
    await page.waitForTimeout(300);
  }
  assert.ok(chosen, "the chosen waveform opened");
  console.log("ok    a .gtkw without its waveform asks for it");
  await page.keyboard.press("Control+F4");
  await page.waitForTimeout(700);
  await row("uart_vhdl.ghw").dblclick({ timeout: 8000 });
  let ghw;
  for (let i = 0; i < 25 && !ghw; i++) {
    for (const f of page.frames()) if (await f.locator('.name-row[data-row="word"]').count().catch(() => 0)) ghw = f;
    await page.waitForTimeout(300);
  }
  assert.ok(ghw, "the GHW file opened");
  console.log("ok    opens a GHW file:", await ghw.locator(".status").innerText().then((t) => t.split("\n").at(-1)));
  await page.screenshot({ path: "test-output/vscode-ghw.png" });
} catch (e) {
  if (!e.done) {
  await browser?.contexts()[0].pages()[0]?.screenshot({ path: "test-output/vscode-failed.png" }).catch(() => {});
  console.log("FAIL ", e.message);
  process.exitCode = 1;
  }
} finally {
  await browser?.close().catch(() => {});
  // Only the instance started above, by its process id.
  try { execFileSync("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* already closed */ }
}
process.exit();
