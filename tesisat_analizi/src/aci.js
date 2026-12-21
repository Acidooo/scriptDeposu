// Drawing colours: CAD colour index (ACI 1–255) to RGB, and a version that reads on the preview's light background.
// Colour codes inside the reader: 256 = ByLayer, 0 = ByBlock, 1–255 = ACI, 0x1000000 + rgb = true colour.
// Resolved colours travel as a plain 24-bit rgb number, or -1 for "default" (ACI 7, white/black, or unknown).

const FIXED = [0x000000, 0xff0000, 0xffff00, 0x00ff00, 0x00ffff, 0x0000ff, 0xff00ff, 0xffffff, 0x808080, 0xc0c0c0];
const GREYS = [0x333333, 0x505050, 0x696969, 0x828282, 0xbebebe, 0xffffff];
const LEVEL = [1, 0.65, 0.5, 0.3, 0.15];

function hsv(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return (Math.round(f(5) * 255) << 16) | (Math.round(f(3) * 255) << 8) | Math.round(f(1) * 255);
}
/** rgb of an ACI index (1–255) */
export function aciRgb(i) {
  i = Number(i);
  if (!(i >= 0 && i <= 255)) return -1;
  if (i < 10) return FIXED[i];
  if (i >= 250) return GREYS[i - 250];
  const k = i - 10, hue = Math.floor(k / 10) * 15, v = k % 10;
  return hsv(hue, v % 2 ? 0.5 : 1, LEVEL[v >> 1]);
}

/** reader colour code -> rgb or -1 (ACI 7 and unknown stay default) */
export function codeRgb(c) {
  if (c == null || c < 0) return -1;
  if (c >= 0x1000000) { const rgb = c - 0x1000000; return rgb === 0xffffff || rgb === 0 ? -1 : rgb; }
  if (c === 7 || c === 0 || c === 256 || c === 255) return -1;
  return aciRgb(c);
}

// relative luminance 0..1
function lum(rgb) {
  const ch = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  return 0.2126 * ch(rgb >> 16 & 255) + 0.7152 * ch(rgb >> 8 & 255) + 0.0722 * ch(rgb & 255);
}
const cache = new Map();
/**
 * Css colour that reads on the light preview background: light colours (white, yellow, pale tones) are darkened
 * until they have enough contrast, keeping their hue. -1 -> null (use the default ink).
 */
export function readableCss(rgb) {
  if (rgb == null || rgb < 0) return null;
  if (cache.has(rgb)) return cache.get(rgb);
  let r = rgb >> 16 & 255, g = rgb >> 8 & 255, b = rgb & 255;
  for (let k = 0; k < 12 && lum((r << 16) | (g << 8) | b) > 0.28; k++) { r = Math.round(r * 0.82); g = Math.round(g * 0.82); b = Math.round(b * 0.82); }
  const css = `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
  cache.set(rgb, css);
  return css;
}
