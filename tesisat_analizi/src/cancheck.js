// CAN bus wires (user's rules, 2026-12-21):
//  - CAN_HIGH is always yellow (Y), CAN_LOW always green (G), and the two run as a twisted pair.
//  - every CAN bus has exactly two 120 Ω terminations.
//  - CAN_HIGH and CAN_LOW never meet (short), and no device has them swapped.
// CAN nets are found from pin names (library / pinout: "CAN_1 H", "CAN1 L"…), from CAN splices named in the
// library ("CAN-BUS-2") and through twisted pairs: the partner of a CAN_HIGH net is CAN_LOW. Only the base
// colour counts, so YBl (yellow with a black stripe) is yellow.
// opts.otherRows: rows of the other open harnesses. A bus often crosses a transition connector
// (CABIN M-C/CN2/15 is MAIN C-M/CN2/15), so terminations are counted over the whole bus; issues only name
// rows of this harness.
import { parseAddress } from './checks.js?v=v1.10.14';

const s = (v) => (v == null ? '' : String(v).trim());
const ref = (r) => ({ tableId: r.tableId, rowIndex: r.rowIndex });
const label = (r) => `${s(r.from) || '?'} → ${s(r.to) || '?'} ${s(r.color)}`.trim();
const PAIR_RE = /^(TWS?|TP|TWIST|BURGU)[\s\-_.]*\d/i;
const COLORS = ['Pk', 'Br', 'Gr', 'Bl', 'BL', 'Db', 'R', 'O', 'Y', 'G', 'B', 'V', 'W', 'S'];
const TERM_RE = /120\s*(Ω|ohm|ohm\b)|canbus\s*diren|can[\s-]*bus\s*terminat|terminating\s*resistor|sonland/i;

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
// a transition pin has one name on each side: CABIN "M-C/CN2/15" = MAIN "C-M/CN2/15"
const TRANS_RE = /^([A-Z]{1,3})-([A-Z]{1,3})\/(.+)$/;
const canon = (a) => { const m = TRANS_RE.exec(a); return m ? `${[m[1], m[2]].sort().join('~')}/${m[3]}` : a; };

