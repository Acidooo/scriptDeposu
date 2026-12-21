// Revision compare: which wires were added, removed or changed between two versions of a harness.
// Pure module (no DOM), runs in the page, a worker or Node.
//
//   diffHarness(oldRows, newRows, { oldConnectors, newConnectors }) -> {
//     added:   [{ status:'added', new: Row }],
//     removed: [{ status:'removed', old: Row }],
//     changed: [{ status:'changed', old, new, by, swapped, fields: [{ key, old, new }] }],
//     same:    [{ status:'same', old, new, by, swapped }],
//     connectors: { added:[{name,pins}], removed:[{name,pins}],
//                   changed:[{ name, pinsAdded:[], pinsRemoved:[], description?:{old,new}, parts?:{added,removed} }] },
//     stats: { added, removed, changed, same, swapped, oldRows, newRows, fieldCounts:{key:n} }
//   }
//
// Matching, in this order (each wire is matched at most once):
//   1. identical wire (all compared fields equal; 1./2. address may be swapped)
//   2. same wire code, when the code is used once in each file; a code used on several wires is
//      paired by the most similar wire with that code
//   3. same two ends (either order)
//   4. one end the same, at an address used by only one remaining wire in each file
//      (a pin move or a wire re-routed to another connector), when colour, size or code agree too
// `by` says which step matched ('same', 'code', 'ends', 'oneEnd').
//
// Compared fields: from, to, color, size, type, code, twisted, plus any other plain field both readers may
// add later (length, part numbers, terminals …). Position and bookkeeping fields are ignored.

export const BASE_FIELDS = ['from', 'to', 'color', 'size', 'type', 'code', 'twisted'];
export const FIELD_LABEL = {
  from: '1. Adres', to: '2. Adres', color: 'Renk', size: 'Kesit', type: 'Kablo tipi', code: 'Kablo kodu', twisted: 'Twisted',
  length: 'Uzunluk', part: 'Parça no', partNo: 'Parça no', terminal: 'Terminal', terminal1: '1. Terminal', terminal2: '2. Terminal',
  seal1: '1. Conta', seal2: '2. Conta',
};
const IGNORE = new Set(['tableId', 'rowIndex', 'x', 'y', 'note', 'twistGroup', 'twistPair', 'fileId', 'issue', 'potential']);

const s = (v) => (v == null ? '' : String(v).trim());
const up = (v) => s(v).replace(/\s+/g, ' ').toUpperCase();
function sizeNorm(v) {
  const t = s(v).replace(/\s+/g, '');
  const m = t.match(/^(\d+(?:[.,]\d+)?)(?:mm²|mm2|mm\^2|mm|qmm)?$/i);
  return m ? String(parseFloat(m[1].replace(',', '.'))) : up(v);
}
function lengthNorm(v) {
  const t = s(v).replace(/\s+/g, '');
  const m = t.match(/^(\d+(?:[.,]\d+)?)(mm|cm|m)?$/i);
  if (!m) return up(v);
  const n = parseFloat(m[1].replace(',', '.')) * ({ cm: 10, m: 1000 }[(m[2] || '').toLowerCase()] || 1);
  return String(Math.round(n * 100) / 100);
}
// value used for comparing (display keeps the raw value)
export function normValue(key, v) {
  if (key === 'twisted') return v === true || /^(1|true|evet|yes|x|twisted)$/i.test(s(v)) ? '1' : '';
  if (key === 'size') return sizeNorm(v);
  if (key === 'length') return lengthNorm(v);
  // a wire number saved from a spreadsheet as text "269.0" is the same wire as "269"
  if (key === 'code') return up(v).replace(/^(\d+)\.0+$/, '$1');
  return up(v);
}

// connector part of an address: "M/CN12/3" -> "M/CN12", "M/S12" -> "M/S12"
export function nodeOfAddress(a) {
  const t = s(a);
  if (!t) return '';
  const p = t.split('/');
  const d = DASH_PIN.exec(p[p.length - 1]);
  if (d) return p.slice(0, -1).concat(d[1]).join('/');
  return p.length > 2 ? p.slice(0, -1).join('/') : t;
}
// "M/CN12-3": the dash gives the pin
const DASH_PIN = /^((?:CN|X)[A-Z]{0,2}\d+[A-Z]?)-([A-Z0-9]{1,4})$/i;
function pinOfAddress(a) {
  const p = s(a).split('/');
  const d = DASH_PIN.exec(p[p.length - 1]);
  if (d) return d[2];
  return p.length > 2 ? p[p.length - 1] : '';
}

