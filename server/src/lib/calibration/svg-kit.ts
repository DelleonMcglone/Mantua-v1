/**
 * Task 006 — the drawing primitives the scorecard charts share: palette
 * and ink tokens (the Task 002 blue, status red for breaches only), the
 * frame, text, lines and a y-axis panel. Pure string building.
 */

export const BLUE = "#2a78d6";
export const RED = "#d03b3b";
export const INK = "#0b0b0b";
export const INK2 = "#52514e";
export const GRID = "#e4e3df";
export const BAND = "#eceae4";
export const SURFACE = "#fcfcfb";
export const W = 640;
export const L = 56;
export const R = 24;
export const PW = W - L - R;
/** Escape text for SVG. */
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
export const n2 = (v: number) => v.toFixed(2);
/** A text element. */
export const t = (x: number, y: number, s: string, a = "start", c = INK2, size = 11) =>
  `<text x="${n2(x)}" y="${n2(y)}" text-anchor="${a}" fill="${c}" font-size="${String(size)}">${esc(s)}</text>`;
/** A line element. */
export const ln = (x1: number, y1: number, x2: number, y2: number, c = GRID, w = 1, dash = "") =>
  `<line x1="${n2(x1)}" y1="${n2(y1)}" x2="${n2(x2)}" y2="${n2(y2)}" stroke="${c}" stroke-width="${String(w)}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
/** The SVG root, background and title. */
export const open = (h: number, title: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(W)} ${String(h)}" width="${String(W)}" height="${String(h)}" font-family="system-ui, sans-serif"><rect width="${String(W)}" height="${String(h)}" fill="${SURFACE}"/>${t(L, 22, title, "start", INK, 14)}`;

/** A y-axis panel: grid lines and labels for `ticks`, mapped onto [top, top + h]. */
export function panel(
  top: number,
  h: number,
  lo: number,
  hi: number,
  ticks: number[],
  label: string,
  digits = 2,
) {
  const y = (v: number) => top + (1 - (v - lo) / (hi - lo)) * h;
  const grid = ticks
    .map((v) => ln(L, y(v), L + PW, y(v)) + t(L - 8, y(v) + 4, v.toFixed(digits), "end"))
    .join("");
  return {
    y,
    svg:
      grid +
      `<text transform="translate(14 ${n2(top + h / 2)}) rotate(-90)" text-anchor="middle" fill="${INK2}" font-size="11">${esc(label)}</text>`,
  };
}
