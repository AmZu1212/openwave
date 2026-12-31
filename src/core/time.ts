/** Exact time formatting and parsing. Ticks are whole numbers, and decimals are produced with integer math. */
export interface Tick {
  tickMagnitude: number;
  tickExponent: number;
}

export const TIME_UNITS = [
  { name: "s", exponent: 0 },
  { name: "ms", exponent: -3 },
  { name: "µs", exponent: -6 },
  { name: "ns", exponent: -9 },
  { name: "ps", exponent: -12 },
  { name: "fs", exponent: -15 },
];

const fs = (ticks: number, t: Tick) => BigInt(Math.round(ticks)) * BigInt(t.tickMagnitude) * 10n ** BigInt(15 + t.tickExponent);

/** The largest unit in which the time is at least 1. */
export function unitFor(ticks: number, t: Tick): string {
  const v = fs(Math.abs(ticks), t);
  if (v === 0n) return TIME_UNITS.find((u) => u.exponent <= t.tickExponent)!.name;
  return (TIME_UNITS.find((u) => v >= 10n ** BigInt(15 + u.exponent)) ?? TIME_UNITS[5]).name;
}

export function formatNumber(ticks: number, t: Tick, unit: string): string {
  const v = fs(ticks, t);
  const digits = 15 + TIME_UNITS.find((u) => u.name === unit)!.exponent;
  const scale = 10n ** BigInt(digits);
  const abs = v < 0n ? -v : v;
  const fraction = digits ? (abs % scale).toString().padStart(digits, "0").replace(/0+$/, "") : "";
  return `${v < 0n ? "-" : ""}${abs / scale}${fraction && "."}${fraction}`;
}

export function formatTime(ticks: number, t: Tick, unit = unitFor(ticks, t)): string {
  return `${formatNumber(ticks, t, unit)} ${unit}`;
}

/** Reads "120 ns", "1.5us" or a bare number in `defaultUnit`. Returns ticks, rounded to the nearest one. */
export function parseTime(input: string, t: Tick, defaultUnit: string): number | null {
  const m = /^\s*(\d*)(?:\.(\d*))?\s*([munpfµμ]?s)?\s*$/i.exec(input);
  if (!m || !(m[1] || m[2])) return null;
  const name = m[3] ? m[3].toLowerCase().replace(/^[uμ]/, "µ") : defaultUnit;
  const unit = TIME_UNITS.find((u) => u.name === name);
  if (!unit) return null;
  const fraction = (m[2] ?? "").slice(0, 30);
  const numerator = BigInt((m[1] || "0") + fraction) * 10n ** BigInt(15 + unit.exponent);
  const denominator = 10n ** BigInt(fraction.length) * fs(1, t);
  const ticks = Number((2n * numerator + denominator) / (2n * denominator));
  return Number.isSafeInteger(ticks) ? ticks : null;
}

/** A 1-2-5 step of at least `minimum` ticks. */
export function niceStep(minimum: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(1, minimum)));
  for (const f of [1, 2, 5, 10]) if (f * power >= minimum) return Math.max(1, Math.round(f * power));
  return Math.max(1, Math.round(10 * power));
}