function fieldsOf(oldRows, newRows) {
  const extra = new Set();
  for (const r of [...oldRows, ...newRows]) {
    for (const [k, v] of Object.entries(r)) {
      if (BASE_FIELDS.includes(k) || IGNORE.has(k) || k.startsWith('_')) continue;
      if (v == null || typeof v === 'object' || typeof v === 'function') continue;
      if (s(v)) extra.add(k);
    }
  }
  return [...BASE_FIELDS, ...[...extra].sort()];
}

function usable(rows) {
  return (rows || []).filter((r) => r && ['from', 'to', 'color', 'size', 'type', 'code'].some((k) => s(r[k])));
}

export function diffHarness(oldRows, newRows, options = {}) {
  const A = usable(oldRows), B = usable(newRows);
  const fields = fieldsOf(A, B);
  const prep = (r, i) => {
    const n = {};
    for (const k of fields) n[k] = normValue(k, r[k]);
    return { r, i, n, ends: [n.from, n.to] };
  };
  const old = A.map(prep), neu = B.map(prep);
  const usedA = new Set(), usedB = new Set();
  const pairs = [];

  // field differences; `swap` = compare old.from with new.to
  const diffFields = (a, b, swap) => {
    const out = [];
    for (const k of fields) {
      let ka = k;
      if (swap && k === 'from') ka = 'to'; else if (swap && k === 'to') ka = 'from';
      if (a.n[ka] !== b.n[k]) out.push({ key: k, old: k === 'twisted' ? (a.n[ka] ? 'Evet' : '') : s(a.r[ka]), new: k === 'twisted' ? (b.n[k] ? 'Evet' : '') : s(b.r[k]) });
    }
    return out;
  };
  // orientation with fewer differences (an address mismatch counts double)
  const orient = (a, b) => {
    const cost = (sw) => diffFields(a, b, sw).reduce((c, f) => c + (f.key === 'from' || f.key === 'to' ? 2 : 1), 0);
    const c0 = cost(false), c1 = cost(true);
    return c1 < c0 ? { swap: true, cost: c1 } : { swap: false, cost: c0 };
  };
  const take = (a, b, by) => {
    usedA.add(a.i); usedB.add(b.i);
    const { swap } = orient(a, b);
    const f = diffFields(a, b, swap);
    pairs.push({ a, b, by: f.length ? by : 'same', swapped: swap, fields: f });
  };
  const freeA = () => old.filter((x) => !usedA.has(x.i));
  const freeB = () => neu.filter((x) => !usedB.has(x.i));

  // 1. identical wires
  const fullKey = (x, swap) => fields.map((k) => (swap && k === 'from' ? x.n.to : swap && k === 'to' ? x.n.from : x.n[k])).join('\u0001');
  const byFull = new Map();
  for (const b of neu) { const k = fullKey(b, false); if (!byFull.has(k)) byFull.set(k, []); byFull.get(k).push(b); }
  for (const a of old) {
    for (const k of [fullKey(a, false), fullKey(a, true)]) {
      const list = byFull.get(k);
      const b = list?.find((x) => !usedB.has(x.i));
      if (b) { take(a, b, 'same'); break; }
    }
  }

  // 2. wire code
  const group = (list, keyFn) => { const m = new Map(); for (const x of list) { const k = keyFn(x); if (!k) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
  {
    const ga = group(freeA(), (x) => x.n.code), gb = group(freeB(), (x) => x.n.code);
    for (const [code, la] of ga) {
      const lb = gb.get(code);
      if (!lb) continue;
      if (la.length === 1 && lb.length === 1) { take(la[0], lb[0], 'code'); continue; }
      // code used on several wires: pair the most similar ones, but only if they share an end
      const cand = [];
      for (const a of la) for (const b of lb) {
        const shared = a.ends.some((e) => e && b.ends.includes(e));
        if (shared) cand.push({ a, b, cost: orient(a, b).cost });
      }
      cand.sort((p, q) => p.cost - q.cost);
      for (const c of cand) if (!usedA.has(c.a.i) && !usedB.has(c.b.i)) take(c.a, c.b, 'code');
    }
  }

  // 3. same two ends
  {
    const endsKey = (x) => (x.ends[0] || x.ends[1] ? [...x.ends].sort().join('\u0001') : '');
    const gb = group(freeB(), endsKey);
    const cand = [];
    for (const a of freeA()) {
      const lb = gb.get(endsKey(a));
      if (lb) for (const b of lb) cand.push({ a, b, cost: orient(a, b).cost });
    }
    cand.sort((p, q) => p.cost - q.cost);
    for (const c of cand) if (!usedA.has(c.a.i) && !usedB.has(c.b.i)) take(c.a, c.b, 'ends');
  }

  // 4. one end the same, at an address only this wire uses (among unmatched wires)
  {
    const fa = freeA(), fb = freeB();
    const count = (list) => { const m = new Map(); for (const x of list) for (const e of new Set(x.ends)) if (e) m.set(e, (m.get(e) || 0) + 1); return m; };
    const ca = count(fa), cb = count(fb);
    const cand = [];
    for (const a of fa) for (const b of fb) {
      const shared = a.ends.filter((e) => e && b.ends.includes(e) && ca.get(e) === 1 && cb.get(e) === 1);
      if (!shared.length) continue;
      const agree = ['color', 'size', 'code'].filter((k) => a.n[k] && a.n[k] === b.n[k]).length;
      if (!agree) continue;
      cand.push({ a, b, cost: orient(a, b).cost - agree });
    }
    cand.sort((p, q) => p.cost - q.cost);
    for (const c of cand) if (!usedA.has(c.a.i) && !usedB.has(c.b.i)) take(c.a, c.b, 'oneEnd');
  }

  const changed = [], same = [];
  const fieldCounts = {};
  for (const p of pairs) {
    const e = { old: p.a.r, new: p.b.r, by: p.by, swapped: p.swapped };
    if (p.fields.length) {
      changed.push({ status: 'changed', ...e, fields: p.fields });
      for (const f of p.fields) fieldCounts[f.key] = (fieldCounts[f.key] || 0) + 1;
    } else same.push({ status: 'same', ...e });
  }
  const removed = old.filter((x) => !usedA.has(x.i)).map((x) => ({ status: 'removed', old: x.r }));
  const added = neu.filter((x) => !usedB.has(x.i)).map((x) => ({ status: 'added', new: x.r }));
  const byPos = (r) => [s(r.tableId), Number(r.rowIndex) || 0];
  const cmp = (ra, rb) => { const [ta, ia] = byPos(ra), [tb, ib] = byPos(rb); return ta.localeCompare(tb, undefined, { numeric: true }) || ia - ib; };
  changed.sort((p, q) => cmp(p.new, q.new));
  added.sort((p, q) => cmp(p.new, q.new));
  removed.sort((p, q) => cmp(p.old, q.old));

  const connectors = diffConnectors(A, B, options.oldConnectors, options.newConnectors);
  return {
    fields, added, removed, changed, same, connectors,
    stats: {
      added: added.length, removed: removed.length, changed: changed.length, same: same.length,
      swapped: pairs.filter((p) => p.swapped).length, oldRows: A.length, newRows: B.length, fieldCounts,
    },
  };
}

// connectors (and splices / terminals) that appear in only one version, and pins that appear or go away
function diffConnectors(A, B, oldConn, newConn) {
  const nodes = (rows) => {
    const m = new Map();
    for (const r of rows) for (const a of [r.from, r.to]) {
      const n = nodeOfAddress(a);
      if (!n) continue;
      const key = up(n);
      if (!m.has(key)) m.set(key, { name: s(n), pins: new Set() });
      const p = pinOfAddress(a);
      if (p) m.get(key).pins.add(up(p));
    }
    return m;
  };
  const na = nodes(A), nb = nodes(B);
  const sortPins = (set) => [...set].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
  const info = (map, name) => (map ? map[name] || Object.values(map).find((c) => c && up(c.id) === up(name)) || null : null);
  const desc = (map, name) => s(info(map, name)?.description);
  // part numbers from connectors.js (`parts: [{ role, pn }]`), as "role pn" strings
  const parts = (map, name) => { const p = info(map, name)?.parts; return Array.isArray(p) ? [...new Set(p.map((x) => `${s(x.role) || 'part'} ${up(x.pn)}`).filter((x) => x.trim()))].sort() : null; };
  const added = [], removed = [], changed = [];
  for (const [k, n] of nb) if (!na.has(k)) added.push({ name: n.name, pins: sortPins(n.pins), description: desc(newConn, n.name) });
  for (const [k, n] of na) if (!nb.has(k)) removed.push({ name: n.name, pins: sortPins(n.pins), description: desc(oldConn, n.name) });
  for (const [k, a] of na) {
    const b = nb.get(k);
    if (!b) continue;
    const pinsAdded = sortPins([...b.pins].filter((p) => !a.pins.has(p)));
    const pinsRemoved = sortPins([...a.pins].filter((p) => !b.pins.has(p)));
    const da = desc(oldConn, a.name), db = desc(newConn, b.name);
    const e = { name: b.name, pinsAdded, pinsRemoved };
    if (da && db && up(da) !== up(db)) e.description = { old: da, new: db };
    const pa = parts(oldConn, a.name), pb = parts(newConn, b.name);
    if (pa && pb) {
      const partsAdded = pb.filter((x) => !pa.includes(x)), partsRemoved = pa.filter((x) => !pb.includes(x));
      if (partsAdded.length || partsRemoved.length) e.parts = { added: partsAdded, removed: partsRemoved };
    }
    if (pinsAdded.length || pinsRemoved.length || e.description || e.parts) changed.push(e);
  }
  const byName = (x, y) => x.name.localeCompare(y.name, undefined, { numeric: true });
  return { added: added.sort(byName), removed: removed.sort(byName), changed: changed.sort(byName) };
}

// Sheets for the Excel export (plain arrays; style numbers match export.js STYLE: 2 = red, 3 = yellow, 4 = green)
export function diffSheets(diff, oldName, newName) {
  const label = (k) => FIELD_LABEL[k] || k;
  const BY = { code: 'kablo kodu', ends: 'iki uç', oneEnd: 'tek uç', same: 'aynı' };
  const extra = diff.fields.filter((k) => !BASE_FIELDS.includes(k));
  const cols = ['from', 'to', 'color', 'size', 'type', 'code', 'twisted', ...extra];
  const val = (r, k) => (!r ? '' : k === 'twisted' ? (r.twisted === true || normValue('twisted', r.twisted) ? 'Evet' : '') : s(r[k]));
  const head = ['Durum', 'Eski tablo', 'Eski satır', 'Yeni tablo', 'Yeni satır', ...cols.map(label), 'Değişenler', 'Eşleşme'];
  const rows = [head], styles = [0];
  const push = (status, o, n, fields, by) => {
    const changedKeys = new Set((fields || []).map((f) => f.key));
    const cells = cols.map((k) => {
      if (status === 'removed') return val(o, k);
      if (status === 'added') return val(n, k);
      if (!changedKeys.has(k)) return val(n, k);
      const f = fields.find((x) => x.key === k);
      return `${f.old || '(boş)'} → ${f.new || '(boş)'}`;
    });
    rows.push([{ added: 'Eklendi', removed: 'Silindi', changed: 'Değişti' }[status], o ? s(o.tableId) : '', o ? Number(o.rowIndex) || '' : '', n ? s(n.tableId) : '', n ? Number(n.rowIndex) || '' : '',
      ...cells, (fields || []).map((f) => label(f.key)).join(', '), by ? BY[by] || by : '']);
    styles.push(status === 'removed' ? 2 : status === 'added' ? 4 : 3);
  };
  for (const c of diff.changed) push('changed', c.old, c.new, c.fields, c.by);
  for (const a of diff.added) push('added', null, a.new);
  for (const r of diff.removed) push('removed', r.old, null);

  const st = diff.stats;
  const info = [['Karşılaştırma', ''], ['Eski dosya', oldName || ''], ['Yeni dosya', newName || ''],
    ['Eklenen kablo', st.added], ['Silinen kablo', st.removed], ['Değişen kablo', st.changed], ['Aynı kalan kablo', st.same],
    ['1./2. adresi yer değiştirmiş (fark sayılmadı)', st.swapped],
    ['Eklenen konnektör/nokta', diff.connectors.added.length], ['Kaldırılan konnektör/nokta', diff.connectors.removed.length],
    ...Object.entries(st.fieldCounts).map(([k, n]) => [`Değişen alan: ${label(k)}`, n])];

  const conn = [['Durum', 'Konnektör / nokta', 'Açıklama', 'Pinler', 'Eklenen pinler', 'Kaldırılan pinler', 'Eklenen parça no', 'Kaldırılan parça no']], cst = [0];
  for (const c of diff.connectors.added) { conn.push(['Eklendi', c.name, c.description || '', c.pins.join(', '), '', '']); cst.push(4); }
  for (const c of diff.connectors.removed) { conn.push(['Kaldırıldı', c.name, c.description || '', c.pins.join(', '), '', '']); cst.push(2); }
  for (const c of diff.connectors.changed) {
    conn.push(['Değişti', c.name, c.description ? `${c.description.old} → ${c.description.new}` : '', '', c.pinsAdded.join(', '), c.pinsRemoved.join(', '),
      (c.parts?.added || []).join(', '), (c.parts?.removed || []).join(', ')]);
    cst.push(3);
  }
  return [
    { name: 'Revizyon özeti', rows: info, header: false },
    { name: 'Revizyon farkı', rows, rowStyles: styles },
    { name: 'Konnektör farkı', rows: conn, rowStyles: cst },
  ];
}
