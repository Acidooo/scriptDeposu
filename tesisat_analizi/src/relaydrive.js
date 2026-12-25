// Relay drive check (user's rule, 20.12.2026): MCU/TCU high-side (HS) and low-side (LS) outputs must drive a relay
// coil the right way round.
//   HS output -> coil pin (85/86), the coil's other pin on GND.
//   LS output -> coil pin (85/86), the coil's other pin on +12V (T30/T15/fuse output).
//   Relay with diode: 86 = +, 85 = -. HS on 85 or LS on 86 makes the diode short the output (it goes into its
//   short-circuit protection). Without diode the polarity does not matter. Diode unknown: both cases are spelled out.
//   An output on a contact pin (30, 87, 87a) instead of the coil is an error.
//   Two outputs on one coil end, or outputs on both coil ends, are warnings.
// Plain ES module: works on any rows plus the result of checks.potentials(); runs in the browser and in Node.
import { boxSlot } from './checks.js?v=v1.10.15';
import { parseAddress, rowKind } from './connectors.js?v=v1.10.15';

const s = (v) => (v == null ? '' : String(v).trim());
const up = (v) => s(v).replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
const COIL = new Set(['85', '86']), CONTACT = new Set(['30', '87', '87A']);

/** 'HS' | 'LS' | '' from a pinout name ("HS çıkış 3A (akım kontrollü)", "LS düşük güç çıkışı 200 mA (röle)") */
export function outputSide(name) {
  const n = s(name);
  if (/^HS\b.*çıkış/i.test(n)) return 'HS';
  if (/^LS\b.*çıkış/i.test(n)) return 'LS';
  return '';
}

// every relay end in the rows: address -> { unit, term } ("C/RA/1/86" -> unit C/RA/1, term 86; single relay
// "M/CN119/86" -> unit M/CN119, term 86)
function relayEnds(rows) {
  const out = new Map();
  const singles = new Map();
  for (const r of rows) for (const a of [s(r.from), s(r.to)]) {
    if (!a || out.has(a)) continue;
    const b = boxSlot(a);
    if (b) { if (b.kind === 'relay') out.set(a, { unit: `${b.box}/${b.slot}`, term: b.term }); continue; }
    const p = parseAddress(a);
    if (p?.kind !== 'connector' || !p.pin) continue;
    if (!singles.has(p.conn)) singles.set(p.conn, new Map());
    singles.get(p.conn).set(a, up(p.pin));
  }
  for (const [conn, m] of singles) {
    if (rowKind(conn, { pins: [...m.values()] }) !== 'relay') continue;
    for (const [a, pin] of m) if (COIL.has(pin) || CONTACT.has(pin)) out.set(a, { unit: up(conn), term: pin });
  }
  return out;
}

/**
 * @param rows   wire rows ({from, to, tableId, rowIndex, ...})
 * @param pot    checks.potentials(rows, …) result ({ nets, byAddress })
 * @param opts   { pinNameOf(conn, pin) -> name, boxInfo: { 'C/RA/1': { diode: 'yes'|'no' } }, isLocal(row) -> bool }
 * @returns { issues, relays: Map(unit -> [{ term, output, side, verdict, text }]) }
 */
