import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { isConstant, Kind } from "../core/model";
import { openMenu, scopeMenu } from "./menus";
import { addSignals, allSignals, get, removePaths, set, useStore, type Loaded } from "./store";
import { IconButton, Icon } from "./ui";

const ROW = 22;
type Row = { kind: "scope" | "signal"; id: number; depth: number };

const visibleScope = (l: Loaded, scope: number, constants: boolean) => constants || l.hasSignals[scope] === 1;

function treeRows(l: Loaded, open: ReadonlySet<number>, constants: boolean): Row[] {
  const rows: Row[] = [];
  const visit = (scope: number, depth: number) => {
    for (const v of l.scopeVars[scope]) if (constants || !isConstant(l.d.vars[v])) rows.push({ kind: "signal", id: v, depth });
    for (const c of l.childScopes[scope]) {
      if (!visibleScope(l, c, constants)) continue;
      rows.push({ kind: "scope", id: c, depth });
      if (open.has(c)) visit(c, depth + 1);
    }
  };
  visit(0, 0);
  return rows;
}
/** Every word has to appear somewhere in the full path. Names that start with the first word come first. */
function searchRows(l: Loaded, query: string, constants: boolean): Row[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const strong: Row[] = [];
  const weak: Row[] = [];
  for (const [path, v] of l.index) {
    if (!constants && isConstant(l.d.vars[v])) continue;
    const hay = l.haystack[v];
    if (!words.every((w) => hay.includes(w))) continue;
    (hay.startsWith(words[0], path.length - l.d.vars[v].name.length) ? strong : weak).push({ kind: "signal", id: v, depth: 0 });
  }
  return strong.concat(weak);
}

const symbol = (l: Loaded, v: number) => {
  const variable = l.d.vars[v];
  if (isConstant(variable)) return "symbol-constant";
  const kind = l.d.kind[variable.sig];
  return kind === Kind.Vector ? "symbol-array" : kind === Kind.Real ? "symbol-numeric" : kind === Kind.Text ? "symbol-string" : kind === Kind.Event ? "symbol-event" : "symbol-boolean";
};

