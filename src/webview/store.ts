import { useSyncExternalStore } from "react";
import type { Format } from "../core/format";
import { isConstant, Kind, scopePath, type WaveData } from "../core/model";
import { suggestNames, type NameSuggestion } from "../core/states";
import type { Config } from "../protocol";
import type { Comparison } from "./compare";
import { MARKER_COLORS } from "./palette";

// ---- What the user arranges. This is saved with the file and covered by undo. ----
export interface SignalItem {
  type: "signal";
  id: string;
  /** Signals are remembered by path, so a layout survives a new simulation run. */
  path: string;
  color?: string;
  format?: Format;
  names?: Record<string, string>;
  /** Show numbers for now, but keep the names. */
  numeric?: true;
  /** Draw the values as a curve, in a taller row. */
  analog?: "steps" | "lines";
  locked?: boolean;
  pinned?: boolean;
  expanded?: boolean;
}
export interface GroupItem {
  type: "group";
  id: string;
  name: string;
  collapsed?: boolean;
  children: SignalItem[];
}
export type Item = SignalItem | GroupItem;
export interface Marker {
  id: string;
  name: string;
  time: number;
  color: string;
}
export interface Doc {
  items: Item[];
  markers: Marker[];
  cursorColor?: string;
  /** Path of the signal used for counting cycles. */
  clock?: string;
}

// ---- Everything else ----
export interface Loaded {
  d: WaveData;
  name: string;
  paths: string[];
  /** Lower-case paths, for search. */
  haystack: string[];
  index: Map<string, number>;
  childScopes: number[][];
  scopeVars: number[][];
  /** Scopes that hold something other than constants, directly or below. */
  hasSignals: Uint8Array;
  constants: Map<number, number[]>;
  suggestions: Map<number, NameSuggestion[]>;
}
export interface View {
  start: number;
  end: number;
}
export type MenuEntry =
  | { separator: true }
  | { label: string; icon?: string; key?: string; checked?: boolean; disabled?: boolean; danger?: boolean; run?: () => void; submenu?: MenuEntry[]; color?: { value?: string; onPick(c: string | undefined): void; onPreview(c: string | null): void } };
export type Dialog =
  | { kind: "marker"; id?: string; time: number }
  | { kind: "group"; id: string }
  | { kind: "names"; id: string }
  | { kind: "keys" };
export interface State {
  loaded: Loaded | null;
  /** The simulation this one is being compared with. */
  comparison: Comparison | null;
  progress: number;
  error: string | null;
  notice: string | null;
  doc: Doc;
  past: Doc[];
  future: Doc[];
  view: View;
  zoomHistory: View[];
  cursor: number;
  selected: string[];
  active: { id: string; bit?: number } | null;
  config: Config;
  /** Color being hovered in the picker, shown before it is chosen. */
  preview: { ids: string[]; color: string } | null;
  menu: { x: number; y: number; entries: MenuEntry[] } | null;
  dialog: Dialog | null;
  recentColors: string[];
  bayOpen: boolean;
  bayWidth: number;
  nameWidth: number;
  valueWidth: number;
  query: string;
  showConstants: boolean;
  openScopes: ReadonlySet<number>;
}

const initial: State = {
  loaded: null, comparison: null, progress: 0, error: null, notice: null,
  doc: { items: [], markers: [] }, past: [], future: [],
  view: { start: 0, end: 100 }, zoomHistory: [], cursor: 0, selected: [], active: null,
  config: { scrollAction: "zoom", defaultFormat: "hex", rowHeight: 30, snapToEdges: true },
  preview: null, menu: null, dialog: null, recentColors: [],
  bayOpen: true, bayWidth: 250, nameWidth: 190, valueWidth: 100, query: "", showConstants: false, openScopes: new Set(),
};

let state = initial;
const listeners = new Set<() => void>();
export const get = () => state;
export function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

