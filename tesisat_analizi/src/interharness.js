// Wires that pass from one harness to another through a mating connector.
// User's naming: M = main, C = cabin, CA = cabin lighting, CL = cabin lights, SC = side console.
// In harness B's drawing the connector to harness A is "A-B/CNn"; in A's drawing the same connector is "B-A/CNn",
// and pin p on one side meets pin p on the other (e.g. MAIN "C-M/CN1/5" <-> CABIN "M-C/CN1/5").
// Pure module: no DOM, runs in Node for tests.
const s = (v) => (v == null ? '' : String(v).trim());
const up = (v) => s(v).replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
export const HARNESS_NAMES = { M: 'Main', C: 'Kabin', CA: 'Kabin aydınlatma', CL: 'Kabin lambaları', SC: 'Yan konsol' };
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
  const m = BRIDGE_RE.exec(up(addr));
  return m ? { far: m[1], near: m[2], conn: m[3], pin: m[4] || '' } : null;
}
/** Address of the same pin as written in the other harness's drawing. */
export const mateAddress = (b) => `${b.near}-${b.far}/${b.conn}${b.pin ? '/' + b.pin : ''}`;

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
/**
 * Which connector on the far side mates with each bridge connector of the near side: the same number when both
 * sides have it (MAIN C-M/CN1 <-> CABIN M-C/CN1), else the one connector left over on each side
 * (CABIN CA-C/CN6 <-> CABIN-lighting C-CA/CN1). Returns Map nearConn -> farConn.
 */
export function bridgeConnMap(nearRows, farRows) {
  const hn = harnessOf(nearRows), hf = harnessOf(farRows), out = new Map();
  if (!hn || !hf || hn === hf) return out;
  const conns = (rows, near, far) => new Set([...bridgePins(rows, near, far).keys()]);
  const A = conns(nearRows, hn, hf), B = conns(farRows, hf, hn);
  for (const c of A) if (B.has(c)) out.set(c, c);
  const restA = [...A].filter((c) => !B.has(c)), restB = [...B].filter((c) => !A.has(c));
  if (restA.length === 1 && restB.length === 1) out.set(restA[0], restB[0]);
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
  const map = bridgeConnMap(a.rows, b.rows), mapped = new Set(map.values());
  const pairsList = [...map.entries()];
  for (const c of pa.keys()) if (!map.has(c)) pairsList.push([c, null]);
  for (const c of pb.keys()) if (!mapped.has(c)) pairsList.push([null, c]);
  for (const [ca, cb] of pairsList.sort((x, y) => natural(x[0] || x[1], y[0] || y[1]))) {
    const A = (ca && pa.get(ca)) || new Map(), B = (cb && pb.get(cb)) || new Map();
    const conn = ca || cb;
    const aName = `${hb}-${ha}/${ca || cb}`, bName = `${ha}-${hb}/${cb || ca}`;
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
