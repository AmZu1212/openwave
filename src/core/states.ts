import { bitsText } from "./format";
import { isConstant, Kind, valueOffset, type WaveData } from "./model";

export interface NameSuggestion {
  prefix: string;
  /** Value bits to label, with the shared prefix removed. */
  names: Record<string, string>;
}

const STATE_WORD = /^(state|fsm|cs|ns|st|next|nxt|cur|curr|current|phase)$/;
const NOT_A_STATE = /(^|_)(width|w|depth|size|num|count|cnt|max|min|bits|len|length|addr|period|delay|timeout|half)(_|$)/i;
const words = (name: string) => name.toLowerCase().split(/[_\W]+/).filter(Boolean);

/** Constants of the signal's own module, when together they name every known value the signal takes. */
function plainNames(d: WaveData, sig: number, width: number, constants: number[]): Record<string, string> | null {
  const usable = constants.filter((c) => d.kind[d.vars[c].sig] <= Kind.Vector && d.first[d.vars[c].sig + 1] > d.first[d.vars[c].sig] && !NOT_A_STATE.test(d.vars[c].name));
  // Constants declared with the signal's own width are the better evidence.
  for (const w of new Set([width, 32])) {
    const names: Record<string, string> = {};
    let valid = true;
    for (const c of usable) {
      const s = d.vars[c].sig;
      if (d.width[s] !== w) continue;
      const bits = bitsText(d, s, d.first[s]);
      const key = bits.slice(-width);
      if (/[^0]/.test(bits.slice(0, -width)) || /[xz]/.test(key) || key in names) valid = false;
      names[key] = d.vars[c].name;
    }
    const known = new Set(Object.keys(names).map((k) => parseInt(k, 2)));
    if (!valid || known.size < 2) continue;
    let used = 0;
    for (let i = d.first[sig]; i < d.first[sig + 1] && valid; i++) {
      const o = valueOffset(d, sig, i);
      if (d.values[o + 1]) continue;
      if (known.has(d.values[o])) used++;
      else valid = false;
    }
    if (valid && used) return names;
  }
  return null;
}

/**
 * Finds constants that look like the names of a signal's values, such as STATE_IDLE and STATE_BUSY
 * for `state`. Constants must be in the same module or one that encloses it, fit the signal's width,
 * share a prefix, and have distinct values. A signal called state, next or similar can also use constants
 * without a prefix, such as IDLE and BUSY, when they name every value it takes. This is a guess, so the UI
 * asks before using it.
 */
export function suggestNames(d: WaveData, v: number, constantsByScope: Map<number, number[]>): NameSuggestion[] {
  const target = d.vars[v];
  if (isConstant(target) || d.kind[target.sig] > Kind.Vector || target.width > 32) return [];
  const targetWords = words(target.name);
  if (target.names) return [{ prefix: "", names: target.names }];
  const found: (NameSuggestion & { score: number })[] = [];
  for (let scope = target.scope, distance = 0; scope >= 0; scope = d.scopes[scope].parent, distance++) {
    const groups = new Map<string, number[]>();
    for (const c of constantsByScope.get(scope) ?? []) {
      const parts = d.vars[c].name.split("_");
      for (let k = 1; k < parts.length; k++) {
        const prefix = parts.slice(0, k).join("_") + "_";
        const members = groups.get(prefix);
        if (members) members.push(c);
        else groups.set(prefix, [c]);
      }
    }
    for (const [prefix, members] of groups) {
      if (members.length < 2 || members.length > 256) continue;
      const names: Record<string, string> = {};
      let valid = true;
      for (const c of members) {
        const sig = d.vars[c].sig;
        if (d.kind[sig] > Kind.Vector || d.first[sig + 1] === d.first[sig]) valid = false;
        if (!valid) break;
        // Untyped constants are 32 bits wide, so drop leading zeros down to the signal's width.
        const bits = bitsText(d, sig, d.first[sig]).padStart(target.width, "0");
        const extra = bits.slice(0, bits.length - target.width);
        const key = bits.slice(bits.length - target.width);
        if (/[^0]/.test(extra) || /[xz]/.test(key) || key in names || (d.width[sig] !== target.width && d.width[sig] !== 32)) valid = false;
        names[key] = d.vars[c].name.slice(prefix.length);
      }
      if (!valid) continue;
      const shared = words(prefix).filter((w) => targetWords.includes(w)).length;
      const stateLike = /^(s|st|state|fsm)_$/i.test(prefix) && targetWords.some((w) => /^(state|fsm|cs|ns|st)$/.test(w));
      if (!shared && !stateLike) continue;
      found.push({ prefix, names, score: shared * 10 + (stateLike ? 5 : 0) + members.length / 1000 - distance });
    }
  }
  const plain = targetWords.some((w) => STATE_WORD.test(w)) && target.width > 1 ? plainNames(d, target.sig, target.width, constantsByScope.get(target.scope) ?? []) : null;
  if (plain) found.push({ prefix: "", names: plain, score: -100 });
  found.sort((a, b) => b.score - a.score);
  // A longer prefix covering the same constants reads better: STATUS_ over S_.
  const seen = new Set<string>();
  return found.filter((f) => {
    const key = Object.keys(f.names).sort().join();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
