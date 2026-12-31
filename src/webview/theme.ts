import type { Theme } from "./draw";

/** Reads the active VS Code theme. Only waves, markers, X and Z use OpenWave's own colors. */
export function readTheme(): Theme {
  const css = getComputedStyle(document.body);
  const v = (name: string, fallback: string) => css.getPropertyValue(`--vscode-${name}`).trim() || fallback;
  const light = document.body.classList.contains("vscode-light") || document.body.classList.contains("vscode-high-contrast-light");
  const highContrast = document.body.classList.contains("vscode-high-contrast") || document.body.classList.contains("vscode-high-contrast-light");
  const foreground = v("editor-foreground", light ? "#333333" : "#cccccc");
  return {
    light,
    highContrast,
    background: v("editor-background", light ? "#ffffff" : "#1f1f1f"),
    foreground,
    muted: v("descriptionForeground", light ? "#717171" : "#9d9d9d"),
    border: v("panel-border", v("contrastBorder", light ? "#e5e5e5" : "#2b2b2b")),
    grid: highContrast ? "rgba(128,128,128,0.5)" : light ? "rgba(0,0,0,0.07)" : "rgba(255,255,255,0.06)",
    stripe: "rgba(128,128,128,0.06)",
    selection: v("list-activeSelectionBackground", light ? "#cce5ff" : "#04395e"),
    mono: v("editor-font-family", "Consolas, 'Courier New', monospace"),
    ui: v("font-family", "system-ui, sans-serif"),
  };
}
export const LIGHT_EXPORT: Partial<Theme> = {
  light: true, highContrast: false, background: "#ffffff", foreground: "#222222", muted: "#666666", border: "#d0d0d0",
  grid: "rgba(0,0,0,0.08)", stripe: "rgba(0,0,0,0.03)", selection: "#cce5ff",
};

const listeners = new Set<() => void>();
export const onTheme = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));
/** VS Code switches themes by rewriting these attributes. */
export function watchTheme() {
  const observer = new MutationObserver(() => listeners.forEach((l) => l()));
  observer.observe(document.body, { attributes: true, attributeFilter: ["class", "data-vscode-theme-id"] });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
}
