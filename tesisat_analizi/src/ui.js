// Page logic: file loading, drawing preview, pin table, column mapping, checks, Excel export.
import { sniff, ACCEPT } from './formats.js?v=v1.11.8';
import { harnessSheets, buildXlsx, saveBytes, summaryRows } from './export.js?v=v1.11.8';
import { makeScene, paint, normBox, textW, LOW_CONF } from './draw.js?v=v1.11.8';
import * as conn from './ui-conn.js?v=v1.11.8';
import { initDiff } from './ui-diff.js?v=v1.11.8';
import { initTrace } from './ui-trace.js?v=v1.11.8';
import { swatchHtml, legendFromTexts } from './wirecolor.js?v=v1.11.8';
import { loadBoxInfo, isOptionConn } from './boxinfo.js?v=v1.11.8';
import { loadAmpTable } from './flryb.js?v=v1.11.8';
import { compareHarnesses, loadBridgeTable, bridgeOf, mateAddress, setBridgeAliases } from './interharness.js?v=v1.11.8';
import { VERSION, RELEASED } from './version.js?v=v1.11.8';
import { initBackup } from './ui-backup.js?v=v1.11.8';
import * as po from './pinout.js?v=v1.11.8';
import { isEn, setLang, translatePage } from './i18n.js?v=v1.11.8';
import { rowKind, connIconHtml, isBridgeConn, parseAddress, connOrderGroup } from './connectors.js?v=v1.11.8';
import { relayDrive } from './relaydrive.js?v=v1.11.8';
import { canChecks } from './cancheck.js?v=v1.11.8';
import { supplyIssues } from './supply12.js?v=v1.11.8';
import { relaySideIssues } from './relaysides.js?v=v1.11.8';
import { pinGroup } from './pinfn.js?v=v1.11.8';
import { initLegends, drawLegendHtml } from './legend.js?v=v1.11.8';
import { fold, foldKeepCase } from './fold.js?v=v1.11.8';
{ const v = document.getElementById('appVersion'); if (v) { v.textContent = VERSION; v.title = `Sürüm ${VERSION} · ${RELEASED}`; } document.title += ` (${VERSION})`; }

const KEYS = ['from', 'to', 'color', 'size', 'type', 'code'];
const KEY_LABEL = { from: '1. Adres', to: '2. Adres', color: 'Renk', size: 'Kesit', type: 'Kablo tipi', code: 'Kablo kodu' };

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rowKey = (r) => `${r.tableId}\u0001${r.rowIndex}`;
const refKey = (ref) => `${ref.tableId}\u0001${ref.rowIndex}`;
const lower = (s) => fold(s); // search matching: no case, Turkish letters folded (fold.js)
const collator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });

// ---------- optional modules (owned by other parts of the project) ----------
let parser = null, checks = null;
const modulesReady = (async () => {
  try { parser = await import('./parser-client.js?v=v1.11.8'); } // runs the reader in Web Workers (one per file)
  catch (e) { console.info('parser-client.js yüklenemedi:', e.message); try { parser = await import('./parser.js?v=v1.11.8'); } catch (e2) { console.info('parser.js yüklenemedi:', e2.message); } }
  try { checks = await import('./checks.js?v=v1.11.8'); } catch (e) { console.info('checks.js yüklenemedi:', e.message); }
  potRules = conn.loadRules(checks?.DEFAULT_COLOR_HINTS);
  exemptTypes = conn.loadExempt(checks?.DEFAULT_EXEMPT_TYPES);
})();
let potRules = conn.loadRules();
let exemptTypes = conn.loadExempt();
let exemptJoints = conn.loadExemptJoints();
const EMPTY_POT = { byRow: new Map(), byAddress: new Map() };
let diffUI = null; // set at the end of this file (ui-diff.js)
let traceUI = null;
let legends = null; // legend under each tab (legend.js) // pin trace tab (ui-trace.js), set at the end of this file

// ---------- state ----------
const docs = [];
let cur = null;
const view = { sortKey: null, sortDir: 1, search: '', tableId: '', onlyIssues: false, selRow: null, issueFocus: null, showErr: true, showWarn: true, showInfo: false, rule: '' };

function setStatus(msg, isErr = false) { const s = $('#status'); s.textContent = msg || ''; s.title = msg || ''; s.classList.toggle('err', !!isErr); }

// ---------- result normalisation ----------
// Normalises in place: the parser keeps a hidden `_internal` field on the result that rebuildTable needs.
function normalize(res) {
  const r = res && typeof res === 'object' ? res : {};
  r.texts = (r.texts || []).filter((t) => t && Number.isFinite(t.x) && Number.isFinite(t.y) && t.text != null);
  // lines from the parser worker come as one Float64Array (linesFlat), already checked there
  r.lines = (r.lines || []).filter((l) => Array.isArray(l) && l.length >= 4 && l.every(Number.isFinite));
  if (!(r.linesFlat instanceof Float64Array)) delete r.linesFlat;
  r.fills = Array.isArray(r.fills) ? r.fills : [];
  r.warnings = r.warnings || [];
  r.tables = (r.tables || []).map((t, i) => {
    const id = t.id ?? `T${i + 1}`;
    return {
      ...t, id, title: t.title || `Tablo ${i + 1}`,
      confidence: typeof t.confidence === 'number' ? t.confidence : 1,
      columns: t.columns || [],
      rows: (t.rows || []).map((row, j) => normRow(row, id, j)),
    };
  });
  return r;
}
function normRow(row, tableId, j) {
  const o = { ...row, tableId: row.tableId ?? tableId, rowIndex: row.rowIndex ?? j + 1 };
  for (const k of KEYS) o[k] = o[k] == null ? '' : String(o[k]).trim();
  o.note = o.note == null ? '' : String(o.note);
  o.twisted = !!o.twisted;
  return o;
}

// ---------- documents ----------
function addDoc(fileName, result, loadMsg = '') {
  const doc = { id: Date.now() + Math.random(), fileName, loadMsg, result: normalize(result), excluded: new Set(), rows: [], issues: [], issueIndex: new Map(), summary: null, checksSource: '' };
  docs.push(doc);
  selectDoc(doc);
}

// engine family of a file (pinout.js): from the harness number in its name, by the prefixes kept in the library;
// when the name has none, the user's pick for that file name, else Deutz
const FAM_KEY = 'harness.family.v1';
function famPicks() { try { return JSON.parse(localStorage.getItem(FAM_KEY) || '{}') || {}; } catch (e) { return {}; } }
function familyOf(d) {
  if (!d) return 'deutz';
  const byName = po.familyOfCode(d.fileName);
  if (byName) return byName;
  return famPicks()[d.fileName] || 'deutz';
}
function useFamily(d) {
  const f = familyOf(d);
  if (po.getFamily() !== f) { po.setFamily(f); for (const o of docs) { o.addrDesc = new Map(); o.pinFn = new Map(); } }
  return f;
}
function renderFamSel() {
  const el = $('#famSel'); if (!el) return;
  el.hidden = !cur;
  if (!cur) return;
  const fromName = !!po.familyOfCode(cur.fileName);
  const f = familyOf(cur);
  for (const o of el.options) o.selected = o.value === f;
  el.disabled = fromName;
  el.title = fromName ? 'Motor ailesi dosya adındaki tesisat numarasından bulundu' : 'Dosya adında tesisat numarası yok: motor ailesini seçin (kütüphanedeki ECU ve pin bilgisi buna göre)';
}
$('#famSel')?.addEventListener('change', async (e) => {
  if (!cur) return;
  const p = famPicks(); p[cur.fileName] = e.target.value;
  try { localStorage.setItem(FAM_KEY, JSON.stringify(p)); } catch (er) { /* ignore */ }
  useFamily(cur); await recompute(); renderAll();
});

async function selectDoc(doc) {
  if ($('#mapDlg')?.open) $('#mapDlg').close();   // the mapping belongs to the drawing it was opened on
  cur = doc;
  useFamily(doc);
  renderFamSel();
  view.selRow = null; view.issueFocus = null; view.tableId = '';
  $('#empty').hidden = !!doc;
  $('#legend').hidden = !doc;
  legends?.reset();
  renderDocSelect();
  // the page title and the line beside the file picker always name the harness on screen
  const base = doc ? doc.fileName.replace(/\.(dwg|dxf|pdf|xlsx|csv|tsv|txt)$/i, '') : '';
  document.title = `Harness Explorer${base ? ' – ' + base : ''} (${VERSION})`;
  if (!doc) { setStatus(''); preview.setData(null); renderAll(); return; }
  await recompute();
  preview.setData(doc.result);
  renderAll();
}

// T points the library names (M/T101 "Sigorta Besleme"): checks.terminalRole decides whether they are ground
function terminalNames(d) {
  const out = {};
  for (const r of d.rows || []) for (const a of [r.from, r.to]) {
    const t = String(a || '').trim();
    if (!t || out[t] != null || !/\/T\d+[A-Z]?$/i.test(t)) continue;
    // library name first, else what the drawing wrote beside the T point ("SIGORTA K15", "Şase")
    out[t] = po.libConnInfo(t)?.desc || d.result?.connectors?.[t]?.description || '';
  }
  return out;
}
async function recompute() {
  const d = cur;
  if (!d) return;
  try { setBridgeAliases(po.libBridgeAliases()); } catch (e) { console.error(e); }
  useFamily(d);
  d.tables = d.result.tables.filter((t) => !d.excluded.has(String(t.id)));
  d.rows = d.tables.flatMap((t) => t.rows);
  d.rowKey = rowKey;
  let issues = [], summary = null;
  await modulesReady;
  const opts = { ...conn.checkOptions(potRules), info: true, exemptTypes, exemptJoints, boxInfo: po.mergeBoxInfo(loadBoxInfo()), optionConns: po.libOptionConns(), ampTable: loadAmpTable(), pinCounts: libPinCounts(), drawingLabels: drawingLabels(d), terminalNames: terminalNames(d) };
  d.userDesc ||= conn.loadUserDescriptions(d.fileName);
  d.userDescEn ||= conn.loadUserDescriptions(d.fileName, true);
  // colour codes: the drawing's own legend ("R--KIRMIZI [RED]") when it has one, else the default
  if (d.colorLegend === undefined) { try { d.colorLegend = legendFromTexts(d.result.texts); } catch (e) { d.colorLegend = null; } }
  d.addrDesc = new Map(); d.pinFn = new Map();
  d.pot = EMPTY_POT;
  if (checks?.potentials) {
    try { d.rawPot = checks.potentials(d.rows, opts.potentialRules, opts); d.pot = conn.potentialIndex(d.rawPot, d.rows, rowKey); } catch (e) { console.error(e); }
  }
  if (checks?.runChecks) {
    try { issues = (await checks.runChecks(d.rows, opts)) || []; d.checksSource = ''; }
    catch (e) { console.error(e); issues = localChecks(d.rows); d.checksSource = 'Kontrol modülü hata verdi, basit kontroller gösteriliyor.'; }
  } else { issues = localChecks(d.rows); d.checksSource = 'Basit kontroller (asıl kontrol modülü henüz yok).'; }
  try { summary = checks?.summary ? await checks.summary(d.rows, opts) : localSummary(d.rows); } catch (e) { console.error(e); summary = localSummary(d.rows); }
  try { issues = issues.concat(pinRoleIssues(d)); } catch (e) { console.error(e); }
  // MCU/TCU HS and LS outputs driving relay coils (relaydrive.js)
  d.relayDrive = null;
  try {
    const pouts = new Map(), outOf = (c) => { if (!pouts.has(c)) pouts.set(c, po.pinoutOf(c)); return pouts.get(c); };
    d.relayDrive = relayDrive(d.rows, d.rawPot, { pinNameOf: (c, p) => outOf(c).get(String(p))?.name || '', boxInfo: opts.boxInfo });
    issues = issues.concat(d.relayDrive.issues);
  } catch (e) { console.error(e); }
  // yellow 12V (battery, T30) and red 12V (after the ignition, T15) (supply12.js)
  try {
    const pouts = new Map(), outOf = (c) => { if (!pouts.has(c)) pouts.set(c, po.pinoutOf(c)); return pouts.get(c); };
    issues = issues.concat(supplyIssues(d.rows, d.rawPot, { pinNameOf: (c, p) => outOf(c).get(String(p))?.name || '' }));
  } catch (e) { console.error(e); }
  // battery side and ignition side of the ignition relay (M/T103, M/T104) must never join, also through other open harnesses (relaysides.js)
  try {
    const side = (o) => ({ rows: o.rows, name: o.fileName, names: terminalNames(o), family: familyOf(o) });
    issues = issues.concat(relaySideIssues(side(d), docs.filter((o) => o !== d && o.rows?.length).map(side), { table: loadBridgeTable() }));
  } catch (e) { console.error(e); }
  // CAN_HIGH yellow, CAN_LOW green, always twisted (cancheck.js)
  try {
    const pouts = new Map(), outOf = (c) => { if (!pouts.has(c)) pouts.set(c, po.pinoutOf(c)); return pouts.get(c); };
    issues = issues.concat(canChecks(d.rows, { pinNameOf: (c, p) => outOf(c).get(String(p))?.name || '', nodeDesc: (n) => descOfNode(d, n)?.description || '', otherRows: docs.filter((o) => o !== d && o.rows?.length).map((o) => o.rows) }).issues);
  } catch (e) { console.error(e); }
  // mating connectors to other open harnesses (MAIN C-M/CNn <-> CABIN M-C/CNn)
  d.bridgeKey = docs.filter((o) => o !== d && o.rows?.length).map((o) => o.fileName + ':' + o.rows.length).join('|');
  for (const o of docs) {
    if (o === d || !o.rows?.length) continue;
    try { issues = issues.concat(compareHarnesses({ rows: d.rows, name: d.fileName, pot: d.pot.byAddress, table: loadBridgeTable() }, { rows: o.rows, name: o.fileName, pot: o.pot?.byAddress }).issues); } catch (e) { console.error(e); }
  }
  d.issues = issues;
  d.summary = summary;
  buildIssueIndex(d);
}
// A pin whose pinout name says what voltage it carries (Besleme 12V, Kontak, GND, sensör besleme 5V)
// but whose wire's line has another voltage (from rules or the wire colour): one warning per pin.
const PIN_ROLE = [[/\bGND\b|T31/i, 'GND'], [/^Besleme 12V|T30|Kontak|T15/i, '12V'], [/Sensör besleme 5V|VSS_[123]\b/i, '5V'], [/Sensör besleme 10V|VSS_4/i, '10V']];
function pinRole(name) { for (const [re, v] of PIN_ROLE) if (re.test(name || '')) return v; return ''; }
function pinRoleIssues(d) {
  const out = [], pouts = new Map(), seen = new Set();
  const outOf = (c) => { if (!pouts.has(c)) pouts.set(c, po.pinoutOf(c)); return pouts.get(c); };
  for (const r of d.rows) {
    const pot = d.pot.byRow.get(rowKey(r));
    if (!pot || pot.conflict || !pot.potential) continue;
    for (const a of [r.from, r.to]) {
      const p = parseAddress(a || '');
      const cId = p?.conn, pin = p?.pin;
      if (!cId || !pin) continue;
      const e = outOf(cId).get(String(pin)); if (!e?.name) continue;
      const want = pinRole(e.name); if (!want) continue;
      const got = String(pot.potential).toUpperCase();
      if (got === want || (want === '12V' && (got === 'KONTAK' || got === 'BAT+')) || seen.has(a)) continue;   // the kind of 12V is supply12.js's check
      seen.add(a);
      out.push({ severity: 'warn', rule: 'pin-role-voltage', message: `${a} "${e.name}" pini ${want} olmalı, ama kablosunun hattı ${got}${pot.weak ? ' (kablo renginden tahmin)' : ''}: ${r.from || '?'} → ${r.to || '?'} ${r.color || ''}`.trim(), rowRefs: [{ tableId: r.tableId, rowIndex: r.rowIndex }] });
    }
  }
  return out;
}
const SEV_RANK = { error: 0, warn: 1, info: 2 };
// Row -> worst issue; 'info' issues count only while "Bilgi" is ticked.
function buildIssueIndex(d) {
  d.issueIndex = new Map();
  for (const is of d.issues) {
    const sev = SEV_RANK[is.severity] != null ? is.severity : 'warn';
    if (sev === 'info' && !view.showInfo) continue;
    for (const ref of is.rowRefs || []) {
      const k = refKey(ref);
      const e = d.issueIndex.get(k) || { severity: sev, messages: [] };
      if (SEV_RANK[sev] < SEV_RANK[e.severity]) e.severity = sev;
      e.messages.push(is.message);
      d.issueIndex.set(k, e);
    }
  }
}

