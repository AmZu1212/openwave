import { Kind, type Scope, type Variable, type WaveData } from "./model";
import { CODE, Recorder, splitName } from "./recorder";
import { gunzip, unfastlz, unlz4, unzlib } from "./unpack";

const Block = { Header: 0, Changes: 1, Geometry: 3, Hierarchy: 4, ChangesAlias: 5, HierarchyLz4: 6, HierarchyLz4Twice: 7, ChangesAlias2: 8, Wrapper: 254, Unfinished: 255 } as const;
const SCOPES = [
  "module", "task", "function", "begin", "fork", "generate", "struct", "union", "class", "interface", "package", "program",
  "architecture", "procedure", "function", "record", "process", "block", "for generate", "if generate", "generate", "package", "array",
];
const TYPES = [
  "event", "integer", "parameter", "real", "real_parameter", "reg", "supply0", "supply1", "time", "tri", "triand", "trior", "trireg", "tri0", "tri1",
  "wand", "wire", "wor", "port", "sparray", "realtime", "string", "bit", "logic", "int", "shortint", "longint", "byte", "enum", "shortreal",
];
const PORT = 18;
const STRING = 21;
const Tag = { AttributeBegin: 252, AttributeEnd: 253, Scope: 254, Upscope: 255 } as const;
/** Bit codes of the values a 1-bit change can hold besides 0 and 1: x z h u w l - ? */
const EXTRA = [3, 2, 1, 3, 3, 0, 3, 3];
/** Codes of EVCD port states, which also say who drives the value. */
const PORT_CODE = new Uint8Array(256).fill(3);
for (const [chars, code] of [["DdLl0", 0], ["UuHh1", 1], ["ZTFf", 2]] as const) for (const c of chars) PORT_CODE[c.charCodeAt(0)] = code;

const utf8 = new TextDecoder("utf-8");

/** Reads numbers one after another. Reading past the end is an error, so damaged data cannot loop forever. */
class Cursor {
  constructor(readonly bytes: Uint8Array, public pos = 0) {}
  byte(): number {
    if (this.pos >= this.bytes.length) throw new Error("The file ends in the middle of a value.");
    return this.bytes[this.pos++];
  }
  uint64(): number {
    let v = 0;
    for (let i = 0; i < 8; i++) v = v * 256 + this.byte();
    return v;
  }
  varint(): number {
    let v = 0;
    for (let scale = 1; ; scale *= 128) {
      const b = this.byte();
      v += (b & 127) * scale;
      if (b < 128) return v;
    }
  }
  signed(): number {
    let v = 0;
    for (let scale = 1; ; scale *= 128) {
      const b = this.byte();
      v += (b & 127) * scale;
      if (b < 128) return b & 64 ? v - scale * 128 : v;
    }
  }
  text(): string {
    const end = this.bytes.indexOf(0, this.pos);
    if (end < 0) throw new Error("The file ends in the middle of a name.");
    const s = utf8.decode(this.bytes.subarray(this.pos, end));
    this.pos = end + 1;
    return s;
  }
}

export const isFst = (buf: Uint8Array) => buf[0] === Block.Wrapper || (buf[0] === Block.Header && buf.length >= 9 && new DataView(buf.buffer, buf.byteOffset).getUint32(5) === 329);

