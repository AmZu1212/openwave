import { Kind, strideOf, type Scope, type Variable, type WaveData } from "./model";

const UNITS: Record<string, number> = { s: 0, ms: -3, us: -6, ns: -9, ps: -12, fs: -15 };
/** Identifier codes of up to three characters index a flat table instead of a map. */
const TABLE = 95 ** 3;

/** Append-only log of value changes in file order, sorted per signal at the end. */
class ChangeLog {
  count = 0;
  words = 0;
  sig = new Uint32Array(1 << 14);
  time = new Float64Array(1 << 14);
  value = new Uint32Array(1 << 14);

  push(sig: number, time: number, stride: number): number {
    if (this.count === this.sig.length) {
      this.sig = grow(this.sig, new Uint32Array(this.count * 2));
      this.time = grow(this.time, new Float64Array(this.count * 2));
    }
    if (this.words + stride > this.value.length)
      this.value = grow(this.value, new Uint32Array(Math.max(this.value.length * 2, this.words + stride)));
    this.sig[this.count] = sig;
    this.time[this.count++] = time;
    const at = this.words;
    this.words += stride;
    return at;
  }
}

function grow<T extends Uint32Array | Float64Array>(from: T, to: T): T {
  to.set(from as never);
  return to;
}

/** 0 -> 0, 1 -> 1, z -> 2, x and everything uninitialised -> 3. Includes the std_logic letters GHDL writes. */
const CODE = new Uint8Array(256).fill(255);
for (const [chars, code] of [["0lL", 0], ["1hH", 1], ["zZ", 2], ["xXuUwW-", 3]] as const)
  for (const c of chars) CODE[c.charCodeAt(0)] = code;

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
      let name = rest.join(" ");
      let msb: number | undefined;
      let lsb: number | undefined;
      const range = /^(.+?)\s*\[(-?\d+):(-?\d+)\]$/.exec(name);
      if (range) {
        name = range[1];
        msb = +range[2];
        lsb = +range[3];
      }
      name = name.replace(/\s+\[/g, "[");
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
  const count = kinds.length;
  const kind = Uint8Array.from(kinds);
  const width = Uint32Array.from(widths);
  const stride = Uint32Array.from(kinds, (k, i) => strideOf(k, widths[i]));
  const log = new ChangeLog();
  const lastTime = new Float64Array(count).fill(-1);
  const lastAt = new Float64Array(count);
  const strings: string[] = [];
  const stringIds = new Map<string, number>();
  const real = new DataView(new ArrayBuffer(8));
  let time = 0;
  let begin = -1;
  let end = 0;
  let backwards = 0;
  let unknownIds = 0;
  let badValues = 0;
  let imprecise = false;
  let nextReport = pos + (1 << 21);

  /** Where to write a new value. Changes at one instant overwrite each other: only the settled value counts. */
  const slot = (sig: number): number => {
    if (lastTime[sig] === time && kind[sig] !== Kind.Event) return lastAt[sig];
    lastTime[sig] = time;
    return (lastAt[sig] = log.push(sig, time, stride[sig]));
  };
  const writeBits = (sig: number, from: number, to: number) => {
    const w = width[sig];
    const len = Math.min(to - from, w);
    const words = stride[sig] >> 1;
    const at = slot(sig);
    const v = log.value;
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
        const at = slot(sig);
        log.value[at] = CODE[c];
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
          const at = slot(sig);
          log.value[at] = code;
        }
      } else badValues++;
    } else if (c === 114 || c === 82 /* r R */) {
      const v = Number(latin.decode(buf.subarray(s + 1, e)).replace(/^([+-]?)inf(inity)?$/i, "$1Infinity"));
      if (!next()) break;
      const sig = lookup(s, e);
      if (sig < 0) unknownIds++;
      else if (kind[sig] !== Kind.Real) badValues++;
      else {
        const at = slot(sig);
        real.setFloat64(0, v, true);
        log.value[at] = real.getUint32(0, true);
        log.value[at + 1] = real.getUint32(4, true);
      }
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
        let id = stringIds.get(v);
        if (id === undefined) stringIds.set(v, (id = strings.push(v) - 1));
        const at = slot(sig);
        log.value[at] = id;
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

  return finish();

  /** Drops changes that repeat the previous value, then groups the log by signal. */
  function finish(): WaveData {
    const total = log.count;
    const keep = new Uint8Array(total);
    const kept = new Uint32Array(count);
    const previous = new Float64Array(count).fill(-1);
    for (let i = 0, at = 0; i < total; i++) {
      const sig = log.sig[i];
      const w = stride[sig];
      const p = previous[sig];
      let differs = p < 0 || kind[sig] === Kind.Event;
      for (let k = 0; k < w && !differs; k++) differs = log.value[at + k] !== log.value[p + k];
      if (differs) {
        keep[i] = 1;
        kept[sig]++;
        previous[sig] = at;
      }
      at += w;
    }
    const first = new Uint32Array(count + 1);
    const valueFirst = new Float64Array(count + 1);
    for (let i = 0; i < count; i++) {
      first[i + 1] = first[i] + kept[i];
      valueFirst[i + 1] = valueFirst[i] + kept[i] * stride[i];
    }
    const times = new Float64Array(first[count]);
    const values = new Uint32Array(valueFirst[count]);
    const unknown = new Uint32Array(first[count]);
    const filled = new Uint32Array(count);
    for (let i = 0, at = 0; i < total; i++) {
      const sig = log.sig[i];
      const w = stride[sig];
      if (keep[i]) {
        const nth = filled[sig]++;
        const to = first[sig] + nth;
        times[to] = log.time[i];
        const out = valueFirst[sig] + nth * w;
        for (let k = 0; k < w; k++) values[out + k] = log.value[at + k];
        let x = false;
        if (kind[sig] === Kind.Vector) for (let k = 0, half = w >> 1; k < half && !x; k++) x = (values[out + k] & values[out + half + k]) !== 0;
        else if (kind[sig] === Kind.Bit) x = values[out] === 3;
        unknown[to] = (nth ? unknown[to - 1] : 0) + (x ? 1 : 0);
      }
      at += w;
    }
    return {
      tickMagnitude, tickExponent, begin: Math.max(0, begin), end, date, version, warnings, scopes, vars,
      kind, width, stride, first, valueFirst, times, values, unknown, strings,
    };
  }
}