// Fallback checks used only until checks.js exists.
function localChecks(rows) {
  const out = [];
  const add = (severity, rule, message, rs) => out.push({ severity, rule, message, rowRefs: rs.map((r) => ({ tableId: r.tableId, rowIndex: r.rowIndex })) });
  const isSplice = (a) => !/\/\d+$/.test(a);
  const byPin = new Map(), byCode = new Map();
  for (const r of rows) {
    if (!r.from) add('error', 'bos-adres', `${r.code || 'Kodsuz kablo'}: 1. adres boş`, [r]);
    if (!r.to) add('error', 'bos-adres', `${r.code || 'Kodsuz kablo'}: 2. adres boş`, [r]);
    if (r.from && r.from === r.to) add('error', 'ayni-uc', `${r.code || r.from}: iki uç aynı (${r.from})`, [r]);
    if (!r.code) add('warn', 'kod-yok', `${r.from || '?'} → ${r.to || '?'}: kablo kodu yok`, [r]);
    for (const a of [r.from, r.to]) if (a && !isSplice(a)) (byPin.get(a) || byPin.set(a, []).get(a)).push(r);
    if (r.code) (byCode.get(r.code) || byCode.set(r.code, []).get(r.code)).push(r);
  }
  for (const [pin, rs] of byPin) if (rs.length > 1) add('warn', 'pin-tekrar', `${pin} pini ${rs.length} kabloda kullanılmış`, rs);
  for (const [code, rs] of byCode) if (rs.length > 1) add('warn', 'kod-tekrar', `${code} kablo kodu ${rs.length} kez geçiyor`, rs);
  return out;
}

function localSummary(rows) {
  const m = new Map();
  for (const r of rows) for (const a of new Set([r.from, r.to])) {
    if (!a) continue;
    const mm = a.match(/^(.*)\/([^/]+)$/);
    const isPin = mm && !/^(S|SP|SPL|EK)\d+/i.test(mm[2]) && /^[0-9A-Z]{1,3}$/i.test(mm[2]) && /\//.test(mm[1] + '/');
    const name = isPin ? mm[1] : a;
    const e = m.get(name) || { name, kind: isPin ? 'connector' : /\/(S|SP|SPL|EK)\d+/i.test(a) ? 'splice' : 'node', pins: new Map(), wireCount: 0 };
    if (isPin) { if (!e.pins.has(mm[2])) e.pins.set(mm[2], []); e.pins.get(mm[2]).push({ tableId: r.tableId, rowIndex: r.rowIndex }); }
    e.wireCount++;
    m.set(name, e);
  }
  return [...m.values()].sort((a, b) => collator.compare(a.name, b.name)).map((e) => {
    const pins = [...e.pins.entries()].map(([pin, rowRefs]) => ({ pin, rowRefs })).sort((a, b) => collator.compare(a.pin, b.pin));
    const nums = pins.map((p) => p.pin).filter((p) => /^\d+$/.test(p)).map(Number);
    const maxPin = nums.length ? Math.max(...nums) : null;
    const missingPins = [];
    if (maxPin != null && maxPin <= 200) for (let i = 1; i <= maxPin; i++) if (!nums.includes(i)) missingPins.push(i);
    return { name: e.name, kind: e.kind, pins, pinCount: pins.length, wireCount: e.wireCount, maxPin, missingPins };
  });
}

// ---------- file loading ----------
// Files are read in parallel, each in its own worker; each shows up as soon as it is ready.
const jobs = new Map();
// rough progress from the reader's stage messages (the readers report stages, not percentages)
function jobPct(msg) {
  const m = String(msg || '');
  const pg = /sayfa (\d+)\/(\d+)/.exec(m);
  if (pg) return Math.round(20 + 60 * Number(pg[1]) / Math.max(1, Number(pg[2])));
  if (/sırada/.test(m)) return 4;
  if (/Tablolar aranıyor|Tablo okunuyor/.test(m)) return 85;
  if (/okunuyor|açılıyor/.test(m)) return 35;
  return 15;
}
function renderJobs() {
  const box = $('#jobs');
  box.hidden = !jobs.size;
  document.body.classList.toggle('loading', [...jobs.values()].some((j) => !j.err));
  box.innerHTML = [...jobs.entries()].map(([name, j]) => `<div class="job ${j.err ? 'err' : ''}"><b>${esc(name)}</b> <span>${esc(j.msg)}</span>${j.err ? '' : `<div class="jobBar"><i style="width:${jobPct(j.msg)}%"></i></div>`}</div>`).join('');
}
async function openFiles(files) {
  files = [...files];
  if (!files.length) return;
  await modulesReady;
  setStatus(files.length > 1 ? `${files.length} dosya okunuyor…` : '');
  const rejected = [];
  await Promise.all(files.map(async (f) => {
    const job = { msg: 'sırada…' };
    jobs.set(f.name, job); renderJobs();
    try {
      const buf = await f.arrayBuffer();
      let info;
      try { info = sniff(new Uint8Array(buf), f.name); }
      catch (e) { e.rejected = true; throw e; }
      job.msg = info.label + ' okunuyor…'; renderJobs();
      const t0 = performance.now();
      const res = await readByKind(info, buf, f.name, job);
      res.sourceKind = info.label;
      const n = res.tables.length;
      const rows = res.tables.reduce((s, t) => s + t.rows.length, 0);
      const extra = res.pages > 1 ? `, ${res.pages} sayfa` : '';
      const at = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
      // kept with the file, so switching harness shows each file's own load line
      const msg = `${f.name} (${info.label}${extra}): ${n} tablo, ${rows} satır (${((res.parseMs ?? performance.now() - t0) / 1000).toFixed(1)} sn${res.fromCache ? ', önbellekten' : ''}, ${at}'de açıldı).`;
      addDoc(f.name, res, msg);
      setStatus(msg);
      jobs.delete(f.name);
    } catch (e) {
      if (!e.rejected) console.error(e);
      const msg = e.message || String(e);
      if (e.rejected) rejected.push(`${f.name}: ${msg}`);
      job.msg = (e.rejected ? 'açılmadı: ' : 'okunamadı: ') + msg; job.err = true;
      setStatus(`${f.name} ${e.rejected ? 'açılmadı' : 'okunamadı'}: ${msg}`, true);
      setTimeout(() => { jobs.delete(f.name); renderJobs(); }, 12000);
    }
    renderJobs();
  }));
  if (rejected.length > 1) setStatus(`${rejected.length} dosya açılmadı. Ayrıntı sol alttaki listede.`, true);
}

// DWG/DXF go to the parser workers; PDF, Excel and CSV are turned into the same drawing shape here and
// then run through the same table detection (parser.js analyzeDrawing).
let localParserP = null;
const localParser = () => (localParserP ||= import('./parser.js?v=v1.11.8'));
async function readByKind(info, buf, name, job) {
  const onProgress = (m) => { job.msg = m; renderJobs(); };
  if (info.kind === 'dwg' || info.kind === 'dxf') {
    if (!parser?.parseFile) throw new Error('Dosya okuyucu yüklenemedi.');
    try { return await parser.parseFile(buf, name, { onProgress }); }
    catch (e) {
      if (info.binary) throw new Error('İkili DXF okunamadı. CAD programında ASCII DXF ya da DWG olarak kaydedin. (' + (e.message || e) + ')');
      throw e;
    }
  }
  const p = await localParser();
  let r;
  if (info.kind === 'pdf') {
    const { readPdf } = await import('./pdf-reader.js?v=v1.11.8');
    r = await readPdf(new Uint8Array(buf), { onProgress });
  } else {
    onProgress('Tablo okunuyor…');
    const { readTableFile } = await import('./table-import.js?v=v1.11.8');
    r = await readTableFile(new Uint8Array(buf), info.kind, name);
  }
  onProgress('Tablolar aranıyor…');
  await new Promise((res) => setTimeout(res, 0));
  const result = p.analyzeDrawing(r.drawing, r.warnings);
  if (r.pages) result.pages = r.pages;
  return result;
}

$('#openBtn').onclick = $('#openBtn2').onclick = () => $('#fileInput').click();
$('#fileInput').accept = ACCEPT;
$('#fileInput').onchange = (e) => { openFiles(e.target.files); e.target.value = ''; };
$('#clearCacheBtn').onclick = async () => {
  await modulesReady;
  try { await parser?.clearCache?.(); setStatus('Önbellek temizlendi. Dosyalar bir sonraki açılışta yeniden okunacak.'); }
  catch (e) { setStatus('Önbellek temizlenemedi: ' + (e.message || e), true); }
};
$('#mockBtn').onclick = async () => { const { mockResult } = await import('./mock.js?v=v1.11.8'); addDoc('ornek-veri.dxf', mockResult(), 'Örnek veri yüklendi (gerçek bir çizim değil).'); setStatus('Örnek veri yüklendi (gerçek bir çizim değil).'); };

let dragDepth = 0;
window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); dragDepth++; document.body.classList.add('dragover'); } });
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove('dragover'); });
window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
window.addEventListener('drop', (e) => {
  e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragover');
  if (e.dataTransfer?.files?.length) openFiles(e.dataTransfer.files);
});

function renderDocSelect() {
  const sel = $('#docSelect');
  sel.innerHTML = docs.length ? docs.map((d, i) => `<option value="${i}" ${d === cur ? 'selected' : ''}>${esc(d.fileName)}</option>`).join('') : '<option>Dosya yok</option>';
  sel.disabled = !docs.length;
  $('#closeDocBtn').disabled = !cur;
  $('#exportBtn').disabled = !cur;
  diffUI?.onDocsChanged();
}
$('#docSelect').onchange = (e) => { const doc = docs[Number(e.target.value)]; selectDoc(doc).then(() => { if (cur === doc) setStatus(doc.loadMsg || `${doc.fileName} · ${doc.rows.length} satır`); }); };
$('#closeDocBtn').onclick = () => {
  const i = docs.indexOf(cur);
  if (i < 0) return;
  docs.splice(i, 1);
  Promise.resolve().then(() => parser?.releaseFile?.(cur.result)).catch((e) => console.warn(e));
  const next = docs[Math.min(i, docs.length - 1)] || null;
  selectDoc(next).then(() => { if (next && cur === next) setStatus(next.loadMsg || ''); });
  if (!docs.length) setStatus('');
};

