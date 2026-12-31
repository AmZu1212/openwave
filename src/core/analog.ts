import { Kind, realOf, valueOffset, type WaveData } from "./model";

/** How a vector's bits become a number. Reals are numbers already. */
export type Reading = "unsigned" | "signed" | "float";
const BLOCK = 64;

/** Every sample of a signal as a number, NaN where some bits are unknown, with the range of each block of samples. */
export interface Levels {
  values: Float64Array;
  lows: Float64Array;
  highs: Float64Array;
  low: number;
  high: number;
}

function number(d: WaveData, sig: number, sample: number, reading: Reading, view: DataView): number {
  if (d.kind[sig] === Kind.Real) return realOf(d, sig, sample);
  const at = valueOffset(d, sig, sample);
  if (d.kind[sig] !== Kind.Vector) return d.values[at] > 1 ? NaN : d.values[at];
  const words = d.stride[sig] >> 1;
  const width = d.width[sig];
  for (let w = 0; w < words; w++) if (d.values[at + words + w]) return NaN;
  if (reading === "float") {
    if (width === 64) {
      view.setUint32(0, d.values[at + 1]);
      view.setUint32(4, d.values[at]);
      return view.getFloat64(0);
    }
    if (width === 32) {
      view.setUint32(0, d.values[at]);
      return view.getFloat32(0);
    }
    if (width === 16) {
      const h = d.values[at];
      const exponent = (h >> 10) & 31;
      const fraction = h & 1023;
      const v = exponent === 31 ? (fraction ? NaN : Infinity) : exponent ? 2 ** (exponent - 15) * (1 + fraction / 1024) : 2 ** -14 * (fraction / 1024);
      return h >> 15 ? -v : v;
    }
  }
  const negative = reading === "signed" && (d.values[at + ((width - 1) >> 5)] >>> ((width - 1) & 31)) & 1;
  // Negative numbers are read as their inverted bits, so wide ones close to zero stay exact.
  let v = 0;
  for (let w = words - 1; w >= 0; w--) {
    const used = w === words - 1 && width & 31 ? 2 ** (width & 31) - 1 : 0xffffffff;
    v = v * 2 ** 32 + (negative ? (~d.values[at + w] & used) >>> 0 : d.values[at + w]);
  }
  return negative ? -v - 1 : v;
}

const cache = new WeakMap<WaveData, Map<string, Levels>>();
export function levelsOf(d: WaveData, sig: number, reading: Reading): Levels {
  let known = cache.get(d);
  if (!known) cache.set(d, (known = new Map()));
  const key = `${sig} ${reading}`;
  const hit = known.get(key);
  if (hit) return hit;
  const n = d.first[sig + 1] - d.first[sig];
  const values = new Float64Array(n);
  const lows = new Float64Array(Math.ceil(n / BLOCK)).fill(Infinity);
  const highs = new Float64Array(lows.length).fill(-Infinity);
  const view = new DataView(new ArrayBuffer(8));
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = number(d, sig, d.first[sig] + i, reading, view);
    values[i] = Number.isFinite(v) ? v : NaN;
    if (!Number.isFinite(v)) continue;
    const b = Math.floor(i / BLOCK);
    if (v < lows[b]) lows[b] = v;
    if (v > highs[b]) highs[b] = v;
    if (v < low) low = v;
    if (v > high) high = v;
  }
  const levels = { values, lows, highs, low, high };
  known.set(key, levels);
  return levels;
}

/** Lowest and highest value of samples from..to, both included and counted from the signal's first. Null when none is known. */
export function rangeOf(l: Levels, from: number, to: number): [number, number] | null {
  let low = Infinity;
  let high = -Infinity;
  for (let i = from; i <= to; ) {
    if (i % BLOCK === 0 && i + BLOCK - 1 <= to) {
      low = Math.min(low, l.lows[i / BLOCK]);
      high = Math.max(high, l.highs[i / BLOCK]);
      i += BLOCK;
      continue;
    }
    const v = l.values[i++];
    if (v < low) low = v;
    if (v > high) high = v;
  }
  return low <= high ? [low, high] : null;
}
