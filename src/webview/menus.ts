import { FORMATS } from "../core/format";
import { isConstant, Kind } from "../core/model";
import { formatTime } from "../core/time";
import { cyclesBetween } from "../core/trace";
import { exportView } from "./export";
import { post } from "./host";
import {
  addMarker, addSignals, edit, get, groupSelection, patchGroup, patchMarker, patchSignals, removeItems, removeMarker, removePaths, set, setClock,
  shownNames, showStates, statesOf, targets, ungroup, type Line, type Marker, type MenuEntry, type SignalItem,
} from "./store";
import { fit, setCursor, zoomToMarkers } from "./view";

export const openMenu = (x: number, y: number, entries: MenuEntry[]) => set({ menu: { x, y, entries } });
const preview = (ids: string[]) => (color: string | null) => set({ preview: color ? { ids, color } : null });
export const copyText = (text: string) => navigator.clipboard.writeText(text).then(() => set({ notice: `Copied ${text}` }), () => set({ notice: "Copying is not available here." }));

export function lineMenu(line: Line, value: string): MenuEntry[] {
  const s = get();
  const ids = s.selected.includes(line.item.id) ? s.selected : [line.item.id];
  const signals = targets(ids);
  const free = signals.filter((x) => !x.locked);
  const locked = signals.length > 0 && !free.length;
  const color: MenuEntry = {
    label: "Color", icon: "symbol-color", disabled: locked || !signals.length,
    color: { value: free[0]?.color, onPick: (c) => patchSignals(ids, { color: c }), onPreview: preview(free.map((x) => x.id)) },
  };
  const lock: MenuEntry = {
    label: locked ? "Unlock" : "Lock", icon: locked ? "unlock" : "lock", key: "L", disabled: !signals.length, run: () => patchSignals(ids, { locked: locked ? undefined : true }),
  };
  const remove: MenuEntry = { label: ids.length > 1 ? `Remove ${ids.length} Items` : "Remove", icon: "trash", key: "Delete", disabled: locked, danger: true, run: () => removeItems(ids) };
  if (line.item.type === "group") {
    const { id, collapsed } = line.item;
    return [
      { label: "Rename…", icon: "edit", key: "F2", run: () => set({ dialog: { kind: "group", id } }) },
      { label: collapsed ? "Expand" : "Collapse", icon: collapsed ? "chevron-down" : "chevron-right", run: () => patchGroup(id, { collapsed: !collapsed }) },
      { separator: true }, color, lock, { separator: true },
      { label: "Ungroup", icon: "ungroup-by-ref-type", run: () => ungroup(id) },
      { ...remove, label: "Remove Group and Signals" },
    ];
  }
  const item = line.item;
  const loaded = line.other ?? s.loaded;
  const variable = loaded && line.v >= 0 ? loaded.d.vars[line.v] : null;
  const kind = variable ? loaded!.d.kind[variable.sig] : Kind.Bit;
  const pinned = signals.every((x) => x.pinned);
  const states = free.filter(statesOf);
  const curve = kind === Kind.Vector || kind === Kind.Real;
  const analog = (label: string, style: SignalItem["analog"]): MenuEntry => ({ label, checked: item.analog === style, run: () => patchSignals(ids, { analog: style }) });
  const isClock = s.doc.clock === item.path;
  return [
    {
      label: "Format", icon: "symbol-numeric", disabled: locked || kind !== Kind.Vector,
      submenu: [
        ...FORMATS.map((f) => ({ label: f.label, checked: !shownNames(item) && (item.format ?? s.config.defaultFormat) === f.id, run: () => patchSignals(ids, { format: f.id, numeric: true }) })),
        { separator: true },
        { label: "States", key: states.length ? undefined : "none found", disabled: !states.length, checked: !!shownNames(item), run: () => showStates(ids) },
      ],
    },
    { label: "Analog", icon: "graph-line", disabled: locked || !curve, submenu: [analog("Off", undefined), analog("Steps", "steps"), analog("Lines", "lines")] },
    color,
    { label: "Name Values…", icon: "tag", disabled: !variable || locked || kind > Kind.Vector || ids.length > 1, run: () => set({ dialog: { kind: "names", id: item.id } }) },
    ...(kind === Kind.Vector ? [{ label: item.expanded ? "Collapse Bits" : "Expand Bits", icon: "list-tree", run: () => patchSignals([item.id], { expanded: item.expanded ? undefined : true }) }] : []),
    { separator: true },
    { label: pinned ? "Unpin" : "Pin to Top", icon: pinned ? "pinned" : "pin", key: "P", run: () => patchSignals(ids, { pinned: pinned ? undefined : true }) },
    lock,
    { label: "Group Selection", icon: "folder", key: "G", disabled: locked, run: () => groupSelection(ids) },
    { label: isClock ? "Stop Using as Clock" : "Use as Clock", icon: "clock-cycle", disabled: !variable || kind !== Kind.Bit || isConstant(variable), run: () => setClock(isClock ? undefined : item.path) },
    { separator: true },
    { label: "Copy Value", icon: "copy", disabled: !value, run: () => void copyText(value) },
    { label: "Copy Path", run: () => void copyText(item.path) },
    { separator: true },
    remove,
  ];
}

