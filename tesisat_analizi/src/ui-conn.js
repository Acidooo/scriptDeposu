// Page helpers for connector descriptions and wire voltages (12V, 5V, GND...).
// Descriptions: the parser's result.connectors, overridden by the user's own edits (localStorage per file name).
// Voltages: checks.potentials() with the user's rules and colour hints (kept in localStorage for all files).

const s = (v) => (v == null ? '' : String(v).trim());

// ---------- connector descriptions ----------
const DESC_PREFIX = 'harness.desc.', DESC_PREFIX_EN = 'harness.descEn.';
const store = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };

export function loadUserDescriptions(fileName, en = false) {
  try { const v = JSON.parse(store()?.getItem((en ? DESC_PREFIX_EN : DESC_PREFIX) + fileName) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  catch (e) { return {}; }
}
export function saveUserDescriptions(fileName, map, en = false) {
  try { store()?.setItem((en ? DESC_PREFIX_EN : DESC_PREFIX) + fileName, JSON.stringify(map)); return true; } catch (e) { return false; }
}

const SRC_LABEL = { legend: 'çizimdeki liste', block: 'çizim bloğu', text: 'çizim etiketi', nearby: 'çizim (yakın yazı)', label: 'çizim', none: '' };

/**
 * Description of one node (name as in the wire list, e.g. "M/CN12").
 * Order: the user's own text > the company connector list (lib: { desc, descEn, pins }) > the drawing.
 * With en, an English text is preferred at each step (user EN > list EN), then the Turkish ones.
 */
export function describe(name, userMap, connectors, { lib = null, userEn = null, en = false } = {}) {
  const c = connectors?.[name] || null;
  const has = (m) => m && Object.prototype.hasOwnProperty.call(m, name);
  // a note from the company list wins over the one read from the drawing; "-" there hides it
  const note = lib?.note ? (lib.note === '-' ? '' : s(lib.note)) : s(c?.note);
  const at = { x: c?.x ?? null, y: c?.y ?? null, conn: c, pins: lib?.pins || '', note };
  if (en && has(userEn)) return { description: s(userEn[name]), source: 'elle', sourceLabel: 'elle girildi', ...at };
  if (en && lib?.descEn) return { description: s(lib.descEn), source: 'library', sourceLabel: 'firma listesi', ...at };
  if (has(userMap)) return { description: s(userMap[name]), source: 'elle', sourceLabel: 'elle girildi', ...at };
  if (lib?.desc) return { description: s(lib.desc), source: 'library', sourceLabel: 'firma listesi', ...at };
  if (!c) return { description: '', source: '', sourceLabel: '', x: null, y: null, conn: null, pins: lib?.pins || '', note };
  return { description: s(c.description), source: c.source || '', sourceLabel: SRC_LABEL[c.source] ?? s(c.source),
    x: c.x ?? null, y: c.y ?? null, conn: c, pins: lib?.pins || '', note, unsure: (c.confidence ?? 1) < 0.6 || !!c.ambiguous };
}

// ---------- voltage rules ----------
const RULES_KEY = 'harness.potentialRules.v2';
export const FIELD_LABEL = { address: 'Adres', code: 'Kablo kodu', color: 'Renk' };
const FALLBACK_HINTS = [{ color: 'R', potential: '12V' }, { color: 'BL', potential: 'GND' }, { color: 'WR', potential: '5V' }, { color: 'RW', potential: '5V' }];
// colour hints added after people had saved their own rules: added to saved rules once, unless already there
const LATER_HINTS = [{ color: 'WR', potential: '5V' }, { color: 'RW', potential: '5V' }];
const LATER_KEY = 'harness.potentialRules.added5V';

/** Rules as the panel shows them: [{ kind:'rule'|'hint', field, pattern, potential, enabled }] */
export function defaultRules(defaultHints) {
  const hints = Array.isArray(defaultHints) && defaultHints.length ? defaultHints : FALLBACK_HINTS;
  return hints.map((h) => ({ kind: 'hint', field: 'color', pattern: s(h.color), potential: s(h.potential), enabled: true }));
}
export function loadRules(defaultHints) {
  try {
    const v = JSON.parse(store()?.getItem(RULES_KEY) || 'null');
    if (Array.isArray(v)) {
      const out = v.filter((r) => r && FIELD_LABEL[r.field]).map((r) => ({ kind: r.kind === 'hint' ? 'hint' : 'rule', field: r.field,
        pattern: s(r.pattern), potential: s(r.potential), enabled: r.enabled !== false }));
      if (!store()?.getItem(LATER_KEY)) {
        for (const h of LATER_HINTS) if (!out.some((r) => r.kind === 'hint' && s(r.pattern).toUpperCase() === h.color)) out.push({ kind: 'hint', field: 'color', pattern: h.color, potential: h.potential, enabled: true });
        saveRules(out); store()?.setItem(LATER_KEY, '1');
      }
      return out;
    }
  } catch (e) { /* use defaults */ }
  return defaultRules(defaultHints);
}
export function saveRules(rules) {
  try { store()?.setItem(RULES_KEY, JSON.stringify(rules)); return true; } catch (e) { return false; }
}

/** Options for checks.js: { potentialRules, colorHints } (colorHints false = no colour hints). */
export function checkOptions(rules) {
  const on = (rules || []).filter((r) => r.enabled !== false && s(r.pattern) && s(r.potential));
  const hints = on.filter((r) => r.kind === 'hint').map((r) => ({ color: r.pattern, potential: r.potential }));
  return {
    potentialRules: on.filter((r) => r.kind !== 'hint').map(({ field, pattern, potential }) => ({ field, pattern, potential })),
    colorHints: hints.length ? hints : false,
  };
}

/** Glob (* any, ? one char) or /regex/, case-insensitive, like checks.js. Hints match the whole colour. */
export function ruleMatcher(pattern) {
  const p = s(pattern);
  if (!p) return null;
  const re = p.match(/^\/(.+)\/([a-z]*)$/);
  if (re) { try { return new RegExp(re[1], re[2].includes('i') ? re[2] : re[2] + 'i'); } catch (e) { return null; } }
  const escd = p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${escd}$`, 'i');
}

/** Rows each rule matches (for the panel). null = pattern can't be read. */
export function ruleCounts(rows, rules) {
  return (rules || []).map((ru) => {
    const re = ru.kind === 'hint' ? new RegExp(`^${s(ru.pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*')}$`, 'i') : ruleMatcher(ru.pattern);
    if (!re || !s(ru.pattern)) return null;
    let n = 0;
    for (const r of rows || []) {
      if (ru.field === 'address' ? re.test(s(r.from)) || re.test(s(r.to)) : re.test(s(r[ru.field]))) n++;
    }
    return n;
  });
}

// ---------- voltage per wire ----------
const WHY_ORDER = { rule: 0, terminal: 1, code: 2, fuse: 3, color: 4 };
export const WHY_LABEL = { rule: 'kural', terminal: 'şase (T)', code: 'kablo kodu', fuse: 'sigortanın diğer ucu', color: 'renk ipucu' };
export const WHY_SHORT = { rule: 'kural', terminal: 'T', code: 'kod', fuse: 'sigorta', color: 'renk' };

/**
 * From checks.potentials() output to per-row and per-address info.
 * Info = { label, potential, potentials, why, weak, conflict, title, netId }
 */
export function potentialIndex(pot, rows, rowKey) {
  const byRow = new Map(), byAddress = new Map();
  if (!pot?.nets) return { byRow, byAddress };
  const info = new Map();
  for (const n of pot.nets) {
    const srcs = (n.sources || []).slice().sort((a, b) => (WHY_ORDER[a.why] ?? 9) - (WHY_ORDER[b.why] ?? 9));
    if (!n.potential && !(n.potentials || []).length) continue;
    const conflict = !!n.conflict;
    const label = conflict ? n.potentials.join(' / ') : n.potential;
    if (!label) continue;
    const why = srcs[0]?.why || '';
    const sup = n.supply === 'bat' ? ' akü' : n.supply === 'ign' ? ' kontak' : n.supply === 'mix' ? ' akü/kontak' : '';
    info.set(n.id, { label: conflict ? label : label + sup, potential: n.potential, potentials: n.potentials || [], why, weak: !!n.weak, conflict, netId: n.id, supply: n.supply || '',
      title: srcs.map((x) => `${x.potential}: ${x.detail} (${WHY_LABEL[x.why] || x.why})`).join('\n') +
        (n.weak ? '\nSadece kablo rengine göre tahmin.' : '') + (conflict ? '\nAynı hatta iki farklı voltaj: kısa devre olabilir.' : '') +
        (n.supply === 'bat' ? '\nSarı kablo: sürekli akü 12V (T30).' : n.supply === 'ign' ? '\nKırmızı kablo: kontaktan sonra gelen 12V (T15).' : n.supply === 'mix' ? '\nAynı hatta hem sarı (akü) hem kırmızı (kontak) kablo var.' : '') });
  }
  const netOf = (r) => pot.byAddress?.[s(r.from)] ?? pot.byAddress?.[s(r.to)];
  for (const r of rows || []) { const i = info.get(netOf(r)); if (i) byRow.set(rowKey(r), i); }
  for (const [a, id] of Object.entries(pot.byAddress || {})) { const i = info.get(id); if (i) byAddress.set(a, i); }
  return { byRow, byAddress };
}

/** CSS class for a voltage label. */
export function potClass(info) {
  if (!info) return '';
  if (info.conflict) return 'pot pot-bad';
  const t = s(info.potential).toUpperCase();
  const base = t === 'GND' ? 'pot-gnd' : t === 'BAT+' || /^(12|13(\.\d+)?|14|24|28|48)V$/.test(t) ? 'pot-hi'
    : /^(1\.8|3\.3|5|10)V$/.test(t) ? 'pot-lo' : t === 'KONTAK' || t === 'MARS' ? 'pot-sw' : 'pot-other';
  const sup = info.supply === 'bat' ? ' sup-bat' : info.supply === 'ign' ? ' sup-ign' : info.supply === 'mix' ? ' sup-mix' : '';
  return `pot ${base}${sup}${info.weak ? ' weak' : ''}`;
}

/** Short text for a cell: "12V", "GND ·T", "12V ·renk". */
export function potText(info) {
  if (!info) return '';
  return info.conflict ? `${info.label} !` : info.label;
}

// ---------- cable types that need no wire code ----------
const EXEMPT_KEY = 'harness.exemptTypes';
export function loadExempt(defaults) {
  try { const v = JSON.parse(store()?.getItem(EXEMPT_KEY) || 'null'); if (Array.isArray(v)) return v.map(s).filter(Boolean); } catch (e) { /* defaults */ }
  return Array.isArray(defaults) ? defaults.slice() : [];
}
export function saveExempt(list) {
  try { store()?.setItem(EXEMPT_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
}
export function resetExempt() { try { store()?.removeItem(EXEMPT_KEY); } catch (e) { /* ignore */ } }

// wires to a splice or T point need no wire code (checks.js option exemptJoints, default on)
const JOINTS_KEY = 'harness.exemptJoints';
export function loadExemptJoints() { try { return store()?.getItem(JOINTS_KEY) !== '0'; } catch (e) { return true; } }
export function saveExemptJoints(on) { try { store()?.setItem(JOINTS_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ } }
