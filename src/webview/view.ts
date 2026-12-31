import { edgeFrom } from "../core/trace";
import { lineTrace, spanOf } from "./draw";
import { activeLine, get, set, type View } from "./store";

/** Width of the wave area in pixels, kept current by the canvas. */
export const plot = { width: 800 };

export function fullView(): View {
  const d = get().loaded!.d;
  const span = Math.max(1, d.end - d.begin);
  // A little room after the end keeps the final change visible.
  return { start: d.begin, end: d.end + Math.max(span * 0.015, span < 20 ? 0.5 : 0) };
}
export function clampView(v: View): View {
  const full = fullView();
  const most = spanOf(full);
  const least = Math.min(most, Math.max(2, plot.width / 80));
  const span = Math.min(most, Math.max(least, spanOf(v)));
  const middle = (v.start + v.end) / 2;
  let start = span === spanOf(v) ? v.start : middle - span / 2;
  start = Math.min(full.end - span, Math.max(full.start, start));
  return { start, end: start + span };
}
export const isFit = () => {
  const full = fullView();
  const { view } = get();
  return view.start <= full.start && view.end >= full.end;
};

let animation = 0;
let goal: View | null = null;
/** Moves the view. Jumps are animated briefly so the eye can follow. */
export function setView(target: View, animate = false) {
  cancelAnimationFrame(animation);
  const to = clampView(target);
  goal = null;
  if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return set({ view: to });
  goal = to;
  const from = get().view;
  const began = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, Math.max(0, (now - began) / 130));
    const e = 1 - (1 - p) ** 3;
    if (p < 1) {
      set({ view: { start: from.start + (to.start - from.start) * e, end: from.end + (to.end - from.end) * e } });
      animation = requestAnimationFrame(step);
    } else {
      goal = null;
      set({ view: to });
    }
  };
  animation = requestAnimationFrame(step);
}
const current = () => goal ?? get().view;

let lastGesture = -Infinity;
/** Records a view to return to. A run of wheel steps counts as one zoom. */
export function rememberView(gesture = false) {
  const now = performance.now();
  const same = gesture && now - lastGesture < 600;
  lastGesture = gesture ? now : -Infinity;
  if (!same) set({ zoomHistory: [...get().zoomHistory.slice(-49), current()] });
}
export function zoomBack() {
  const { zoomHistory } = get();
  const last = zoomHistory.at(-1);
  if (!last) return;
  set({ zoomHistory: zoomHistory.slice(0, -1) });
  lastGesture = -Infinity;
  setView(last, true);
}

export function zoomAt(time: number, factor: number, animate = false) {
  const v = current();
  const full = fullView();
  const least = Math.min(spanOf(full), Math.max(2, plot.width / 80));
  const span = Math.min(spanOf(full), Math.max(least, spanOf(v) * factor));
  const start = time - ((time - v.start) / spanOf(v)) * span;
  setView({ start, end: start + span }, animate);
}
export function zoomStep(factor: number) {
  const { cursor } = get();
  const v = current();
  rememberView();
  zoomAt(cursor >= v.start && cursor <= v.end ? cursor : (v.start + v.end) / 2, factor, true);
}
export function fit() {
  rememberView();
  setView(fullView(), true);
}
export function zoomTo(a: number, b: number) {
  if (a === b) return;
  rememberView();
  setView({ start: Math.min(a, b), end: Math.max(a, b) }, true);
}
/** Fits the two markers around the cursor, or the first and last one. */
export function zoomToMarkers() {
  const { doc, cursor } = get();
  if (doc.markers.length < 2) return set({ notice: "Add two markers to zoom between them." });
  const before = doc.markers.filter((m) => m.time <= cursor).at(-1);
  const after = doc.markers.find((m) => m.time > cursor);
  const [a, b] = before && after ? [before.time, after.time] : [doc.markers[0].time, doc.markers.at(-1)!.time];
  const pad = (b - a) * 0.05;
  zoomTo(a - pad, b + pad);
}
export function panBy(fraction: number, animate = false) {
  const v = current();
  const move = fraction * spanOf(v);
  setView({ start: v.start + move, end: v.end + move }, animate);
}
export function reveal(time: number) {
  const v = current();
  if (time >= v.start && time <= v.end) return;
  setView({ start: time - spanOf(v) / 2, end: time + spanOf(v) / 2 }, true);
}
export function setCursor(time: number, show = false) {
  const { begin, end } = get().loaded!.d;
  const cursor = Math.min(end, Math.max(begin, Math.round(time)));
  if (cursor !== get().cursor) set({ cursor });
  if (show) reveal(cursor);
}
export function stepEdge(direction: 1 | -1) {
  const s = get();
  const line = activeLine(s);
  const trace = line && s.loaded && lineTrace(line, s.loaded);
  if (!trace) return set({ notice: "Select a signal first, then step through its edges." });
  const time = edgeFrom(trace, s.cursor, direction);
  if (time !== null) setCursor(time, true);
}
