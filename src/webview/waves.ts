import { formatBits, bitsText } from "../core/format";
import { Kind, sampleAt } from "../core/model";
import { formatTime } from "../core/time";
import { nearestEdge } from "../core/trace";
import { drawScene, flagRect, lineTrace, lineValue, RULER, rulerTicks, timeAt, xOf } from "./draw";
import { monoWidth } from "./export";
import { lineMenu, markerInfo, markerMenu, openMenu, waveMenu } from "./menus";
import { activeLine, edit, get, lineAtRow, linesOf, set, shownNames, subscribe, type Doc, type Line, type SignalItem } from "./store";
import { onTheme, readTheme } from "./theme";
import { fullView, isFit, panBy, plot, rememberView, setCursor, setView, zoomAt, zoomTo } from "./view";

/** How close, in pixels, the pointer must be to a signal edge or a ruler line. The lines are close together, so they pull less. */
const SNAP = 8;
const SNAP_RULER = 4;

/** Runs the wave area. It draws outside React, at most once per frame. */
export function mountWaves(canvas: HTMLCanvasElement, scroller: HTMLElement): () => void {
  const ctx = canvas.getContext("2d")!;
  const abort = new AbortController();
  const listen = { signal: abort.signal };
  let theme = readTheme();
  let charWidth = monoWidth(theme.mono);
  let width = 0;
  let height = 0;
  let frame = 0;
  let range: [number, number] | null = null;
  let ctrlDown = false;

  const draw = () => {
    frame = 0;
    const state = get();
    if (!state.loaded || !width) return;
    const ratio = devicePixelRatio || 1;
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawScene(ctx, { state, loaded: state.loaded, theme, width, height, scroll: scroller.scrollTop, charWidth, range });
  };
  const schedule = () => { frame ||= requestAnimationFrame(draw); };
  const observer = new ResizeObserver(() => {
    const box = canvas.parentElement!.getBoundingClientRect();
    const fitted = get().loaded && isFit();
    width = plot.width = box.width;
    height = box.height;
    if (get().loaded && width) setView(fitted ? fullView() : get().view);
    schedule();
  });
  observer.observe(canvas.parentElement!);
  const stop = [subscribe(schedule), onTheme(() => { theme = readTheme(); charWidth = monoWidth(theme.mono); schedule(); })];
  scroller.addEventListener("scroll", schedule, listen);
  void document.fonts.ready.then(() => { charWidth = monoWidth(theme.mono); schedule(); });

  const at = (e: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const lineAt = (y: number): Line | undefined => {
    const { pinned, rest, pinnedRows } = linesOf(get());
    const h = get().config.rowHeight;
    if (y < RULER) return undefined;
    const row = (y - RULER) / h;
    return row < pinnedRows ? lineAtRow(pinned, row) : lineAtRow(rest, row - pinnedRows + scroller.scrollTop / h);
  };
  /** The time under the pointer, pulled to a nearby edge of the given signal, or else to a nearby line on the ruler. */
  const pick = (x: number, line: Line | undefined, free: boolean): number => {
    const s = get();
    const time = timeAt(x, s.view, 0, width);
    const snap = !free && s.config.snapToEdges;
    const trace = snap && line?.item.type === "signal" ? lineTrace(line, s.loaded!) : null;
    const edge = trace && nearestEdge(trace, Math.round(time));
    const away = (t: number) => Math.abs(xOf(t, s.view, 0, width) - x);
    let chosen = Math.round(time);
    if (edge !== null && away(edge) <= SNAP) chosen = edge;
    else if (snap) chosen = rulerTicks(s.view, width, charWidth, s.loaded!.d).ticks.find((t) => away(t.time) <= SNAP_RULER)?.time ?? chosen;
    const { begin, end } = s.loaded!.d;
    return Math.min(end, Math.max(begin, chosen));
  };
  const markerAt = (x: number, y: number) => {
    const s = get();
    if (y >= RULER / 2) return undefined;
    return s.doc.markers.findLast((m) => {
      const r = flagRect(m.time, m.name, s.view, 0, width, charWidth);
      return r.at >= 0 && r.at <= width && x >= r.x - 2 && x <= r.x + r.w + 2;
    });
  };

  canvas.addEventListener("pointerdown", (e) => {
    const s = get();
    if (!s.loaded || (e.button !== 0 && e.button !== 1)) return;
    // Cancelling the event also cancels the browser's own focus change, so take the focus here.
    // Otherwise shortcuts would keep going to the search box, or to another part of VS Code.
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    const start = at(e);
    const line = lineAt(start.y);
    const drag = new AbortController();
    const during = { signal: drag.signal };
    const move = (f: (p: { x: number; y: number }, e: PointerEvent) => void) => canvas.addEventListener("pointermove", (ev) => f(at(ev), ev), during);
    let finish = (_cancelled: boolean) => {};
    const done = (cancelled: boolean) => () => { drag.abort(); finish(cancelled); canvas.style.cursor = ""; schedule(); };
    canvas.addEventListener("pointerup", done(false), during);
    canvas.addEventListener("pointercancel", done(true), during);

    if (e.button === 1) {
      const view = s.view;
      canvas.style.cursor = "grabbing";
      return move((p) => {
        const shift = ((start.x - p.x) / width) * (view.end - view.start);
        setView({ start: view.start + shift, end: view.end + shift });
      });
    }
    const marker = markerAt(start.x, start.y);
    if (marker) {
      // The whole drag becomes one undo step.
      const before: Doc = s.doc;
      let moved = false;
      const place = (time: number, doc: Doc): Doc => ({ ...doc, markers: doc.markers.map((m) => (m.id === marker.id ? { ...m, time } : m)).sort((a, b) => a.time - b.time) });
      let time = marker.time;
      move((p, ev) => {
        if (!moved && Math.abs(p.x - start.x) < 3) return;
        moved = true;
        time = pick(p.x, activeLine(get()), ev.altKey);
        set({ doc: place(time, before) });
      });
      finish = (cancelled) => {
        if (!moved) return setCursor(marker.time);
        set({ doc: before });
        if (!cancelled) edit((doc) => place(time, doc));
      };
      return;
    }
    if (start.y < RULER) {
      const from = timeAt(start.x, s.view, 0, width);
      move((p) => {
        range = Math.abs(p.x - start.x) > 3 ? [from, timeAt(Math.min(width, Math.max(0, p.x)), s.view, 0, width)] : null;
        schedule();
      });
      finish = (cancelled) => {
        const chosen = range;
        range = null;
        if (cancelled) return;
        if (chosen) zoomTo(...chosen);
        else setCursor(pick(start.x, activeLine(get()), e.altKey));
      };
      return;
    }
    if (line) set({ selected: [line.item.id], active: { id: line.item.id, bit: line.bit } });
    setCursor(pick(start.x, line, e.altKey));
    move((p, ev) => setCursor(pick(Math.min(width, Math.max(0, p.x)), lineAt(p.y), ev.altKey)));
  }, listen);

  canvas.addEventListener("pointermove", (e) => {
    const s = get();
    if (e.buttons || !s.loaded) return;
    const p = at(e);
    const marker = markerAt(p.x, p.y);
    canvas.style.cursor = marker ? "ew-resize" : p.y < RULER ? "col-resize" : "default";
    let title = "";
    if (marker) title = markerInfo(marker);
    else if (p.y >= RULER) {
      const line = lineAt(p.y);
      const trace = line && lineTrace(line, s.loaded);
      if (trace && line) {
        const time = Math.floor(timeAt(p.x, s.view, 0, width));
        title = `${line.label} = ${lineValue(line, s.loaded, time, s.config.defaultFormat)}`;
        const i = sampleAt(trace.d, trace.sig, time);
        if (shownNames(line.item as SignalItem) && line.bit === undefined && i >= trace.d.first[trace.sig] && trace.d.kind[trace.sig] <= Kind.Vector) title += ` (${formatBits(bitsText(trace.d, trace.sig, i), "bin")})`;
        title += `\n${formatTime(time, s.loaded.d)}`;
      }
    }
    if (canvas.title !== title) canvas.title = title;
  }, listen);

  canvas.addEventListener("dblclick", (e) => {
    const p = at(e);
    const marker = markerAt(p.x, p.y);
    if (marker) set({ dialog: { kind: "marker", id: marker.id, time: marker.time } });
  }, listen);

  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const s = get();
    if (!s.loaded) return;
    const p = at(e);
    const marker = markerAt(p.x, p.y);
    if (marker) return openMenu(e.clientX, e.clientY, markerMenu(marker.id));
    const line = lineAt(p.y);
    const time = pick(p.x, line, e.altKey);
    const extra = line && line.item.type === "signal" ? [{ separator: true } as const, { label: line.label, icon: "symbol-variable", submenu: lineMenu(line, lineValue(line, s.loaded, s.cursor, s.config.defaultFormat)) }] : [];
    openMenu(e.clientX, e.clientY, [...waveMenu(time), ...extra]);
  }, listen);

  for (const type of ["keydown", "keyup"] as const) window.addEventListener(type, (e) => { ctrlDown = e.ctrlKey || e.metaKey; }, listen);
  window.addEventListener("blur", () => { ctrlDown = false; }, listen);
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const s = get();
    if (!s.loaded) return;
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    const [dx, dy] = [e.deltaX * unit, e.deltaY * unit];
    if (e.shiftKey || Math.abs(dx) > Math.abs(dy)) return panBy((dx || dy) / width / 1.5);
    // Trackpad pinches arrive as Ctrl + wheel without the key being pressed. They always zoom.
    const pinch = e.ctrlKey && !ctrlDown;
    const other = e.ctrlKey || e.metaKey;
    if (pinch || (s.config.scrollAction === "zoom") !== other) {
      rememberView(true);
      const factor = Math.exp(Math.max(-240, Math.min(240, dy)) * (pinch ? 0.01 : 0.0018));
      zoomAt(timeAt(at(e).x, s.view, 0, width), factor);
    } else scroller.scrollTop += dy;
  }, { ...listen, passive: false });

  return () => {
    abort.abort();
    observer.disconnect();
    stop.forEach((f) => f());
    cancelAnimationFrame(frame);
  };
}
