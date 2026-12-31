import { splitName } from "../core/recorder";
import { parseGtkw, type GtkwSignal } from "../core/gtkw";
import { MARKER_COLORS } from "./palette";
import { edit, get, newId, set, type Item, type SignalItem } from "./store";
import { setCursor } from "./view";

/** Replaces the signals and markers with those of a GTKWave save file, as one undo step. */
export function applyGtkw(text: string, name: string) {
  const { loaded } = get();
  if (!loaded) return;
  const { begin, end } = loaded.d;
  const file = parseGtkw(text);
  let shown = 0;
  let missing = 0;
  const find = (written: string): string | undefined => {
    if (loaded.index.has(written)) return written;
    const plain = splitName(written).name;
    if (loaded.index.has(plain)) return plain;
    // One bit of a bus stands for the bus.
    const bus = plain.replace(/\[-?\d+\]$/, "");
    return loaded.index.has(bus) ? bus : undefined;
  };
  const signals = ({ paths, ...look }: GtkwSignal): SignalItem[] => {
    const found = paths.map(find);
    missing += found.filter((p) => !p).length;
    const unique = [...new Set(found.filter((p) => p !== undefined))];
    shown += unique.length;
    return unique.map((path) => ({ type: "signal", id: newId(), path, ...look, ...(look.format ? { numeric: true } : {}) }));
  };
  const items: Item[] = file.items.flatMap((i): Item[] => {
    if ("paths" in i) return signals(i);
    const children = i.signals.flatMap(signals);
    return children.length ? [{ type: "group", id: newId(), name: i.name, children, ...(i.collapsed ? { collapsed: true } : {}) }] : [];
  });
  if (!shown) return set({ notice: missing ? `None of the signals in ${name} are in this file.` : `${name} has no signals in it.` });
  const markers = file.markers.filter((m) => m.time >= begin && m.time <= end).sort((a, b) => a.time - b.time).map((m, i) => ({ id: newId(), ...m, color: MARKER_COLORS[i % MARKER_COLORS.length] }));
  edit((doc) => ({ ...doc, items, markers }));
  set({ selected: [], active: null });
  if (file.cursor !== null) setCursor(Math.min(end, Math.max(begin, file.cursor)), true);
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  set({
    notice: `Loaded ${count(shown, "signal")} from ${name}.${missing ? ` ${missing} not in this file.` : ""}${file.altered ? ` ${count(file.altered, "signal")} inverted or reversed there, but not here.` : ""}`,
  });
}
