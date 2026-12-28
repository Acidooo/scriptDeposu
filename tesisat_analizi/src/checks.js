// Connection checks for wire lists read from harness drawings.
// Plain ES module (only connectors.js for fuse/relay pin roles); runs in the browser and in Node.
//
// Exports
//   runChecks(rows, options?) -> Issue[]  { severity:'error'|'warn'|'info', rule, message, rowRefs:[{tableId,rowIndex}] }
//                        options = { potentialRules?: PotentialRule[], colorHints?: array|false, info?: boolean,
//                                    exemptTypes?: string[],   cable types that need no wire code (DEFAULT_EXEMPT_TYPES)
//                                    exemptJoints?: boolean }  default true: wires to a splice or T point need no code
//                        missing-code is always 'info'; potential-unknown only when info:true
//   potentials(rows, potentialRules?, {colorHints?}) -> { nets: NetPotential[], byAddress: {address: netId} }
//                        NetPotential = { id, addresses, rowRefs, potential: '12V'|'GND'|...|null, weak,
//                                         potentials:[string], sources:[{potential, why, detail}], conflict, splices,
//                                         colorMismatch:[{rowRef, color, expected}] }
//                        why: 'rule' | 'terminal' | 'code' | 'color'. Colour is only a hint (weak:true when the
//                        potential comes from colour alone); it never overrides the others and never makes a short.
//   DEFAULT_COLOR_HINTS -> [{ color, potential }]  R = 12V, BL (black here, not blue) = GND, WR / RW (red-white) = 5V
//                        pass options.colorHints (array, or false to switch off) to runChecks/summary/checkFiles
//   PotentialRule = { field: 'address'|'code'|'color', pattern: string, potential: string, note? }
//                        pattern: glob (* any, ? one char, case-insensitive) or /regex/flags
//   summary(rows, options?) -> NodeUse[] one entry per connector / splice / terminal, natural order:
//                        { name, kind:'connector'|'splice'|'terminal'|'node', pins:[{pin, rowRefs, potential}], potential,
//                          pinCount, wireCount, maxPin, missingPins:[number] }
//                        (splices/terminals have pins:[] and use wireCount)
//   nets(rows)        -> [{ id, addresses:[string], rowRefs }]  electrically joined groups (wires + splices)
//   parseAddress(a)   -> { raw, node, pin, kind, valid }
//   RULES             -> rule id -> short Turkish label (for filters in the UI)
//   checkFiles(files, options?) -> [{ fileId, issues, summary, nets, stats:{rows, errors, warns, ms} }]
//                        nets = [{ id, potential, conflict, addresses }]
//                        files = [{ fileId, rows }]; every rowRef also carries fileId
//   handleMessage(msg)-> worker protocol, see the end of this file
//
// No DOM, no imports: the same file runs on the main thread, in a Web Worker
// (new Worker('src/checks.js', { type: 'module' })) and in Node.
//
// Row = { tableId, rowIndex, from, to, color, size, type, code, twisted, note, x, y }
// Address shapes: A/CN12/1, B-A/CN3/10, A/CN/RB/2/40, A/CN7/C (pin = last part),
// A/S4 (splice), A/T9 (terminal), A/CN30 (connector with no pin given).

import { boxPinRole } from './connectors.js?v=v1.11.7';
import { FLRYB_DEFAULT, maxFuseFor as flrybMax } from './flryb.js?v=v1.11.7';
export const RULES = {
  'pin-reused': 'Aynı pin birden fazla kabloda',
  'pin-over-count': 'Pin numarası konnektörün pin sayısından büyük',
  'label-prefix': 'Çizimdeki etiketin ön eki pin listesinden farklı',
  'label-missing': 'Çizimdeki etiket pin listesinde yok',
  'box-pin-double': 'Sigorta/röle pininde 2 kablo',
  'box-pin-role': 'Sigorta/röle pin adı tanınmadı',
  'fuse-wire': 'Sigorta, bağlı kablonun kesitine göre büyük',
  'fuse-direction': 'Sigorta girişi (a) yük tarafı gibi görünüyor',
  'fuse-reversed': 'Sigorta yönü ters (ortak bara b ucunda)',
  'relay-diode': 'Diyotlu rölede bobin yönü ters',
  'relay-drive': 'Röle sürüş kontrolü (MCU/TCU HS/LS çıkış)',
  'can-color': 'CAN kablo rengi (CAN_HIGH sarı, CAN_LOW yeşil)',
  'can-twisted': 'CAN kablosu twisted değil',
  'can-short': 'CAN_HIGH ve CAN_LOW kısa devre',
  'supply-kind': '12V türü: sarı akü (T30) / kırmızı kontak (T15)',
  'thick-cable': '6 mm² ve üstü kablo: ANV, kırmızı / siyah (bilgi)',
  'relay-sides': 'Kontak rölesinin akü ve kontak tarafı birleşiyor',
  'can-reversed': 'CAN_HIGH / CAN_LOW ters bağlantı',
  'can-termination': 'CAN hattında 120 Ω sonlandırma sayısı',
  'bridge-open': 'Ara konnektör pini karşı tesisatta boş',
  'bridge-mismatch': 'Ara konnektörde iki tarafın rengi/kesiti farklı',
  'bridge-diff': 'Ara konnektörde kablo kodu değişiyor (bilgi)',
  'bridge-potential': 'Ara konnektörde iki tarafın voltajı farklı',
  'pin-role-voltage': 'Kablonun voltajı pinin işleviyle uyuşmuyor (pinout)',
  'duplicate-code': 'Aynı kablo kodu birden fazla satırda',
  'shared-code': 'Aynı kod tek hatta birden fazla kabloda (sinyal adı olabilir)',
  'missing-address': 'Adres eksik',
  'missing-field': 'Renk / kesit / tip eksik',
  'missing-code': 'Kablo kodu yok (bilgi)',
  'same-endpoints': 'Kablo aynı noktada başlayıp bitiyor',
  'bad-address': 'Adres biçimi hatalı',
  'missing-pin': 'Konnektör adresinde pin yok',
  'bad-size': 'Kesit okunamadı / standart dışı',
  'unknown-color': 'Bilinmeyen renk kodu',
  'duplicate-wire': 'Aynı iki nokta arasında birden fazla kablo',
  'splice-single': 'Splice üzerinde tek kablo var',
  'twisted-unpaired': 'Twisted kablo çifti eksik',
  'twisted-mismatch': 'Twisted kablo çiftinin kesitleri farklı',
  'pins-bridged': 'Aynı konnektörde iki pin birbirine bağlı (kısa devre?)',
  'potential-short': 'Aynı hatta iki farklı voltaj (kısa devre)',
  'potential-splice': 'Splice üzerinden iki farklı voltaj birleşiyor',
  'potential-color': 'Kablo rengi beklenen voltajla uyuşmuyor',
  'potential-unknown': 'Konnektör pinlerinin voltajı bilinmiyor (bilgi)',
  'shield-end': 'Ekran (shield) ucu adres yerine yazılmış (bilgi)',
  'pair-code': 'Twisted / koaksiyel çiftin iki kablosu aynı kodu taşıyor (bilgi)',
  'cable-code': 'Kod sütununda kablo tanımı var, kablo kodu değil (bilgi)',
  'box-bridged': 'Sigorta kutusu / röle modülünde pinler aynı beslemede (bilgi)',
};
// user's naming: FA..FD fuse boxes ("C/FA/3a" = fuse 3, side a), RA..RD relay modules ("C/RA/1/86" = relay 1, pin 86)
const BOX_RE = /^([FR])([A-H])$/;
const boxOf = (parts) => { for (let i = 0; i < parts.length - 1; i++) { const m = BOX_RE.exec(parts[i]); if (m) return m[1] === 'F' ? 'fuse' : 'relay'; } return ''; };
const BOX_TR = { fuse: 'sigorta kutusu', relay: 'röle modülü' };

