import workerSource from "worker:./src/worker/parser.ts";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { isConstant, type WaveData } from "../core/model";
import { formatTime } from "../core/time";
import { cyclesBetween, periodAt } from "../core/trace";
import type { Config, HostMessage } from "../protocol";
import { Bay, focusSearch } from "./bay";
import { CompareBar, compareWith } from "./compare";
import { DialogHost, goToTime } from "./dialogs";
import { post } from "./host";
import { applyGtkw } from "./layouts";
import { exportMenu, fileMenu, markerInfo, markerMenu, openMenu } from "./menus";
import { Names } from "./names";
import { resolveColor, X_COLOR, Z_COLOR } from "./palette";
import {
  activeLine, addMarker, addSignals, buildLoaded, get, groupSelection, linesOf, patchSignals, redo, removeItems, set, subscribe, targets, undo, useStore, type Doc, type View,
} from "./store";
import "./styles.css";
import { onTheme, readTheme, watchTheme } from "./theme";
import { Icon, IconButton, MenuHost, Splitter } from "./ui";
import { clampView, fit, fullView, isFit, panBy, setCursor, setView, stepEdge, zoomBack, zoomStep, zoomToMarkers } from "./view";
import { mountWaves } from "./waves";

// ---- Loading and saving ----
interface Layout {
  version: 1;
  doc: Doc;
  view: View | null;
  cursor: number;
  bayOpen: boolean;
  bayWidth: number;
  nameWidth: number;
  valueWidth: number;
  /** Scope paths that are open in the signal bay. */
  open: string[];
}
let worker: Worker | null = null;
const workerUrl = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));

function load(m: Extract<HostMessage, { type: "file" }>) {
  worker?.terminate();
  worker = new Worker(workerUrl);
  const first = !get().loaded;
  set({ config: m.config, recentColors: m.recentColors ?? get().recentColors, progress: 0, error: null });
  worker.onmessage = (e: MessageEvent<{ type: "progress"; fraction: number } | { type: "done"; data: WaveData } | { type: "error"; message: string }>) => {
    if (e.data.type === "progress") return first ? set({ progress: e.data.fraction }) : undefined;
    worker?.terminate();
    worker = null;
    if (e.data.type === "error") {
      // A simulation that is still writing leaves an incomplete file. Keep showing the last good one.
      if (first) set({ error: e.data.message });
      return;
    }
    show(e.data.data, m.name, first ? (m.layout as Layout | undefined) : undefined, first);
    if (first && m.gtkw) {
      applyGtkw(m.gtkw.text, m.gtkw.name);
      set({ past: [] });
    }
  };
  worker.onerror = (e) => first && set({ error: e.message || "The file could not be read." });
  try {
    worker.postMessage(m.bytes, [m.bytes.buffer as ArrayBuffer]);
  } catch (e) {
    if (first) set({ error: `The file could not be passed to the reader: ${e instanceof Error ? e.message : e}` });
  }
}

/** Reads a second file for comparing. The first one stays on screen meanwhile. */
let otherWorker: Worker | null = null;
function loadComparison(m: Extract<HostMessage, { type: "comparison" }>) {
  otherWorker?.terminate();
  const reader = (otherWorker = new Worker(workerUrl));
  set({ notice: `Reading ${m.name}…` });
  reader.onmessage = (e: MessageEvent<{ type: "progress" } | { type: "done"; data: WaveData } | { type: "error"; message: string }>) => {
    if (e.data.type === "progress") return;
    reader.terminate();
    if (e.data.type === "done") compareWith(e.data.data, m.name);
    else set({ notice: `${m.name} could not be read. ${e.data.message}` });
  };
  reader.onerror = () => set({ notice: `${m.name} could not be read.` });
  reader.postMessage(m.bytes, [m.bytes.buffer as ArrayBuffer]);
}

