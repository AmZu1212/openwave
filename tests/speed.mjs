/** Times loading and drawing on a large generated file: 2,000 signals and about 5 million changes. */
import { open, stop } from "./harness.mjs";

const u = await open("$timescale 1ns $end\n$scope module a $end\n$var wire 1 ! a $end\n$upscope $end\n$enddefinitions $end\n#0\n0!\n#10\n1!\n");
const load = await u.page.evaluate(async () => {
  const id = (n) => { let s = ""; do { s += String.fromCharCode(33 + (n % 94)); n = Math.floor(n / 94); } while (n); return s; };
  const parts = ["$timescale 1ps $end\n$scope module big $end\n"];
  for (let i = 0; i < 2000; i++) parts.push(i % 2 ? `$var wire 32 ${id(i)} bus${i} [31:0] $end\n` : `$var wire 1 ${id(i)} sig${i} $end\n`);
  parts.push("$upscope $end\n$enddefinitions $end\n");
  let seed = 1;
  const rand = () => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff);
  for (let t = 0; t < 100000; t++) {
    let s = `#${t * 500}\n${t & 1}!\n`;
    for (let k = 0; k < 50; k++) { const i = 1 + (rand() >> 8) % (k < 25 ? 40 : 1999); s += i % 2 ? `b${rand().toString(2)} ${id(i)}\n` : `${(rand() >> 10) & 1}${id(i)}\n`; }
    parts.push(s);
  }
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  const size = bytes.length;
  let longest = 0, last = performance.now(), on = true;
  const beat = () => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; if (on) setTimeout(beat, 0); };
  const start = performance.now();
  last = start;
  window.postMessage({ type: "file", name: "large.vcd", bytes, reload: true, config: { scrollAction: "zoom", defaultFormat: "hex", rowHeight: 24, snapToEdges: true } }, "*", [bytes.buffer]);
  beat();
  while (!/49\.\d+ µs/.test(document.querySelector(".status").innerText)) await new Promise((r) => setTimeout(r, 10));
  on = false;
  return { size, ms: performance.now() - start, longest };
});
console.log(`${(load.size / 1e6).toFixed(0)} MB loaded in ${load.ms.toFixed(0)} ms, longest UI pause ${load.longest.toFixed(0)} ms`);
await u.page.locator(".tree-row", { hasText: "big" }).click({ button: "right" });
await u.page.locator(".menu-item", { hasText: /^Add \d+ Signals$/ }).click();
await u.page.waitForTimeout(300);
const frames = await u.page.evaluate(async () => {
  const c = document.querySelector("canvas"), b = c.getBoundingClientRect(), out = [];
  for (let i = 0; i < 90; i++) {
    c.dispatchEvent(new WheelEvent("wheel", { deltaY: i < 45 ? -120 : 120, clientX: b.x + 400, clientY: b.y + 200, bubbles: true, cancelable: true }));
    const start = performance.now();
    await new Promise((r) => requestAnimationFrame(() => { const m = new MessageChannel(); m.port1.onmessage = r; m.port2.postMessage(0); }));
    out.push(performance.now() - start);
  }
  return out.sort((x, y) => x - y);
});
console.log(`zooming: median frame ${frames[45].toFixed(1)} ms, 95% under ${frames[85].toFixed(1)} ms, worst ${frames[89].toFixed(1)} ms`);
await u.page.screenshot({ path: "test-output/large.png" });
console.log("problems:", u.problems);
await stop();
process.exit(0);
