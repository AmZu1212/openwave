import { useState } from "react";
import { parseValue } from "../core/format";
import { formatTime, parseTime, unitFor } from "../core/time";
import { addMarker, findItem, get, nextMarkerColor, nextMarkerName, patchGroup, patchMarker, patchSignals, set, suggestionsFor, type SignalItem } from "./store";
import { IconButton, Modal, Swatches } from "./ui";
import { reveal, setCursor } from "./view";

const close = () => set({ dialog: null });

function MarkerDialog({ id, time }: { id?: string; time: number }) {
  const d = get().loaded!.d;
  const marker = get().doc.markers.find((m) => m.id === id);
  const [name, setName] = useState(marker?.name ?? nextMarkerName());
  const [text, setText] = useState(formatTime(time, d));
  const [color, setColor] = useState(marker?.color ?? nextMarkerColor());
  const parsed = parseTime(text, d, unitFor(d.end, d));
  const problem = parsed === null ? "Enter a time such as 120 ns or 1.5 us." : parsed < d.begin || parsed > d.end ? `The simulation runs from ${formatTime(d.begin, d)} to ${formatTime(d.end, d)}.` : null;
  const submit = () => {
    if (problem || parsed === null) return;
    const label = name.trim() || nextMarkerName();
    if (marker) patchMarker(marker.id, { name: label, time: parsed, color });
    else addMarker(parsed, label, color);
    close();
    reveal(parsed);
  };
  return (
    <Modal title={marker ? "Edit Marker" : "Add Marker"} submit={marker ? "Save" : "Add"} onClose={close} onSubmit={submit}>
      <label>Time<input type="text" autoFocus value={text} aria-invalid={!!problem} onChange={(e) => setText(e.target.value)} /></label>
      <p className="hint" role="status">{problem ?? `Lands on ${formatTime(parsed!, d)}`}</p>
      <label>Name<input type="text" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
      <Swatches key={color} value={color} onPick={(c) => c && setColor(c)} />
    </Modal>
  );
}

function GroupDialog({ id }: { id: string }) {
  const group = findItem(get().doc, id);
  const [name, setName] = useState(group?.type === "group" ? group.name : "");
  return (
    <Modal title="Name Group" submit="Save" onClose={close} onSubmit={() => { if (name.trim()) patchGroup(id, { name: name.trim() }); close(); }}>
      <label>Name<input type="text" autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
    </Modal>
  );
}

function NamesDialog({ id }: { id: string }) {
  const item = findItem(get().doc, id) as SignalItem;
  const loaded = get().loaded!;
  const v = loaded.index.get(item.path)!;
  const width = loaded.d.width[loaded.d.vars[v].sig];
  const suggestions = suggestionsFor(loaded, v);
  const toRows = (names: Record<string, string>) => [...Object.entries(names).map(([bits, label]) => ({ value: width <= 4 ? `0b${bits}` : BigInt("0b" + bits).toString(), label })), { value: "", label: "" }];
  const [rows, setRows] = useState(() => toRows(item.names ?? suggestions[0]?.names ?? {}));
  const filled = rows.filter((r) => r.value.trim() || r.label.trim());
  const keys = filled.map((r) => parseValue(r.value, width));
  const bad = keys.some((k, i) => k === null || !filled[i].label.trim());
  const twice = !bad && new Set(keys).size !== keys.length;
  const change = (i: number, patch: Partial<(typeof rows)[number]>) => {
    const next = rows.map((r, k) => (k === i ? { ...r, ...patch } : r));
    const last = next[next.length - 1];
    setRows(last.value || last.label ? [...next, { value: "", label: "" }] : next);
  };
  const submit = () => {
    if (bad || twice) return;
    const names = Object.fromEntries(filled.map((r, i) => [keys[i]!, r.label.trim()]));
    patchSignals([id], { names: filled.length ? names : undefined, numeric: undefined });
    close();
  };
  return (
    <Modal title={`Name Values of ${loaded.d.vars[v].name}`} submit="Save" onClose={close} onSubmit={submit}>
      {suggestions.length > 0 && <div className="suggestions">From this file: {suggestions.slice(0, 5).map((s) => <button key={s.prefix} type="button" className="button secondary" onClick={() => setRows(toRows(s.names))}>{s.prefix || Object.values(s.names).slice(0, 2).join(", ")}…</button>)}</div>}
      <div className="value-names">
        {rows.map((r, i) => (
          <div key={i}>
            <input type="text" placeholder="0b01" aria-label={`Value ${i + 1}`} value={r.value} onChange={(e) => change(i, { value: e.target.value })} />
            <input type="text" placeholder="IDLE" aria-label={`Name ${i + 1}`} value={r.label} onChange={(e) => change(i, { label: e.target.value })} />
            <IconButton icon="close" label="Remove this name" disabled={i === rows.length - 1} onClick={() => setRows(rows.filter((_, k) => k !== i))} />
          </div>
        ))}
      </div>
      <p className="hint" role="status">{bad ? `Each row needs a name and a value that fits in ${width} bit${width > 1 ? "s" : ""}, such as 5, 0x5 or 0b101.` : twice ? "Two rows have the same value." : "Values without a name are shown as numbers."}</p>
    </Modal>
  );
}

const KEYS: [string, string][] = [
  ["Scroll", "Zoom at the mouse"], ["Shift + Scroll", "Move left and right"], ["Ctrl + Scroll", "Scroll the signal list"], ["Middle drag", "Move the view"], ["Drag on the ruler", "Zoom to a range"],
  ["+  −", "Zoom in and out"], ["F", "Zoom to fit"], ["Shift + F", "Zoom between markers"], ["Backspace", "Back to the previous zoom"],
  ["←  →", "Previous and next edge"], ["Shift + ←  →", "Move the view"], ["↑  ↓", "Select a signal"], ["Home  End", "Go to the start or end"],
  ["M", "Add a marker at the cursor"], ["Shift + M", "Add a marker at a typed time"], ["Alt while dragging", "Do not snap to edges or ruler lines"],
  ["P", "Pin to top"], ["L", "Lock"], ["G", "Group the selection"], ["F2", "Rename a group"], ["Delete", "Remove"], ["Ctrl + Z  Ctrl + Y", "Undo and redo"], ["Ctrl + F", "Search signals"],
];
const KeysDialog = () => (
  <Modal title="Mouse and Keyboard" onClose={close}>
    <dl className="keys">{KEYS.map(([k, what]) => <div key={k}><dt>{k}</dt><dd>{what}</dd></div>)}</dl>
  </Modal>
);

export function DialogHost({ dialog }: { dialog: NonNullable<ReturnType<typeof get>["dialog"]> }) {
  switch (dialog.kind) {
    case "marker": return <MarkerDialog id={dialog.id} time={dialog.time} />;
    case "group": return <GroupDialog id={dialog.id} />;
    case "names": return <NamesDialog id={dialog.id} />;
    case "keys": return <KeysDialog />;
  }
}
export function goToTime(text: string): boolean {
  const d = get().loaded!.d;
  const time = parseTime(text, d, unitFor(d.end, d));
  if (time === null) {
    set({ notice: "Enter a time such as 120 ns or 1.5 us." });
    return false;
  }
  if (time > d.end || time < d.begin) set({ notice: `The simulation runs from ${formatTime(d.begin, d)} to ${formatTime(d.end, d)}.` });
  setCursor(time, true);
  return true;
}
