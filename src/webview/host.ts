import type { WebviewMessage } from "../protocol";

declare function acquireVsCodeApi(): { postMessage(m: WebviewMessage): void };
const api = acquireVsCodeApi();
export const post = (m: WebviewMessage) => api.postMessage(m);
