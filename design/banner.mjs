/** Makes the GitHub profile banner, 2560 x 400. Sizes and positions match the ChipMaster banner it sits under.
 *  Usage: node design/banner.mjs <output.png> [logo text] [headline] [note], where | starts the colored part. */
import { chromium } from "playwright-core";

const css = await (await fetch("https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@600&family=JetBrains+Mono:wght@400;500&display=swap", { headers: { "user-agent": "Mozilla/5.0 Chrome/130" } })).text();
const G = "#3ddc97", B = "#5aaeff", P = "#b48cff", O = "#ff9f45";
const W = 620, L = 112, R = 32, TOP = 32, T = 24; // panel width, name column, row height, ruler, pixels per clock cycle
const x = (c) => L + c * T;
const mid = (r) => TOP + r * R + R / 2;
const bit = (r, edges, color = G) => {
  let level = 0, d = `M${x(0)} ${mid(r) + 9}`, fill = "";
  edges.forEach((c, i) => { d += `H${x(c)}V${mid(r) + (level ? 9 : -9)}`; if (!level) fill += `<rect x="${x(c)}" y="${mid(r) - 9}" width="${((edges[i + 1] ?? 27) - c) * T}" height="18" fill="${color}" opacity=".13"/>`; level ^= 1; });
  return `${fill}<path d="${d}H${W}" fill="none" stroke="${color}" stroke-width="1.8"/>`;
};
const bus = (r, parts, color) => parts.map(([c, text], i) => {
  const a = x(c), b = x(parts[i + 1]?.[0] ?? 28), y = mid(r);
  return `<path d="M${a} ${y}l4 -10H${b - 4}l4 10l-4 10H${a + 4}z" fill="${color}" fill-opacity=".14" stroke="${color}" stroke-width="1.6"/><text x="${(a + b) / 2}" y="${y + 4.5}" fill="${color}" text-anchor="middle">${text}</text>`;
}).join("");
const rows = [["clk", G], ["valid", G], ["state", P], ["data", B], ["ready", G], ["done", G]];
const clock = Array.from({ length: 54 }, (_, i) => i / 2);
const waves = bit(0, clock) + bit(1, [2, 5, 12, 15, 21, 24])
  + bus(2, [[0, "IDLE"], [3, "LOAD"], [6, "BUSY"], [10, "DONE"], [13, "LOAD"], [16, "BUSY"], [20, "DONE"], [23, "LOAD"]], P)
  + bus(3, [[0, "0x00"], [3, "0x3F"], [6, "0x7A1C"], [10, "0xE2"], [13, "0xC4"], [16, "0x19E0"], [20, "0x9D"], [23, "0x5B"]], B)
  + bit(4, [0.02, 3, 10, 13, 20, 23]) + bit(5, [10, 11, 20, 21]);
