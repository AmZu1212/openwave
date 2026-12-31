import { Kind, strideOf, type WaveData } from "./model";

/** 0 -> 0, 1 -> 1, z -> 2, x and everything uninitialised -> 3, anything else -> 255. Includes the std_logic letters GHDL writes. */
export const CODE = new Uint8Array(256).fill(255);
for (const [chars, code] of [["0lL", 0], ["1hH", 1], ["zZ", 2], ["xXuUwW-", 3]] as const)
  for (const c of chars) CODE[c.charCodeAt(0)] = code;

function grow<T extends Uint32Array | Float64Array>(from: T, to: T): T {
  to.set(from as never);
  return to;
}

/** Splits "data [7:0]" into the name and its declared range, and closes the gap in "mem [3]". */
export function splitName(full: string): { name: string; msb?: number; lsb?: number } {
  const range = /^(.+?)\s*\[(-?\d+):(-?\d+)\]$/.exec(full);
  const name = (range ? range[1] : full).replace(/\s+\[/g, "[");
  return range ? { name, msb: +range[2], lsb: +range[3] } : { name };
}

/**
 * Collects value changes for a reader and groups them by signal at the end.
 * Changes can arrive in any order, as long as each signal's own changes are in time order.
 */
export class Recorder {
  readonly kind: Uint8Array;
  readonly width: Uint32Array;
  readonly stride: Uint32Array;
  /** Time of each signal's latest change, -1 before the first. */
  readonly lastTime: Float64Array;
  readonly strings: string[] = [];
  /** Write a change's words here, at the offset `slot` returned. Growing replaces the array, so read it after `slot`. */
  value = new Uint32Array(1 << 14);
  private count = 0;
  private words = 0;
  private sig = new Uint32Array(1 << 14);
  private time = new Float64Array(1 << 14);
  private readonly lastAt: Float64Array;
  private readonly stringIds = new Map<string, number>();
  private readonly real = new DataView(new ArrayBuffer(8));

  constructor(kinds: ArrayLike<number>, widths: ArrayLike<number>) {
    this.kind = Uint8Array.from(kinds);
    this.width = Uint32Array.from(widths);
    this.stride = Uint32Array.from(kinds, (k, i) => strideOf(k, widths[i]));
    this.lastTime = new Float64Array(kinds.length).fill(-1);
    this.lastAt = new Float64Array(kinds.length);
  }

  /** Where to write a new value. Changes at one instant overwrite each other: only the settled value counts. */
  slot(sig: number, time: number): number {
    if (this.lastTime[sig] === time && this.kind[sig] !== Kind.Event) return this.lastAt[sig];
    this.lastTime[sig] = time;
    const stride = this.stride[sig];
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
    return (this.lastAt[sig] = at);
  }

  setReal(sig: number, time: number, v: number) {
    const at = this.slot(sig, time);
    this.real.setFloat64(0, v, true);
    this.value[at] = this.real.getUint32(0, true);
    this.value[at + 1] = this.real.getUint32(4, true);
  }

  setText(sig: number, time: number, v: string) {
    let id = this.stringIds.get(v);
    if (id === undefined) this.stringIds.set(v, (id = this.strings.push(v) - 1));
    const at = this.slot(sig, time);
    this.value[at] = id;
  }

  /** Drops changes that repeat the previous value, then groups the rest by signal. */
  finish(): Pick<WaveData, "kind" | "width" | "stride" | "first" | "valueFirst" | "times" | "values" | "unknown" | "strings"> {
    const { kind, width, stride, strings, value, sig: sigs, time, count: total } = this;
    const count = kind.length;
    const keep = new Uint8Array(total);
    const kept = new Uint32Array(count);
    const previous = new Float64Array(count).fill(-1);
    for (let i = 0, at = 0; i < total; i++) {
      const sig = sigs[i];
      const w = stride[sig];
      const p = previous[sig];
      let differs = p < 0 || kind[sig] === Kind.Event;
      for (let k = 0; k < w && !differs; k++) differs = value[at + k] !== value[p + k];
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
      const sig = sigs[i];
      const w = stride[sig];
      if (keep[i]) {
        const nth = filled[sig]++;
        const to = first[sig] + nth;
        times[to] = time[i];
        const out = valueFirst[sig] + nth * w;
        for (let k = 0; k < w; k++) values[out + k] = value[at + k];
        let x = false;
        if (kind[sig] === Kind.Vector) for (let k = 0, half = w >> 1; k < half && !x; k++) x = (values[out + k] & values[out + half + k]) !== 0;
        else if (kind[sig] === Kind.Bit) x = values[out] === 3;
        unknown[to] = (nth ? unknown[to - 1] : 0) + (x ? 1 : 0);
      }
      at += w;
    }
    return { kind, width, stride, first, valueFirst, times, values, unknown, strings };
  }
}
