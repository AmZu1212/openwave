import { mkdirSync } from "node:fs";
import { open, stop } from "./harness.mjs";
mkdirSync("test-output", { recursive: true });
await Promise.all([["fsm", "dark"], ["fsm", "light"], ["x_examples", "contrast"], ["z_examples", "light"]].map(async ([f, theme]) => {
  const t = await open(`test-files/${f}.vcd`, { theme });
  await t.page.screenshot({ path: `test-output/${f}-${theme}.png` });
  console.log(f, theme, "problems:", t.problems);
  await t.close();
}));
await stop();
