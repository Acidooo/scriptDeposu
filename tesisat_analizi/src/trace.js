// Follows one connector pin through the wire list to everything it is wired to.
// Wires join their two ends; a splice (M/S12) and a pin with several wires pass the path on;
// a chassis point (M/T200) ends the path unless throughGround is set, because every ground wire meets there.
// No DOM, no imports beyond connectors.js, so it runs in a worker or in Node.
import { parseAddress } from './connectors.js?v=v1.10.11';

const s = (v) => (v == null ? '' : String(v).trim());
// "C/CN12-3" (dash gives the pin) is the same pin as "C/CN12/3".
const DASH_PIN_KEY = /\/((?:CN|X)[A-Z]{0,2}\d+[A-Z]?)-([A-Z0-9]{1,4})$/i;
export const addrKey = (a) => s(a).replace(/\s+/g, '').replace(DASH_PIN_KEY, '/$1/$2').toLocaleUpperCase('tr-TR');
const natural = (a, b) => String(a).localeCompare(String(b), 'tr', { numeric: true });

/** Kind of one address: 'pin' (connector pin), 'splice', 'ground', 'connector' (connector without a pin), 'other'. */
export function addrInfo(a) {
  const p = parseAddress(a);
  if (!p) return { addr: s(a), conn: s(a), pin: '', kind: 'other' };
  const kind = p.kind === 'splice' ? 'splice' : p.kind === 'ground' ? 'ground' : p.pin ? 'pin' : p.kind === 'connector' ? 'connector' : 'other';
  return { addr: s(a), conn: p.conn, pin: p.pin, kind };
}

/** Graph of the wire list: key -> { addr, info, wires: [{ row, other }] } */
export function buildGraph(rows) {
  const nodes = new Map();
  const get = (a) => {
    const k = addrKey(a);
    if (!nodes.has(k)) nodes.set(k, { key: k, addr: s(a), info: addrInfo(a), wires: [] });
    return nodes.get(k);
  };
  for (const r of rows || []) {
    const a = s(r.from), b = s(r.to);
    if (!a && !b) continue;
    const na = a ? get(a) : null, nb = b ? get(b) : null;
    if (na) na.wires.push({ row: r, other: nb ? nb.key : null });
    if (nb && nb !== na) nb.wires.push({ row: r, other: na ? na.key : null });
  }
  // pins of each connector (for pickers)
  const pinsOf = new Map();
  for (const n of nodes.values()) {
    if (n.info.kind !== 'pin') continue;
    const c = n.info.conn;
    if (!pinsOf.has(c)) pinsOf.set(c, new Map());
    pinsOf.get(c).set(n.info.pin, n.key);
  }
  return { nodes, pinsOf };
}

/** Address key of a connector pin ("M/CN17", "3"), or null when no wire uses it. */
export function pinKey(graph, conn, pin) {
  const m = graph.pinsOf.get(conn);
  if (m && m.has(pin)) return m.get(pin);
  const k = addrKey(`${conn}/${pin}`);
  return graph.nodes.has(k) ? k : null;
}

/**
 * Traces from one address. Returns
 * { start, found, steps: [{ key, addr, kind, conn, pin, depth, parent, row }], endpoints: [step],
 *   splices: [step], grounds: [step], rows: [row], stoppedAt: [addr] }
 * Each step's `parent` / `row` give the way back to the start (path(step)).
 */
export function trace(graph, startAddr, { throughGround = false, maxNodes = 5000 } = {}) {
  const k0 = addrKey(startAddr);
  const start = graph.nodes.get(k0);
  const empty = { start: s(startAddr), found: false, steps: [], endpoints: [], splices: [], grounds: [], rows: [], stoppedAt: [] };
  if (!start) return empty;
  const steps = new Map();
  const rows = [];
  const seenRow = new Set();
  const first = { key: k0, addr: start.addr, ...start.info, depth: 0, parent: null, row: null };
  steps.set(k0, first);
  const queue = [first];
  const stoppedAt = [];
  while (queue.length && steps.size < maxNodes) {
    const st = queue.shift();
    const node = graph.nodes.get(st.key);
    if (st.depth > 0 && st.kind === 'ground' && !throughGround) { stoppedAt.push(st.addr); continue; }
    for (const w of node.wires) {
      if (!seenRow.has(w.row)) { seenRow.add(w.row); rows.push(w.row); }
      if (!w.other || steps.has(w.other)) continue;
      const on = graph.nodes.get(w.other);
      const nx = { key: w.other, addr: on.addr, ...on.info, depth: st.depth + 1, parent: st.key, row: w.row };
      steps.set(w.other, nx);
      queue.push(nx);
    }
  }
  const list = [...steps.values()];
  const others = list.filter((x) => x.key !== k0);
  const byDepth = (a, b) => a.depth - b.depth || natural(a.addr, b.addr);
  return {
    start: start.addr, found: true, steps: list,
    endpoints: others.filter((x) => x.kind === 'pin' || x.kind === 'connector' || x.kind === 'ground' || (x.kind === 'other' && graph.nodes.get(x.key).wires.length < 2)).sort(byDepth),
    splices: others.filter((x) => x.kind === 'splice' || (x.kind === 'other' && graph.nodes.get(x.key).wires.length >= 2)).sort(byDepth),
    grounds: others.filter((x) => x.kind === 'ground').sort(byDepth),
    rows, stoppedAt,
  };
}

/** Steps from the start to `key`: [startStep, ..., step]. */
export function pathTo(result, key) {
  const by = new Map(result.steps.map((x) => [x.key, x]));
  const out = [];
  let cur = by.get(key);
  while (cur) { out.unshift(cur); cur = cur.parent ? by.get(cur.parent) : null; }
  return out;
}
