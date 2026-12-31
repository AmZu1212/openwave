import { Kind, type Scope, type Variable, type WaveData } from "./model";
import { CODE, Recorder, splitName } from "./recorder";

const UNITS: Record<string, number> = { s: 0, ms: -3, us: -6, ns: -9, ps: -12, fs: -15 };
/** Identifier codes of up to three characters index a flat table instead of a map. */
const TABLE = 95 ** 3;

const latin = new TextDecoder("latin1");
const utf8 = new TextDecoder("utf-8");

export function parseVcd(buf: Uint8Array, onProgress?: (fraction: number) => void): WaveData {
  const n = buf.length;
  let pos = 0;
  let s = 0;
  let e = 0;
  /** Advances to the next whitespace-separated token, buf[s..e). */
  const next = (): boolean => {
    while (pos < n && buf[pos] <= 32) pos++;
    s = pos;
    while (pos < n && buf[pos] > 32) pos++;
    e = pos;
    return s < e;
  };
  const text = () => utf8.decode(buf.subarray(s, e));
  const isEnd = () => e - s === 4 && buf[s] === 36 && buf[s + 1] === 101 && buf[s + 2] === 110 && buf[s + 3] === 100;
  const section = (): string[] => {
    const out: string[] = [];
    while (next() && !isEnd()) out.push(text());
    return out;
  };

  const warnings: string[] = [];
  const scopes: Scope[] = [{ name: "", kind: "root", parent: -1 }];
  const scopeKeys = new Map<string, number>();
  const vars: Variable[] = [];
  const varKeys = new Set<string>();
  const kinds: number[] = [];
  const widths: number[] = [];
  const ids = new Map<string, number>();
  let scope = 0;
  let date = "";
  let version = "";
  let tickMagnitude = 1;
  let tickExponent = -9;
  let sawTimescale = false;
  let headerDone = false;

  // ---- Header ----
  while (next()) {
    const key = text();
    if (key === "$enddefinitions") {
      section();
      headerDone = true;
      break;
    }
    if (key === "$scope") {
      const [kind = "module", ...rest] = section();
      const name = rest.join(" ");
      const k = `${scope} ${name}`;
      let id = scopeKeys.get(k);
      if (id === undefined) {
        id = scopes.push({ name, kind, parent: scope }) - 1;
        scopeKeys.set(k, id);
      }
      scope = id;
    } else if (key === "$upscope") {
      section();
      if (scope > 0) scope = scopes[scope].parent;
    } else if (key === "$var") {
      const [type, w, id, ...rest] = section();
      if (!id || !rest.length) continue;
      const width = Math.max(1, parseInt(w, 10) || 1);
      const { name, msb, lsb } = splitName(rest.join(" "));
      const kind = /real/i.test(type) ? Kind.Real : type === "string" ? Kind.Text : type === "event" ? Kind.Event : width > 1 ? Kind.Vector : Kind.Bit;
      let sig = ids.get(id);
      if (sig === undefined) {
        sig = kinds.push(kind) - 1;
        widths.push(width);
        ids.set(id, sig);
      } else if (width > widths[sig] && kinds[sig] <= Kind.Vector) {
        widths[sig] = width;
        kinds[sig] = Kind.Vector;
      }
      const k = `${scope} ${id} ${name}`;
      if (varKeys.has(k)) continue;
      varKeys.add(k);
      vars.push({ name, type, scope, sig, width, msb, lsb });
    } else if (key === "$timescale") {
      const m = /^(\d+)\s*([munpf]?s)$/i.exec(section().join(" "));
      if (m) {
        tickMagnitude = +m[1];
        tickExponent = UNITS[m[2].toLowerCase()];
        sawTimescale = true;
      }
    } else if (key === "$date") date = section().join(" ");
    else if (key === "$version") version = section().join(" ");
    else if (key[0] === "$" && key !== "$end") section();
    else if (key[0] !== "$") break;
  }
  if (!headerDone) throw new Error("This does not look like a complete VCD file: the $enddefinitions line is missing.");
  if (!sawTimescale) warnings.push("The file has no readable $timescale, so 1 ns is assumed.");

  // ---- Lookup ----
  const table = new Int32Array(TABLE).fill(-1);
  const long = new Map<string, number>();
  for (const [id, sig] of ids) {
    if (id.length > 3) long.set(id, sig);
    else {
      let c = 0;
      for (let i = 0; i < id.length; i++) c = c * 95 + ((id.charCodeAt(i) & 255) - 32);
      if (c >= 0 && c < TABLE) table[c] = sig;
    }
  }
  const lookup = (from: number, to: number): number => {
    if (to - from > 3) return long.get(latin.decode(buf.subarray(from, to))) ?? -1;
    let c = 0;
    for (let i = from; i < to; i++) c = c * 95 + (buf[i] - 32);
    return c < TABLE ? table[c] : -1;
  };

  // ---- Value changes ----
  const recorder = new Recorder(kinds, widths);
  const { kind, width, stride, lastTime } = recorder;
  let time = 0;
  let begin = -1;
  let end = 0;
  let backwards = 0;
  let unknownIds = 0;
  let badValues = 0;
  let imprecise = false;
  let nextReport = pos + (1 << 21);

  const writeBits = (sig: number, from: number, to: number) => {
    const w = width[sig];
    const len = Math.min(to - from, w);
    const words = stride[sig] >> 1;
    const at = recorder.slot(sig, time);
    const v = recorder.value;
    v.fill(0, at, at + 2 * words);
    for (let i = 0; i < len; i++) {
      const c = CODE[buf[to - 1 - i]];
      if (c === 0) continue;
      if (c === 255) {
        badValues++;
        continue;
      }
      const word = at + (i >> 5);
      const bit = 1 << (i & 31);
      if (c & 1) v[word] |= bit;
      if (c & 2) v[word + words] |= bit;
    }
    // Shortened values extend with 0, except that a leading x or z extends as itself.
    const lead = CODE[buf[from]];
    if (lead > 1 && lead < 4)
      for (let i = len; i < w; i++) {
        const word = at + (i >> 5);
        const bit = 1 << (i & 31);
        if (lead & 1) v[word] |= bit;
        v[word + words] |= bit;
      }
  };

  while (next()) {
    const c = buf[s];
    if (c === 35 /* # */) {
      let t = 0;
      let i = s + 1;
      for (; i < e; i++) {
        const digit = buf[i] - 48;
        if (digit < 0 || digit > 9) break;
        t = t * 10 + digit;
      }
      if (i === s + 1) continue;
      if (t > Number.MAX_SAFE_INTEGER) imprecise = true;
      if (t < time) {
        backwards++;
        continue;
      }
      time = t;
      if (begin < 0) begin = t;
      end = t;
      if (pos > nextReport) {
        nextReport = pos + (1 << 21);
        onProgress?.(pos / n);
      }
    } else if (CODE[c] !== 255 && e - s > 1) {
      const sig = lookup(s + 1, e);
      if (sig < 0) unknownIds++;
      else if (kind[sig] === Kind.Vector) writeBits(sig, s, s + 1);
      else if (kind[sig] === Kind.Bit || kind[sig] === Kind.Event) {
        const at = recorder.slot(sig, time);
        recorder.value[at] = CODE[c];
      } else badValues++;
    } else if (c === 98 || c === 66 /* b B */) {
      const from = s + 1;
      const to = e;
      if (!next()) break;
      const sig = lookup(s, e);
      if (sig < 0) unknownIds++;
      else if (to === from) badValues++;
      else if (kind[sig] === Kind.Vector) writeBits(sig, from, to);
      else if (kind[sig] === Kind.Bit || kind[sig] === Kind.Event) {
        const code = CODE[buf[to - 1]];
        if (code === 255) badValues++;
        else {
          const at = recorder.slot(sig, time);
          recorder.value[at] = code;
        }
      } else badValues++;
    } else if (c === 114 || c === 82 /* r R */) {
      const v = Number(latin.decode(buf.subarray(s + 1, e)).replace(/^([+-]?)inf(inity)?$/i, "$1Infinity"));
      if (!next()) break;
      const sig = lookup(s, e);
      if (sig < 0) unknownIds++;
      else if (kind[sig] !== Kind.Real) badValues++;
      else recorder.setReal(sig, time, v);
    } else if (c === 115 || c === 83 /* s S */) {
      const v = utf8.decode(buf.subarray(s + 1, e));
      if (!next()) break;
      const sig = lookup(s, e);
      if (sig < 0) unknownIds++;
      else {
        // Some tools attach text to wires. The signal becomes a text signal only if nothing was stored yet.
        if (kind[sig] !== Kind.Text) {
          if (lastTime[sig] >= 0) {
            badValues++;
            continue;
          }
          kind[sig] = Kind.Text;
          stride[sig] = 1;
        }
        recorder.setText(sig, time, v);
      }
    } else if (c === 36 /* $ */) {
      const key = text();
      if (key === "$comment") section();
    } else badValues++;
  }

  if (backwards) warnings.push(`${backwards} timestamps go backwards in time and were ignored.`);
  if (unknownIds) warnings.push(`${unknownIds} value changes belong to undeclared signals and were skipped.`);
  if (badValues) warnings.push(`${badValues} values could not be read and were skipped.`);
  if (imprecise) warnings.push("Some times are too large to be shown exactly.");

  return { tickMagnitude, tickExponent, begin: Math.max(0, begin), end, date, version, warnings, scopes, vars, ...recorder.finish() };
}
