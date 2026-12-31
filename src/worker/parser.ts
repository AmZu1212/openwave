import { readWaves } from "../core/read";

const post = (message: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(message, transfer);

self.onmessage = (event: MessageEvent<Uint8Array>) => {
  try {
    const d = readWaves(event.data, (fraction) => post({ type: "progress", fraction }));
    post({ type: "done", data: d }, [d.kind, d.width, d.stride, d.first, d.valueFirst, d.times, d.values, d.unknown].map((a) => a.buffer as ArrayBuffer));
  } catch (error) {
    post({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
