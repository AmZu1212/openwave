import type { Format } from "./core/format";

export interface Config {
  scrollAction: "zoom" | "scroll";
  defaultFormat: Format;
  rowHeight: number;
  snapToEdges: boolean;
}
export type HostMessage =
  | { type: "file"; name: string; bytes: Uint8Array; config: Config; layout?: unknown; recentColors?: string[]; reload: boolean; /** A GTKWave layout to show the file with. */ gtkw?: { name: string; text: string } }
  | { type: "config"; config: Config }
  | { type: "failed"; message: string }
  | { type: "saved"; name: string }
  | { type: "gtkw"; name: string; text: string }
  | { type: "comparison"; name: string; bytes: Uint8Array };
export type WebviewMessage =
  | { type: "ready" }
  | { type: "layout"; layout: unknown }
  | { type: "recentColors"; colors: string[] }
  | { type: "export"; bytes: Uint8Array; extension: "png" | "svg" }
  | { type: "openGtkw" }
  | { type: "openComparison" }
  | { type: "error"; message: string };
