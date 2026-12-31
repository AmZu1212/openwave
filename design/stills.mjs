/** Takes the README's picture of the analog view. Usage: node design/stills.mjs */
import { open, stop } from "../tests/harness.mjs";
const row = (t, label) => t.page.locator(`.name-row[data-row="${label}"]`);
const menu = async (t, label, ...path) => { await row(t, label).click({ button: "right" }); for (const p of path) await t.page.locator(".menu-item", { hasText: p }).last().click(); };
const goto = async (t, time) => { await t.page.locator(".toolbar .time").fill(time); await t.page.keyboard.press("Enter"); };

const a = await open("test-files/analog.vcd", { size: { width: 1200, height: 560 }, scale: 2 });
for (const label of ["clk", "n [31:0]", "filling", "sawtooth [7:0]"]) { await row(a, label).click(); await a.page.keyboard.press("Delete"); }
await menu(a, "filtered [15:0]", "Format", "Signed Decimal");
await menu(a, "adc [11:0]", "Format", "Unsigned Decimal");
for (const label of ["volts", "adc [11:0]", "filtered [15:0]", "dac [7:0]"]) await menu(a, label, "Analog", "Lines");
await menu(a, "fifo_level [4:0]", "Analog", "Steps");
await goto(a, "2.6 us"); await a.page.keyboard.press("Escape");
await a.page.waitForTimeout(200);
await a.page.screenshot({ path: "media/readme/analog.png" });

await stop();
process.exit(0);