const panel = `<svg width="${W}" height="${TOP + R * 6}" font-family="JetBrains Mono" font-size="12.5">
  <rect width="${W}" height="${TOP + R * 6}" fill="#121313"/>
  ${rows.map((_, r) => (r % 2 ? `<rect y="${TOP + r * R}" width="${W}" height="${R}" fill="#fff" opacity=".022"/>` : "")).join("")}
  ${Array.from({ length: 6 }, (_, i) => `<path d="M${x(i * 5)} 20V${TOP + R * 6}" stroke="#fff" opacity=".07"/><text x="${x(i * 5) + 5}" y="18" fill="#8b93a1" font-size="11">${i * 50} ns</text>`).join("")}
  <path d="M0 ${TOP}H${W}M${L - 8} 0V${TOP + R * 6}" stroke="#fff" opacity=".1"/>
  ${rows.map(([n, c], r) => `<rect x="16" y="${mid(r) - 7}" width="3" height="14" rx="1.5" fill="${c}"/><text x="28" y="${mid(r) + 4.5}" fill="#d5dae2" font-size="13.5">${n}</text>`).join("")}
  ${waves}
  <path d="M${x(10)} 22V${TOP + R * 6}" stroke="${O}" stroke-width="1.6" stroke-dasharray="4 3"/><rect x="${x(10) - 1}" y="4" width="46" height="18" rx="3" fill="${O}"/><text x="${x(10) + 22}" y="17" fill="#1a1206" text-anchor="middle" font-size="11.5" font-weight="500">Done</text>
</svg>`;
const logo = (await (await fetch("https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/vscode/vscode-original.svg")).text()).replace("<svg ", '<svg x="778" y="73" width="50" height="50" ');
const [, , output, brand = "Open|Wave", headline = "Your waveforms, right inside |VS Code.", note = "VCD, FST and GHW"] = process.argv;
const two = (t) => `${t.split("|")[0]}<tspan fill="${G}">${t.split("|")[1] ?? ""}</tspan>`;
// The signal list peeks out behind the waves.
const tree = [["u_ctrl", ""], ["state", "[1:0]"]];
const back = `<svg width="420" height="130" font-family="Barlow Semi Condensed" font-weight="600" font-size="14"><rect width="420" height="130" fill="#121313"/>${tree.map(([n, w], i) => `<path d="M0 ${i * 33 + 1}H420" stroke="#fff" opacity=".12"/><rect x="${i ? 34 : 18}" y="${i * 33 + 11}" width="3" height="13" rx="1.5" fill="${[G, P, B][i]}" opacity=".7"/><text x="${i ? 46 : 30}" y="${i * 33 + 22}" fill="#c9c9c2">${n}</text><text x="250" y="${i * 33 + 22}" fill="#777b79" font-family="JetBrains Mono" font-weight="400" font-size="12">${w}</text>`).join("")}</svg>`;
const html = `<!DOCTYPE html><style>${css}
*{box-sizing:border-box;margin:0}
body{width:1280px;height:200px;overflow:hidden;position:relative;background:#121313}
body>*{position:absolute}
.dots{inset:0;background:radial-gradient(circle at 15px 15px,#323433 1.3px,transparent 1.7px) 0 0/30px 30px}
.glow{inset:0;background:radial-gradient(330px 230px at 900px 80px,#3ddc971c,transparent)}
.cta{left:56px;top:138px;width:203px;height:40px;border-radius:20px;background:${G};box-shadow:0 0 0 4px #3ddc9738,0 6px 26px #3ddc9730}
.panel{border:1px solid #414544;border-radius:12px;overflow:hidden;line-height:0;transform:rotate(-3.6deg);transform-origin:0 0;box-shadow:0 10px 40px #000a}
.text{left:0;top:0}
</style><div class="dots"></div><div class="glow"></div>
<div class="panel" style="left:951px;top:-13px;border-radius:0">${back}</div>
<div class="panel" style="left:856px;top:61px">${panel}</div>
<div class="cta"></div>
<svg class="text" width="860" height="200" font-family="Barlow Semi Condensed" font-weight="600" fill="#ebe8e0">
<svg x="56" y="28" width="30" height="30" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="#23292a"/><path d="M25 86V42H64V86H103V42" fill="none" stroke="${G}" stroke-width="13" stroke-linejoin="round" stroke-linecap="round"/></svg>
<text x="98" y="52" font-size="24" letter-spacing=".24">${two(brand)}</text>
<text x="56.5" y="115" font-size="48" letter-spacing="-.48">${two(headline)}</text>
<text x="74.2" y="166" font-size="20" letter-spacing=".56" fill="#101413">Click to check it out</text>
<circle cx="294.5" cy="157.5" r="4.5" fill="${G}"/><text x="309.5" y="162.5" font-family="JetBrains Mono" font-weight="400" font-size="18" letter-spacing=".62" fill="#a3a6a4">${note}</text>
${logo}
<circle cx="826" cy="119" r="10" fill="#0a84ff" stroke="#121313" stroke-width="3"/><path d="M821 119h10M826 114v10" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>
</svg>`;
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 200 }, deviceScaleFactor: 2 });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: output });
await browser.close();
