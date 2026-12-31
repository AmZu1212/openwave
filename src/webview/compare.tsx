import { alignTimes, differences } from "../core/compare";
import { isConstant, type WaveData } from "../core/model";
import { formatTime } from "../core/time";
import { addSignals, allSignals, buildLoaded, get, set, useStore, type Loaded } from "./store";
import { Icon, IconButton } from "./ui";
import { setCursor } from "./view";

export interface Comparison {
  /** The other simulation, with its times in this one's unit. */
  loaded: Loaded;
  /** For each variable that differs: when, as start, end, start, end... */
  spans: Map<number, Float64Array>;
  /** All the times at which some signal starts to differ, in order. */
  starts: number[];
  compared: number;
  /** Signals found in only one of the two files. */
  onlyHere: string[];
  onlyThere: string[];
}

export function compareWith(d: WaveData, name: string) {
  const { loaded: here } = get();
  if (!here) return;
  alignTimes(here.d, d);
  const loaded = buildLoaded(d, name);
  const spans = new Map<number, Float64Array>();
  const known = new Map<string, Float64Array>();
  const starts = new Set<number>();
  const onlyHere: string[] = [];
  let compared = 0;
  for (const [path, v] of here.index) {
    const other = loaded.index.get(path);
    if (other === undefined) {
      onlyHere.push(path);
      continue;
    }
    compared++;
    const [a, b] = [here.d.vars[v].sig, d.vars[other].sig];
    const key = `${a} ${b}`;
    let found = known.get(key);
    if (!found) known.set(key, (found = differences(here.d, a, d, b)));
    if (!found.length) continue;
    spans.set(v, found);
    for (let i = 0; i < found.length; i += 2) starts.add(found[i]);
  }
  const onlyThere = [...loaded.index.keys()].filter((p) => !here.index.has(p));
  set({ comparison: { loaded, spans, starts: [...starts].sort((a, b) => a - b), compared, onlyHere, onlyThere }, notice: null });
}

function step(direction: 1 | -1) {
  const { comparison, cursor } = get();
  const { starts } = comparison!;
  const next = direction > 0 ? starts.find((t) => Math.round(t) > cursor) : starts.findLast((t) => Math.round(t) < cursor);
  if (next === undefined) return set({ notice: direction > 0 ? "No more differences after the cursor." : "No differences before the cursor." });
  setCursor(next, true);
}

/** Sums up the comparison. Only there while comparing. */
export function CompareBar() {
  const comparison = useStore((s) => s.comparison);
  const doc = useStore((s) => s.doc);
  const here = useStore((s) => s.loaded)!;
  if (!comparison) return null;
  const { loaded, spans, starts, compared, onlyHere, onlyThere } = comparison;
  // One signal often has a name in several modules. It counts as shown under any of them.
  const seen = new Set(allSignals(doc).map((s) => here.d.vars[here.index.get(s.path) ?? -1]?.sig));
  const hidden = [...spans.keys()].filter((v) => {
    const { sig } = here.d.vars[v];
    if (seen.has(sig) || isConstant(here.d.vars[v])) return false;
    seen.add(sig);
    return true;
  }).map((v) => here.paths[v]);
  const list = (title: string, paths: string[]) => (paths.length ? `\n\n${title}:\n${paths.slice(0, 15).join("\n")}${paths.length > 15 ? `\n…and ${paths.length - 15} more` : ""}` : "");
  const notes = [
    onlyHere.length + onlyThere.length ? `${onlyHere.length + onlyThere.length} in only one file` : "",
    here.d.end !== loaded.d.end ? `compared up to ${formatTime(Math.min(here.d.end, loaded.d.end), here.d)}, where the shorter one ends` : "",
  ].filter(Boolean);
  return (
    <div className="compare" role="region" aria-label="Comparison">
      <span className={`compare-mark ${spans.size ? "" : "same"}`}><Icon name={spans.size ? "diff" : "check"} /></span>
      <span className="compare-text" title={`Compared with ${loaded.name}${list("Different", [...spans.keys()].map((v) => here.paths[v]))}${list(`Only in ${here.name}`, onlyHere)}${list(`Only in ${loaded.name}`, onlyThere)}`}>
        {!compared ? <>No signal has the same name in <strong>{loaded.name}</strong></> : spans.size ? (
          <><strong>{spans.size}</strong> of {compared} signals differ from <strong>{loaded.name}</strong>, first at {formatTime(starts[0], here.d)}</>
        ) : <>All {compared} signals match <strong>{loaded.name}</strong></>}
        {notes.length > 0 && <span className="muted"> ({notes.join("; ")})</span>}
      </span>
      {spans.size > 0 && <>
        <IconButton icon="arrow-up" label="Previous difference" onClick={() => step(-1)} />
        <IconButton icon="arrow-down" label="Next difference" onClick={() => step(1)} />
      </>}
      {hidden.length > 0 && <button type="button" className="button secondary" onClick={() => addSignals(hidden.slice(0, 200))}>{hidden.length === 1 ? "Add 1 that is not shown" : `Add ${Math.min(200, hidden.length)} that are not shown`}</button>}
      <span className="spacer" />
      <IconButton icon="close" label="Stop comparing" onClick={() => set({ comparison: null })} />
    </div>
  );
}