export function Bay() {
  const loaded = useStore((s) => s.loaded)!;
  const query = useStore((s) => s.query);
  const constants = useStore((s) => s.showConstants);
  const open = useStore((s) => s.openScopes);
  const width = useStore((s) => s.bayWidth);
  const doc = useStore((s) => s.doc);
  const deferred = useDeferredValue(query.trim());
  const shown = useMemo(() => new Set(allSignals(doc).map((s) => s.path)), [doc]);
  const rows = useMemo(() => (deferred ? searchRows(loaded, deferred, constants) : treeRows(loaded, open, constants)), [loaded, deferred, open, constants]);
  const list = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ top: 0, height: 600 });
  const [focus, setFocus] = useState(0);
  useEffect(() => {
    const el = list.current!;
    const update = () => setScroll({ top: el.scrollTop, height: el.clientHeight });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener("scroll", update);
    return () => { observer.disconnect(); el.removeEventListener("scroll", update); };
  }, []);
  useEffect(() => { list.current!.scrollTop = 0; setFocus(0); }, [deferred]);

  const toggleScope = (id: number, on = !open.has(id)) => {
    const next = new Set(open);
    if (on) next.add(id);
    else next.delete(id);
    set({ openScopes: next });
  };
  const activate = (row: Row) => {
    if (row.kind === "scope") return toggleScope(row.id);
    const path = loaded.paths[row.id];
    if (shown.has(path)) removePaths([path]);
    else addSignals([path]);
  };
  const go = (i: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, i));
    setFocus(next);
    const el = list.current!;
    if (next * ROW < el.scrollTop) el.scrollTop = next * ROW;
    else if ((next + 1) * ROW > el.scrollTop + el.clientHeight) el.scrollTop = (next + 1) * ROW - el.clientHeight;
  };
  const from = Math.max(0, Math.floor(scroll.top / ROW) - 6);
  const to = Math.min(rows.length, Math.ceil((scroll.top + scroll.height) / ROW) + 6);

  return (
    <aside className="bay" style={{ width }} aria-label="Signals">
      <header className="pane-header">
        <span>Signals</span>
        <IconButton icon="symbol-constant" label="Show parameters and constants" pressed={constants} onClick={() => set({ showConstants: !constants })} />
        <IconButton icon="collapse-all" label="Collapse all modules" onClick={() => set({ openScopes: new Set() })} />
      </header>
      <div className="search">
        <input
          id="search" type="text" placeholder="Search signals" aria-label="Search signals" value={query} spellCheck={false} onChange={(e) => set({ query: e.target.value })}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") set({ query: "" });
            else if (e.key === "ArrowDown") list.current!.focus();
            else if (e.key === "Enter" && deferred && rows[0]) activate(rows[0]);
            else return;
            e.preventDefault();
          }}
        />
        {query && <IconButton icon="close" label="Clear search" onClick={() => set({ query: "" })} />}
      </div>
      <div
        ref={list} className="tree" role="tree" tabIndex={0} aria-label="Modules and signals" aria-activedescendant={rows[focus] && `tree-${focus}`}
        onKeyDown={(e) => {
          const row = rows[focus];
          if (e.ctrlKey || e.metaKey || !row) return;
          if (e.key === "ArrowDown") go(focus + 1);
          else if (e.key === "ArrowUp") go(focus - 1);
          else if (e.key === "ArrowRight" && row.kind === "scope") toggleScope(row.id, true);
          else if (e.key === "ArrowLeft") {
            if (row.kind === "scope" && open.has(row.id)) toggleScope(row.id, false);
            else go(rows.findLastIndex((r, i) => i < focus && r.depth < row.depth));
          } else if (e.key === "Enter" || e.key === " ") activate(row);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div style={{ height: rows.length * ROW, position: "relative" }}>
          {rows.slice(from, to).map((row, k) => {
            const i = from + k;
            const scope = row.kind === "scope";
            const variable = scope ? null : loaded.d.vars[row.id];
            const path = scope ? "" : loaded.paths[row.id];
            const on = !scope && shown.has(path);
            const parent = deferred && variable ? path.slice(0, -variable.name.length - 1) : "";
            return (
              <div
                key={`${row.kind}${row.id}`} id={`tree-${i}`} role="treeitem" aria-level={row.depth + 1} aria-expanded={scope ? open.has(row.id) : undefined} aria-selected={on}
                className={`tree-row ${on ? "on" : ""} ${i === focus ? "focus" : ""}`} style={{ top: i * ROW, paddingLeft: 6 + row.depth * 12 }}
                title={scope ? `${loaded.d.scopes[row.id].kind} ${loaded.d.scopes[row.id].name}` : `${path}\n${variable!.type}, ${variable!.width} bit${variable!.width > 1 ? "s" : ""}\nClick to ${on ? "remove it from" : "add it to"} the waves`}
                onClick={() => { setFocus(i); activate(row); }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setFocus(i);
                  if (scope) openMenu(e.clientX, e.clientY, scopeMenu(row.id));
                  else openMenu(e.clientX, e.clientY, [{ label: on ? "Remove from Waves" : "Add to Waves", icon: on ? "trash" : "add", run: () => activate(row) }]);
                }}
              >
                {scope ? <Icon name={open.has(row.id) ? "chevron-down" : "chevron-right"} /> : <span className="tree-check"><Icon name={on ? "check" : "blank"} /></span>}
                <Icon name={scope ? "chip" : symbol(loaded, row.id)} />
                <span className="tree-name">{scope ? loaded.d.scopes[row.id].name : variable!.name}</span>
                {parent && <span className="tree-parent">{parent}</span>}
                {variable && variable.width > 1 && loaded.d.kind[variable.sig] === Kind.Vector && <span className="tree-width">{variable.width}</span>}
              </div>
            );
          })}
        </div>
        {!rows.length && <p className="empty">{deferred ? `No signals match “${deferred}”.` : "This file has no signals."}{deferred && !constants && loaded.constants.size > 0 && <button type="button" className="link" onClick={() => set({ showConstants: true })}>Search parameters too</button>}</p>}
      </div>
    </aside>
  );
}
/** Focuses at once, so that nothing typed right after the shortcut goes to the tree instead. */
export const focusSearch = () => {
  if (!get().bayOpen) flushSync(() => set({ bayOpen: true }));
  document.querySelector<HTMLInputElement>("#search")?.select();
};
