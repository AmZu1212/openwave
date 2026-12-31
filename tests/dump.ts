/** Prints a digest of every variable's history. Compared with tests/reference.py, an independent parser. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { bitsText } from "../src/core/format";
import { Kind, realOf, valueOffset, varPath } from "../src/core/model";
import { readWaves } from "../src/core/read";

const file = readFileSync(process.argv[2]);
const start = performance.now();
const d = readWaves(file);
const ms = performance.now() - start;
const lines = [`ts ${d.tickMagnitude} ${d.tickExponent} end ${d.end}`];
const cache = new Map<number, string>();
d.vars.forEach((v, i) => {
  let h = cache.get(v.sig);
  if (!h) {
    const out: string[] = [];
    for (let k = d.first[v.sig]; k < d.first[v.sig + 1]; k++) out.push(`${d.times[k]}:${d.kind[v.sig] === Kind.Real ? realOf(d, v.sig, k).toFixed(6) : d.kind[v.sig] === Kind.Text ? d.strings[d.values[valueOffset(d, v.sig, k)]] : bitsText(d, v.sig, k)}`);
    cache.set(v.sig, (h = `${out.length} ${createHash("sha1").update(out.join(";")).digest("hex")}`));
  }
  lines.push(`${varPath(d, i)} ${h}`);
});
console.log([lines[0], ...new Set(lines.slice(1))].slice(0).sort().join("\n"));
console.error(`${ms.toFixed(0)} ms, ${d.vars.length} vars, ${d.times.length} changes, warnings: ${d.warnings.join(" | ") || "none"}`);
