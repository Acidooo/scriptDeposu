// The ignition relay's battery side and ignition side must never be on one line (user's rule, 2026-12-27):
// "M/T103 and M/T104 must not mix". Wires, splices and fuses (taken as closed) pass the line on, relay contacts are
// open, and transitions to other open harnesses go pin to pin. A join is an error that names the whole way.
// Which T points: the ones the library or the drawing names relay input / relay output, plus M/T103 and M/T104
// unless their names say they are something else. No DOM, no storage.
import { parseAddress } from './checks.js?v=v1.11.7';
import { addrKey } from './trace.js?v=v1.11.7';
import { bridgeOf, bridgeConnMap, harnessOf, harnessCode } from './interharness.js?v=v1.11.7';

const s = (v) => (v == null ? '' : String(v).trim());
const plain = (v) => s(v).toLocaleUpperCase('tr-TR').replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ç/g, 'C').replace(/Ö/g, 'O').replace(/Ü/g, 'U');
const PAIR = ['M/T103', 'M/T104'];

/** 'in' | 'out' for "Röle giriş K15" / "Relay output", else '' */
export function relaySide(name) {
  const n = plain(name);
  if (!/ROLE|RELAY/.test(n)) return '';
  if (/GIRIS|INPUT/.test(n)) return 'in';
  return /CIKIS|OUTPUT/.test(n) ? 'out' : '';
}

/** Pairs of T points of one harness that must stay apart: [[address, address]] */
export function relayPairs(names) {
  const on = (side) => Object.keys(names || {}).filter((a) => relaySide(names[a]) === side);
  const out = [];
  for (const a of on('in')) for (const b of on('out')) out.push([a, b].sort());
  const may = (a) => names && a in names && (!s(names[a]) || relaySide(names[a]));
  if (PAIR.every(may) && !out.some((p) => p[0] === PAIR[0] && p[1] === PAIR[1])) out.push([...PAIR]);
  return out;
}

// docs: [{ rows, name, names }] of different harnesses -> Map(node -> [{ to, row, doc, via }])
function graphOf(docs, table) {
  const g = new Map(), addr = new Map();
  const link = (a, b, e) => { g.get(a).push({ to: b, ...e }); g.get(b).push({ to: a, ...e }); };
  docs.forEach((d, i) => {
    const node = (a) => { const k = `${i}|${addrKey(a)}`; if (!g.has(k)) { g.set(k, []); addr.set(k, s(a)); } return k; };
    const fuses = new Map();
    for (const r of d.rows) {
      const ends = [r.from, r.to].filter((a) => s(a)).map(node);
      if (ends.length === 2 && ends[0] !== ends[1]) link(ends[0], ends[1], { row: r, doc: i, via: 'wire' });
    }
    for (const [k, a] of addr) {
      if (!k.startsWith(`${i}|`)) continue;
      const p = parseAddress(a), m = p.box === 'fuse' && /^(\d+)([AB])$/i.exec(p.pin);
      if (!m) continue;
      const f = `${p.node}/${m[1]}`.toUpperCase();
      if (fuses.has(f)) link(fuses.get(f), k, { via: 'fuse' }); else fuses.set(f, k);
    }
  });
  // transitions: the same pin of the mating connector in the other harness
  const H = docs.map((d) => harnessOf(d.rows));
  const bridge = docs.map((d, i) => {
    const m = new Map();
    for (const [k, a] of addr) { const b = k.startsWith(`${i}|`) && bridgeOf(a); if (b && b.pin && b.near === H[i]) m.set(`${b.far}|${b.conn}|${b.pin}`, k); }
    return m;
  });
  for (let i = 0; i < docs.length; i++) for (let j = i + 1; j < docs.length; j++) {
    const map = bridgeConnMap(docs[i].rows, docs[j].rows, { table, nearCode: harnessCode(docs[i].name), farCode: harnessCode(docs[j].name) });
    for (const [key, k] of bridge[i]) {
      const [far, conn, pin] = key.split('|');
      const other = far === H[j] && map.has(conn) && bridge[j].get(`${H[i]}|${map.get(conn)}|${pin}`);
      if (other) link(k, other, { via: 'bridge' });
    }
  }
  return { g, addr };
}

function shortest(g, from, to) {
  if (!g.has(from) || !g.has(to)) return null;
  const back = new Map([[from, null]]), queue = [from];
  for (let q = 0; q < queue.length && !back.has(to); q++)
    for (const e of g.get(queue[q])) if (!back.has(e.to)) { back.set(e.to, { from: queue[q], e }); queue.push(e.to); }
  if (!back.has(to)) return null;
  const steps = [];
  for (let k = to; back.get(k); k = back.get(k).from) steps.unshift({ ...back.get(k).e, to: k });
  return steps;
}

// one drawing per harness at a time: two revisions of CABIN are never on the way together. MAIN and CABIN are made per
// engine family, so a Deutz one never joins a Yanmar one; the other harnesses are shared by both families.
const PER_FAMILY = new Set(['M', 'C']);
const fits = (c, o) => !PER_FAMILY.has(harnessOf(o.rows)) || c.every((x) => !PER_FAMILY.has(harnessOf(x.rows)) || (x.family || '') === (o.family || ''));
function combos(cur, others, max = 12) {
  const groups = new Map(), own = harnessOf(cur.rows);
  for (const o of others) { const h = harnessOf(o.rows); if (h && h !== own) groups.set(h, [...(groups.get(h) || []), o]); }
  let out = [[cur]];
  for (const list of groups.values()) out = out.flatMap((c) => { const ok = list.filter((o) => fits(c, o)); return ok.length ? ok.map((o) => [...c, o]) : [c]; }).slice(0, max);
  return out;
}

/**
 * cur, others: { rows, name, names, family } (names = { T point: its name or '' }); others are the other open harnesses.
 * Returns issues for cur: joins whose way uses at least one of its wires.
 */
export function relaySideIssues(cur, others = [], { table = [] } = {}) {
  const issues = [], seen = new Set();
  for (const docs of combos(cur, others)) {
    const pairs = docs.flatMap((d, i) => relayPairs(d.names).map(([a, b]) => ({ i, a, b })));
    if (!pairs.length) continue;
    const { g, addr } = graphOf(docs, table);
    for (const { i, a, b } of pairs) {
      const id = `${docs[i].name}|${a}|${b}`;
      if (seen.has(id)) continue;
      const way = shortest(g, `${i}|${addrKey(a)}`, `${i}|${addrKey(b)}`);
      const mine = (way || []).filter((e) => e.row && e.doc === 0).map((e) => e.row);
      if (!mine.length) continue;
      seen.add(id);
      const nm = (x) => (s(docs[i].names[x]) ? `${x} (${s(docs[i].names[x])})` : x);
      const text = way.reduce((t, e) => `${t}${e.via === 'fuse' ? ' → (sigorta) ' : e.via === 'bridge' ? ' ⇄ (geçiş) ' : ' → '}${addr.get(e.to)}`, a);
      issues.push({ severity: 'error', rule: 'relay-sides', rowRefs: mine.map((r) => ({ tableId: r.tableId, rowIndex: r.rowIndex })),
        message: `${nm(a)} ile ${nm(b)} aynı hatta birleşiyor: kontak kapalıyken de akü 12V kontak hattına geçer. Yol: ${text}` });
    }
  }
  return issues;
}