// shield / drain rows (colour S) and words written in place of an address for a coax screen
const SHIELD_WORD_RE = /KOAKS|COAX|SHIELD|SHLD|EKRAN|DRAIN/i;
const isShield = (r) => /^S$/i.test(s(r.color));
// a "code" that describes the cable (e.g. coax+2x0,50) rather than naming one wire
const CABLE_SPEC_RE = /\d\s*[x×]\s*\d|COAX|KOAKS/i;
// twisted pair codes written once per pair (TW-1 on both wires)
const PAIR_CODE_RE = /^(TWS?|TP|TWIST|BURGU)[\s\-_.]*\d/i;

const ADDR_RE = /^[A-Za-z0-9][A-Za-z0-9_.\-]*(\/[A-Za-z0-9_.\-]+)+$/;
const SPLICE_RE = /^(S|SP|SPL|EK)\d+[A-Z]?$/i;
const DASH_PIN_RE = /^((?:CN|X)[A-Z]{0,2}\d+[A-Z]?)-([A-Z0-9]{1,4})$/i;
const TERMINAL_RE = /^(T|G|GND|KT)\d+[A-Z]?$/i;
// A T point is chassis ground (user's rule) unless the library names it otherwise (user, 2026-12-25):
// "Sigorta Besleme" is a supply, "K15" the switched 12V. names = { address: library description }.
const GROUND_NAME_RE = /ŞASE|SASE|GND|GROUND|CHASSIS|TOPRAK|EKSİ|EKSI|\bKL\.?\s*31\b|\bT31\b/i;
// User's rule (2026-12-25): a T point is chassis ground only when its name/label says so ("ŞASE", "GND"…);
// every other T point is a supply point (fuse feed, big 12V lines), its voltage read from its name or wire colours.
export function terminalRole(addr, names) {
  if (names == null) return 'GND';   // caller has no label information at all (plain wire-list checks): old default
  const d = s(names[addr]);
  if (!d) return '';
  if (GROUND_NAME_RE.test(d)) return 'GND';
  if (/AK[ÜU]\s*(TARAF|BESLEME)|BATTERY\s*(SIDE|FEED)/i.test(d)) return 'BAT+';   // "Röle giriş K15 (akü tarafı)": the relay's K15, but fed by the battery
  if (/\bK\s*15\b|\bKL\.?\s*15\b|\bT15\b|KONTAK/i.test(d)) return 'KONTAK';
  if (/\bK\s*30\b|\bKL\.?\s*30\b|\bT30\b|AK[ÜU]\s*\+|AK[ÜU]\s*POZ|BAT(TERY)?\s*\+/i.test(d)) return 'BAT+';
  return '';   // named, but not ground: no voltage from the name alone
}
const STD_SIZES = [0.13, 0.14, 0.22, 0.25, 0.34, 0.35, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 16, 25, 35, 50, 70, 95, 120];
const COLOR_TOKENS = new Set(['W', 'B', 'R', 'Y', 'G', 'Bl', 'Br', 'Gr', 'O', 'P', 'V', 'S', 'L', 'Pk', 'Vi', 'Gy', 'Or',
  'Lg', 'Lb', 'Bk', 'Wh', 'Rd', 'Ye', 'Gn', 'Bu', 'Bn', 'Og', 'Tq', 'Sr', 'N']);
const COLOR_WORDS = new Set(['BEYAZ', 'SIYAH', 'KIRMIZI', 'MAVI', 'SARI', 'YESIL', 'KAHVE', 'KAHVERENGI', 'GRI', 'TURUNCU',
  'MOR', 'PEMBE', 'LACIVERT', 'WHITE', 'BLACK', 'RED', 'BLUE', 'YELLOW', 'GREEN', 'BROWN', 'GREY', 'GRAY', 'ORANGE',
  'VIOLET', 'PURPLE', 'PINK', 'NATURAL', 'SHIELD']);
const NA = new Set(['-', '–', 'N/A', 'NA', '/']);

const s = (v) => (v == null ? '' : String(v).trim());
const ref = (r) => ({ tableId: r.tableId, rowIndex: r.rowIndex });
const label = (r) => `${s(r.from) || '?'} → ${s(r.to) || '?'}${s(r.code) ? ` (${s(r.code)})` : ''}`;

export function parseAddress(a) {
  const raw = s(a);
  if (!raw) return { raw, node: '', pin: '', kind: 'empty', valid: false };
  const valid = ADDR_RE.test(raw);
  const parts = raw.split('/');
  if (!valid || parts.length < 2) return { raw, node: raw, pin: '', kind: 'node', valid };
  const last = parts[parts.length - 1];
  // "A/CN12-3": the dash gives the pin (user's convention)
  const dash = DASH_PIN_RE.exec(last);
  if (dash) return { raw, node: parts.slice(0, -1).concat(dash[1]).join('/'), pin: dash[2], kind: 'connector', valid };
  const box = boxOf(parts);
  if (box) return { raw, node: parts.slice(0, -1).join('/'), pin: last, kind: 'connector', valid, box };
  if (parts.length === 2) {
    if (SPLICE_RE.test(last)) return { raw, node: raw, pin: '', kind: 'splice', valid };
    if (TERMINAL_RE.test(last)) return { raw, node: raw, pin: '', kind: 'terminal', valid };
    if (/CN|^X\d/i.test(last)) return { raw, node: raw, pin: '', kind: 'connector', valid };
    return { raw, node: raw, pin: '', kind: 'node', valid };
  }
  return { raw, node: parts.slice(0, -1).join('/'), pin: last, kind: 'connector', valid };
}

export function parseSize(v) {
  const t = s(v);
  if (!t || NA.has(t.toUpperCase())) return null;
  const m = t.replace(/\s+/g, '').match(/^(\d+(?:[.,]\d+)?)(?:mm²|mm2|mm\^2|mm|qmm)?$/i);
  return m ? parseFloat(m[1].replace(',', '.')) : NaN;
}

function colorKnown(c) {
  const t = s(c);
  if (!t || NA.has(t.toUpperCase())) return true;
  if (COLOR_WORDS.has(t.toUpperCase().replace(/[İı]/g, 'I'))) return true;
  return t.split(/[\/\-+ ]/).filter(Boolean).every((part) => {
    if (COLOR_WORDS.has(part.toUpperCase())) return true;
    const toks = part.match(/[A-Z][a-z]?/g);
    return !!toks && toks.join('') === part && toks.every((k) => COLOR_TOKENS.has(k));
  });
}

const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function usable(rows) {
  return (rows || []).filter((r) => r && ['from', 'to', 'color', 'size', 'type', 'code'].some((k) => s(r[k])));
}

