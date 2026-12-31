import type { Format } from "./format";

/** A GTKWave save file, reduced to what OpenWave can show. */
export interface GtkwSignal {
  /** Paths as written in the file. More than one when GTKWave shows several signals joined into one. */
  paths: string[];
  format?: Format;
  color?: string;
  analog?: "steps" | "lines";
}
export interface GtkwGroup {
  name: string;
  collapsed: boolean;
  signals: GtkwSignal[];
}
export interface Gtkw {
  items: (GtkwSignal | GtkwGroup)[];
  markers: { name: string; time: number }[];
  cursor: number | null;
  /** Signals GTKWave shows inverted or with their bits reversed, which OpenWave cannot do. */
  altered: number;
}

/** Bits of a trace's flags, as numbered in GTKWave's analyzer.h. */
const Flag = { Decimal: 2, Binary: 3, Octal: 4, Hex: 1, Invert: 6, Reverse: 7, Blank: 9, Signed: 10, Ascii: 11, Steps: 15, Lines: 16, Real: 18, Closed: 22, GroupBegin: 23, GroupEnd: 24 } as const;
const COLORS = [undefined, "red", "orange", "yellow", "green", "blue", "purple", "lavender"];

/** Where the waveform of a save file can be, best guess first: the path it names, then files next to it. */
export function waveformPaths(text: string, name: string): string[] {
  const named = /^\[dumpfile\]\s*"(.*)"\s*$/m.exec(text)?.[1] ?? "";
  const stem = name.replace(/\.[^.]*$/, "");
  const beside = named.split(/[\\/]/).pop() ?? "";
  // A path on another computer is skipped, so that opening a file never contacts a server.
  const paths = [/^[\\/]{2}/.test(named) || named === "(null)" ? "" : named, beside === "(null)" ? "" : beside, `${stem}.vcd`, `${stem}.fst`, `${stem}.ghw`];
  return [...new Set(paths.filter(Boolean))];
}

export function parseGtkw(text: string): Gtkw {
  const out: Gtkw = { items: [], markers: [], cursor: null, altered: 0 };
  const names = new Map<string, string>();
  const times: number[] = [];
  /** Groups can be nested in GTKWave. Here an inner one becomes a group of its own, named after both. */
  const open: GtkwGroup[] = [];
  let flags = 0;
  let color: string | undefined;
  const has = (bit: number) => Math.floor(flags / 2 ** bit) % 2 === 1;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("[*]")) continue;
    // What follows are search patterns, not signals.
    if (line.startsWith("[pattern_trace]")) break;
    if (line[0] === "@") flags = parseInt(line.slice(1), 16) || 0;
    else if (line[0] === "*") {
      const numbers = line.slice(1).trim().split(/\s+/).map(Number);
      if (numbers[1] >= 0) out.cursor = numbers[1];
      times.push(...numbers.slice(2));
    } else if (line[0] === "[") {
      const [, key, value] = /^\[(\w+)\]\s*(.*)$/.exec(line) ?? [];
      if (key === "color") color = COLORS[+value];
      else if (key === "markername") names.set(value[0], value.slice(1));
      else if (key === "markername_long") names.set(value.split(" ")[0], value.split(" ").slice(1).join(" "));
    } else if (line[0] === "-") {
      if (has(Flag.GroupBegin)) {
        const label = line.slice(1).trim() || "Group";
        const group = { name: [...open.map((g) => g.name).slice(-1), label].join(" / "), collapsed: has(Flag.Closed), signals: [] };
        open.push(group);
        out.items.push(group);
      } else if (has(Flag.GroupEnd)) open.pop();
      color = undefined;
    } else if (!"^>!".includes(line[0])) {
      const joined = /^[#:]\{.*?\}\s+(.*)$/.exec(line);
      const alias = /^\+\{.*?\}\s+(.*)$/.exec(line);
      const paths = (joined ? joined[1].split(/\s+/) : [(alias ? alias[1] : line).trim()]).map((p) => p.replace(/^\(\d+\)/, ""));
      const signal: GtkwSignal = { paths };
      if (has(Flag.Ascii)) signal.format = "ascii";
      else if (has(Flag.Real)) signal.format = "float";
      else if (has(Flag.Signed)) signal.format = "signed";
      else if (has(Flag.Decimal)) signal.format = "unsigned";
      else if (has(Flag.Binary)) signal.format = "bin";
      else if (has(Flag.Octal)) signal.format = "oct";
      else if (has(Flag.Hex)) signal.format = "hex";
      if (has(Flag.Lines)) signal.analog = "lines";
      else if (has(Flag.Steps)) signal.analog = "steps";
      if (color) signal.color = color;
      color = undefined;
      if (has(Flag.Invert) || has(Flag.Reverse)) out.altered++;
      (open.at(-1)?.signals ?? out.items).push(signal);
    }
  }
  times.forEach((time, i) => {
    if (!(time >= 0)) return;
    const letter = String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : "");
    out.markers.push({ name: names.get(letter) || letter, time });
  });
  return out;
}
