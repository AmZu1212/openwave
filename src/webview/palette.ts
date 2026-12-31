/** Wave colors belong to OpenWave, not the theme. Each has a darker twin that stays readable on light backgrounds. */
export const PALETTE = [
  { id: "green", label: "Green", dark: "#3ddc97", light: "#0a8f5b" },
  { id: "cyan", label: "Cyan", dark: "#3fd9e8", light: "#007f94" },
  { id: "blue", label: "Blue", dark: "#5aaeff", light: "#0b6bcb" },
  { id: "purple", label: "Purple", dark: "#b48cff", light: "#7a3fe0" },
  { id: "pink", label: "Pink", dark: "#ff7ac6", light: "#c4297f" },
  { id: "red", label: "Red", dark: "#ff5c5c", light: "#d12f2f" },
  { id: "orange", label: "Orange", dark: "#ff9f45", light: "#c25e00" },
  { id: "yellow", label: "Yellow", dark: "#ffd84a", light: "#947000" },
  { id: "sage", label: "Sage", dark: "#9cc9a9", light: "#4f7f5f" },
  { id: "teal", label: "Teal", dark: "#7fbfbf", light: "#3d7c7c" },
  { id: "sky", label: "Sky", dark: "#9fc3e8", light: "#4a78a8" },
  { id: "lavender", label: "Lavender", dark: "#c9b8ec", light: "#7d6bab" },
  { id: "rose", label: "Rose", dark: "#e8a9c0", light: "#a3597a" },
  { id: "brick", label: "Brick", dark: "#d98a7e", light: "#9c5044" },
  { id: "tan", label: "Tan", dark: "#d9b08c", light: "#8f6840" },
  { id: "gray", label: "Gray", dark: "#b9bec6", light: "#5f6670" },
] as const;

/** X is red and Z is yellow. Kept in one place so they can become settings later. */
export const X_COLOR = { dark: "#ff4d4d", light: "#cc2222" };
export const Z_COLOR = { dark: "#f2c744", light: "#947000" };

/** Marks the times at which two simulations differ. */
export const DIFFERENCE_COLOR = { dark: "#ff7ac6", light: "#c4297f" };

export const MARKER_COLORS = ["orange", "pink", "cyan", "purple", "yellow", "blue", "red", "green"];

/** Stored colors are palette names, which adapt to the background, or exact #rrggbb values, which do not. */
export function resolveColor(color: string, light: boolean): string {
  const p = PALETTE.find((c) => c.id === color);
  return p ? (light ? p.light : p.dark) : color;
}
