import { valueText, type Format } from "../core/format";
import { hasFloating, hasUnknown, isConstant, Kind, sampleAt } from "../core/model";
import { formatNumber, formatTime, niceStep, unitFor } from "../core/time";
import { traceOf, type Trace } from "../core/trace";
import { resolveColor, X_COLOR, Z_COLOR } from "./palette";
import { linesOf, shownNames, type Line, type Loaded, type SignalItem, type State, type View } from "./store";

/** The part of the 2D canvas API that drawing uses. SVG export implements it too. */
export interface Ctx {
  fillStyle: any; strokeStyle: any;
  lineWidth: number; globalAlpha: number; font: string; textAlign: CanvasTextAlign; textBaseline: CanvasTextBaseline;
  beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath(): void;
  rect(x: number, y: number, w: number, h: number): void; clip(): void; stroke(): void; fill(): void;
  fillRect(x: number, y: number, w: number, h: number): void; fillText(t: string, x: number, y: number): void;
  setLineDash(d: number[]): void; save(): void; restore(): void;
}

export interface Theme {
  light: boolean;
  highContrast: boolean;
  background: string;
  foreground: string;
  muted: string;
  border: string;
  grid: string;
  stripe: string;
  selection: string;
  mono: string;
  ui: string;
}

export const RULER = 44;
const FLAGS = 19;
const MIN = 2;

export const spanOf = (v: View) => v.end - v.start;
export const xOf = (t: number, v: View, left: number, width: number) => left + ((t - v.start) / spanOf(v)) * width;
export const timeAt = (x: number, v: View, left: number, width: number) => v.start + ((x - left) / width) * spanOf(v);

export function colorOf(line: Line, loaded: Loaded, theme: Theme, preview: State["preview"]): string {
  const item = line.item as SignalItem;
  if (preview?.ids.includes(item.id)) return resolveColor(preview.color, theme.light);
  if (item.color) return resolveColor(item.color, theme.light);
  const v = loaded.d.vars[line.v];
  const kind = loaded.d.kind[v.sig];
  const auto = isConstant(v) ? "gray" : shownNames(item) && line.bit === undefined ? "purple" : kind === Kind.Real || kind === Kind.Text ? "orange" : kind === Kind.Vector && line.bit === undefined ? "blue" : "green";
  return resolveColor(auto, theme.light);
}

/**
 * Visits the samples in view. Samples too close together to tell apart are reported as one dense run,
 * so the cost follows the number of pixels, not the number of changes, and nothing is dropped silently.
 */
function walk({ d, sig }: Trace, view: View, left: number, width: number, onSample: (i: number, x0: number, x1: number) => void, onDense: (from: number, to: number, x0: number, x1: number) => void) {
  const end = d.first[sig + 1];
  const right = left + width;
  const x = (t: number) => xOf(t, view, left, width);
  let i = sampleAt(d, sig, view.start);
  if (i < d.first[sig]) i = d.first[sig];
  if (i >= end || d.times[i] >= view.end) return;
  let x0 = x(Math.max(d.times[i], view.start));
  while (i < end && x0 < right) {
    const last = i + 1 >= end;
    const x1 = last ? x(d.end) : x(d.times[i + 1]);
    if (last || x1 - x0 >= MIN) {
      // A change at the very last instant has no duration, but still has to be visible.
      onSample(i, x0, Math.min(last ? Math.max(x1, x0 + 5) : x1, right + 8));
      i++;
      x0 = x1;
      continue;
    }
    const from = i;
    const start = x0;
    do {
      const j = sampleAt(d, sig, timeAt(x0 + MIN, view, left, width), i + 1);
      i = Math.max(j, i + 1);
      x0 = x(d.times[i]);
    } while (i + 1 < end && x(d.times[i + 1]) - x0 < MIN && x0 < right);
    onDense(from, i - 1, start, Math.max(x0, start + 1));
  }
}

interface Paint {
  color: string;
  theme: Theme;
  format: Format;
  names?: Record<string, string>;
  charWidth: number;
}