export function waveMenu(time: number): MenuEntry[] {
  const d = get().loaded!.d;
  return [
    { label: "Add Marker Here", icon: "bookmark", run: () => addMarker(time) },
    { label: "Add Marker at Time…", run: () => set({ dialog: { kind: "marker", time } }) },
    { label: "Copy Time", icon: "copy", run: () => void copyText(formatTime(time, d)) },
    { separator: true },
    { label: "Zoom to Fit", icon: "screen-full", key: "F", run: fit },
    { label: "Zoom Between Markers", key: "Shift+F", disabled: get().doc.markers.length < 2, run: zoomToMarkers },
    { separator: true },
    { label: "Cursor Color", icon: "symbol-color", color: { value: get().doc.cursorColor, onPick: (c) => edit((doc) => ({ ...doc, cursorColor: c })), onPreview: preview(["cursor"]) } },
    { separator: true },
    ...exportMenu(),
  ];
}

export function fileMenu(): MenuEntry[] {
  const { comparison } = get();
  return [
    { label: "Compare with Another Run…", icon: "diff", run: () => post({ type: "openComparison" }) },
    { label: "Stop Comparing", disabled: !comparison, run: () => set({ comparison: null }) },
    { separator: true },
    { label: "Load GTKWave Layout…", icon: "layout", run: () => post({ type: "openGtkw" }) },
  ];
}

let lightExport = false;
export function exportMenu(): MenuEntry[] {
  return [
    { label: "Save as PNG…", icon: "file-media", run: () => void exportView("png", lightExport) },
    { label: "Save as SVG…", run: () => void exportView("svg", lightExport) },
    { label: "Copy Image", icon: "copy", run: () => void exportView("copy", lightExport) },
    { label: "Light Background in Images", checked: lightExport, run: () => { lightExport = !lightExport; set({ notice: lightExport ? "Exported images will use a light background." : "Exported images will match your theme." }); } },
  ];
}

/** Shown when hovering a marker: its time, and how far it is from the cursor. Markers to the right are positive. */
export function markerInfo(m: Marker): string {
  const { loaded, doc, cursor } = get();
  const { d, index } = loaded!;
  const lines = [`${m.name} at ${formatTime(m.time, d)}`];
  const delta = m.time - cursor;
  if (delta) {
    const clock = doc.clock === undefined ? undefined : index.get(doc.clock);
    const cycles = clock === undefined ? null : cyclesBetween(d, d.vars[clock].sig, cursor, m.time);
    lines.push(`${delta > 0 ? "+" : ""}${formatTime(delta, d)}${cycles === null ? "" : ` / ${cycles} ${Math.abs(cycles) === 1 ? "cycle" : "cycles"}`} from the cursor`);
  } else lines.push("At the cursor");
  return lines.join("\n");
}
export function markerMenu(id: string): MenuEntry[] {
  const m = get().doc.markers.find((x) => x.id === id)!;
  return [
    { label: "Edit…", icon: "edit", run: () => set({ dialog: { kind: "marker", id, time: m.time } }) },
    { label: "Color", icon: "symbol-color", color: { value: m.color, onPick: (c) => c && patchMarker(id, { color: c }), onPreview: preview([id]) } },
    { label: "Move Cursor Here", icon: "target", run: () => setCursor(m.time, true) },
    { label: "Copy Time", icon: "copy", run: () => void copyText(formatTime(m.time, get().loaded!.d)) },
    { separator: true },
    { label: "Delete Marker", icon: "trash", danger: true, run: () => removeMarker(id) },
  ];
}

/** Signals inside a module, without constants unless they are shown. */
export function scopeSignals(scope: number, deep: boolean): string[] {
  const { loaded: l, showConstants } = get();
  if (!l) return [];
  const out = l.scopeVars[scope].filter((v) => showConstants || !isConstant(l.d.vars[v])).map((v) => l.paths[v]);
  return deep ? out.concat(l.childScopes[scope].flatMap((c) => scopeSignals(c, true))) : out;
}
export function scopeMenu(scope: number): MenuEntry[] {
  const own = scopeSignals(scope, false);
  const all = scopeSignals(scope, true);
  return [
    { label: `Add ${own.length} Signals`, icon: "add", disabled: !own.length, run: () => addSignals(own) },
    { label: `Add ${all.length} Signals with Submodules`, disabled: all.length === own.length || all.length > 2000, run: () => addSignals(all) },
    { separator: true },
    { label: "Remove from Waves", icon: "trash", run: () => removePaths(all) },
  ];
}