const scopeNames = () => {
  const { loaded: l, openScopes } = get();
  return [...openScopes].map((s) => {
    const names: string[] = [];
    for (let i = s; i > 0; i = l!.d.scopes[i].parent) names.unshift(l!.d.scopes[i].name);
    return names.join(" ");
  });
};
function show(d: WaveData, name: string, layout: Layout | undefined, first: boolean) {
  const openNames = new Set(first ? layout?.open : scopeNames());
  const fitted = !first && isFit();
  const loaded = buildLoaded(d, name);
  const byName = new Map<string, number>();
  const visit = (scope: number, prefix: string) => {
    for (const c of loaded.childScopes[scope]) {
      const key = prefix ? `${prefix} ${d.scopes[c].name}` : d.scopes[c].name;
      byName.set(key, c);
      visit(c, key);
    }
  };
  visit(0, "");
  const openScopes = new Set([...openNames].flatMap((n) => byName.get(n) ?? []));
  set({ loaded, openScopes, error: null, notice: first ? (d.warnings[0] ?? null) : "Reloaded after the file changed." });
  if (!first) {
    const { comparison } = get();
    if (comparison) {
      set({ comparison: null });
      compareWith(comparison.loaded.d, comparison.loaded.name);
      set({ notice: "Reloaded and compared again after the file changed." });
    }
    setView(fitted ? fullView() : get().view);
    return setCursor(get().cursor);
  }
  if (layout?.version === 1) {
    set({ doc: layout.doc, bayOpen: layout.bayOpen, bayWidth: layout.bayWidth, nameWidth: layout.nameWidth, valueWidth: layout.valueWidth, view: clampView(layout.view ?? fullView()), past: [], future: [] });
    return setCursor(layout.cursor);
  }
  set({ view: fullView(), cursor: d.begin });
  // Start with the top module's own signals, so the first thing on screen is useful.
  let top = 0;
  while (!loaded.scopeVars[top].some((v) => !isConstant(d.vars[v]))) {
    const inside = loaded.childScopes[top].filter((c) => loaded.hasSignals[c]);
    // Packages come first in VHDL files, but the design is what people want to see.
    const next = inside.find((c) => d.scopes[c].kind !== "package") ?? inside[0];
    if (next === undefined) break;
    top = next;
  }
  const chain = new Set<number>();
  for (let s = top; s > 0; s = d.scopes[s].parent) chain.add(s);
  addSignals(loaded.scopeVars[top].filter((v) => !isConstant(d.vars[v])).slice(0, 40).map((v) => loaded.paths[v]));
  set({ openScopes: chain, past: [], selected: [], active: null });
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saved = "";
let savedDoc: Doc | null = null;
let saving = false;
function save() {
  clearTimeout(saveTimer);
  saving = false;
  const s = get();
  if (!s.loaded) return;
  const layout: Layout = { version: 1, doc: s.doc, view: isFit() ? null : s.view, cursor: s.cursor, bayOpen: s.bayOpen, bayWidth: s.bayWidth, nameWidth: s.nameWidth, valueWidth: s.valueWidth, open: scopeNames() };
  const text = JSON.stringify(layout);
  if (text !== saved) post({ type: "layout", layout });
  saved = text;
  savedDoc = s.doc;
}
subscribe(() => {
  if (get().loaded && get().doc !== savedDoc) {
    // Signals and markers are saved at once, because the tab can be closed at any moment.
    if (!saving) queueMicrotask(save);
    saving = true;
    return;
  }
  // Zooming and moving the cursor change constantly, so they wait for a pause.
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 400);
});

window.addEventListener("message", (e: MessageEvent<HostMessage>) => {
  const m = e.data;
  if (m.type === "file") load(m);
  else if (m.type === "config") set({ config: m.config as Config });
  else if (m.type === "failed") set({ error: m.message });
  else if (m.type === "comparison") loadComparison(m);
  else if (m.type === "gtkw") applyGtkw(m.text, m.name);
  else if (m.type === "saved") set({ notice: `Saved ${m.name}` });
});