// ---- Undo ----
export function edit(change: (doc: Doc) => Doc) {
  const next = change(state.doc);
  if (next === state.doc) return;
  set({ doc: next, past: [...state.past.slice(-199), state.doc], future: [], preview: null });
}
function restore(doc: Doc, past: Doc[], future: Doc[]) {
  const ids = new Set(allSignals(doc).map((s) => s.id).concat(doc.items.map((i) => i.id)));
  set({ doc, past, future, preview: null, selected: state.selected.filter((i) => ids.has(i)), active: state.active && ids.has(state.active.id) ? state.active : null });
}
export function undo() {
  const doc = state.past.at(-1);
  if (doc) restore(doc, state.past.slice(0, -1), [...state.future, state.doc]);
}
export function redo() {
  const doc = state.future.at(-1);
  if (doc) restore(doc, [...state.past, state.doc], state.future.slice(0, -1));
}

// ---- Items ----
let counter = 0;
export const newId = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
export const allSignals = (doc: Doc): SignalItem[] => doc.items.flatMap((i) => (i.type === "group" ? i.children : [i]));
export const findItem = (doc: Doc, id: string): Item | undefined => doc.items.find((i) => i.id === id) ?? allSignals(doc).find((s) => s.id === id);

const mapSignals = (doc: Doc, change: (s: SignalItem) => SignalItem): Doc => ({
  ...doc,
  items: doc.items.map((i) => (i.type === "group" ? { ...i, children: i.children.map(change) } : change(i))),
});
/** Selected signals. A selected group stands for everything in it. */
export function targets(ids: string[], doc = state.doc): SignalItem[] {
  const wanted = new Set(ids);
  return doc.items.flatMap((i) => (i.type === "group" ? i.children.filter((c) => wanted.has(i.id) || wanted.has(c.id)) : wanted.has(i.id) ? [i] : []));
}
/** Changes how signals look. Locked signals are left alone, except by lock and pin themselves. */
export function patchSignals(ids: string[], patch: Partial<SignalItem>) {
  const free = "locked" in patch || "expanded" in patch;
  const hit = new Set(targets(ids).filter((s) => free || !s.locked).map((s) => s.id));
  if (hit.size) edit((doc) => mapSignals(doc, (s) => (hit.has(s.id) ? { ...s, ...patch } : s)));
}
/** VHDL files say what a signal is: an enumeration starts with its names, an integer as a signed number. */
function startingLook(path: string): Pick<SignalItem, "format" | "names"> {
  const { loaded } = state;
  const v = loaded?.d.vars[loaded.index.get(path) ?? -1];
  return v?.look === "states" ? { names: v.names } : v?.look === "signed" ? { format: "signed" } : {};
}
export function addSignals(paths: string[]) {
  const shown = new Set(allSignals(state.doc).map((s) => s.path));
  const added: SignalItem[] = [...new Set(paths)].filter((p) => !shown.has(p)).map((path) => ({ type: "signal", id: newId(), path, ...startingLook(path) }));
  if (!added.length) return;
  edit((doc) => ({ ...doc, items: [...doc.items, ...added] }));
  set({ selected: added.map((a) => a.id), active: { id: added[0].id } });
}
export function removeItems(ids: string[]) {
  const wanted = new Set(ids);
  edit((doc) => {
    const items: Item[] = [];
    let changed = false;
    for (const i of doc.items) {
      if (i.type === "signal") {
        if (wanted.has(i.id) && !i.locked) changed = true;
        else items.push(i);
        continue;
      }
      const children = i.children.filter((c) => c.locked || !(wanted.has(i.id) || wanted.has(c.id)));
      if (wanted.has(i.id) && !children.length) changed = true;
      else {
        if (children.length !== i.children.length) changed = true;
        items.push({ ...i, children });
      }
    }
    return changed ? { ...doc, items } : doc;
  });
  const left = new Set(state.doc.items.map((i) => i.id).concat(allSignals(state.doc).map((s) => s.id)));
  set({ selected: state.selected.filter((i) => left.has(i)), active: state.active && left.has(state.active.id) ? state.active : null });
}
export function removePaths(paths: string[]) {
  const wanted = new Set(paths);
  removeItems(allSignals(state.doc).filter((s) => wanted.has(s.path)).map((s) => s.id));
}

