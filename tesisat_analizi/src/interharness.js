// Wires that pass from one harness to another through a mating connector.
// User's naming: M = main, C = cabin, CA = cabin lighting, CL = cabin lights, SC = side console.
// In harness B's drawing the connector to harness A is "A-B/CNn"; in A's drawing the same connector is "B-A/CNn",
// and pin p on one side meets pin p on the other (e.g. MAIN "C-M/CN1/5" <-> CABIN "M-C/CN1/5").
// Pure module: no DOM, runs in Node for tests.
const s = (v) => (v == null ? '' : String(v).trim());
const up = (v) => s(v).replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
export const HARNESS_NAMES = { M: 'Main', C: 'Kabin', CA: 'Kabin aydınlatma', CL: 'Çalışma lambası', SC: 'Yan konsol', BC: 'Bom' };
const BRIDGE_RE = /^([A-Z]{1,3})-([A-Z]{1,3})\/(CN\d+[A-Z]?)(?:[/-](.+))?$/;

/** The harness a wire list belongs to: the most common plain prefix ("M" in "M/CN12/3"). */
export function harnessOf(rows) {
  const c = new Map();
  for (const r of rows || []) for (const a of [r.from, r.to]) {
    const m = /^([A-Z]{1,3})\//.exec(up(a));
    if (m) c.set(m[1], (c.get(m[1]) || 0) + 1);
  }
  let best = '', n = 0;
  for (const [k, v] of c) if (v > n) { best = k; n = v; }
  return best;
}
/** "C-M/CN1/5" -> { far: 'C', near: 'M', conn: 'CN1', pin: '5' } or null */
export function bridgeOf(addr) {
  const a = up(addr);
  // a connector that is a transition under another name (MAIN M/CN19 = BOOM transition "BC-M/CN1";
  // CABIN CA-C/CN6 = lighting's C-CA/CN1); user-defined pairs only
  const c = CONN_RE.exec(a);
  const al = c && ALIAS.get(c[1]);
  if (al) return { ...al, pin: c[2] || '', alias: c[1] };
  const m = BRIDGE_RE.exec(a);
  return m ? { far: m[1], near: m[2], conn: m[3], pin: m[4] || '' } : null;
}
/** Address of the same pin as written in the other harness's drawing. */
export const mateAddress = (b, farRows) => `${drawnName(`${b.near}-${b.far}/${b.conn}`, farRows)}${b.pin ? '/' + b.pin : ''}`;
/** The name a drawing uses for a transition: one transition can have several names (CA/CN6 and CL-CA/CN6), so with
 * rows the one that occurs there, else the first known. */
function drawnName(name, rows) {
  const names = [...(REAL.get(name) || []), name];
  if (names.length === 1 || !rows) return names[0];
  const has = (n) => rows.some((r) => [r.from, r.to].some((x) => { const a = up(x); return a.startsWith(n) && /^[/-]|^$/.test(a.slice(n.length)); }));
  return names.find(has) || names[0];
}
// Transition aliases: plain connector -> the transition it is, as written from its own harness.
// User's rule: MAIN's M/CN19 is the boom transition (BOOM drawing writes it M-BC/CN1). More come from the library.
const CONN_RE = /^([A-Z]{1,3}(?:-[A-Z]{1,3})?\/[A-Z]*\d+[A-Z]?)(?:[/-](.+))?$/;
const DEFAULT_ALIASES = [
  { conn: 'M/CN19', bridge: 'BC-M/CN1' },     // MAIN boom transition = BOOM M-BC/CN1
  { conn: 'CA-C/CN6', bridge: 'CA-C/CN1' },   // CABIN CA-C/CN6 = CABIN LIGHTING C-CA/CN1 (21 pins)
  { conn: 'SC-C/CN7', bridge: 'SC-C/CN1' },   // CABIN SC-C/CN7 = side console C-SC/CN1
  { conn: 'CA/CN6', bridge: 'CL-CA/CN1' },    // CABIN LIGHTING CA/CN6 = WORKING LAMP CL/CN1
  { conn: 'CL-CA/CN6', bridge: 'CL-CA/CN1' }, // the same one under its newer name (drawings of 2026-12-28)
  { conn: 'CL/CN1', bridge: 'CA-CL/CN1' },    // newer name CA-CL/CN1 needs no row
];
let ALIAS = new Map(), REAL = new Map();
/** list: [{ conn: 'M/CN19', bridge: 'BC-M/CN1' }] (library rows); the built-in ones always apply unless overridden */
export function setBridgeAliases(list = []) {
  ALIAS = new Map(); REAL = new Map();
  const own = new Set();   // names from the library
  for (const e of [...DEFAULT_ALIASES, ...(list || [])]) {
    const conn = up(e.conn), m = BRIDGE_RE.exec(up(e.bridge));
    if (!/^[A-Z]{1,3}(?:-[A-Z]{1,3})?\/[A-Z]*\d+[A-Z]?$/.test(conn) || !m || m[4]) continue;
    // library rows replace the default names of the same transition; several library rows stay side by side
    if ((list || []).includes(e)) { for (const [k, v] of ALIAS) if (!own.has(k) && v.far === m[1] && v.near === m[2] && v.conn === m[3]) ALIAS.delete(k); own.add(conn); }
    ALIAS.set(conn, { far: m[1], near: m[2], conn: m[3] });
  }
  for (const [conn, v] of ALIAS) { const n = `${v.far}-${v.near}/${v.conn}`; REAL.set(n, [...(REAL.get(n) || []), conn]); }
  return ALIAS.size;
}
setBridgeAliases();

