import { useEffect, useReducer, useRef, useState, type PointerEvent, type RefObject } from "react";
import { colorOf, lineValue, lineWarning, RULER } from "./draw";
import { lineMenu, openMenu } from "./menus";
import { get, lineAtRow, linesOf, moveItems, patchGroup, patchSignals, set, showStates, suggestionsFor, useStore, type DropTarget, type Line } from "./store";
import { onTheme, readTheme } from "./theme";
import { Icon } from "./ui";

/** Signal names and values. Rows line up with the canvas beside them, which follows this list's scrolling. */
export function Names({ scroller }: { scroller: RefObject<HTMLDivElement | null> }) {
  const state = useStore((s) => s);
  const { nameWidth, valueWidth, config, loaded, cursor } = state;
  const { pinned, rest, pinnedRows, restRows } = linesOf(state);
  const h = config.rowHeight;
  const root = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ top: 0, height: 800 });
  const [drop, setDrop] = useState<{ target: DropTarget; y: number; inside: boolean } | null>(null);
  const [theme, setTheme] = useState(readTheme);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const anchor = useRef<string | null>(null);
  useEffect(() => onTheme(() => { setTheme(readTheme()); refresh(); }), []);
  useEffect(() => {
    const el = scroller.current!;
    const update = () => setScroll({ top: el.scrollTop, height: el.clientHeight });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener("scroll", update);
    return () => { observer.disconnect(); el.removeEventListener("scroll", update); };
  }, []);

  const select = (line: Line, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    const id = line.item.id;
    let selected = [id];
    if (e.shiftKey && anchor.current) {
      const ids = [...new Set([...pinned, ...rest].map((l) => l.item.id))];
      const [a, b] = [ids.indexOf(anchor.current), ids.indexOf(id)].sort((x, y) => x - y);
      if (a >= 0) selected = ids.slice(a, b + 1);
    } else {
      anchor.current = id;
      if (e.ctrlKey || e.metaKey) selected = state.selected.includes(id) ? state.selected.filter((x) => x !== id) : [...state.selected, id];
    }
    set({ selected, active: { id, bit: line.bit } });
  };

  /** Where a drop at this height would land. Group headers take drops inside; everything else is before or after. */
  const locate = (clientY: number): typeof drop => {
    const box = root.current!.getBoundingClientRect();
    const y = clientY - box.top - RULER;
    const inPinned = y < pinnedRows * h;
    const lines = inPinned ? pinned : rest;
    const offset = inPinned ? 0 : pinnedRows * h - scroller.current!.scrollTop;
    const line = lineAtRow(lines, Math.max(0, (y - offset) / h));
    if (!line) return { target: { group: null, before: null }, y: RULER + offset + (inPinned ? pinnedRows : restRows) * h, inside: false };
    const within = ((y - offset) / h - line.top) / line.rows;
    const top = RULER + offset + line.top * h;
    const { item, group } = line;
    if (item.type === "group") {
      if (within < 0.3) return { target: { group: null, before: item.id }, y: top, inside: false };
      return { target: { group: item.id, before: item.collapsed ? null : (item.children[0]?.id ?? null) }, y: top, inside: true };
    }
    const siblings = group ? group.children : get().doc.items;
    const i = siblings.findIndex((s) => s.id === item.id);
    const after = within >= 0.5 || (line.bit !== undefined) || !!line.other;
    return { target: { group: group?.id ?? null, before: after ? (siblings[i + 1]?.id ?? null) : item.id }, y: top + (after ? line.rows * h : 0), inside: false };
  };
  const startDrag = (line: Line) => (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("button")) return;
    const row: HTMLElement = e.currentTarget;
    const startY = e.clientY;
    const keep = state.selected.includes(line.item.id) && !e.ctrlKey && !e.shiftKey && !e.metaKey;
    if (!keep) select(line, e);
    let moving = false;
    let latest: typeof drop = null;
    let y = startY;
    row.setPointerCapture(e.pointerId);
    const abort = new AbortController();
    const track = () => { latest = locate(y); setDrop(latest); };
    const auto = setInterval(() => {
      if (!moving) return;
      const box = scroller.current!.getBoundingClientRect();
      const pull = y < box.top + 20 ? -h / 3 : y > box.bottom - 20 ? h / 3 : 0;
      if (pull) { scroller.current!.scrollTop += pull; track(); }
    }, 30);
    row.addEventListener("pointermove", (m: globalThis.PointerEvent) => {
      y = m.clientY;
      if (!moving && Math.abs(y - startY) < 4) return;
      moving = true;
      track();
    }, { signal: abort.signal });
    const end = (commit: boolean) => {
      abort.abort();
      clearInterval(auto);
      setDrop(null);
      if (moving && commit && latest) moveItems(get().selected.includes(line.item.id) ? get().selected : [line.item.id], latest.target);
      else if (!moving && keep) select(line, { ctrlKey: false, metaKey: false, shiftKey: false });
    };
    row.addEventListener("pointerup", () => end(true), { signal: abort.signal });
    row.addEventListener("pointercancel", () => end(false), { signal: abort.signal });
    window.addEventListener("keydown", (k) => { if (k.key === "Escape") { k.stopPropagation(); end(false); } }, { signal: abort.signal, capture: true });
  };

  const row = (line: Line, index: number) => {
    const { item, group } = line;
    const selected = state.selected.includes(item.id);
    const isGroup = item.type === "group";
    const value = loaded && !isGroup ? lineValue(line, loaded, cursor, config.defaultFormat) : "";
    const warning = line.v < 0 ? null : lineWarning(line, loaded!, cursor);
    const suggestion = !isGroup && loaded && !item.names && !item.locked && line.bit === undefined && !line.other ? suggestionsFor(loaded, line.v)[0] : undefined;
    const vector = !isGroup && line.bit === undefined && !line.other && line.v >= 0 && loaded!.d.kind[loaded!.d.vars[line.v].sig] === 1;
    return (
      <div
        key={line.key} role="row" aria-selected={selected} data-row={line.label} className={`name-row ${selected ? "selected" : ""} ${isGroup ? "group" : ""} ${index % 2 ? "odd" : ""}`} style={{ top: line.top * h, height: line.rows * h }}
        onPointerDown={startDrag(line)}
        onDoubleClick={(e) => { if (isGroup && !(e.target as Element).closest("button")) set({ dialog: { kind: "group", id: item.id } }); }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!selected) select(line, { ctrlKey: false, metaKey: false, shiftKey: false });
          openMenu(e.clientX, e.clientY, lineMenu(line, value));
        }}
      >
        <div className="name-cell" role="gridcell" style={{ width: isGroup ? "100%" : nameWidth, paddingLeft: 4 + (group && !(item.type === "signal" && item.pinned) ? 12 : 0) + (line.bit !== undefined || line.other ? 18 : 0) }} title={isGroup ? item.name : line.other ? `${item.path}\n${line.label}` : item.path}>
          {isGroup ? (
            <button type="button" className="twist" aria-label={item.collapsed ? "Expand group" : "Collapse group"} aria-expanded={!item.collapsed} onClick={() => patchGroup(item.id, { collapsed: !item.collapsed })}><Icon name={item.collapsed ? "chevron-right" : "chevron-down"} /></button>
          ) : vector ? (
            <button type="button" className="twist" aria-label={item.expanded ? "Hide bits" : "Show bits"} aria-expanded={!!item.expanded} onClick={() => patchSignals([item.id], { expanded: item.expanded ? undefined : true })}><Icon name={item.expanded ? "chevron-down" : "chevron-right"} /></button>
          ) : (
            <span className="twist" />
          )}
          {!isGroup && <span className="color-bar" style={{ background: line.v < 0 ? "transparent" : colorOf(line, loaded!, theme, state.preview) }} />}
          <span className={`name ${line.v < 0 && !isGroup ? "missing" : line.other ? "other" : ""}`}>{line.label}</span>
          {isGroup && <span className="count">{item.children.length}</span>}
          <span className="badges">
            {suggestion && <button type="button" className="badge" title={`Show state names: ${Object.values(suggestion.names).slice(0, 6).join(", ")}`} aria-label={`Show state names for ${line.label}`} onClick={() => showStates([item.id])}><Icon name="lightbulb" /></button>}
            {!isGroup && line.bit === undefined && !line.other && state.doc.clock === item.path && <span title="Used for counting cycles"><Icon name="clock-cycle" /></span>}
            {!isGroup && line.bit === undefined && !line.other && item.locked && <span title="Locked"><Icon name="lock-small" /></span>}
            {!isGroup && line.bit === undefined && !line.other && item.pinned && <span title="Pinned"><Icon name="pinned" /></span>}
          </span>
        </div>
        {!isGroup && <div className="value-cell" role="gridcell" style={{ width: valueWidth, color: line.v < 0 ? undefined : warning ? `var(--ow-${warning})` : colorOf(line, loaded!, theme, state.preview) }} title={value}>{value}</div>}
      </div>
    );
  };
  const at = (y: number) => { const line = lineAtRow(rest, y / h); return line ? rest.indexOf(line) : rest.length; };
  const from = Math.max(0, at(scroll.top) - 4);
  const to = Math.min(rest.length, at(scroll.top + scroll.height) + 5);
  return (
    <div ref={root} className="names" role="grid" aria-label="Signals in the waves" style={{ width: nameWidth + valueWidth }}>
      <div className="names-header" style={{ height: RULER }}>
        <span style={{ width: nameWidth }}>Name</span><span className="value-heading" style={{ width: valueWidth }}>Value</span>
      </div>
      {pinned.length > 0 && <div className="pinned" style={{ height: pinnedRows * h }}>{pinned.map((l, i) => row(l, i))}</div>}
      <div ref={scroller} className="names-scroll">
        <div style={{ height: restRows * h, position: "relative" }}>{rest.slice(from, to).map((l, k) => row(l, from + k))}</div>
      </div>
      {drop && <div className={`drop ${drop.inside ? "inside" : ""}`} style={{ top: drop.y, height: drop.inside ? h : undefined }} />}
    </div>
  );
}
