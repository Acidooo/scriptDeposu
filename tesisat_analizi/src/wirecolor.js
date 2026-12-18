// Wire colours: colour codes from the wire list ("R", "BlW", "W/R") to real colours for swatches and the preview.
// Plain ES module, no DOM, no imports.
//
//   legendFromTexts(texts)        -> { code: colourKey } read from the drawing's colour legend ("R--KIRMIZI [RED]"), or null
//   parseColor(code, legend?)     -> [{ code, key, hex, name }] one entry per stripe, or [] when unknown
//   swatchStyle(parts)            -> CSS for a small square (split for two colours)
//   swatchHtml(code, legend?)     -> '<span class="wsw" ...></span>' or ''
//
// Default legend (company drawings): R red, Pk pink, Br brown, O orange, Y yellow, G green, B blue, V violet,
// Gr grey, Bl black, W white, Db dark blue, S silver. "Bl" is black and "B" is blue.

// vivid, clearly separated tones
export const COLOR_HEX = {
  red: '#ff0000', pink: '#ff40c0', brown: '#8b4513', orange: '#ff8000', yellow: '#ffe600', green: '#00c000',
  blue: '#0060ff', violet: '#9b00ff', grey: '#8c8c8c', black: '#000000', white: '#ffffff', darkblue: '#00128c',
  silver: '#c0c8d0', lightgreen: '#80ff40', lightblue: '#40c8ff', turquoise: '#00e0d0',
};
export const COLOR_NAME_TR = {
  red: 'kırmızı', pink: 'pembe', brown: 'kahverengi', orange: 'turuncu', yellow: 'sarı', green: 'yeşil', blue: 'mavi',
  violet: 'mor', grey: 'gri', black: 'siyah', white: 'beyaz', darkblue: 'lacivert', silver: 'gümüş',
  lightgreen: 'açık yeşil', lightblue: 'açık mavi', turquoise: 'turkuaz',
};
export const DEFAULT_LEGEND = {
  R: 'red', Pk: 'pink', Br: 'brown', O: 'orange', Y: 'yellow', G: 'green', B: 'blue', V: 'violet',
  Gr: 'grey', Bl: 'black', W: 'white', Db: 'darkblue', S: 'silver',
};
// colour words (Turkish and English, upper case, no diacritics) -> key
const WORDS = {
  KIRMIZI: 'red', RED: 'red', PEMBE: 'pink', PINK: 'pink', KAHVERENGI: 'brown', KAHVE: 'brown', BROWN: 'brown',
  TURUNCU: 'orange', ORANGE: 'orange', SARI: 'yellow', YELLOW: 'yellow', YESIL: 'green', GREEN: 'green',
  MAVI: 'blue', BLUE: 'blue', MOR: 'violet', VIOLET: 'violet', PURPLE: 'violet', GRI: 'grey', GREY: 'grey', GRAY: 'grey',
  SIYAH: 'black', BLACK: 'black', BEYAZ: 'white', WHITE: 'white', LACIVERT: 'darkblue', 'DARK BLUE': 'darkblue',
  NAVY: 'darkblue', GUMUS: 'silver', SILVER: 'silver', 'ACIK YESIL': 'lightgreen', 'LIGHT GREEN': 'lightgreen',
  'ACIK MAVI': 'lightblue', 'LIGHT BLUE': 'lightblue', TURKUAZ: 'turquoise', TURQUOISE: 'turquoise',
};
const up = (s) => String(s ?? '').toLocaleUpperCase('tr-TR')
  .replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G').replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C');