export function relayDrive(rows, pot, opts = {}) {
  const pinNameOf = opts.pinNameOf || (() => '');
  const info = {};
  for (const [k, v] of Object.entries(opts.boxInfo || {})) info[up(k)] = v;
  const isLocal = opts.isLocal || (() => true);
  const issues = [], relays = new Map();
  if (!pot?.nets) return { issues, relays };
  const netOf = (a) => pot.byAddress[a];
  const net = new Map(pot.nets.map((n) => [n.id, n]));
  const ends = relayEnds(rows);
  // rows touching an address (local rows only: those are the ones the page can mark)
  const touch = new Map();
  for (const r of rows) for (const a of [s(r.from), s(r.to)]) if (a && isLocal(r)) (touch.get(a) || touch.set(a, []).get(a)).push(r);
  const refs = (...as) => [...new Set(as.flatMap((a) => touch.get(a) || []))].map((r) => ({ tableId: r.tableId, rowIndex: r.rowIndex }));
  // relay ends by net, and unit -> term -> address
  const endsByNet = new Map(), unitEnds = new Map();
  for (const [a, e] of ends) {
    const id = netOf(a); if (id == null) continue;
    (endsByNet.get(id) || endsByNet.set(id, []).get(id)).push({ a, ...e });
    if (!unitEnds.has(e.unit)) unitEnds.set(e.unit, {});
    unitEnds.get(e.unit)[e.term] = a;
  }
  // HS / LS outputs by net
  const outsByNet = new Map(), seenOut = new Set();
  for (const r of rows) for (const a of [s(r.from), s(r.to)]) {
    if (!a || seenOut.has(a)) continue; seenOut.add(a);
    const p = parseAddress(a);
    if (p?.kind !== 'connector' || !p.pin) continue;
    const name = pinNameOf(p.conn, p.pin), side = outputSide(name);
    if (!side) continue;
    const id = netOf(a); if (id == null) continue;
    (outsByNet.get(id) || outsByNet.set(id, []).get(id)).push({ a, side, name });
  }
  const potOf = (a) => { const n = net.get(netOf(a)); return n && !n.conflict && n.potential ? { v: up(n.potential), weak: n.weak } : null; };
  const note = (unit, x) => (relays.get(unit) || relays.set(unit, []).get(unit)).push(x);
  const push = (severity, message, rowRefs, unit, x) => { issues.push({ severity, rule: 'relay-drive', message, rowRefs }); if (unit) note(unit, { ...x, severity, text: message }); };

  // relays reached by an output, evaluated once per relay
  const units = new Set();
  for (const [id, outs] of outsByNet) {
    const rel = endsByNet.get(id) || [];
    if (!rel.length) continue;
    if (outs.length > 1) push('warn', `${outs.map((o) => `${o.a} (${o.side})`).join(' ve ')} aynı hatta, ${rel.map((e) => e.a).join(', ')} röle ucuna gidiyor: iki çıkış birbirine bağlı`, refs(...outs.map((o) => o.a), ...rel.map((e) => e.a)), rel[0].unit, { term: rel[0].term, output: outs[0].a, side: outs[0].side });
    for (const e of rel) {
      if (CONTACT.has(e.term)) { for (const o of outs) push('error', `${o.a} (${o.side} çıkış) → ${e.a}: çıkış bobin yerine rölenin kontak pinine (${e.term}) bağlı`, refs(o.a, e.a), e.unit, { term: e.term, output: o.a, side: o.side }); continue; }
      units.add(e.unit);
    }
  }
  const side = (a) => {                  // what drives one coil end
    if (!a) return { kind: 'none' };
    const outs = outsByNet.get(netOf(a)) || [];
    if (outs.length) return { kind: 'out', outs, hs: outs.some((o) => o.side === 'HS'), ls: outs.some((o) => o.side === 'LS') };
    const p = potOf(a);
    return p ? { kind: 'pot', v: p.v, weak: p.weak } : { kind: 'unknown' };
  };
  const descr = (a, d) => d.kind === 'out' ? d.outs.map((o) => `${o.a} ${o.side}`).join(', ') : d.kind === 'pot' ? `${d.v}${d.weak ? ' (renkten tahmin)' : ''}` : d.kind === 'none' ? 'bağlı değil' : 'voltajı bilinmiyor';
  for (const unit of units) {
    const a86 = unitEnds.get(unit)?.['86'], a85 = unitEnds.get(unit)?.['85'];
    const d86 = side(a86), d85 = side(a85);
    const all = [a86, a85, ...[d86, d85].flatMap((d) => d.kind === 'out' ? d.outs.map((o) => o.a) : [])].filter(Boolean);
    const head = `${unit} röle bobini: 86 ← ${descr(a86, d86)}, 85 ← ${descr(a85, d85)}`;
    const x = { term: d86.kind === 'out' ? '86' : '85', output: (d86.kind === 'out' ? d86 : d85).outs[0].a, side: (d86.kind === 'out' ? d86 : d85).outs[0].side };
    const plus = (d) => (d.kind === 'out' && d.hs && !d.ls) || (d.kind === 'pot' && d.v !== 'GND');
    const minus = (d) => (d.kind === 'out' && d.ls && !d.hs) || (d.kind === 'pot' && d.v === 'GND');
    const weak = [d86, d85].some((d) => d.kind === 'pot' && d.weak);
    if ((d86.kind === 'out' && d86.hs && d86.ls) || (d85.kind === 'out' && d85.hs && d85.ls)) { push('warn', `${head}: aynı bobin ucunda hem HS hem LS çıkış var`, refs(...all), unit, x); continue; }
    if (d86.kind === 'none' || d85.kind === 'none') { push('warn', `${head}: bobinin bir ucu bağlı değil`, refs(...all), unit, x); continue; }
    if (d86.kind === 'unknown' || d85.kind === 'unknown') { push('warn', `${head}: bobinin diğer ucunun voltajı bilinmiyor; HS çıkışın karşısı GND, LS çıkışın karşısı +12V olmalı`, refs(...all), unit, x); continue; }
    if (plus(d86) && plus(d85)) { push(weak ? 'warn' : 'error', `${head}: bobinin iki ucu da artı, röle çekmez`, refs(...all), unit, x); continue; }
    if (minus(d86) && minus(d85)) { push(weak ? 'warn' : 'error', `${head}: bobinin iki ucu da eksi, röle çekmez`, refs(...all), unit, x); continue; }
    const both = d86.kind === 'out' && d85.kind === 'out';
    const reversed = plus(d85) && minus(d86);           // + on 85, - on 86
    if (!reversed) { if (both) push('info', `${head}: bobin iki uçtan sürülüyor (HS 86'da, LS 85'te), yön doğru`, refs(...all), unit, x); else note(unit, { ...x, severity: 'ok', text: `${head}: doğru` }); continue; }
    const diode = info[unit]?.diode;
    if (diode === 'yes') push('error', `${head}: diyot ters. Diyotlu rölede 86 artı, 85 eksi olmalı; bu bağlantıda çıkış kısa devre korumasına girer`, refs(...all), unit, x);
    else if (diode === 'no') push('info', `${head}: 85 artı, 86 eksi; röle diyotsuz, yön fark etmez`, refs(...all), unit, x);
    else push('warn', `${head}: 85 artı, 86 eksi ve diyot bilgisi yok. Röle diyotluysa ters bağlı, çıkış kısa devre korumasına girer; diyotsuzsa sorun yok. Rölenin etiketine bakın (86 +, 85 −, diyot sembolü) ya da diyotsuz röle kullanın; bilgi röle kartından seçilebilir`, refs(...all), unit, x);
  }
  return { issues, relays };
}
