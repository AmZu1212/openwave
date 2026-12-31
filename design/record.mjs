/** Records the README clips from the real viewer, in hidden Edge. Needs ffmpeg and test-files.
 *  Usage: node design/record.mjs <temporary folder> [clip name ...] */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { open, stop } from "../tests/harness.mjs";

const [work, ...wanted] = process.argv.slice(2);
const FPS = 15, RULER = 44, H = 30;
const SIZE = { width: 960, height: 420 };
mkdirSync("media/readme", { recursive: true });

async function studio(name, file, size = SIZE) {
  const t = await open(`test-files/${file}`, { size, scale: 1.5 });
  const p = t.page;
  const dir = resolve(work, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // The page cannot capture the system's own pointer, key presses or hover boxes, so stand-ins show them.
  await p.evaluate(() => {
    const el = document.createElement("div");
    el.id = "stage"; el.popover = "manual";
    el.innerHTML = `<style>#stage{position:fixed;inset:0;width:100%;height:100%;margin:0;padding:0;border:0;background:none;pointer-events:none;overflow:hidden}
      #ptr{position:absolute;left:0;top:0;filter:drop-shadow(0 1px 2px #000a)}#ring{position:absolute;width:26px;height:26px;margin:-13px;border-radius:50%;background:#ffffff40;display:none}
      #key{position:absolute;left:50%;bottom:44px;transform:translateX(-50%);padding:6px 14px;border-radius:7px;background:#000d;border:1px solid #666;color:#fff;font:600 15px "Segoe UI";display:none}
      #tip{position:absolute;padding:4px 8px;background:#2b2b2b;border:1px solid #555;color:#ddd;font:12px/1.45 "Segoe UI";white-space:pre;display:none}</style>
      <div id="ring"></div><div id="tip"></div><div id="key"></div><svg id="ptr" width="18" height="24" viewBox="0 0 18 24"><path d="M1 1V18L5.3 14.2L8.3 21.2L11.4 19.9L8.5 13H14.5Z" fill="#fff" stroke="#111" stroke-width="1.2"/></svg>`;
    document.body.append(el);
    el.showPopover();
  });
  const frames = [];
  let at = { x: size.width * 0.55, y: size.height * 0.75 }, modal = false;
  await p.mouse.move(at.x, at.y);
  const paint = (ring) => p.evaluate(({ at, ring }) => {
    document.querySelector("#ptr").style.transform = `translate(${at.x - 1}px,${at.y - 1}px)`;
    const r = document.querySelector("#ring").style;
    r.display = ring ? "block" : "none"; r.left = `${at.x}px`; r.top = `${at.y}px`;
  }, { at, ring });
  let pressed = false;
  const shot = async (hold = 1) => {
    const now = (await p.locator("dialog[open]").count()) > 0;
    // Keep the stand-ins above a dialog that has just opened.
    if (now && !modal) await p.evaluate(() => { const s = document.querySelector("#stage"), f = document.activeElement; s.hidePopover(); s.showPopover(); f?.focus?.(); });
    modal = now;
    await paint(pressed);
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const f = join(dir, `${String(frames.length).padStart(4, "0")}.png`);
    await p.screenshot({ path: f });
    frames.push([f, hold]);
  };
  const s = {
    t, p, shot,
    hold: (seconds) => shot(Math.round(seconds * FPS)),
    move: async (x, y, seconds = 0.6) => {
      const from = at, n = Math.max(1, Math.round(seconds * FPS));
      for (let i = 1; i <= n; i++) {
        const k = i / n, e = k * k * (3 - 2 * k);
        at = { x: from.x + (x - from.x) * e, y: from.y + (y - from.y) * e };
        await p.mouse.move(at.x, at.y);
        await shot();
      }
    },
    down: async () => { pressed = true; await p.mouse.down(); await shot(2); },
    up: async () => { pressed = false; await p.mouse.up(); await shot(2); },
    click: async (button = "left") => { pressed = true; await p.mouse.down({ button }); await shot(2); await p.mouse.up({ button }); pressed = false; await shot(3); },
    to: async (locator, seconds) => { const b = await locator.boundingBox(); await s.move(b.x + Math.min(b.width / 2, 90), b.y + b.height / 2, seconds); },
    wheel: async (dy, times) => { for (let i = 0; i < times; i++) { await p.mouse.wheel(0, dy); await p.waitForTimeout(20); await shot(); } },
    key: async (combo, label = combo) => {
      await p.evaluate((l) => { const k = document.querySelector("#key"); k.textContent = l; k.style.display = "block"; }, label);
      await shot(4); await p.keyboard.press(combo); await shot(9);
      await p.evaluate(() => { document.querySelector("#key").style.display = "none"; });
    },
    tip: async (locator, seconds) => {
      const text = (await locator.getAttribute("title")).split("\n").filter((l) => !/^Click to/.test(l)).join("\n");
      await p.evaluate(({ text, at }) => { const k = document.querySelector("#tip"); k.textContent = text; k.style.display = "block"; k.style.left = `${at.x + 10}px`; k.style.top = `${at.y > innerHeight / 2 ? at.y - k.offsetHeight - 10 : at.y + 22}px`; }, { text, at });
      await s.hold(seconds);
      await p.evaluate(() => { document.querySelector("#tip").style.display = "none"; });
    },
    /** Right along the open item first, then down, as people do. */
    into: async (locator) => { const b = await locator.boundingBox(); await s.move(b.x + 40, at.y, 0.35); await s.move(b.x + 60, b.y + b.height / 2, 0.45); },
    row: (label) => p.locator(`.name-row[data-row="${label}"]`),
    item: (text) => p.locator(".menu-item", { hasText: text }).last(),
    /** Screen position of a time and row in the waves. */
    wave: async (time, row) => {
      const b = await p.locator("canvas").boundingBox();
      const v = (await t.saved()).view, end = s.end;
      const [a, z] = v ? [v.start, v.end] : [0, end];
      return [b.x + ((time - a) / (z - a)) * b.width, b.y + (row < 0 ? RULER - 10 : RULER + H * (row + 0.5))];
    },
    end: 815000,
    finish: async () => {
      if (t.problems.length) throw new Error(`${name}: ${t.problems}`);
      await t.close();
      const list = join(dir, "list.txt");
      writeFileSync(list, frames.map(([f, h]) => `file '${f.replaceAll("\\", "/")}'\nduration ${h / FPS}\n`).join("") + `file '${frames.at(-1)[0].replaceAll("\\", "/")}'\n`);
      const out = `media/readme/${name}.gif`;
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-vf", `fps=${FPS},split[a][b];[a]palettegen=max_colors=160:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`, "-loop", "0", out]);
      console.log(name.padEnd(9), `${(frames.reduce((n, [, h]) => n + h, 0) / FPS).toFixed(1)} s`, `${(statSync(out).size / 1024).toFixed(0)} KB`);
    },
  };
  return s;
}

/** The state machine example with its bay closed, and the controller's state added. */
async function fsm(name, { states = false, clock = false, bay = false, size } = {}) {
  const s = await studio(name, "fsm.vcd", size);
  const { p } = s;
  await s.row("seed [31:0]").click(); await p.keyboard.press("Delete");
  await p.locator("#search").fill("u_ctrl"); await p.waitForTimeout(200);
  for (const n of ["state", "sent"]) await p.locator(".tree-row", { hasText: n }).first().click();
  await p.locator("#search").fill("");
  if (states) { await s.row("state [1:0]").click({ button: "right" }); await s.item("Format").click(); await s.item("States").click(); }
  if (clock) { await s.row("clk").click({ button: "right" }); await s.item("Use as Clock").click(); }
  if (!bay) await p.locator("[aria-label='Signal bay']").click();
  const time = p.locator(".toolbar .time");
  await time.click(); await p.waitForTimeout(60); await time.fill("95 ns"); await p.keyboard.press("Enter");
  await s.row("valid").click();
  await p.waitForTimeout(200);
  return s;
}

const clips = {
  async hero() {
    const s = await fsm("hero", { clock: true, bay: true, size: { width: 1120, height: 560 } });
    await s.hold(0.8);
    await s.to(s.row("state [1:0]"), 0.7); await s.click("right");
    await s.to(s.item("Format"), 0.3); await s.click(); await s.into(s.item("States")); await s.click(); await s.hold(0.7);
    await s.move(...(await s.wave(205000, 6)), 0.7); await s.click(); await s.hold(0.3);
    await s.wheel(-90, 14); await s.hold(0.5);
    await s.key("m", "M"); await s.move(...(await s.wave(265000, 6)), 0.6); await s.click(); await s.hold(0.3);
    await s.key("m", "M"); await s.move(...(await s.wave(225000, 5)), 0.6); await s.click(); await s.hold(0.6);
    await s.key("f", "F"); await s.hold(1.5);
    await s.finish();
  },
  async zoom() {
    const s = await fsm("zoom", { states: true });
    await s.hold(0.5);
    await s.move(...(await s.wave(205000, 4)), 0.6); await s.wheel(-90, 16); await s.hold(0.7); await s.wheel(90, 16); await s.hold(0.4);
    await s.move(...(await s.wave(370000, -1)), 0.6); await s.down(); await s.move(...(await s.wave(520000, -1)), 0.9); await s.up(); await s.hold(1);
    await s.key("Backspace"); await s.hold(1);
    await s.finish();
  },
  async markers() {
    const s = await fsm("markers", { states: true });
    const { p } = s;
    await s.hold(0.4);
    await s.move(...(await s.wave(205000, 0)), 0.6); await s.click(); await s.key("m", "M");
    await s.move(...(await s.wave(325000, 0)), 0.7); await s.click(); await s.key("m", "M");
    await s.to(p.locator(".marker-chip").first(), 0.7);
    await p.mouse.dblclick(...Object.values(await p.locator(".marker-chip").first().boundingBox().then((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }))));
    await p.waitForTimeout(150); await s.hold(0.4);
    const input = p.locator(".dialog").getByLabel("Name", { exact: true });
    await s.to(input, 0.5); await s.click(); await input.fill("");
    for (const c of "start") { await p.keyboard.type(c); await s.shot(2); }
    await s.hold(0.3); await s.to(p.locator(".dialog button[type=submit]"), 0.5); await s.click(); await s.hold(0.3);
    await s.move(...(await s.wave(505000, 0)), 0.7); await s.click(); await s.hold(0.2);
    await s.to(p.locator(".marker-chip").first(), 0.7); await s.tip(p.locator(".marker-chip").first(), 1.8);
    await s.finish();
  },
  async clock() {
    const s = await fsm("clock");
    const { p } = s;
    await s.hold(0.4);
    await s.to(s.row("clk"), 0.6); await s.click("right"); await s.to(s.item("Use as Clock"), 0.6); await s.click(); await s.hold(0.7);
    await s.move(...(await s.wave(205000, 0)), 0.7); await s.click(); await s.key("m", "M");
    await s.down(); await s.move(...(await s.wave(325000, 0)), 1.8); await s.up(); await s.hold(0.6);
    await s.to(p.locator(".marker-chip").first(), 0.7); await s.tip(p.locator(".marker-chip").first(), 1.8);
    await s.finish();
  },
  async states() {
    const s = await fsm("states");
    await s.hold(0.6);
    await s.to(s.row("state [1:0]"), 0.6); await s.click("right");
    await s.to(s.item("Format"), 0.4); await s.click(); await s.into(s.item("States")); await s.click(); await s.hold(1);
    await s.move(...(await s.wave(205000, 6)), 0.7); await s.wheel(-90, 12); await s.hold(1.8);
    await s.finish();
  },
  async compare() {
    const s = await fsm("compare", { states: true, size: { width: 960, height: 480 } });
    const { p } = s;
    for (const n of ["rst_n", "ready"]) { await s.row(n).click(); await p.keyboard.press("Delete"); }
    await p.keyboard.press("Escape");
    await s.hold(0.7);
    await s.to(p.locator("[aria-label^='Open other files']"), 0.7); await s.click(); await s.hold(0.2);
    await s.to(s.item("Compare with Another Run"), 0.5); await s.click();
    // VS Code's own file dialog cannot be recorded, so a label says what is picked in it.
    await p.evaluate(() => { const k = document.querySelector("#key"); k.textContent = "Pick fsm_bug.fst"; k.style.display = "block"; });
    await s.hold(1);
    await p.evaluate((data) => { document.querySelector("#key").style.display = "none"; window.postMessage({ type: "comparison", name: "fsm_bug.fst", bytes: Uint8Array.from(atob(data), (x) => x.charCodeAt(0)) }, "*"); }, readFileSync("test-files/fsm_bug.fst").toString("base64"));
    await p.locator(".compare").waitFor(); await p.waitForTimeout(200);
    await s.hold(1.8);
    const next = p.locator("[aria-label='Next difference']");
    await s.to(next, 0.7); for (let i = 0; i < 2; i++) { await s.click(); await s.hold(0.5); }
    const b = await p.locator("canvas").boundingBox();
    await s.move(b.x + b.width * 0.16, b.y + 200, 0.7); await s.wheel(-90, 12); await s.hold(0.7);
    await s.to(next, 0.7); for (let i = 0; i < 3; i++) { await s.click(); await s.hold(0.6); }
    await s.hold(1.2);
    await s.finish();
  },
  async analog() {
    const s = await studio("analog", "analog.vcd", { width: 960, height: 480 });
    const { p } = s;
    s.end = 5000000;
    await s.row("clk").click(); await p.keyboard.press("Control+a"); await p.keyboard.press("Delete");
    for (const n of ["volts", "adc", "fifo_level", "dac"]) { await p.locator("#search").fill(n); await p.waitForTimeout(200); await p.locator(".tree-row", { hasText: n }).first().click(); }
    await p.locator("#search").fill("");
    await s.row("adc [11:0]").click({ button: "right" }); await s.item("Format").click(); await s.item("Unsigned Decimal").click();
    await p.locator("[aria-label='Signal bay']").click();
    await p.mouse.click(...(await s.wave(1800000, 6))); await p.keyboard.press("Escape"); await p.waitForTimeout(200);
    await s.hold(0.9);
    const lines = async () => {
      await s.click("right"); await s.to(s.item("Analog"), 0.4); await s.click(); await s.into(s.item("Lines")); await s.click();
      await p.keyboard.press("Escape"); await s.hold(0.9);
    };
    await s.to(s.row("volts"), 0.6); await lines();
    // The other three at once.
    await s.to(s.row("dac [7:0]"), 0.6); await s.click(); await s.to(s.row("adc [11:0]"), 0.5);
    await p.keyboard.down("Shift"); await s.click(); await p.keyboard.up("Shift"); await s.hold(0.3); await lines();
    await s.hold(0.6);
    await s.move(...(await s.wave(1800000, 4)), 0.7); await s.wheel(-90, 12); await s.hold(1.2); await s.wheel(90, 12); await s.hold(1.2);
    await s.finish();
  },
  async export() {
    const s = await fsm("export", { states: true, clock: true });
    const { p } = s;
    // Recording must not replace what is on the clipboard of whoever runs this.
    await p.evaluate(() => { navigator.clipboard.write = async () => {}; });
    for (const [time, name] of [["205 ns", "start"], ["325 ns", "done"]]) {
      const box = p.locator(".toolbar .time");
      await box.click(); await p.waitForTimeout(60); await box.fill(time); await p.keyboard.press("Enter"); await p.keyboard.press("Shift+M");
      await p.locator(".dialog").getByLabel("Name", { exact: true }).fill(name); await p.locator(".dialog button[type=submit]").click();
    }
    await p.mouse.click(...(await s.wave(265000, 0)));
    await p.keyboard.press("Shift+F"); await p.waitForTimeout(200);
    await s.hold(0.7);
    const button = p.locator("[aria-label='Export image']");
    await s.to(button, 0.7); await s.click(); await s.hold(0.4);
    await s.to(s.item("Copy Image"), 0.6); await s.click();
    await p.locator(".notice", { hasText: "copied" }).waitFor({ timeout: 3000 });
    await s.hold(1.8);
    // A real exported file, with the light background meant for documents.
    await button.click(); await s.item("Light Background").click();
    await button.click(); await s.item("Save as PNG").click();
    await p.waitForFunction(() => window.posts.some((m) => m.type === "export"));
    const bytes = await p.evaluate(() => { const b = window.posts.findLast((m) => m.type === "export").bytes; let out = ""; for (const x of new Uint8Array(b)) out += String.fromCharCode(x); return btoa(out); });
    writeFileSync("media/readme/exported.png", Buffer.from(bytes, "base64"));
    await s.finish();
  },
  async problems() {
    const layout = { version: 1, bayOpen: false, bayWidth: 250, nameWidth: 170, valueWidth: 80, view: null, cursor: 0, open: [] };
    const doc = (paths) => ({ items: paths.map((path, i) => ({ type: "signal", id: `s${i}`, path })), markers: [] });
    for (const [file, scope, names] of [["x_examples", "x_examples", ["clk", "rst_n", "with_reset", "no_reset", "late_load", "partial", "fight", "blip"]], ["z_examples", "z_examples", ["clk", "en_a", "en_b", "bus", "captured", "half_driven", "bus_plus_1", "sda"]]]) {
      const t = await open(`test-files/${file}.vcd`, { size: { width: 960, height: 372 }, scale: 1.5, layout: { ...layout, doc: doc(names.map((n) => `${scope}.${n}`)) } });
      await t.page.waitForTimeout(200);
      await t.page.screenshot({ path: `media/readme/${file[0]}-values.png` });
      console.log(file, t.problems.length ? t.problems : "saved");
      await t.close();
    }
  },
};
const results = await Promise.allSettled(Object.entries(clips).filter(([n]) => !wanted.length || wanted.includes(n)).map(([, f]) => f()));
for (const r of results) if (r.status === "rejected") { console.log("FAIL", r.reason.message); process.exitCode = 1; }
await stop();
