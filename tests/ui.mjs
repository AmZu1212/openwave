/** Drives every feature through real mouse and keyboard input. Usage: node tests/ui.mjs [part of a test name] */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { open, stop, config } from "./harness.mjs";

mkdirSync("test-output", { recursive: true });
/** clk rises at 5, 15, 25 ...; bus holds t / 10; late changes only at the final instant. 1 tick = 1 ns. */
function sample({ end = 1000, extra = "" } = {}) {
  let out = `$timescale 1ns $end\n$scope module tb $end\n$var wire 1 ! clk $end\n$var reg 8 " bus [7:0] $end\n$var reg 1 # late $end\n$var reg 4 $ part [3:0] $end\n$var parameter 8 % WIDTH $end\n${extra}$scope module sub $end\n$var wire 1 & inner $end\n$upscope $end\n$upscope $end\n$enddefinitions $end\n#0\n0!\nb0 "\n0#\nb1x0z $\nb1000 %\n0&\n`;
  for (let t = 5; t < end; t += 5) out += `#${t}\n${t % 10 ? 1 : 0}!\n${t % 10 ? "" : `b${((t / 10) & 255).toString(2)} "\n`}`;
  return `${out}#${end}\n1#\n`;
}
const RULER = 44, H = 30;
const helpers = (t) => {
  const { page } = t;
  const row = (label) => page.locator(`.name-row[data-row="${label}"]`);
  const names = () => page.locator(".name-row").evaluateAll((r) => r.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((x) => x.dataset.row));
  return {
    row, names,
    value: (label) => row(label).locator(".value-cell").innerText(),
    // Two frames, so that a slow machine has drawn the last click.
    cursor: async () => { await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); return page.locator(".toolbar .time").inputValue(); },
    menu: async (label, ...path) => {
      await row(label).click({ button: "right" });
      for (const p of path) await page.locator(".menu-item", { hasText: p }).last().click();
    },
    goto: async (time) => { await page.locator(".toolbar .time").click(); await page.waitForTimeout(40); await page.locator(".toolbar .time").fill(time); await page.keyboard.press("Enter"); },
    box: () => page.locator("canvas").boundingBox(),
    drag: async (label, to, part) => {
      const a = await row(label).boundingBox(), b = await row(to).boundingBox();
      await page.mouse.move(a.x + 60, a.y + H / 2); await page.mouse.down();
      await page.mouse.move(b.x + 60, b.y + H / 2, { steps: 4 }); await page.mouse.move(b.x + 60, b.y + H * part, { steps: 2 }); await page.mouse.up();
    },
  };
};
const view = async (t) => (await t.saved()).view;