// ---------- preview ----------
class Preview {
  constructor(canvas) {
    this.c = canvas;
    this.data = null; this.scene = null; this.scale = 1; this.cx = 0; this.cy = 0; this.w = 1; this.h = 1;
    this.selTable = null; this.marks = []; this.focusMark = null; this.guides = null; this.pending = false;
    this.onTableClick = null; this.onRegion = null; this.regionMode = false; this.region = null;
    // Paint in a worker on an OffscreenCanvas (Chrome); fall back to painting on the page.
    this.worker = null;
    try {
      if (canvas.transferControlToOffscreen && typeof Worker !== 'undefined') {
        const w = new Worker(new URL('./preview-worker.js?v=v1.11.8', import.meta.url), { type: 'module' });
        const off = canvas.transferControlToOffscreen();
        w.postMessage({ type: 'init', canvas: off }, [off]);
        w.onerror = (e) => console.error('Önizleme çalışanı hata verdi', e);
        this.worker = w;
      }
    } catch (e) { console.warn('OffscreenCanvas kullanılamadı, sayfada çizilecek', e); this.worker = null; }
    if (!this.worker) this.ctx = canvas.getContext('2d');
    let drag = null, lastMiddleUp = 0;
    // CAD-style navigation: wheel zooms toward the cursor, left drag on the drawing or middle-button drag pans,
    // double-click (or middle double-click) shows the whole drawing.
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 33; else if (e.deltaMode === 2) dy *= this.h;
      const k = e.ctrlKey ? 0.01 : 0.003; // ctrlKey: touchpad pinch; mouse wheel twice the old 0.0015 (user, 2026-12-23)
      this.zoomAt(e.offsetX, e.offsetY, Math.min(4, Math.max(0.25, Math.exp(-dy * k))), true);
    }, { passive: false });
    canvas.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // no auto-scroll on middle button
    canvas.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      canvas.setPointerCapture(e.pointerId);
      if (this.regionMode && e.button === 0) { const p = this.toWorld(e.offsetX, e.offsetY); drag = { region: true, p0: p }; this.region = [...p, ...p]; return; }
      drag = { x: e.clientX, y: e.clientY, cx: this.cx, cy: this.cy, moved: false, middle: e.button === 1 };
      if (drag.middle) canvas.classList.add('dragging');
    });
    let hoverT = 0;
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) {
        // hover: what an address under the pointer is (connector description, pin function)
        const now = performance.now();
        if (this.onHover && now - hoverT > 120) { hoverT = now; const [wx, wy] = this.toWorld(e.offsetX, e.offsetY); const tip = this.onHover(wx, wy, 10 / this.scale); canvas.title = tip || this.baseTitle; }
        return;
      }
      if (drag.region) { this.region = [...drag.p0, ...this.toWorld(e.offsetX, e.offsetY)]; this.draw(); return; }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) { drag.moved = true; canvas.classList.add('dragging'); }
      if (drag.moved) { this.fitted = false; this.cx = drag.cx - dx / this.scale; this.cy = drag.cy + dy / this.scale; this.clampCenter(); this.draw(true); }
    });
    const endDrag = (e) => {
      const d = drag; drag = null; canvas.classList.remove('dragging');
      if (!d) return;
      if (d.region) {
        const b = normBox(this.region || [0, 0, 0, 0]);
        this.region = null; this.draw();
        if ((b[2] - b[0]) * this.scale > 8 && (b[3] - b[1]) * this.scale > 8) this.onRegion?.(b);
        return;
      }
      if (d.moved) { this.draw(); return; } // full-quality paint once the drag ends
      if (d.middle) {
        const now = performance.now();
        if (now - lastMiddleUp < 400) { this.fit(this.bounds); lastMiddleUp = 0; } else lastMiddleUp = now;
        return;
      }
      if (e.type === 'pointerup') this.click(e.offsetX, e.offsetY);
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    // double click: zoom to the table (or traced point / marked row) under the pointer, on empty space fit the drawing
    canvas.addEventListener('dblclick', (e) => { const b = this.itemBox(e.offsetX, e.offsetY); this.fit(b || this.bounds, b ? 0.06 : 0.04); });
    this.baseTitle = canvas.title = 'Fare tekerleği: yakınlaştır / uzaklaştır · Sürükle (sol ya da orta tuş): kaydır · Çift tıkla: tabloya yaklaş; boş bir yere çift tıkla: tüm çizim';
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }
  resize() {
    const r = this.c.parentElement.getBoundingClientRect();
    const first = this.w <= 1;
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    if (!this.worker) { const dpr = window.devicePixelRatio || 1; this.c.width = Math.round(this.w * dpr); this.c.height = Math.round(this.h * dpr); }
    // keep the whole drawing in view while the pane changes size, until the user zooms or pans
    if ((first || this.fitted) && this.data) this.fit(this.bounds); else this.draw();
  }
  setData(data) {
    this.data = data; this.selTable = null; this.marks = []; this.focusMark = null; this.guides = null;
    this.scene = data ? makeScene(data) : null;
    this.medianTextH = this.scene?.medianTextH || 1;
    if (this.worker) {
      const sc = this.scene;
      this.worker.postMessage({ type: 'scene', scene: sc }, sc ? [sc.lines.buffer] : []);
      this.scene = sc ? { medianTextH: sc.medianTextH } : null; // the line buffer now lives in the worker
    }
    this.bounds = data ? computeBounds(data) : [0, 0, 1, 1];
    this.fit(this.bounds);
  }
  fit(b, pad = 0.04) {
    if (!b) return;
    const [x0, y0, x1, y1] = b;
    const w = Math.max(x1 - x0, 1e-6), h = Math.max(y1 - y0, 1e-6);
    this.scale = this.clampScale(Math.min(this.w / w, this.h / h) * (1 - 2 * pad));
    this.cx = (x0 + x1) / 2; this.cy = (y0 + y1) / 2;
    this.fitted = b === this.bounds;
    this.clampCenter();
    this.draw();
  }
  // Zoom limits: out to a little past the whole drawing, in until the usual text is about 400 px tall.
  scaleLimits() {
    const [x0, y0, x1, y1] = this.bounds || [0, 0, 1, 1];
    const fitS = Math.min(this.w / Math.max(x1 - x0, 1e-6), this.h / Math.max(y1 - y0, 1e-6));
    const min = fitS * 0.6;
    const max = Math.max(fitS * 8, 400 / (this.medianTextH || 1));
    return [min, Math.min(max, fitS * 1e5)];
  }
  clampScale(s) { const [lo, hi] = this.scaleLimits(); return Math.min(Math.max(s, lo), hi); }
  // keep the middle of the view over the drawing, so it can't be panned out of sight
  clampCenter() {
    if (!this.bounds) return;
    const [x0, y0, x1, y1] = this.bounds;
    // left and right: one pin-list table's width past each edge of the drawing (user, 2026-12-24)
    const tw = Math.max(0, ...(this.data?.tables || []).map((t) => (t.bbox ? Math.abs(t.bbox[2] - t.bbox[0]) : 0)));
    const mx = tw || 0.25 * (x1 - x0);
    this.cx = Math.min(Math.max(this.cx, x0 - mx), x1 + mx);
    this.cy = Math.min(Math.max(this.cy, y0), y1);
  }
  toScreen(x, y) { return [(x - this.cx) * this.scale + this.w / 2, this.h / 2 - (y - this.cy) * this.scale]; }
  toWorld(sx, sy) { return [(sx - this.w / 2) / this.scale + this.cx, this.cy - (sy - this.h / 2) / this.scale]; }
  zoomAt(sx, sy, f, interactive = false) {
    this.fitted = false;
    const [wx, wy] = this.toWorld(sx, sy);
    const ns = this.clampScale(this.scale * f);
    if (Math.abs(ns - this.scale) < this.scale * 1e-9) { this.draw(); return; } // at a limit: don't drift
    this.scale = ns;
    this.cx = wx - (sx - this.w / 2) / this.scale;
    this.cy = wy + (sy - this.h / 2) / this.scale;
    this.clampCenter();
    this.draw(interactive);
  }
  focus(x, y, minScreenTextPx = 14) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    // zoom in to a close view (about 60 text heights across) unless the view is already closer
    const want = Math.max(minScreenTextPx / (this.medianTextH || 1), Math.min(this.w, this.h) / ((this.medianTextH || 1) * 60));
    if (this.scale < want) this.scale = this.clampScale(want);
    this.fitted = false; this.cx = x; this.cy = y; this.focusMark = [x, y]; this.draw();
  }
  itemBox(sx, sy) {
    if (!this.data) return null;
    const [x, y] = this.toWorld(sx, sy);
    const near = 14 / this.scale, h = (this.medianTextH || 1) * 25;
    const around = (p) => [p.x - h, p.y - h * 0.6, p.x + h, p.y + h * 0.6];
    const routePt = (this.route?.pts || []).find((p) => Math.hypot(p.x - x, p.y - y) < near);
    if (routePt) return around(routePt);
    const hits = this.data.tables.filter((t) => t.bbox && inBox(t.bbox, x, y));
    hits.sort((a, b) => boxArea(a.bbox) - boxArea(b.bbox));
    if (hits[0]) return normBox(hits[0].bbox);
    const mark = (this.marks || []).find((p) => Math.hypot(p.x - x, p.y - y) < near);
    return mark ? around(mark) : null;
  }
  click(sx, sy) {
    if (!this.data) return;
    const [x, y] = this.toWorld(sx, sy);
    const hits = this.data.tables.filter((t) => t.bbox && inBox(t.bbox, x, y));
    hits.sort((a, b) => boxArea(a.bbox) - boxArea(b.bbox));
    this.onTableClick?.(hits[0] || null);
  }
  viewState() {
    return {
      w: this.w, h: this.h, dpr: window.devicePixelRatio || 1, scale: this.scale, cx: this.cx, cy: this.cy,
      tables: (this.data?.tables || []).map((t) => ({ id: String(t.id), title: t.title, bbox: t.bbox, confidence: t.confidence, excluded: !!cur?.excluded.has(String(t.id)) })),
      selTable: this.selTable, marks: this.marks, focusMark: this.focusMark, region: this.region, route: this.route || null, interactive: !!this.interactive,
      guides: this.guides && { ...this.guides, cols: this.guides.cols.map((g) => ({ ...g, label: g.key ? KEY_LABEL[g.key] : '' })) },
    };
  }
  // interactive = part of a wheel zoom or drag: the worker may show a scaled copy of the last frame
  // and paint in full once the movement stops
  draw(interactive = false) {
    this.interactive = interactive;
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => {
      this.pending = false;
      const v = this.viewState();
      if (!interactive) { const lg = $('#legend'); const html = this.data ? drawLegendHtml(v) : ''; if (lg && lg.dataset.html !== html) { lg.dataset.html = html; lg.innerHTML = html; } }
      if (this.worker) this.worker.postMessage({ type: 'view', view: v });
      else if (this.ctx) paint(this.ctx, this.scene, v);
    });
  }
}

function inBox(b, x, y) { const [x0, y0, x1, y1] = normBox(b); return x >= x0 && x <= x1 && y >= y0 && y <= y1; }
function boxArea(b) { const [x0, y0, x1, y1] = normBox(b); return (x1 - x0) * (y1 - y0); }
function median(a) { if (!a.length) return 0; const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; }

function computeBounds(d) {
  // the parser worker sends the bounds with the result, so a big drawing needs no work here
  if (Array.isArray(d.bounds) && d.bounds.length === 4 && d.bounds.every(Number.isFinite) && d.bounds[2] > d.bounds[0] && d.bounds[3] > d.bounds[1]) return d.bounds;
  // robust bounds: ignore the outermost 0.5% of points so stray entities don't shrink the view
  const xs = [], ys = [];
  for (const l of d.lines) { xs.push(l[0], l[2]); ys.push(l[1], l[3]); }
  for (const t of d.texts) { xs.push(t.x); ys.push(t.y); }
  for (const t of d.tables) if (t.bbox) { const b = normBox(t.bbox); xs.push(b[0], b[2]); ys.push(b[1], b[3]); }
  if (!xs.length) return [0, 0, 100, 100];
  const q = (a, p) => { const s = a.slice().sort((m, n) => m - n); return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]; };
  const cut = xs.length > 400 ? 0.005 : 0;
  return [q(xs, cut), q(ys, cut), q(xs, 1 - cut), q(ys, 1 - cut)];
}

const preview = new Preview($('#preview'));
// the drawing's text under the pointer, when it is an address or a connector label: its description and pin function
preview.onHover = (x, y, near) => {
  const d = cur; if (!d) return '';
  const h = (preview.medianTextH || 1);
  let best = null, bd = Infinity;
  for (const t of d.result.texts) {
    const w = textW(t);
    if (x < t.x - near || x > t.x + w + near || y < t.y - near || y > t.y + (t.h || h) + near) continue;
    const dd = Math.abs(y - (t.y + (t.h || h) / 2)); if (dd < bd) { bd = dd; best = t; }
  }
  if (!best) return '';
  const a = String(best.text).trim().replace(/\s+/g, '');
  const p = parseAddress(a); if (!p?.conn) return '';
  const lines = [a, descOfAddr(d, a), pinFuncOfAddr(d, a) && 'Pin: ' + pinFuncOfAddr(d, a)].filter(Boolean);
  return lines.length > 1 ? lines.join('\n') : '';
};
preview.onTableClick = (t) => {
  if (!t) return;
  selectTable(String(t.id));
  showTab('tables');
  document.querySelector(`.card[data-id="${CSS.escape(String(t.id))}"]`)?.scrollIntoView({ block: 'nearest' });
};

function selectTable(id, zoom = false) {
  preview.selTable = id;
  const t = cur?.result.tables.find((x) => String(x.id) === id);
  if (zoom && t?.bbox) preview.fit(normBox(t.bbox), 0.06); else preview.draw();
  renderTables();
}

// splitter
(() => {
  const sp = $('#splitter');
  let on = false;
  sp.addEventListener('pointerdown', (e) => { on = true; sp.setPointerCapture(e.pointerId); });
  sp.addEventListener('pointermove', (e) => {
    if (!on) return;
    const pct = Math.min(80, Math.max(25, 100 - (e.clientX / window.innerWidth) * 100));
    document.querySelector('main').style.setProperty('--right', pct + '%');
  });
  sp.addEventListener('pointerup', () => { on = false; });
})();