// pin -> [{ row, other }] for every bridge connector of one wire list that leads to harness `far`
function bridgePins(rows, near, far) {
  const out = new Map(); // "CN1" -> Map(pin -> [{row, other}])
  for (const r of rows || []) for (const [a, o] of [[r.from, r.to], [r.to, r.from]]) {
    const b = bridgeOf(a);
    if (!b || b.near !== near || b.far !== far || !b.pin) continue;
    if (!out.has(b.conn)) out.set(b.conn, new Map());
    const m = out.get(b.conn);
    if (!m.has(b.pin)) m.set(b.pin, []);
    m.get(b.pin).push({ row: r, other: s(o), addr: s(a) });
  }
  return out;
}
/** Harness code from a file name ("T123456789_ANY.dwg" -> "T123456789"), else ''. */
export function harnessCode(fileName) {
  const m = /(?:^|[^A-Z0-9])(T\d{6,})/i.exec(s(fileName));
  return m ? m[1].toUpperCase() : '';
}
// user's transition table, kept in this browser: [{ a, ac, b, bc }] e.g. { a: harness code, ac: 'CA-C/CN6', b: code, bc: 'C-CA/CN1' }
const TABLE_KEY = 'tesisat.bridges.v1';
const store = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };
export function loadBridgeTable() { try { const v = JSON.parse(store()?.getItem(TABLE_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
export function saveBridgeTable(list) { try { store()?.setItem(TABLE_KEY, JSON.stringify(list || [])); } catch (e) { /* ignore */ } }

/**
 * Which connector on the far side mates with each bridge connector of the near side: the same number when both
 * sides have it (MAIN C-M/CN1 <-> CABIN M-C/CN1), else the one connector left over on each side
 * (CABIN CA-C/CN6 <-> CABIN-lighting C-CA/CN1). Returns Map nearConn -> farConn.
 */
export function bridgeConnMap(nearRows, farRows, { table = [], nearCode = '', farCode = '', sources } = {}) {
  const hn = harnessOf(nearRows), hf = harnessOf(farRows), out = new Map();
  if (!hn || !hf || hn === hf) return out;
  const conns = (rows, near, far) => new Set([...bridgePins(rows, near, far).keys()]);
  const A = conns(nearRows, hn, hf), B = conns(farRows, hf, hn);
  const used = new Set();
  const set = (a, b, src) => { if (!out.has(a) && !used.has(b)) { out.set(a, b); used.add(b); sources?.set(a, src); } };
  // 1. the user's table, matched by harness code
  for (const t of table || []) {
    const ac = bridgeOf(t.ac), bc = bridgeOf(t.bc);
    if (!ac || !bc) continue;
    if (nearCode && up(t.a) === nearCode && up(t.b) === farCode) set(ac.conn, bc.conn, 'tablo');
    else if (nearCode && up(t.b) === nearCode && up(t.a) === farCode) set(bc.conn, ac.conn, 'tablo');
  }
  // 2. same number on both sides. Different numbers are never guessed (user: transition pairs are theirs to
  // define); they come from the alias list or the user's table, else the pin shows as "eşi bulunamadı".
  for (const c of A) if (B.has(c)) set(c, c, 'aynı numara');
  return out;
}
const natural = (a, b) => String(a).localeCompare(String(b), 'tr', { numeric: true });
const sizeNum = (v) => { const m = /(\d+(?:[.,]\d+)?)/.exec(s(v)); return m ? parseFloat(m[1].replace(',', '.')) : null; };

/**
 * Compares the mating connectors of two open harnesses.
 * a, b: { rows, name, pot? (Map address -> {label}) }. Returns { pairs, issues } where issues are for harness a
 * (rowRefs point into a.rows) and messages name harness b.
 */
export function compareHarnesses(a, b) {
  const ha = harnessOf(a.rows), hb = harnessOf(b.rows);
  const res = { ha, hb, pairs: [], issues: [] };
  if (!ha || !hb || ha === hb) return res;
  const pa = bridgePins(a.rows, ha, hb), pb = bridgePins(b.rows, hb, ha);
  const ref = (r) => ({ tableId: r.tableId, rowIndex: r.rowIndex });
  const push = (severity, rule, message, rows, detail) => res.issues.push({ severity, rule, message, rowRefs: rows.map(ref), ...(detail ? { detail } : {}) });
  const map = bridgeConnMap(a.rows, b.rows, { table: a.table, nearCode: harnessCode(a.name), farCode: harnessCode(b.name) }), mapped = new Set(map.values());
  const pairsList = [...map.entries()];
  for (const c of pa.keys()) if (!map.has(c)) pairsList.push([c, null]);
  for (const c of pb.keys()) if (!mapped.has(c)) pairsList.push([null, c]);
  for (const [ca, cb] of pairsList.sort((x, y) => natural(x[0] || x[1], y[0] || y[1]))) {
    const A = (ca && pa.get(ca)) || new Map(), B = (cb && pb.get(cb)) || new Map();
    const conn = ca || cb;
    const real = drawnName;   // the name each drawing uses (CABIN "CA-C/CN6", not the paired "CA-C/CN1")
    const aName = real(`${hb}-${ha}/${ca || cb}`, a.rows), bName = real(`${ha}-${hb}/${cb || ca}`, b.rows);
    res.pairs.push({ conn, aName, bName, aPins: A.size, bPins: B.size });
    if (ca && !cb) { push('error', 'bridge-open', `${aName}: karşı tesisatta (${b.name || hb}) eşi bulunamadı`, [...A.values()].flat().map((w) => w.row)); continue; }
    if (!A.size) continue; // nothing of this connector in harness a to point at
    for (const pin of [...new Set([...A.keys(), ...B.keys()])].sort(natural)) {
      const wa = A.get(pin) || [], wb = B.get(pin) || [];
      const detail = { addr: `${aName}/${pin}`, role: `${b.name || hb}: ${bName}/${pin}`, wires: [...wa.map((w) => ({ code: s(w.row.code), color: s(w.row.color), size: s(w.row.size), other: w.other })), ...wb.map((w) => ({ code: s(w.row.code), color: s(w.row.color), size: s(w.row.size), other: `${b.name || hb}: ${w.other}` }))] };
      if (!wb.length) { push('error', 'bridge-open', `${aName}/${pin} dolu, karşı tesisatta (${b.name || hb}) ${bName}/${pin} boş`, wa.map((w) => w.row), detail); continue; }
      if (!wa.length) continue; // reported from the other side when that harness is the current one; noted in pairs
      const ra = wa[0].row, rb = wb[0].row;
      const diff = [];
      if (up(ra.color) && up(rb.color) && up(ra.color) !== up(rb.color)) diff.push(`renk ${s(ra.color)} ↔ ${s(rb.color)}`);
      const sa = sizeNum(ra.size), sb = sizeNum(rb.size);
      if (sa && sb && Math.abs(sa - sb) > 1e-6) diff.push(`kesit ${s(ra.size)} ↔ ${s(rb.size)}`);
      if (s(ra.code) && s(rb.code) && up(ra.code) !== up(rb.code)) diff.push(`kod ${s(ra.code)} ↔ ${s(rb.code)}`);
      // colour or size changing at the connector is a likely mistake (user); a different wire code is only noted
      const bad = diff.some((x) => x.startsWith('renk') || x.startsWith('kesit'));
      if (diff.length) push(bad ? 'warn' : 'info', bad ? 'bridge-mismatch' : 'bridge-diff', `${aName}/${pin} ↔ ${b.name || hb} ${bName}/${pin}: ${diff.join(', ')}`, wa.map((w) => w.row), detail);
      const la = a.pot?.get(wa[0].addr)?.label, lb = b.pot?.get(wb[0].addr)?.label;
      if (la && lb && la !== lb && !/\?/.test(la + lb)) push('warn', 'bridge-potential', `${aName}/${pin} burada ${la}, ${b.name || hb} tarafında ${lb}`, wa.map((w) => w.row), detail);
    }
    const onlyB = [...B.keys()].filter((p) => !A.has(p));
    if (onlyB.length) push('error', 'bridge-open', `${aName}: ${onlyB.sort(natural).join(', ')} pinleri boş, karşı tesisatta (${b.name || hb}) ${bName} üzerinde dolu`, [], { addr: aName, role: `${b.name || hb}: ${bName}`, wires: onlyB.flatMap((p) => B.get(p).map((w) => ({ code: s(w.row.code), color: s(w.row.color), size: s(w.row.size), other: `${bName}/${p} → ${w.other}` }))) });
  }
  return res;
}