function drawBit(ctx: Ctx, t: Trace, view: View, left: number, width: number, y: number, h: number, p: Paint) {
  const high = Math.round(y + 6) + 0.5;
  const low = Math.round(y + h - 6) + 0.5;
  const mid = Math.round(y + h / 2) + 0.5;
  const red = p.theme.light ? X_COLOR.light : X_COLOR.dark;
  const yellow = p.theme.light ? Z_COLOR.light : Z_COLOR.dark;
  const highs: number[][] = [];
  const dense: { x0: number; x1: number; x: boolean }[] = [];
  const unknown: number[][] = [];
  const floating: number[][] = [];
  let connected = false;
  let previous = low;
  ctx.beginPath();
  walk(t, view, left, width, (i, x0, x1) => {
    if (t.d.kind[t.sig] === Kind.Event) {
      ctx.moveTo(x0, low); ctx.lineTo(x0, high);
      ctx.moveTo(x0 - 3, high + 4); ctx.lineTo(x0, high); ctx.lineTo(x0 + 3, high + 4);
      return;
    }
    const code = t.d.values[t.d.valueFirst[t.sig] + i - t.d.first[t.sig]];
    if (code > 1) {
      (code === 3 ? unknown : floating).push([x0, x1]);
      connected = false;
      return;
    }
    const level = code ? high : low;
    if (code) highs.push([x0, x1]);
    if (connected) { ctx.lineTo(x0, previous); ctx.lineTo(x0, level); }
    else ctx.moveTo(x0, level);
    ctx.lineTo(x1, level);
    connected = true;
    previous = level;
  }, (from, to, x0, x1) => {
    dense.push({ x0, x1, x: t.d.kind[t.sig] === Kind.Bit && hasUnknown(t.d, t.sig, from, to) });
    connected = false;
  });
  ctx.strokeStyle = p.color;
  ctx.lineWidth = p.theme.highContrast ? 2 : 1.5;
  ctx.stroke();
  ctx.fillStyle = p.color;
  if (!p.theme.highContrast) {
    ctx.globalAlpha = 0.1;
    for (const [a, b] of highs) ctx.fillRect(a, high, b - a, low - high);
  }
  for (const s of dense) {
    ctx.fillStyle = s.x ? red : p.color;
    // One narrow pulse is drawn solid. A longer busy stretch is a lighter block.
    ctx.globalAlpha = s.x1 - s.x0 <= 2 * MIN ? 1 : 0.45;
    ctx.fillRect(s.x0, high - 0.5, s.x1 - s.x0, low - high + 1);
  }
  ctx.globalAlpha = 1;
  drawUnknown(ctx, unknown, high, low, red, p, true);
  if (floating.length) {
    ctx.strokeStyle = yellow;
    ctx.beginPath();
    for (const [a, b] of floating) { ctx.moveTo(a, mid); ctx.lineTo(b, mid); }
    ctx.stroke();
  }
}

/** X is a filled red block. */
function drawUnknown(ctx: Ctx, spans: number[][], top: number, bottom: number, red: string, p: Paint, label: boolean) {
  if (!spans.length) return;
  ctx.fillStyle = red;
  ctx.strokeStyle = red;
  ctx.globalAlpha = p.theme.highContrast ? 0.5 : 0.25;
  for (const [a, b] of spans) ctx.fillRect(a, top, b - a, bottom - top);
  ctx.globalAlpha = 1;
  ctx.beginPath();
  for (const [a, b] of spans) ctx.rect(a, top, b - a, bottom - top);
  ctx.lineWidth = 1;
  ctx.stroke();
  if (label) for (const [a, b] of spans) if (b - a > 14) ctx.fillText("x", (a + b) / 2, (top + bottom) / 2);
}

