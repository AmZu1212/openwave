import { readFileSync } from "node:fs";
import { deflateSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { levelsOf, rangeOf } from "../src/core/analog";
import { alignTimes, differences } from "../src/core/compare";
import { bitsText, formatBits, parseValue, valueText } from "../src/core/format";
import { parseGtkw, waveformPaths } from "../src/core/gtkw";
import { hasFloating, hasUnknown, isConstant, sampleAt, varPath, type WaveData } from "../src/core/model";
import { suggestNames } from "../src/core/states";
import { formatTime, niceStep, parseTime } from "../src/core/time";
import { readWaves } from "../src/core/read";
import { gunzip, unzlib } from "../src/core/unpack";
import { parseVcd } from "../src/core/vcd";

const parse = (t: string) => parseVcd(new TextEncoder().encode(t));
const header = (vars: string, ts = "$timescale\r\n\t100ps\r\n$end") => `${ts}\n$scope module tb $end\n${vars}\n$upscope $end\n$enddefinitions $end\n`;
const history = (d: WaveData, v = 0) => {
  const s = d.vars[v].sig;
  return Array.from({ length: d.first[s + 1] - d.first[s] }, (_, i) => [d.times[d.first[s] + i], valueText(d, s, d.first[s] + i, "bin")]);
};

describe("VCD parser", () => {
  it("reads a timescale split over several lines, as Icarus writes it", () => {
    const d = parse(header("$var wire 1 ! a $end") + "#0\n0!\n#6695\n1!\n");
    expect(formatTime(d.end, d)).toBe("669.5 ns");
  });
  it("extends short values: x and z repeat, 0 and 1 are zero-filled", () => {
    const d = parse(header("$var reg 8 ! a [7:0] $end") + "#0\nbx !\n#1\nb1 !\n#2\nbz01 !\n#3\nbx000 !\n");
    expect(history(d).map((h) => h[1])).toEqual(["x", "0b00000001", "0bzzzzzz01", "0bxxxxx000"]);
  });
  it("keeps the settled value at an instant and drops repeats", () => {
    const d = parse(header("$var wire 1 ! a $end") + "#0\n0!\n#5\n1!\n0!\n#6\n0!\n#7\n1!\n");
    expect(history(d)).toEqual([[0, "0"], [7, "1"]]);
  });
  it("reads reals declared 1 bit wide, strings and events", () => {
    const d = parse(header("$var real 1 ! r $end\n$var string 1 \" s $end\n$var event 1 # e $end") + "#0\nr1.5 !\nshello \"\n#5\nr-2.25e3 !\n1#\n#6\n1#\n");
    expect(history(d)).toEqual([[0, "1.5"], [5, "-2250"]]);
    expect(history(d, 1)).toEqual([[0, "hello"]]);
    expect(history(d, 2).length).toBe(2);
    expect(d.warnings).toEqual([]);
  });
  it("shares storage between aliases, and handles long ids, arrays and wide buses", () => {
    const d = parse(header("$var wire 40 abcdefghij a [39:0] $end\n$var wire 40 abcdefghij b [39:0] $end\n$var reg 8 ~~~~ mem[3] [7:0] $end\n$var reg 1 !! q [3] $end") + "#0\nb1000000000000000000000000000000000000001 abcdefghij\nb101 ~~~~\n1!!\n");
    expect(d.vars[0].sig).toBe(d.vars[1].sig);
    expect(varPath(d, 2)).toBe("tb.mem[3]");
    expect(d.vars[2].msb).toBe(7);
    expect(d.vars[3].name).toBe("q[3]");
    expect(valueText(d, 0, d.first[0], "hex")).toBe("0x8000000001");
  });
  it("finds Z anywhere in a value, and does not take X for Z", () => {
    const d = parse(header("$var wire 40 ! a [39:0] $end\n$var wire 1 # b $end") + "#0\nb1 !\nz#\n#1\nbz000000000000000000000000000000000000001 !\nx#\n#2\nb0z !\n1#\n#3\nb0x !\n");
    const flags = (v: number) => history(d, v).map((_, i) => hasFloating(d, d.vars[v].sig, d.first[d.vars[v].sig] + i));
    expect(flags(0)).toEqual([false, true, true, false]);
    expect(flags(1)).toEqual([true, false, false]);
  });
  it("tracks unknowns and finds samples", () => {
    const d = parse(header("$var reg 4 ! a $end") + "#0\nb0 !\n#1\nb0x00 !\n#2\nb1 !\n");
    expect([hasUnknown(d, 0, 0, 0), hasUnknown(d, 0, 0, 2), hasUnknown(d, 0, 2, 2)]).toEqual([false, true, false]);
    expect([sampleAt(d, 0, -1), sampleAt(d, 0, 1), sampleAt(d, 0, 99)]).toEqual([-1, 1, 2]);
  });
  it("survives truncated and broken files", () => {
    expect(parse(header("$var wire 1 ! a $end") + "#0\n0!\n#10\n1!\n#5\n0!\nb10").end).toBe(10);
    expect(() => parse("hello world")).toThrow(/enddefinitions/);
    expect(parse(header("$var wire 1 ! a $end")).end).toBe(0);
  });
});

describe("formats", () => {
  it("shows which digits are unknown", () => {
    expect(formatBits("10100x01", "hex")).toBe("0xAX");
    expect(formatBits("1010xxxx", "hex")).toBe("0xAx");
    expect(formatBits("zzzz0001", "hex")).toBe("0xz1");
    expect(formatBits("xxxxxxxx", "signed")).toBe("x");
    expect(formatBits("1010000x", "unsigned")).toBe("0xAX");
  });
  it("formats numbers", () => {
    expect(formatBits("11110110", "signed")).toBe("-10");
    expect(formatBits("11110110", "unsigned")).toBe("246");
    expect(formatBits("111", "oct")).toBe("0o7");
    expect(formatBits("0100100001101001", "ascii")).toBe('"Hi"');
    expect(formatBits("00111111110000000000000000000000", "float")).toBe("1.5");
    expect(formatBits("1".repeat(64), "unsigned")).toBe("18446744073709551615");
    expect(parseValue("0x1F", 8)).toBe("00011111");
    expect(parseValue("300", 8)).toBeNull();
  });
});

describe("time", () => {
  const t = { tickMagnitude: 100, tickExponent: -12 };
  it("is exact", () => {
    expect(formatTime(8291975, t)).toBe("829.1975 µs");
    expect(formatTime(-15, t)).toBe("-1.5 ns");
    expect(formatTime(0, t)).toBe("0 ps");
    expect(formatTime(Number.MAX_SAFE_INTEGER, { tickMagnitude: 1, tickExponent: -15 })).toBe("9.007199254740991 s");
  });
  it("parses typed times", () => {
    expect(parseTime("669.5 ns", t, "ns")).toBe(6695);
    expect(parseTime("1.5us", t, "ns")).toBe(15000);
    expect(parseTime("20", t, "ns")).toBe(200);
    expect(parseTime("0.06ns", t, "ns")).toBe(1);
    expect(parseTime("abc", t, "ns")).toBeNull();
    expect(parseTime("", t, "ns")).toBeNull();
  });
  it("picks ruler steps", () => {
    expect([0.2, 1, 3, 7, 11, 480].map(niceStep)).toEqual([1, 1, 5, 10, 20, 500]);
  });
});

describe("state names", () => {
  const d = parse(
    header(["$var parameter 32 a STATE_IDLE $end", "$var parameter 32 b STATE_BUSY $end", "$var parameter 32 c WIDTH_A $end", "$var parameter 32 d WIDTH_B $end", "$var reg 2 e state $end", "$var reg 2 f count $end"].join("\n")) +
      "#0\nb0 a\nb10 b\nb1 c\nb10 d\nb0 e\nb0 f\n#5\nb10 e\n",
  );
  const constants = new Map<number, number[]>();
  d.vars.forEach((v, i) => isConstant(v) && constants.set(v.scope, [...(constants.get(v.scope) ?? []), i]));
  it("suggests matching constants only", () => {
    const [s, ...rest] = suggestNames(d, 4, constants);
    expect(rest).toEqual([]);
    expect(s.names).toEqual({ "00": "IDLE", "10": "BUSY" });
    expect(suggestNames(d, 5, constants)).toEqual([]);
    const sig = d.vars[4].sig;
    expect(valueText(d, sig, sampleAt(d, sig, 5), "hex", undefined, s.names)).toBe("BUSY");
    expect(bitsText(d, sig, d.first[sig])).toBe("00");
  });
  it("uses names without a prefix only when they cover every value", () => {
    const names = (values: string, signal = "state", more = "") => {
      const w = parse(header(`$var parameter 2 a IDLE $end\n$var parameter 2 b LOAD $end\n$var parameter 32 c WIDTH $end\n${more}\n$var reg 2 e ${signal} $end`) + `#0\nb0 a\nb1 b\nb10 c\nb1 f\nbx e\n${values}`);
      const map = new Map([[1, w.vars.flatMap((v, i) => (isConstant(v) ? [i] : []))]]);
      return suggestNames(w, w.vars.length - 1, map)[0]?.names;
    };
    expect(names("#1\nb0 e\n#2\nb1 e\n")).toEqual({ "00": "IDLE", "01": "LOAD" });
    expect(names("#1\nb0 e\n#2\nb11 e\n"), "3 has no name").toBeUndefined();
    expect(names("#1\nb0 e\n", "count"), "not a state").toBeUndefined();
    expect(names("#1\nb0 e\n", "state", "$var parameter 2 f OTHER $end"), "two names for 1").toBeUndefined();
  });
});

describe("FST reader", () => {
  const file = (name: string) => new Uint8Array(readFileSync(new URL(`./files/${name}`, import.meta.url)));
  const all = (d: WaveData) => Object.fromEntries(d.vars.map((v, i) => [varPath(d, i), { width: v.width, msb: v.msb, lsb: v.lsb, changes: history(d, i) }]));
  // GTKWave's fst2vcd wrote the .vcd files. The .fst files hold wide buses, texts, reals, aliases and several blocks.
  for (const name of ["lz4", "fastlz", "zlib", "vhdl-gzip"])
    it(`reads ${name}.fst the same as GTKWave does`, () => {
      const [a, b] = [readWaves(file(`${name}.fst`)), readWaves(file(`${name}.vcd`))];
      expect([a.tickMagnitude, a.tickExponent, a.begin, a.end]).toEqual([b.tickMagnitude, b.tickExponent, b.begin, b.end]);
      expect(all(a)).toEqual(all(b));
      expect(a.warnings).toEqual([]);
    });
  it("takes state names from the file", () => {
    const d = readWaves(file("lz4.fst"));
    const v = d.vars.findIndex((x) => x.name === "state");
    expect(suggestNames(d, v, new Map())).toEqual([{ prefix: "", names: { "00": "IDLE", "01": "LOAD", "10": "SEND", "11": "DONE" } }]);
    expect(d.vars.find((x) => x.name === "plain")!.names).toBeUndefined();
  });
  it("explains a file the simulator has not closed yet, and never trusts damaged sizes", () => {
    const whole = file("lz4.fst");
    expect(() => readWaves(whole.slice(0, 5000))).toThrow(/has no signal names yet/);
    expect(() => unzlib(new Uint8Array(deflateSync("hello")), 2 ** 40)).toThrow(/damaged/);
  });
  it("unpacks stored, fixed and dynamic deflate blocks", () => {
    const data = Uint8Array.from({ length: 200000 }, (_, i) => (i % 7 ? (i * i) >> 5 : i >> 9) & (i < 90000 ? 15 : 255));
    for (const level of [0, 1, 6, 9]) expect(Buffer.compare(unzlib(new Uint8Array(deflateSync(data, { level })), data.length), data)).toBe(0);
    for (const text of ["", "a", "aaaaaaaaaaaaaaaaaaaaaaaaab"]) expect(new TextDecoder().decode(gunzip(new Uint8Array(gzipSync(text)), text.length))).toBe(text);
  });
});

describe("analog levels", () => {
  const levels = (width: number, values: string[], reading: "unsigned" | "signed" | "float") => {
    const d = parse(header(`$var reg ${width} ! a [${width - 1}:0] $end`) + values.map((v, i) => `#${i}\nb${v} !\n`).join(""));
    return [...levelsOf(d, 0, reading).values];
  };
  it("reads unsigned, signed and floating point values", () => {
    expect(levels(8, ["0", "1111111", "10000000", "11111111"], "unsigned")).toEqual([0, 127, 128, 255]);
    expect(levels(8, ["0", "1111111", "10000000", "11111111"], "signed")).toEqual([0, 127, -128, -1]);
    expect(levels(32, ["1".repeat(32), "1" + "0".repeat(31)], "signed")).toEqual([-1, -(2 ** 31)]);
    expect(levels(40, ["1".repeat(40), "1" + "0".repeat(39)], "signed")).toEqual([-1, -(2 ** 39)]);
    expect(levels(100, ["1".repeat(99) + "0"], "signed")).toEqual([-2]);
    expect(levels(32, ["11000000001000000000000000000000"], "float")).toEqual([-2.5]);
    expect(levels(16, ["0011110000000000", "1100000100000000"], "float")).toEqual([1, -2.5]);
    expect(levels(64, ["1000000000010100000000000000000000000000000000000000000000000000".replace("1000000000010100", "1100000000000100")], "float")).toEqual([-2.5]);
  });
  it("leaves out values with unknown bits", () => {
    expect(levels(4, ["1", "x", "1z1", "11"], "unsigned")).toEqual([1, NaN, NaN, 3]);
  });
  it("finds the range of any stretch, also across blocks", () => {
    const d = parse(header("$var integer 32 ! a $end") + Array.from({ length: 500 }, (_, i) => `#${i}\nb${(i % 97 === 0 ? 0 : ((i * 7919) % 1000) + 1).toString(2)} !\n`).join(""));
    const l = levelsOf(d, 0, "unsigned");
    for (const [a, b] of [[0, 499], [1, 63], [64, 127], [10, 400], [77, 77], [63, 64]]) {
      const part = [...l.values.slice(a, b + 1)];
      expect(rangeOf(l, a, b)).toEqual([Math.min(...part), Math.max(...part)]);
    }
  });
});

describe("GHW files", () => {
  const read = (name: string) => readWaves(new Uint8Array(readFileSync(new URL(name, import.meta.url))));
  const at = (d: WaveData, path: string, time: number) => {
    const v = d.vars.findIndex((_, i) => varPath(d, i) === path);
    expect(v, path).toBeGreaterThanOrEqual(0);
    const { sig, names, look } = d.vars[v];
    return valueText(d, sig, sampleAt(d, sig, time), look === "signed" ? "signed" : "bin", undefined, names);
  };
  const ns = 1e6;
  it("reads a small VHDL design", () => {
    const d = read("../test-files/uart_vhdl.ghw");
    expect([d.tickExponent, d.end, d.warnings]).toEqual([-15, 800 * ns, []]);
    expect([0, 25, 35, 50, 115, 125].map((t) => at(d, "uart_vhdl.dut.state", t * ns))).toEqual(["idle", "start_bit", "send", "send", "stop_bit", "idle"]);
    expect(at(d, "uart_vhdl.packet.level", 0)).toBe("-3");
    expect(at(d, "uart_vhdl.word", 0)).toBe("hello");
    expect(at(d, "uart_vhdl.word", 400 * ns)).toBe("world");
    expect(at(d, "uart_vhdl.gap", 200 * ns)).toBe("125 ns");
    expect(at(d, "uart_vhdl.sent[0]", 200 * ns)).toBe("0b01000001");
    // A port and the signal wired to it are stored once.
    const sigs = d.vars.flatMap((v, i) => (/^uart_vhdl\.(dut\.)?clk$/.test(varPath(d, i)) ? [v.sig] : []));
    expect(sigs.length).toBe(2);
    expect(sigs[0]).toBe(sigs[1]);
  });
  it("reads every kind of VHDL type", () => {
    const d = read("files/types.ghw");
    const t = 3 * ns; // The second pass of the loop, whose counter is 1.
    expect(at(d, "hard.v", 0)).toBe("3 mv");
    expect(at(d, "hard.v", t)).toBe("-99 uv");
    expect(at(d, "hard.n[5]", 0)).toBe("2147483647");
    expect(at(d, "hard.sg", 0)).toBe("-128");
    expect(at(d, "hard.o.i[2].e", t)).toBe("green");
    expect(at(d, "hard.o.t", t)).toBe("3 ns");
    expect(at(d, "hard.g[1,1]", t)).toBe("0b001");
    expect(at(d, "hard.gen(2).u.d", t)).toBe("0b000");
    expect(at(d, "hard.blk.bb", 1)).toBe("0");
    expect(at(d, "hard.blk.bb", 2)).toBe("1");
    expect(at(d, "pk.global", 0)).toBe("0bxx01");
    expect(at(d, "pk.global", t)).toBe("0b10zx");
    expect(d.vars.some((v) => v.name === "empty")).toBe(false);
  });
  it("shows what a stopped simulation wrote", () => {
    const whole = new Uint8Array(readFileSync(new URL("files/types.ghw", import.meta.url)));
    const d = readWaves(whole.slice(0, 20000));
    expect(d.warnings[0]).toMatch(/ends early/);
    expect(d.end).toBeGreaterThan(50 * ns);
    expect(at(d, "hard.o.t", 30 * ns)).toBe("30 ns");
    expect(() => readWaves(whole.slice(0, 1000))).toThrow(/ends too early/);
  });
});

describe("GTKWave layouts", () => {
  it("knows where the waveform can be", () => {
    const at = (path: string) => waveformPaths(`[*]\r\n[dumpfile] "${path}"\r\n[timestart] 0\r\n`, "my.view.gtkw");
    expect(at("fsm.vcd")).toEqual(["fsm.vcd", "my.view.vcd", "my.view.fst", "my.view.ghw"]);
    expect(at("/home/me/sim/a.fst")).toEqual(["/home/me/sim/a.fst", "a.fst", "my.view.vcd", "my.view.fst", "my.view.ghw"]);
    expect(at("C:\\sim\\a.vcd").slice(0, 2)).toEqual(["C:\\sim\\a.vcd", "a.vcd"]);
    expect(at("\\\\server\\share\\a.vcd")[0]).toBe("a.vcd");
    expect(at("//server/share/a.vcd")[0]).toBe("a.vcd");
    expect(at("(null)")).toEqual(["my.view.vcd", "my.view.fst", "my.view.ghw"]);
    expect(waveformPaths("@28\ntop.clk\n", "x.gtkw")).toEqual(["x.vcd", "x.fst", "x.ghw"]);
  });
  const text = readFileSync(new URL("../test-files/fsm.gtkw", import.meta.url), "utf8");
  it("reads signals, groups, colors, formats, markers and the cursor", () => {
    const g = parseGtkw(text);
    expect(g.items.map((i) => ("paths" in i ? i.paths.join() : `${i.name}(${i.signals.map((s) => s.paths.join())})${i.collapsed ? " closed" : ""}`))).toEqual([
      "fsm.clk", "Control(fsm.u_ctrl.state[1:0],fsm.start)", "Data(fsm.u_ctrl.sent[2:0],fsm.not_here[3:0]) closed", "fsm.ready,fsm.done",
    ]);
    const [clk, control, data] = g.items as any[];
    expect(clk).toMatchObject({ color: "red", format: "bin" });
    expect(control.signals[0]).toMatchObject({ format: "bin" });
    expect(control.signals[1].color).toBeUndefined();
    expect(data.signals[0]).toMatchObject({ format: "signed", analog: "steps" });
    expect(g.markers).toEqual([{ name: "Start", time: 100000 }, { name: "C", time: 300000 }]);
    expect(g.cursor).toBe(205000);
    expect(g.altered).toBe(1);
  });
});

describe("comparing two runs", () => {
  const diff = (vars: string, a: string, b: string, ts?: string) => {
    const [x, y] = [parse(header(vars)), parse(header(vars, ts))].map((_, i) => parse(header(vars, i ? ts : undefined) + (i ? b : a)));
    alignTimes(x, y);
    return [...differences(x, 0, y, 0)];
  };
  const bit = "$var wire 1 ! a $end";
  it("finds when a signal differs, and nothing in equal runs", () => {
    expect(diff(bit, "#0\n0!\n#10\n1!\n#20\n0!\n#50\n", "#0\n0!\n#14\n1!\n#20\n0!\n#50\n")).toEqual([10, 14]);
    expect(diff(bit, "#0\n0!\n#10\n1!\n#50\n", "#0\n0!\n#10\n1!\n#50\n")).toEqual([]);
    expect(diff(bit, "#0\n0!\n#50\n1!\n", "#0\n0!\n#50\n0!\n")).toEqual([50, 50]);
    expect(diff(bit, "#0\nx!\n#50\n", "#0\nz!\n#50\n")).toEqual([0, 50]);
    expect(diff(bit, "#0\n0!\n#50\n", "#0\n0!\n#20\n")).toEqual([]);
  });
  it("handles other time units, reals, text and events", () => {
    expect(diff(bit, "#0\n0!\n#10\n1!\n#50\n", "#0\n0!\n#1000\n1!\n#5000\n", "$timescale 1ps $end")).toEqual([]);
    expect(diff(bit, "#0\n0!\n#10\n1!\n#50\n", "#0\n0!\n#1200\n1!\n#5000\n", "$timescale 1ps $end")).toEqual([10, 12]);
    expect(diff("$var real 64 ! a $end", "#0\nr0.1 !\n#5\nr2 !\n#9\n", "#0\nr0.10000000000000002 !\n#5\nr3 !\n#9\n")).toEqual([5, 9]);
    expect(diff("$var string 1 ! a $end", "#0\nsaa !\n#5\nsb !\n#9\n", "#0\nsaa !\n#5\nsc !\n#7\nsb !\n#9\n")).toEqual([5, 7]);
    expect(diff("$var event 1 ! a $end", "#1\n1!\n#5\n1!\n#9\n", "#1\n1!\n#6\n1!\n#9\n")).toEqual([5, 5, 6, 6]);
  });
  it("agrees with checking every instant, on random buses", () => {
    let seed = 3;
    const rnd = (n: number) => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % n;
    for (let round = 0; round < 60; round++) {
      const vars = `$var reg ${round % 2 ? 3 : 40} ! a $end`;
      const run = () => "#0\nb0 !\n" + Array.from({ length: 60 }, (_, t) => (rnd(3) ? "" : `#${t + 1}\nb${rnd(3).toString(2)} !\n`)).join("") + "#61\n";
      const [a, b] = [parse(header(vars) + run()), parse(header(vars) + run())];
      const spans = differences(a, 0, b, 0);
      for (let t = 0; t < 61; t++) {
        const inside = spans.some((s, i) => i % 2 === 0 && t >= s && t < spans[i + 1]);
        expect(inside).toBe(bitsText(a, 0, sampleAt(a, 0, t)) !== bitsText(b, 0, sampleAt(b, 0, t)));
      }
    }
  });
});