export interface DropTarget {
  /** Group to drop into, or null for the top level. */
  group: string | null;
  /** Put the items before this one, or at the end when null. */
  before: string | null;
}
export function moveItems(ids: string[], target: DropTarget) {
  edit((doc) => {
    const wanted = new Set(ids);
    const moving: Item[] = [];
    const strip = (list: Item[]): Item[] =>
      list.flatMap((i): Item[] => {
        const fixed = i.type === "signal" ? i.locked : i.children.some((c) => c.locked);
        if (wanted.has(i.id) && !fixed && !(i.type === "group" && target.group)) {
          moving.push(i);
          return [];
        }
        return [i.type === "group" ? { ...i, children: strip(i.children) as SignalItem[] } : i];
      });
    // When the drop point itself moves, use the next item that stays.
    const siblings: Item[] = target.group ? (doc.items.find((i) => i.id === target.group) as GroupItem).children : doc.items;
    let at = target.before ? siblings.findIndex((i) => i.id === target.before) : siblings.length;
    if (at < 0) at = siblings.length;
    while (at < siblings.length && wanted.has(siblings[at].id)) at++;
    const anchor = siblings[at]?.id;
    const items = strip(doc.items);
    if (!moving.length) return doc;
    const insert = <T extends Item>(list: T[]): T[] => {
      const k = anchor ? list.findIndex((i) => i.id === anchor) : list.length;
      return [...list.slice(0, k), ...(moving as T[]), ...list.slice(k)];
    };
    const result = target.group ? items.map((i) => (i.id === target.group ? { ...i, children: insert((i as GroupItem).children) } : i)) : insert(items);
    const order = (list: Item[]) => list.map((i) => (i.type === "group" ? `${i.id}(${i.children.map((c) => c.id)})` : i.id)).join();
    return order(result as Item[]) === order(doc.items) ? doc : { ...doc, items: result as Item[] };
  });
}
export function groupSelection(ids: string[]) {
  const members = targets(ids).filter((s) => !s.locked);
  const id = newId();
  const used = new Set(state.doc.items.map((i) => i.type === "group" && i.name));
  let n = 1;
  while (used.has(`Group ${n}`)) n++;
  edit((doc) => {
    const moving = new Set(members.map((m) => m.id));
    const items: Item[] = [];
    let placed = false;
    const group: GroupItem = { type: "group", id, name: `Group ${n}`, children: members };
    for (const i of doc.items) {
      const hit = i.type === "signal" ? moving.has(i.id) : i.children.some((c) => moving.has(c.id));
      if (hit && !placed) {
        items.push(group);
        placed = true;
      }
      if (i.type === "group") {
        const children = i.children.filter((c) => !moving.has(c.id));
        if (children.length || !hit) items.push({ ...i, children });
      } else if (!hit) items.push(i);
    }
    if (!placed) items.push(group);
    return { ...doc, items };
  });
  set({ selected: [id], active: { id }, dialog: { kind: "group", id } });
}
export function patchGroup(id: string, patch: Partial<GroupItem>) {
  edit((doc) => ({ ...doc, items: doc.items.map((i) => (i.id === id && i.type === "group" ? { ...i, ...patch } : i)) }));
}
export function ungroup(id: string) {
  edit((doc) => ({ ...doc, items: doc.items.flatMap((i) => (i.id === id && i.type === "group" ? i.children : [i])) }));
}

// ---- Markers ----
export function nextMarkerName(doc = state.doc): string {
  const used = new Set(doc.markers.map((m) => m.name));
  for (let n = 0; ; n++) {
    const name = String.fromCharCode(65 + (n % 26)) + (n >= 26 ? Math.floor(n / 26) : "");
    if (!used.has(name)) return name;
  }
}
export const nextMarkerColor = (doc = state.doc) =>
  MARKER_COLORS.find((c) => !doc.markers.some((m) => m.color === c)) ?? MARKER_COLORS[doc.markers.length % MARKER_COLORS.length];
