/** Prints every signal's value at every moment, scalar by scalar. Compared with tests/ghw.py by tests/ghw.sh. */
import { readFileSync } from "node:fs";
import { bitsText } from "../src/core/format";
import { Kind, realOf, sampleAt, scopePath, valueOffset, varPath } from "../src/core/model";
import { readWaves } from "../src/core/read";

const start = performance.now();
const d = readWaves(readFileSync(process.argv[2]));
console.error(`${(performance.now() - start).toFixed(0)} ms, ${d.vars.length} vars, ${d.times.length} changes, end ${d.end} fs, warnings: ${d.warnings.join(" | ") || "none"}`);
/** Records and arrays go back together, because ghwdump lists them as one signal. */
const whole = (v: number) => {
  let scope = d.vars[v].scope;
  let name = d.vars[v].name;
  while (d.scopes[scope].kind === "record") {
    name = d.scopes[scope].name;
    scope = d.scopes[scope].parent;
  }
  // An odd VHDL name is written between backslashes and can hold anything.
  return `${scopePath(d, scope)}.${name.startsWith("\\") ? name : name.replace(/\[.*$/, "")}`;
};
const units: Record<string, bigint> = { fs: 1n, ps: 1000n, ns: 10n ** 6n, us: 10n ** 9n, ms: 10n ** 12n, sec: 10n ** 15n, min: 6n * 10n ** 16n, hr: 36n * 10n ** 17n };
const groups = new Map<string, number[]>();
d.vars.forEach((_, v) => groups.set(whole(v), [...(groups.get(whole(v)) ?? []), v]));
const text = (v: number, time: number) => {
  const { sig, names, type } = d.vars[v];
  const k = sampleAt(d, sig, time);
  if (k < d.first[sig]) return `none ${varPath(d, v)}`;
  if (d.kind[sig] === Kind.Real) return Number(realOf(d, sig, k).toPrecision(6)).toString();
  if (d.kind[sig] === Kind.Text) {
    const s = d.strings[d.values[valueOffset(d, sig, k)]];
    const m = /^(-?\d+) (\w+)$/.exec(s);
    return / time$/.test(type) && m ? String(BigInt(m[1]) * units[m[2]]) : [...s].join(" ");
  }
  const bits = bitsText(d, sig, k);
  if (names) return names[bits];
  return d.vars[v].look === "signed" && !/signed$/.test(type) ? String(BigInt.asIntN(bits.length, BigInt(`0b${bits}`))) : [...bits].join(" ");
};
const times = [...new Set(d.times)].sort((a, b) => a - b);
for (const [name, vars] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1))) {
  let last = "";
  for (const time of times) {
    const now = vars.map((v) => text(v, time)).join(" ");
    if (now !== last) console.log(`${name} ${time} ${now}`);
    last = now;
  }
}
