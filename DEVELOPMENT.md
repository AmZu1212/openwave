# Development

```sh
npm install
npm run build        # or: npm run watch
npm run package      # type check, build, and create releases/openwave-<version>.vsix
```

## Tests

| Command | What it checks | Needs |
| --- | --- | --- |
| `npm test` | Readers, formats, time, layouts, comparing | |
| `node tests/ui.mjs [part of a test name]` | The whole interface, with real mouse and keyboard input. Build first | Microsoft Edge |
| `powershell -NoProfile -ExecutionPolicy Bypass -File tests/vscode.ps1` | The packaged extension in a real, throwaway VS Code. Package first | An idle Windows PC |
| `bash tests/compare.sh <folder>` | VCD reader against an independent one | Python |
| `bash tests/fst.sh <folder>` | FST reader against GTKWave | GTKWave, Python |
| `bash tests/ghw.sh <GHW files>` | GHW reader against `ghwdump` | GHDL, Python |
| `npx esbuild tests/fuzz.ts --bundle --platform=node --format=esm --outfile=test-output/fuzz.mjs && node test-output/fuzz.mjs <files>` | Damaged files | |
| `node tests/speed.mjs` | Loading and drawing a large file | Microsoft Edge |
| `gh workflow run test.yml` | Core and interface tests on Linux and Mac, on GitHub | GitHub CLI |

## Pictures

| Command | Makes |
| --- | --- |
| `node design/export.mjs` | `media/icon.png` from `media/icon.svg` |
| `node design/record.mjs <temporary folder>` | The README's GIFs and other pictures. Needs ffmpeg |
| `node design/video/record.mjs <folder>`, then `node design/video/render.mjs <folder> media/demo.mp4` | The demo video, from a real VS Code in an invisible window. Needs Icarus Verilog and ffmpeg |
| `node design/banner.mjs media/banner.png` | The GitHub profile banner |
