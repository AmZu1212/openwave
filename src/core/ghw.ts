import { Kind, type Scope, type Variable, type WaveData } from "./model";
import { Recorder } from "./recorder";

/**
 * Reads GHW, the file GHDL writes with --wave. It stores VHDL's own types, so records, enumerations and
 * integers arrive as they were declared. Every signal is cut into numbered scalars, and values are stored per scalar.
 */
const MAGIC = "GHDLwave\n";
export const isGhw = (buf: Uint8Array) => MAGIC.split("").every((c, i) => buf[i] === c.charCodeAt(0));

interface Range {
  left: number;
  right: number;
  down: boolean;
}
type Scalar = { is: "enum"; name: string; literals: string[]; bits: boolean; codes?: number[] } | { is: "int" | "long" | "real"; name: string } | { is: "physical"; name: string; long: boolean; units: [string, bigint][] };
/** `ranges` is missing while the size is open, as in `std_logic_vector` without a range. */
type Type = Scalar | { is: "array"; name: string; of: Type; index: Type[]; ranges?: Range[] } | { is: "record"; name: string; fields: [string, Type][] };

/** Type codes in the file. */
const T = { B2: 22, E8: 23, I32: 25, I64: 26, F64: 27, P32: 28, P64: 29, Array: 31, Record: 32, Scalar: 34, SubArray: 35, OpenArray: 37, SubRecord: 38, OpenRecord: 39 } as const;
const H = { End: 0, Design: 1, Process: 13, EndOfScope: 15, Signal: 16, Linkage: 21, GenerateFor: 5 } as const;
const SCOPES: Record<number, string> = { 3: "block", 4: "generate", 5: "generate", 6: "instance", 7: "package", 13: "process", 14: "generic" };
const SIGNALS: Record<number, string> = { 16: "signal", 17: "in", 18: "out", 19: "inout", 20: "buffer", 21: "linkage" };
/** 0, 1, Z and X codes for 'U' 'X' '0' '1' 'Z' 'W' 'L' 'H' '-', in that order. */
const LOGIC = [3, 3, 0, 1, 2, 3, 0, 1, 3];

const lengthOf = (r: Range) => Math.max(0, (r.down ? r.left - r.right : r.right - r.left) + 1);
const at = (r: Range, i: number) => (r.down ? r.left - i : r.left + i);
const isOpen = (t: Type): boolean => (t.is === "array" ? !t.ranges || isOpen(t.of) : t.is === "record" ? t.fields.some(([, f]) => isOpen(f)) : false);
function scalarsIn(t: Type): number {
  if (t.is === "array") return (t.ranges ?? []).reduce((n, r) => n * lengthOf(r), 1) * scalarsIn(t.of);
  return t.is === "record" ? t.fields.reduce((n, [, f]) => n + scalarsIn(f), 0) : 1;
}

class Ended extends Error {}
/** Reads numbers and names. Running off the end throws `Ended`, which is normal when a simulation was stopped halfway. */
class Reader {
  at = 16;
  private readonly view: DataView;
  /** Halves of the last number `long` read. */
  lo = 0;
  hi = 0;
  constructor(readonly buf: Uint8Array, private readonly little: boolean) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  byte(): number {
    if (this.at >= this.buf.length) throw new Ended();
    return this.buf[this.at++];
  }
  private skip(n: number): number {
    if (this.at + n > this.buf.length) throw new Ended();
    return (this.at += n) - n;
  }
  u32 = () => this.view.getUint32(this.skip(4), this.little);
  time = () => Number(this.view.getBigInt64(this.skip(8), this.little));
  f64 = () => this.view.getFloat64(this.skip(8), this.little);
  tag(): string {
    const from = this.skip(4);
    return String.fromCharCode(...this.buf.subarray(from, from + 3));
  }
  /** An unsigned number, 7 bits per byte. */
  uint(): number {
    let n = 0;
    for (let scale = 1; ; scale *= 128) {
      const b = this.byte();
      n += (b & 127) * scale;
      if (b < 128) return n;
      if (scale > 2 ** 35) throw new RangeError("number too long");
    }
  }
  /** A signed 32-bit number, 7 bits per byte. */
  int(): number {
    let n = 0;
    for (let shift = 0; ; ) {
      const b = this.byte();
      if (shift < 32) n |= (b & 127) << shift;
      shift += 7;
      if (b < 128) return shift < 32 && b & 64 ? n | (-1 << shift) : n;
      if (shift > 70) throw new RangeError("number too long");
    }
  }
  /** A signed 64-bit number, left in `lo` and `hi`. */
  long() {
    let lo = 0;
    let hi = 0;
    for (let shift = 0; ; ) {
      const b = this.byte();
      const v = b & 127;
      if (shift < 32) {
        lo |= v << shift;
        if (shift > 25) hi |= v >>> (32 - shift);
      } else if (shift < 64) hi |= v << (shift - 32);
      shift += 7;
      if (b < 128) {
        if (b & 64 && shift < 64) {
          if (shift < 32) {
            lo |= -1 << shift;
            hi = -1;
          } else hi |= -1 << (shift - 32);
        }
        this.lo = lo >>> 0;
        this.hi = hi | 0;
        return;
      }
      if (shift > 70) throw new RangeError("number too long");
    }
  }
  longNumber(): number {
    this.long();
    return this.hi * 2 ** 32 + this.lo;
  }
}

