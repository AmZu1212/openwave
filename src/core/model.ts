/**
 * The format-independent waveform model. Every file reader produces this, and the UI only knows this.
 *
 * All samples live in a few pooled typed arrays, so a parsed file moves from the worker to the UI
 * without copying. A signal's samples are times[first[s] .. first[s + 1]).
 */
export const Kind = { Bit: 0, Vector: 1, Real: 2, Text: 3, Event: 4 } as const;

/** Bit codes: bit 0 is the value plane, bit 1 the unknown plane. */
export const Bit = { Zero: 0, One: 1, Z: 2, X: 3 } as const;

export interface Scope {
  name: string;
  kind: string;
  /** Index of the parent scope, -1 for the root. */
  parent: number;
}

export interface Variable {
  name: string;
  type: string;
  scope: number;
  /** Index of the stored signal. Several variables can share one. */
  sig: number;
  width: number;
  /** Declared range, when the file gives one. */
  msb?: number;
  lsb?: number;
  /** Names of its values, by their bits, when the file gives them. */
  names?: Record<string, string>;
  /** How to show it at first, when its declaration says so. Without this, the user's number format is used. */
  look?: "states" | "signed";
}

export interface WaveData {
  /** One tick is `tickMagnitude` x 10^`tickExponent` seconds. */
  tickMagnitude: number;
  tickExponent: number;
  begin: number;
  end: number;
  date: string;
  version: string;
  warnings: string[];
  scopes: Scope[];
  vars: Variable[];
  kind: Uint8Array;
  width: Uint32Array;
  /** Words per sample in `values`. */
  stride: Uint32Array;
  first: Uint32Array;
  /** Offset of each signal's first sample in `values`. */
  valueFirst: Float64Array;
  times: Float64Array;
  /** Bit: one code. Vector: value plane words then unknown plane words. Real: a float64. Text: string index. */
  values: Uint32Array;
  /** Running count of samples containing X, per signal, so any span can be checked in O(1). */
  unknown: Uint32Array;
  strings: string[];
}

export function strideOf(kind: number, width: number): number {
  return kind === Kind.Vector ? 2 * Math.ceil(width / 32) : kind === Kind.Real ? 2 : 1;
}

/** Absolute index of the last sample at or before `time`, or first - 1 when there is none. */
export function sampleAt(d: WaveData, sig: number, time: number, from = d.first[sig]): number {
  let lo = from;
  let hi = d.first[sig + 1];
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (d.times[mid] <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export function valueOffset(d: WaveData, sig: number, sample: number): number {
  return d.valueFirst[sig] + (sample - d.first[sig]) * d.stride[sig];
}

/** Code of one bit (0 = least significant) of a sample. */
export function bitOf(d: WaveData, sig: number, sample: number, bit: number): number {
  const o = valueOffset(d, sig, sample);
  if (d.kind[sig] !== Kind.Vector) return d.values[o];
  const words = d.stride[sig] >> 1;
  const w = bit >> 5;
  const s = bit & 31;
  return ((d.values[o + w] >>> s) & 1) | (((d.values[o + words + w] >>> s) & 1) << 1);
}

const scratch = new DataView(new ArrayBuffer(8));
export function realOf(d: WaveData, sig: number, sample: number): number {
  const o = valueOffset(d, sig, sample);
  scratch.setUint32(0, d.values[o], true);
  scratch.setUint32(4, d.values[o + 1], true);
  return scratch.getFloat64(0, true);
}

/** Whether any sample in the inclusive range contains an X. */
export function hasUnknown(d: WaveData, sig: number, from: number, to: number): boolean {
  return d.unknown[to] - (from > d.first[sig] ? d.unknown[from - 1] : 0) > 0;
}

/** Whether a bit or vector sample contains a Z. */
export function hasFloating(d: WaveData, sig: number, sample: number): boolean {
  const o = valueOffset(d, sig, sample);
  if (d.kind[sig] === Kind.Bit) return d.values[o] === Bit.Z;
  if (d.kind[sig] !== Kind.Vector) return false;
  const words = d.stride[sig] >> 1;
  for (let w = 0; w < words; w++) if (d.values[o + words + w] & ~d.values[o + w]) return true;
  return false;
}

/** Dotted path of a scope, without the root. */
export function scopePath(d: WaveData, scope: number): string {
  const parts: string[] = [];
  for (let s = scope; s > 0; s = d.scopes[s].parent) parts.push(d.scopes[s].name);
  return parts.reverse().join(".");
}

export function varPath(d: WaveData, v: number): string {
  const p = scopePath(d, d.vars[v].scope);
  return p ? `${p}.${d.vars[v].name}` : d.vars[v].name;
}

export function isConstant(v: Variable): boolean {
  return /param/i.test(v.type);
}