// ---------- nets (union-find over addresses; a wire joins its two ends, a splice is a node) ----------
export function nets(rows) {
  rows = usable(rows);
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const add = (x) => { if (!parent.has(x)) parent.set(x, x); };
  for (const r of rows) {
    const a = s(r.from), b = s(r.to);
    if (a) add(a); if (b) add(b);
    if (a && b) parent.set(find(a), find(b));
  }
  const groups = new Map();
  for (const addr of parent.keys()) {
    const root = find(addr);
    if (!groups.has(root)) groups.set(root, { addresses: [], rowRefs: [] });
    groups.get(root).addresses.push(addr);
  }
  for (const r of rows) {
    const a = s(r.from) || s(r.to);
    if (a) groups.get(find(a)).rowRefs.push(ref(r));
  }
  return [...groups.values()]
    .map((g) => ({ ...g, addresses: g.addresses.sort(natural) }))
    .sort((x, y) => natural(x.addresses[0], y.addresses[0]))
    .map((g, i) => ({ id: i + 1, ...g }));
}


// ---------- net potentials (12V, 5V, GND...) ----------
// Sources, strongest first: the user's rules, chassis terminals (A/T9 = GND), voltage labels in wire codes.
// Plain numbers are never read as voltages, because wire codes are usually numbers: DIN terminal names
// count only with a prefix (KL30, Kl.15, CL31).
const GND_WORDS = new Set(['GND', 'GROUND', 'SASE', 'SAS', 'CHASSIS', 'EARTH', 'MASSE', 'MASS', 'PE', '0V', 'B-', '-B', 'BAT-', 'AGND', 'DGND', 'PGND']);
const DIN = { 30: 'BAT+', 31: 'GND', 15: 'KONTAK', 50: 'MARS', '15A': 'KONTAK', '30A': 'BAT+' };

function trUpper(t) {
  return t.toUpperCase().replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G').replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C');
}

// "12V", "+12V", "12 VDC", "3V3", "5V_SENS", "GND_ECU", "ŞASE", "KL30", "+B" -> normalised potential or null
export function potentialFromLabel(v) {
  const t = trUpper(s(v)).replace(/\s+/g, '');
  if (!t) return null;
  const first = t.split(/[_\-.\/:]/).filter(Boolean)[0] || t;
  for (const cand of [t, first]) {
    if (GND_WORDS.has(cand) || /^(A|D|P)?GND\d*$/.test(cand) || /^SASE\d*$/.test(cand)) return 'GND';
    if (/^(\+B|B\+|BAT\+?|VBAT|UBAT)$/.test(cand)) return 'BAT+';
    let m = cand.match(/^(?:KL|CL|KL\.|TERM)\.?(30A?|31|15A?|50)$/);
    if (m) return DIN[m[1]];
    m = cand.match(/^\+?(\d{1,3})V(\d)$/);                       // 3V3
    if (m) return `${m[1]}.${m[2]}V`;
    m = cand.match(/^\+?(\d{1,3}(?:[.,]\d+)?)V(?:DC)?$/);        // 12V, +24V, 5VDC
    if (m) return `${m[1].replace(',', '.')}V`;
    m = cand.match(/^V(\d{1,3})$/);                               // V12
    if (m) return `${m[1]}V`;
  }
  return null;
}

function normPotential(p) {
  const n = potentialFromLabel(p);
  return n || s(p).toUpperCase();
}