const tests = {
  async "values, cursor and edge jumps"(t, h) {
    assert.deepEqual(await h.names(), ["clk", "bus [7:0]", "late", "part [3:0]"]);
    await h.goto("127 ns");
    assert.equal(await h.value("bus [7:0]"), "0x0C");
    assert.equal(await h.value("clk"), "1");
    assert.equal(await h.value("part [3:0]"), "0xX");
    await h.row("clk").click();
    await t.page.keyboard.press("ArrowRight");
    assert.equal(await h.cursor(), "130 ns");
    await t.page.keyboard.press("ArrowLeft"); await t.page.keyboard.press("ArrowLeft");
    assert.equal(await h.cursor(), "120 ns");
    await t.page.keyboard.press("End");
    assert.equal(await h.cursor(), "1 µs");
    assert.equal(await h.value("late"), "1");
    await h.goto("nonsense");
    assert.match(await t.page.locator(".notice").innerText(), /Enter a time/);
  },
  async "zoom, pan, fit and zoom back"(t, h) {
    const b = await h.box();
    const x = b.x + b.width * 0.25;
    await t.page.mouse.move(x, b.y + 200);
    for (let i = 0; i < 6; i++) await t.page.mouse.wheel(0, -120);
    const v = await view(t);
    const under = v.start + 0.25 * (v.end - v.start);
    assert.ok(Math.abs(under - 0.25 * 1015) < 1, `the point under the mouse stays put (${under})`);
    assert.ok(v.end - v.start < 400);
    await t.page.keyboard.down("Shift"); await t.page.mouse.wheel(0, 200); await t.page.keyboard.up("Shift");
    const panned = await view(t);
    assert.ok(panned.start > v.start && Math.abs(panned.end - panned.start - (v.end - v.start)) < 1e-6);
    await t.page.keyboard.press("Backspace");
    assert.equal(await view(t), null, "one wheel gesture is one step back");
    await t.page.mouse.move(b.x + b.width * 0.2, b.y + 30); await t.page.mouse.down(); await t.page.mouse.move(b.x + b.width * 0.4, b.y + 30, { steps: 5 }); await t.page.mouse.up();
    const range = await view(t);
    assert.ok(Math.abs(range.start - 203) < 3 && Math.abs(range.end - 406) < 3, JSON.stringify(range));
    await t.page.keyboard.press("f");
    assert.equal(await view(t), null);
    for (let i = 0; i < 30; i++) await t.page.keyboard.press("+");
    const least = await view(t);
    assert.ok(least.end - least.start > 5 && least.end - least.start < 15, "zoom stops at single ticks");
    await t.page.mouse.move(x, b.y + 200); await t.page.mouse.down({ button: "middle" }); await t.page.mouse.move(x - 80, b.y + 200, { steps: 3 }); await t.page.mouse.up({ button: "middle" });
    assert.ok((await view(t)).start > least.start);
  },
  async "markers, distances and clock cycles"(t, h) {
    await h.goto("100 ns");
    await t.page.keyboard.press("m");
    await t.page.keyboard.press("Shift+M");
    await t.page.locator(".dialog input").first().fill("0.3 us");
    await t.page.locator(".dialog label", { hasText: "Name" }).locator("input").fill("done");
    await t.page.locator(".dialog .swatch[title=Pink]").click();
    await t.page.keyboard.press("Enter");
    if (await t.page.locator(".dialog").count()) await t.page.locator(".dialog button[type=submit]").click();
    let { doc } = await t.saved();
    assert.deepEqual(doc.markers.map((m) => [m.name, m.time, m.color]), [["A", 100, "orange"], ["done", 300, "pink"]]);
    await h.menu("clk", "Use as Clock");
    await t.page.locator(".marker-chip", { hasText: "done" }).click();
    assert.match(await t.page.locator(".marker-chip", { hasText: "A" }).getAttribute("title"), /^A at 100 ns\n-200 ns \/ -20 cycles from the cursor/);
    // Drag marker A by its flag, with snapping off.
    const b = await h.box();
    const at = (time) => b.x + (time / 1015) * b.width;
    await t.page.mouse.move(at(100), b.y + 10); await t.page.mouse.down();
    await t.page.keyboard.down("Alt"); await t.page.mouse.move(at(200), b.y + 10, { steps: 5 }); await t.page.mouse.up(); await t.page.keyboard.up("Alt");
    ({ doc } = await t.saved());
    assert.ok(Math.abs(doc.markers[0].time - 200) <= 2, `moved to ${doc.markers[0].time}`);
    await t.page.keyboard.press("Control+z");
    assert.equal((await t.saved()).doc.markers[0].time, 100, "a drag is one undo step");
    await t.page.keyboard.press("Shift+M");
    await t.page.locator(".dialog input").first().fill("5 ms");
    assert.match(await t.page.locator(".dialog .hint").innerText(), /runs from/);
    await t.page.keyboard.press("Enter");
    assert.equal(await t.page.locator(".dialog").count(), 1, "a time outside the simulation is refused");
    await t.page.keyboard.press("Escape");
    await t.page.keyboard.press("Shift+F");
    const v = await view(t);
    assert.ok(v.start > 80 && v.start < 100 && v.end > 300 && v.end < 320);
  },
  async "snapping"(t, h) {
    const b = await h.box();
    const x = b.x + (200 / 1015) * b.width + 3;
    await t.page.mouse.click(x, b.y + RULER + H * 1.5);
    assert.equal(await h.cursor(), "200 ns");
    await t.page.keyboard.down("Alt"); await t.page.mouse.click(x, b.y + RULER + H * 1.5); await t.page.keyboard.up("Alt");
    assert.notEqual(await h.cursor(), "200 ns");
    // The small ruler lines pull too, on the ruler and over a signal with no edge nearby.
    const late = b.y + RULER + H * 2.5;
    const px = (time) => b.x + (time / 1015) * b.width;
    for (const y of [b.y + RULER - 6, late]) {
      await t.page.mouse.click(px(100), late);
      await t.page.mouse.click(px(340) + 3, y);
      assert.equal(await h.cursor(), "340 ns");
    }
    await t.page.mouse.click(px(350), late);
    assert.match(await h.cursor(), /^(349|350|351) ns$/, "there is room between the lines");
    await t.page.keyboard.down("Alt"); await t.page.mouse.click(px(340) + 3, late); await t.page.keyboard.up("Alt");
    assert.notEqual(await h.cursor(), "340 ns", "Alt turns it off");
    await t.page.mouse.move(px(400), late); await t.page.mouse.down(); await t.page.mouse.move(px(460) - 3, late, { steps: 6 }); await t.page.mouse.up();
    assert.equal(await h.cursor(), "460 ns", "and dragging snaps");
  },
  async "reorder, lock, pin, remove, undo and redo"(t, h) {
    await h.drag("late", "clk", 0.2);
    assert.deepEqual(await h.names(), ["late", "clk", "bus [7:0]", "part [3:0]"]);
    await t.page.keyboard.press("Control+z");
    assert.deepEqual(await h.names(), ["clk", "bus [7:0]", "late", "part [3:0]"]);
    await t.page.keyboard.press("Control+y");
    assert.deepEqual((await h.names())[0], "late");
    await h.drag("late", "part [3:0]", 0.8);
    assert.deepEqual(await h.names(), ["clk", "bus [7:0]", "part [3:0]", "late"]);
    await h.menu("clk", /^Lock/);
    await h.drag("clk", "late", 0.8);
    assert.equal((await h.names())[0], "clk", "a locked signal does not move");
    await h.row("clk").click(); await t.page.keyboard.press("Delete");
    assert.equal((await h.names()).length, 4, "or get removed");
    await h.row("clk").click({ button: "right" });
    assert.equal(await t.page.locator(".menu-item", { hasText: "Color" }).getAttribute("aria-disabled"), "true", "or restyled");
    await t.page.keyboard.press("Escape");
    await h.menu("late", "Pin to Top");
    assert.equal((await h.names())[0], "late");
    assert.equal(await t.page.locator(".pinned .name-row").count(), 1);
    await h.row("bus [7:0]").click(); await h.row("part [3:0]").click({ modifiers: ["ControlOrMeta"] });
    await t.page.keyboard.press("Delete");
    assert.deepEqual(await h.names(), ["late", "clk"]);
    await t.page.keyboard.press("Control+z");
    assert.equal((await h.names()).length, 4);
  },
  async "groups"(t, h) {
    await h.row("bus [7:0]").click(); await h.row("late").click({ modifiers: ["Shift"] });
    await t.page.keyboard.press("g");
    await t.page.locator(".dialog input").fill("Data"); await t.page.keyboard.press("Enter");
    assert.deepEqual(await h.names(), ["clk", "Data", "bus [7:0]", "late", "part [3:0]"]);
    await h.drag("clk", "Data", 0.6);
    assert.deepEqual((await t.saved()).doc.items[0].children.map((c) => c.path), ["tb.clk", "tb.bus", "tb.late"]);
    await h.drag("bus [7:0]", "part [3:0]", 0.8);
    assert.deepEqual((await t.saved()).doc.items.map((i) => i.path ?? i.name), ["Data", "tb.part", "tb.bus"]);
    await h.row("Data").locator(".twist").click();
    assert.deepEqual(await h.names(), ["Data", "part [3:0]", "bus [7:0]"]);
    await h.drag("Data", "bus [7:0]", 0.8);
    assert.deepEqual(await h.names(), ["part [3:0]", "bus [7:0]", "Data"]);
    await h.menu("Data", "Ungroup");
    assert.deepEqual(await h.names(), ["part [3:0]", "bus [7:0]", "clk", "late"]);
  },
  async "formats, bits and colors"(t, h) {
    await h.goto("127 ns");
    for (const [name, want] of [["Binary", "0b00001100"], ["Unsigned", "12"], ["Octal", "0o014"], ["Hexadecimal", "0x0C"]]) {
      await h.menu("bus [7:0]", "Format", name);
      assert.equal(await h.value("bus [7:0]"), want);
    }
    await h.row("bus [7:0]").locator(".twist").click();
    assert.equal(await h.value("bus[2]"), "1"); assert.equal(await h.value("bus[0]"), "0");
    await h.row("bus[3]").click(); await t.page.keyboard.press("ArrowRight");
    assert.equal(await h.cursor(), "160 ns", "edges of one bit, not the whole bus");
    const color = () => h.row("clk").locator(".color-bar").evaluate((e) => e.style.background);
    const before = await color();
    await h.row("clk").click({ button: "right" });
    await t.page.locator(".menu-item", { hasText: "Color" }).hover();
    assert.equal(await t.page.locator(".swatch").count(), 16);
    await t.page.locator(".swatch[title=Red]").hover();
    assert.notEqual(await color(), before, "hovering previews");
    await t.page.keyboard.press("Escape");
    assert.equal(await color(), before, "and leaves nothing behind");
    await h.row("clk").click({ button: "right" });
    await t.page.locator(".menu-item", { hasText: "Color" }).hover();
    await t.page.screenshot({ path: "test-output/color-menu.png" });
    await t.page.locator(".custom-color input[type=text]").fill("#12ab9f"); await t.page.keyboard.press("Enter");
    assert.equal(await color(), "rgb(18, 171, 159)");
    assert.deepEqual(await t.page.evaluate(() => window.posts.findLast((m) => m.type === "recentColors").colors), ["#12ab9f"]);
  },
  async "signal bay and search"(t, h) {
    const tree = t.page.locator(".tree-row");
    await tree.filter({ hasText: "sub" }).click();
    await tree.filter({ hasText: "inner" }).click();
    assert.equal((await h.names()).at(-1), "inner");
    await tree.filter({ hasText: "inner" }).click();
    assert.equal((await h.names()).length, 4);
    assert.equal(await tree.filter({ hasText: "WIDTH" }).count(), 0, "parameters start hidden");
    await t.page.keyboard.press("Control+f"); await t.page.keyboard.type("tb inn");
    await t.page.waitForFunction(() => document.querySelectorAll(".tree-row").length === 1);
    assert.equal(await tree.filter({ hasText: "inner" }).count(), 1);
    await t.page.keyboard.press("Enter");
    assert.equal((await h.names()).at(-1), "inner");
    await t.page.locator("#search").fill("width");
    await t.page.locator(".tree .link").click();
    await t.page.waitForFunction(() => /WIDTH/.test(document.querySelector(".tree").innerText) && document.querySelectorAll(".tree-row").length === 1);
  },
  async "reload keeps the layout, and saved layouts come back"(t, h) {
    await h.menu("bus [7:0]", "Format", "Unsigned");
    await h.goto("500 ns"); await t.page.keyboard.press("m"); await t.page.keyboard.press("+");
    const before = await t.saved();
    await t.send("$timescale 1ns $end\n$scope mod", { reload: true });
    await t.page.waitForTimeout(150);
    assert.equal(await h.value("bus [7:0]"), "50", "a half-written file is ignored");
    await t.send(sample({ end: 2000 }).replaceAll("late", "renamed"), { reload: true });
    await t.page.waitForFunction(() => document.querySelector(".status").innerText.includes("2 µs"));
    assert.equal(await h.value("bus [7:0]"), "50");
    assert.deepEqual((await t.saved()).view, before.view);
    assert.equal(await t.page.locator(".name.missing").innerText(), "late", "a missing signal keeps its place");
    const again = await open(sample(), { layout: before });
    const g = helpers(again);
    assert.equal(await g.value("bus [7:0]"), "50");
    assert.equal(await again.page.locator(".marker-chip").count(), 1);
    assert.deepEqual((await again.saved())?.view ?? before.view, before.view);
    assert.deepEqual(again.problems, []);
    await again.close();
  },
  async "export"(t, h) {
    const exported = async (item) => {
      await t.page.locator("[aria-label='Export image']").click();
      await t.page.locator(".menu-item", { hasText: item }).click();
      await t.page.waitForFunction(() => window.posts.at(-1).type === "export");
      return Buffer.from(await t.page.evaluate(() => { const p = window.posts.pop(); return Array.from(p.bytes); }));
    };
    await t.page.keyboard.press("m"); await t.saved();
    const { writeFileSync } = await import("node:fs");
    const png = await exported("PNG");
    assert.equal(png.subarray(1, 4).toString(), "PNG");
    writeFileSync("test-output/export.png", png);
    await t.page.locator("[aria-label='Export image']").click();
    await t.page.locator(".menu-item", { hasText: "Light Background" }).click();
    const svg = (await exported("SVG")).toString();
    writeFileSync("test-output/export.svg", svg);
    for (const text of ["bus [7:0]", "clk", "0xX"]) assert.ok(svg.includes(text), text);
    assert.ok(await t.page.evaluate((s) => !new DOMParser().parseFromString(s, "image/svg+xml").querySelector("parsererror"), svg));
    await t.page.locator("[aria-label='Export image']").click();
    await t.page.locator(".menu-item", { hasText: "Copy Image" }).click();
    await t.page.waitForFunction(() => /copied/i.test(document.querySelector(".notice").innerText));
    assert.ok(await t.page.evaluate(async () => (await navigator.clipboard.read())[0].types.includes("image/png")));
  },
  async "settings"(t, h) {
    const b = await h.box();
    await t.page.mouse.move(b.x + 200, b.y + 200);
    await t.page.evaluate((c) => window.postMessage({ type: "config", config: c }, "*"), { ...config, scrollAction: "scroll", rowHeight: 80, defaultFormat: "unsigned" });
    await t.page.waitForTimeout(100);
    assert.equal((await h.row("clk").boundingBox()).height, 80);
    await t.page.setViewportSize({ width: 1000, height: 300 });
    await t.page.waitForTimeout(100);
    await t.page.mouse.wheel(0, 100); await t.page.waitForTimeout(100);
    assert.equal(await view(t), null, "scrolling does not zoom now");
    assert.ok((await t.page.locator(".names-scroll").evaluate((e) => e.scrollTop)) > 0);
  },
};
const fileTests = {
  async "state names from the file"() {
    const t = await open(`$timescale 1ns $end
$scope module tb $end
$var reg 1 c clk $end
$scope module dut $end
$var parameter 1 p STATE_IDLE $end
$var parameter 1 q STATE_BUSY $end
$var reg 1 s state $end
$upscope $end
$upscope $end
$enddefinitions $end
#0
0p
1q
0c
xs
#5
0s
#15
1s
#25
0s
#40
1c
`);
    const h = helpers(t);
    await t.page.locator("#search").fill("dut state"); await t.page.waitForTimeout(150);
    await t.page.locator(".tree-row", { hasText: "state" }).first().click();
    assert.equal(await h.value("state"), "x");
    await h.goto("5 ns");
    await h.row("state").locator(".badge").click();
    assert.equal(await h.value("state"), "IDLE");
    await h.row("state").click(); await t.page.keyboard.press("ArrowRight");
    assert.equal(await h.value("state"), "BUSY");
    await t.page.screenshot({ path: "test-output/states.png" });
    await h.menu("state", "Name Values");
    assert.equal(await t.page.locator(".value-names input").nth(1).inputValue(), "IDLE");
    await t.page.locator(".value-names input").nth(1).fill("WAITING"); await t.page.locator(".dialog button[type=submit]").click();
    await h.goto("5 ns");
    assert.equal(await h.value("state"), "WAITING");
    return t;
  },
  async "states in the format menu, and names without a prefix"() {
    const t = await open("test-files/fsm.vcd");
    const h = helpers(t);
    const p = t.page;
    const format = async (signal) => { await h.row(signal).click({ button: "right" }); await p.locator(".menu-item", { hasText: "Format" }).hover(); return p.locator(".menu .menu .menu-item, .menu-item").filter({ hasText: /^States/ }); };
    await p.locator("#search").fill("u_ctrl"); await p.waitForTimeout(150);
    for (const s of ["state", "sent"]) await p.locator(".tree-row", { hasText: s }).first().click();
    await h.goto("100 ns");
    assert.equal(await h.value("state [1:0]"), "0x2");
    await (await format("state [1:0]")).click();
    assert.equal(await h.value("state [1:0]"), "SEND");
    await format("state [1:0]"); await p.locator(".menu-item", { hasText: "Binary" }).click();
    assert.equal(await h.value("state [1:0]"), "0b10");
    await (await format("state [1:0]")).click();
    assert.equal(await h.value("state [1:0]"), "SEND");
    // Straight from Format to States, crossing the items below Format.
    await format("state [1:0]"); await p.locator(".menu-item", { hasText: "Binary" }).click();
    const states = await format("state [1:0]");
    const from = await p.locator(".menu-item", { hasText: "Format" }).boundingBox(), to = await states.boundingBox();
    await p.mouse.move(from.x + 40, from.y + 12); await p.mouse.move(to.x + 40, to.y + 12, { steps: 12 }); await p.waitForTimeout(450);
    await p.mouse.down(); await p.mouse.up();
    assert.equal(await h.value("state [1:0]"), "SEND");
    const other = await format("state [1:0]");
    await p.locator(".menu-item", { hasText: "Copy Path" }).hover(); await p.waitForTimeout(450);
    assert.equal(await other.count(), 0, "resting on another item closes the submenu");
    await p.keyboard.press("Escape");
    const none = await format("sent [2:0]");
    assert.equal(await none.getAttribute("aria-disabled"), "true");
    await p.screenshot({ path: "test-output/states-menu.png" });
    await p.keyboard.press("Escape");
    return t;
  },
  async "shortcuts work after clicking the waves, and cycles are counted"() {
    const t = await open("test-files/fsm.vcd");
    const h = helpers(t);
    const p = t.page;
    const b = await p.locator("canvas").boundingBox();
    const chips = () => p.locator(".marker-chip").count();
    await h.menu("clk", "Use as Clock");
    await p.locator("#search").click();
    await p.mouse.click(b.x + 200, b.y + 100); await p.keyboard.press("m");
    assert.equal(await p.locator("#search").inputValue(), "");
    assert.equal(await chips(), 1);
    await p.waitForTimeout(80);
    await p.screenshot({ path: "test-output/marker-at-cursor.png" });
    await p.locator(".toolbar .time").click();
    await p.mouse.click(b.x + 300, b.y + 100);
    await p.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "\u05e6", code: "KeyM", bubbles: true })));
    await p.waitForTimeout(100);
    assert.equal(await chips(), 2, "M on a keyboard set to another alphabet");
    await h.goto("0 ns"); await p.keyboard.press("m"); await h.goto("100 ns");
    const chip = p.locator(".marker-chip").first();
    assert.equal(await chip.innerText(), "C", "only the name is in the bar");
    assert.match(await chip.getAttribute("title"), /^C at 0 ps\n-100 ns \/ -10 cycles from the cursor/);
    await p.mouse.move(b.x + 6, b.y + 9); await p.waitForTimeout(60);
    assert.match(await p.locator("canvas").getAttribute("title"), /^C at 0 ps\n-100 ns \/ -10 cycles from the cursor$/);
    assert.equal((await p.locator(".cycle").innerText()).replace(/\s+/g, " ").trim(), "clk cycle 10");
    assert.match(await p.locator(".cycle").getAttribute("title"), /^Clock: fsm\.clk\nPeriod here: 10 ns\n/);
    assert.ok((await p.locator(".cycle").boundingBox()).x < (await p.locator(".markers").boundingBox()).x, "the clock is at the left");
    for (let i = 0; i < 10; i++) { await h.goto(`${350 + i * 20} ns`); await p.keyboard.press("m"); }
    await h.goto("600 ns");
    await p.screenshot({ path: "test-output/cycles.png" });
    return t;
  },
  async "FST files, with their state names and text"() {
    const same = async (file) => { const t = await open(file); const h = helpers(t); await h.goto("205 ns"); const out = await Promise.all((await h.names()).map(async (n) => [n, await h.value(n)])); await t.close(); return out; };
    const [fst, vcd] = await Promise.all([same("test-files/fsm.fst"), same("test-files/fsm.vcd")]);
    assert.ok(fst.length > 5);
    assert.deepEqual(fst, vcd);
    const t = await open("test-files/state_names.fst");
    const h = helpers(t);
    await h.goto("150 ns");
    assert.equal(await h.value("phase_q [2:0]"), "0x2");
    await h.menu("phase_q [2:0]", "Format", "States");
    assert.equal(await h.value("phase_q [2:0]"), "DATA");
    assert.equal(await h.value("message"), "byte 0x5a");
    await t.page.screenshot({ path: "test-output/fst.png" });
    return t;
  },
  async "analog view, in taller rows"() {
    const t = await open("test-files/analog.vcd", { size: { width: 1280, height: 900 } });
    const h = helpers(t);
    const p = t.page;
    const tall = async (label) => Math.round((await h.row(label).boundingBox()).height);
    for (const label of ["volts", "adc [11:0]", "filtered [15:0]", "sawtooth [7:0]", "fifo_level [4:0]", "dac [7:0]"]) await h.menu(label, "Analog", label === "fifo_level [4:0]" ? "Steps" : "Lines");
    assert.equal(await tall("volts"), 3 * H);
    assert.equal(await tall("clk"), H);
    // Curves show decimals by themselves, but a format that was picked stays.
    const adc = "adc [11:0]";
    assert.match(await h.value(adc), /^\d+$/);
    await h.menu(adc, "Format", "Hexadecimal");
    assert.match(await h.value(adc), /^0x/);
    await p.keyboard.press("Control+z");
    assert.match(await h.value(adc), /^\d+$/);
    await h.menu(adc, "Analog", "Off");
    assert.match(await h.value(adc), /^0x/, "back to the usual format");
    await p.keyboard.press("Control+z");
    await h.menu("filtered [15:0]", "Format", "Signed Decimal");
    // Rows and waves stay lined up: clicking the wave of a signal below tall rows selects that signal.
    const row = await h.row("dac [7:0]").boundingBox(), b = await h.box();
    await p.mouse.click(b.x + 300, row.y + row.height - 8);
    assert.equal(await h.row("dac [7:0]").getAttribute("aria-selected"), "true");
    const seen = (x, y, w, hh) => p.locator("canvas").evaluate((c, [x, y, w, hh]) => { const s = c.getContext("2d").getImageData(x, y, w, hh).data; let n = 0; for (let i = 0; i < s.length; i += 4) if (Math.max(s[i], s[i + 1], s[i + 2]) - Math.min(s[i], s[i + 1], s[i + 2]) > 60) n++; return n; }, [x, y, w, hh]);
    const volts = (await h.row("volts").boundingBox()).y - b.y;
    assert.ok(await seen(100, volts + 5, 400, 20) > 20 && await seen(100, volts + 65, 400, 20) > 20, "the curve reaches both ends of the row");
    await p.screenshot({ path: "test-output/analog.png" });
    await p.mouse.move(b.x + 200, b.y + 200); for (let i = 0; i < 6; i++) await p.mouse.wheel(0, -240);
    await p.waitForTimeout(100); await p.screenshot({ path: "test-output/analog-zoomed.png" });
    // Undo, bits and dragging work around tall rows.
    for (const [part, after] of [[2.7, 1], [0.3, -1]]) {
      await h.drag("clk", "sawtooth [7:0]", part);
      const names = await h.names();
      assert.equal(names.indexOf("clk"), names.indexOf("sawtooth [7:0]") + after, "lands on the half of the tall row it was dropped on");
    }
    await p.keyboard.press("Control+z");
    await p.keyboard.press("Control+z");
    await h.menu("volts", "Analog", "Off");
    assert.equal(await tall("volts"), H);
    await p.keyboard.press("Control+z");
    assert.equal(await tall("volts"), 3 * H);
    assert.equal((await t.saved()).doc.items.find((i) => i.path === "analog.volts").analog, "lines");
    await h.row("clk").click({ button: "right" });
    assert.equal(await p.locator(".menu-item", { hasText: "Analog" }).getAttribute("aria-disabled"), "true");
    await p.keyboard.press("Escape");
    await p.locator(".toolbar button[aria-label^='Export image']").click(); await p.locator(".menu-item", { hasText: "Save as SVG" }).click();
    const svg = await p.waitForFunction(() => { const m = window.posts.find((x) => x.type === "export"); return m && new TextDecoder().decode(m.bytes); });
    assert.match(await svg.jsonValue(), /stroke-dasharray="2,4"/, "with the zero line of a signed signal");
    return t;
  },
  async "GHW files, with VHDL types"() {
    const t = await open("test-files/uart_vhdl.ghw");
    const h = helpers(t);
    const p = t.page;
    const names = await h.names();
    for (const n of ["clk", "bus_z [3:0]", "volts", "word", "gap", "sent[0] [7:0]"]) assert.ok(names.includes(n), `${n} in ${names}`);
    const add = async (what) => { await p.locator("#search").fill(what); await p.waitForTimeout(100); await p.locator("#search").press("Enter"); await p.waitForTimeout(100); };
    await add("dut.state"); await add("packet.level"); await p.locator("#search").fill("");
    await h.goto("50 ns");
    assert.equal(await h.value("state"), "send", "state names show without asking");
    assert.equal(await h.value("level"), "-3");
    await h.menu("state", "Format", "Binary");
    assert.equal(await h.value("state"), "0b10");
    await h.menu("state", "Format", "States");
    assert.equal(await h.value("state"), "send");
    await h.menu("level", "Analog", "Steps");
    await p.screenshot({ path: "test-output/ghw.png" });
    const packaged = await open("tests/files/types.ghw");
    const first = await helpers(packaged).names();
    assert.ok(first.includes("df [7:0]") && !first.includes("global [3:0]"), `the design shows first, not its package: ${first}`);
    await packaged.close();
    return t;
  },
  async "GTKWave layouts"() {
    const t = await open("test-files/fsm.vcd");
    const h = helpers(t);
    const p = t.page;
    const before = await h.names();
    await p.locator(".toolbar button[aria-label^='Open other files']").click(); await p.locator(".menu-item", { hasText: "Load GTKWave Layout" }).click();
    assert.equal(await p.evaluate(() => window.posts.at(-1).type), "openGtkw");
    const send = (text) => p.evaluate((text) => window.postMessage({ type: "gtkw", name: "fsm.gtkw", text }, "*"), text);
    await send(readFileSync("test-files/fsm.gtkw", "utf8")); await p.waitForTimeout(80);
    assert.deepEqual(await h.names(), ["clk", "Control", "state [1:0]", "start", "Data", "ready", "done"]);
    assert.match(await p.locator(".notice").innerText(), /^Loaded 6 signals from fsm.gtkw. 1 not in this file. 1 signal inverted/);
    assert.equal(await h.cursor(), "205 ns");
    assert.equal(await h.value("state [1:0]"), "0b10");
    assert.deepEqual(await p.locator(".marker-chip").allInnerTexts(), ["Start", "C"]);
    await p.screenshot({ path: "test-output/gtkw.png" });
    await p.keyboard.press("Control+z");
    assert.deepEqual(await h.names(), before, "one undo brings the old layout back");
    await send("@28\nother.clk\n"); await p.waitForTimeout(80);
    assert.deepEqual(await h.names(), before, "a layout for another design changes nothing");
    assert.match(await p.locator(".notice").innerText(), /None of the signals/);
    // Clicking a .gtkw file in VS Code sends the waveform and the layout together.
    const gtkw = { name: "fsm.gtkw", text: readFileSync("test-files/fsm.gtkw", "utf8") };
    const both = await open("test-files/fsm.vcd", { extra: { gtkw } });
    assert.deepEqual(await helpers(both).names(), ["clk", "Control", "state [1:0]", "start", "Data", "ready", "done"]);
    assert.ok(await both.page.locator("[aria-label^='Undo']").isDisabled(), "the layout is the starting point, not a change");
    assert.deepEqual(both.problems, []);
    await both.close();
    return t;
  },
  async "comparing with another run"() {
    const t = await open("test-files/fsm.vcd");
    const h = helpers(t);
    const p = t.page;
    const compare = (file, name = file.split("/").pop()) => p.evaluate(({ data, name }) => window.postMessage({ type: "comparison", name, bytes: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) }, "*"), { data: readFileSync(file).toString("base64"), name });
    await p.locator(".toolbar button[aria-label^='Open other files']").click(); await p.locator(".menu-item", { hasText: "Compare with" }).click();
    assert.equal(await p.evaluate(() => window.posts.at(-1).type), "openComparison");
    const before = await h.names();
    await compare("test-files/fsm.fst"); await p.waitForSelector(".compare");
    assert.match(await p.locator(".compare-text").innerText(), /^All 20 signals match fsm.fst/, "the same run as VCD and FST");
    assert.deepEqual(await h.names(), before);
    await compare("test-files/fsm_bug.fst"); await p.locator(".compare-text", { hasText: "fsm_bug" }).waitFor();
    const text = await p.locator(".compare-text").innerText();
    assert.match(text, /^\d+ of 20 signals differ from fsm_bug.fst, first at \d+ ns/);
    const names = await h.names();
    assert.equal(names[names.indexOf("valid") + 1], "in fsm_bug.fst", "a differing signal is followed by its other self");
    assert.notEqual(names[names.indexOf("clk") + 1], "in fsm_bug.fst", "a matching one is not");
    await p.locator(".compare button", { hasText: "not shown" }).click();
    assert.deepEqual((await h.names()).filter((n) => !n.startsWith("in ")).slice(before.length), ["next [1:0]", "sent [2:0]", "state [1:0]"], "each signal once, under one name");
    await h.goto("0 ns");
    await p.locator(".compare button[aria-label='Next difference']").click();
    const at = (await p.locator(".toolbar .time").inputValue());
    assert.ok(text.includes(`first at ${at}`), `${text} / ${at}`);
    const cell = (label) => p.locator(`.name-row[data-row="${label}"] .value-cell`).first();
    const both = async () => { const rows = await p.locator(".name-row").evaluateAll((r) => r.map((x) => [x.dataset.row, x.querySelector(".value-cell")?.innerText])); return rows.flatMap(([n, v], i) => (rows[i + 1]?.[0] === "in fsm_bug.fst" ? [[n, v, rows[i + 1][1]]] : [])); };
    assert.ok((await both()).some(([, a, b]) => a !== b), "some values differ at the first difference");
    assert.ok(await cell("valid").count());
    const pink = await p.locator("canvas").evaluate((c) => { const s = c.getContext("2d").getImageData(0, 44, c.width, c.height - 44).data; let n = 0; for (let i = 0; i < s.length; i += 4) if (s[i] > 240 && Math.abs(s[i + 1] - 122) < 8 && Math.abs(s[i + 2] - 198) < 8) n++; return n; });
    assert.ok(pink > 50, "differences are marked");
    await p.screenshot({ path: "test-output/compare.png" });
    await p.locator(".compare button[aria-label='Previous difference']").click();
    assert.match(await p.locator(".notice").innerText(), /No differences before/);
    // Menus on the extra row still work on the signal, and a new run of the first file is compared again.
    await p.locator('.name-row[data-row="in fsm_bug.fst"]').first().click({ button: "right" });
    assert.ok(await p.locator(".menu-item", { hasText: "Color" }).count());
    await p.keyboard.press("Escape");
    await t.send(readFileSync("test-files/fsm_bug.fst"), { reload: true }); await p.waitForTimeout(400);
    assert.match(await p.locator(".compare-text").innerText(), /^All 20 signals match fsm_bug.fst/);
    await compare("test-files/basic.vcd"); await p.waitForTimeout(300);
    assert.match(await p.locator(".compare-text").innerText(), /^No signal has the same name in basic.vcd/);
    await p.locator(".compare button[aria-label='Stop comparing']").click();
    assert.equal(await p.locator(".compare").count(), 0);
    await compare("tests/ui.mjs"); await p.waitForTimeout(300);
    assert.match(await p.locator(".notice").innerText(), /ui.mjs could not be read/);
    return t;
  },
  async "a broken file explains itself"() {
    const t = await open("this is not\na waveform\n");
    assert.match(await t.page.locator("[role=alert]").innerText(), /enddefinitions/);
    return t;
  },
  async "theme switch"() {
    const { themeOf } = await import("./harness.mjs");
    const t = await open(sample());
    const pixel = () => t.page.locator("canvas").evaluate((c) => [...c.getContext("2d").getImageData(c.width - 3, c.height - 3, 1, 1).data].slice(0, 3));
    const before = await pixel();
    await t.page.evaluate(({ style, cls }) => { document.documentElement.setAttribute("style", style); document.body.className = cls; }, themeOf("light"));
    await t.page.waitForTimeout(100);
    const after = await pixel();
    assert.ok(before[0] < 60 && after[0] > 200, `${before} -> ${after}`);
    return t;
  },
};
const only = process.argv[2];
const jobs = [
  ...Object.entries(tests).map(([name, f]) => [name, async () => { const t = await open(sample()); await f(t, helpers(t)); return t; }]),
  ...Object.entries(fileTests),
].filter(([name]) => !only || name.includes(only));
let failed = 0;
const run = async () => {
  for (let job; (job = jobs.shift()); ) {
    const [name, f] = job;
    try {
      const t = await Promise.race([f(), new Promise((_, no) => setTimeout(() => no(new Error("took longer than 40 s")), 40000))]);
      assert.deepEqual(t.problems, []);
      await t.close();
      console.log(`ok    ${name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL  ${name}\n      ${String(e.message).split("\n").slice(0, 8).join("\n      ")}\n      ${(e.stack ?? "").split("\n").find((l) => l.includes("ui.mjs")) ?? ""}`);
    }
  }
};
await Promise.all([run(), run(), run(), run()]);
await stop();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
