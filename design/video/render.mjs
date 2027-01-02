/** Turns what record.mjs recorded into the finished video, with pointer, camera, document and end card.
 *  Usage: node design/video/render.mjs <work folder> <output.mp4> [frame ...], with frames listed only those are saved as pictures. */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const [folder, output, ...only] = process.argv.slice(2), work = resolve(folder), dir = join(work, "out");
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const fonts = await (await fetch("https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@600&family=JetBrains+Mono:wght@400&display=swap", { headers: { "user-agent": "Mozilla/5.0 Chrome/130" } })).text();
const page = join(work, "stage.html");
writeFileSync(page, readFileSync("design/video/stage.html", "utf8").replace("<style>", () => `<style>${fonts}`).replace("TIMELINE;", () => `${readFileSync(join(work, "timeline.json"), "utf8")};`));
const browser = await chromium.launch({ channel: "msedge", headless: true });
const WORKERS = 5;
let total;
await Promise.all(Array.from({ length: WORKERS }, async (_, w) => {
  const p = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  p.on("pageerror", (e) => { console.log(e.message); process.exit(1); });
  await p.goto(pathToFileURL(page).href);
  await p.evaluate(() => Promise.all([...["600 40px 'Barlow Semi Condensed'", "400 27px 'JetBrains Mono'"].map((f) => document.fonts.load(f)), document.querySelector("#pasted").decode()]));
  total = await p.evaluate(() => window.total);
  const list = only.length ? only.map(Number) : Array.from({ length: total }, (_, i) => i);
  for (let i = w; i < list.length; i += WORKERS) {
    await p.evaluate((n) => window.render(n), list[i]);
    await p.screenshot({ path: join(dir, `${String(list[i]).padStart(4, "0")}.jpg`), type: "jpeg", quality: 97 });
  }
}));
await browser.close();
console.log(`${total} frames, ${(total / 30).toFixed(1)} s`);
if (!only.length) execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "30", "-i", join(dir, "%04d.jpg"), "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", resolve(output)]);
