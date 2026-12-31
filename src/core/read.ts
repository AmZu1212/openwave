import { isFst, parseFst } from "./fst";
import { isGhw, parseGhw } from "./ghw";
import type { WaveData } from "./model";
import { parseVcd } from "./vcd";

/** Reads any supported file. The content decides the format, not the file name. */
export function readWaves(buf: Uint8Array, onProgress?: (fraction: number) => void): WaveData {
  try {
    return (isFst(buf) ? parseFst : isGhw(buf) ? parseGhw : parseVcd)(buf, onProgress);
  } catch (error) {
    // Damaged sizes and positions surface as range errors, whose own text helps nobody.
    throw error instanceof RangeError ? new Error("This file is damaged, or too large to open.") : error;
  }
}