function ruleMatcher(pattern) {
  const p = s(pattern);
  const re = p.match(/^\/(.+)\/([a-z]*)$/);
  if (re) { try { return new RegExp(re[1], re[2].includes('i') ? re[2] : re[2] + 'i'); } catch (e) { return null; } }
  const esc = p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${esc}$`, 'i');
}

function compileRules(rules) {
  return (Array.isArray(rules) ? rules : [])
    .filter((r) => r && s(r.pattern) && s(r.potential) && ['address', 'code', 'color'].includes(r.field))
    .map((r) => ({ ...r, re: ruleMatcher(r.pattern), pot: normPotential(r.potential) }))
    .filter((r) => r.re);
}

// Default colour hints: red mostly 12V, black (written BL here, not blue) mostly GND. A hint, not a fact.
export const DEFAULT_COLOR_HINTS = [
  { color: 'R', potential: '12V' }, { color: 'KIRMIZI', potential: '12V' }, { color: 'RED', potential: '12V' },
  { color: 'BL', potential: 'GND' }, { color: 'SIYAH', potential: 'GND' }, { color: 'BLACK', potential: 'GND' },
  { color: 'WR', potential: '5V' }, { color: 'RW', potential: '5V' },   // red-white = 5V (user's rule)
  // yellow = 12V straight from the battery (T30), red = 12V after the ignition (T15) (user's rule, 2026-12-25);
  // twisted wires are left out, since CAN_HIGH is yellow too
  { color: 'Y', potential: '12V' }, { color: 'SARI', potential: '12V' }, { color: 'YELLOW', potential: '12V' },
];
// which kind of 12V a wire colour points to: 'bat' (yellow, always on) or 'ign' (red, after the ignition)
export function supplyOfColor(color) {
  const c = trUpper(s(color)).replace(/\s+/g, '');
  if (c === 'Y' || c === 'SARI' || c === 'YELLOW') return 'bat';
  if (c === 'R' || c === 'KIRMIZI' || c === 'RED') return 'ign';
  return '';
}
// User's rule (2026-12-27): cables of 6 mm² and above are ANV and only red or black. Red there is just the plus line and
// does not say battery or ignition; black is ground. Below 6 mm², or when the size cannot be read, the colour rules above hold.
export const THICK_FROM = 6;
export const isThick = (size) => parseSize(size) >= THICK_FROM;
const thickColor = (color) => {
  const c = trUpper(s(color)).replace(/\s+/g, '');
  return /^(R|KIRMIZI|RED)$/.test(c) ? 'red' : /^(BL|SIYAH|BLACK)$/.test(c) ? 'black' : '';
};
const TWIST_CODE_RE = /^(TWS?|TP|TWIST|BURGU)[\s\-_.]*\d/i;

function colorHintMap(hints) {
  const m = new Map();
  for (const h of (hints === false ? [] : Array.isArray(hints) ? hints : DEFAULT_COLOR_HINTS)) {
    if (h && s(h.color) && s(h.potential)) m.set(trUpper(s(h.color)).replace(/\s+/g, ''), normPotential(h.potential));
  }
  return m;
}

export function potentials(rows, potentialRules = [], { colorHints, terminalNames } = {}) {
  rows = usable(rows);
  const rules = compileRules(potentialRules);
  const hints = colorHintMap(colorHints);
  const wireHints = [];
  const canNets = new Set();   // nets with a yellow twisted wire: that line is CAN_HIGH, so a yellow wire on it without a TWS code is not battery
  const all = nets(rows);
  const byAddress = {};
  for (const n of all) for (const a of n.addresses) byAddress[a] = n.id;
  const info = new Map(all.map((n) => [n.id, { srcs: [] }]));
  const add = (id, potential, why, detail) => {
    if (id == null || !potential) return;
    const list = info.get(id).srcs;
    if (!list.some((x) => x.potential === potential && x.detail === detail)) list.push({ potential, why, detail });
  };
  for (const n of all) {
    for (const a of n.addresses) {
      for (const r of rules) if (r.field === 'address' && r.re.test(a)) add(n.id, r.pot, 'rule', `${a} (kural: ${r.pattern})`);
      if (parseAddress(a).kind === 'terminal') {
        const role = terminalRole(a, terminalNames);
        if (role === 'GND') add(n.id, 'GND', 'terminal', `${a} (şase terminali)`);
        else if (role) add(n.id, role, 'terminal', `${a} (${s(terminalNames[a])})`);
      }
    }
  }
  for (const r of rows) {
    const id = byAddress[s(r.from) || s(r.to)];
    const code = s(r.code), color = s(r.color);
    for (const ru of rules) {
      if (ru.field === 'code' && code && ru.re.test(code)) add(id, ru.pot, 'rule', `kod ${code} (kural: ${ru.pattern})`);
      if (ru.field === 'color' && color && ru.re.test(color)) add(id, ru.pot, 'rule', `renk ${color} (kural: ${ru.pattern})`);
    }
    const fromCode = potentialFromLabel(code);
    if (fromCode) add(id, fromCode, 'code', `kod ${code}`);
    const twisted = !!r.twisted || TWIST_CODE_RE.test(code);
    const hint = color && !(twisted && supplyOfColor(color) === 'bat') && hints.get(trUpper(color).replace(/\s+/g, ''));
    if (twisted && supplyOfColor(color) === 'bat' && id != null) canNets.add(id);
    const thick = isThick(r.size);
    if (thick && !thickColor(color) && !supplyOfColor(color)) continue;   // a colour thick cables do not have says nothing; yellow is still plus
    if (hint && id != null) wireHints.push({ id, row: r, color, expected: hint, supply: twisted || thick ? '' : supplyOfColor(color), thick });
  }
  // a fuse passes its supply on: side a and side b of one fuse ("C/FA/3a", "C/FA/3b") carry the same voltage
  const fuses = new Map();
  for (const n of all) for (const a of n.addresses) {
    const p = parseAddress(a);
    const m = p.box === 'fuse' && /^(\d+)([AB])$/i.exec(p.pin);
    if (!m) continue;
    const k = `${p.node}/${m[1]}`;
    if (!fuses.has(k)) fuses.set(k, new Set());
    fuses.get(k).add(n.id);
  }
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const [k, ids] of fuses) {
      if (ids.size !== 2) continue;
      const [x, y] = [...ids];
      for (const [from, to] of [[x, y], [y, x]]) {
        const src = info.get(from).srcs.filter((q) => q.why !== 'color');
        const pots = [...new Set(src.map((q) => q.potential))];
        // a fuse carries a supply; ground on one side says nothing about the other
        // the voltage crosses the fuse, not its kind: a K15 load does not make the fuse's feed K15
        const pass = pots[0] === 'KONTAK' || pots[0] === 'BAT+' ? '12V' : pots[0];
        if (pots.length === 1 && pots[0] !== 'GND' && !info.get(to).srcs.length) { add(to, pass, 'fuse', `${k} sigortası üzerinden`); changed = true; }
      }
    }
    if (!changed) break;
  }
  const out = all.map((n) => {
    const srcs = info.get(n.id).srcs;
    const pots = [...new Set(srcs.map((x) => x.potential))].sort(natural);
    const splices = n.addresses.filter((a) => parseAddress(a).kind === 'splice');
    const hinted = wireHints.filter((h) => h.id === n.id && !(canNets.has(n.id) && supplyOfColor(h.color) === 'bat'));
    let potential = pots.length === 1 ? pots[0] : null, weak = false;
    const colorPots = [...new Set(hinted.map((h) => h.expected))];
    if (!pots.length && colorPots.length === 1) {          // colour alone: a weak guess
      potential = colorPots[0]; weak = true;
      srcs.push({ potential, why: 'color', detail: `renk ${[...new Set(hinted.map((h) => h.color))].join('/')}${potential !== 'GND' && hinted.every((h) => h.thick) ? `, ${THICK_FROM} mm² ve üstü: artı hat, akü mü kontak mı renginden belli değil` : ''}` });
    }
    // wires whose colour says something else than the net's voltage (or, with no voltage, than each other)
    const colorMismatch = [];
    const same = (want, got) => want === got || (want === '12V' && (got === 'KONTAK' || got === 'BAT+'));   // a red or yellow wire on a KL15 / KL30 line is 12V
    if (pots.length === 1) for (const h of hinted) { if (!same(h.expected, pots[0])) colorMismatch.push({ rowRef: ref(h.row), color: h.color, expected: h.expected }); }
    else if (!pots.length && colorPots.length > 1) for (const h of hinted) colorMismatch.push({ rowRef: ref(h.row), color: h.color, expected: h.expected });
    // which kind of 12V: from DIN names (KL30 / KL15), else from the wire colours (yellow / red)
    let supply = '';
    if (potential === 'BAT+') supply = 'bat';
    else if (potential === 'KONTAK') supply = 'ign';
    else if (/^1[234](\.\d+)?V$/.test(potential || '')) {
      const kinds = new Set(hinted.map((h) => h.supply).filter(Boolean));
      supply = kinds.size === 2 ? 'mix' : [...kinds][0] || '';
    }
    return { ...n, potential, weak, potentials: pots, sources: srcs, conflict: pots.length > 1, splices, colorMismatch, supply,
      supplyWires: hinted.filter((h) => h.supply).map((h) => ({ rowRef: ref(h.row), color: h.color, supply: h.supply })) };
  });
  return { nets: out, byAddress };
}

// ---------- checks ----------
// Cable types that usually carry no wire code (shielded, screened, bus, coax). Others can be added in the UI.
// The UI can pass its own list as options.exemptTypes (glob like '*SHIELD*' or /regex/).
export const DEFAULT_EXEMPT_TYPES = ['*SHIELD*', '*SHLD*', '*EKRAN*', '*(ST)*', '*LIYCY*', '*LIYY*', '*CY', '*CY-*', '*CAN*', 'WKC*', '*TWIST*', '*KOAKS*', '*COAX*'];

function exemptMatcher(list) {
  const res = (Array.isArray(list) ? list : DEFAULT_EXEMPT_TYPES).map((p) => ruleMatcher(p)).filter(Boolean);
  return (r) => { const t = s(r.type); return !!t && res.some((re) => re.test(t)); };
}

export function runChecks(rows, options = {}) {
  rows = usable(rows);
  const exempt = exemptMatcher(options.exemptTypes);
  const exemptJoints = options.exemptJoints !== false;   // wires to a splice or T point need no code
  const issues = [];
  const push = (severity, rule, message, rs, extra) => issues.push({ severity, rule, message, rowRefs: rs.map(ref), ...(extra || {}) });

  // per-row checks
  for (const r of rows) {
    const from = s(r.from), to = s(r.to);
    if (!from || !to) {
      push('error', 'missing-address', `${!from && !to ? 'İki adres de' : !from ? '1. adres' : '2. adres'} eksik: ${label(r)}`, [r]);
    }
    if (from && to && from === to) push('error', 'same-endpoints', `Kablo aynı noktada başlayıp bitiyor: ${from}`, [r]);
    for (const [k, name] of [['color', 'renk'], ['size', 'kesit'], ['type', 'kablo tipi']]) {
      if (!s(r[k])) push('warn', 'missing-field', `${name[0].toUpperCase() + name.slice(1)} eksik: ${label(r)}`, [r]);
    }
    if (!s(r.code) && (from || to) && !exempt(r) && !(exemptJoints && [from, to].some((a) => ['splice', 'terminal'].includes(parseAddress(a).kind)))) {
      push('info', 'missing-code', `Kablo kodu yok: ${label(r)}`, [r]);
    }
    for (const a of [from, to]) {
      if (!a) continue;
      const p = parseAddress(a);
      if (!p.valid && SHIELD_WORD_RE.test(a)) push('info', 'shield-end', `Ekran ucu "${a}" (adres değil): ${label(r)}`, [r]);
      else if (!p.valid) push('error', 'bad-address', `Adres biçimi hatalı: "${a}"`, [r]);
      else if (p.kind === 'connector' && !p.pin) push('warn', 'missing-pin', `Konnektör adresinde pin numarası yok (tek pinli olabilir): ${a}`, [r]);
    }
    const sz = parseSize(r.size);
    if (Number.isNaN(sz)) push('warn', 'bad-size', `Kesit okunamadı: "${s(r.size)}" (${label(r)})`, [r]);
    else if (sz != null && !STD_SIZES.some((v) => Math.abs(v - sz) < 1e-6)) push('warn', 'bad-size', `Standart dışı kesit: ${s(r.size)} (${label(r)})`, [r]);
    if (!colorKnown(r.color)) push('warn', 'unknown-color', `Bilinmeyen renk kodu: "${s(r.color)}" (${label(r)})`, [r]);
  }

  // same pin on more than one wire (splices / terminals are meant to take several wires)
  const byAddr = new Map();
  for (const r of rows) {
    for (const a of new Set([s(r.from), s(r.to)])) {
      if (!a) continue;
      if (!byAddr.has(a)) byAddr.set(a, []);
      byAddr.get(a).push(r);
    }
  }
  for (const [a, rs] of byAddr) {
    const p = parseAddress(a);
    if (p.box && p.pin) {
      // fuse box / relay module: up to two wires may go straight into one pin; more need a splice (user's rule)
      const parts = a.split('/'), bi = parts.findIndex((x) => BOX_RE.test(x));
      const role = boxPinRole(p.box, parts.slice(bi + 1).join('/'));
      const detail = { addr: a, role: role ? role.name : '', wires: rs.map((r) => ({ code: s(r.code), color: s(r.color), size: s(r.size), other: s(r.from) === a ? s(r.to) : s(r.from) })) };
      const what = `${a} (${BOX_TR[p.box]}${role ? ', ' + role.name : ''})`;
      if (!role) push('warn', 'box-pin-role', `${what}: pin adı ${p.box === 'relay' ? 'röle düzenine (30, 85, 86, 87, 87a)' : 'sigorta düzenine (1a, 1b…)'} uymuyor`, rs, { detail });
      if (rs.length > 2) push('error', 'pin-reused', `${what} pinine ${rs.length} kablo doğrudan bağlı; en fazla 2 kablo doğrudan bağlanabilir, fazlası splice ile bağlanmalı: ${rs.map(label).join(', ')}`, rs, { detail });
      else if (rs.length === 2) push('info', 'box-pin-double', `${what} pinine 2 kablo bağlı (izinli): ${rs.map(label).join(', ')}`, rs, { detail });
    } else if (rs.length > 1 && p.kind === 'connector' && p.pin) {
      push('error', 'pin-reused', `${a} pini ${rs.length} kabloda kullanılıyor: ${rs.map(label).join(', ')}`, rs);
    }
    if (rs.length === 1 && p.kind === 'splice') push('warn', 'splice-single', `${a} splice üzerinde yalnızca bir kablo var: ${label(rs[0])}`, rs);
  }

  boxTerminalNames = options.terminalNames || null;
  boxChecks(rows, options.boxInfo || {}, push, options.ampTable);

  // duplicate wire codes: across different nets = error, inside one net = probably a signal name
  const allNets = nets(rows);
  const netOf = new Map();
  for (const n of allNets) for (const a of n.addresses) netOf.set(a, n.id);
  const rowsOfNet = new Map();
  for (const r of rows) {
    const id = netOf.get(s(r.from) || s(r.to));
    if (id == null) continue;
    if (!rowsOfNet.has(id)) rowsOfNet.set(id, []);
    rowsOfNet.get(id).push(r);
  }
  const byCode = new Map();
  for (const r of rows) {
    const c = s(r.code);
    if (!c) continue;
    if (!byCode.has(c)) byCode.set(c, []);
    byCode.get(c).push(r);
  }
  for (const [c, rs] of byCode) {
    if (rs.length < 2) continue;
    if (CABLE_SPEC_RE.test(c)) { push('info', 'cable-code', `"${c}" ${rs.length} kabloda: kablo tanımına benziyor, kablo kodu sayılmadı`, rs); continue; }
    if (rs.length === 2 && (PAIR_CODE_RE.test(c) || (rs[0].tableId === rs[1].tableId && Math.abs(rs[0].rowIndex - rs[1].rowIndex) === 1
      && ((rs[0].twisted && rs[1].twisted) || rs.some(isShield))))) {
      push('info', 'pair-code', `"${c}" çiftin iki kablosunda: ${rs.map(label).join(', ')}`, rs); continue;
    }
    const ids = new Set(rs.map((r) => netOf.get(s(r.from) || s(r.to))));
    if (ids.size === 1) push('warn', 'shared-code', `"${c}" kodu aynı hattaki ${rs.length} kabloda (sinyal adı olabilir)`, rs);
    else push('error', 'duplicate-code', `"${c}" kablo kodu ${rs.length} satırda: ${rs.map(label).join(', ')}`, rs);
  }

  // same two end points twice
  const byPair = new Map();
  for (const r of rows) {
    const a = s(r.from), b = s(r.to);
    if (!a || !b || a === b) continue;
    const key = [a, b].sort().join('\u0000');
    if (!byPair.has(key)) byPair.set(key, []);
    byPair.get(key).push(r);
  }
  for (const all of byPair.values()) {
    const rs = all.filter((r) => !isShield(r));   // a coax core and its screen share both ends
    if (rs.length > 1) push('warn', 'duplicate-wire', `${s(rs[0].from)} ile ${s(rs[0].to)} arasında ${rs.length} kablo var`, rs);
  }

  // twisted pairs named by code (TWS-3 = pair 3): the two wires of a pair, with the same size
  const byPairCode = new Map();
  for (const r of rows) {
    const c = s(r.code);
    if (!PAIR_CODE_RE.test(c)) continue;
    const k = c.toUpperCase().replace(/[\s\-_.]+/g, '');
    if (!byPairCode.has(k)) byPairCode.set(k, []);
    byPairCode.get(k).push(r);
  }
  for (const rs of byPairCode.values()) {
    if (rs.length !== 2) { push('warn', 'twisted-unpaired', `Twisted kablo çifti ${s(rs[0].code)}: ${rs.length} kablo var, 2 olmalı (${rs.map(label).join(', ')})`, rs); continue; }
    const a = parseSize(rs[0].size), b = parseSize(rs[1].size);
    if (a != null && b != null && !Number.isNaN(a) && !Number.isNaN(b) && a !== b) push('warn', 'twisted-mismatch', `Twisted kablo çifti ${s(rs[0].code)} kesitleri farklı: ${s(rs[0].size)} / ${s(rs[1].size)}`, rs);
  }
  // twisted rows marked by a note come in pairs of neighbouring rows of one table
  const byTable = new Map();
  for (const r of rows) {
    if (PAIR_CODE_RE.test(s(r.code))) continue;   // handled by their pair code above
    if (!byTable.has(r.tableId)) byTable.set(r.tableId, []);
    byTable.get(r.tableId).push(r);
  }
  for (const rs of byTable.values()) {
    rs.sort((a, b) => a.rowIndex - b.rowIndex);
    let run = [];
    const flush = () => {
      if (run.length % 2 === 1) push('warn', 'twisted-unpaired', `Twisted kablo çifti eksik: ${run.map(label).join(', ')}`, run);
      for (let i = 0; i + 1 < run.length; i += 2) {
        const a = parseSize(run[i].size), b = parseSize(run[i + 1].size);
        if (a != null && b != null && !Number.isNaN(a) && !Number.isNaN(b) && a !== b) {
          push('warn', 'twisted-mismatch', `Twisted kablo çiftinin kesitleri farklı: ${s(run[i].size)} / ${s(run[i + 1].size)}`, [run[i], run[i + 1]]);
        }
      }
      run = [];
    };
    for (const r of rs) {
      if (r.twisted && (!run.length || r.rowIndex === run[run.length - 1].rowIndex + 1)) run.push(r);
      else { flush(); if (r.twisted) run.push(r); }
    }
    flush();
  }

  // two pins of one connector in the same net (a bridge, or a short)
  const boxNodes = new Map();
  for (const n of allNets) {
    const byConn = new Map();
    for (const a of n.addresses) {
      const p = parseAddress(a);
      if (p.kind !== 'connector' || !p.pin) continue;
      if (!byConn.has(p.node)) byConn.set(p.node, []);
      byConn.get(p.node).push(p.pin);
      if (p.box) boxNodes.set(p.node, p.box);
    }
    for (const [conn, pins] of byConn) {
      if (pins.length < 2) continue;
      const rs = rowsOfNet.get(n.id) || [];
      // fuse inputs fed from one bus, or a relay's 30 and 86 on one supply, are usual
      if (boxNodes.has(conn)) { push('info', 'box-bridged', `${conn} (${BOX_TR[boxNodes.get(conn)]}): ${pins.sort(natural).join(', ')} pinleri aynı beslemede`, rs); continue; }
      push('warn', 'pins-bridged', `${conn} konnektöründe ${pins.sort(natural).join(', ')} pinleri aynı hatta (köprü mü, kısa devre mi?)`, rs);
    }
  }

  // two different potentials on one net: a short circuit (or a wrong label / rule)
  const pot = potentials(rows, options.potentialRules, options);
  for (const n of pot.nets) {
    const rs = rowsOfNet.get(n.id) || [];
    if (n.conflict) {
      const why = n.potentials.map((p) => `${p} (${n.sources.filter((x) => x.potential === p).map((x) => x.detail).slice(0, 3).join(', ')})`).join(' ve ');
      if (n.splices.length) push('error', 'potential-splice', `${n.splices.join(', ')} splice üzerinden iki farklı voltaj birleşiyor: ${why}`, rs);
      else push('error', 'potential-short', `Aynı hatta iki farklı voltaj, kısa devre: ${why}`, rs);
    }
    if (n.colorMismatch.length) {
      const mm = n.colorMismatch.map((m) => `${m.color} (${m.expected} beklenirdi)`);
      const rowsMm = n.colorMismatch.map((m) => rows.find((r) => r.tableId === m.rowRef.tableId && r.rowIndex === m.rowRef.rowIndex)).filter(Boolean);
      const head = n.potentials.length === 1 ? `Hat ${n.potentials[0]}` : 'Hatta farklı renkler';
      push('warn', 'potential-color', `${head}, renge göre beklenen voltajla uyuşmuyor: ${[...new Set(mm)].join(', ')} (${rowsMm.map(label).slice(0, 3).join(', ')}${rowsMm.length > 3 ? '…' : ''})`, rowsMm);
    }
  }
  // 6 mm² and above: ANV cable, red or black (user's rule). One note for the whole harness.
  {
    const thick = rows.filter((r) => isThick(r.size) && !isShield(r));
    const col = thick.filter((r) => s(r.color) && !NA.has(s(r.color).toUpperCase()) && !thickColor(r.color));
    const typ = thick.filter((r) => /^FLRY/i.test(s(r.type)));
    const list = (rs, f) => `${rs.slice(0, 6).map((r) => `${s(r.from) || '?'} → ${s(r.to) || '?'} ${s(r[f])}`).join(', ')}${rs.length > 6 ? '…' : ''}`;
    const parts = [];
    if (col.length) parts.push(`${col.length} kabloda başka renk (${list(col, 'color')})`);
    if (typ.length) parts.push(`${typ.length} kabloda FLRY tipi (${list(typ, 'type')})`);
    if (parts.length) push('info', 'thick-cable', `${THICK_FROM} mm² ve üstü ANV, kırmızı/siyah olmalı: ${parts.join('; ')}`, thick.filter((r) => col.includes(r) || typ.includes(r)));
  }
  if (options.info) {
    const unknown = new Map();
    for (const n of pot.nets) {
      if (n.potentials.length) continue;
      for (const a of n.addresses) {
        const p = parseAddress(a);
        if (p.kind !== 'connector') continue;
        if (!unknown.has(p.node)) unknown.set(p.node, { pins: [], rows: [] });
        unknown.get(p.node).pins.push(p.pin || '?');
        unknown.get(p.node).rows.push(...(rowsOfNet.get(n.id) || []).filter((r) => s(r.from) === a || s(r.to) === a));
      }
    }
    for (const [conn, u] of [...unknown].sort((a, b) => natural(a[0], b[0]))) {
      push('info', 'potential-unknown', `${conn}: ${u.pins.length} pinin voltajı bilinmiyor (${u.pins.sort(natural).slice(0, 12).join(', ')}${u.pins.length > 12 ? '…' : ''})`, u.rows);
    }
  }

  pinCountChecks(rows, options.pinCounts, push);
  labelChecks(rows, options.drawingLabels, push);
  markOptions(rows, issues, options.optionConns);
  const order = { error: 0, warn: 1, info: 2 };
  return issues.sort((a, b) => order[a.severity] - order[b.severity]);
}

// Option connectors (fitted only on some machines but drawn on every harness): an issue whose wires all
// touch an option connector becomes an "Opsiyon" note instead of an error or warning.
function markOptions(rows, issues, optionConns) {
  const set = new Set((optionConns || []).map((c) => s(c).replace(/\s+/g, '').toLocaleUpperCase('tr-TR')).filter(Boolean));
  if (!set.size) return;
  const byRef = new Map(rows.map((r) => [`${r.tableId}|${r.rowIndex}`, r]));
  const touches = (r) => [r.from, r.to].some((a) => {
    const p = parseAddress(a);
    const node = s(p.node).replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
    return set.has(node) || set.has(node.replace(/^.*\//, ''));
  });
  for (const i of issues) {
    const rs = (i.rowRefs || []).map((x) => byRef.get(`${x.tableId}|${x.rowIndex}`)).filter(Boolean);
    if (!rs.length || !rs.every(touches)) continue;
    i.option = true;
    if (i.severity !== 'info') { i.optionSeverity = i.severity; i.severity = 'info'; }
    i.message = 'Opsiyon: ' + i.message;
  }
}

// ---------- connector / pin usage ----------
const RELAY_TERM_NAMES = ['30', '85', '86', '87', '87a'];
const RELAY_TERM_KEYS = ['30', '85', '86', '87', '87A'];
export function summary(rows, options = {}) {
  rows = usable(rows);
  const pot = potentials(rows, options.potentialRules, options);
  const potOf = (a) => pot.nets[pot.byAddress[a] - 1]?.potential ?? null;
  const nodes = new Map();
  const get = (name, kind) => {
    if (!nodes.has(name)) nodes.set(name, { name, kind, pins: new Map(), wireCount: 0, potential: null });
    return nodes.get(name);
  };
  for (const r of rows) {
    for (const a of new Set([s(r.from), s(r.to)])) {
      if (!a) continue;
      const p = parseAddress(a);
      const n = get(p.node || a, p.kind === 'empty' ? 'node' : p.kind);
      if (p.box) n.box = p.box;
      n.wireCount++;
      if (p.pin) {
        if (!n.pins.has(p.pin)) n.pins.set(p.pin, { rowRefs: [], potential: potOf(a) });
        n.pins.get(p.pin).rowRefs.push(ref(r));
      } else if (p.kind === 'splice' || p.kind === 'terminal') n.potential = potOf(a);
    }
  }
  return [...nodes.values()]
    .map((n) => {
      const pins = [...n.pins.entries()].map(([pin, v]) => ({ pin, rowRefs: v.rowRefs, potential: v.potential })).sort((a, b) => natural(a.pin, b.pin));
      const have = new Set(pins.map((p) => keyOf(p.pin)));
      let maxPin = null;
      const missingPins = [];
      // relays (in a module "C/RA/1", or a single relay whose pins are all relay terminals): the free pins are the
      // unused terminals of 30, 85, 86, 87, 87a; numbers like 87 are names, not a count
      const relayTerms = pins.length && [...have].every((p) => RELAY_TERM_KEYS.includes(p));
      if (n.box === 'relay' || (n.kind === 'connector' && relayTerms && have.size >= 3)) {
        for (const t of RELAY_TERM_NAMES) if (!have.has(keyOf(t))) missingPins.push(t);
      } else if (n.box === 'fuse') {
        // fuse box: every slot up to the largest one has an input (a) and an output (b)
        const slots = [...have].map((p) => /^(\d{1,3})[AB]$/.exec(p)).filter(Boolean).map((m) => Number(m[1]));
        const top = slots.length ? Math.max(...slots) : 0;
        if (top <= 60) for (let i = 1; i <= top; i++) for (const sd of ['a', 'b']) if (!have.has(`${i}${sd.toUpperCase()}`)) missingPins.push(`${i}${sd}`);
      } else {
        const nums = pins.map((p) => p.pin).filter((p) => /^\d+$/.test(p)).map(Number);
        maxPin = nums.length ? Math.max(...nums) : null;
        if (maxPin != null && maxPin <= 200) for (let i = 1; i <= maxPin; i++) if (!nums.includes(i)) missingPins.push(i);
      }
      return { name: n.name, kind: n.kind, ...(n.box ? { box: n.box } : {}), potential: n.potential, pins, pinCount: pins.length, wireCount: n.wireCount, maxPin, missingPins };
    })
    .sort((a, b) => natural(a.name, b.name));
}

// ---------- several files at once ----------
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function checkFiles(files, options = {}) {
  return (files || []).map(({ fileId, rows }) => {
    const t0 = now();
    const tagged = (rows || []).map((r) => ({ ...r, fileId }));
    const issues = runChecks(tagged, options).map((i) => ({ ...i, rowRefs: i.rowRefs.map((x) => ({ ...x, fileId })) }));
    const sum = summary(tagged, options);
    const netList = potentials(tagged, options.potentialRules, options).nets.map((n) => ({ id: n.id, potential: n.potential, weak: n.weak, conflict: n.conflict, addresses: n.addresses }));
    return { fileId, issues, summary: sum, nets: netList, stats: { rows: tagged.length,
      errors: issues.filter((i) => i.severity === 'error').length,
      warns: issues.filter((i) => i.severity === 'warn').length, ms: Math.round((now() - t0) * 10) / 10 } };
  });
}

// ---------- worker protocol ----------
// request : { id, op: 'runChecks' | 'summary' | 'nets' | 'potentials' | 'checkFiles', rows?, files?, options? }
//           options = { potentialRules?, colorHints?, info? }
// response: { id, ok: true, result } or { id, ok: false, error }
export function handleMessage(msg) {
  const { id, op } = msg || {};
  const options = msg?.options || {};
  try {
    const call = {
      runChecks: () => runChecks(msg.rows, options),
      summary: () => summary(msg.rows, options),
      nets: () => nets(msg.rows),
      potentials: () => potentials(msg.rows, options.potentialRules, options),
      checkFiles: () => checkFiles(msg.files, options),
    }[op];
    if (!call) throw new Error(`unknown op: ${op}`);
    return { id, ok: true, result: call() };
  } catch (e) {
    return { id, ok: false, error: String((e && e.message) || e) };
  }
}

// When loaded as a module Web Worker, answer messages; on the main thread and in Node this does nothing.
if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = (ev) => self.postMessage(handleMessage(ev.data));
}

// ---------------------------------------------------------------- pin count from the connector list
// pinCounts: { 'M/CN117': { max: 12, note: '12→9' } }; a numeric pin above max is a warning (once per pin)
function pinCountChecks(rows, pinCounts, push) {
  if (!pinCounts) return;
  const K = (v) => s(v).replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
  const lim = new Map(Object.entries(pinCounts).map(([k, v]) => [K(k), v]));
  if (!lim.size) return;
  const seen = new Map();
  for (const r of rows) for (const a of [r.from, r.to]) {
    const p = parseAddress(a);
    if (p.kind !== 'connector' || !p.pin || p.box) continue;
    const c = lim.get(K(p.node)); const n = Number(p.pin);
    if (!c || !(c.max > 0) || !Number.isInteger(n) || n <= c.max) continue;
    const key = K(p.node) + '/' + n;
    if (!seen.has(key)) seen.set(key, { node: p.node, n, c, rs: [] });
    seen.get(key).rs.push(r);
  }
  for (const { node, n, c, rs } of seen.values()) push('warn', 'pin-over-count', `${node}/${n}: konnektör listesinde ${node} ${c.note || c.max} pinli, ${n}. pin yok`, rs);
}

// ---------------------------------------------------------------- drawing labels vs pin list
// drawingLabels: [{ text, x, y }] = connector / splice / ground labels on the drawing (outside the pin tables).
// A label whose point has no row in the pin list is a warning. When the same CN/S/T number exists in the list with
// another prefix (drawing H/CN4, list M/CN4), those labels are reported together as one prefix mismatch.
export const LABEL_RE = /^([A-Z]{1,3}(?:-[A-Z]{1,3})?)\/(CN\d+[A-Z]?|S\d+|T\d+)$/;
function labelChecks(rows, labels, push) {
  if (!labels?.length) return;
  const nodes = new Set();
  for (const r of rows) for (const a of [r.from, r.to]) { const p = parseAddress(a); if (p.node) nodes.add(p.node.toUpperCase()); }
  if (!nodes.size) return;
  const byTail = new Map();
  for (const n of nodes) { const m = LABEL_RE.exec(n); if (m) { if (!byTail.has(m[2])) byTail.set(m[2], []); byTail.get(m[2]).push(n); } }
  const seen = new Set(), groups = new Map();
  for (const l of labels) {
    const t = s(l.text).toUpperCase(), m = LABEL_RE.exec(t);
    if (!m || nodes.has(t) || seen.has(t)) continue;
    seen.add(t);
    const alt = byTail.get(m[2]) || [];
    if (alt.length === 1) {
      const to = alt[0], k = `${m[1]}>${LABEL_RE.exec(to)[1]}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({ label: t, to, x: l.x, y: l.y });
    } else push('warn', 'label-missing', `Çizimde ${t} etiketi var, pin listesinde bu adres geçmiyor`, [], { at: [l.x, l.y], labels: [t] });
  }
  for (const list of groups.values()) {
    list.sort((a, b) => natural(a.label, b.label));
    const ex = list.slice(0, 3).map((x) => `${x.label} → ${x.to}`).join(', ');
    const msg = list.length === 1 ? `Çizimde ${list[0].label} yazıyor, pin listesinde ${list[0].to} olarak geçiyor`
      : `Çizimde ${list.length} etiket pin listesinden farklı ön ekle yazılmış (${ex}${list.length > 3 ? '…' : ''})`;
    push('warn', 'label-prefix', msg, [], { at: [list[0].x, list[0].y], labels: list.map((x) => x.label) });
  }
}