function drawBus(ctx: Ctx, t: Trace, view: View, left: number, width: number, y: number, h: number, p: Paint) {
  const top = Math.round(y + 5) + 0.5;
  const bottom = Math.round(y + h - 5) + 0.5;
  const mid = (top + bottom) / 2;
  const red = p.theme.light ? X_COLOR.light : X_COLOR.dark;
  const yellow = p.theme.light ? Z_COLOR.light : Z_COLOR.dark;
  const vector = t.d.kind[t.sig] === Kind.Vector || t.d.kind[t.sig] === Kind.Bit;
  const right = left + width;
  const normal: number[][] = [];
  const bad: number[][] = [];
  const partlyFloating: number[][] = [];
  const texts: { text: string; x: number; color: string }[] = [];
  const dense: { x0: number; x1: number; x: boolean }[] = [];
  const floating: number[][] = [];
  walk(t, view, left, width, (i, x0, x1) => {
    const x = vector && hasUnknown(t.d, t.sig, i, i);
    const from = t.d.times[i] < view.start ? x0 - 6 : x0;
    const visible = Math.min(x1, right) - Math.max(x0, left);
    const room = Math.floor((visible - 8) / p.charWidth);
    let text = room >= 1 || vector ? valueText(t.d, t.sig, i, p.format, undefined, p.names) : "";
    if (vector && text === "z") {
      floating.push([x0, x1]);
      return;
    }
    const z = !x && vector && hasFloating(t.d, t.sig, i);
    (x ? bad : z ? partlyFloating : normal).push([from, x1]);
    if (text.length > room) text = room >= 3 ? `${text.slice(0, room - 1)}…` : "";
    if (text) texts.push({ text, x: Math.max(x0, left) + visible / 2, color: x ? red : z ? yellow : p.color });
  }, (from, to, x0, x1) => dense.push({ x0, x1, x: vector && hasUnknown(t.d, t.sig, from, to) }));

  const shapes = (list: number[][]) => {
    ctx.beginPath();
    for (const [a, b] of list) {
      const s = Math.min(3, (b - a) / 2);
      ctx.moveTo(a, mid); ctx.lineTo(a + s, top); ctx.lineTo(b - s, top); ctx.lineTo(b, mid); ctx.lineTo(b - s, bottom); ctx.lineTo(a + s, bottom); ctx.closePath();
    }
  };
  ctx.lineWidth = p.theme.highContrast ? 2 : 1.25;
  for (const [list, color, alpha] of [[normal, p.color, 0.13], [partlyFloating, yellow, 0.13], [bad, red, 0.22]] as const) {
    if (!list.length) continue;
    shapes(list);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    if (!p.theme.highContrast) {
      ctx.globalAlpha = alpha;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.stroke();
  }
  for (const s of dense) {
    ctx.fillStyle = s.x ? red : p.color;
    ctx.globalAlpha = s.x1 - s.x0 <= 2 * MIN ? 1 : 0.45;
    ctx.fillRect(s.x0, top, s.x1 - s.x0, bottom - top);
  }
  ctx.globalAlpha = 1;
  if (floating.length) {
    ctx.strokeStyle = yellow;
    ctx.beginPath();
    for (const [a, b] of floating) { ctx.moveTo(a, mid); ctx.lineTo(b, mid); }
    ctx.stroke();
  }
  for (const s of texts) {
    ctx.fillStyle = s.color;
    ctx.fillText(s.text, s.x, mid + 0.5);
  }
}

/** Whether a line is drawn as a bus. A single bit with named values is, so the names have room. */
function isBus(line: Line, loaded: Loaded): boolean {
  const kind = loaded.d.kind[loaded.d.vars[line.v].sig];
  if (line.bit !== undefined || kind === Kind.Event) return false;
  return kind !== Kind.Bit || !!shownNames(line.item as SignalItem);
}

export const lineTrace = (line: Line, loaded: Loaded): Trace | null => (line.v < 0 ? null : traceOf(loaded.d, loaded.d.vars[line.v].sig, line.bit));

export function lineValue(line: Line, loaded: Loaded, time: number, format: Format): string {
  const t = lineTrace(line, loaded);
  if (!t) return "";
  const item = line.item as SignalItem;
  return valueText(t.d, t.sig, sampleAt(t.d, t.sig, time), item.format ?? format, undefined, line.bit === undefined ? shownNames(item) : undefined);
}

/** Whether the value at a time contains X, or otherwise Z. */
export function lineWarning(line: Line, loaded: Loaded, time: number): "x" | "z" | null {
  const t = lineTrace(line, loaded);
  if (!t || t.d.kind[t.sig] > Kind.Vector) return null;
  const i = sampleAt(t.d, t.sig, time);
  if (i < t.d.first[t.sig]) return null;
  return hasUnknown(t.d, t.sig, i, i) ? "x" : hasFloating(t.d, t.sig, i) ? "z" : null;
}

const grouped = (n: string) => {
  const [whole, fraction] = n.split(".");
  return whole.replace(/\B(?=(\d{3})+$)/g, " ") + (fraction ? `.${fraction}` : "");
};

/** Tick spacing follows the zoom: a 1-2-5 step wide enough for its labels, in the unit that reads best. */
export function rulerTicks(view: View, width: number, charWidth: number, t: Loaded["d"]) {
  let unit = "";
  const label = (time: number) => grouped(formatNumber(time, t, unit));
  let step = niceStep((spanOf(view) / width) * 70);
  for (let k = 0; k < 8; k++) {
    const ends = [Math.ceil(view.start / step) * step, Math.floor(view.end / step) * step];
    const longest = () => Math.max(...ends.map((e) => label(e).length));
    // Whole numbers read best, unless being far into the simulation makes them long.
    unit = unitFor(step, t);
    if (longest() > 6) unit = unitFor(Math.max(1, spanOf(view)), t);
    if ((step / spanOf(view)) * width >= (longest() + 5) * charWidth) break;
    step = niceStep(step + 1);
  }
  const lead = +String(step)[0];
  const minor = step / (lead === 2 ? 4 : 5);
  const useMinor = Number.isInteger(minor) ? minor : step;
  const ticks: { time: number; label: string | null }[] = [];
  for (let n = Math.ceil(view.start / useMinor); n * useMinor <= view.end; n++) {
    const time = n * useMinor;
    ticks.push({ time, label: time % step === 0 ? label(time) : null });
  }
  return { unit, step, ticks };
}

export interface Scene {
  state: State;
  loaded: Loaded;
  theme: Theme;
  width: number;
  height: number;
  scroll: number;
  charWidth: number;
  /** Zoom range being dragged on the ruler. */
  range: [number, number] | null;
  /** Draw the names and values too, for export. On screen they are HTML. */
  columns?: { names: number; values: number };
}

export function flagRect(time: number, text: string, view: View, left: number, width: number, charWidth: number) {
  const w = text.length * charWidth + 12;
  const x = xOf(time, view, left, width);
  return { x: Math.max(left, Math.min(left + width - w, x - w / 2)), y: 2, w, h: FLAGS - 3, at: x };
}

export function drawScene(ctx: Ctx, s: Scene) {
  const { state, loaded, theme, width, height, charWidth } = s;
  const { view } = state;
  const left = s.columns ? s.columns.names + s.columns.values : 0;
  const plot = width - left;
  const x = (t: number) => xOf(t, view, left, plot);
  const rowHeight = state.config.rowHeight;
  const { pinned, rest } = linesOf(state);
  const pinnedHeight = pinned.length * rowHeight;

  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, width, height);

  // Grid
  const ruler = rulerTicks(view, plot, charWidth, loaded.d);
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const t of ruler.ticks) if (t.label !== null) {
    const at = Math.round(x(t.time)) + 0.5;
    ctx.moveTo(at, RULER); ctx.lineTo(at, height);
  }
  ctx.stroke();

  // Rows
  const selected = new Set(state.selected);
  const drawLines = (lines: Line[], top: number, bottom: number, offset: number) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, width, bottom - top);
    ctx.clip();
    const from = Math.max(0, Math.floor(offset / rowHeight));
    const to = Math.min(lines.length, Math.ceil((offset + bottom - top) / rowHeight));
    for (let i = from; i < to; i++) {
      const line = lines[i];
      const y = top + i * rowHeight - offset;
      const group = line.item.type === "group";
      if (!s.columns && selected.has(line.item.id)) {
        ctx.fillStyle = theme.selection;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(0, y, width, rowHeight);
        ctx.globalAlpha = 1;
      } else if (group || i % 2) {
        ctx.fillStyle = theme.stripe;
        ctx.fillRect(0, y, width, rowHeight);
      }
      if (s.columns) drawColumns(ctx, s, line, y);
      if (group) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, y, plot, rowHeight);
      ctx.clip();
      ctx.font = `12px ${theme.mono}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const trace = lineTrace(line, loaded);
      if (trace) {
        const item = line.item as SignalItem;
        const paint: Paint = { color: colorOf(line, loaded, theme, state.preview), theme, format: item.format ?? state.config.defaultFormat, names: shownNames(item), charWidth };
        (isBus(line, loaded) ? drawBus : drawBit)(ctx, trace, view, left, plot, y, rowHeight, paint);
      } else {
        ctx.fillStyle = theme.muted;
        ctx.fillText("not in this file", left + plot / 2, y + rowHeight / 2);
      }
      ctx.restore();
    }
    ctx.restore();
  };
  drawLines(pinned, RULER, Math.min(height, RULER + pinnedHeight), 0);
  drawLines(rest, RULER + pinnedHeight, height, s.scroll);
  if (pinned.length) {
    ctx.fillStyle = theme.border;
    ctx.fillRect(0, RULER + pinnedHeight - 1, width, 1);
  }

  // Past the end of the simulation
  const endX = x(loaded.d.end);
  if (endX < width) {
    ctx.fillStyle = theme.muted;
    ctx.globalAlpha = 0.1;
    ctx.fillRect(Math.max(left, endX), RULER, width - Math.max(left, endX), height - RULER);
    ctx.globalAlpha = 1;
  }

  // Ruler
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, width, RULER);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, 0, plot, height);
  ctx.clip();
  ctx.font = `11px ${theme.mono}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.strokeStyle = theme.muted;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const t of ruler.ticks) {
    const at = Math.round(x(t.time)) + 0.5;
    ctx.moveTo(at, t.label !== null ? FLAGS + 4 : RULER - 5); ctx.lineTo(at, RULER);
  }
  ctx.stroke();
  ctx.fillStyle = theme.muted;
  for (const t of ruler.ticks) {
    if (t.label === null) continue;
    const text = `${t.label} ${ruler.unit}`;
    const at = Math.round(x(t.time)) + 5;
    if (at + text.length * charWidth <= width) ctx.fillText(text, at, FLAGS + 10);
  }

  if (s.range) {
    const [a, b] = [x(Math.min(...s.range)), x(Math.max(...s.range))];
    ctx.fillStyle = theme.selection;
    ctx.globalAlpha = 0.4;
    ctx.fillRect(a, FLAGS, b - a, height);
    ctx.globalAlpha = 1;
  }

  const flag = (time: number, text: string, color: string, dashed: boolean, beside?: { x: number; w: number }) => {
    if (time < view.start || time > view.end) return;
    const at = Math.round(x(time)) + 0.5;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.setLineDash(dashed ? [4, 3] : []);
    ctx.beginPath();
    ctx.moveTo(at, FLAGS - 1); ctx.lineTo(at, height);
    ctx.stroke();
    ctx.setLineDash([]);
    const r = flagRect(time, text, view, left, plot, charWidth);
    if (beside) r.x = beside.x + beside.w + 1 + r.w <= width ? beside.x + beside.w + 1 : beside.x - r.w - 1;
    ctx.fillStyle = color;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = readableOn(color);
    ctx.textAlign = "center";
    ctx.fillText(text, r.x + r.w / 2, r.y + r.h / 2 + 0.5);
  };
  // The cursor goes over the markers, except those right at the cursor. They would be hidden, and a new marker always starts there.
  const atCursor = state.doc.markers.filter((m) => Math.abs(x(m.time) - x(state.cursor)) < 2);
  const drawMarker = (m: (typeof atCursor)[number]) => flag(m.time, m.name, resolveColor(state.preview?.ids.includes(m.id) ? state.preview.color : m.color, theme.light), true);
  for (const m of state.doc.markers) if (!atCursor.includes(m)) drawMarker(m);
  const top = atCursor.at(-1);
  const cursorColor = state.preview?.ids.includes("cursor") ? state.preview.color : state.doc.cursorColor;
  flag(state.cursor, formatTime(state.cursor, loaded.d), cursorColor ? resolveColor(cursorColor, theme.light) : theme.foreground, false, top && flagRect(top.time, top.name, view, left, plot, charWidth));
  atCursor.forEach(drawMarker);
  ctx.restore();

  ctx.fillStyle = theme.border;
  ctx.fillRect(0, RULER - 1, width, 1);
  if (left) ctx.fillRect(left - 1, 0, 1, height);
}

