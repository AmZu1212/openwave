import { bitOf, Kind, sampleAt, type WaveData } from "./model";

/** One drawable history: a stored signal, or a single bit of a bus presented as a signal of its own. */
export interface Trace {
  d: WaveData;
  sig: number;
}

const bits = new WeakMap<WaveData, Map<string, Trace>>();
const edges = new WeakMap<WaveData, Map<number, Float64Array>>();

export function traceOf(d: WaveData, sig: number, bit?: number): Trace {
  if (bit === undefined) return { d, sig };
  let cache = bits.get(d);
  if (!cache) bits.set(d, (cache = new Map()));
  const key = `${sig}:${bit}`;
  const hit = cache.get(key);
  if (hit) return hit;
  // Only the changes of this bit are kept, so it draws and steps like any other 1-bit signal.
  const times: number[] = [];
  const values: number[] = [];
  const unknown: number[] = [];
  for (let i = d.first[sig]; i < d.first[sig + 1]; i++) {
    const c = bitOf(d, sig, i, bit);
    if (values.length && values[values.length - 1] === c) continue;
    times.push(d.times[i]);
    values.push(c);
    unknown.push((unknown.at(-1) ?? 0) + (c === 3 ? 1 : 0));
  }
  const trace: Trace = {
    sig: 0,
    d: {
      ...d,
      kind: Uint8Array.of(Kind.Bit), width: Uint32Array.of(1), stride: Uint32Array.of(1),
      first: Uint32Array.of(0, times.length), valueFirst: Float64Array.of(0, times.length),
      times: Float64Array.from(times), values: Uint32Array.from(values), unknown: Uint32Array.from(unknown),
    },
  };
  cache.set(key, trace);
  return trace;
}

/** The next change after `time`, or the previous one before it. The initial value is not a change. */
export function edgeFrom({ d, sig }: Trace, time: number, direction: 1 | -1): number | null {
  if (direction > 0) {
    const i = Math.max(sampleAt(d, sig, time) + 1, d.first[sig] + 1);
    return i < d.first[sig + 1] ? d.times[i] : null;
  }
  let i = sampleAt(d, sig, time);
  if (i >= d.first[sig] && d.times[i] >= time) i--;
  return i > d.first[sig] ? d.times[i] : null;
}

export function nearestEdge(t: Trace, time: number): number | null {
  const before = edgeFrom(t, time + 1, -1);
  const after = edgeFrom(t, time, 1);
  if (before === null || after === null) return before ?? after;
  return time - before <= after - time ? before : after;
}

function risingEdges(d: WaveData, sig: number): Float64Array {
  let cache = edges.get(d);
  if (!cache) edges.set(d, (cache = new Map()));
  let e = cache.get(sig);
  if (!e) {
    const out: number[] = [];
    for (let i = d.first[sig] + 1; i < d.first[sig + 1]; i++) if (bitOf(d, sig, i, 0) === 1) out.push(d.times[i]);
    cache.set(sig, (e = Float64Array.from(out)));
  }
  return e;
}

/** Rising clock edges after the earlier time, up to and including the later one. Negative when `to` is earlier. */
export function cyclesBetween(d: WaveData, clock: number, from: number, to: number): number {
  const e = risingEdges(d, clock);
  const upTo = (time: number) => {
    let lo = 0;
    let hi = e.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (e[mid] <= time) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return upTo(to) - upTo(from);
}

/** Time between the rising edges around `time`, or between the nearest two at either end. */
export function periodAt(d: WaveData, clock: number, time: number): number | null {
  const e = risingEdges(d, clock);
  if (e.length < 2) return null;
  const next = Math.min(e.length - 1, Math.max(1, cyclesBetween(d, clock, -1, time)));
  return e[next] - e[next - 1];
}