// ---- Keyboard ----
function moveSelection(direction: 1 | -1) {
  const s = get();
  const { pinned, rest } = linesOf(s);
  const lines = [...pinned, ...rest];
  if (!lines.length) return;
  const now = activeLine(s);
  const next = lines[Math.max(0, Math.min(lines.length - 1, now ? lines.indexOf(now) + direction : 0))];
  set({ selected: [next.item.id], active: { id: next.item.id, bit: next.bit } });
  const el = document.querySelector<HTMLElement>(".names-scroll")!;
  if (!rest.includes(next)) return;
  const h = s.config.rowHeight;
  const y = next.top * h;
  if (y < el.scrollTop) el.scrollTop = y;
  else if (y + next.rows * h > el.scrollTop + el.clientHeight) el.scrollTop = y + next.rows * h - el.clientHeight;
}
window.addEventListener("keydown", (e) => {
  const s = get();
  if (!s.loaded || s.dialog || s.menu || (e.target as Element).closest?.("input, textarea")) return;
  const mod = e.ctrlKey || e.metaKey;
  // With a non-Latin keyboard layout active, letters go by their key's position.
  const typed = e.key.length === 1 && e.key > "\x7f" && /^Key[A-Z]$/.test(e.code) ? e.code[3] : e.key;
  const key = typed.length === 1 ? typed.toLowerCase() : typed;
  const signals = targets(s.selected);
  const actions: Record<string, () => void> = mod
    ? { z: e.shiftKey ? redo : undo, y: redo, f: focusSearch, a: () => set({ selected: s.doc.items.flatMap((i) => (i.type === "group" ? i.children.map((c) => c.id) : [i.id])) }) }
    : {
        "+": () => zoomStep(1 / 1.6), "=": () => zoomStep(1 / 1.6), "-": () => zoomStep(1.6), _: () => zoomStep(1.6),
        f: e.shiftKey ? zoomToMarkers : fit, Backspace: zoomBack,
        ArrowLeft: () => (e.shiftKey ? panBy(-0.2, true) : stepEdge(-1)), ArrowRight: () => (e.shiftKey ? panBy(0.2, true) : stepEdge(1)),
        ArrowUp: () => moveSelection(-1), ArrowDown: () => moveSelection(1),
        Home: () => setCursor(s.loaded!.d.begin, true), End: () => setCursor(s.loaded!.d.end, true),
        m: () => (e.shiftKey ? set({ dialog: { kind: "marker", time: s.cursor } }) : addMarker(s.cursor)),
        p: () => patchSignals(s.selected, { pinned: signals.every((x) => x.pinned) ? undefined : true }),
        l: () => patchSignals(s.selected, { locked: signals.every((x) => x.locked) ? undefined : true }),
        g: () => signals.some((x) => !x.locked) && groupSelection(s.selected),
        Delete: () => removeItems(s.selected), "/": focusSearch, "?": () => set({ dialog: { kind: "keys" } }),
        F2: () => { const line = activeLine(s); if (line?.item.type === "group") set({ dialog: { kind: "group", id: line.item.id } }); },
        Escape: () => set({ selected: [], active: null }),
      };
  if (e.altKey || !Object.hasOwn(actions, key)) return;
  e.preventDefault();
  e.stopPropagation();
  actions[key]();
});