function drawColumns(ctx: Ctx, s: Scene, line: Line, y: number) {
  const { names, values } = s.columns!;
  const h = s.state.config.rowHeight;
  const mid = y + h / 2 + 0.5;
  const indent = 10 + (line.group ? 12 : 0) + (line.bit !== undefined ? 14 : 0);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const fit = (text: string, room: number) => {
    const n = Math.floor(room / s.charWidth);
    return text.length <= n ? text : `${text.slice(0, Math.max(0, n - 1))}…`;
  };
  ctx.fillStyle = s.theme.foreground;
  if (line.item.type === "group") {
    ctx.font = `bold 12px ${s.theme.mono}`;
    ctx.fillText(fit(line.label, names + values - indent), indent, mid);
    return;
  }
  ctx.font = `12px ${s.theme.mono}`;
  ctx.fillText(fit(line.label, names - indent - 8), indent, mid);
  if (line.v < 0) return;
  ctx.textAlign = "right";
  const warning = lineWarning(line, s.loaded, s.state.cursor);
  ctx.fillStyle = warning ? (warning === "x" ? X_COLOR : Z_COLOR)[s.theme.light ? "light" : "dark"] : colorOf(line, s.loaded, s.theme, null);
  ctx.fillText(fit(lineValue(line, s.loaded, s.state.cursor, s.state.config.defaultFormat), values - 12), names + values - 10, mid);
}

/** Black or white, whichever reads better on the color. */
export function readableOn(color: string): string {
  let r = 0, g = 0, b = 0;
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(color);
  const short = /^#([\da-f])([\da-f])([\da-f])$/i.exec(color);
  const rgb = /^rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/.exec(color);
  if (hex) [r, g, b] = hex.slice(1).map((v) => parseInt(v, 16));
  else if (short) [r, g, b] = short.slice(1).map((v) => parseInt(v + v, 16));
  else if (rgb) [r, g, b] = rgb.slice(1).map(Number);
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? "#000000" : "#ffffff";
}
