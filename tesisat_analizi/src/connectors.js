// Connector descriptions: finds the label of each connector (CN12, M/CN12, X1…), splice (S12) and
// chassis/ground terminal (T200) in the drawing and attaches the nearest description text.
// Used by parser.js (analyzeDrawing). Sources, strongest first:
//   legend  – a separate table with a connector column and a description column
//   block   – a block insert whose attributes hold the id and the description
//   text    – the label text itself carries the description ("CN12 - MOTOR SENSÖRÜ", or a second MTEXT line)
//   nearby  – the closest free text next to the label (below / right first)
// Part numbers (housing, terminal, seal, TPA/CPA, cover) written next to a label, in its block attributes or in
// extra legend columns are collected in `parts`: [{ role, pn, text, source }].
// Output: { 'M/CN12': {id, short, prefix, kind, net, description, parts, x, y, source, confidence, label, used, pins, wires, ambiguous?} }

const ID_RE = /^([A-Z]{1,4})\s*-?\s*(\d{1,4}[A-Z]?)$/;           // CN12, CN-53, S12, T200, X1A
const ID_IN_TEXT = /(?:^|[^A-Z0-9/])((?:[A-Z]{1,3}(?:-[A-Z]{1,3})?\/)?([A-Z]{1,4})\s?-?\s?(\d{1,4}[A-Z]?))(?![A-Z0-9])/;
const CONNECTOR_LETTERS = new Set(['CN', 'X', 'J', 'P', 'K', 'KN', 'CON', 'CONN', 'XS', 'XP', 'B', 'F', 'R', 'H', 'E', 'M', 'Y', 'U', 'Q', 'SW', 'D', 'L']);
const SPLICE_LETTERS = new Set(['S', 'SP', 'SPL', 'EK']);
// user's naming: FA, FB, FC, FD = fuse boxes; RA, RB, RC, RD = relay modules (E..H kept for larger machines)
export const BOX_RE = /^([FR])([A-H])$/;
/** A connector between two harnesses ("C-M/CN1", "SC-C/CN7"). */
export function isBridgeConn(id) { return /^[A-Z]{1,3}-[A-Z]{1,3}\/CN\d/i.test(String(id || '')); }
const ICONS = {
  bridge: ['⇄', 'Tesisat geçişi: başka bir tesisata bağlanan konnektör'],
  splice: ['⊥', 'Splice'], fuse: ['▬', 'Sigorta'], relay: ['▣', 'Röle'],
};
/** Small icon before a name in connector lists: transition, splice, fuse box or relay module; '' for others. */
export function connIconHtml(id, info) {
  const k = isBridgeConn(id) ? 'bridge' : rowKind(id, info);
  const ic = ICONS[k];
  return ic ? `<span class="kIcon k-${k}" title="${ic[1]}">${ic[0]}</span>` : '';
}
/** Row tint for connector lists: 'splice' | 'fuse' | 'relay' | '' (from the id's last part: S12, FA, RB). */
const RELAY_SEG = /^(?:R[A-H]|RE|RL|REL|RLY|RELAY)\d*$/;
const FUSE_SEG = /^(?:F[A-H]|FU|FUSE|F)\d*$/;
const RELAY_PINS = new Set(['30', '85', '86', '87', '87A']);
/**
 * Kind of a node for connector lists (row tint, icon, order): 'splice' | 'fuse' | 'relay' | ''.
 * From the name (C/S4; C/RA, C/RA/1, C/RE/5, M/RE; C/FA, C/FA/3, X/FU2), else from what is known about it:
 * info.pins (85/86/30/87/87a = relay, 1a/1b… = fuse) and info.description ("röle", "sigorta").
 */
export function rowKind(id, info = {}) {
  const parts = String(id || '').toLocaleUpperCase('tr-TR').replace(/İ/g, 'I').split('/');
  const last = parts[parts.length - 1];
  if (/^S\d+$/.test(last)) return 'splice';
  if (/^T\d+$/.test(last)) return '';               // chassis point, whatever its note says
  // the box or relay itself (C/RA, M/RE) or one slot in it (C/RA/1, C/RE/5); never a connector number
  for (const seg of [last, parts.length > 2 ? parts[parts.length - 2] : '']) {
    if (!seg || /^CN\d/.test(seg)) continue;
    if (RELAY_SEG.test(seg)) return 'relay';
    if (FUSE_SEG.test(seg) && seg !== 'F') return 'fuse';
  }
  const pins = [...(info.pins || [])].map((p) => String(p).toUpperCase());
  if (pins.length >= 3 && pins.every((p) => RELAY_PINS.has(p))) return 'relay';
  if (pins.length >= 2 && pins.every((p) => /^\d+[AB]$/.test(p))) return 'fuse';
  const ds = String(info.description || '');
  if (/röle|rolesi|relay/i.test(ds)) return 'relay';
  if (/sigorta|fuse/i.test(ds)) return 'fuse';
  return '';
}
export const BOX_LABEL = { fuse: 'Sigorta kutusu', relay: 'Röle modülü' };
/** Description a splice or chassis point gets when the drawing names nothing else (the UI hides it next to its own tag). */
export const KIND_DESC = { splice: 'Splice', ground: 'Şase' };
// relay modules hold standard 5-pin SPDT relays (with or without diode): 30, 85, 86, 87, 87a.
// fuse boxes: pin "3a" = fuse 3 input side, "3b" = fuse 3 output side (user's convention)
export const RELAY_TERMS = { '30': 'ortak (COM)', '85': 'bobin', '86': 'bobin', '87': 'normalde açık (NO)', '87A': 'normalde kapalı (NC)' };
const RELAY_ORDER = ['30', '85', '86', '87', '87a'];
/** Role of a fuse-box or relay-module pin: { slot, term|side, name } or null when the pin does not follow the convention. */
export function boxPinRole(kind, pin) {
  const p = String(pin || '').trim();
  if (kind === 'fuse') {
    const m = /^(\d{1,3})\s*([ab])$/i.exec(p);
    if (!m) return null;
    const side = m[2].toLowerCase();
    return { slot: m[1], side, name: `Sigorta ${m[1]} · ${side === 'a' ? 'giriş' : 'çıkış'} (${side})` };
  }
  if (kind === 'relay') {
    const m = /^(\d{1,3})\s*\/\s*(\d{2}[a-z]?)$/i.exec(p);
    if (!m) return null;
    const term = m[2].toUpperCase();
    if (!RELAY_TERMS[term]) return null;
    return { slot: m[1], term: m[2], name: `Röle ${m[1]} · ${m[2]} ${RELAY_TERMS[term]}` };
  }
  return null;
}
/** Every pin a fuse box or relay module should have, from the slots seen in the wire list (1..largest slot). */
export function boxExpectedPins(kind, pins) {
  let max = 0;
  for (const p of pins || []) { const r = boxPinRole(kind, p); if (r) max = Math.max(max, Number(r.slot)); }
  if (!max || max > 60) return [];
  const out = [];
  for (let i = 1; i <= max; i++) {
    if (kind === 'fuse') out.push(`${i}a`, `${i}b`);
    else if (kind === 'relay') for (const t of RELAY_ORDER) out.push(`${i}/${t}`);
  }
  return out;
}
const GROUND_LETTERS = new Set(['T', 'GND', 'G', 'SASE', 'CH']);

