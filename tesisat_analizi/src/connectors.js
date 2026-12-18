// Connector descriptions: finds the label of each connector (CN12, M/CN12, X1…), splice (S12) and
// chassis/ground terminal (T200) in the drawing and attaches the nearest description text.
// Used by parser.js (analyzeDrawing). Sources, strongest first:
//   legend  – a separate table with a connector column and a description column
//   block   – a block insert whose attributes hold the id and the description
//   text    – the label text itself carries the description ("CN12 - MOTOR SENSÖRÜ", or a second MTEXT line)
//   nearby  – the closest free text next to the label (below / right first)
// Output: { 'M/CN12': {id, short, prefix, kind, net, description, x, y, source, confidence, label, used, pins, wires, ambiguous?} }

const ID_RE = /^([A-Z]{1,4})\s*-?\s*(\d{1,4}[A-Z]?)$/;           // CN12, CN-53, S12, T200, X1A
const ID_IN_TEXT = /(?:^|[^A-Z0-9/])((?:[A-Z]{1,3}(?:-[A-Z]{1,3})?\/)?([A-Z]{1,4})\s?-?\s?(\d{1,4}[A-Z]?))(?![A-Z0-9])/;
const CONNECTOR_LETTERS = new Set(['CN', 'X', 'J', 'P', 'K', 'KN', 'CON', 'CONN', 'XS', 'XP', 'B', 'F', 'R', 'H', 'E', 'M', 'Y', 'U', 'Q', 'SW', 'D', 'L']);
const SPLICE_LETTERS = new Set(['S', 'SP', 'SPL', 'EK']);
const GROUND_LETTERS = new Set(['T', 'GND', 'G', 'SASE', 'CH']);

const ID_HEADER = ['KONNEKTOR', 'KONNEKTORLER', 'CONNECTOR', 'CONNECTORS', 'CN', 'REF', 'REFERANS', 'REFERENCE', 'ETIKET', 'LABEL', 'KOD', 'KODU', 'NO'];
const DESC_HEADER = ['ACIKLAMA', 'ACIKLAMASI', 'DESCRIPTION', 'TANIM', 'TANIMI', 'ADI', 'NAME', 'FONKSIYON', 'FUNCTION', 'GOREV', 'GOREVI', 'KULLANIM', 'YER', 'YERI', 'LOCATION', 'BAGLANTI'];
const ID_TAGS = /^(CN|CONN?|KONN?|REF|ID|NO|KOD|CODE|ETIKET|LABEL|TAG|ISIM|NAME)/;
const DESC_TAGS = /(ACIKLAMA|DESC|TANIM|FUNC|FONK|GOREV|ADI|NAME|NOT|NOTE|YER|LOC|BAGLANTI)/;

export function norm(s) {
  return String(s).toLocaleUpperCase('tr-TR')
    .replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G').replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C')
    .replace(/[\u2010-\u2015]/g, '-').trim();
}

