import { bitOf, Kind, realOf, valueOffset, type WaveData } from "./model";

export const FORMATS = [
  { id: "hex", label: "Hexadecimal" },
  { id: "bin", label: "Binary" },
  { id: "oct", label: "Octal" },
  { id: "unsigned", label: "Unsigned Decimal" },
  { id: "signed", label: "Signed Decimal" },
  { id: "ascii", label: "ASCII" },
  { id: "float", label: "Floating Point" },
] as const;
export type Format = (typeof FORMATS)[number]["id"];

/** The bits of a sample, most significant first, as 0 1 x z. */
export function bitsText(d: WaveData, sig: number, sample: number): string {
  let out = "";
  for (let i = d.width[sig] - 1; i >= 0; i--) out += "01zx"[bitOf(d, sig, sample, i)];
  return out;
}

/** Digits holding only some unknown bits are capitals, as in Verilog's %h: x is all unknown, X is partly. */
function digits(bits: string, size: number): string {
  const padded = bits.padStart(Math.ceil(bits.length / size) * size, bits[0] === "x" || bits[0] === "z" ? bits[0] : "0");
  let out = "";
  for (let i = 0; i < padded.length; i += size) {
    const g = padded.slice(i, i + size);
    if (/^[01]+$/.test(g)) out += parseInt(g, 2).toString(1 << size).toUpperCase();
    else out += /^x+$/.test(g) ? "x" : /^z+$/.test(g) ? "z" : g.includes("x") ? "X" : "Z";
  }
  return out;
}

function float(bits: string): string | null {
  const size = bits.length;
  if (size !== 16 && size !== 32 && size !== 64) return null;
  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, BigInt("0b" + bits) << BigInt(64 - size));
  if (size === 64) return String(view.getFloat64(0));
  if (size === 32) return String(+view.getFloat32(0).toPrecision(7));
  const h = view.getUint16(0);
  const sign = h >> 15 ? -1 : 1;
  const exp = (h >> 10) & 31;
  const frac = h & 1023;
  const v = exp === 31 ? (frac ? NaN : Infinity) : exp ? 2 ** (exp - 15) * (1 + frac / 1024) : 2 ** -14 * (frac / 1024);
  return String(+(sign * v).toPrecision(5));
}

export function formatBits(bits: string, format: Format): string {
  if (/^x+$/.test(bits)) return "x";
  if (/^z+$/.test(bits)) return "z";
  if (format === "bin") return `0b${bits}`;
  if (format === "hex") return `0x${digits(bits, 4)}`;
  if (format === "oct") return `0o${digits(bits, 3)}`;
  // The remaining formats need every bit. Fall back to hex, which can still show which digits are known.
  if (/[xz]/.test(bits)) return `0x${digits(bits, 4)}`;
  if (format === "float") return float(bits) ?? `0x${digits(bits, 4)}`;
  if (format === "ascii") {
    const hex = bits.padStart(Math.ceil(bits.length / 8) * 8, "0");
    let out = "";
    for (let i = 0; i < hex.length; i += 8) {
      const c = parseInt(hex.slice(i, i + 8), 2);
      if (c === 0 && !out) continue;
      out += c >= 32 && c < 127 ? String.fromCharCode(c) : "·";
    }
    return `"${out}"`;
  }
  const v = BigInt("0b" + bits);
  return String(format === "signed" ? BigInt.asIntN(bits.length, v) : v);
}

/** Text of a sample. `bit` selects a single bit of a bus. Names map a value's bits to a label. */
export function valueText(d: WaveData, sig: number, sample: number, format: Format, bit?: number, names?: Record<string, string>): string {
  if (sample < d.first[sig]) return "–";
  if (bit !== undefined) return "01zx"[bitOf(d, sig, sample, bit)];
  switch (d.kind[sig]) {
    case Kind.Real:
      return String(+realOf(d, sig, sample).toPrecision(10));
    case Kind.Text:
      return d.strings[d.values[valueOffset(d, sig, sample)]];
    case Kind.Event:
      return "";
    case Kind.Bit: {
      const c = "01zx"[bitOf(d, sig, sample, 0)];
      return names?.[c] ?? c;
    }
  }
  const bits = bitsText(d, sig, sample);
  return names?.[bits] ?? formatBits(bits, format);
}

/** Turns typed text (0x1F, 0b01, 31) into the bits of a value, for naming values by hand. */
export function parseValue(input: string, width: number): string | null {
  const t = input.trim().replace(/_/g, "");
  if (!/^(0x[\da-f]+|0b[01]+|0o[0-7]+|\d+)$/i.test(t)) return null;
  const bits = BigInt(t).toString(2);
  return bits.length > width ? null : bits.padStart(width, "0");
}
