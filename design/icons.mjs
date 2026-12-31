/** Writes design/icons.html, a page for comparing icon ideas. Usage: node design/icons.mjs */
import { writeFileSync } from "node:fs";
const G = "#3ddc97", D = "#15181e", W = "#f2f4f7", B = "#5aaeff", O = "#ff9f45";
const tile = (fill) => `<rect width="128" height="128" rx="28" fill="${fill}"/>`;
const line = (d, c, w = 11) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const apps = [
  ["A", "One cycle", "The same clock mark that is already inside OpenWave.", tile(D) + line("M25 86V42H64V86H103V42", G, 12)],
  ["B", "Bold", "The same mark with the colors swapped, so it stands out in a dark list.", tile(G) + line("M25 86V42H64V86H103V42", "#0d2a1f", 13)],
  ["C", "O and wave", "An O for OpenWave, with a clock cycle inside.", tile(D) + `<circle cx="64" cy="64" r="42" fill="none" stroke="${W}" stroke-width="10"/>` + line("M43 75V53H64V75H85V53", G, 9)],
  ["D", "Cursor", "A clock pulse with a marker on its rising edge.", tile(D) + line("M18 88H50V48H84V88H110", G, 11) + `<path d="M50 32V108" stroke="${O}" stroke-width="6" stroke-linecap="round"/><rect x="36" y="16" width="28" height="18" rx="5" fill="${O}"/>`],
  ["E", "Mini viewer", "A clock, a bus and a signal, like the viewer itself.", tile(D) + line("M20 46V28H42V46H64V28H86V46H108", G, 7) + line("M20 64L28 55H56L64 64L56 73H28ZM64 64L72 55H100L108 64L100 73H72Z", B, 6) + line("M20 100H50V83H86V100H108", O, 7)],
  ["F", "Digital to wave", "A square clock that turns into a smooth wave.", tile(D) + line("M18 84V44H42V84H58C72 84 72 44 85 44S98 84 110 84", G, 11)],
];
const wave16 = (c) => `<path d="M2 12V4H8V12H14V4" fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>`;
const files = [
  ["1", "Just the wave", wave16],
  ["2", "Wave on a page", (c) => `<path d="M3 1.7H9.6L13 5.1V14.3H3Z" fill="none" stroke="${c}" stroke-width="1.1" stroke-linejoin="round"/><path d="M5 11.4V7.8H8V11.4H11V7.8" fill="none" stroke="${c}" stroke-width="1.2" stroke-linejoin="round"/>`],
  ["3", "Wave on a tile", (c, bg) => `<rect x="1" y="1" width="14" height="14" rx="3" fill="${c}"/><path d="M4 10.8V5.2H8V10.8H12V5.2" fill="none" stroke="${bg}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>`],
];
const svg = (body, size, box = 128) => `<svg width="${size}" height="${size}" viewBox="0 0 ${box} ${box}" aria-hidden="true">${body}</svg>`;
const app = ([id, name, about, body]) => `<article><h3><b>${id}</b> ${name}</h3><p>${about}</p>
<div class="big">${svg(body, 150)}</div>
<div class="sizes">${[64, 42, 24, 16].map((s) => svg(body, s)).join("")}</div>
<div class="row dark">${svg(body, 42)}<div><strong>OpenWave</strong><span>A fast, modern VCD waveform viewer</span></div></div>
<div class="row light">${svg(body, 42)}<div><strong>OpenWave</strong><span>A fast, modern VCD waveform viewer</span></div></div></article>`;
const row = (icon, name, on) => `<li class="${on ? "on" : ""}">${icon}${name}</li>`;
const plain = (c) => svg(`<path d="M3 4H13M3 8H13M3 12H9" stroke="${c}" stroke-width="1.2"/>`, 16, 16);
const tree = (draw, cls, c, bg, muted) => `<ul class="tree ${cls}">${row(plain(muted), "counter.v")}${row(svg(draw(c, bg), 16, 16), "fsm.vcd", true)}${row(svg(draw(c, bg), 16, 16), "basic.vcd")}${row(plain(muted), "README.md")}</ul>`;
const file = ([id, name, draw]) => `<article><h3><b>${id}</b> ${name}</h3><div class="big small">${svg(draw(G, "#1f1f1f"), 96, 16)}</div>
<div class="trees">${tree(draw, "dark", G, "#1f1f1f", "#8a8f98")}${tree(draw, "light", "#0a8f5b", "#ffffff", "#7a7f88")}</div></article>`;
writeFileSync(new URL("icons.html", import.meta.url), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>OpenWave icon options</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:1180px;padding:36px 24px 60px;background:#24272e;color:#e6e8ec;font:15px/1.5 "Segoe UI",system-ui,sans-serif}
h1{margin:0;font-size:26px}h2{margin:40px 0 14px;font-size:19px}h3{margin:0;font-size:16px}h3 b{display:inline-block;min-width:26px;margin-right:6px;padding:0 7px;border-radius:5px;background:#e6e8ec;color:#24272e;text-align:center}
p{margin:6px 0 0;color:#b3b8c2}article p{min-height:45px;font-size:14px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:18px}
article{padding:18px;border-radius:10px;background:#2d3139}.big{display:grid;place-items:center;padding:16px 0}.sizes{display:flex;align-items:center;justify-content:center;gap:18px;padding-bottom:16px}
.row{display:flex;gap:12px;align-items:center;padding:10px 12px;border-radius:6px;margin-top:8px}.row strong,.row span{display:block;line-height:1.35}.row span{font-size:13px}svg{flex:none}
.dark{background:#1f1f1f;color:#ccc}.light{background:#fff;color:#3b3b3b}.trees{display:grid;grid-template-columns:1fr 1fr;gap:8px}.tree{list-style:none;margin:0;padding:6px 0;border-radius:6px;font-size:13px}
.tree li{display:flex;align-items:center;gap:7px;height:24px;padding:0 10px}.dark .on{background:#04395e;color:#fff}.light .on{background:#e8e8e8}
</style></head><body><h1>OpenWave icon options</h1><p>Pick one letter for the app and one number for .vcd files. You can also mix, such as "D, but with the colors of B".</p>
<h2>App icon</h2><div class="grid">${apps.map(app).join("")}</div>
<h2>File icon for .vcd</h2><div class="grid">${files.map(file).join("")}</div></body></html>\n`);