/** Splits a wire-list address like "C-M/CN1/10" into its parts. Returns null when no connector part is found. */
export function parseAddress(addr) {
  const s = norm(addr).replace(/\s+/g, '');
  if (!s) return null;
  const parts = s.split('/');
  for (let i = 0; i < parts.length; i++) {
    const m = ID_RE.exec(parts[i]);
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
  const offer = (hit) => {
    // hit: {label, prefix, short, description, x, y, source, confidence}
    const targets = hit.prefix ? [used.get(hit.prefix + '/' + hit.short)].filter(Boolean) : (byShort.get(hit.short) || []);
    const keys = targets.length ? targets.map(t => t.id) : [hit.prefix ? hit.prefix + '/' + hit.short : hit.short];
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
    const descAtts = ins.attribs.filter(a => a !== idAtt && DESC_TAGS.test(norm(a.tag || '')) && a.text.trim());
    const others = descAtts.length ? descAtts : ins.attribs.filter(a => a !== idAtt && isDescription(a.text));
    offer({ label: idAtt.text.trim(), prefix: '', short, description: others.map(a => a.text.trim()).join(' / '), x: r3(idAtt.cx), y: r3(idAtt.cy), source: 'block', confidence: others.length ? 0.9 : 0.6 });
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
    const rest = cleanRest(s, m[1]);
    labels.push({ t, short, prefix, label: t.text.trim(), rest });
  }
  const labelTexts = new Set(labels.map(l => l.t));
  const claimed = new Map(); // text -> {label, d}
  const nearbyFor = new Map();
  for (const l of labels) {
    if (l.rest && isDescription(l.rest)) continue;
    const cands = nearbyTexts(l.t, free, labelTexts);
    nearbyFor.set(l, cands);
    for (const c of cands) {
      const prev = claimed.get(c.t);
      if (!prev || c.d < prev.d) claimed.set(c.t, { l, d: c.d });
    }
  }
  for (const l of labels) {
    if (l.rest && isDescription(l.rest)) {
      offer({ label: l.label.split('\n')[0], prefix: l.prefix, short: l.short, description: l.rest, x: r3(l.t.cx), y: r3(l.t.cy), source: 'text', confidence: 0.85 });
      continue;
    }
    const cands = (nearbyFor.get(l) || []).filter(c => claimed.get(c.t).l === l);
    if (cands.length) {
      const best = cands[0];
      const lines = stackBelow(best.t, free, labelTexts, claimed, l);
      const conf = Math.max(0.4, 0.8 - 0.05 * (best.d / l.t.h));
      offer({ label: l.label, prefix: l.prefix, short: l.short, description: lines.map(x => x.text.replace(/\n/g, ' ').trim()).join(' '), x: r3(l.t.cx), y: r3(l.t.cy), source: 'nearby', confidence: conf });
    } else {
      offer({ label: l.label, prefix: l.prefix, short: l.short, description: '', x: r3(l.t.cx), y: r3(l.t.cy), source: 'label', confidence: 0.3 });
    }
  }

  // 4. result map
  const out = {};
  const ids = new Set([...used.keys(), ...found.keys()]);
  for (const id of [...ids].sort(natural)) {
    const u = used.get(id);
    const f = found.get(id);
    const a = parseAddress(id) || { short: id, prefix: '', kind: 'other' };
    const description = f ? f.description : '';
    const kind = (u && u.kind) || a.kind;
    out[id] = {
      id, short: a.short, prefix: a.prefix, kind,
      net: netOf(description) || (kind === 'ground' ? 'GND' : ''),
      description, label: f ? f.label : '', x: f ? f.x : null, y: f ? f.y : null,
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
  const idHdrs = free.filter(t => t.text.length < 30 && isHdr(t, ID_HEADER) && !isHdr(t, DESC_HEADER));
  for (const ih of idHdrs) {
    const h = ih.h;
    const dh = free.filter(t => t !== ih && Math.abs(t.cy - ih.cy) < h * 1.2 && t.cx > ih.cx && t.cx - ih.cx < 80 * h && isHdr(t, DESC_HEADER))
      .sort((a, b) => a.cx - b.cx)[0];
    if (!dh) continue;
    const left = ih.cx - ih.w / 2 - h * 2, mid = (ih.cx + ih.w / 2 + dh.cx - dh.w / 2) / 2;
    // rows below the header: id texts in the id column
    const col = free.filter(t => t.cy < ih.cy - h * 0.5 && t.cx > left && t.cx < mid && ID_RE.test(norm(t.text).replace(/\s+/g, '').replace(/^.*\//, '')))
      .sort((a, b) => b.cy - a.cy);
    let lastY = ih.cy; const pitch = [];
    for (const r of col) {
      const gap = lastY - r.cy;
      const p = pitch.length ? pitch.reduce((a, b) => a + b) / pitch.length : gap;
      if (pitch.length && gap > p * 3.5) break;
      pitch.push(gap); lastY = r.cy;
      const desc = free.filter(t => t !== r && Math.abs(t.cy - r.cy) < r.h * 0.7 && t.cx > mid && t.cx < dh.cx + 60 * h)
        .sort((a, b) => a.cx - b.cx).map(t => t.text.replace(/\n/g, ' ').trim()).join(' ');
      const s = norm(r.text).replace(/\s+/g, '');
      const full = s.replace(/-(\d)/, '$1');
      const short = full.replace(/^.*\//, '');
      const prefix = full.includes('/') ? full.slice(0, full.lastIndexOf('/')) : '';
      hits.push({ label: r.text.trim(), prefix, short, description: desc, x: r3(r.cx), y: r3(r.cy), source: 'legend', confidence: desc ? 0.95 : 0.5 });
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
function isDescription(s) {
  const t = norm(s).replace(/\n/g, ' ').trim();
  if (t.length < 2) return false;
  if (!/[A-Z]{2}/.test(t) && !/\d\s?V\b/.test(t)) return false;
  if (ID_RE.test(t.replace(/\s+/g, ''))) return false;
  if (/^[A-Z]{0,4}[-\s]?\d[\d\-.]{4,}[A-Z]?$/.test(t)) return false; // part numbers like 2-1823498-1, 12162261
  return true;
}

function nearbyTexts(lt, free, labelTexts) {
  const h = lt.h || 2, R = h * 8;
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

function natural(a, b) { return String(a).localeCompare(String(b), 'tr', { numeric: true }); }
function round2(v) { return Math.round(v * 100) / 100; }
function r3(v) { return Math.round(v * 1000) / 1000; }
