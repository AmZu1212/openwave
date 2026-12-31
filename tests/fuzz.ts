/** Feeds damaged and cut-off copies of waveform files to the readers for 40 seconds. They may refuse a file, but never hang or eat memory. */
import { readFileSync } from "node:fs";
import { readWaves } from "../src/core/read";

let seed = 7;
const random = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * n);
const files = process.argv.slice(2).map((f) => new Uint8Array(readFileSync(f)));
const outcomes = new Map<string, number>();
let slowest = 0, count = 0, memory = 0;
const run = (bytes: Uint8Array) => {
  const start = performance.now();
  let outcome = "read";
  try {
    if (readWaves(bytes).warnings.length) outcome = "read, with a warning";
  } catch (e) {
    outcome = e instanceof Error ? `${e.constructor.name}: ${e.message.replace(/\d+/g, "N")}` : String(e);
  }
  slowest = Math.max(slowest, performance.now() - start);
  outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
  if (++count % 200 === 0) memory = Math.max(memory, process.memoryUsage().rss);
};
for (const f of files) for (let k = 0; k < f.length; k += Math.ceil(f.length / 400)) run(f.slice(0, k));
const stop = performance.now() + 40000;
while (performance.now() < stop) {
  const bytes = files[random(files.length)].slice();
  const reach = random(2) ? Math.min(3000, bytes.length) : bytes.length;
  for (let k = 1 + random(6); k > 0; k--) bytes[random(reach)] = random(3) ? random(256) : 255;
  run(bytes);
}
console.log(`${count} files, slowest ${slowest.toFixed(0)} ms, peak memory ${(memory / 1e6).toFixed(0)} MB`);
for (const [outcome, n] of [...outcomes].sort((a, b) => b[1] - a[1])) console.log(String(n).padStart(8), outcome);
// Anything but a plain Error is a bug in a reader.
process.exit([...outcomes.keys()].some((o) => /^\w+Error:/.test(o)) ? 1 : 0);
