import { Kind, realOf, valueOffset, type WaveData } from "./model";

/** Puts the times of `b` in the time unit of `a`, so both can share one time axis. */
export function alignTimes(a: WaveData, b: WaveData) {
  const scale = (b.tickMagnitude / a.tickMagnitude) * 10 ** (b.tickExponent - a.tickExponent);
  if (scale !== 1) {
    // Dividing by a whole number keeps times exact where multiplying by its inverse would not.
    const convert = scale < 1 ? (t: number) => t / Math.round(1 / scale) : (t: number) => t * Math.round(scale);
    for (let i = 0; i < b.times.length; i++) b.times[i] = convert(b.times[i]);
    b.begin = convert(b.begin);
    b.end = convert(b.end);
  }
  b.tickMagnitude = a.tickMagnitude;
  b.tickExponent = a.tickExponent;
}

function same(a: WaveData, sa: number, i: number, b: WaveData, sb: number, j: number): boolean {
  if (a.kind[sa] === Kind.Text) return a.strings[a.values[valueOffset(a, sa, i)]] === b.strings[b.values[valueOffset(b, sb, j)]];
  if (a.kind[sa] === Kind.Real) {
    // Formats store reals with different precision, so the last digits do not count.
    const [x, y] = [realOf(a, sa, i), realOf(b, sb, j)];
    return Object.is(x, y) || Math.abs(x - y) <= 1e-9 * Math.max(Math.abs(x), Math.abs(y));
  }
  const [p, q] = [valueOffset(a, sa, i), valueOffset(b, sb, j)];
  for (let k = 0; k < a.stride[sa]; k++) if (a.values[p + k] !== b.values[q + k]) return false;
  return true;
}

/**
 * When a signal differs between two simulations, as start, end, start, end... in order. Only the time both cover counts.
 * A difference at the very last instant, or a missing event, starts and ends at the same time.
 */
export function differences(a: WaveData, sa: number, b: WaveData, sb: number): Float64Array {
  const begin = Math.min(a.begin, b.begin);
  const end = Math.min(a.end, b.end);
  if (a.kind[sa] !== b.kind[sb] || a.width[sa] !== b.width[sb]) return Float64Array.of(begin, end);
  let i = a.first[sa];
  let j = b.first[sb];
  const lastA = a.first[sa + 1];
  const lastB = b.first[sb + 1];
  const out: number[] = [];
  const event = a.kind[sa] === Kind.Event;
  let open = false;
  while (i < lastA || j < lastB) {
    const time = Math.min(i < lastA ? a.times[i] : Infinity, j < lastB ? b.times[j] : Infinity);
    if (time > end) break;
    const [fromA, fromB] = [i, j];
    while (i < lastA && a.times[i] === time) i++;
    while (j < lastB && b.times[j] === time) j++;
    if (event) {
      if (i - fromA !== j - fromB) out.push(time, time);
      continue;
    }
    const known = i > a.first[sa];
    const differs = known !== j > b.first[sb] || (known && !same(a, sa, i - 1, b, sb, j - 1));
    if (differs === open) continue;
    out.push(time);
    open = differs;
  }
  if (open) out.push(end);
  return Float64Array.from(out);
}
