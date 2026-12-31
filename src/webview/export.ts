import { drawScene, RULER } from "./draw";
import { post } from "./host";
import { get, linesOf, set } from "./store";
import { SvgContext } from "./svg";
import { LIGHT_EXPORT, readTheme } from "./theme";
import { plot } from "./view";

export type ExportKind = "png" | "svg" | "copy";

const measure = document.createElement("canvas").getContext("2d")!;
export function monoWidth(font: string): number {
  measure.font = `12px ${font}`;
  return measure.measureText("0").width;
}

/** Draws every row for the visible time range, with names, values, ruler and markers. */
export async function exportView(kind: ExportKind, light: boolean) {
  const state = get();
  const { loaded } = state;
  if (!loaded) return;
  const theme = { ...readTheme(), ...(light ? LIGHT_EXPORT : {}) };
  const { pinnedRows, restRows } = linesOf(state);
  const columns = { names: Math.max(120, state.nameWidth), values: state.valueWidth };
  const width = Math.round(columns.names + columns.values + Math.max(400, plot.width));
  const height = RULER + (pinnedRows + restRows) * state.config.rowHeight + 1;
  const scene = { state, loaded, theme, width, height, scroll: 0, charWidth: monoWidth(theme.mono), range: null, columns };
  try {
    if (kind === "svg") {
      const svg = new SvgContext();
      drawScene(svg, scene);
      return post({ type: "export", extension: "svg", bytes: new TextEncoder().encode(svg.toString(width, height)) });
    }
    // Twice the size for sharp text, unless the list is so long that the image would be too large to create.
    const scale = Math.min(2, 16000 / height, 16000 / width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    drawScene(ctx, scene);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    if (!blob) throw new Error("the image could not be created");
    if (kind === "copy") {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      set({ notice: "Image copied." });
    } else post({ type: "export", extension: "png", bytes: new Uint8Array(await blob.arrayBuffer()) });
  } catch (error) {
    post({ type: "error", message: `Could not export the view: ${error instanceof Error ? error.message : error}` });
  }
}
