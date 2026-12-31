import * as vscode from "vscode";
import { pageHtml } from "./html";
import type { Config, HostMessage, WebviewMessage } from "./protocol";

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider("openwave.viewer", new Viewer(context), {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false,
    }),
  );
}

function readConfig(uri: vscode.Uri): Config {
  const c = vscode.workspace.getConfiguration("openwave", uri);
  return {
    scrollAction: c.get("scrollAction", "zoom"),
    defaultFormat: c.get("defaultFormat", "hex"),
    rowHeight: Math.min(80, Math.max(20, c.get("rowHeight", 30))),
    snapToEdges: c.get("snapToEdges", true),
  };
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Every open file has its own panel, worker and state, so several files can be open side by side. */
class Viewer implements vscode.CustomReadonlyEditorProvider {
  constructor(private readonly context: vscode.ExtensionContext) {}

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose() {} };
  }

  resolveCustomEditor(document: vscode.CustomDocument, panel: vscode.WebviewPanel) {
    const { uri } = document;
    const { webview } = panel;
    const name = uri.path.split("/").pop() ?? "waveform.vcd";
    const layoutKey = `layout:${uri.toString()}`;
    const dist = vscode.Uri.joinPath(this.context.extensionUri, "dist");
    const subscriptions: vscode.Disposable[] = [];
    let disposed = false;
    const post = (m: HostMessage) => !disposed && void webview.postMessage(m);

    const sendFile = async (reload: boolean) => {
      try {
        // On the desktop this is a Node Buffer, which webview messages would turn into JSON. Plain bytes stay binary.
        const bytes = new Uint8Array(await vscode.workspace.fs.readFile(uri));
        post({
          type: "file", name, bytes, reload, config: readConfig(uri),
          layout: this.context.workspaceState.get(layoutKey),
          recentColors: this.context.globalState.get("recentColors"),
        });
      } catch (error) {
        // While a simulation rewrites the file it can briefly be missing or locked. The next change event retries.
        if (!reload) post({ type: "failed", message: message(error) });
      }
    };

    webview.onDidReceiveMessage(
      async (m: WebviewMessage) => {
        switch (m.type) {
          case "ready":
            return sendFile(false);
          case "layout":
            return this.context.workspaceState.update(layoutKey, m.layout);
          case "recentColors":
            return this.context.globalState.update("recentColors", m.colors);
          case "error":
            return void vscode.window.showErrorMessage(`OpenWave: ${m.message}`);
          case "openComparison": {
            const [file] = (await vscode.window.showOpenDialog({ defaultUri: vscode.Uri.joinPath(uri, ".."), filters: { Waveforms: ["vcd", "fst"] }, title: `Compare ${name} with`, openLabel: "Compare" })) ?? [];
            if (!file) return;
            try {
              post({ type: "comparison", name: file.path.split("/").pop() ?? "", bytes: new Uint8Array(await vscode.workspace.fs.readFile(file)) });
            } catch (error) {
              void vscode.window.showErrorMessage(`OpenWave could not read the file: ${message(error)}`);
            }
            return;
          }
          case "openGtkw": {
            const [file] = (await vscode.window.showOpenDialog({ defaultUri: vscode.Uri.joinPath(uri, ".."), filters: { "GTKWave layouts": ["gtkw", "sav"] }, title: "Load GTKWave Layout", openLabel: "Load" })) ?? [];
            if (!file) return;
            try {
              post({ type: "gtkw", name: file.path.split("/").pop() ?? "", text: new TextDecoder().decode(await vscode.workspace.fs.readFile(file)) });
            } catch (error) {
              void vscode.window.showErrorMessage(`OpenWave could not read the layout: ${message(error)}`);
            }
            return;
          }
          case "export": {
            const target = await vscode.window.showSaveDialog({
              defaultUri: uri.with({ path: uri.path.replace(/\.[^./]*$/, "") + `.${m.extension}` }),
              filters: { [m.extension.toUpperCase()]: [m.extension] },
            });
            if (!target) return;
            try {
              await vscode.workspace.fs.writeFile(target, m.bytes);
              post({ type: "saved", name: target.path.split("/").pop() ?? "" });
            } catch (error) {
              void vscode.window.showErrorMessage(`OpenWave could not save the image: ${message(error)}`);
            }
          }
        }
      },
      undefined,
      subscriptions,
    );

    // Simulators write in many small steps, so wait for a quiet moment before reading.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changed = () => {
      if (!vscode.workspace.getConfiguration("openwave", uri).get("autoReload", true)) return;
      clearTimeout(timer);
      timer = setTimeout(() => void sendFile(true), 400);
    };
    const pattern = name.replace(/[[\]{}*?]/g, (c) => `[${c}]`);
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(uri, ".."), pattern));
    subscriptions.push(
      watcher,
      watcher.onDidChange(changed),
      watcher.onDidCreate(changed),
      vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration("openwave", uri) && post({ type: "config", config: readConfig(uri) })),
    );
    panel.onDidDispose(() => {
      disposed = true;
      clearTimeout(timer);
      for (const s of subscriptions) s.dispose();
    });

    webview.options = { enableScripts: true, localResourceRoots: [dist] };
    const asset = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(dist, file)).toString();
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    webview.html = pageHtml({ csp: webview.cspSource, nonce, script: asset("webview.js"), styles: [asset("codicon.css"), asset("webview.css")] });
  }
}