const ID_HEADER = ['KONNEKTOR', 'KONNEKTORLER', 'CONNECTOR', 'CONNECTORS', 'CN', 'REF', 'REFERANS', 'REFERENCE', 'ETIKET', 'LABEL', 'KOD', 'KODU', 'NO'];
const DESC_HEADER = ['ACIKLAMA', 'ACIKLAMASI', 'DESCRIPTION', 'TANIM', 'TANIMI', 'ADI', 'NAME', 'FONKSIYON', 'FUNCTION', 'GOREV', 'GOREVI', 'KULLANIM', 'YER', 'YERI', 'LOCATION', 'BAGLANTI'];
const ID_TAGS = /^(CN|CONN?|KONN?|REF|ID|NO|KOD|CODE|ETIKET|LABEL|TAG|ISIM|NAME)/;
const DESC_TAGS = /(ACIKLAMA|DESC|TANIM|FUNC|FONK|GOREV|ADI|NAME|NOT|NOTE|YER|LOC|BAGLANTI)/;

// ---- part numbers ----
// role words, most specific first ("CONNECTOR SEAL" is a seal). Text is normalised (Turkish letters -> ASCII, upper case).
const ROLE_RULES = [
  ['seal', /(^|[^A-Z])(SEAL|SEALS|CONTA|CONTASI|KECE|TAPA|TAPASI|TIKAC|BLIND ?PLUG|DUMMY ?PLUG|CAVITY ?PLUG|WIRE ?SEAL)([^A-Z]|$)/],
  ['lock', /(^|[^A-Z])(TPA|CPA|LOCK|KILIT|KILIDI|WEDGE|SECONDARY ?LOCK|EMNIYET)([^A-Z]|$)/],
  ['cover', /(^|[^A-Z])(KAPAK|KAPAGI|COVER|BOOT|KILIF|BACK ?SHELL|BACKSHELL|BAGALAK)([^A-Z]|$)/],
  ['terminal', /(^|[^A-Z])(TERMINAL|TERMINALI|TERM|PIN|PINI|KONTAK|CONTACT|PABUC|PABUCU|SOKET ?PIN|DISI ?PIN|ERKEK ?PIN|FEMALE ?PIN|MALE ?PIN)([^A-Z]|$)/],
  ['connector', /(^|[^A-Z])(KONNEKTOR|KONNEKTORU|KONEKTOR|CONNECTOR|HOUSING|GOVDE|GOVDESI|SOKET|SOCKET|PLUG|FIS|FISI|KONN|CONN)([^A-Z]|$)/],
];
const PN_WORDS = /(^|[^A-Z])(P ?\/ ?N|P\.N\.?|PN|PART ?(NO|NR|NUMBER|#)?|PARCA ?(NO|NR|NUMARASI|KODU)?|MALZEME ?(NO|KODU)?|ITEM ?NO|SAP ?(NO|KODU)?|STOK ?(NO|KODU)?)([^A-Z]|$)/;
export const PART_ROLE_LABEL = { connector: 'Konnektör gövdesi', terminal: 'Terminal (pin)', seal: 'Conta / tapa', lock: 'Kilit (TPA/CPA)', cover: 'Kapak', part: 'Parça no' };
const PN_TAG = /(^|_)(PN|P_N|PART|PARCA|MALZEME|MATERIAL|ITEM|SAP|HOUSING|GOVDE|TERM|TERMINAL|PIN|SEAL|CONTA|TPA|CPA|KAPAK|COVER|LOCK|KILIT)/;

/** A token that looks like a part number: 5-32 chars, at least 3 digits, and a hyphen, a letter or 6+ characters. */
export function isPartNo(tok) {
  const t = String(tok || '').replace(/[.,;:]+$/, '');
  if (t.length < 5 || t.length > 32) return false;
  if (!/^[A-Z0-9][A-Z0-9.\-]*[A-Z0-9]$/.test(t)) return false;
  const digits = (t.match(/\d/g) || []).length;
  if (digits < 3) return false;
  if (ID_RE.test(t)) return false;                       // CN170, S1200
  if (/^\d+([.,]\d+)?(V|A|W|MM|M|MM2|AWG)$/.test(t)) return false; // 12.5V, 1250MM
  if (/^\d{1,3}([.,]\d+)$/.test(t)) return false;         // 0.75, 12.50
  if (!/-/.test(t) && !/[A-Z]/.test(t) && t.length < 6) return false;
  return true;
}

/** Role of a text from its words: 'connector' | 'terminal' | 'seal' | 'lock' | 'cover' | ''. */
export function partRole(text) {
  const s = norm(text || '');
  for (const [role, re] of ROLE_RULES) if (re.test(s)) return role;
  return '';
}

/** Part numbers in one text: [{ role, pn, text }]. A role word right before a number names it. */
export function partsInText(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const s = norm(line);
    if (!s) continue;
    const roleAt = [];
    for (const [role, re] of ROLE_RULES) {
      const g = new RegExp(re.source, 'g');
      let m; while ((m = g.exec(s))) { roleAt.push({ role, i: m.index + m[1].length }); g.lastIndex = m.index + 1; }
    }
    roleAt.sort((a, b) => a.i - b.i);
    const tokRe = /[A-Z0-9][A-Z0-9.\-]*/g;
    let m;
    while ((m = tokRe.exec(s))) {
      const tok = m[0].replace(/[.\-]+$/, '');
      if (!isPartNo(tok)) continue;
      // in a "P/N" or "PART" word, P and N are not a part number; neither is something inside an address
      const before = s[m.index - 1] || '';
      if (before === '/') continue;
      const after = s[m.index + m[0].length] || '';
      if (after === '/') continue;
      const prev = roleAt.filter(r => r.i < m.index).pop();
      const role = prev ? prev.role : (roleAt.length === 1 ? roleAt[0].role : '');
      out.push({ role: role || 'part', pn: tok, text: line.trim() });
    }
  }
  return out;
}

// text with its part numbers, P/N words and role words taken out (what is left can be a description)
function stripParts(text) {
  let s = norm(text || '').replace(/\n/g, ' ');
  for (const p of partsInText(text)) s = s.split(p.pn).join(' ');
  s = s.replace(new RegExp(PN_WORDS.source, 'g'), ' ');
  return s.replace(/[\s:=;,()[\]\-–.#]+/g, ' ').trim();
}
// a text that is only part numbers (with their labels), so never a description
function isPartText(text) {
  const parts = partsInText(text);
  if (!parts.length) return false;
  let s = stripParts(text);
  for (const [, re] of ROLE_RULES) s = s.replace(new RegExp(re.source, 'g'), ' ');
  return s.replace(/[^A-Z]/g, '').length < 2;
}
// description without the part numbers (and their "P/N", "GÖVDE:" words) that were written in the same text
const KEYWORDS = [...ROLE_RULES.map(([, re]) => re), PN_WORDS].map(re => /\(\^\|\[\^A-Z\]\)\((.*)\)\(\[\^A-Z\]\|\$\)$/.exec(re.source)[1]).join('|');
function cleanDesc(text) {
  const t = String(text || '');
  const parts = partsInText(t);
  if (!parts.length) return t.trim();
  const n = t.toLocaleUpperCase('tr-TR').replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G').replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C');
  if (n.length !== t.length) return t.split('\n').filter(l => !isPartText(l)).join('\n').trim();
  const cut = new Array(t.length).fill(false);
  for (const p of parts) {
    const re = new RegExp(`(?:(?<![A-Z])(?:${KEYWORDS})\\s*[:=]?\\s*)?${p.pn.replace(/[.\-]/g, '\\$&')}(?![A-Z0-9])`, 'g');
    let m;
    while ((m = re.exec(n))) { for (let i = m.index; i < m.index + m[0].length; i++) cut[i] = true; re.lastIndex = m.index + Math.max(1, m[0].length); }
  }
  let out = '';
  for (let i = 0; i < t.length; i++) out += cut[i] ? ' ' : t[i];
  return out.split('\n').map(l => l.replace(/\s+/g, ' ').replace(/^[\s\/;,:=\-–]+|[\s\/;,:=\-–]+$/g, '').trim()).filter(Boolean).join('\n');
}

// norm() runs hundreds of thousands of times on the same few thousand texts while connectors are matched,
// and the Turkish upper-casing is slow, so results are remembered (cleared when the cache gets large).
const NORM_CACHE = new Map();
export function norm(s) {
  const k = String(s);
  let v = NORM_CACHE.get(k);
  if (v !== undefined) return v;
  v = k.toLocaleUpperCase('tr-TR')
    .replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G').replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C')
    .replace(/[\u2010-\u2015]/g, '-').trim();
  if (NORM_CACHE.size > 50000) NORM_CACHE.clear();
  NORM_CACHE.set(k, v);
  return v;
}

/** Splits a wire-list address like "C-M/CN1/10" into its parts. Returns null when no connector part is found. */
export function parseAddress(addr) {
  const s = norm(addr).replace(/\s+/g, '');
  if (!s) return null;
  const parts = s.split('/');
  for (let i = 0; i < parts.length; i++) {
    // fuse boxes FA..FD ("C/FA/3a": fuse 3, side a) and relay modules RA..RD ("C/RA/1/86": relay 1, pin 86)
    const box = BOX_RE.exec(parts[i]);
    if (box && i + 1 < parts.length) {
      const prefix = parts.slice(0, i).join('/');
      return { conn: prefix ? prefix + '/' + parts[i] : parts[i], short: parts[i], prefix, letters: parts[i], pin: parts.slice(i + 1).join('/'), kind: box[1] === 'F' ? 'fuse' : 'relay' };
    }
    const m = ID_RE.exec(parts[i]);
    // "CN12-3": connector CN12, pin 3 (the dash gives the pin)
    const d = !m && /^([A-Z]{1,4})(\d{1,4}[A-Z]?)-([A-Z0-9]{1,4})$/.exec(parts[i]);
    if (d && kindOf(d[1]) === 'connector') {
      const short = d[1] + d[2];
      const prefix = parts.slice(0, i).join('/');
      return { conn: prefix ? prefix + '/' + short : short, short, prefix, letters: d[1], pin: [d[3]].concat(parts.slice(i + 1)).join('/'), kind: 'connector' };
    }
    if (!m) continue;
    const short = m[1] + m[2];
    const prefix = parts.slice(0, i).join('/');
    return { conn: prefix ? prefix + '/' + short : short, short, prefix, letters: m[1], pin: parts.slice(i + 1).join('/'), kind: kindOf(m[1]) };
  }
  return null;
}

export function kindOf(letters) {
  if (GROUND_LETTERS.has(letters)) return 'ground';
  if (SPLICE_LETTERS.has(letters)) return 'splice';
  if (CONNECTOR_LETTERS.has(letters) || /^C/.test(letters)) return 'connector';
  return 'other';
}

/** Supply / ground net named in a description or label: 'GND', '12V', '5V', '24V'… or ''. */
export function netOf(text) {
  const s = norm(text || '');
  if (/(^|[^A-Z])(GND|SASE|CHASSIS|TOPRAK|EARTH|GROUND)([^A-Z]|$)/.test(s)) return 'GND';
  const v = /(?:^|[^A-Z0-9.,])\+?(\d{1,2}(?:[.,]\d)?)\s?V(?:DC|OLT)?(?![A-Z])/.exec(s);
  if (v) return v[1].replace(',', '.') + 'V';
  return '';
}

/**
 * @param texts internal texts from flatten() (text, cx, cy, h, w, rot, owner, tag)
 * @param tables internal wire tables (bbox, rows)
 * @param inserts [{name, attribs:[text]}]
 */
export function findConnectors(texts, tables, inserts, warnings = []) {
  // 1. connectors used by the wire list
  const used = new Map(); // conn -> entry
  for (const t of tables) {
    for (const r of t.rows || []) {
      for (const side of ['from', 'to']) {
        const a = parseAddress(r[side] || '');
        if (!a) continue;
        let c = used.get(a.conn);
        if (!c) { c = { id: a.conn, short: a.short, prefix: a.prefix, kind: a.kind, pins: new Set(), wires: 0 }; used.set(a.conn, c); }
        if (a.pin) c.pins.add(a.pin);
        c.wires++;
      }
    }
  }
  const byShort = new Map();
  for (const c of used.values()) { if (!byShort.has(c.short)) byShort.set(c.short, []); byShort.get(c.short).push(c); }

  // 2. texts that are not inside a wire table
  const boxes = tables.filter(t => t.bbox).map(t => { const [x0, y0, x1, y1] = t.bbox; const m = (t.h || 2) * 1.5; return [x0 - m, y0 - m, x1 + m, y1 + 6 * (t.h || 2)]; });
  const inBox = t => boxes.some(b => t.cx >= b[0] && t.cx <= b[2] && t.cy >= b[1] && t.cy <= b[3]);
  const free = texts.filter(t => t.text && t.text.trim() && !inBox(t));

  const found = new Map(); // key (conn id or label) -> best hit
  const partsBy = new Map(); // key -> [{role, pn, text, source}]
  const keysOf = (hit) => {
    const targets = hit.prefix ? [used.get(hit.prefix + '/' + hit.short)].filter(Boolean) : (byShort.get(hit.short) || []);
    return { targets, keys: targets.length ? targets.map(t => t.id) : [hit.prefix ? hit.prefix + '/' + hit.short : hit.short] };
  };
  const addParts = (hit, parts, source) => {
    if (!parts || !parts.length) return;
    for (const k of keysOf(hit).keys) {
      if (!partsBy.has(k)) partsBy.set(k, []);
      const list = partsBy.get(k);
      for (const p of parts) {
        const old = list.find(q => q.pn === p.pn);
        if (!old) list.push({ role: p.role || 'part', pn: p.pn, text: p.text || p.pn, source });
        else if (old.role === 'part' && p.role && p.role !== 'part') old.role = p.role;
      }
    }
  };
  const offer = (hit) => {
    // hit: {label, prefix, short, description, x, y, source, confidence, parts?}
    if (hit.parts) addParts(hit, hit.parts, hit.source);
    const { targets, keys } = keysOf(hit);
    const conf = targets.length > 1 ? hit.confidence * 0.85 : hit.confidence;
    for (const k of keys) {
      const prev = found.get(k);
      if (!prev || conf > prev.confidence || (!prev.description && hit.description)) {
        found.set(k, { ...hit, confidence: round2(conf), ambiguous: targets.length > 1 || undefined });
      }
    }
  };

  // ids that are not in the wire list are kept only when they look like a plain connector label (CN…)
  const known = short => byShort.has(short) || /^CN\d/.test(short);
  // 3a. legend tables
  for (const hit of legendHits(free)) if (known(hit.short)) offer(hit);

  // 3b. block attributes
  for (const ins of inserts) {
    const idAtt = ins.attribs.find(a => ID_TAGS.test(norm(a.tag || '')) && ID_RE.test(norm(a.text).replace(/\s+/g, '')))
      || ins.attribs.find(a => ID_RE.test(norm(a.text).replace(/\s+/g, '')));
    if (!idAtt) continue;
    const m = ID_RE.exec(norm(idAtt.text).replace(/\s+/g, ''));
    const short = m[1] + m[2];
    if (!known(short)) continue;
    const pnAtts = ins.attribs.filter(a => a !== idAtt && a.text.trim() && (PN_TAG.test(norm(a.tag || '').replace(/[^A-Z0-9]+/g, '_')) || isPartText(a.text)));
    const parts = [];
    for (const a of pnAtts) {
      const tagRole = partRole(String(a.tag || '').replace(/_/g, ' '));
      const found = partsInText(a.text);
      if (found.length) found.forEach(p => parts.push({ ...p, role: p.role !== 'part' ? p.role : tagRole || 'part' }));
      else if (PN_TAG.test(norm(a.tag || '').replace(/[^A-Z0-9]+/g, '_')) && /\d/.test(a.text)) parts.push({ role: tagRole || 'part', pn: norm(a.text).trim(), text: a.text.trim() });
    }
    const descAtts = ins.attribs.filter(a => a !== idAtt && !pnAtts.includes(a) && DESC_TAGS.test(norm(a.tag || '')) && a.text.trim());
    const others = descAtts.length ? descAtts : ins.attribs.filter(a => a !== idAtt && !pnAtts.includes(a) && isDescription(a.text));
    offer({ label: idAtt.text.trim(), prefix: '', short, description: others.map(a => cleanDesc(a.text)).filter(Boolean).join(' / '), parts, x: r3(idAtt.cx), y: r3(idAtt.cy), source: 'block', confidence: others.length ? 0.9 : 0.6 });
  }

  // 3c / 3d. free label texts
  const labels = [];
  for (const t of free) {
    if (t.tag) continue; // attributes handled above
    const s = norm(t.text);
    const m = ID_IN_TEXT.exec(s);
    if (!m) continue;
    const short = m[2] + m[3];
    const full = m[1].replace(/\s+/g, '').replace(/^(.*\/)?([A-Z]+)-?(\d)/, '$1$2$3');
    const prefix = full.includes('/') ? full.slice(0, full.lastIndexOf('/')) : '';
    if (!byShort.has(short)) {
      // not in the wire list: only report plain connector labels ("CN9"), never part numbers or other words
      if (!(m[2] === 'CN' && s.replace(/[\s\-:.]/g, '') === short)) continue;
    }
    const ownParts = partsInText(t.text.split('\n').slice(1).join('\n') || '').concat(partsInText(t.text.split('\n')[0]).filter(p => p.pn !== m[1]));
    const rest = cleanRest(norm(cleanDesc(t.text)), m[1]);
    labels.push({ t, short, prefix, label: t.text.trim(), rest, parts: ownParts });
  }
  const labelTexts = new Set(labels.map(l => l.t));
  const claimed = new Map(); // text -> {label, d}
  const nearbyFor = new Map();
  for (const l of labels) {
    // "CN3 KONNEKTORU KABLO GIRIS KISMI": a remark that names the connector, so the texts around it are not its name
    if (l.rest && (isDescription(l.rest) || (l.rest.length >= 8 && /[A-Z]{4}/.test(l.rest) && !isPartText(l.rest)))) continue;
    const cands = nearbyTexts(l.t, free, labelTexts);
    nearbyFor.set(l, cands);
    for (const c of cands) {
      const prev = claimed.get(c.t);
      if (!prev || c.d < prev.d) claimed.set(c.t, { l, d: c.d });
    }
  }
  for (const l of labels) {
    if (l.rest && isDescription(l.rest)) {
      offer({ label: l.label.split('\n')[0], prefix: l.prefix, short: l.short, description: l.rest, parts: l.parts, x: r3(l.t.cx), y: r3(l.t.cy), source: 'text', confidence: 0.85 });
      continue;
    }
    const cands = (nearbyFor.get(l) || []).filter(c => claimed.get(c.t).l === l);
    if (cands.length) {
      const best = cands[0];
      const lines = captionLines(best.t, free, labelTexts, claimed, l);
      const conf = Math.max(0.4, 0.8 - 0.05 * (best.d / l.t.h));
      offer({ label: l.label, prefix: l.prefix, short: l.short, description: joinCaption(lines.map(x => cleanDesc(x.text).replace(/\n/g, ' ').trim()).filter(Boolean)), parts: l.parts, x: r3(l.t.cx), y: r3(l.t.cy), source: 'nearby', confidence: conf });
    } else {
      offer({ label: l.label, prefix: l.prefix, short: l.short, description: '', parts: l.parts, x: r3(l.t.cx), y: r3(l.t.cy), source: 'label', confidence: 0.3 });
    }
  }

  // 3e. part numbers written near a label (P/N, housing, terminal, seal…): each goes to the nearest label
  const partTexts = free.filter(t => !t.tag && !labelTexts.has(t) && partsInText(t.text).length);
  for (const pt of partTexts) {
    let best = null;
    for (const l of labels) {
      const h = l.t.h || 2;
      if (pt.h > h * 2.5) continue;
      const dx = Math.max(0, Math.abs(pt.cx - l.t.cx) - (pt.w + l.t.w) / 2);
      const dy = Math.max(0, Math.abs(pt.cy - l.t.cy) - (pt.h + h) / 2);
      let d = Math.hypot(dx, dy);
      if (d > h * 12) continue;
      if (pt.cy < l.t.cy) d *= 0.85; // under the label is the usual place
      if (!best || d < best.d) best = { l, d };
    }
    if (!best) continue;
    let parts = partsInText(pt.text);
    // "TERMİNAL:" written as its own text just left of the number
    if (parts.every(p => p.role === 'part')) {
      const key = free.find(t => t !== pt && Math.abs(t.cy - pt.cy) < pt.h * 0.6 && t.cx < pt.cx && pt.cx - pt.w / 2 - (t.cx + t.w / 2) < pt.h * 4 && partRole(t.text) && !partsInText(t.text).length);
      if (key) parts = parts.map(p => ({ ...p, role: partRole(key.text), text: key.text.trim() + ' ' + p.text }));
    }
    addParts({ prefix: best.l.prefix, short: best.l.short }, parts, 'nearby');
  }

  // 4. result map
  const out = {};
  const ids = new Set([...used.keys(), ...found.keys()]);
  for (const id of [...ids].sort(natural)) {
    const u = used.get(id);
    const f = found.get(id);
    // an example in a drawing note ("ÖRN: C/CN1") is not a connector unless the pin list uses it
    if (!u && f && /\bORN(EK)?\b/.test(norm(f.label || ''))) continue;
    const a = parseAddress(id) || { short: id, prefix: '', kind: 'other' };
    const kind = (u && u.kind) || a.kind;
    let description = f && f.description ? f.description : (BOX_LABEL[kind] ? `${BOX_LABEL[kind]} ${id.split("/").pop()}` : '');
    // a resistor written next to a connector ("120OHM", "DIRENC-120OHM") is a note, not a part number
    let parts = (partsBy.get(id) || []).slice();
    const notes = [];
    const ohm = parts.map(p => /(\d+(?:[.,]\d+)?)\s*([KM]?)OHM/i.exec(p.pn)).find(Boolean);
    if (ohm) { notes.push(`${ohm[1]}${ohm[2] ? ' ' + ohm[2].toUpperCase() : ' '}Ω direnç`); parts = parts.filter(p => !/OHM/i.test(p.pn)); }
    // chassis points are "Şase" (what the drawing wrote beside one stays as a note); splices are "Splice"
    // (a T point named for something else, "[FUSE K15]", "ROLE CIKIS", keeps its own description)
    // user: a T point is chassis ground only when the drawing (or library) labels it so; any other T point
    // ("SIGORTA K15", "ROLE GIRIS K15", or no label) is a supply/terminal point, not ground
    let kindOut = kind;
    if (kind === 'ground' && description && /GROUND|ŞASE|SASE|\bGND\b|TOPRAK/i.test(description)) {
      const n = /^\s*[(\[][^)\]]*[)\]]?\s*$/.test(description) ? description.replace(/[()[\]]/g, '').trim() : description.trim();
      if (n.replace(/SASE|ŞASE|GND|GROUND|TOPRAK/gi, '').replace(/[^\p{L}\d]/gu, '')) notes.push(n);
      description = KIND_DESC.ground;
    } else if (kind === 'ground') kindOut = 'terminal';
    else if (kind === 'splice' && !description) description = KIND_DESC.splice;
    out[id] = {
      id, short: a.short, prefix: a.prefix, kind: kindOut,
      net: netOf(description) || (kindOut === 'ground' ? 'GND' : ''),
      description, ...(notes.length ? { note: notes.join(' · ') } : {}), parts, label: f ? f.label : '', x: f ? f.x : null, y: f ? f.y : null,
      source: f ? f.source : 'none', confidence: f ? f.confidence : 0,
      used: !!u, pins: u ? [...u.pins].sort(natural) : [], wires: u ? u.wires : 0,
      ...(f && f.ambiguous ? { ambiguous: true } : {}),
    };
  }
  const missing = Object.values(out).filter(c => c.used && c.kind === 'connector' && !c.description).map(c => c.id);
  if (missing.length) warnings.push(`${missing.length} konnektörün açıklaması çizimde bulunamadı: ${missing.slice(0, 12).join(', ')}${missing.length > 12 ? '…' : ''}`);
  return out;
}

