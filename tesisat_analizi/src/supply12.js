// Two kinds of 12V (user's rule, 2026-12-25): yellow wires carry the battery's 12V all the time (T30),
// red wires the 12V that comes after the ignition / accessory position (T15). Twisted wires are left out,
// because CAN_HIGH is yellow too. Cables of 6 mm² and above are only red or black, so their red says plus, not which 12V
// (user's rule, 2026-12-27; checks.js leaves them out of supplyWires). These are hints, so the checks only warn.
//  - one 12V line with both yellow and red wires
//  - a fuse whose two sides are of different kinds (red feed, yellow load or the other way round)
//  - a pin named T15 / kontak on a yellow line, or T30 / akü on a red line
import { parseAddress } from './checks.js?v=v1.11.3';

const s = (v) => (v == null ? '' : String(v).trim());
const KIND = { bat: 'sarı (akü, T30)', ign: 'kırmızı (kontak, T15)' };
const pinSupply = (name) => {
  const n = s(name).toLocaleUpperCase('tr-TR');
  if (/\bT15\b|\bKL\.?\s*15\b|KONTAK|IGN/.test(n)) return 'ign';
  if (/\bT30\b|\bKL\.?\s*30\b|AKÜ|BATTERY|BAT\+/.test(n)) return 'bat';
  return '';
};

export function supplyIssues(rows, pot, opts = {}) {
  const pinNameOf = opts.pinNameOf || (() => '');
  const issues = [];
  if (!pot?.nets) return issues;
  const key = (r) => `${r.tableId}\u0001${r.rowIndex}`;
  const byKey = new Map(rows.map((r) => [key(r), r]));
  const label = (ref) => { const r = byKey.get(key(ref)); return r ? `${s(r.from) || '?'} → ${s(r.to) || '?'} ${s(r.color)}` : ''; };
  const push = (message, refs) => issues.push({ severity: 'warn', rule: 'supply-kind', message, rowRefs: refs });
  const netOf = new Map();
  for (const n of pot.nets) for (const a of n.addresses) netOf.set(a, n);
  const name = (n) => n.addresses.find((a) => parseAddress(a).kind === 'splice') || n.addresses[0];
  // 1. a line with both kinds
  for (const n of pot.nets) {
    if (n.supply !== 'mix') continue;
    const y = n.supplyWires.filter((w) => w.supply === 'bat'), r = n.supplyWires.filter((w) => w.supply === 'ign');
    push(`12V hattı ${name(n)}: hem sarı (akü) hem kırmızı (kontak) kablo var. Sarı: ${y.map((w) => label(w.rowRef)).join(', ')}; kırmızı: ${r.map((w) => label(w.rowRef)).join(', ')}`, n.supplyWires.map((w) => w.rowRef));
  }
  // 2. a fuse whose sides are of different kinds
  const fuses = new Map();
  for (const n of pot.nets) for (const a of n.addresses) {
    const p = parseAddress(a); const m = p.box === 'fuse' && /^(\d+)([AB])$/i.exec(p.pin);
    if (!m) continue;
    const k = `${p.node}/${m[1]}`; if (!fuses.has(k)) fuses.set(k, new Map()); fuses.get(k).set(m[2].toLowerCase(), n);
  }
  for (const [k, sides] of fuses) {
    const a = sides.get('a'), b = sides.get('b');
    if (!a || !b || a === b) continue;
    const ka = a.supply, kb = b.supply;
    if ((ka === 'bat' && kb === 'ign') || (ka === 'ign' && kb === 'bat'))
      push(`${k} sigortası: a ucu ${KIND[ka]}, b ucu ${KIND[kb]}. Bir sigortanın iki ucu aynı türde 12V taşır`, [...a.supplyWires, ...b.supplyWires].map((w) => w.rowRef));
  }
  // 3. pin names that say T15 / T30
  const seen = new Set();
  for (const r of rows) for (const a of [s(r.from), s(r.to)]) {
    if (!a || seen.has(a)) continue; seen.add(a);
    const p = parseAddress(a); if (!p.pin) continue;
    const nm = pinNameOf(p.node, p.pin); const want = pinSupply(nm); const n = netOf.get(a);
    if (!want || !n || !n.supply || n.supply === 'mix' || n.supply === want) continue;
    push(`${a} "${nm}" pini ${KIND[want]} 12V ister, ama hattındaki kablolar ${KIND[n.supply]}`, n.supplyWires.map((w) => w.rowRef));
  }
  return issues;
}
