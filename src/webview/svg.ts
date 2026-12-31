import type { Ctx } from "./draw";

const n = (v: number) => String(Math.round(v * 100) / 100);
const escape = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Records the same drawing calls as the canvas, as SVG. */
export class SvgContext implements Ctx {
  fillStyle = "#000"; strokeStyle = "#000"; lineWidth = 1; globalAlpha = 1; font = "12px monospace";
  textAlign: CanvasTextAlign = "left"; textBaseline: CanvasTextBaseline = "alphabetic";
  private path = "";
  private dash: number[] = [];
  private body: string[] = [];
  private clips = 0;
  private open = 0;
  private stack: { state: object; open: number }[] = [];

  moveTo(x: number, y: number) { this.path += `M${n(x)} ${n(y)}`; }
  lineTo(x: number, y: number) { this.path += `L${n(x)} ${n(y)}`; }
  closePath() { this.path += "Z"; }
  rect(x: number, y: number, w: number, h: number) { this.path += `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`; }
  clip() {
    const id = `c${++this.clips}`;
    this.body.push(`<clipPath id="${id}"><path d="${this.path}"/></clipPath><g clip-path="url(#${id})">`);
    this.open++;
  }
  private alpha() { return this.globalAlpha < 1 ? ` opacity="${n(this.globalAlpha)}"` : ""; }
  beginPath() { this.path = ""; }
  stroke() {
    if (this.path) this.body.push(`<path d="${this.path}" fill="none" stroke="${this.strokeStyle}" stroke-width="${this.lineWidth}"${this.dash.length ? ` stroke-dasharray="${this.dash}"` : ""}${this.alpha()}/>`);
  }
  fill() { if (this.path) this.body.push(`<path d="${this.path}" fill="${this.fillStyle}"${this.alpha()}/>`); }
  fillRect(x: number, y: number, w: number, h: number) {
    if (w > 0 && h > 0) this.body.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${this.fillStyle}"${this.alpha()}/>`);
  }
  fillText(t: string, x: number, y: number) {
    const [, bold, size, family] = /^(bold )?(\d+)px (.*)$/.exec(this.font)!;
    const anchor = this.textAlign === "center" ? "middle" : this.textAlign === "right" ? "end" : "start";
    this.body.push(`<text x="${n(x)}" y="${n(y + (this.textBaseline === "middle" ? +size * 0.35 : 0))}" font-family="${escape(family.replace(/"/g, "'"))}" font-size="${size}"${bold ? ' font-weight="bold"' : ""} text-anchor="${anchor}" fill="${this.fillStyle}">${escape(t)}</text>`);
  }
  setLineDash(d: number[]) { this.dash = d; }
  save() {
    const { fillStyle, strokeStyle, lineWidth, globalAlpha, font, textAlign, textBaseline, dash } = this;
    this.stack.push({ state: { fillStyle, strokeStyle, lineWidth, globalAlpha, font, textAlign, textBaseline, dash }, open: this.open });
  }
  restore() {
    const top = this.stack.pop();
    if (!top) return;
    Object.assign(this, top.state);
    while (this.open > top.open) {
      this.body.push("</g>");
      this.open--;
    }
  }
  toString(width: number, height: number) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${this.body.join("")}</svg>`;
  }
}
