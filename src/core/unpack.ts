/** Decompression for FST files: zlib, gzip, LZ4 blocks and FastLZ. The unpacked size is always known up front. */
const damaged = () => new Error("Some compressed data in this file is damaged.");

/** Room for the result. No method shrinks data more than 1032 times, so a larger size is damage, not a reason to use up the memory. */
function room(packed: number, size: number): Uint8Array {
  if (!(size <= packed * 1032 + 1024)) throw damaged();
  return new Uint8Array(size);
}

/** Canonical Huffman codes as a flat table: the next `bits` input bits give symbol << 4 | code length. */
function codes(lengths: Uint8Array): { table: Uint16Array; bits: number } {
  const bits = Math.max(1, lengths.reduce((a, b) => Math.max(a, b), 0));
  const table = new Uint16Array(1 << bits);
  let code = 0;
  for (let len = 1; len <= bits; len++, code <<= 1)
    for (let symbol = 0; symbol < lengths.length; symbol++) {
      if (lengths[symbol] !== len) continue;
      let reversed = 0;
      for (let i = 0; i < len; i++) reversed |= ((code >> i) & 1) << (len - 1 - i);
      for (let i = reversed; i < table.length; i += 1 << len) table[i] = (symbol << 4) | len;
      code++;
    }
  return { table, bits };
}
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const FIXED = codes(Uint8Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
const FIXED_DISTANCE = codes(new Uint8Array(30).fill(5));

function inflate(src: Uint8Array, pos: number, size: number): Uint8Array {
  const out = room(src.length, size);
  let op = 0;
  let hold = 0;
  let held = 0;
  const need = (n: number) => {
    while (held < n) {
      // Codes near the end may look a few bits past it, so zeros follow the data.
      if (pos > src.length + 4) throw damaged();
      hold |= (src[pos++] ?? 0) << held;
      held += 8;
    }
  };
  const take = (n: number): number => {
    need(n);
    const v = hold & ((1 << n) - 1);
    hold >>>= n;
    held -= n;
    return v;
  };
  const symbol = (c: { table: Uint16Array; bits: number }): number => {
    need(c.bits);
    const entry = c.table[hold & ((1 << c.bits) - 1)];
    if (!entry) throw damaged();
    hold >>>= entry & 15;
    held -= entry & 15;
    return entry >> 4;
  };
  for (let last = 0; !last; ) {
    last = take(1);
    const type = take(2);
    if (type === 3) throw damaged();
    if (type === 0) {
      take(held & 7);
      const n = take(16);
      take(16);
      pos -= held >> 3;
      hold = held = 0;
      if (pos + n > src.length || op + n > size) throw damaged();
      out.set(src.subarray(pos, pos + n), op);
      pos += n;
      op += n;
      continue;
    }
    let literals = FIXED;
    let distances = FIXED_DISTANCE;
    if (type === 2) {
      const nLiterals = take(5) + 257;
      const nDistances = take(5) + 1;
      const nCodes = take(4) + 4;
      const lengths = new Uint8Array(19);
      for (let i = 0; i < nCodes; i++) lengths[ORDER[i]] = take(3);
      const c = codes(lengths);
      const all = new Uint8Array(nLiterals + nDistances);
      for (let i = 0; i < all.length; ) {
        const s = symbol(c);
        if (s < 16) all[i++] = s;
        else {
          const value = s === 16 ? all[i - 1] : 0;
          const n = s === 16 ? 3 + take(2) : s === 17 ? 3 + take(3) : 11 + take(7);
          all.fill(value, i, i + n);
          i += n;
        }
      }
      literals = codes(all.subarray(0, nLiterals));
      distances = codes(all.subarray(nLiterals));
    }
    for (;;) {
      const s = symbol(literals);
      if (s < 256) {
        if (op >= size) throw damaged();
        out[op++] = s;
      } else if (s === 256) break;
      else {
        if (s > 285) throw damaged();
        const n = LENGTH_BASE[s - 257] + take(LENGTH_EXTRA[s - 257]);
        const d = symbol(distances);
        const distance = DISTANCE_BASE[d] + take(DISTANCE_EXTRA[d]);
        if (!(distance <= op) || op + n > size) throw damaged();
        for (let i = 0; i < n; i++, op++) out[op] = out[op - distance];
      }
    }
  }
  if (op !== size) throw damaged();
  return out;
}

export function unzlib(src: Uint8Array, size: number): Uint8Array {
  if ((src[0] & 15) !== 8 || src[1] & 32) throw damaged();
  return inflate(src, 2, size);
}

export function gunzip(src: Uint8Array, size: number): Uint8Array {
  if (src[0] !== 0x1f || src[1] !== 0x8b) throw damaged();
  const flags = src[3];
  let pos = 10;
  if (flags & 4) pos += 2 + src[pos] + src[pos + 1] * 256;
  for (const f of [8, 16]) if (flags & f) while (src[pos++]);
  if (flags & 2) pos += 2;
  return inflate(src, pos, size);
}

export function unlz4(src: Uint8Array, size: number): Uint8Array {
  const out = room(src.length, size);
  let op = 0;
  let ip = 0;
  const length = (n: number): number => {
    if (n === 15) for (let b = 255; b === 255; n += b) {
      if (ip >= src.length) throw damaged();
      b = src[ip++];
    }
    return n;
  };
  while (ip < src.length) {
    const token = src[ip++];
    const literals = length(token >> 4);
    if (ip + literals > src.length || op + literals > size) throw damaged();
    for (let i = 0; i < literals; i++) out[op++] = src[ip++];
    if (ip >= src.length) break;
    const distance = src[ip] | (src[ip + 1] << 8);
    ip += 2;
    const n = length(token & 15) + 4;
    if (!distance || distance > op || op + n > size) throw damaged();
    for (let i = 0; i < n; i++, op++) out[op] = out[op - distance];
  }
  if (op !== size) throw damaged();
  return out;
}

export function unfastlz(src: Uint8Array, size: number): Uint8Array {
  const out = room(src.length, size);
  const level = src[0] >> 5;
  if (level > 1) throw damaged();
  let op = 0;
  let ip = 1;
  let control = src[0] & 31;
  for (;;) {
    if (control >= 32) {
      let n = (control >> 5) + 2;
      let distance = ((control & 31) << 8) + 1;
      if (n === 9) {
        let b;
        do n += b = src[ip++];
        while (level && b === 255);
      }
      const low = src[ip++];
      distance += low;
      // The largest distance means the real one follows in the next two bytes.
      if (level && low === 255 && control % 32 === 31) {
        distance = 8192 + src[ip] * 256 + src[ip + 1];
        ip += 2;
      }
      if (!(distance <= op) || !(op + n <= size)) throw damaged();
      for (let i = 0; i < n; i++, op++) out[op] = out[op - distance];
    } else {
      const n = control + 1;
      if (ip + n > src.length || op + n > size) throw damaged();
      for (let i = 0; i < n; i++) out[op++] = src[ip++];
    }
    if (ip >= src.length) break;
    control = src[ip++];
  }
  if (op !== size) throw damaged();
  return out;
}