// opts.pinNameOf(conn, pin) -> pin name; opts.nodeDesc(node) -> library description of a connector/splice
export function canChecks(rows, opts = {}) {
  const pinNameOf = opts.pinNameOf || (() => '');
  const nodeDesc = opts.nodeDesc || (() => '');
  const own = rows.filter((r) => s(r.from) || s(r.to)).map((r) => ({ r, doc: 0 }));
  const ext = (opts.otherRows || []).flatMap((rs, k) => rs.filter((r) => s(r.from) || s(r.to)).map((r) => ({ r, doc: k + 1 })));
  const all = own.concat(ext);
  // addresses of another harness are kept apart (doc prefix) except transition pins, which are shared
  const key = (a, doc) => { const c = canon(a); return c !== a || doc === 0 ? c : `#${doc}:${a}`; };
  const shown = new Map();   // key -> address as written
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const add = (x) => { if (!parent.has(x)) parent.set(x, x); };
  for (const { r, doc } of all) {
    const a = s(r.from), b = s(r.to);
    const ka = a && key(a, doc), kb = b && key(b, doc);
    if (ka) { add(ka); if (!shown.has(ka) || doc === 0) shown.set(ka, a); }
    if (kb) { add(kb); if (!shown.has(kb) || doc === 0) shown.set(kb, b); }
    if (ka && kb) parent.set(find(ka), find(kb));
  }
  const netOf = (w) => find(key(s(w.r.from) || s(w.r.to), w.doc));
  const wires = new Map();
  for (const w of all) { const n = netOf(w); if (!wires.has(n)) wires.set(n, []); wires.get(n).push(w); }
  const ownWires = (ns) => ns.flatMap((n) => (wires.get(n) || []).filter((w) => w.doc === 0).map((w) => w.r));
  // seeds: CAN pins by side, per net
  const pins = new Map(), why = new Map(), isCan = new Set();
  for (const k of parent.keys()) {
    const a = shown.get(k); const p = parseAddress(a);
    const n = find(k);
    if (p.pin) {
      const nm = pinNameOf(p.node, p.pin), sd = canSide(nm);
      if (sd) { isCan.add(n); if (!why.has(n)) why.set(n, `${a} "${nm}"`); if (sd !== '?') { if (!pins.has(n)) pins.set(n, []); pins.get(n).push({ addr: a, node: p.node, side: sd }); } }
    } else if (p.node && /CAN/i.test(nodeDesc(p.node))) {   // a CAN splice; a connector's name says nothing about each pin
      isCan.add(n); if (!why.has(n)) why.set(n, `${p.node} "${nodeDesc(p.node)}"`);
    }
  }
  const issues = [];
  const push = (severity, rule, message, rs) => { if (rs.length || severity === 'error') issues.push({ severity, rule, message, rowRefs: rs.map(ref) }); };
  // a net side by majority; a net with both sides is a short or a swapped device
  const side = new Map();
  for (const [n, ps] of pins) {
    const h = ps.filter((x) => x.side === 'H'), l = ps.filter((x) => x.side === 'L');
    if (h.length && l.length) {
      const nodes = new Set(h.map((x) => x.node)); const both = l.filter((x) => nodes.has(x.node)).map((x) => x.node);
      const rs = ownWires([n]);
      if (both.length) push('error', 'can-short', `CAN_HIGH ve CAN_LOW kısa devre: ${[...new Set(both)].join(', ')} cihazının H ve L pinleri aynı hatta (${[...h, ...l].map((x) => x.addr).join(', ')})`, rs);
      else {
        const few = h.length <= l.length ? h : l;
        push('error', 'can-reversed', `CAN ters bağlantı: ${few.map((x) => x.addr).join(', ')} CAN_${few === h ? 'HIGH' : 'LOW'} pini, CAN_${few === h ? 'LOW' : 'HIGH'} hattına bağlı (${(few === h ? l : h).map((x) => x.addr).join(', ')})`, rs);
      }
      if (h.length !== l.length) side.set(n, h.length > l.length ? 'H' : 'L'); else side.set(n, 'X');
    } else side.set(n, h.length ? 'H' : 'L');
  }
  // twisted pairs link two nets (pair codes are per harness)
  const byCode = new Map();
  for (const w of all) if (PAIR_RE.test(s(w.r.code))) { const k = w.doc + ':' + s(w.r.code).toUpperCase(); if (!byCode.has(k)) byCode.set(k, []); byCode.get(k).push(w); }
  const partners = new Map();
  const link = (a, b) => { if (a === b) return; for (const [x, y] of [[a, b], [b, a]]) { if (!partners.has(x)) partners.set(x, new Set()); partners.get(x).add(y); } };
  for (const ws of byCode.values()) if (ws.length === 2) link(netOf(ws[0]), netOf(ws[1]));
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
  const seen = new Set(), buses = [];
  for (const n of isCan) {
    if (seen.has(n)) continue;
    const bus = [], st = [n]; seen.add(n);
    while (st.length) { const x = st.pop(); bus.push(x); for (const m of partners.get(x) || []) if (isCan.has(m) && !seen.has(m)) { seen.add(m); st.push(m); } }
    buses.push(bus);
  }
  const summary = [];
  for (const bus of buses) {
    const allW = bus.flatMap((n) => wires.get(n) || []);
    if (!allW.some((w) => w.doc === 0)) continue;   // a bus of another harness only
    const name = bus.map((n) => why.get(n)).filter(Boolean)[0] || label(allW[0].r);
    const hN = bus.filter((n) => side.get(n) === 'H'), lN = bus.filter((n) => side.get(n) === 'L');
    // H and L sides of one pair landing on the same side
    for (const n of bus) for (const m of partners.get(n) || []) if (n < m && bus.includes(m) && side.get(n) && side.get(n) === side.get(m) && side.get(n) !== 'X')
      push('error', 'can-reversed', `CAN hattı ${name}: twisted çiftin iki kablosu da CAN_${side.get(n) === 'H' ? 'HIGH' : 'LOW'} hattında, bir uçta H ve L yer değiştirmiş`, ownWires([n, m]));
    const h = ownWires(hN), l = ownWires(lN), allOwn = ownWires(bus);
    if (h.length || l.length) {
      const badH = h.filter((r) => baseColor(r.color) !== 'Y'), badL = l.filter((r) => baseColor(r.color) !== 'G');
      const swapped = h.length && l.length && h.every((r) => baseColor(r.color) === 'G') && l.every((r) => baseColor(r.color) === 'Y');
      if (swapped) push('warn', 'can-color', `CAN hattı ${name}: renkler ters, CAN_HIGH yeşil, CAN_LOW sarı. CAN_HIGH sarı (Y), CAN_LOW yeşil (G) olmalı`, [...h, ...l]);
      else {
        if (badH.length) push('warn', 'can-color', `CAN hattı ${name}: CAN_HIGH kablosu sarı (Y) olmalı: ${badH.map(label).join(', ')}`, badH);
        if (badL.length) push('warn', 'can-color', `CAN hattı ${name}: CAN_LOW kablosu yeşil (G) olmalı: ${badL.map(label).join(', ')}`, badL);
      }
    } else {
      const cols = bus.map((n) => new Set(ownWires([n]).map((r) => baseColor(r.color)))).filter((c) => c.size);
      const ok = cols.length === 1 ? cols[0].size === 1 && (cols[0].has('Y') || cols[0].has('G'))
        : cols.length === 2 && cols.some((c) => c.size === 1 && c.has('Y')) && cols.some((c) => c.size === 1 && c.has('G'));
      if (!ok) push('warn', 'can-color', `CAN hattı ${name}: renkler sarı/yeşil değil (${[...new Set(allOwn.map((r) => s(r.color)))].join(', ')}). CAN_HIGH sarı (Y), CAN_LOW yeşil (G) olmalı`, allOwn);
    }
    const loose = allOwn.filter((r) => !isTwisted(r));
    if (loose.length) push('warn', 'can-twisted', `CAN hattı ${name}: twisted olmayan kablo: ${loose.map(label).join(', ')}`, loose);
    // 120 Ω terminations: a resistor connector with pins on two nets of this bus
    const termPins = new Map();
    for (const n of bus) for (const k of parent.keys()) {
      if (find(k) !== n) continue;
      const a = shown.get(k); const p = parseAddress(a);
      if (p.pin && TERM_RE.test(nodeDesc(p.node))) { const t = (k.startsWith('#') ? k.slice(0, k.indexOf(':') + 1) : '') + p.node; if (!termPins.has(t)) termPins.set(t, { node: p.node, nets: new Set() }); termPins.get(t).nets.add(n); }
    }
    const terms = [...termPins.values()].filter((t) => t.nets.size >= 2).map((t) => t.node);
    const crosses = bus.some((n) => [...parent.keys()].some((k) => find(k) === n && TRANS_RE.test(shown.get(k))));
    const partial = crosses && !(opts.otherRows || []).length;
    summary.push({ name, terms, partial });
    if (terms.length !== 2) {
      if (partial && terms.length < 2) push('info', 'can-termination', `CAN hattı ${name}: bu tesisatta ${terms.length} adet 120 Ω sonlandırma${terms.length ? ' (' + terms.join(', ') + ')' : ''}. Hat geçiş konnektöründen devam ediyor; tam sayı için diğer tesisatı da açın`, allOwn);
      else push('warn', 'can-termination', `CAN hattı ${name}: ${terms.length} adet 120 Ω sonlandırma${terms.length ? ' (' + terms.join(', ') + ')' : ''}, tam 2 olmalı`, allOwn);
    }
  }
  return { issues, buses: summary.length, summary };
}