export function addMarker(time: number, name = nextMarkerName(), color = nextMarkerColor()) {
  edit((doc) => ({ ...doc, markers: [...doc.markers, { id: newId(), name, time, color }].sort((a, b) => a.time - b.time) }));
}
export function patchMarker(id: string, patch: Partial<Marker>) {
  edit((doc) => ({ ...doc, markers: doc.markers.map((m) => (m.id === id ? { ...m, ...patch } : m)).sort((a, b) => a.time - b.time) }));
}
export function removeMarker(id: string) {
  edit((doc) => ({ ...doc, markers: doc.markers.filter((m) => m.id !== id) }));
}
export function setClock(path: string | undefined) {
  edit((doc) => ({ ...doc, clock: path }));
}

/** The number format a signal is shown in. A curve is read as a number, so without a format of its own it shows decimals. */
export const formatOf = (item: SignalItem, fallback: Format): Format => item.format ?? (item.analog && !["signed", "unsigned", "float"].includes(fallback) ? "unsigned" : fallback);
/** The names in use, if the signal is showing states. */
export const shownNames = (item: SignalItem) => (item.numeric ? undefined : item.names);
/** Names a signal could show: its own, or the best match from the file. */
export function statesOf(item: SignalItem): Record<string, string> | undefined {
  const { loaded } = state;
  return item.names ?? (loaded ? suggestionsFor(loaded, loaded.index.get(item.path) ?? -1)[0]?.names : undefined);
}
export function showStates(ids: string[]) {
  const names = new Map(targets(ids).filter((s) => !s.locked).flatMap((s) => { const n = statesOf(s); return n ? [[s.id, n] as const] : []; }));
  if (names.size) edit((doc) => mapSignals(doc, (s) => (names.has(s.id) ? { ...s, names: names.get(s.id), numeric: undefined } : s)));
}

