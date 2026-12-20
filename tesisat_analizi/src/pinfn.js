// Colour group of a controller pin from its pinout name (MCU/TCU library names such as "Besleme 12V (T30)",
// "HS çıkış 3A", "Sinyal / sensör GND"). Colours follow the voltage badges: 12V red, GND black, 5V yellow.
// Used for pin-function labels, connector pin chips and Pin izleme rows, and for their legends.
const s = (v) => (v == null ? '' : String(v).trim());

export const PIN_GROUPS = [
  ['v12', '12V besleme / kontak', '#ff0022'],
  ['pgnd', 'Güç GND', '#000000'],
  ['sgnd', 'Sinyal / sensör GND', '#6b6b6b'],
  ['vss', 'Sensör besleme 5V / 10V', '#ffc400'],
  ['in', 'Giriş', '#0057ff'],
  ['hs', 'HS çıkış', '#ff7a00'],
  ['ls', 'LS çıkış', '#b000ff'],
  ['aout', 'PWM / analog çıkış', '#a0522d'],
  ['bus', 'CAN / LIN / Ethernet', '#00a651'],
  ['nc', 'Kullanılmıyor', '#c8c8c8'],
];
const COLOR = Object.fromEntries(PIN_GROUPS.map(([k, , c]) => [k, c]));
export const pinGroupColor = (k) => COLOR[k] || '';
export const pinGroupLabel = (k) => (PIN_GROUPS.find((g) => g[0] === k) || [])[1] || '';

/** group key for a pin name, '' when the name says nothing about its function */
export function pinGroup(name) {
  const n = s(name);
  if (!n) return '';
  if (/kullanılmıyor|bağlamayın|not used|n\.?c\.?$/i.test(n)) return 'nc';
  if (/^(giriş|inhibit|input)|girişi\b/i.test(n)) return 'in';
  if (/sinyal|sensör\s*gnd|analog\s*gnd|signal/i.test(n) && /gnd|şase/i.test(n)) return 'sgnd';
  if (/\bgnd\b|t31|şase/i.test(n)) return 'pgnd';
  if (/sensör besleme|\bvss/i.test(n)) return 'vss';
  if (/\bt30\b|\bt15\b|besleme 12v|kontak|\+12v|12v besleme/i.test(n)) return 'v12';
  if (/\bcan|\blin\b|ethernet/i.test(n)) return 'bus';
  if (/^HS\b.*çıkış/i.test(n)) return 'hs';
  if (/^LS\b.*çıkış/i.test(n)) return 'ls';
  if (/çıkış|output/i.test(n)) return 'aout';
  if (/giriş|input|inhibit/i.test(n)) return 'in';
  return '';
}