const plain = (literal: string) => (/^'.'$/su.test(literal) ? literal[1] : literal);
/** One character of a VHDL string. Control characters show as a dot. */
const letter = (code: number) => (code < 32 || (code > 126 && code < 160) ? "·" : String.fromCharCode(code));

/** "22.5 ns" style text for a time or another physical value: the largest unit that needs no fraction. */
function physicalText(value: bigint, units: [string, bigint][]): string {
  let best = units[0];
  if (value !== 0n) for (const u of units) if (u[1] > best[1] && value % u[1] === 0n) best = u;
  return best ? `${value / best[1]} ${best[0]}` : String(value);
}

export function parseGhw(buf: Uint8Array, onProgress?: (fraction: number) => void): WaveData {
  if (buf.length < 16 || buf[11] > 1 || (buf[12] !== 1 && buf[12] !== 2)) throw new Error("This GHW file is a kind OpenWave does not know, or it is damaged.");
  const r = new Reader(buf, buf[12] === 1);
  const version = buf[11];
  const strings: string[] = [""];
  const types: Type[] = [];
  const scopes: Scope[] = [{ name: "", kind: "root", parent: -1 }];
  const vars: Variable[] = [];
  const warnings: string[] = [];

  // ---- What each stored signal is made of ----
  const kinds: number[] = [];
  const widths: number[] = [];
  /** Scalar numbers of all stored signals, one signal after another, most significant first. */
  const parts: number[] = [];
  const partsAt: number[] = [0];
  const scalarOf: Scalar[] = [];
  /** The type of each scalar, which says how its values are stored. */
  const typeOf: (Scalar | undefined)[] = [];
  const stored = new Map<string, number>();

  const string = () => {
    const s = strings[r.uint()];
    if (s === undefined) throw new RangeError("no such name");
    return s;
  };
  const type = (): Type => {
    const t = types[r.uint() - 1];
    if (!t) throw new RangeError("no such type");
    return t;
  };
  const range = (): Range => {
    const head = r.byte();
    const kind = head & 127;
    const next = kind === T.B2 || kind === T.E8 ? () => r.byte() : kind === T.F64 ? r.f64 : () => r.longNumber();
    const left = next();
    return { left, right: next(), down: head > 127 };
  };
  /** Reads the sizes that `t` leaves open. */
  const sized = (t: Type): Type => {
    if (t.is === "array") {
      const ranges = t.ranges ?? t.index.map(range);
      return { ...t, ranges, of: isOpen(t.of) ? sized(t.of) : t.of };
    }
    return t.is === "record" ? { ...t, fields: t.fields.map(([n, f]) => [n, isOpen(f) ? sized(f) : f]) } : t;
  };

  function readStrings() {
    r.u32();
    const count = r.u32();
    r.u32();
    let previous = "";
    let shared = 0;
    // Names share their beginnings. The limit keeps a damaged file from growing without end.
    let budget = buf.length * 64 + 65536;
    for (let i = 0; i < count; i++) {
      const from = r.at;
      let c = r.byte();
      while (c > 31 && (c < 128 || c > 159)) c = r.byte();
      previous = previous.slice(0, shared) + String.fromCharCode(...buf.subarray(from, Math.min(r.at - 1, from + 60000)));
      if ((budget -= previous.length) < 0) throw new RangeError("names too long");
      strings.push(previous);
      shared = c & 31;
      for (let shift = 5; c > 127; shift += 5) {
        c = r.byte();
        shared += (c & 31) * 2 ** shift;
        if (shift > 30) throw new RangeError("name too long");
      }
    }
  }

  function readTypes() {
    r.u32();
    const count = r.u32();
    for (let i = 0; i < count; i++) {
      const code = r.byte();
      const name = string();
      const add = (t: Type) => types.push(t);
      if (code === T.B2 || code === T.E8) {
        const literals = Array.from({ length: Math.min(r.uint(), 256) }, string);
        const logic = literals.join("") === "'U''X''0''1''Z''W''L''H''-'";
        const bit = literals.join("") === "'0''1'" || literals.join() === "false,true";
        add({ is: "enum", name, literals: literals.map(plain), bits: logic || bit, codes: logic ? LOGIC : undefined });
      } else if (code === T.I32) add({ is: "int", name });
      else if (code === T.I64) add({ is: "long", name });
      else if (code === T.F64) add({ is: "real", name });
      else if (code === T.P32 || code === T.P64) {
        const units: [string, bigint][] = [];
        for (let n = r.uint(); n > 0; n--) {
          const unit = string();
          r.long();
          const size = BigInt.asIntN(64, (BigInt(r.hi) << 32n) | BigInt(r.lo));
          if (size > 0n) units.push([unit, size]);
        }
        add({ is: "physical", name, long: code === T.P64, units });
      } else if (code === T.Scalar) {
        const base = type();
        range();
        add({ ...base, name });
      } else if (code === T.Array) {
        const of = type();
        add({ is: "array", name, of, index: Array.from({ length: Math.min(r.uint(), 4096) }, type) });
      } else if (code === T.Record) {
        const fields: [string, Type][] = [];
        for (let n = r.uint(); n > 0; n--) fields.push([string(), type()]);
        add({ is: "record", name, fields });
      } else if (code === T.SubArray || code === T.SubRecord) {
        // A size given right in a signal's declaration makes a type without a name.
        const t = sized(type());
        add({ ...t, name: name || t.name });
      } else if (code === T.OpenArray || code === T.OpenRecord) add({ ...type(), name });
      else throw new Error(`This GHW file has a kind of type (${code}) that OpenWave does not know.`);
    }
    if (r.byte() !== 0) throw new RangeError("types do not end");
  }

  /** Stores a signal made of these scalars, or finds it: a port and the signal wired to it have the same ones. */
  const store = (kind: number, element: Scalar, numbers: number[]): number => {
    let key = `${kind}`;
    for (let i = 0; i < numbers.length; ) {
      let k = i + 1;
      while (k < numbers.length && numbers[k] === numbers[k - 1] + 1) k++;
      key += ` ${numbers[i]}+${k - i}`;
      i = k;
    }
    let sig = stored.get(key);
    if (sig === undefined) {
      const width = element.is === "enum" && !element.bits ? Math.max(1, Math.ceil(Math.log2(element.literals.length))) : element.is === "int" ? 32 : element.is === "long" ? 64 : numbers.length;
      stored.set(key, (sig = kinds.push(kind) - 1));
      widths.push(kind === Kind.Real || kind === Kind.Text ? 1 : width);
      scalarOf.push(element);
      for (const n of numbers) parts.push(n);
      partsAt.push(parts.length);
    }
    return sig;
  };
  const scalar = (t: Scalar): number => {
    const n = r.uint();
    if (!n || n > count) throw new RangeError("no such signal");
    typeOf[n] ??= t;
    return n;
  };
  let count = 0;

  const isLetters = (t: Type) => t.is === "enum" && t.literals.length === 256;
  function declare(name: string, t: Type, scope: number, direction: string) {
    // An empty range has no values, and says nothing about the numbers that follow.
    if (!scalarsIn(t)) return;
    const variable = (kind: number, element: Scalar, numbers: number[], more: Partial<Variable> = {}, label = name) => {
      const sig = store(kind, element, numbers);
      vars.push({ name: label, type: `${direction} ${t.name}`, scope, sig, width: widths[sig], ...more });
    };
    if (t.is === "record") {
      const inner = scopes.push({ name, kind: "record", parent: scope }) - 1;
      for (const [field, f] of t.fields) declare(field, f, inner, direction);
    } else if (t.is === "array") {
      const ranges = t.ranges!;
      const { of } = t;
      const joined = of.is === "enum" && (of.bits || isLetters(of));
      const outer = joined ? ranges.slice(0, -1) : ranges;
      const last = ranges[ranges.length - 1];
      const visit = (dim: number, index: string[]) => {
        if (dim < outer.length) {
          const enumeration = t.index[dim];
          for (let i = 0; i < lengthOf(outer[dim]); i++) {
            const position = at(outer[dim], i);
            visit(dim + 1, [...index, enumeration.is === "enum" ? enumeration.literals[position] ?? String(position) : String(position)]);
          }
          return;
        }
        const label = index.length ? `${name}[${index.join(",")}]` : name;
        if (!joined) return declare(label, of, scope, direction);
        const numbers = Array.from({ length: lengthOf(last) }, () => scalar(of));
        if (isLetters(of)) variable(Kind.Text, of, numbers, {}, label);
        else variable(numbers.length > 1 ? Kind.Vector : Kind.Bit, of, numbers, { msb: last.left, lsb: last.right, ...(/(^|_)signed$/i.test(t.name) ? { look: "signed" } : {}) }, label);
      };
      visit(0, []);
    } else {
      const numbers = [scalar(t)];
      if (t.is === "enum" && t.bits) variable(Kind.Bit, t, numbers);
      else if (isLetters(t) || t.is === "physical") variable(Kind.Text, t, numbers);
      else if (t.is === "real") variable(Kind.Real, t, numbers);
      else if (t.is === "enum") {
        const width = Math.max(1, Math.ceil(Math.log2(t.literals.length)));
        const names = Object.fromEntries(t.literals.map((l, i) => [i.toString(2).padStart(width, "0"), l]));
        variable(width > 1 ? Kind.Vector : Kind.Bit, t, numbers, { names, look: "states" });
      } else variable(Kind.Vector, t, numbers, { look: "signed" });
    }
  }

  function readHierarchy() {
    r.u32();
    r.u32();
    r.u32();
    count = r.u32();
    if (count > buf.length * 8) throw new RangeError("too many signals");
    const open = [0];
    for (;;) {
      const code = r.byte();
      if (code === H.End) break;
      if (code === H.Design) continue;
      if (code === H.EndOfScope) {
        if (open.length > 1) open.pop();
      } else if (code >= H.Signal && code <= H.Linkage) {
        const name = string();
        declare(name, type(), open[open.length - 1], SIGNALS[code]);
      } else if (SCOPES[code]) {
        let name = string();
        if (code === H.GenerateFor) {
          const t = type();
          const value = readIndex(t);
          name += `(${value})`;
        }
        // A process holds nothing, and is not closed by an end mark.
        if (code !== H.Process) open.push(scopes.push({ name, kind: SCOPES[code], parent: open[open.length - 1] }) - 1);
      } else throw new RangeError("unknown entry");
    }
  }
  const readIndex = (t: Type): string => {
    if (t.is === "enum") {
      const i = r.byte();
      return t.literals[i] ?? String(i);
    }
    return t.is === "real" ? String(r.f64()) : String(r.longNumber());
  };

  // ---- Values ----
  let out!: Recorder;
  /** Per scalar, the stored signals that contain it: a chain through `next`, whose entries are places in `parts`. */
  let head!: Int32Array;
  let next!: Int32Array;
  let owner!: Uint32Array;
  /** How to read each scalar. */
  let how!: Uint8Array;
  const Read = { Skip: 0, Byte: 1, Int: 2, Long: 3, Real: 4 } as const;
  /** Current values: vectors as value and unknown words, everything else as its raw parts. */
  let now!: Uint32Array;
  let nowAt!: Float64Array;
  let reals!: Float64Array;
  let dirty!: Uint32Array;
  let marked!: Uint8Array;
  let dirtyCount = 0;

  function prepare() {
    const signals = kinds.length;
    out = new Recorder(kinds, widths);
    head = new Int32Array(count + 1).fill(-1);
    next = new Int32Array(parts.length);
    owner = new Uint32Array(parts.length);
    how = new Uint8Array(count + 1);
    typeOf.forEach((t, i) => t && (how[i] = t.is === "enum" ? Read.Byte : t.is === "real" ? Read.Real : t.is === "int" || (t.is === "physical" && !t.long) ? Read.Int : Read.Long));
    nowAt = new Float64Array(signals + 1);
    for (let s = 0; s < signals; s++) {
      const letters = kinds[s] === Kind.Text && scalarOf[s].is === "enum" ? partsAt[s + 1] - partsAt[s] : 2;
      nowAt[s + 1] = nowAt[s] + Math.max(out.stride[s], letters);
      for (let p = partsAt[s]; p < partsAt[s + 1]; p++) {
        owner[p] = s;
        next[p] = head[parts[p]];
        head[parts[p]] = p;
      }
    }
    now = new Uint32Array(nowAt[signals]);
    reals = new Float64Array(signals);
    dirty = new Uint32Array(signals);
    marked = new Uint8Array(signals);
  }

  /** Reads one scalar's new value into every signal that has it. */
  function change(n: number) {
    let v = 0;
    let real = 0;
    const read = how[n];
    if (read === Read.Byte) v = r.byte();
    else if (read === Read.Int) v = r.int();
    else if (read === Read.Long) r.long();
    else if (read === Read.Real) real = r.f64();
    else throw new RangeError("a value for an unknown signal");
    for (let p = head[n]; p >= 0; p = next[p]) {
      const s = owner[p];
      const o = nowAt[s];
      const t = scalarOf[s];
      if (t.is === "enum") {
        if (!t.bits && kinds[s] !== Kind.Text) now[o] = v;
        else {
          const place = p - partsAt[s];
          const code = t.codes ? (t.codes[v] ?? 3) : v;
          if (kinds[s] !== Kind.Vector) now[o + place] = code;
          else {
            const bit = partsAt[s + 1] - partsAt[s] - 1 - place;
            const w = o + (bit >> 5);
            const mask = 1 << (bit & 31);
            const x = w + (out.stride[s] >> 1);
            now[w] = code & 1 ? now[w] | mask : now[w] & ~mask;
            now[x] = code & 2 ? now[x] | mask : now[x] & ~mask;
          }
        }
      } else if (t.is === "real") reals[s] = real;
      else if (read === Read.Int) {
        now[o] = v;
        if (t.is === "physical") now[o + 1] = v >> 31;
      } else {
        now[o] = r.lo;
        now[o + 1] = r.hi;
      }
      if (!marked[s]) {
        marked[s] = 1;
        dirty[dirtyCount++] = s;
      }
    }
  }

  function flush(time: number) {
    for (let i = 0; i < dirtyCount; i++) {
      const s = dirty[i];
      const o = nowAt[s];
      marked[s] = 0;
      if (kinds[s] === Kind.Real) out.setReal(s, time, reals[s]);
      else if (kinds[s] === Kind.Text) {
        const t = scalarOf[s];
        let text = "";
        if (t.is === "physical") text = physicalText((BigInt(now[o + 1] | 0) << 32n) | BigInt(now[o]), t.units);
        else for (let k = 0; k < partsAt[s + 1] - partsAt[s]; k++) text += letter(now[o + k]);
        out.setText(s, time, text);
      } else {
        const to = out.slot(s, time);
        for (let k = 0; k < out.stride[s]; k++) out.value[to + k] = now[o + k];
      }
    }
    dirtyCount = 0;
  }

  let begin = 0;
  let end = 0;
  let started = false;
  let progress = 0;
  function readSnapshot() {
    r.u32();
    end = r.time();
    if (!started) begin = end;
    started = true;
    for (let n = 1; n <= count; n++) if (how[n]) change(n);
      // A scalar outside the hierarchy has no known type, so nothing after it could be read.
      else throw new Error("This GHW file has signals without a type, which OpenWave cannot read.");
    flush(end);
    if (r.tag() !== "ESN") throw new RangeError("snapshot does not end");
  }
  function readCycles() {
    let time = r.time();
    for (;;) {
      for (let n = 0; ; ) {
        const step = r.uint();
        if (!step) break;
        n += step;
        if (n > count) throw new RangeError("no such signal");
        change(n);
      }
      flush(time);
      end = time;
      const step = r.longNumber();
      if (step < 0) break;
      time += step;
      if (r.at > progress) {
        onProgress?.(r.at / buf.length);
        progress = r.at + buf.length / 50;
      }
    }
    if (r.tag() !== "ECY") throw new RangeError("cycles do not end");
  }

  let ready = false;
  let complete = false;
  try {
    while (!complete) {
      const tag = r.tag();
      if (tag === "STR") {
        readStrings();
        if (r.tag() !== "EOS") throw new RangeError("names do not end");
      } else if (tag === "TYP") readTypes();
      else if (tag === "WKT") {
        // Which types are the standard ones. Their values already tell.
        r.u32();
        while (r.byte()) r.uint();
      } else if (tag === "HIE") readHierarchy();
      else if (tag === "EOH") {
        prepare();
        ready = true;
      } else if (tag === "SNP" && ready) readSnapshot();
      else if (tag === "CYC" && ready) readCycles();
      else if (tag === "DIR" || tag === "TAI") complete = true;
      else throw new RangeError(`unknown part, version ${version}`);
    }
  } catch (error) {
    if (!(error instanceof Ended)) throw error;
    if (!ready) throw new Error("This GHW file ends too early. Was the simulation stopped before it began?");
    // The last step may be half written, so it is left out.
    warnings.push("The file ends early, so the simulation may have been stopped. Everything up to that point is shown.");
  }
  return { tickMagnitude: 1, tickExponent: -15, begin, end, date: "", version: "GHDL", warnings, scopes, vars, ...out.finish() };
}