function wordKey(name) {
  const t = up(name).replace(/[^A-Z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (WORDS[t]) return WORDS[t];
  for (const w of Object.keys(WORDS).sort((a, b) => b.length - a.length)) if (new RegExp(`(^| )${w}( |$)`).test(t)) return WORDS[w];
  return null;
}

// one legend line: "R--KIRMIZI [RED]", "Bl - SİYAH (BLACK)", "Db: LACIVERT"
const LINE_RE = /^\s*([A-Za-z]{1,2})\s*[-–—·:=]+\s*([^\[(]+?)\s*(?:[\[(]\s*([^\])]+)\s*[\])])?\s*$/;
const exactWord = (s) => WORDS[up(s).replace(/[^A-Z ]+/g, ' ').replace(/\s+/g, ' ').trim()] || null;
/** Reads the drawing's colour legend. Needs at least 4 lines that name a known colour; returns null otherwise. */
export function legendFromTexts(texts) {
  const out = {};
  let n = 0;
  for (const t of texts || []) {
    const s = String(t.text ?? t).trim();
    if (s.length > 40) continue;
    const m = LINE_RE.exec(s);
    if (!m) continue;
    const key = exactWord(m[2]) || (m[3] && exactWord(m[3]));   // the name is only a colour word
    if (!key) continue;
    const code = m[1];
    const k = up(code);
    if (Object.keys(out).some((c) => up(c) === k)) continue;
    out[code] = key; n++;
  }
  return n >= 4 ? out : null;
}

function tokensOf(part, codes) {
  // mixed case ("BlW", "GrY"): split before each capital; all one case ("BLW", "GR"): longest code first
  const lookup = (tok) => codes.find((c) => up(c) === up(tok));
  if (/[a-z]/.test(part) && /[A-Z]/.test(part)) {
    const toks = part.match(/[A-Z][a-z]*/g) || [];
    if (toks.join('') === part) {
      const found = toks.map(lookup);
      if (found.every(Boolean)) return found;
    }
  }
  const sorted = codes.slice().sort((a, b) => b.length - a.length);
  const out = [];
  let rest = up(part);
  while (rest) {
    const c = sorted.find((x) => rest.startsWith(up(x)));
    if (!c) return null;
    out.push(c); rest = rest.slice(c.length);
  }
  return out;
}

/** "BlW" -> [{code:'Bl', key:'black', hex}, {code:'W', key:'white', hex}]; unknown -> [] */
export function parseColor(code, legend) {
  const raw = String(code ?? '').trim();
  if (!raw || /^[-–/]+$/.test(raw)) return [];
  const map = { ...DEFAULT_LEGEND, ...(legend || {}) };
  // a legend from the drawing replaces the default meaning of the same code in any case ("BL" vs "Bl")
  if (legend) for (const c of Object.keys(DEFAULT_LEGEND)) if (!(c in legend) && Object.keys(legend).some((l) => up(l) === up(c))) delete map[c];
  const word = wordKey(raw);
  if (word && raw.length > 3) return [{ code: raw, key: word, hex: COLOR_HEX[word], name: COLOR_NAME_TR[word] }];
  const codes = Object.keys(map);
  const parts = raw.split(/[\/\-+_ ,.]+/).filter(Boolean);
  const res = [];
  for (const p of parts) {
    const toks = tokensOf(p, codes);
    if (!toks) return [];
    for (const c of toks) { const key = map[c]; res.push({ code: c, key, hex: COLOR_HEX[key], name: COLOR_NAME_TR[key] }); }
  }
  return res.slice(0, 3);
}

/** CSS background for a swatch: one colour, or the first colour with a band of the second (stripe). */
export function swatchStyle(parts) {
  if (!parts || !parts.length) return '';
  const a = parts[0].hex, b = parts[1]?.hex;
  const bg = b ? `linear-gradient(135deg, ${a} 0 50%, ${b} 50% 100%)` : a;
  return `background:${bg}`;
}

/** Small square next to a colour code; black and white keep a grey outline so they show on any background. */
export function swatchHtml(code, legend) {
  const parts = parseColor(code, legend);
  if (!parts.length) return '';
  const title = parts.map((p) => `${p.code} = ${p.name}`).join(', ');
  return `<span class="wsw" style="${swatchStyle(parts)}" title="${title}"></span>`;
}
