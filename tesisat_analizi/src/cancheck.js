// CAN bus wires (user's rule, 2026-12-21): CAN_HIGH is always yellow (Y), CAN_LOW always green (G),
// and the two always run as a twisted pair.
// CAN nets are found from pin names (library / pinout: "CAN_1 H", "CAN L", "CANH"…), from CAN splices or
// splices named in the library ("CAN-BUS-2"), and through twisted pairs: the partner of a CAN_HIGH net
// is CAN_LOW. Only the base colour counts, so YBl (yellow with a black stripe) is yellow.
import { parseAddress } from './checks.js?v=v1.9.5';

const s = (v) => (v == null ? '' : String(v).trim());
const ref = (r) => ({ tableId: r.tableId, rowIndex: r.rowIndex });
const label = (r) => `${s(r.from) || '?'} → ${s(r.to) || '?'} ${s(r.color)}`.trim();
const PAIR_RE = /^(TWS?|TP|TWIST|BURGU)[\s\-_.]*\d/i;
const COLORS = ['Pk', 'Br', 'Gr', 'Bl', 'BL', 'Db', 'R', 'O', 'Y', 'G', 'B', 'V', 'W', 'S'];

export function baseColor(c) {
  const t = s(c);
  for (const k of COLORS) if (t.startsWith(k)) return k === 'BL' ? 'Bl' : k;
  return '';
}

export function canSide(name) {
  const n = s(name);
  if (!/CAN/i.test(n)) return '';
  if (/CAN[\s_-]*\d*[\s_-]*(H|HIGH|HI)\b/i.test(n) || /CANH\b/i.test(n)) return 'H';
  if (/CAN[\s_-]*\d*[\s_-]*(L|LOW|LO)\b/i.test(n) || /CANL\b/i.test(n)) return 'L';
  return '?';
}

const isTwisted = (r) => !!r.twisted || PAIR_RE.test(s(r.code));