// ---------------------------------------------------------------- helpers

function legendHits(free) {
  const hits = [];
  const isHdr = (t, list) => norm(t.text).replace(/[^A-Z0-9 ]+/g, ' ').trim().split(/\s+/).some(w => list.includes(w));
  const idHdrs = free.filter(t => t.text.length < 30 && isHdr(t, ID_HEADER) && !isHdr(t, DESC_HEADER) && !PN_WORDS.test(norm(t.text)) && !partRole(t.text.replace(/KONNEKT[ÖO]R|CONNECTOR/gi, '')));
  for (const ih of idHdrs) {
    const h = ih.h;
    const dh = free.filter(t => t !== ih && Math.abs(t.cy - ih.cy) < h * 1.2 && t.cx > ih.cx && t.cx - ih.cx < 80 * h && isHdr(t, DESC_HEADER))
      .sort((a, b) => a.cx - b.cx)[0];
    if (!dh) continue;
    const left = ih.cx - ih.w / 2 - h * 2, mid = (ih.cx + ih.w / 2 + dh.cx - dh.w / 2) / 2;
    // extra columns on the header line: PARÇA NO / P/N / TERMİNAL / CONTA ...
    const heads = [{ t: dh, role: 'desc' }];
    for (const t of free) {
      if (t === ih || t === dh || Math.abs(t.cy - ih.cy) >= h * 1.2 || t.cx <= mid || t.cx - ih.cx > 120 * h || t.text.length > 40) continue;
      const n = norm(t.text);
      const role = partRole(n) || (PN_WORDS.test(n) ? 'connector' : '');
      if (role) heads.push({ t, role });
    }
    heads.sort((a, b) => a.t.cx - b.t.cx);
    const bounds = heads.map((hd, k) => k + 1 < heads.length ? (hd.t.cx + hd.t.w / 2 + heads[k + 1].t.cx - heads[k + 1].t.w / 2) / 2 : Infinity);
    const colOf = (t) => heads[bounds.findIndex(b => t.cx < b)];
    // rows below the header: id texts in the id column
    const col = free.filter(t => t.cy < ih.cy - h * 0.5 && t.cx > left && t.cx < mid && ID_RE.test(norm(t.text).replace(/\s+/g, '').replace(/^.*\//, '')))
      .sort((a, b) => b.cy - a.cy);
    let lastY = ih.cy; const pitch = [];
    for (const r of col) {
      const gap = lastY - r.cy;
      const p = pitch.length ? pitch.reduce((a, b) => a + b) / pitch.length : gap;
      if (pitch.length && gap > p * 3.5) break;
      pitch.push(gap); lastY = r.cy;
      const cells = free.filter(t => t !== r && Math.abs(t.cy - r.cy) < r.h * 0.7 && t.cx > mid && t.cx < Math.max(dh.cx + 60 * h, heads[heads.length - 1].t.cx + 30 * h))
        .sort((a, b) => a.cx - b.cx);
      const descCells = heads.length > 1 ? cells.filter(t => colOf(t)?.role === 'desc') : cells.filter(t => t.cx < dh.cx + 60 * h);
      const desc = descCells.map(t => cleanDesc(t.text).replace(/\n/g, ' ').trim()).filter(Boolean).join(' ');
      const parts = [];
      for (const t of cells) {
        const hd = heads.length > 1 ? colOf(t) : null;
        const found = partsInText(t.text);
        if (hd && hd.role !== 'desc') {
          if (found.length) found.forEach(p => parts.push({ ...p, role: p.role !== 'part' ? p.role : hd.role }));
          else if (/\d/.test(t.text) && t.text.trim().length >= 4) parts.push({ role: hd.role, pn: norm(t.text).trim(), text: t.text.trim() });
        } else found.forEach(p => parts.push(p));
      }
      const s = norm(r.text).replace(/\s+/g, '');
      const full = s.replace(/-(\d)/, '$1');
      const short = full.replace(/^.*\//, '');
      const prefix = full.includes('/') ? full.slice(0, full.lastIndexOf('/')) : '';
      hits.push({ label: r.text.trim(), prefix, short, description: desc, parts, x: r3(r.cx), y: r3(r.cy), source: 'legend', confidence: desc ? 0.95 : 0.5 });
    }
  }
  return hits;
}

function cleanRest(s, idPart) {
  const i = s.indexOf(idPart);
  let rest = (s.slice(0, i) + ' ' + s.slice(i + idPart.length)).replace(/\n/g, ' ');
  rest = rest.replace(/^[\s\-–:=.,;()[\]]+|[\s\-–:=.,;([]+$/g, '').replace(/\s+/g, ' ').trim();
  if (/^\(.*\)$/.test(rest)) rest = rest.slice(1, -1).trim();
  return rest;
}

// a text that can be a description: has letters, not only a pin number, a part number or another id
// (pure function of the text, called for every label × nearby text pair, so the answer is remembered)
const DESC_CACHE = new Map();
function isDescription(s) {
  const k = String(s);
  let v = DESC_CACHE.get(k);
  if (v === undefined) {
    v = isDescriptionUncached(k);
    if (DESC_CACHE.size > 50000) DESC_CACHE.clear();
    DESC_CACHE.set(k, v);
  }
  return v;
}
const ascii = (t) => t.replace(/[ÖÜŞİĞÇ]/g, c => ({ Ö: 'O', Ü: 'U', Ş: 'S', İ: 'I', Ğ: 'G', Ç: 'C' })[c]);
// Work instructions, revision remarks, diagram headings and title-block lines: written near a connector, never its name.
const NOTE_TEXT = new RegExp([
  /^\W*NOT(E|LAR|ES)?\s*:/, /^\*(?!\s*CAN)/,                                            // "NOT: A-B 120ohm direnç", "* CAN-BUS 1 HATTI"
  /^CN[-\s]?R[A-F](\/R[A-F])*$/,                                              // "CN-RE/RF": another part's label
  /GIRIS TARAFI|^KABLO GIRIS$|^TARAFI$/, /KABLOSUNUN BAGLANTISI|BAGLANTI SEMASI/,                    // cable entry side, wiring diagram headings
  /KONNEKTOR\S*\s+(DEGIS|DEMONTE|SOKUL|TAKIL|GONDERIL|IPTAL|EKLEN|KALDIR)/, // "KONNEKTORU DEGISTI", "KONNEKTORU DEMONTE GONDERILECEKTIR"
  /\b(?!SILECEK)[A-Z]+(ACAK|ECEK)(TIR|LAR|LER)?\b|\bGELECEK\b|\bYAPALIM\b|DEGISTIRILDI|UZATILDI|KISALTILDI|\bIPTAL EDILDI/,
  /EK YAPILMIS|MEVC?UT KABLO|^UZUNLUK\b|^BOY\s*:/, /\bMAKARON\b|\bSPIRAL\b/,
  /MUDURLU(K|GU)\b|MUHENDISLIK/, /^(RENK KODU|WIRE COLOU?R)\b/,
].map((r) => r.source).join('|'));
function isDescriptionUncached(s) {
  const t = norm(s).replace(/\n/g, ' ').trim();
  if (t.length < 2) return false;
  if (!/[A-Z]{2}/.test(t) && !/\d\s?V\b/.test(t)) return false;
  if (ID_RE.test(t.replace(/\s+/g, ''))) return false;
  // wire colour labels next to a connector ("Bl", "RW") and other wire-list addresses ("A/CN9-1")
  const raw = String(s).trim();
  // drawing captions and notes (view captions, cable entry side, twisted notes, label notes), not what the connector is
  if (/GORUNUS|GIRIS KISMI|\bVIEW\b|^\W*TWISTED\b|TWISTED KABLO|\bETIKET/.test(t.replace(/[ÖÜŞİĞÇ]/g, c => ({ Ö: 'O', Ü: 'U', Ş: 'S', İ: 'I', Ğ: 'G', Ç: 'C' })[c]))) return false;
  if (raw.length <= 4 && /^(Bl|Br|Gr|Pk|Vi|Gy|Or|Lg|Lb|Db|W|R|Y|G|O|P|V|S|L|B|N)+$/.test(raw) && (/[a-z]/.test(raw) || raw.length <= 2)) return false;
  // wire colour codes written in capitals beside a splice ("YBL", "GBL", "BBL")
  if (raw.length <= 4 && /^(BL|BR|GR|PK|DB|R|O|Y|G|B|V|W|S|P)+$/.test(raw) && /^(BL|BR|GR|PK|DB|R|O|Y|G|B|V|W|S|P)*(BL|BR|GR|PK|DB)(BL|BR|GR|PK|DB|R|O|Y|G|B|V|W|S|P)*$|^[ROYGBVWS]{1,2}$/.test(raw)) return false;
  // drawing notes and label examples ("HER DALIN KONNEKTOR BITIMINDEN ITIBAREN 20mm", "X / XX / X ÖRN: /15")
  if (/\bORN(EK)?\b|ITIBAREN|BITIMINDEN|^X\s*\/\s*XX\b|\bNOT(E)?[-\s]*\d|\bYAZILAR\b|SILINDIGINDE|\bSOLVENT|PIN NUMARASI|PIN NUMBER|AREA CODE|HARNES+ CODE|KABLO GRUBU BAGLANTI|(CAKTIR|CEKTIR|MALIDIR|MELIDIR|DIR|TIR)\.\s*$/.test(t.replace(/[ÖÜŞİĞÇ]/g, c => ({ Ö: 'O', Ü: 'U', Ş: 'S', İ: 'I', Ğ: 'G', Ç: 'C' })[c]))) return false;
  if (NOTE_TEXT.test(ascii(t))) return false;
  if (/^[A-Z0-9]+(-[A-Z0-9]+)?\/[A-Z]{1,4}\d/.test(t.replace(/\s+/g, ''))) return false;
  if (/^[A-Z]{0,4}[-\s]?\d[\d\-.]{4,}[A-Z]?$/.test(t)) return false; // part numbers like 2-1823498-1, 12162261
  if (isPartText(s)) return false; // "TERMİNAL: 963711-2", "P/N 1-1564337-1"
  return true;
}

function nearbyTexts(lt, free, labelTexts) {
  // a caption is written right at its label; further away it is some other text of the sheet
  const h = lt.h || 2, R = h * 4.5;
  const out = [];
  for (const t of free) {
    if (t === lt || labelTexts.has(t) || t.tag) continue;
    if (!isDescription(t.text)) continue;
    if (t.h > h * 2.5) continue; // title-block size text
    const dx = Math.max(0, Math.abs(t.cx - lt.cx) - (t.w + lt.w) / 2);
    const dy = Math.max(0, Math.abs(t.cy - lt.cy) - (t.h + h) / 2);
    let d = Math.hypot(dx, dy);
    if (d > R) continue;
    if (t.cy < lt.cy && dx === 0) d *= 0.8;            // directly below: preferred
    else if (t.cx > lt.cx && dy === 0) d *= 0.9;       // on the right, same line
    else if (t.cy > lt.cy && dx === 0) d *= 1.1;       // directly above
    else d *= 1.3;                                     // diagonal
    out.push({ t, d });
  }
  return out.sort((a, b) => a.d - b.d);
}

// the chosen text plus up to two lines stacked under it (same alignment, close spacing)
function stackBelow(first, free, labelTexts, claimed, owner) {
  const lines = [first];
  let cur = first;
  for (let k = 0; k < 2; k++) {
    const next = free.filter(t => !labelTexts.has(t) && !lines.includes(t) && t.cy < cur.cy && cur.cy - t.cy < cur.h * 2.2
      && Math.abs(t.h - cur.h) < cur.h * 0.3 && (Math.abs(t.cx - cur.cx) < cur.h || Math.abs((t.cx - t.w / 2) - (cur.cx - cur.w / 2)) < cur.h)
      && isDescription(t.text) && (!claimed.has(t) || claimed.get(t).l === owner))
      .sort((a, b) => b.cy - a.cy)[0];
    if (!next) break;
    lines.push(next); cur = next;
  }
  return lines;
}

// A caption is often two lines, Turkish above English: "SIGORTA K15" / "[FUSE K15]". When the label stands under
// them the English line is the nearer one, so the line right above the chosen text is looked for as well.
// "GLOW PLUG" / "[GLOW PLUG]": the same words in both lines are written once
const joinCaption = (lines) => lines.filter((x, i) => !(i && /^[[(].*[\])]$/.test(x) && norm(x.slice(1, -1)).trim() === norm(lines[i - 1]).trim())).join(' ');
const isEnglishLine = (t) => /^\s*[[(].*[\])]\s*$/.test(t.text);
function captionLines(first, free, labelTexts, claimed, owner) {
  const lines = stackBelow(first, free, labelTexts, claimed, owner);
  const eng = isEnglishLine(first);
  // text below or beside the label: only a missing Turkish line is looked for, never the text of the label above
  if (!eng && first.cy <= owner.t.cy) return lines;
  const overlap = (a, b) => Math.min(a.cx + a.w / 2, b.cx + b.w / 2) - Math.max(a.cx - a.w / 2, b.cx - b.w / 2);
  const above = free.filter((t) => !labelTexts.has(t) && !lines.includes(t) && !t.tag && t.cy > first.cy && t.cy - first.cy < first.h * 2.2
    && Math.abs(t.h - first.h) < first.h * 0.3 && overlap(t, first) > Math.min(t.w, first.w) * 0.4
    && !isEnglishLine(t) && isDescription(t.text)
    && (eng || !claimed.has(t) || claimed.get(t).l === owner))
    .sort((a, b) => a.cy - b.cy)[0];
  return above ? [above, ...lines] : lines;
}

function natural(a, b) { return String(a).localeCompare(String(b), 'tr', { numeric: true }); }
function round2(v) { return Math.round(v * 100) / 100; }
function r3(v) { return Math.round(v * 1000) / 1000; }

// One order for every connector list (Konnektörler and Pin izleme), as the user set it: transitions (not C-C),
// fuse boxes, relay modules, connectors by number (CN2 before CN10), C-C camera transitions, splices last;
// natural number order inside each group.
const ORDER_COLLATOR = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });
export function connOrderGroup(id, info = {}) {
  const k = rowKind(id, info);
  if (k === 'splice') return 5;
  if (/^C-C\//i.test(String(id || ''))) return 4;
  if (isBridgeConn(id)) return 0;
  return k === 'fuse' ? 1 : k === 'relay' ? 2 : 3;
}
export function compareConns(a, b, infoA = {}, infoB = {}) {
  return connOrderGroup(a, infoA) - connOrderGroup(b, infoB) || ORDER_COLLATOR.compare(String(a), String(b));
}
export function sortConnIds(ids, infoOf = () => ({})) {
  const g = new Map(ids.map((id) => [id, connOrderGroup(id, infoOf(id))]));
  return ids.slice().sort((a, b) => g.get(a) - g.get(b) || ORDER_COLLATOR.compare(String(a), String(b)));
}
