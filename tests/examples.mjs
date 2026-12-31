/** Screenshots of every file in test-files, plus a narrow window. Usage: node tests/examples.mjs */
import { mkdirSync, readdirSync } from "node:fs";
import { open, stop } from "./harness.mjs";
mkdirSync("test-output", { recursive: true });
const jobs = readdirSync("test-files").filter((f) => f.endsWith(".vcd")).map((f) => [f, { width: 1280, height: 760 }]);
jobs.push(["fsm.vcd", { width: 620, height: 500 }]);
await Promise.all(jobs.map(async ([f, size]) => {
  const t = await open(`test-files/${f}`, { size });
  const box = await t.page.locator(".toolbar").evaluate((e) => [e.scrollWidth, e.clientWidth]);
  await t.page.screenshot({ path: `test-output/example-${f}-${size.width}.png` });
  console.log(f, size.width, "toolbar needs/has", box.join("/"), "problems:", t.problems);
  await t.close();
}));
await stop();