// ---------- tabs ----------
// ---------- page history (Geri / Alt+← and İleri / Alt+→, like a browser) ----------
// Each entry is a place in the page: tab, Pin izleme connector and pin, selected issue, plus where the
// user stood there: the scroll of every visible list and the drawing's zoom and centre.
const navStack = [], navFwd = [];
let navRestoring = false;
const activeTab = () => document.querySelector('.tabs button.active, #compareBtn.active')?.dataset.tab || 'pins';
const sameSpot = (a, b) => a && b && a.tab === b.tab && a.conn === b.conn && a.pin === b.pin && a.q === b.q && a.issueFocus === b.issueFocus;
function navSnap() {
  const t = traceUI?.state?.() || {};
  const scroll = [...document.querySelectorAll('.scroll')].map((el) => el.scrollTop || 0);
  return { tab: activeTab(), conn: t.conn || null, pin: t.pin || null, q: activeTab() === 'trace' && !t.conn ? t.q || '' : '', issueFocus: view.issueFocus,
    scroll, cam: preview.scene ? { scale: preview.scale, cx: preview.cx, cy: preview.cy } : null };
}
function pushNav() {
  if (navRestoring || !cur) return;
  const now = navSnap(), top = navStack[navStack.length - 1];
  if (sameSpot(top, now)) navStack[navStack.length - 1] = now;   // same place: keep the newest position
  else { navStack.push(now); if (navStack.length > 80) navStack.shift(); }
  navFwd.length = 0;
  updateBackBtn(); armGuard();
}
function updateBackBtn() {
  const b = $('#navBack'); if (b) b.disabled = !navStack.length;
  const f = $('#navFwd'); if (f) f.disabled = !navFwd.length;
}
function jumpToAddr(addr) { pushNav(); traceUI?.open(addr); }
function navGo(s) {
  navRestoring = true;
  try {
    view.issueFocus = s.issueFocus || null;
    showTab(s.tab);
    if (s.tab === 'trace') { if (s.conn) traceUI?.open(s.pin ? `${s.conn}/${s.pin}` : s.conn); else traceUI?.showList?.(s.q || ''); }
    renderIssues(); renderPins(); updateMarks();
  } finally { navRestoring = false; }
  // the position comes back once the lists are drawn
  requestAnimationFrame(() => {
    const els = [...document.querySelectorAll('.scroll')];
    (s.scroll || []).forEach((y, i) => { if (y != null && els[i]) els[i].scrollTop = y; });
    if (s.cam && preview.scene) { preview.scale = s.cam.scale; preview.cx = s.cam.cx; preview.cy = s.cam.cy; preview.fitted = false; preview.draw(); }
  });
}
function navBack() {
  const s = navStack.pop();
  if (!s) return updateBackBtn();
  navFwd.push(navSnap());
  updateBackBtn(); navGo(s);
}
function navForward() {
  const s = navFwd.pop();
  if (!s) return updateBackBtn();
  navStack.push(navSnap());
  updateBackBtn(); navGo(s);
}
document.addEventListener('keydown', (e) => {
  if (!e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); navBack(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); navForward(); }
});
// the browser's own Geri/İleri (mouse side buttons, Alt+← when the page did not catch it) stays in the page
// while there is page history: one guard entry, put back after each use
let navGuard = false;
function armGuard() { if (!navGuard && navStack.length) { history.pushState({ hxGuard: 1 }, ''); navGuard = true; } }
window.addEventListener('popstate', () => {
  if (!navGuard) return;
  navGuard = false;
  if (navStack.length) { navBack(); armGuard(); }
});
// keyboard shortcuts: 1–5 tabs, "/" search of the open tab, "?" help
const TAB_KEYS = ['tables', 'pins', 'checks', 'summary', 'trace'];
const TAB_SEARCH = { pins: '#search', summary: '#sumSearch', diff: '#diffSearch' };
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
  if (e.key === '?') { e.preventDefault(); openHelp(); return; }
  const i = '12345'.indexOf(e.key);
  if (i >= 0 && e.key.length === 1) { e.preventDefault(); showTab(TAB_KEYS[i]); return; }
  if (e.key === '/' && TAB_SEARCH[activeTab()]) { e.preventDefault(); const el = $(TAB_SEARCH[activeTab()]); el.focus(); el.select(); }
});
function openHelp() {
  let dlg = $('#helpDlg');
  if (!dlg) {
    dlg = document.createElement('dialog'); dlg.id = 'helpDlg'; dlg.className = 'helpDlg';
    const row = (k, t) => `<tr><td>${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join(' ')}</td><td>${t}</td></tr>`;
    dlg.innerHTML = `<div class="dlgHead"><b>Yardım</b><button class="mini" data-close>Kapat</button></div>
      <div class="dlgBody">
      <h4>Dosyalar</h4>
      <ul>
        <li>DWG sürümleri R13–R2018 okunur; en iyi sonuç R2000 ile kaydedilen dosyada alınır.</li>
        <li>DXF, vektör PDF ve pin listesi olarak Excel (.xlsx) ya da CSV de açılır.</li>
        <li>Birden fazla tesisat açabilirsiniz; üstteki listeden aralarında geçilir.</li>
        <li>Dosya bilgisayarınızdan çıkmaz, tüm okuma tarayıcıda yapılır.</li>
      </ul>
      <h4>Klavye kısayolları</h4>
      <table class="helpKeys"><tbody>
      ${row('1 2 3 4 5', 'Tablolar, Pin listesi, Hatalar, Konnektörler, Pin izleme')}
      ${row('/', 'Açık sekmenin arama kutusu')}
      ${row('Ctrl F', 'Çizimde ara')}
      ${row('Alt ←', 'Geri')}
      ${row('Alt →', 'İleri')}
      ${row('↑ ↓', 'Pin izlemede önceki / sonraki pin')}
      ${row('Esc', 'Pin izlemede listeye dön, pencereyi kapat')}
      ${row('?', 'Bu yardım')}
      </tbody></table>
      <h4>Çizim ve gezinme</h4>
      <ul>
        <li>Fare tekerleği yakınlaştırır, sürükleyince çizim kayar.</li>
        <li>Çift tık tabloya yakınlaşır.</li>
        <li>Mavi adreslere tıklayınca Pin izleme açılır.</li>
      </ul>
      </div>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
  }
  dlg.showModal();
}
$('#helpBtn')?.addEventListener('click', openHelp);
// any address on the page opens in Pin izleme
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('.go-addr');
  if (!b || !cur) return;
  e.preventDefault(); e.stopPropagation();
  jumpToAddr(b.dataset.addr);
}, true);

function showTab(name) {
  const jump = name !== activeTab() && !navRestoring;
  if (jump) pushNav();
  document.querySelectorAll('.tabs button, #compareBtn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.id === `pane-${name}`));
  diffUI?.onTab(name); traceUI?.onTab(name); updateMarks();
}
document.querySelectorAll('.tabs button[data-tab], #compareBtn').forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });
$('#navBack').onclick = navBack;
if ($('#navFwd')) $('#navFwd').onclick = navForward;

// ---------- rendering ----------
// connector part of an address ("M/CN12/1" -> "M/CN12") and its description
function nodeOf(a) {
  const t = String(a ?? '').trim();
  if (!t) return '';
  if (checks?.parseAddress) { const p = checks.parseAddress(t); return p?.node || t; }
  const parts = t.split('/');
  return parts.length > 2 ? parts.slice(0, -1).join('/') : t;
}
function descOfNode(d, name) { return conn.describe(name, d.userDesc, d.result.connectors, { lib: po.libConnInfo(name), userEn: d.userDescEn, en: isEn }); }
// connector / splice / ground labels on the drawing, outside the pin tables (for the drawing vs pin list check)
const LABEL_RE = /^[A-Z]{1,3}(?:-[A-Z]{1,3})?\/(?:CN\d+[A-Z]?|S\d+|T\d+)$/;
function drawingLabels(d) {
  if (d.labelCache && d.labelCache.tables === d.tables) return d.labelCache.list;
  const boxes = (d.tables || []).filter((t) => t.bbox).map((t) => normBox(t.bbox));
  const list = (d.result.texts || []).filter((t) => LABEL_RE.test(String(t.text).trim().toUpperCase()) && !boxes.some((b) => t.x >= b[0] && t.x <= b[2] && t.y >= b[1] && t.y <= b[3]))
    .map((t) => ({ text: String(t.text).trim(), x: t.x, y: t.y }));
  d.labelCache = { tables: d.tables, list };
  return list;
}
// pin counts from the company connector list: { 'M/CN117': { max: 12, note: '12→9' } }
function libPinCounts() {
  const info = po.loadLibrary()?.info; if (!info) return null;
  const out = {};
  for (const [k, v] of info) { const max = po.housingPins(v.pins); if (max) out[k] = { max, note: v.pins }; }
  return out;
}
function descOfAddr(d, a) {
  if (!a) return '';
  if (!d.addrDesc.has(a)) d.addrDesc.set(a, descOfNode(d, nodeOf(a)).description);
  return d.addrDesc.get(a);
}
// the pin's function from the pinout (company library or the user's own entries): "Besleme 12V (T30)"
function pinFuncOfAddr(d, a) {
  if (!d || !a) return '';
  d.pinFn ||= new Map();
  if (!d.pinFn.has(a)) {
    const p = parseAddress(String(a));
    d.pinFn.set(a, p?.conn && p.pin ? (po.pinoutOf(p.conn).get(String(p.pin))?.name || '') : '');
  }
  return d.pinFn.get(a);
}
function potCell(info) {
  if (!info) return '<td></td>';
  return `<td title="${esc(info.title)}"><span class="${conn.potClass(info)}">${esc(conn.potText(info))}</span>` +
    (info.why && !info.conflict ? ` <span class="why">${esc(conn.WHY_SHORT[info.why] || '')}</span>` : '') + '</td>';
}

function renderAll() { renderCounts(); renderTableFilter(); renderPins(); renderTables(); renderIssues(); renderSummary(); diffUI?.onDocsChanged(); traceUI?.onDocsChanged(); updateMarks(); }

function renderCounts() {
  const d = cur;
  $('#pinCount').textContent = d ? d.rows.length : 0;
  const nt = d ? d.result.tables.length : 0;
  const low = d ? d.result.tables.filter((t) => t.confidence < LOW_CONF).length : 0;
  const tc = $('#tableCount'); tc.textContent = nt; tc.className = 'badge' + (low ? ' warn' : nt ? ' ok' : '');
  tc.title = low ? `${low} tablo kontrol edilmeli` : '';
  const ne = d ? d.issues.filter((i) => i.severity === 'error').length : 0;
  const ni = d ? d.issues.filter((i) => i.severity === 'info').length : 0;
  const nw = d ? d.issues.length - ne - ni : 0;
  const cc = $('#checkCount'); cc.textContent = d ? ne + nw + (view.showInfo ? ni : 0) : 0;
  cc.className = 'badge' + (ne ? ' err' : nw ? ' warn' : d ? ' ok' : '');
  cc.title = d ? `${ne} hata, ${nw} uyarı, ${ni} bilgi` : '';
  $('#infoCount').textContent = ni ? `(${ni})` : '';
}

function renderTableFilter() {
  const sel = $('#tableFilter');
  const ts = cur ? cur.tables : [];
  sel.innerHTML = '<option value="">Tüm tablolar</option>' + ts.map((t) => `<option value="${esc(t.id)}" ${String(t.id) === view.tableId ? 'selected' : ''}>${esc(t.title)}</option>`).join('');
}

// what you read first comes first: the two ends, the wire, its voltage and the problem; where it sits in the drawing last
const PIN_COLS = [
  { key: 'from', label: KEY_LABEL.from }, { key: 'to', label: KEY_LABEL.to }, { key: 'color', label: KEY_LABEL.color },
  { key: 'size', label: KEY_LABEL.size }, { key: 'code', label: KEY_LABEL.code }, { key: 'potential', label: 'Voltaj' },
  { key: 'issue', label: 'Sorun' }, { key: 'table', label: 'Tablo' }, { key: 'rowIndex', label: '#' },
  { key: 'type', label: KEY_LABEL.type }, { key: 'twisted', label: 'Twisted' }, { key: 'note', label: 'Not' },
];
// a connector or pin address that opens it in Pin izleme (one handler for the whole page)
function addrLink(a, label = a) {
  const t = String(a ?? '').trim();
  const info = cur && t ? [descOfAddr(cur, t), pinFuncOfAddr(cur, t)].filter(Boolean).join(' · ') : '';
  return t ? `<button class="link go-addr" data-addr="${esc(t)}" title="${esc((info ? info + '\n' : '') + 'Pin izlemede aç')}">${esc(label)}</button>` : '';
}
const ADDR_IN_TEXT = /\b[A-Z]{1,3}(?:-[A-Z]{1,3})?\/(?:CN\d+[A-Z]?|S\d+|T\d+|F[A-H]|R[A-H])(?:\/[\w.]+)*/g;
// a message with every address in it made clickable
function linkAddrs(text, plain = false) {
  const t = String(text ?? ''); let out = '', last = 0;
  for (const m of t.matchAll(ADDR_IN_TEXT)) {
    const fn = plain ? '' : pinFuncOfAddr(cur, m[0]);
    out += esc(t.slice(last, m.index)) + addrLink(m[0]) + (fn ? ` <span class="pinFn pf-${pinGroup(fn)}">${esc(fn)}</span>` : ''); last = m.index + m[0].length;
  }
  return out + esc(t.slice(last));
}

// A transition pin (CABIN "M-C/CN1/46") is the same pin as MAIN's "C-M/CN1/46": in the Hatalar table it gets a
// row with where it goes on the other side, from the other open harness, through its splices to the ends.
const HARNESS_NAME = { M: 'MAIN', C: 'CABIN', CA: 'CABIN AYDINLATMA', CL: 'ÇALIŞMA LAMBASI', SC: 'yan konsol', BC: 'BOOM' };
function crossRow(d, addr) {
  const b = bridgeOf(addr);
  if (!b || !b.pin) return '';
  const side = HARNESS_NAME[b.far] || b.far;
  const cell = (html) => `<tr class="iiCross"><td colspan="5"><span class="iiMuted">⇄ geçiş sonrası, ${esc(side)}:</span> ${html}</td></tr>`;
  const others = docs.filter((o) => o !== d && o.rows?.length);
  if (!others.length) return cell(`<span class="iiMuted">${esc(side)} tesisatı açık değil; açınca bu pinin nereye gittiği burada görünür.</span>`);
  const S = (v) => String(v ?? '').trim();
  for (const o of others) {
    const mirror = mateAddress(b, o.rows);
    const adj = new Map();
    for (const r of o.rows) { const a = S(r.from), b = S(r.to); if (!a || !b) continue; for (const [x, y] of [[a, b], [b, a]]) { if (!adj.has(x)) adj.set(x, []); adj.get(x).push([y, r]); } }
    if (!adj.has(mirror)) continue;
    const ends = [], seen = new Set([mirror]), st = [[mirror, null]];
    while (st.length && ends.length < 8) {
      const [x, first] = st.pop();
      for (const [y, r] of adj.get(x) || []) {
        if (seen.has(y)) continue; seen.add(y);
        const w = first || r;
        if (SPLICE_ADDR.test(y)) st.push([y, w]); else ends.push({ a: y, w, via: x === mirror ? '' : x });
      }
    }
    const fnParts = (a) => { const f = pinFuncOfAddr(o, a) || ''; const k = f.indexOf(' · '); return k < 0 ? { type: f, fn: '' } : { type: f.slice(0, k), fn: f.slice(k + 3) }; };
    const items = ends.map(({ a, w, via }) => {
      const p = fnParts(a); let desc = ''; try { desc = descOfAddr(o, a) || ''; } catch {}
      const what = p.fn || p.type;
      return `<span class="iiEnd"><b>${esc(w.code || '—')}</b> <span class="iiMuted">${esc(w.color || '')} ${esc(w.size || '')}</span> → ${via ? `<span class="iiMuted">${esc(via)} ⊥</span> → ` : ''}<b>${esc(a)}</b>${desc ? ` <span class="iiMuted">${esc(desc)}</span>` : ''}${what ? ` <span class="iiFn"><i class="iiDot pfDot pf-${pinGroup(p.type || what)}"></i>${esc(what)}</span>` : ''}</span>`;
    });
    return cell(`<span class="iiMuted">${esc(o.fileName || '')} · ${esc(mirror)}</span><br>${items.join('<br>') || '<span class="iiMuted">geçişten sonra bağlı uç yok</span>'}`);
  }
  return cell(`<span class="iiMuted">${esc(mirror)} açık tesisatlarda kullanılmıyor (boş pin).</span>`);
}
// Hatalar: a row opens to a table of the addresses in it: wire, what the connector is (library), pin type
// (controller pinout) and function (I/O list). The faulty pin comes first, tinted. A splice lists its other ends.
const SPLICE_ADDR = /^[A-Z]{1,3}(?:-[A-Z]{1,3})?\/S\d+$/;
const issueKey = (i) => (i.rule || '') + '|' + i.message;
const issueOpen = (i) => !!(view.issueOpen && view.issueOpen.has(issueKey(i)));
function issueTable(d, i) {
  const fnParts = (a) => { const f = pinFuncOfAddr(d, a) || ''; const k = f.indexOf(' · '); return k < 0 ? { type: f, fn: '' } : { type: f.slice(0, k), fn: f.slice(k + 3) }; };
  const descOf = (a) => { try { return descOfAddr(d, a) || ''; } catch { return ''; } };
  const msgAddrs = [...new Set(String(i.message).match(ADDR_IN_TEXT) || [])];
  const first = msgAddrs[0] || i.detail?.addr || '';
  const refs = new Set((i.rowRefs || []).map(refKey));
  const rows = refs.size ? d.rows.filter((r) => refs.has(rowKey(r))) : [];
  const list = [], seen = new Set();
  const add = (addr, wire, bad) => { addr = String(addr || '').trim(); if (!addr || seen.has(addr)) return; seen.add(addr); list.push({ addr, wire, bad }); };
  if (first) add(first, null, true);
  const inMsg = new Set(msgAddrs);
  for (const r of rows) {
    const ends = [r.from, r.to].map((x) => String(x || '').trim());
    if (ends.includes(first)) { for (const o of ends) if (o !== first) add(o, r, false); }
    else if (ends.some((x) => inMsg.has(x)) || !msgAddrs.length) for (const o of ends) add(o, r, false);
  }
  if (!rows.length) for (const a of msgAddrs) add(a, null, false);
  if (!list.length) return '';
  const body = list.slice(0, 14).map(({ addr, wire, bad }) => {
    const { type, fn } = fnParts(addr);
    let task = fn ? `<i class="iiDot pfDot pf-${pinGroup(type || fn)}"></i>${esc(fn)}` : '';
    if (SPLICE_ADDR.test(addr)) {
      const others = new Set();
      for (const r of d.rows) { const f = String(r.from || '').trim(), t = String(r.to || '').trim(); if (f === addr && t) others.add(t); if (t === addr && f) others.add(f); }
      for (const x of seen) others.delete(x);
      task = [...others].slice(0, 5).map((o) => { const p = fnParts(o); const w = p.fn || p.type || descOf(o); return `<div><span class="iiMuted">ayrıca</span> ${addrLink(o)}${w ? ' ' + esc(w) : ''}</div>`; }).join('');
    }
    const w = wire ? `<b>${esc(wire.code || '—')}</b> <span class="iiMuted">${swatchHtml(wire.color, d.colorLegend)} ${esc(wire.color || '')} ${esc(wire.size || '')}</span>` : '—';
    return `<tr class="${bad ? 'iiBad' : ''}"><td>${addrLink(addr)}</td><td>${w}</td><td>${esc(descOf(addr)) || '—'}</td><td>${type ? `<span class="pinFn iiType pf-${pinGroup(type)}">${esc(type)}</span>` : '—'}</td><td>${task || '—'}</td></tr>` + crossRow(d, addr);
  }).join('');
  return `<table class="iiTable"><thead><tr><th>Adres</th><th>Kablo</th><th>Konnektör (kütüphane)</th><th>Pin tipi</th><th>Görev (I/O listesi)</th></tr></thead><tbody>${body}</tbody></table>`;
}
function visibleRows() {
  const d = cur;
  if (!d) return [];
  const title = new Map(d.tables.map((t) => [String(t.id), t.title]));
  let rows = d.rows;
  if (view.issueFocus) { const set = new Set(view.issueFocus.rowRefs.map(refKey)); rows = rows.filter((r) => set.has(rowKey(r))); }
  if (view.tableId) rows = rows.filter((r) => String(r.tableId) === view.tableId);
  if (view.onlyIssues) rows = rows.filter((r) => d.issueIndex.has(rowKey(r)));
  if (view.search) {
    const q = lower(view.search);
    rows = rows.filter((r) => [r.from, r.to, r.color, r.size, r.type, r.code, r.note, title.get(String(r.tableId)),
      d.pot.byRow.get(rowKey(r))?.label, descOfAddr(d, r.from), descOfAddr(d, r.to)].some((v) => lower(v).includes(q)));
  }
  if (view.sortKey) {
    const k = view.sortKey, dir = view.sortDir;
    const val = (r) => k === 'table' ? title.get(String(r.tableId)) : k === 'issue' ? (SEV_RANK[d.issueIndex.get(rowKey(r))?.severity] ?? 3)
      : k === 'twisted' ? (r.twisted ? 0 : 1) : k === 'potential' ? (d.pot.byRow.get(rowKey(r))?.label || '') : r[k];
    rows = rows.slice().sort((a, b) => {
      const va = val(a), vb = val(b);
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      if (va === '' && vb !== '') return 1;
      if (vb === '' && va !== '') return -1;
      return collator.compare(String(va ?? ''), String(vb ?? '')) * dir;
    });
  }
  return rows;
}

// Virtual list: only the rows in view (plus a margin) are in the page, so thousands of rows scroll smoothly.
const ROW_H = 26;
let pinList = [];
let pinTitles = new Map();
let lastPinSig = '';
function renderPins() {
  const d = cur;
  const tbl = $('#pinTable');
  tbl.innerHTML = '<colgroup>' + PIN_COLS.map((c) => `<col style="width:${PIN_W[c.key]}px">`).join('') + '</colgroup>' +
    '<thead><tr>' + PIN_COLS.map((c) => `<th data-k="${c.key}">${esc(c.label)}${view.sortKey === c.key ? `<span class="arrow"> ${view.sortDir > 0 ? '▲' : '▼'}</span>` : ''}</th>`).join('') + '</tr></thead><tbody></tbody>';
  tbl.style.width = PIN_COLS.reduce((s, c) => s + PIN_W[c.key], 0) + 'px';
  $('#pinEmpty')?.remove();
  if (!d) { pinList = []; $('#pinFoot').textContent = ''; $('#issueChip').innerHTML = ''; $('#pinScroll').insertAdjacentHTML('beforeend', emptyState('Pin listesi').replace('class="emptyState"', 'class="emptyState" id="pinEmpty"')); return; }
  pinTitles = new Map(d.tables.map((t) => [String(t.id), t.title]));
  pinList = visibleRows();
  const sig = JSON.stringify([d.id, view.search, view.tableId, view.onlyIssues, view.issueFocus?.message, view.sortKey, view.sortDir]);
  if (sig !== lastPinSig) { lastPinSig = sig; $('#pinScroll').scrollTop = 0; }
  renderPinWindow(true);
  $('#pinFoot').textContent = `${pinList.length} / ${d.rows.length} satır`;
  $('#issueChip').innerHTML = view.issueFocus ? `<span class="chip">${view.issueFocus.pseudo ? 'Seçili' : 'Seçili sorun'}: ${esc(trim(view.issueFocus.message, 40))}<button title="Kaldır">×</button></span>` : '';
}
const PIN_W = { table: 90, rowIndex: 40, from: 190, to: 190, color: 64, size: 74, type: 84, code: 80, potential: 96, twisted: 64, note: 110, issue: 260 };
let lastWindow = '';
function renderPinWindow(force = false) {
  const sc = $('#pinScroll');
  const tbody = $('#pinTable tbody');
  if (!tbody) return;
  const d = cur;
  const n = pinList.length;
  const vh = sc.clientHeight || 800;
  let start = Math.max(0, Math.floor(sc.scrollTop / ROW_H) - 20);
  start -= start % 2; // with the spacer row always first, row i keeps the same stripe while scrolling
  const end = Math.min(n, Math.ceil((sc.scrollTop + vh) / ROW_H) + 20);
  const key = `${start}:${end}:${n}`;
  if (!force && key === lastWindow) return;
  lastWindow = key;
  let html = `<tr class="spacer" style="height:${start * ROW_H}px"><td colspan="${PIN_COLS.length}"></td></tr>`;
  for (let i = start; i < end; i++) {
    const r = pinList[i];
    const k = rowKey(r);
    const is = d.issueIndex.get(k);
    const cls = [is ? ({ error: 'err', warn: 'warn', info: 'info' }[is.severity] || 'warn') : '', view.selRow === k ? 'sel' : ''].join(' ');
    const cell = (key) => {
      if (key === 'from' || key === 'to') {
        const dsc = descOfAddr(d, r[key]), fn = pinFuncOfAddr(d, r[key]);
        return `<td title="${esc(r[key])}${dsc ? esc(' — ' + dsc) : ''}${fn ? esc(' · pin: ' + fn) : ''}">${addrLink(r[key])}${fn ? ` <span class="pinFn pf-${pinGroup(fn)}">${esc(fn)}</span>` : ''}${dsc ? ` <span class="addrDesc">${esc(dsc)}</span>` : ''}</td>`;
      }
      if (key === 'color') return `<td title="${esc(r.color)}">${swatchHtml(r.color, d.colorLegend)}${esc(r.color)}</td>`;
      if (key === 'potential') return potCell(d.pot.byRow.get(k));
      if (key === 'issue') return `<td title="${esc(is?.messages.join('\n'))}">${is ? `<span class="sevdot ${is.severity}"></span>${esc(is.messages[0])}${is.messages.length > 1 ? ` (+${is.messages.length - 1})` : ''}` : ''}</td>`;
      if (key === 'table') return `<td>${esc(pinTitles.get(String(r.tableId)))}</td>`;
      if (key === 'rowIndex') return `<td class="num">${esc(r.rowIndex)}</td>`;
      if (key === 'twisted') return `<td>${r.twisted ? (r.twistPair ? `Evet · ${esc(r.twistPair)}` : 'Evet') : ''}</td>`;
      return `<td title="${esc(r[key])}">${esc(r[key])}</td>`;
    };
    html += `<tr class="${cls}" data-i="${i}">` + PIN_COLS.map((c) => cell(c.key)).join('') + '</tr>';
  }
  if (end < n) html += `<tr class="spacer" style="height:${(n - end) * ROW_H}px"><td colspan="${PIN_COLS.length}"></td></tr>`;
  tbody.innerHTML = html;
}
let pinScrollPending = false;
$('#pinScroll').addEventListener('scroll', () => {
  if (pinScrollPending) return;
  pinScrollPending = true;
  requestAnimationFrame(() => { pinScrollPending = false; renderPinWindow(); });
}, { passive: true });
function scrollToPin(k) {
  const i = pinList.findIndex((r) => rowKey(r) === k);
  if (i < 0) return;
  const sc = $('#pinScroll');
  const top = i * ROW_H, vh = sc.clientHeight || 400;
  if (top < sc.scrollTop + ROW_H || top > sc.scrollTop + vh - 2 * ROW_H) sc.scrollTop = Math.max(0, top - vh / 3);
  renderPinWindow(true);
}
function trim(s, n) { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

$('#pinTable').addEventListener('click', (e) => {
  const th = e.target.closest('th');
  if (th) { const k = th.dataset.k; if (view.sortKey === k) view.sortDir = -view.sortDir; else { view.sortKey = k; view.sortDir = 1; } renderPins(); return; }
  const tr = e.target.closest('tbody tr[data-i]');
  if (!tr) return;
  const r = pinList[Number(tr.dataset.i)];
  if (!r) return;
  view.selRow = rowKey(r);
  document.querySelectorAll('#pinTable tr.sel').forEach((x) => x.classList.remove('sel'));
  tr.classList.add('sel');
  preview.focus(Number(r.x), Number(r.y));
});
$('#issueChip').addEventListener('click', (e) => { if (e.target.closest('button')) { view.issueFocus = null; renderPins(); renderIssues(); updateMarks(); } });
let searchTimer = 0;
$('#search').addEventListener('input', (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { view.search = e.target.value; $('#pinScroll').scrollTop = 0; renderPins(); }, 120); });
$('#tableFilter').onchange = (e) => { view.tableId = e.target.value; renderPins(); };
$('#onlyIssues').onchange = (e) => { view.onlyIssues = e.target.checked; renderPins(); };

function renderTables() {
  const d = cur;
  const box = $('#tableCards');
  const warn = $('#warnings');
  if (!d) { box.innerHTML = emptyState('Bulunan kablo tabloları'); warn.innerHTML = ''; return; }
  const L = po.loadLibrary();
  const famNote = L && !L.familyRows ? `<div class="note info">Firma kütüphanesinde ${esc(po.FAMILIES[po.getFamily()])} için henüz bilgi yok; başka motor ailesinin ECU ve pin bilgisi bu tesisatta kullanılmıyor.</div>` : '';
  warn.innerHTML = famNote + (d.result.mock ? '<div class="note info">Bu örnek veridir. Gerçek dosya okuyucu hazır olunca sürüklediğiniz çizim okunacak.</div>' : '') +
    (d.result.warnings || []).filter((w) => !d.result.mock || !/örnek/i.test(w)).map((w) => `<div class="note">${esc(w)}</div>`).join('') +
    (!d.result.tables.length ? '<div class="note">Bu çizimde kablo tablosu bulunamadı.</div>' : '');
  box.innerHTML = d.result.tables.map((t) => {
    const id = String(t.id);
    const low = t.confidence < LOW_CONF;
    const excluded = d.excluded.has(id);
    const cols = t.columns.filter((c) => c.key).map((c) => KEY_LABEL[c.key] || c.key);
    const missing = KEYS.filter((k) => !t.columns.some((c) => c.key === k)).map((k) => KEY_LABEL[k]);
    return `<div class="card ${low ? 'low' : ''} ${preview.selTable === id ? 'sel' : ''}" data-id="${esc(id)}">
      <div class="row1"><span class="title">${esc(t.title)}</span>
        <span class="badge ${low ? 'warn' : 'ok'}">%${Math.round(t.confidence * 100)}</span>
        <label class="muted"><input type="checkbox" data-act="include" ${excluded ? '' : 'checked'}> Listeye dahil</label></div>
      <div class="meta">${t.rows.length} satır · Sütunlar: ${esc(cols.join(', ') || '—')}${missing.length ? ` · <b>Eksik:</b> ${esc(missing.join(', '))}` : ''}${t.manual ? ' · elle eşlendi' : ''}</div>
      ${low ? '<div class="meta" style="color:var(--warn)">Sütunlar emin değil. Lütfen “Sütunları eşle” ile kontrol edin.</div>' : ''}
      <div class="actions"><button data-act="show">Çizimde göster</button><button data-act="rows">Satırları listele</button><button data-act="map" ${low ? 'class="primary"' : ''}>Sütunları eşle</button></div>
    </div>`;
  }).join('');
}

$('#tableCards').addEventListener('click', async (e) => {
  const card = e.target.closest('.card');
  if (!card) return;
  const id = card.dataset.id;
  const act = e.target.dataset.act;
  if (act === 'include') return; // handled by change
  if (act === 'show') selectTable(id, true);
  else if (act === 'rows') { view.tableId = id; view.issueFocus = null; renderTableFilter(); renderPins(); showTab('pins'); selectTable(id); }
  else if (act === 'map') openMapping(id);
  else selectTable(id);
});
$('#tableCards').addEventListener('change', async (e) => {
  if (e.target.dataset.act !== 'include') return;
  const id = e.target.closest('.card').dataset.id;
  if (e.target.checked) cur.excluded.delete(id); else cur.excluded.add(id);
  if (view.tableId === id && !e.target.checked) view.tableId = '';
  await recompute();
  renderAll();
  preview.draw();
});

const ruleLabel = (r) => checks?.RULES?.[r] || r || '';
function renderIssues() {
  const d = cur;
  const box = $('#issueList');
  $('#checksSource').textContent = d?.checksSource || '';
  const rf = $('#ruleFilter');
  const rules = d ? [...new Set(d.issues.map((i) => i.rule).filter(Boolean))] : [];
  if (view.rule && !rules.includes(view.rule)) view.rule = '';
  rf.innerHTML = '<option value="">Tüm kurallar</option>' + rules.map((r) => `<option value="${esc(r)}" ${r === view.rule ? 'selected' : ''}>${esc(ruleLabel(r))} (${d.issues.filter((i) => i.rule === r).length})</option>`).join('');
  if (!d) { box.innerHTML = emptyState('Hata listesi'); return; }
  if (!d.issues.length) { box.innerHTML = '<div class="note info">Sorun bulunmadı.</div>'; return; }
  const shownSev = (sv) => (sv === 'error' ? view.showErr : sv === 'info' ? view.showInfo : view.showWarn);
  const list = d.issues.filter((i) => shownSev(i.severity) && (!view.rule || i.rule === view.rule));
  const order = list.slice().sort((a, b) => (SEV_RANK[a.severity] ?? 1) - (SEV_RANK[b.severity] ?? 1));
  const MAX = 1000;
  const item = (i) => {
    const n = d.issues.indexOf(i);
    const first = (String(i.message).match(ADDR_IN_TEXT) || [])[0] || i.detail?.addr || '';
    const open = issueOpen(i);
    return `<div class="issue ${view.issueFocus === i ? 'sel' : ''} ${open ? 'open' : ''}" data-n="${n}"><div class="issueMain"><button class="iChev" data-chev title="Ayrıntı tablosunu aç / kapat">${open ? '▾' : '▸'}</button><span class="sevdot ${i.severity}"></span><span>${linkAddrs(i.message, true)}</span></div>${open ? issueTable(d, i) : ''}
      <div class="issueFoot"><span class="rule">${(i.rowRefs || []).length} satır</span><span class="spacer"></span>
        <button class="mini" data-act="show" title="Çizimde göster">Çizimde</button><button class="mini" data-act="rows" title="Pin listesinde bu satırları göster">Satırlar</button>${first ? `<button class="mini" data-act="trace" data-addr="${esc(first)}" title="${esc(first)} Pin izlemede">Pin izleme</button>` : ''}</div>
      ${view.issueFocus === i && i.detail ? issueDetail(d, i.detail) : ''}</div>`;
  };
  // one group per rule, errors first; a rule that hits most rows of one table points at that table's columns
  const groups = new Map();
  for (const i of order.slice(0, MAX)) { const k = i.rule || '-'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
  view.groupOpen ||= {};
  box.innerHTML = [...groups].map(([rule, its]) => {
    const sev = its[0].severity;
    const open = view.groupOpen[rule] ?? (sev === 'error' || groups.size === 1 || its.includes(view.issueFocus));
    const byTable = new Map();
    for (const i of its) for (const r of i.rowRefs || []) byTable.set(String(r.tableId), (byTable.get(String(r.tableId)) || 0) + 1);
    const [tid, cnt] = [...byTable].sort((a, b) => b[1] - a[1])[0] || [];
    const t = tid != null && d.tables.find((x) => String(x.id) === tid);
    const hint = its.length >= 10 && t && cnt >= its.length * 0.6 && /kesit|renk|tip|color|size|type/i.test(rule + ' ' + ruleLabel(rule))
      ? `<span class="igHint">${esc(t.title)}: sütunlar karışmış olabilir <button class="mini" data-map="${esc(tid)}">Sütunları eşle</button></span>` : '';
    return `<details class="igroup" data-rule="${esc(rule)}" ${open ? 'open' : ''}><summary><span class="sevdot ${sev}"></span><b>${esc(rule === '-' ? 'Diğer' : ruleLabel(rule))}</b><span class="badge">${its.length}</span>${hint}<button class="mini igAll" data-all="${esc(rule)}">${its.every(issueOpen) ? 'Tümünü daralt' : 'Tümünü aç'}</button></summary>${its.map(item).join('')}</details>`;
  }).join('') + (order.length > MAX ? `<div class="note">İlk ${MAX} sorun gösteriliyor (${order.length}). Kural seçerek daraltın.</div>` : '')
    || '<div class="note info">Filtreye uyan sorun yok.</div>';
}
$('#issueList').addEventListener('toggle', (e) => { const g = e.target.closest?.('.igroup'); if (g) (view.groupOpen ||= {})[g.dataset.rule] = g.open; }, true);
// one pin's wires (fuse box / relay module pins): role, code, colour, size, other end, and a link to the pin trace
function issueDetail(d, x) {
  const rows = x.wires.map((w) => `<tr><td>${esc(w.code || '—')}</td><td>${swatchHtml(w.color, d.colorLegend)} ${esc(w.color)}</td><td>${esc(w.size)}</td><td>${addrLink(w.other)}</td></tr>`).join('');
  return `<div class="issueDetail"><div><b>${esc(x.addr)}</b>${x.role ? ' · ' + esc(x.role) : ''} <button class="mini" data-trace="${esc(x.addr)}">Pin izlemede aç</button></div>
    <table class="grid"><thead><tr><th>Kod</th><th>Renk</th><th>Kesit</th><th>Karşı uç</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
$('#ruleFilter').onchange = (e) => { view.rule = e.target.value; renderIssues(); };
$('#issueList').addEventListener('click', (e) => {
  const tb = e.target.closest('[data-trace]');
  if (tb) { jumpToAddr(tb.dataset.trace); return; }
  const all = e.target.closest('[data-all]');
  if (all) {
    e.preventDefault();
    const its = cur.issues.filter((i) => (i.rule || '-') === all.dataset.all);
    view.issueOpen ||= new Set();
    const close = its.every(issueOpen);
    for (const i of its) { if (close) view.issueOpen.delete(issueKey(i)); else view.issueOpen.add(issueKey(i)); }
    view.groupOpen ||= {}; view.groupOpen[all.dataset.all] = true;
    renderIssues(); return;
  }
  const mb = e.target.closest('[data-map]');
  if (mb) { e.preventDefault(); openMapping(mb.dataset.map); return; }
  const ab = e.target.closest('[data-act]');
  if (ab && e.target.closest('.issue')) {
    const is = cur.issues[Number(e.target.closest('.issue').dataset.n)];
    if (ab.dataset.act === 'trace') { jumpToAddr(ab.dataset.addr); return; }
    if (ab.dataset.act === 'rows') { view.issueFocus = is; renderIssues(); renderPins(); updateMarks(); showTab('pins'); return; }
    view.issueFocus = null; // 'show': select it and show it in the drawing, as a click on the row does
  }
  if (e.target.closest('.issueDetail')) return;
  const el = e.target.closest('.issue');
  if (!el) return;
  const is = cur.issues[Number(el.dataset.n)];
  view.issueOpen ||= new Set();
  if (e.target.closest('[data-chev]')) { const k = issueKey(is); if (view.issueOpen.has(k)) view.issueOpen.delete(k); else view.issueOpen.add(k); renderIssues(); return; }
  if (e.target.closest('.iiTable')) return;
  view.issueFocus = view.issueFocus === is ? null : is;
  if (view.issueFocus) view.issueOpen.add(issueKey(is)); else view.issueOpen.delete(issueKey(is));
  renderIssues(); renderPins(); updateMarks();
  if (view.issueFocus && is.at) { preview.focus(Number(is.at[0]), Number(is.at[1]), 18); return; }
  if (view.issueFocus) {
    const set = new Set(is.rowRefs.map(refKey));
    const pts = cur.rows.filter((r) => set.has(rowKey(r)) && Number.isFinite(Number(r.x)) && Number.isFinite(Number(r.y)));
    if (pts.length === 1) preview.focus(Number(pts[0].x), Number(pts[0].y));
    else if (pts.length > 1) {
      const xs = pts.map((p) => Number(p.x)), ys = pts.map((p) => Number(p.y));
      const pad = (preview.medianTextH || 1) * 8;
      preview.fit([Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad * 4, Math.max(...ys) + pad], 0.05);
    }
  }
});
$('#showErr').onchange = (e) => { view.showErr = e.target.checked; renderIssues(); };
$('#showWarn').onchange = (e) => { view.showWarn = e.target.checked; renderIssues(); };
$('#showInfo').onchange = (e) => {
  view.showInfo = e.target.checked;
  if (cur) buildIssueIndex(cur);
  renderCounts(); renderIssues(); renderPins(); updateMarks();
};

function updateMarks() {
  const d = cur;
  if (!d) { preview.marks = []; preview.draw(); return; }
  if (find.open && find.hits.length) { preview.marks = find.hits.map((h) => ({ x: h.t.x, y: h.t.y, severity: 'find' })); preview.draw(); return; }
  const dm = diffUI?.marksFor(d); // Revizyon tab: added / removed / changed wires
  if (dm) { preview.marks = dm; preview.draw(); return; }
  const tm = traceUI?.marksFor(d); // Pin izleme tab: wires on the traced pin's path
  if (tm) { preview.marks = tm; preview.draw(); return; }
  const set = view.issueFocus ? new Set(view.issueFocus.rowRefs.map(refKey)) : null;
  preview.marks = d.rows.filter((r) => (set ? set.has(rowKey(r)) : d.issueIndex.has(rowKey(r))) && Number.isFinite(Number(r.x)))
    .map((r) => ({ x: Number(r.x), y: Number(r.y), severity: set ? view.issueFocus.severity : d.issueIndex.get(rowKey(r)).severity }));
  preview.draw();
}

const KIND_LABEL = { connector: 'Konnektör', splice: 'Splice', terminal: 'Terminal', node: 'Nokta', fuse: 'Sigorta kutusu', relay: 'Röle modülü' };
const sumView = { q: '', onlyGaps: false, onlyNoDesc: false, onlyOpt: false, editing: null };
function nodeRows(d, n) {
  const refs = (n.pins || []).flatMap((p) => p.rowRefs || []);
  if (refs.length) { const set = new Set(refs.map(refKey)); return d.rows.filter((r) => set.has(rowKey(r))); }
  return d.rows.filter((r) => nodeOf(r.from) === n.name || nodeOf(r.to) === n.name);
}
function nodePot(d, n) {
  if (!(n.pins || []).length) return d.pot.byAddress.get(n.name) || null;
  return null;
}
function pinPot(d, p) { const ref = (p.rowRefs || [])[0]; return ref ? d.pot.byRow.get(refKey(ref)) : null; }
function potSummary(d, n) {
  const one = nodePot(d, n);
  if (one) return `<button class="${conn.potClass(one)} go-addr potBtn" data-addr="${esc(n.name)}" title="${esc(one.title)}\nTıkla: Pin izlemede aç">${esc(conn.potText(one))}</button>`;
  // one badge per voltage; hovering lists its pins and whether it is sure or only guessed from wire colour
  const by = new Map();
  for (const p of n.pins || []) {
    const i = pinPot(d, p); if (!i) continue;
    const k = conn.potText(i);
    if (!by.has(k)) by.set(k, { i, pins: [], weak: true });
    const e = by.get(k); e.pins.push(p.pin); if (!i.weak) e.weak = false;
  }
  return [...by.entries()].sort((a, b) => collator.compare(a[0], b[0])).map(([k, v]) => {
    const pins = v.pins.sort((a, b) => collator.compare(a, b));
    const title = `${k} (${v.weak ? 'renkten tahmin' : 'kesin'}): pin ${pins.join(', ')}\nTıkla: Pin izlemede aç`;
    return `<button class="${conn.potClass(v.i)} go-addr potBtn" data-addr="${esc(n.name + '/' + pins[0])}" title="${esc(title)}">${esc(k)}${pins.length > 1 ? ` <small>×${pins.length}</small>` : ''}</button>`;
  }).join(' ');
}
// what an empty tab says before any file is open
// what the type guess needs: the node's pins and its description
function kindInfo(n) { return { pins: (n.pins || []).map((p) => p.pin), description: descOfNode(cur, n.name)?.description || '' }; }
function emptyState(what) { return `<div class="emptyState"><b>Henüz açık dosya yok</b><span>${what} için tesisat dosyasını soldaki alana sürükleyin.</span><button class="mini" data-act="sample">Örnek veriyle dene</button></div>`; }
document.addEventListener('click', (e) => { if (e.target.closest?.('.emptyState [data-act="sample"]')) $('#mockBtn')?.click(); });

function renderSummary() {
  const box = $('#summaryBox');
  const d = cur;
  if (!d) { box.innerHTML = emptyState('Konnektör listesi'); return; }
  const list = Array.isArray(d.summary) ? d.summary : null;
  if (!list || !list.length || !list[0] || !('name' in list[0])) {
    const rows = summaryRows(d.summary);
    box.innerHTML = !rows ? '<div class="note info">Özet yok.</div>' : '<table class="grid"><thead><tr>' + rows[0].map((h) => `<th>${esc(h)}</th>`).join('') + '</tr></thead><tbody>' +
      rows.slice(1).map((r) => '<tr>' + r.map((c) => `<td style="white-space:normal">${esc(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
    return;
  }
  const q = lower(sumView.q).replace(/\s+/g, '');
  const optList = po.libOptionConns(); // options come from the company library, not from a button
  const shown = list.filter((n) => {
    const ds = descOfNode(d, n.name);
    if (sumView.onlyGaps && !(n.missingPins || []).length) return false;
    if (sumView.onlyNoDesc && ds.description) return false;
    if (sumView.onlyOpt && !isOptionConn(n.name, optList)) return false;
    if (!q) return true;
    return lower(n.name).replace(/\s+/g, '').includes(q) || lower(ds.description).replace(/\s+/g, '').includes(q)
      || lower(ds.conn?.label).replace(/\s+/g, '').includes(q);
  });
  // same order as Pin izleme (connectors.js connOrderGroup)
  { const g = new Map(shown.map((n) => [n, connOrderGroup(n.name, kindInfo(n))])); shown.sort((a, b) => g.get(a) - g.get(b) || collator.compare(a.name, b.name)); }
  const nDesc = list.filter((n) => n.kind === 'connector' && descOfNode(d, n.name).description).length;
  const nConn = list.filter((n) => n.kind === 'connector').length;
  $('#sumInfo').textContent = `${shown.length} / ${list.length} · açıklaması olan konnektör: ${nDesc} / ${nConn}`;
  box.innerHTML = '<table class="grid sum"><thead><tr><th>Ad</th><th>Açıklama</th><th>Tür</th><th>Voltaj</th><th>Kablo</th><th>Pinler</th><th>En büyük</th><th>Boş pinler</th></tr></thead><tbody>' +
    shown.map((n) => {
      const ni = list.indexOf(n);
      const ds = descOfNode(d, n.name);
      const pins = (n.pins || []).map((p, pi) => {
        const pi2 = pinPot(d, p);
        const many = (p.rowRefs || []).length > 1;
        const fn0 = pinFuncOfAddr(d, n.name + '/' + p.pin), pg = pinGroup(fn0);
        return `<span class="pinchip ${many ? 'multi' : ''} ${pi2 ? conn.potClass(pi2).replace('pot ', 'p-') : ''}${pg ? ' pfc-' + pg : ''}" data-n="${ni}" data-p="${pi}" title="${fn0 ? esc(fn0) + ' · ' : ''}${(p.rowRefs || []).length} kablo${pi2 ? ' · ' + esc(pi2.label) : ''}">${esc(p.pin)}</span>`;
      }).join('');
      const gaps = (n.missingPins || []).map((g) => `<span class="pinchip gap">${esc(g)}</span>`).join('');
      const editing = sumView.editing === n.name;
      const descHtml = editing
        ? `<input class="descEdit" data-n="${ni}" type="text" value="${esc(ds.description)}" placeholder="Açıklama yazın, Enter ile kaydedin">`
        : `<span class="desc ${ds.unsure ? 'unsure' : ''} ${ds.source === 'elle' ? 'mine' : ''}" title="${esc(ds.sourceLabel ? 'Kaynak: ' + ds.sourceLabel + (ds.unsure ? ' (emin değil)' : '') : 'Açıklama bulunamadı')}">${ds.description ? esc(ds.description) : '<span class="muted noName">ad yok</span>'}${ds.pins ? ` <span class="muted" title="${isEn ? 'Pin count from the connector list' : 'Konnektör listesindeki pin sayısı'}">(${esc(ds.pins)} pin)</span>` : ''}${ds.note ? ` <span class="muted" title="Çizimdeki not">· ${esc(ds.note)}</span>` : ''}</span>` +
          `<div class="descBtns"><button class="mini edit" data-n="${ni}" title="Açıklamayı düzelt">düzenle</button>` +
          (n.kind === 'connector' ? `<button class="mini trace" data-n="${ni}" title="Pinout'u gir ve pinleri izle">pinler</button>` : '') + '</div>';
      const rk = rowKind(n.name, kindInfo(n));
      return `<tr${rk ? ` class="rk-${rk}"` : ''}><td>${connIconHtml(n.name, kindInfo(n))}<button class="link loc" data-n="${ni}" title="Çizimde göster ve kablolarını işaretle">${esc(n.name)}</button> <button class="link go-addr goTrace" data-addr="${esc(n.name)}" title="Pin izlemede aç">izle ›</button></td>
        <td style="white-space:normal;min-width:180px">${descHtml}</td><td>${esc(KIND_LABEL[n.box || n.kind] || n.kind || '')}${isOptionConn(n.name, optList) ? ' <span class="pill opt">Opsiyon</span>' : ''}</td><td>${potSummary(d, n)}</td>
        <td><button class="mini wires" data-n="${ni}" title="Kablolarını pin listesinde göster">${esc(n.wireCount ?? '')}</button></td>
        <td style="white-space:normal">${pins}</td><td>${esc(n.maxPin ?? '')}</td><td style="white-space:normal">${gaps}</td></tr>`;
    }).join('') + '</tbody></table>' + (shown.length ? '' : '<div class="note info">Eşleşen konnektör yok.</div>');
  const inp = box.querySelector('.descEdit');
  if (inp) { inp.focus(); inp.select(); }
}
function focusNode(n, toPins) {
  const d = cur;
  const rows = nodeRows(d, n);
  const ds = descOfNode(d, n.name);
  view.issueFocus = { severity: 'warn', message: `${n.name}${ds.description ? ' (' + ds.description + ')' : ''} kabloları`, rowRefs: rows.map((r) => ({ tableId: r.tableId, rowIndex: r.rowIndex })), pseudo: true };
  view.tableId = ''; renderTableFilter();
  renderPins(); renderIssues(); updateMarks();
  if (toPins) showTab('pins');
  const at = nodeAt(d, n.name, ds);
  if (at) preview.focus(at[0], at[1], 18);
  else if (rows[0]) preview.focus(Number(rows[0].x), Number(rows[0].y));
}
// where a connector sits in the drawing: its matched label, else a label with its name outside the pin list tables
function nodeAt(d, name, ds = descOfNode(d, name)) {
  if (ds.x != null && Number.isFinite(Number(ds.x)) && Number.isFinite(Number(ds.y))) return [Number(ds.x), Number(ds.y)];
  const want = String(name).toUpperCase();
  const hit = drawingLabels(d).find((t) => t.text.toUpperCase() === want);
  return hit ? [hit.x, hit.y] : null;
}
function saveDesc(name, value) {
  const d = cur;
  const v = String(value ?? '').trim();
  const map = isEn ? d.userDescEn : d.userDesc;
  const without = conn.describe(name, isEn ? d.userDesc : null, d.result.connectors, { lib: po.libConnInfo(name), en: isEn }).description;
  if (!v || v === without) delete map[name]; else map[name] = v;
  conn.saveUserDescriptions(d.fileName, map, isEn);
  d.addrDesc = new Map(); d.pinFn = new Map();
  sumView.editing = null;
  renderSummary(); renderPinWindow(true);
  setStatus(v ? `${name} açıklaması kaydedildi.` : `${name} için çizimdeki açıklama kullanılıyor.`);
}
$('#summaryBox').addEventListener('click', (e) => {
  const d = cur;
  if (!d) return;
  const b = e.target.closest('button[data-n]');
  if (b) {
    const n = d.summary[Number(b.dataset.n)];
    if (b.classList.contains('edit')) { sumView.editing = n.name; renderSummary(); return; }
    if (b.classList.contains('loc')) { focusNode(n, false); return; }
    if (b.classList.contains('wires')) { focusNode(n, true); return; }
    if (b.classList.contains('trace')) { traceUI?.open(n.name); return; }
  }
  const chip = e.target.closest('.pinchip[data-p]');
  if (!chip) return;
  const n = d.summary[Number(chip.dataset.n)];
  const p = n.pins[Number(chip.dataset.p)];
  view.issueFocus = { severity: 'warn', message: `${n.name}/${p.pin} pini`, rowRefs: p.rowRefs || [], pseudo: true };
  view.tableId = ''; renderTableFilter();
  renderPins(); renderIssues(); updateMarks(); showTab('pins');
  const r = d.rows.find((x) => (p.rowRefs || []).some((ref) => refKey(ref) === rowKey(x)));
  if (r) preview.focus(Number(r.x), Number(r.y));
});
$('#summaryBox').addEventListener('keydown', (e) => {
  const inp = e.target.closest('.descEdit');
  if (!inp) return;
  const n = cur.summary[Number(inp.dataset.n)];
  if (e.key === 'Enter') { e.preventDefault(); saveDesc(n.name, inp.value); }
  else if (e.key === 'Escape') { sumView.editing = null; renderSummary(); }
});
$('#summaryBox').addEventListener('focusout', (e) => {
  const inp = e.target.closest('.descEdit');
  if (!inp || sumView.editing == null) return;
  const n = cur.summary[Number(inp.dataset.n)];
  if (n && sumView.editing === n.name) saveDesc(n.name, inp.value);
});
$('#sumSearch').addEventListener('input', (e) => { sumView.q = e.target.value; renderSummary(); });
$('#sumOnlyGaps').onchange = (e) => { sumView.onlyGaps = e.target.checked; renderSummary(); };
$('#sumOnlyNoDesc').onchange = (e) => { sumView.onlyNoDesc = e.target.checked; renderSummary(); };
$('#sumOnlyOpt').onchange = (e) => { sumView.onlyOpt = e.target.checked; renderSummary(); };
$('#sumSearch').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !cur?.summary?.length) return;
  const q = lower(sumView.q).replace(/\s+/g, '');
  const exact = cur.summary.find((n) => lower(conn.describe(n.name, null, cur.result.connectors).conn?.label || n.name.split('/').pop()).replace(/\s+/g, '') === q || lower(n.name) === q);
  const first = exact || cur.summary.find((n) => lower(n.name).includes(q) || lower(descOfNode(cur, n.name).description).includes(q));
  if (first) focusNode(first, false);
});

// ---------- voltage rules ----------
function renderRules() {
  const d = cur;
  const counts = conn.ruleCounts(d?.rows || [], potRules);
  const fieldOpts = (f) => Object.entries(conn.FIELD_LABEL).map(([k, v]) => `<option value="${k}" ${k === f ? 'selected' : ''}>${v}</option>`).join('');
  $('#rulesTable').innerHTML = '<thead><tr><th>Açık</th><th>Tür</th><th>Alan</th><th>Değer / desen</th><th>Voltaj</th><th>Eşleşen kablo</th><th></th></tr></thead><tbody>' +
    potRules.map((r, i) => `<tr data-i="${i}">
      <td><input type="checkbox" data-f="enabled" ${r.enabled !== false ? 'checked' : ''}></td>
      <td><select data-f="kind"><option value="rule" ${r.kind !== 'hint' ? 'selected' : ''}>Kural</option><option value="hint" ${r.kind === 'hint' ? 'selected' : ''}>Renk ipucu</option></select></td>
      <td><select data-f="field" ${r.kind === 'hint' ? 'disabled' : ''}>${fieldOpts(r.kind === 'hint' ? 'color' : r.field)}</select></td>
      <td><input type="text" data-f="pattern" value="${esc(r.pattern)}" style="width:140px"></td>
      <td><input type="text" data-f="potential" value="${esc(r.potential)}" list="potList" style="width:80px"></td>
      <td>${counts[i] == null ? '<span class="muted">—</span>' : counts[i]}</td>
      <td><button class="mini del" title="Kuralı sil">Sil</button></td></tr>`).join('') + '</tbody>';
}
function applyRules() {
  conn.saveRules(potRules);
  if (!cur) return;
  recompute().then(() => { renderAll(); renderRules(); });
}
function openRules() { renderRules(); $('#exemptText').value = exemptTypes.join('\n'); $('#exemptJoints').checked = exemptJoints; $('#rulesDlg').showModal(); }
$('#rulesBtn').onclick = openRules;
$('#exemptText').addEventListener('change', (e) => {
  exemptTypes = e.target.value.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
  conn.saveExempt(exemptTypes);
  if (cur) recompute().then(renderAll);
});
$('#exemptJoints').onchange = (e) => {
  exemptJoints = e.target.checked;
  conn.saveExemptJoints(exemptJoints);
  if (cur) recompute().then(renderAll);
};
$('#exemptReset').onclick = () => {
  conn.resetExempt();
  exemptTypes = conn.loadExempt(checks?.DEFAULT_EXEMPT_TYPES);
  $('#exemptText').value = exemptTypes.join('\n');
  if (cur) recompute().then(renderAll);
};
$('#sumRulesBtn').onclick = openRules;
$('#rulesClose').onclick = () => $('#rulesDlg').close();
$('#rulesAdd').onclick = () => { potRules.push({ kind: 'rule', field: 'address', pattern: '', potential: '', enabled: true }); renderRules(); const ins = $('#rulesTable').querySelectorAll('input[data-f="pattern"]'); ins[ins.length - 1]?.focus(); };
$('#rulesReset').onclick = () => { potRules = conn.defaultRules(checks?.DEFAULT_COLOR_HINTS); applyRules(); renderRules(); };
$('#rulesTable').addEventListener('change', (e) => {
  const tr = e.target.closest('tr[data-i]');
  if (!tr) return;
  const r = potRules[Number(tr.dataset.i)];
  const f = e.target.dataset.f;
  if (!r || !f) return;
  r[f] = e.target.type === 'checkbox' ? e.target.checked : e.target.value.trim();
  if (f === 'kind' && r.kind === 'hint') r.field = 'color';
  applyRules();
});
$('#rulesTable').addEventListener('click', (e) => {
  const b = e.target.closest('button.del');
  if (!b) return;
  potRules.splice(Number(b.closest('tr').dataset.i), 1);
  applyRules(); renderRules();
});

// ---------- manual column mapping ----------
// mapState: { mode: 'table'|'region', table?, bbox, texts, clusters, textH }
let mapState = null;
const HEADER_WORD = /ADRES|FROM|\bTO\b|RENK|COLOU?R|KES[İI]T|SIZE|CAPI|ÇAPI|KABLO|WIRE|CABLE|T[İI]P|TYPE|KODU?|NUMBER|SECTION/i;

function textsIn(result, bbox) {
  const [x0, y0, x1, y1] = normBox(bbox);
  const eps = Math.max(x1 - x0, y1 - y0) * 0.001;
  return result.texts.filter((t) => t.x >= x0 - eps && t.x <= x1 + eps && t.y >= y0 - eps && t.y <= y1 + eps && String(t.text).trim());
}

function rowGroups(texts, h) {
  const sorted = texts.slice().sort((a, b) => b.y - a.y);
  const groups = [];
  for (const t of sorted) {
    const g = groups[groups.length - 1];
    if (g && g.y - t.y <= h * 0.6) { g.items.push(t); g.minY = t.y; } else groups.push({ y: t.y, minY: t.y, items: [t] });
  }
  return groups;
}

function guessHeaderRows(groups) {
  let n = 0;
  for (const g of groups.slice(0, 4)) {
    const hits = g.items.filter((t) => HEADER_WORD.test(t.text)).length;
    if (hits >= Math.max(1, g.items.length / 2)) n++; else break;
  }
  return n;
}

// Columns from a coverage profile of text extents: a wide header text covers a gap
// once, while data rows cover each real column many times.
function findColumns(texts, h) {
  if (!texts.length) return [];
  const nRows = rowGroups(texts, h).length;
  const thr = nRows >= 6 ? Math.max(2, Math.round(nRows * 0.15)) : 1;
  const ev = [];
  for (const t of texts) { const w = textW(t) / 2; ev.push([t.x - w, 1], [t.x + w, -1]); }
  ev.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const segs = [];
  let n = 0, start = null;
  for (const [x, d] of ev) {
    const before = n; n += d;
    if (before < thr && n >= thr) start = x;
    else if (before >= thr && n < thr && start != null) { segs.push([start, x]); start = null; }
  }
  const merged = [];
  for (const s of segs) {
    const m = merged[merged.length - 1];
    if (m && s[0] - m[1] < h * 0.2) m[1] = s[1]; else merged.push([...s]);
  }
  const firstRow = rowGroups(texts, h)[0]?.items || [];
  return merged.map(([x0, x1], i) => {
    const items = texts.filter((t) => t.x >= x0 && t.x <= x1).sort((a, b) => b.y - a.y);
    const mid = (x0 + x1) / 2;
    const head = firstRow.filter((t) => t.x + textW(t) / 2 > x0 && t.x - textW(t) / 2 < x1)
      .map((t) => [t, Math.min(Math.abs(t.x - mid), Math.abs(t.x - textW(t) / 2 - x0))]) // centred or left-aligned headers
      .sort((a, b) => a[1] - b[1])[0]?.[0];
    const samples = items.filter((t) => t !== head).slice(0, 4).map((t) => t.text);
    return { i, x0, x1, x: (x0 + x1) / 2, count: items.length, header: head?.text || '', samples, key: '' };
  });
}

function openMapping(id) {
  const t = cur.result.tables.find((x) => String(x.id) === id);
  if (!t?.bbox) { setStatus('Bu tablonun çizimdeki yeri bilinmiyor, elle eşlenemiyor.', true); return; }
  startMapping({ mode: 'table', table: t, bbox: widenTableBox(t), tableBox: normBox(t.bbox) });
  selectTable(id, true);
}

// The reader's table box covers only the columns it recognised. Widen it sideways over neighbouring text
// columns in the same rows (stopping at gaps and at other tables) so an unrecognised column can be mapped too.
function widenTableBox(t) {
  let [x0, y0, x1, y1] = normBox(t.bbox);
  const band = cur.result.texts.filter((q) => q.y >= y0 && q.y <= y1 && String(q.text).trim());
  if (!band.length) return [x0, y0, x1, y1];
  const h = median(band.map((q) => q.h).filter((v) => v > 0)) || 1;
  const others = cur.result.tables.filter((o) => o !== t && o.bbox).map((o) => normBox(o.bbox)).filter((b) => b[1] < y1 && b[3] > y0);
  const limR = Math.min(x1 + (x1 - x0), ...others.filter((b) => b[0] >= x1 - h).map((b) => b[0]));
  const limL = Math.max(x0 - (x1 - x0), ...others.filter((b) => b[2] <= x0 + h).map((b) => b[2]));
  const gap = h * 6;
  const minRows = Math.max(2, Math.round(t.rows.length * 0.2));
  const half = (q) => textW(q) / 2;
  // grow one text column at a time while a column of texts starts within `gap` of the current edge
  for (let guard = 0; guard < 20; guard++) {
    const next = band.filter((q) => q.x - half(q) > x1 && q.x - half(q) <= x1 + gap && q.x + half(q) <= limR);
    if (next.length < minRows) break;
    x1 = Math.max(...next.map((q) => q.x + half(q)));
  }
  for (let guard = 0; guard < 20; guard++) {
    const next = band.filter((q) => q.x + half(q) < x0 && q.x + half(q) >= x0 - gap && q.x - half(q) >= limL);
    if (next.length < minRows) break;
    x0 = Math.min(...next.map((q) => q.x - half(q)));
  }
  return [x0, y0, x1, y1];
}

function startMapping(st) {
  const texts = textsIn(cur.result, st.bbox);
  if (!texts.length) { setStatus('Seçilen alanda yazı yok.', true); return; }
  const h = median(texts.map((x) => x.h).filter((v) => v > 0)) || 1;
  const clusters = findColumns(texts, h);
  if (st.table) {
    // the reader splits columns half-way between header centres; use the same split to preselect
    const pcols = st.table.columns.filter((col) => col.key && Number.isFinite(col.x)).sort((a, b) => a.x - b.x);
    const tb = st.tableBox || st.bbox;
    const keyAt = (x) => {
      if (x < tb[0] || x > tb[2]) return ''; // a column outside the reader's table: leave it for the user
      for (let k = 0; k < pcols.length; k++) {
        const left = k ? (pcols[k - 1].x + pcols[k].x) / 2 : -Infinity, right = k < pcols.length - 1 ? (pcols[k].x + pcols[k + 1].x) / 2 : Infinity;
        if (x >= left && x < right) return pcols[k].key;
      }
      return '';
    };
    const byKey = new Map();
    for (const c of clusters) {
      const k = keyAt(c.x);
      if (!k) continue;
      const prev = byKey.get(k);
      if (!prev || c.count > prev.count) byKey.set(k, c); // two clusters in one column: keep the fuller one
    }
    for (const [k, c] of byKey) c.key = k;
  } else {
    // region: guess keys from header words
    const guess = [[/1\.?\s*ADRES|FROM/i, 'from'], [/2\.?\s*ADRES|\bTO\b/i, 'to'], [/RENK|COLOU?R/i, 'color'],
      [/KES[İI]T|SIZE|CAPI|ÇAPI|SECTION/i, 'size'], [/T[İI]P|TYPE/i, 'type'], [/KOD|NUMBER|CABLE\s*NO/i, 'code']];
    for (const c of clusters) for (const [re, k] of guess) if (re.test(c.header) && !clusters.some((o) => o.key === k)) { c.key = k; break; }
  }
  const groups = rowGroups(texts, h);
  mapState = { ...st, texts, clusters, textH: h, groups };
  $('#mapTitle').textContent = st.mode === 'table' ? `Sütunları eşle: ${st.table.title}` : 'Seçilen alandan tablo ekle';
  // always shown; left as it is, a found table is read again the way it was found
  $('#headerRowsWrap').hidden = false;
  mapState.headerGuess = guessHeaderRows(groups);
  $('#headerRows').value = mapState.headerGuess;
  $('#mapMsg').textContent = clusters.length ? '' : 'Sütun bulunamadı.';
  renderMapping();
  showGuides(-1);
  const dlg = $('#mapDlg');
  dlg.classList.remove('moved'); dlg.style.left = ''; dlg.style.top = '';
  dlg.show();   // non-modal: the drawing behind can still be panned and zoomed
}
// drag the mapping dialog by its header
{
  const dlg = $('#mapDlg'), head = dlg.querySelector('.dlgHead');
  let drag = null;
  head.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button,input,select,a')) return;
    const r = dlg.getBoundingClientRect();
    dlg.classList.add('moved'); dlg.style.left = r.left + 'px'; dlg.style.top = r.top + 'px';
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top }; head.setPointerCapture?.(e.pointerId); e.preventDefault();
  });
  head.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const w = dlg.offsetWidth, x = Math.min(Math.max(e.clientX - drag.dx, 40 - w), window.innerWidth - 40), y = Math.min(Math.max(e.clientY - drag.dy, 0), window.innerHeight - 40);
    dlg.style.left = x + 'px'; dlg.style.top = y + 'px';
  });
  const end = () => { drag = null; };
  head.addEventListener('pointerup', end); head.addEventListener('pointercancel', end);
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); dlg.close(); } });
}

const canParserRebuild = () => !!(parser?.rebuildTable && cur?.result?._internal && !cur.result.mock);
const canParserRegion = () => !!(parser?.tableFromRegion && cur?.result?._internal && !cur.result.mock);

function renderMapping() {
  const opts = (sel) => '<option value="">— kullanma —</option>' + KEYS.map((k) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${KEY_LABEL[k]}</option>`).join('');
  $('#mapTable').innerHTML = '<thead><tr><th>Bu sütun</th><th>Başlık (en üstteki yazı)</th><th>Örnek değerler</th><th>Yazı</th></tr></thead><tbody>' +
    mapState.clusters.map((c) => `<tr class="maprow" data-i="${c.i}"><td><select data-i="${c.i}">${opts(c.key)}</select></td><td>${esc(c.header)}</td>
      <td class="samples">${esc(c.samples.join(' · '))}</td><td>${c.count}</td></tr>`).join('') + '</tbody>';
}

function showGuides(hot) {
  if (!mapState) { preview.guides = null; preview.draw(); return; }
  preview.guides = { bbox: mapState.bbox, cols: mapState.clusters.map((c) => ({ i: c.i, x: c.x, x0: c.x0, x1: c.x1, key: c.key })), hot };
  preview.draw();
}

$('#mapTable').addEventListener('change', (e) => {
  const i = Number(e.target.dataset.i);
  const c = mapState.clusters[i];
  c.key = e.target.value;
  if (c.key) for (const o of mapState.clusters) if (o !== c && o.key === c.key) o.key = ''; // a key is used once
  renderMapping(); showGuides(i);
});
$('#mapTable').addEventListener('mouseover', (e) => {
  const tr = e.target.closest('.maprow');
  document.querySelectorAll('.maprow.hot').forEach((x) => x.classList.remove('hot'));
  if (tr) { tr.classList.add('hot'); showGuides(Number(tr.dataset.i)); }
});
$('#mapCancel').onclick = () => $('#mapDlg').close();
$('#mapDlg').addEventListener('close', () => { mapState = null; showGuides(-1); });

$('#mapApply').onclick = async () => {
  const st = mapState;
  const columns = st.clusters.filter((c) => c.key).map((c) => ({ key: c.key, x: c.x, header: c.header }));
  if (!columns.some((c) => c.key === 'from') || !columns.some((c) => c.key === 'to')) { $('#mapMsg').textContent = 'En az 1. ve 2. adres seçilmeli.'; return; }
  const headerRows = Math.max(0, Number($('#headerRows').value) || 0);
  const res = cur.result;
  try {
    let table;
    if (st.mode === 'table') {
      const old = st.table;
      let next;
      // a changed header row count reads the table again from its rows here
      if (canParserRebuild() && headerRows === st.headerGuess) next = await parser.rebuildTable(res, old.id, columns);
      else next = { ...old, ...localRebuild(st, headerRows, old.id, columns) };
      table = { ...old, ...next, id: old.id, title: next?.title || old.title, bbox: next?.bbox || old.bbox };
      const idx = res.tables.findIndex((t) => String(t.id) === String(old.id));
      res.tables[idx] = table;
    } else {
      const title = `Elle eklenen tablo ${res.tables.filter((t) => t.manual).length + 1}`;
      // data rows only: cut the header rows off the top of the region
      const bbox = st.bbox.slice();
      if (headerRows > 0 && st.groups.length > headerRows) bbox[3] = (st.groups[headerRows - 1].minY + st.groups[headerRows].y) / 2;
      if (canParserRegion()) {
        table = await parser.tableFromRegion(res, bbox, columns, title);
        const idx = res.tables.findIndex((t) => t === table || String(t.id) === String(table.id));
        if (idx < 0) res.tables.push(table);
      } else {
        const id = `M${res.tables.length + 1}`;
        table = { id, title, bbox: st.bbox, ...localRebuild(st, headerRows, id, columns) };
        res.tables.push(table);
      }
    }
    table.confidence = 1;
    table.manual = true;
    if (!table.columns?.length) table.columns = columns;
    table.rows = (table.rows || []).map((r, j) => normRow(r, table.id, j));
    const at = res.tables.findIndex((t) => String(t.id) === String(table.id));
    res.tables[at] = table;
    $('#mapDlg').close();
    await recompute();
    renderAll();
    selectTable(String(table.id));
    setStatus(`${table.title}: ${table.rows.length} satır okundu.`);
  } catch (e) {
    console.error(e);
    $('#mapMsg').textContent = 'Okunamadı: ' + (e.message || e);
  }
};

// Used when the parser's helpers are not available (e.g. sample data).
function localRebuild(st, headerRows, tableId, columns) {
  const cols = st.clusters.slice().sort((a, b) => a.x - b.x);
  const colOf = (x) => cols.find((c) => x >= c.x0 && x <= c.x1) || cols.reduce((b, c) => (Math.abs(c.x - x) < Math.abs(b.x - x) ? c : b), cols[0]);
  const rows = st.groups.slice(headerRows).map((g, j) => {
    const r = { tableId, rowIndex: j + 1, from: '', to: '', color: '', size: '', type: '', code: '', twisted: false, note: '', x: Infinity, y: g.y };
    const notes = [];
    for (const t of g.items.slice().sort((a, b) => a.x - b.x)) {
      const c = colOf(t.x);
      if (/twist/i.test(t.text)) { r.twisted = true; notes.push(t.text); continue; }
      if (c?.key) r[c.key] = r[c.key] ? `${r[c.key]} ${t.text}` : String(t.text);
      else notes.push(t.text);
      r.x = Math.min(r.x, t.x);
    }
    if (!Number.isFinite(r.x)) r.x = g.items[0].x;
    r.note = notes.join(' ');
    return r;
  }).filter((r) => KEYS.some((k) => r[k]));
  return { rows, columns: columns.map(({ key, x, header }) => ({ key, x, header })) };
}

// Draw a region on the preview to add a table the reader missed.
$('#addRegionBtn').onclick = () => {
  if (!cur) return;
  preview.regionMode = true;
  $('#preview').style.cursor = 'crosshair';
  setStatus('Çizimde tablonun üzerine bir dikdörtgen çizin (Esc: vazgeç).');
};
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && preview.regionMode) { preview.regionMode = false; preview.region = null; $('#preview').style.cursor = ''; preview.draw(); setStatus(''); }
});
preview.onRegion = (bbox) => {
  preview.regionMode = false; $('#preview').style.cursor = '';
  setStatus('');
  startMapping({ mode: 'region', bbox });
};

// ---------- export (built in a worker so the page stays responsive) ----------
let exportWorker = null;
function localPayload(p) { return { ...p, issueIndex: new Map(p.issueIndex), rowKey }; }
function buildXlsxOffThread(doc) {
  const payload = {
    fileName: doc.fileName, tables: doc.tables.map(({ id, title }) => ({ id, title })), rows: doc.rows,
    issues: doc.issues, issueIndex: [...doc.issueIndex.entries()], summary: doc.summary,
    potByRow: [...doc.pot.byRow.entries()].map(([k, i]) => [k, { label: i.label, why: conn.WHY_LABEL[i.why] || '', weak: i.weak, conflict: i.conflict }]),
    potByAddress: [...doc.pot.byAddress.entries()].map(([k, i]) => [k, { label: i.label, why: conn.WHY_LABEL[i.why] || '', weak: i.weak, conflict: i.conflict }]),
    descByNode: Object.fromEntries((Array.isArray(doc.summary) ? doc.summary : []).map((n) => [n.name, descOfNode(doc, n.name).description]).filter((x) => x[1])),
    nodeOfAddress: Object.fromEntries(doc.rows.flatMap((r) => [r.from, r.to]).filter(Boolean).map((a) => [a, nodeOf(a)])),
    pinFnOfAddress: Object.fromEntries(doc.rows.flatMap((r) => [r.from, r.to]).filter(Boolean).map((a) => [a, pinFuncOfAddr(doc, a)]).filter((x) => x[1])),
    extraSheets: [...(diffUI?.sheetsFor(doc) || []), ...(traceUI?.sheetsFor(doc) || [])],
  };
  try {
    exportWorker ||= new Worker(new URL('./export-worker.js?v=v1.11.8', import.meta.url), { type: 'module' });
  } catch (e) { exportWorker = null; }
  if (!exportWorker) return Promise.resolve(buildXlsx(harnessSheets(localPayload(payload))));
  return new Promise((resolve, reject) => {
    exportWorker.onmessage = (e) => (e.data.ok ? resolve(e.data.bytes) : reject(new Error(e.data.error)));
    exportWorker.onerror = (e) => { exportWorker = null; try { resolve(buildXlsx(harnessSheets(localPayload(payload)))); } catch (err) { reject(err); } e.preventDefault?.(); };
    exportWorker.postMessage(payload);
  });
}
$('#exportBtn').onclick = async () => {
  if (!cur) return;
  const base = cur.fileName.replace(/\.(dwg|dxf|pdf|xlsx|csv|tsv|txt)$/i, '') || 'tesisat';
  const btn = $('#exportBtn');
  btn.disabled = true; setStatus('Excel hazırlanıyor…');
  try {
    const bytes = await buildXlsxOffThread(cur);
    saveBytes(bytes, `${base}_pin_listesi.xlsx`);
    setStatus('Excel dosyası indirildi.');
  } catch (e) { console.error(e); setStatus('Excel oluşturulamadı: ' + (e.message || e), true); }
  finally { btn.disabled = !cur; }
};

// revision compare (Revizyon tab)
diffUI = initDiff({ docs, getCur: () => cur, selectDoc, preview, esc, setStatus, saveBytes, buildXlsx, updateMarks });
// connector pinouts and pin trace (Pin izleme tab)
legends = initLegends(document);
traceUI = initTrace({ getCur: () => cur, onNav: () => pushNav(), onBack: () => navBack(), preview, esc, setStatus, saveBytes, updateMarks, showTab,
  describe: (d, name) => descOfNode(d, name),
  nodeAt: (d, name) => nodeAt(d, name),
  potInfo: (d, addr) => d.pot?.byAddress.get(addr) || null,
  potHtml: (i) => `<span class="${conn.potClass(i)}" title="${esc(i.title)}">${esc(conn.potText(i))}</span>`,
  onPinoutChanged: () => { if (!cur) return; for (const d of docs) { d.addrDesc = new Map(); d.pinFn = new Map(); } recompute().then(() => { renderCounts(); renderIssues(); renderSummary(); renderPinWindow?.(true); }); },
  getDocs: () => docs,
  openInDoc: (name, addr) => { const o = docs.find((x) => x.fileName === name); if (o) selectDoc(o).then(() => traceUI?.open(addr)); },
  onBridgesChanged: () => { if (cur) recompute().then(renderAll); },
  onBoxInfoChanged: () => { if (cur) recompute().then(() => { renderCounts(); renderIssues(); renderPinWindow?.(true); }); } });

renderAll();
modulesReady.then(() => { if (!parser) setStatus('Dosya okuyucu henüz eklenmedi; örnek veriyle deneyebilirsiniz.'); });

// ---------- text search in the drawing ----------
const find = { open: false, hits: [], on: -1 };
function findRun() {
  const d = cur, q = $('#findInput').value, list = $('#findList');
  find.hits = []; find.on = -1;
  if (!d || !q.trim()) { $('#findCount').textContent = ''; list.innerHTML = ''; updateMarks(); return; }
  const cs = $('#findCase').checked, whole = $('#findWhole').checked, wild = $('#findWild').checked;
  const low = (x) => (cs ? foldKeepCase(x) : fold(x));
  const pat = wild ? new RegExp((whole ? '^' : '') + low(q.trim()).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + (whole ? '$' : ''), cs ? 'u' : 'iu') : null;
  const needle = low(q.trim());
  for (const t of d.result.texts) {
    const txt = String(t.text).trim(); if (!txt) continue;
    const ok = pat ? pat.test(low(txt)) : whole ? low(txt) === needle : low(txt).includes(needle);
    if (ok) find.hits.push({ t, txt });
  }
  // where each hit is: inside a pin table, else the nearest connector
  const tables = (d.result.tables || []).filter((t) => t.bbox).map((t) => ({ t, b: normBox(t.bbox) }));
  const conns = Object.entries(d.result.connectors || {}).filter(([, c]) => Number.isFinite(c.x) && Number.isFinite(c.y));
  for (const h of find.hits) {
    const tb = tables.find(({ b }) => h.t.x >= b[0] && h.t.x <= b[2] && h.t.y >= b[1] && h.t.y <= b[3]);
    if (tb) { h.where = tb.t.title || 'Tablo'; continue; }
    let best = null, bd = Infinity;
    for (const [id, c] of conns) { const dd = Math.hypot(c.x - h.t.x, c.y - h.t.y); if (dd < bd) { bd = dd; best = id; } }
    h.where = best ? `yakın: ${best}` : '';
  }
  // natural order by text (F001, F002 … F010, F023), the same texts together, then by where they are (user, 2026-12-25)
  const nat = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });
  find.hits.sort((a, b) => nat.compare(a.txt, b.txt) || nat.compare(a.where || '', b.where || '') || b.t.y - a.t.y || a.t.x - b.t.x);
  const MAX = 300;
  $('#findCount').textContent = `${find.hits.length} sonuç`;
  const mark = (txt) => {
    if (pat || whole) return esc(txt);
    const i = low(txt).indexOf(needle);
    return i < 0 ? esc(txt) : esc(txt.slice(0, i)) + '<mark>' + esc(txt.slice(i, i + needle.length)) + '</mark>' + esc(txt.slice(i + needle.length));
  };
  list.innerHTML = find.hits.slice(0, MAX).map((h, i) => `<div class="findHit" data-i="${i}"><span class="n">${i + 1}</span><span class="t" title="${esc(h.txt)}">${mark(h.txt)}</span><span class="c">${esc(h.where || '')}</span></div>`).join('') +
    (find.hits.length > MAX ? `<div class="muted" style="padding:4px 8px">+${find.hits.length - MAX} daha; aramayı daraltın.</div>` : '');
  updateMarks();
}
function findGo(i) {
  if (!find.hits.length) return;
  find.on = (i + find.hits.length) % find.hits.length;
  const h = find.hits[find.on];
  preview.focus(h.t.x, h.t.y, 18);
  $('#findList').querySelectorAll('.findHit').forEach((el) => el.classList.toggle('on', Number(el.dataset.i) === find.on));
  $('#findList').querySelector(`.findHit[data-i="${find.on}"]`)?.scrollIntoView({ block: 'nearest' });
  $('#findCount').textContent = `${find.on + 1} / ${find.hits.length}`;
}
function findOpen(on) {
  find.open = on; $('#findPanel').hidden = !on;
  if (on) { $('#findInput').focus(); $('#findInput').select(); findRun(); } else { find.hits = []; updateMarks(); }
}
let findTimer = 0;
$('#findBtn').onclick = () => findOpen(!find.open);
$('#findClose').onclick = () => findOpen(false);
$('#findInput').addEventListener('input', () => { clearTimeout(findTimer); findTimer = setTimeout(findRun, 150); });
for (const id of ['findCase', 'findWhole', 'findWild']) $('#' + id).onchange = findRun;
$('#findInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); clearTimeout(findTimer); if (!find.hits.length) findRun(); findGo(find.on + (e.shiftKey ? -1 : 1)); }
  else if (e.key === 'Escape') findOpen(false);
});
$('#findList').addEventListener('click', (e) => { const h = e.target.closest('.findHit'); if (h) findGo(Number(h.dataset.i)); });
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && cur) { e.preventDefault(); findOpen(true); } });

// a × in every search box: empties it and runs the search again
for (const id of ['search', 'sumSearch', 'diffSearch', 'trSearch', 'findInput']) {
  const inp = document.getElementById(id);
  if (!inp || inp.parentElement.classList.contains('clearWrap')) continue;
  const wrap = document.createElement('span'); wrap.className = 'clearWrap';
  inp.replaceWith(wrap); wrap.append(inp);
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'clearBtn'; btn.textContent = '×'; btn.title = isEn ? 'Clear' : 'Temizle'; btn.setAttribute('aria-label', btn.title);
  wrap.append(btn);
  const sync = () => { btn.hidden = !inp.value; };
  inp.addEventListener('input', sync); inp.addEventListener('focus', sync); sync();
  btn.onclick = () => { inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); sync(); inp.focus(); };
}
initBackup({ button: document.querySelector('#backupBtn') });
$('#langBtn').textContent = isEn ? 'TR' : 'EN';
$('#langBtn').title = isEn ? 'Türkçe' : 'English';
$('#langBtn').onclick = () => setLang(isEn ? 'tr' : 'en');
translatePage();

// for tests / debugging
window.__harnessUI = { docs, get cur() { return cur; }, addDoc, preview, get legends() { return legends; } };