// ---- Interface ----
function Toolbar() {
  const s = useStore((x) => x);
  const d = s.loaded!.d;
  const [text, setText] = useState<string | null>(null);
  return (
    <div className="toolbar" role="toolbar" aria-label="Waveform">
      <IconButton icon="layout-sidebar-left" label="Signal bay" pressed={s.bayOpen} onClick={() => set({ bayOpen: !s.bayOpen })} />
      <span className="spacer" />
      <IconButton icon="discard" label="Undo" keys="Ctrl+Z" disabled={!s.past.length} onClick={undo} />
      <IconButton icon="redo" label="Redo" keys="Ctrl+Y" disabled={!s.future.length} onClick={redo} />
      <span className="divider" />
      <IconButton icon="zoom-in" label="Zoom in" keys="+" onClick={() => zoomStep(1 / 1.6)} />
      <IconButton icon="zoom-out" label="Zoom out" keys="-" onClick={() => zoomStep(1.6)} />
      <IconButton icon="screen-full" label="Zoom to fit" keys="F" onClick={fit} />
      <IconButton icon="history" label="Previous zoom" keys="Backspace" disabled={!s.zoomHistory.length} onClick={zoomBack} />
      <span className="divider" />
      <IconButton icon="arrow-left" label="Previous edge of the selected signal" keys="Left" disabled={!s.active} onClick={() => stepEdge(-1)} />
      <IconButton icon="arrow-right" label="Next edge of the selected signal" keys="Right" disabled={!s.active} onClick={() => stepEdge(1)} />
      <input
        className="time" type="text" aria-label="Cursor time" title="Cursor time. Type a time such as 120 ns and press Enter." spellCheck={false} value={text ?? formatTime(s.cursor, d)}
        onFocus={(e) => { setText(formatTime(s.cursor, d)); requestAnimationFrame(() => { if (document.activeElement === e.target) e.target.select(); }); }} onBlur={() => setText(null)} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape" || (e.key === "Enter" && goToTime(e.currentTarget.value))) e.currentTarget.blur();
        }}
      />
      <IconButton icon="bookmark" label="Add marker" keys="M adds one at the cursor" onClick={() => set({ dialog: { kind: "marker", time: s.cursor } })} />
      <span className="divider" />
      <IconButton icon="export" label="Export image" onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); openMenu(b.left, b.bottom + 2, exportMenu()); }} />
      <IconButton icon="folder-opened" label="Open other files" onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); openMenu(b.left, b.bottom + 2, fileMenu()); }} />
      <IconButton icon="keyboard" label="Mouse and keyboard" keys="?" onClick={() => set({ dialog: { kind: "keys" } })} />
    </div>
  );
}

/** Position and size of the view within the whole simulation. Drag to move. */
function Overview() {
  const view = useStore((s) => s.view);
  const loaded = useStore((s) => s.loaded);
  const ref = useRef<HTMLDivElement>(null);
  const grab = useRef(0);
  const full = fullView();
  const span = full.end - full.start;
  const size = Math.max(0.01, (view.end - view.start) / span);
  const left = Math.min(1 - size, (view.start - full.start) / span);
  const timeAt = (x: number) => { const b = ref.current!.getBoundingClientRect(); return full.start + ((x - b.left) / b.width) * span; };
  if (!loaded) return null;
  return (
    <div
      ref={ref} className="overview" aria-hidden="true"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const t = timeAt(e.clientX);
        const { view: v } = get();
        grab.current = t >= v.start && t <= v.end ? t - v.start : (v.end - v.start) / 2;
        setView({ start: t - grab.current, end: t - grab.current + v.end - v.start });
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const { view: v } = get();
        const start = timeAt(e.clientX) - grab.current;
        setView({ start, end: start + v.end - v.start });
      }}
    ><div style={{ left: `${left * 100}%`, width: `${size * 100}%` }} /></div>
  );
}

