import * as esbuild from "esbuild";
import { cpSync, mkdirSync } from "node:fs";

const production = process.argv.includes("--production");
const watch = process.argv.includes("--watch");
const common = { bundle: true, minify: production, sourcemap: production ? false : "inline", target: "es2022", logLevel: "info" };

/** Bundles the parser worker to a string, so the webview can start it without fetching a file. */
const inlineWorker = {
  name: "inline-worker",
  setup(build) {
    build.onResolve({ filter: /^worker:/ }, (a) => ({ path: a.path.slice(7), namespace: "worker" }));
    build.onLoad({ filter: /.*/, namespace: "worker" }, async (a) => {
      const out = await esbuild.build({ ...common, sourcemap: false, logLevel: "silent", entryPoints: [a.path], write: false, format: "iife", metafile: true });
      return { contents: out.outputFiles[0].text, loader: "text", watchFiles: Object.keys(out.metafile.inputs) };
    });
  },
};

mkdirSync("dist", { recursive: true });
for (const f of ["codicon.css", "codicon.ttf"]) cpSync(`node_modules/@vscode/codicons/dist/${f}`, `dist/${f}`);

const configs = [
  { ...common, entryPoints: ["src/extension.ts"], outfile: "dist/extension.js", format: "cjs", platform: "browser", external: ["vscode"] },
  {
    ...common, entryPoints: { webview: "src/webview/main.tsx" }, outdir: "dist", format: "iife", platform: "browser",
    define: { "process.env.NODE_ENV": production ? '"production"' : '"development"' }, plugins: [inlineWorker],
  },
];
if (watch) for (const c of configs) await (await esbuild.context(c)).watch();
else await Promise.all(configs.map((c) => esbuild.build(c)));