// opts.pinNameOf(conn, pin) -> pin name; opts.nodeDesc(node) -> library description of a connector/splice
export function canChecks(rows, opts = {}) {
  const pinNameOf = opts.pinNameOf || (() => '');
  const nodeDesc = opts.nodeDesc || (() => '');
  rows = rows.filter((r) => s(r.from) || s(r.to));
  // nets
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const add = (x) => { if (!parent.has(x)) parent.set(x, x); };
  for (const r of rows) { const a = s(r.from), b = s(r.to); if (a) add(a); if (b) add(b); if (a && b) parent.set(find(a), find(b)); }
  const netOf = (r) => find(s(r.from) || s(r.to));
  const wires = new Map();
  for (const r of rows) { const n = netOf(r); if (!wires.has(n)) wires.set(n, []); wires.get(n).push(r); }
  // seeds
  const side = new Map(), why = new Map(), isCan = new Set();
  for (const a of parent.keys()) {
    const p = parseAddress(a);
    let sd = '';
    if (p.pin) { const nm = pinNameOf(p.node, p.pin); sd = canSide(nm); if (sd) why.set(find(a), `${a} "${nm}"`); }
    if (!sd && !p.pin && p.node && /CAN/i.test(nodeDesc(p.node))) {   // a CAN splice; a connector's name says nothing about each pin
      sd = canSide(nodeDesc(p.node)) || '?'; if (!why.has(find(a))) why.set(find(a), `${p.node} "${nodeDesc(p.node)}"`); }
    if (!sd) continue;
    const n = find(a);
    isCan.add(n);
    if (sd !== '?') {
      if (side.has(n) && side.get(n) !== sd) side.set(n, 'X');   // both H and L pins on one net
      else side.set(n, sd);
    }
  }
  // twisted pairs link two nets
  const byCode = new Map();
  for (const r of rows) if (PAIR_RE.test(s(r.code))) { const k = s(r.code).toUpperCase(); if (!byCode.has(k)) byCode.set(k, []); byCode.get(k).push(r); }
  const partners = new Map();
  const link = (a, b) => { if (a === b) return; for (const [x, y] of [[a, b], [b, a]]) { if (!partners.has(x)) partners.set(x, new Set()); partners.get(x).add(y); } };
  for (const rs of byCode.values()) if (rs.length === 2) link(netOf(rs[0]), netOf(rs[1]));
  // spread CAN-ness and sides through the pairs
  const queue = [...isCan];
  while (queue.length) {
    const n = queue.shift();
    for (const m of partners.get(n) || []) {
      let changed = false;
      if (!isCan.has(m)) { isCan.add(m); changed = true; }
      const sd = side.get(n);
      if ((sd === 'H' || sd === 'L') && !side.has(m)) { side.set(m, sd === 'H' ? 'L' : 'H'); changed = true; }
      if (changed) queue.push(m);
    }
  }
  // buses: CAN nets joined by pairs
  const issues = [];
  const push = (severity, rule, message, rs) => issues.push({ severity, rule, message, rowRefs: rs.map(ref) });
  const seen = new Set();
  const buses = [];
  for (const n of isCan) {
    if (seen.has(n)) continue;
    const bus = []; const st = [n]; seen.add(n);
    while (st.length) { const x = st.pop(); bus.push(x); for (const m of partners.get(x) || []) if (isCan.has(m) && !seen.has(m)) { seen.add(m); st.push(m); } }
    buses.push(bus);
  }
  for (const bus of buses) {
    const name = bus.map((n) => why.get(n)).filter(Boolean)[0] || (wires.get(bus[0])?.[0] ? label(wires.get(bus[0])[0]) : '');
    const all = bus.flatMap((n) => wires.get(n) || []);
    const h = bus.filter((n) => side.get(n) === 'H').flatMap((n) => wires.get(n) || []);
    const l = bus.filter((n) => side.get(n) === 'L').flatMap((n) => wires.get(n) || []);
    const both = bus.filter((n) => side.get(n) === 'X');
    if (both.length) push('error', 'can-color', `CAN hattı ${name}: aynı hatta hem CAN_HIGH hem CAN_LOW pini var (kısa devre)`, both.flatMap((n) => wires.get(n) || []));
    if (h.length || l.length) {
      const badH = h.filter((r) => baseColor(r.color) !== 'Y'), badL = l.filter((r) => baseColor(r.color) !== 'G');
      const swapped = h.length && l.length && h.every((r) => baseColor(r.color) === 'G') && l.every((r) => baseColor(r.color) === 'Y');
      if (swapped) push('warn', 'can-color', `CAN hattı ${name}: renkler ters, CAN_HIGH yeşil, CAN_LOW sarı. CAN_HIGH sarı (Y), CAN_LOW yeşil (G) olmalı`, [...h, ...l]);
      else {
        if (badH.length) push('warn', 'can-color', `CAN hattı ${name}: CAN_HIGH kablosu sarı (Y) olmalı: ${badH.map(label).join(', ')}`, badH);
        if (badL.length) push('warn', 'can-color', `CAN hattı ${name}: CAN_LOW kablosu yeşil (G) olmalı: ${badL.map(label).join(', ')}`, badL);
      }
    } else {
      // side unknown: the pair should still be one yellow and one green net
      const cols = bus.map((n) => new Set((wires.get(n) || []).map((r) => baseColor(r.color))));
      const ok = cols.length === 1 ? cols[0].size === 1 && (cols[0].has('Y') || cols[0].has('G'))
        : cols.length === 2 && cols.some((c) => c.size === 1 && c.has('Y')) && cols.some((c) => c.size === 1 && c.has('G'));
      if (!ok) push('warn', 'can-color', `CAN hattı ${name}: renkler sarı/yeşil değil (${[...new Set(all.map((r) => s(r.color)))].join(', ')}). CAN_HIGH sarı (Y), CAN_LOW yeşil (G) olmalı`, all);
    }
    const loose = all.filter((r) => !isTwisted(r));
    if (loose.length) push('warn', 'can-twisted', `CAN hattı ${name}: twisted olmayan kablo: ${loose.map(label).join(', ')}`, loose);
  }
  return { issues, buses: buses.length };
}