function StatusBar({ light }: { light: boolean }) {
  const s = useStore((x) => x);
  const { d, index } = s.loaded!;
  const clock = s.doc.clock ? index.get(s.doc.clock) : undefined;
  const period = clock === undefined ? null : periodAt(d, d.vars[clock].sig, s.cursor);
  return (
    <footer className="status">
      {clock !== undefined && (
        <span className="cycle" title={`Clock: ${s.doc.clock}\n${period === null ? "" : `Period here: ${formatTime(period, d)}\n`}Cycles are counted at rising edges, from the start to the cursor.`}>
          <Icon name="clock-cycle" /> <strong className="marker-name">{d.vars[clock].name}</strong> cycle <span style={{ minWidth: `${String(cyclesBetween(d, d.vars[clock].sig, d.begin, d.end)).length}ch` }}>{cyclesBetween(d, d.vars[clock].sig, d.begin, s.cursor)}</span>
        </span>
      )}
      <div className="markers" role="list" aria-label="Markers" onWheel={(e) => { e.currentTarget.scrollLeft += e.deltaX || e.deltaY; }}>
        {!s.doc.markers.length && <span className="muted">{clock === undefined ? "Press M to add a marker at the cursor" : "Press M to add a marker, then move the cursor to count cycles between them"}</span>}
        {s.doc.markers.map((m) => (
          <span key={m.id} role="listitem">
            <button
              type="button" className="marker-chip" title={`${markerInfo(m)}\nClick to move the cursor here, double-click to edit.`}
              onClick={() => setCursor(m.time, true)} onDoubleClick={() => set({ dialog: { kind: "marker", id: m.id, time: m.time } })} onContextMenu={(e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, markerMenu(m.id)); }}
            >
              <span className="dot" style={{ background: resolveColor(m.color, light) }} />
              <span className="marker-name">{m.name}</span>
            </button>
          </span>
        ))}
      </div>
      {d.warnings.length > 0 && <span className="warnings" title={d.warnings.join("\n")}><Icon name="warning" /> {d.warnings.length}</span>}
      <span className="muted">{formatTime(d.end, d)} total</span>
    </footer>
  );
}

function Waves() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const nameWidth = useStore((s) => s.nameWidth);
  const valueWidth = useStore((s) => s.valueWidth);
  const empty = useStore((s) => !s.doc.items.length);
  useEffect(() => mountWaves(canvas.current!, scroller.current!), []);
  return (
    <div className="waves">
      <Names scroller={scroller} />
      <div className="name-splitter" style={{ left: nameWidth - 3 }}><Splitter label="Name column width" value={nameWidth} min={80} max={600} onChange={(v) => set({ nameWidth: v })} /></div>
      <Splitter label="Value column width" value={valueWidth} min={40} max={500} onChange={(v) => set({ valueWidth: v })} />
      <div className="plot">
        <div className="canvas-box"><canvas ref={canvas} tabIndex={-1} aria-label="Waveforms" />{empty && <p className="empty">Pick signals from the bay on the left to see their waves.</p>}</div>
        <Overview />
      </div>
    </div>
  );
}

function App() {
  const loaded = useStore((s) => s.loaded);
  const error = useStore((s) => s.error);
  const progress = useStore((s) => s.progress);
  const notice = useStore((s) => s.notice);
  const dialog = useStore((s) => s.dialog);
  const bayOpen = useStore((s) => s.bayOpen);
  const bayWidth = useStore((s) => s.bayWidth);
  const [light, setLight] = useState(() => readTheme().light);
  useEffect(() => onTheme(() => setLight(readTheme().light)), []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => set({ notice: null }), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  if (error && !loaded) return <div className="splash" role="alert"><Icon name="error" /><h1>This file could not be opened</h1><p>{error}</p></div>;
  if (!loaded) return <div className="splash" role="status"><p>Reading waveform…</p><progress value={progress || undefined} /></div>;
  return (
    <div className="app" style={{ "--ow-x": light ? X_COLOR.light : X_COLOR.dark, "--ow-z": light ? Z_COLOR.light : Z_COLOR.dark } as React.CSSProperties}>
      <Toolbar />
      <CompareBar />
      <main>
        {bayOpen && <><Bay /><Splitter label="Signal bay width" value={bayWidth} min={140} max={700} onChange={(v) => set({ bayWidth: v })} /></>}
        <Waves />
      </main>
      <StatusBar light={light} />
      <div className="notice" role="status">{notice}</div>
      <MenuHost />
      {dialog && <DialogHost key={JSON.stringify(dialog)} dialog={dialog} />}
    </div>
  );
}

watchTheme();
createRoot(document.getElementById("root")!).render(<App />);
post({ type: "ready" });
