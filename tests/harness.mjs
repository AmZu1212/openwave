/** Opens the built webview in hidden Edge with a stand-in for VS Code, under the same content security policy. */
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "playwright-core";

const { outputFiles } = await build({ entryPoints: ["src/html.ts"], bundle: true, write: false, format: "esm" });
const { pageHtml } = await import("data:text/javascript," + encodeURIComponent(outputFiles[0].text));

const dark = { "editor-background": "#1f1f1f", "editor-foreground": "#cccccc", foreground: "#cccccc", descriptionForeground: "#9d9d9d", "panel-border": "#2b2b2b", "sideBar-background": "#181818", "sideBar-foreground": "#cccccc", "list-hoverBackground": "#2a2d2e", "list-activeSelectionBackground": "#04395e", "list-activeSelectionForeground": "#ffffff", "input-background": "#313131", "input-foreground": "#cccccc", "input-border": "#3c3c3c", focusBorder: "#0078d4", "menu-background": "#1f1f1f", "menu-foreground": "#cccccc", "menu-border": "#454545", "menu-selectionBackground": "#0078d4", "menu-selectionForeground": "#ffffff", "menu-separatorBackground": "#454545", "toolbar-hoverBackground": "#5a5d5e50", "button-background": "#0078d4", "button-foreground": "#ffffff", "button-secondaryBackground": "#313131", "button-secondaryForeground": "#cccccc", "editorWidget-background": "#202020", "widget-border": "#313131", "scrollbarSlider-background": "#79797966", "icon-foreground": "#cccccc", "inputOption-activeBackground": "#2489db82", "list-highlightForeground": "#2aaaff" };
const light = { ...dark, "editor-background": "#ffffff", "editor-foreground": "#3b3b3b", foreground: "#3b3b3b", descriptionForeground: "#6b6b6b", "panel-border": "#e5e5e5", "sideBar-background": "#f8f8f8", "sideBar-foreground": "#3b3b3b", "list-hoverBackground": "#f2f2f2", "list-activeSelectionBackground": "#e8e8e8", "list-activeSelectionForeground": "#000000", "input-background": "#ffffff", "input-foreground": "#3b3b3b", "input-border": "#cecece", "menu-background": "#ffffff", "menu-foreground": "#3b3b3b", "menu-border": "#cecece", "editorWidget-background": "#f8f8f8", "icon-foreground": "#3b3b3b", "list-highlightForeground": "#0066bf" };
const contrast = { ...dark, "editor-background": "#000000", "editor-foreground": "#ffffff", foreground: "#ffffff", descriptionForeground: "#ffffff", contrastBorder: "#6fc3df", "panel-border": "#6fc3df", "sideBar-background": "#000000", focusBorder: "#f38518", contrastActiveBorder: "#f38518", "menu-background": "#000000" };
const themes = { dark: [dark, "vscode-dark"], light: [light, "vscode-light"], contrast: [contrast, "vscode-high-contrast"] };
export const themeOf = (name) => ({ style: Object.entries({ ...themes[name][0], "font-family": "'Segoe UI', sans-serif", "font-size": "13px", "editor-font-family": "Consolas, monospace" }).map(([k, v]) => `--vscode-${k}: ${v}`).join(";"), cls: themes[name][1] });

const types = { js: "text/javascript", css: "text/css", ttf: "font/ttf" };
let origin = "";
const server = createServer((req, res) => {
  const path = new URL(req.url, origin).pathname;
  if (path === "/") {
    res.setHeader("content-type", "text/html");
    return res.end(pageHtml({ csp: origin, nonce: "test", script: `${origin}/webview.js`, styles: [`${origin}/codicon.css`, `${origin}/webview.css`] }));
  }
  if (!/^\/[\w.]+$/.test(path)) return res.writeHead(404).end();
  try {
    const body = readFileSync(`dist${path}`);
    res.setHeader("content-type", types[path.split(".").pop()] ?? "text/plain");
    res.end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "msedge", headless: true });

export const config = { scrollAction: "zoom", defaultFormat: "hex", rowHeight: 30, snapToEdges: true };
export async function open(file, { theme = "dark", layout, extra = {}, size = { width: 1280, height: 760 }, scale = 1 } = {}) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: scale, reducedMotion: "reduce" });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.text()) && problems.push(m.text()));
  await page.addInitScript(({ style, cls }) => {
    window.posts = [];
    window.acquireVsCodeApi = () => ({ postMessage: (m) => window.posts.push(m) });
    document.addEventListener("DOMContentLoaded", () => { document.documentElement.setAttribute("style", style); document.body.className = cls; });
  }, themeOf(theme));
  await page.goto(origin);
  await page.waitForFunction(() => window.posts.some((m) => m.type === "ready"));
  const send = (text, extra = {}) => page.evaluate(({ data, extra }) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    window.postMessage({ type: "file", name: "test.vcd", bytes, reload: false, ...extra }, "*");
  }, { data: Buffer.from(text).toString("base64"), extra: { config, layout, ...extra } });
  await send(typeof file === "string" && !file.includes("\n") ? readFileSync(file) : file, extra);
  await page.waitForSelector(".app, [role=alert]", { timeout: 20000 });
  await page.waitForTimeout(150);
  /** The layout as OpenWave last saved it. */
  const saved = async () => {
    await page.waitForTimeout(480);
    return page.evaluate(() => window.posts.findLast((m) => m.type === "layout")?.layout);
  };
  return { page, send, saved, problems, close: () => context.close() };
}
export const stop = async () => { await browser.close(); server.close(); };