export function parseFst(buf: Uint8Array, onProgress?: (fraction: number) => void): WaveData {
  if (buf[0] === Block.Wrapper) {
    const c = new Cursor(buf, 1);
    const packed = c.uint64();
    const size = c.uint64();
    if (!packed) throw new Error("This FST file is still being compressed. Open it again when that is done.");
    buf = gunzip(buf.subarray(17), size);
  }
  const warnings: string[] = [];
  const unzlibbed = (from: number, packed: number, size: number) => (packed === size ? buf.subarray(from, from + size) : unzlib(buf.subarray(from, from + packed), size));

  // ---- Blocks ----
  const header = new Cursor(buf, 9);
  let begin = header.uint64();
  let end = header.uint64();
  const unfinished = !begin && !end;
  const little = new DataView(buf.buffer, buf.byteOffset + 25, 8).getFloat64(0, true) === Math.E;
  const timescale = (buf[73] << 24) >> 24;
  const label = (from: number, to: number) => utf8.decode(buf.subarray(from, to)).replace(/\0[^]*$/, "").trim();
  const version = label(74, 202);
  const date = label(202, 321);

  let geometry: Uint8Array | null = null;
  let hierarchy: Uint8Array | null = null;
  const sections: { type: number; from: number; to: number }[] = [];
  for (let at = 0; at + 9 <= buf.length; ) {
    const type = buf[at];
    const c = new Cursor(buf, at + 1);
    const length = c.uint64();
    const to = at + 1 + length;
    if (type === Block.Unfinished || !length || to > buf.length) {
      warnings.push("The file ends early, so the last part of the simulation may be missing.");
      break;
    }
    if (type === Block.Changes || type === Block.ChangesAlias || type === Block.ChangesAlias2) sections.push({ type, from: at + 9, to });
    else if (type === Block.Geometry) {
      const size = c.uint64();
      geometry = unzlibbed(at + 25, length - 24, size);
    } else if (type === Block.Hierarchy) {
      const size = c.uint64();
      hierarchy = gunzip(buf.subarray(c.pos, to), size);
    } else if (type === Block.HierarchyLz4 || type === Block.HierarchyLz4Twice) {
      const size = c.uint64();
      const middle = type === Block.HierarchyLz4Twice ? c.varint() : 0;
      const packed = buf.subarray(c.pos, to);
      hierarchy = unlz4(middle ? unlz4(packed, middle) : packed, size);
    }
    at = to;
  }
  if (!hierarchy) throw new Error("This FST file has no signal names yet. The simulator writes them when it closes the file, so let the simulation finish, then open it again.");
  if (unfinished && sections.length) {
    begin = new Cursor(buf, sections[0].from).uint64();
    end = new Cursor(buf, sections[sections.length - 1].from + 8).uint64();
  }

  // ---- Hierarchy ----
  const scopes: Scope[] = [{ name: "", kind: "root", parent: -1 }];
  const scopeKeys = new Map<string, number>();
  const vars: Variable[] = [];
  const varKeys = new Set<string>();
  const kinds: number[] = [];
  const widths: number[] = [];
  /** Characters or bytes per value, as stored. */
  const lengths: number[] = [];
  const ports = new Set<number>();
  const enums = new Map<number, [value: string, name: string][]>();
  let names: [string, string][] | undefined;
  let scope = 0;
  for (const c = new Cursor(hierarchy); c.pos < hierarchy.length; ) {
    const tag = c.byte();
    if (tag === Tag.Scope) {
      const kind = SCOPES[c.byte()] ?? "module";
      const name = c.text() || "unnamed";
      c.text();
      const key = `${scope} ${name}`;
      let id = scopeKeys.get(key);
      if (id === undefined) scopeKeys.set(key, (id = scopes.push({ name, kind, parent: scope }) - 1));
      scope = id;
    } else if (tag === Tag.Upscope) scope = Math.max(0, scopes[scope].parent);
    else if (tag === Tag.AttributeBegin) {
      const kind = c.byte();
      const subtype = c.byte();
      const text = c.text();
      const id = c.varint();
      // A list of value names: "type count name... value...". Without text, it says the next variable uses that list.
      if (kind === 0 && subtype === 7) {
        const words = text.split(" ");
        const n = +words[1];
        if (!text) names = enums.get(id);
        else if (words.length === 2 + 2 * n) enums.set(id, words.slice(2, 2 + n).map((name, i) => [words[2 + n + i], name]));
      }
    } else if (tag < TYPES.length) {
      c.byte(); // direction
      const { name, msb, lsb } = splitName(c.text());
      const stored = c.varint();
      const width = Math.max(1, tag === PORT ? (stored - 2) / 3 : stored);
      const alias = c.varint();
      const sig = alias ? alias - 1 : kinds.length;
      if (!alias) {
        const real = /real/.test(TYPES[tag]);
        if (tag === PORT) ports.add(sig);
        kinds.push(real ? Kind.Real : tag === STRING ? Kind.Text : tag === 0 ? Kind.Event : width > 1 ? Kind.Vector : Kind.Bit);
        widths.push(width);
        lengths.push(real ? 8 : tag === STRING ? 0 : stored);
      }
      const known = names;
      names = undefined;
      const key = `${scope} ${sig} ${name}`;
      if (varKeys.has(key)) continue;
      varKeys.add(key);
      const v: Variable = { name, type: TYPES[tag], scope, sig, width: kinds[sig] === Kind.Real ? 64 : width, msb, lsb };
      const usable = known?.filter(([value]) => /^[01]+$/.test(value));
      if (usable?.length && width <= 64) v.names = Object.fromEntries(usable.map(([value, name]) => [value.padStart(width, "0").slice(-width), name]));
      vars.push(v);
    } else if (tag !== Tag.AttributeEnd) throw new Error("The list of signals in this file is damaged.");
  }
  // The geometry has the last word on how each value is stored.
  if (geometry) {
    const c = new Cursor(geometry);
    for (let sig = 0; c.pos < geometry.length; sig++) {
      const n = c.varint();
      const length = n === 0xffffffff ? 0 : n || 8;
      if (sig < kinds.length && lengths[sig] === length && (n === 0) === (kinds[sig] === Kind.Real)) continue;
      lengths[sig] = length;
      kinds[sig] = n === 0 ? Kind.Real : n === 0xffffffff ? Kind.Text : length > 1 ? Kind.Vector : Kind.Bit;
      widths[sig] = Math.max(1, length);
    }
  }
  for (const v of vars) if (!(v.sig < kinds.length)) throw new Error("The list of signals in this file is damaged.");

  // ---- Value changes ----
  const recorder = new Recorder(kinds, widths);
  const real = new DataView(new ArrayBuffer(8));
  /** Stores a value written as one byte per bit, first bit first. Reals are eight raw bytes. */
  const spelled = (sig: number, time: number, data: Uint8Array, at: number) => {
    const n = lengths[sig];
    const kind = kinds[sig];
    if (kind === Kind.Real) {
      for (let i = 0; i < 8; i++) real.setUint8(i, data[at + i]);
      return recorder.setReal(sig, time, real.getFloat64(0, little));
    }
    const port = ports.has(sig);
    const code = port ? PORT_CODE : CODE;
    const to = recorder.slot(sig, time);
    const v = recorder.value;
    if (kind !== Kind.Vector) {
      v[to] = code[data[at]] & 3;
      return;
    }
    const words = recorder.stride[sig] >> 1;
    const width = port ? widths[sig] : n;
    v.fill(0, to, to + 2 * words);
    for (let i = 0; i < width; i++) {
      const b = code[data[at + width - 1 - i]];
      if (b & 1) v[to + (i >> 5)] |= 1 << (i & 31);
      if (b & 2) v[to + words + (i >> 5)] |= 1 << (i & 31);
    }
  };
  /** Stores a value without x or z, packed eight bits to a byte and starting at the top of the first one. */
  const packed = (sig: number, time: number, data: Uint8Array, at: number, bytes: number) => {
    const to = recorder.slot(sig, time);
    const v = recorder.value;
    if (kinds[sig] !== Kind.Vector) {
      v[to] = data[at] >> 7;
      return;
    }
    v.fill(0, to, to + recorder.stride[sig]);
    const spare = bytes * 8 - lengths[sig];
    for (let k = 0; k < bytes; k++) {
      const shift = (bytes - 1 - k) * 8 - spare;
      const b = data[at + k];
      if (shift < 0) v[to] |= b >> -shift;
      else {
        v[to + (shift >> 5)] |= b << (shift & 31);
        if ((shift & 31) > 24) v[to + (shift >> 5) + 1] |= b >> (32 - (shift & 31));
      }
    }
  };

  /** Replays one signal's changes. Each starts with how many time steps have passed since the one before. */
  const replay = (sig: number, data: Uint8Array, times: Float64Array) => {
    const c = new Cursor(data);
    const n = lengths[sig];
    const kind = kinds[sig];
    const bytes = Math.ceil(n / 8);
    let step = 0;
    while (c.pos < data.length) {
      const head = c.varint();
      if (n === 1) {
        const extra = head & 1;
        step += head >>> (extra ? 4 : 2);
        if (step >= times.length) throw new Error();
        const at = recorder.slot(sig, times[step]);
        recorder.value[at] = extra ? EXTRA[(head >> 1) & 7] : (head >> 1) & 1;
        continue;
      }
      step += head >>> 1;
      if (step >= times.length) throw new Error();
      const size = kind === Kind.Text ? c.varint() : head & 1 ? n : bytes;
      if (c.pos + size > data.length) throw new Error();
      if (kind === Kind.Text) {
        if (!(head & 1)) recorder.setText(sig, times[step], utf8.decode(data.subarray(c.pos, c.pos + size)));
      } else if (kind === Kind.Real && !(head & 1)) {
        // A double whose eight bytes happen to all be "0" or "1" characters is packed like a vector.
        spelled(sig, times[step], Uint8Array.from({ length: 8 }, (_, i) => 48 + ((data[c.pos] >> (7 - i)) & 1)), 0);
      } else if (head & 1) spelled(sig, times[step], data, c.pos);
      else packed(sig, times[step], data, c.pos, size);
      c.pos += size;
    }
  };

  let lost = 0;
  sections.forEach(({ type, from, to }, nth) => {
    const tail = new Cursor(buf, to - 24);
    const timesSize = tail.uint64();
    const timesPacked = tail.uint64();
    const steps = tail.uint64();
    const timesAt = to - 24 - timesPacked;
    const t = new Cursor(unzlibbed(timesAt, timesPacked, timesSize));
    if (steps > t.bytes.length) throw new Error("The list of times in this file is damaged.");
    const times = new Float64Array(steps);
    for (let i = 0, time = 0; i < times.length; i++) times[i] = time += t.varint();

    const c = new Cursor(buf, from);
    const start = c.uint64();
    c.pos += 16;
    const frameSize = c.varint();
    const framePacked = c.varint();
    const frameCount = c.varint();
    // Every section begins with all values at that moment. Later sections only repeat what is already known.
    // In the first one, all x can also mean that nothing was written yet, but parameters may have their only value here.
    if (nth === 0) {
      const frame = unzlibbed(c.pos, framePacked, frameSize);
      for (let sig = 0, at = 0; sig < frameCount && sig < lengths.length; at += lengths[sig++]) {
        const n = lengths[sig];
        if (!n || kinds[sig] === Kind.Event) continue;
        if (at + n > frame.length) break;
        const value = frame.subarray(at, at + n);
        const written = kinds[sig] === Kind.Real ? !Number.isNaN(new DataView(frame.buffer, frame.byteOffset + at, 8).getFloat64(0, little)) : value.some((b) => b !== 120);
        if (written || start !== times[0]) spelled(sig, start, frame, at);
      }
    }
    c.pos += framePacked;
    const count = Math.min(c.varint(), lengths.length);
    const base = c.pos;
    const method = buf[base];

    // ---- Where each signal's changes are ----
    const indexEnd = timesAt - 8;
    const indexStart = indexEnd - new Cursor(buf, indexEnd).uint64();
    const offsets = new Float64Array(count + 1);
    const ends = new Float64Array(count + 1);
    /** For a signal that repeats another one: that signal's number plus 1. */
    const sameAs = new Uint32Array(count + 1);
    const index = new Cursor(buf.subarray(indexStart, indexEnd));
    let offset = 0;
    let previous = -1;
    let lastSame = 0;
    const place = (sig: number, distance: number) => {
      offset += distance;
      if (previous >= 0) ends[previous] = offset;
      offsets[sig] = offset;
      previous = sig;
    };
    for (let sig = 0; index.pos < index.bytes.length && sig < count; ) {
      if (type === Block.ChangesAlias2 && index.bytes[index.pos] & 1) {
        const v = Math.floor(index.signed() / 2);
        if (v > 0) place(sig, v);
        else sameAs[sig] = lastSame = v ? -v : lastSame;
        sig++;
      } else {
        const v = index.varint();
        if (!v) sameAs[sig++] = index.varint();
        else if (v % 2) place(sig++, (v - 1) / 2);
        else sig += v / 2;
      }
    }
    if (previous >= 0) ends[previous] = indexStart - base;

    const unpack = (sig: number): Uint8Array => {
      const head = new Cursor(buf, base + offsets[sig]);
      const size = head.varint();
      const data = buf.subarray(head.pos, base + ends[sig]);
      return !size ? data : method === 52 /* 4 */ ? unlz4(data, size) : method === 70 /* F */ ? unfastlz(data, size) : unzlib(data, size);
    };
    const shared = new Set(sameAs);
    const unpacked = new Map<number, Uint8Array>();
    for (let sig = 0; sig < count; sig++) {
      const source = sameAs[sig] ? sameAs[sig] - 1 : sig;
      if (source > sig || !offsets[source]) continue;
      try {
        const data = unpacked.get(source) ?? unpack(source);
        if (shared.has(source + 1)) unpacked.set(source, data);
        replay(sig, data, times);
      } catch {
        lost++;
      }
      if (sig % 1024 === 1023) onProgress?.((nth + sig / count) / sections.length);
    }
    onProgress?.((nth + 1) / sections.length);
  });
  if (lost) warnings.push(`The changes of ${lost} signals are damaged, so some are missing.`);
  if (end > Number.MAX_SAFE_INTEGER) warnings.push("Some times are too large to be shown exactly.");

  const tickExponent = Math.floor(timescale / 3) * 3;
  return { tickMagnitude: 10 ** (timescale - tickExponent), tickExponent, begin, end, date, version, warnings, scopes, vars, ...recorder.finish() };
}