// ---------------------------------------------------------------- fuse boxes and relay modules
// Largest fuse for a wire size: FLRY-B table (src/flryb.js), user-editable, passed in as options.ampTable.
export const MAX_FUSE_FOR_SIZE = FLRYB_DEFAULT.map((r) => [r.mm, r.a]);
export const maxFuseFor = (size, table) => flrybMax(size, table || FLRYB_DEFAULT);
const keyOf = (v) => s(v).replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
// "C/FA/3a" -> { box: 'C/FA', kind: 'fuse', slot: '3', term: 'A' };  "C/RA/1/86" -> { box: 'C/RA', kind: 'relay', slot: '1', term: '86' }
export function boxSlot(addr) {
  const parts = keyOf(addr).split('/');
  const i = parts.findIndex((x) => BOX_RE.test(x));
  if (i < 0) return null;
  const kind = parts[i][0] === 'F' ? 'fuse' : 'relay';
  const rest = parts.slice(i + 1).join('/');
  const m = kind === 'fuse' ? /^(\d{1,3})([AB])$/.exec(rest) : /^(\d{1,3})\/(30|85|86|87A?)$/.exec(rest);
  return m ? { box: parts.slice(0, i + 1).join('/'), kind, slot: m[1], term: m[2] } : null;
}
let boxTerminalNames = null;
const isGroundTerminal = (a) => parseAddress(a).kind === 'terminal' && terminalRole(a, boxTerminalNames) === 'GND';
const isNegative = (other, r) => isGroundTerminal(other) || /^BL$/i.test(s(r.color));
function boxChecks(rows, info, push, ampTable) {
  const info2 = {};
  for (const [k, v] of Object.entries(info || {})) info2[keyOf(k)] = v;
  const slots = new Map(); // "C/FA/3" -> { kind, ends: { A: [{row, other}], ... } }
  for (const r of rows) {
    for (const [a, other] of [[r.from, r.to], [r.to, r.from]]) {
      const b = boxSlot(a);
      if (!b) continue;
      const k = `${b.box}/${b.slot}`;
      if (!slots.has(k)) slots.set(k, { kind: b.kind, ends: {} });
      (slots.get(k).ends[b.term] ||= []).push({ row: r, other: s(other) });
    }
  }
  // user's rule: a = input on the common bus (middle of the panel), b = output to the load (outer side).
  // A box whose b ends share one bus while its a ends go to separate loads is drawn the other way round:
  // one warning for the box, and its loads are read on a.
  const netId = new Map();
  for (const n of nets(rows)) for (const a of n.addresses) netId.set(a, n.id);
  const shared = (box, term) => {
    const cnt = new Map();
    for (const [k, sl] of slots) if (sl.kind === 'fuse' && k.startsWith(box + '/')) for (const e of sl.ends[term] || []) { const id = netId.get(s(e.row.from) === e.other ? s(e.row.to) : s(e.row.from)); if (id != null) cnt.set(id, (cnt.get(id) || 0) + 1); }
    return [...cnt.values()].filter((v) => v > 1).reduce((a, b) => a + b, 0);
  };
  const reversed = new Set();
  for (const box of new Set([...slots].filter(([, sl]) => sl.kind === 'fuse').map(([k]) => k.replace(/\/\d+$/, '')))) {
    const onA = shared(box, 'A'), onB = shared(box, 'B');
    if (onB >= 3 && onB > onA) {
      reversed.add(box);
      const rs = [...slots].filter(([k, sl]) => sl.kind === 'fuse' && k.startsWith(box + '/')).flatMap(([, sl]) => (sl.ends.B || []).map((e) => e.row));
      push('warn', 'fuse-reversed', `${box} sigorta yönü ters: ortak bara b ucunda (${onB} uç), yükler a ucunda. Kural: a giriş (ortak bara), b çıkış (yük)`, rs);
    }
  }
  for (const [k, sl] of slots) {
    const inf = info2[k] || {};
    if (sl.kind === 'fuse') {
      const rev = reversed.has(k.replace(/\/\d+$/, ''));
      const out = (rev ? sl.ends.A : sl.ends.B) || [];
      const amp = Number(inf.amp);
      if (amp > 0 && out.length) {
        const sizes = out.map((e) => parseSize(e.row.size)).filter((v) => v > 0);
        const min = sizes.length ? Math.min(...sizes) : null;
        const lim = maxFuseFor(min, ampTable);
        if (lim != null && amp > lim + 1e-9) {
          push('warn', 'fuse-wire', `${k} sigortası ${amp} A${inf.device ? ` (${inf.device})` : ''}; çıkıştaki (${rev ? 'a, yön ters' : 'b'}) en ince kablo ${s(out.find((e) => parseSize(e.row.size) === min).row.size)}, FLRY-B tablosuna göre bu kesite en fazla ${lim} A sigorta konur`, out.map((e) => e.row));
        }
      }
      for (const e of rev ? [] : sl.ends.A || []) {
        const o = boxSlot(e.other);
        const p = parseAddress(e.other);
        if ((o && o.kind === 'relay' && (o.term === '85' || o.term === '86')) || isGroundTerminal(e.other)) {
          push('info', 'fuse-direction', `${k}a (giriş) ucu ${e.other} noktasına gidiyor; ${isGroundTerminal(e.other) ? 'şase sigortanın girişine bağlanmaz' : 'röle bobini sigortasız beslemeden besleniyor olabilir, genelde b (çıkış) ucuna bağlanır'}`, [e.row]);
        }
      }
    } else if (inf.diode === 'yes') {
      const neg86 = (sl.ends['86'] || []).filter((e) => isNegative(e.other, e.row));
      const pos85 = (sl.ends['85'] || []).filter((e) => !isNegative(e.other, e.row) && /^R$/i.test(s(e.row.color)));
      if (neg86.length || pos85.length) {
        push('warn', 'relay-diode', `${k} diyotlu röle: bobinde 86 artı, 85 eksi olmalı; ${neg86.length ? '86 şaseye/siyah kabloya gidiyor' : '85 kırmızı (besleme) kabloya gidiyor'}`, [...neg86, ...pos85].map((e) => e.row));
      }
    }
  }
}