// ---- Rows on screen ----
export interface Line {
  key: string;
  item: Item;
  group?: GroupItem;
  /** Index of the variable, or -1 when this run of the simulation does not have it. */
  v: number;
  bit?: number;
  /** Set on the extra row that shows this signal in the simulation being compared with. `v` then counts in that one. */
  other?: Loaded;
  label: string;
  /** Whether it is drawn as a curve. */
  analog: boolean;
  /** Where the row starts and how tall it is, in rows of normal height. */
  top: number;
  rows: number;
}
const ANALOG_ROWS = 3;
export interface Lines {
  pinned: Line[];
  rest: Line[];
  pinnedRows: number;
  restRows: number;
}
/** The line at a height, given in rows from the top of its list. */
export function lineAtRow(lines: Line[], row: number): Line | undefined {
  let lo = 0;
  let hi = lines.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].top + lines[mid].rows <= row) lo = mid + 1;
    else hi = mid;
  }
  return row < 0 ? undefined : lines[lo];
}
let lineCache: (Lines & { items: Item[]; loaded: Loaded | null; comparison: Comparison | null }) | null = null;
export function linesOf(s: State): Lines {
  if (lineCache?.items === s.doc.items && lineCache.loaded === s.loaded && lineCache.comparison === s.comparison) return lineCache;
  const pinned: Line[] = [];
  const rest: Line[] = [];
  const put = (out: Line[], line: Omit<Line, "top" | "rows">) => {
    const last = out.at(-1);
    out.push({ ...line, top: last ? last.top + last.rows : 0, rows: line.analog ? ANALOG_ROWS : 1 });
  };
  const add = (item: SignalItem, group?: GroupItem) => {
    if (!item.pinned && group?.collapsed) return;
    const out = item.pinned ? pinned : rest;
    const v = s.loaded?.index.get(item.path) ?? -1;
    const variable = v >= 0 ? s.loaded!.d.vars[v] : null;
    // A VHDL state or integer has no bits in its declaration, so none are made up for it.
    const range = variable && variable.width > 1 && !(variable.look && variable.msb === undefined) ? ` [${variable.msb ?? variable.width - 1}:${variable.lsb ?? 0}]` : "";
    const name = variable?.name ?? item.path.split(".").pop()!;
    const kind = variable ? s.loaded!.d.kind[variable.sig] : Kind.Bit;
    put(out, { key: item.id, item, group, v, analog: !!item.analog && (kind === Kind.Vector || kind === Kind.Real), label: name + (kind === Kind.Vector ? range : "") });
    // A signal that differs is followed by its other self.
    if (s.comparison?.spans.has(v)) {
      const other = s.comparison.loaded;
      const twin = other.index.get(item.path)!;
      const twinKind = other.d.kind[other.d.vars[twin].sig];
      put(out, { key: `${item.id}:other`, item, group, v: twin, other, analog: !!item.analog && (twinKind === Kind.Vector || twinKind === Kind.Real), label: `in ${other.name}` });
    }
    if (item.expanded && variable && kind === Kind.Vector) {
      const msb = variable.msb ?? variable.width - 1;
      const lsb = variable.lsb ?? 0;
      for (let b = variable.width - 1; b >= 0; b--) put(out, { key: `${item.id}:${b}`, item, group, v, bit: b, analog: false, label: `${name}[${msb >= lsb ? lsb + b : lsb - b}]` });
    }
  };
  for (const i of s.doc.items) {
    if (i.type === "signal") add(i);
    else {
      put(rest, { key: i.id, item: i, v: -1, analog: false, label: i.name });
      for (const c of i.children) add(c, i);
    }
  }
  const rowsIn = (lines: Line[]) => (lines.length ? lines[lines.length - 1].top + lines[lines.length - 1].rows : 0);
  lineCache = { items: s.doc.items, loaded: s.loaded, comparison: s.comparison, pinned, rest, pinnedRows: rowsIn(pinned), restRows: rowsIn(rest) };
  return lineCache;
}
export function activeLine(s: State): Line | undefined {
  if (!s.active) return undefined;
  const { id, bit } = s.active;
  const { pinned, rest } = linesOf(s);
  const match = (l: Line) => l.item.id === id && l.bit === bit && !l.other;
  return pinned.find(match) ?? rest.find(match);
}

// ---- Loading ----
export function buildLoaded(d: WaveData, name: string): Loaded {
  const scopePaths = d.scopes.map((_, i) => scopePath(d, i));
  const childScopes: number[][] = d.scopes.map(() => []);
  const scopeVars: number[][] = d.scopes.map(() => []);
  const constants = new Map<number, number[]>();
  const hasSignals = new Uint8Array(d.scopes.length);
  d.scopes.forEach((s, i) => s.parent >= 0 && childScopes[s.parent].push(i));
  const index = new Map<string, number>();
  const paths = d.vars.map((v, i) => {
    const path = scopePaths[v.scope] ? `${scopePaths[v.scope]}.${v.name}` : v.name;
    if (!index.has(path)) {
      index.set(path, i);
      scopeVars[v.scope].push(i);
      if (isConstant(v)) {
        const list = constants.get(v.scope);
        if (list) list.push(i);
        else constants.set(v.scope, [i]);
      }
      else for (let s = v.scope; s >= 0 && !hasSignals[s]; s = d.scopes[s].parent) hasSignals[s] = 1;
    }
    return path;
  });
  return { d, name, paths, haystack: paths.map((p) => p.toLowerCase()), index, childScopes, scopeVars, hasSignals, constants, suggestions: new Map() };
}
export function suggestionsFor(l: Loaded, v: number): NameSuggestion[] {
  if (v < 0) return [];
  let s = l.suggestions.get(v);
  if (!s) l.suggestions.set(v, (s = suggestNames(l.d, v, l.constants)));
  return s;
}
