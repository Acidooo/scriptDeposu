// Excel (.xlsx) export without external libraries.
// Builds a minimal SpreadsheetML workbook (inline strings) and packs it in an
// uncompressed ZIP, so it works offline and from any static host.

const enc = new TextEncoder();

// ---------- ZIP (store only) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(d = new Date()) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

export function zipStore(files) {
  const { time, date } = dosDateTime();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true);
    lh.setUint16(6, 0x0800, true); // UTF-8 names
    lh.setUint16(8, 0, true);
    lh.setUint16(10, time, true);
    lh.setUint16(12, date, true);
    lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true);
    lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true);
    lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, data);

    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, 20, true);
    ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true);
    ch.setUint16(12, time, true);
    ch.setUint16(14, date, true);
    ch.setUint32(16, crc, true);
    ch.setUint32(20, data.length, true);
    ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let p = 0;
  for (const a of all) { out.set(a, p); p += a.length; }
  return out;
}

// ---------- XLSX ----------
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// Cell styles: 0 normal, 1 header, 2 error row, 3 warning row, 4 added row (green)
export const STYLE = { normal: 0, header: 1, error: 2, warn: 3, added: 4 };

function xmlEsc(s) {
  return String(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function colName(i) {
  let s = '';
  i += 1;
  while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

function cellXml(ref, cell, rowStyle) {
  let v = cell, s = rowStyle;
  if (cell && typeof cell === 'object' && !Array.isArray(cell)) { v = cell.v; if (cell.s != null) s = cell.s; }
  const sAttr = s ? ` s="${s}"` : '';
  if (v === null || v === undefined || v === '') return s ? `<c r="${ref}"${sAttr}/>` : '';
  if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${sAttr}><v>${v}</v></c>`;
  if (typeof v === 'boolean') v = v ? 'Evet' : '';
  const str = xmlEsc(v);
  const sp = /^\s|\s$/.test(str) ? ' xml:space="preserve"' : '';
  return `<c r="${ref}"${sAttr} t="inlineStr"><is><t${sp}>${str}</t></is></c>`;
}

function sheetXml(sheet) {
  const rows = sheet.rows || [];
  const nCols = rows.reduce((m, r) => Math.max(m, r.length), 0) || 1;
  const widths = sheet.colWidths || autoWidths(rows, nCols);
  let x = XML_HEAD + `<worksheet xmlns="${NS}" xmlns:r="${RNS}">`;
  if (sheet.header !== false && rows.length > 1) {
    x += '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
  }
  x += '<cols>' + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>';
  x += '<sheetData>';
  rows.forEach((r, ri) => {
    const rowStyle = ri === 0 && sheet.header !== false ? STYLE.header : (sheet.rowStyles?.[ri] || 0);
    x += `<row r="${ri + 1}">`;
    for (let ci = 0; ci < r.length; ci++) x += cellXml(colName(ci) + (ri + 1), r[ci], rowStyle);
    x += '</row>';
  });
  x += '</sheetData>';
  if (sheet.header !== false && rows.length > 1) x += `<autoFilter ref="${filterRef(rows.length, nCols)}"/>`;
  x += '</worksheet>';
  return x;
}

function filterRef(nRows, nCols) { return `A1:${colName(nCols - 1)}${nRows}`; }

function autoWidths(rows, nCols) {
  const w = new Array(nCols).fill(8);
  for (const r of rows.slice(0, 2000)) {
    r.forEach((c, i) => {
      const v = c && typeof c === 'object' ? c.v : c;
      const len = v == null ? 0 : String(v).length;
      w[i] = Math.max(w[i], Math.min(60, len + 2));
    });
  }
  return w;
}

function safeSheetNames(sheets) {
  const used = new Set();
  return sheets.map((s, i) => {
    let base = String(s.name || `Sayfa${i + 1}`).replace(/[\[\]:*?\/\\]/g, '_').replace(/^'+|'+$/g, '').trim() || `Sayfa${i + 1}`;
    base = base.slice(0, 31);
    let name = base, n = 2;
    while (used.has(name.toLowerCase())) { const suf = ` (${n++})`; name = base.slice(0, 31 - suf.length) + suf; }
    used.add(name.toLowerCase());
    return name;
  });
}

const STYLES_XML = XML_HEAD + `<styleSheet xmlns="${NS}">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFDDEBF7"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFCE4E4"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFF4CE"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE3F4E6"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/>
<xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1"/>
<xf numFmtId="0" fontId="0" fillId="5" borderId="0" xfId="0" applyFill="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/**
 * sheets: [{ name, rows: Array<Array<string|number|boolean|{v,s}>>, header?: boolean,
 *            rowStyles?: number[] (index = row index), colWidths?: number[] }]
 * returns Uint8Array (.xlsx bytes)
 */
export function buildXlsx(sheets) {
  if (!sheets.length) sheets = [{ name: 'Sayfa1', rows: [[]] }];
  const names = safeSheetNames(sheets);
  const files = [];
  files.push({ name: '[Content_Types].xml', data: XML_HEAD +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
    '</Types>' });
  files.push({ name: '_rels/.rels', data: XML_HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>' });
  const defined = sheets.map((s, i) => {
    const rows = s.rows || [];
    if (s.header === false || rows.length <= 1) return '';
    const nCols = rows.reduce((m, r) => Math.max(m, r.length), 0) || 1;
    const q = `'${names[i].replace(/'/g, "''")}'`;
    return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xmlEsc(q)}!$A$1:$${colName(nCols - 1)}$${rows.length}</definedName>`;
  }).join('');
  files.push({ name: 'xl/workbook.xml', data: XML_HEAD +
    `<workbook xmlns="${NS}" xmlns:r="${RNS}"><sheets>` +
    names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
    '</sheets>' + (defined ? `<definedNames>${defined}</definedNames>` : '') + '</workbook>' });
  files.push({ name: 'xl/_rels/workbook.xml.rels', data: XML_HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    '</Relationships>' });
  files.push({ name: 'xl/styles.xml', data: STYLES_XML });
  sheets.forEach((s, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) }));
  return zipStore(files);
}

// ---------- Harness workbook ----------
const ROW_HEAD = ['1. Adres', '2. Adres', 'Renk', 'Kesit', 'Kablo tipi', 'Kablo kodu', 'Voltaj', 'Voltaj kaynağı', 'Twisted', 'Not', '1. Adres açıklaması', '2. Adres açıklaması', '1. Adres pin işlevi', '2. Adres pin işlevi'];
const potCell = (i) => (!i ? '' : i.conflict ? `${i.label} (çakışma)` : i.label);
const whyCell = (i) => (!i ? '' : i.conflict ? 'kısa devre olabilir' : i.why || '');
function rowCellsFn(doc) {
  const pot = new Map(doc.potByRow || []);
  const desc = doc.descByNode || {}, node = doc.nodeOfAddress || {};
  const dOf = (a) => (a ? desc[node[a] || a] || '' : '');
  const fOf = (a) => (a ? (doc.pinFnOfAddress || {})[a] || '' : '');
  return (r) => { const i = pot.get(doc.rowKey(r)); return [r.from, r.to, r.color, r.size, r.type, r.code, potCell(i), whyCell(i), r.twisted ? 'Evet' : '', r.note, dOf(r.from), dOf(r.to), fOf(r.from), fOf(r.to)]; };
}

/**
 * Builds the workbook for one harness.
 * doc: { fileName, tables, rows, issues, issueIndex: Map(key -> {severity, messages}), summary, rowKey(row) }
 */
export function harnessSheets(doc) {
  const sev = (r) => doc.issueIndex.get(doc.rowKey(r));
  const styleOf = (r) => { const i = sev(r); return !i ? 0 : i.severity === 'error' ? STYLE.error : i.severity === 'info' ? 0 : STYLE.warn; };
  const msg = (r) => (sev(r)?.messages || []).join(' | ');
  const tableTitle = new Map(doc.tables.map((t) => [String(t.id), t.title || String(t.id)]));
  const rowCells = rowCellsFn(doc);

  const sheets = [];
  const all = [['Tablo', 'Satır', ...ROW_HEAD, 'Sorun']];
  const allStyles = [0];
  for (const r of doc.rows) {
    all.push([tableTitle.get(String(r.tableId)) || String(r.tableId), num(r.rowIndex), ...rowCells(r), msg(r)]);
    allStyles.push(styleOf(r));
  }
  sheets.push({ name: 'Tüm satırlar', rows: all, rowStyles: allStyles });

  for (const t of doc.tables) {
    const rows = doc.rows.filter((r) => String(r.tableId) === String(t.id));
    if (!rows.length) continue;
    const data = [['Satır', ...ROW_HEAD, 'Sorun']];
    const st = [0];
    for (const r of rows) { data.push([num(r.rowIndex), ...rowCells(r), msg(r)]); st.push(styleOf(r)); }
    sheets.push({ name: t.title || `Tablo ${t.id}`, rows: data, rowStyles: st });
  }

  const ch = [['Önem', 'Kural', 'Mesaj', 'Satırlar']];
  const chStyles = [0];
  for (const i of doc.issues) {
    ch.push([{ error: 'Hata', info: 'Bilgi' }[i.severity] || 'Uyarı', i.rule || '', i.message || '',
      (i.rowRefs || []).map((ref) => `${tableTitle.get(String(ref.tableId)) || ref.tableId}#${ref.rowIndex}`).join(', ')]);
    chStyles.push(i.severity === 'error' ? STYLE.error : i.severity === 'info' ? 0 : STYLE.warn);
  }
  sheets.push({ name: 'Hatalar', rows: ch, rowStyles: chStyles });

  const sum = summaryRows(doc.summary, doc);
  if (sum) sheets.push({ name: 'Konnektörler', rows: sum });
  // e.g. revision compare sheets (diff.js diffSheets) built on the page
  for (const x of doc.extraSheets || []) sheets.push(x);
  return sheets;
}

function num(v) { const n = Number(v); return v !== '' && v != null && Number.isFinite(n) ? n : v; }

// Turns whatever summary() returns into a header + rows table.
const KIND_TR = { connector: 'Konnektör', splice: 'Splice', terminal: 'Terminal', node: 'Nokta', fuse: 'Sigorta kutusu', relay: 'Röle modülü' };
export function summaryRows(summary, extra = null) {
  if (!summary) return null;
  // shape from checks.summary(): { name, kind, pins:[{pin,rowRefs}], pinCount, wireCount, maxPin, missingPins }
  if (Array.isArray(summary) && summary.length && summary[0] && 'name' in summary[0] && Array.isArray(summary[0].pins)) {
    const desc = extra?.descByNode || {};
    const potRow = new Map(extra?.potByRow || []), potAddr = new Map(extra?.potByAddress || []);
    const key = (ref) => `${ref.tableId}\u0001${ref.rowIndex}`;
    const pinPot = (p) => { const ref = (p.rowRefs || [])[0]; return ref ? potRow.get(key(ref)) : null; };
    const potOf = (n) => {
      if (!(n.pins || []).length) { const i = potAddr.get(n.name); return i ? potCell(i) + (i.weak && !i.conflict ? ' (renk)' : '') : ''; }
      return (n.pins || []).map((p) => { const i = pinPot(p); return i ? `${p.pin}: ${potCell(i)}${i.weak && !i.conflict ? ' (renk)' : ''}` : ''; }).filter(Boolean).join(', ');
    };
    return [['Ad', 'Açıklama', 'Tür', 'Voltaj', 'Kablo sayısı', 'Pin sayısı', 'Kullanılan pinler', 'En büyük pin', 'Boş pinler', 'Birden fazla kablolu pinler'],
      ...summary.map((n) => [n.name, desc[n.name] || '', KIND_TR[n.box || n.kind] || n.kind || '', potOf(n), n.wireCount ?? '', n.pinCount ?? (n.pins || []).length,
        (n.pins || []).map((p) => p.pin).join(', '), n.maxPin ?? '', (n.missingPins || []).join(', '),
        (n.pins || []).filter((p) => (p.rowRefs || []).length > 1).map((p) => p.pin).join(', ')])];
  }
  let list = summary;
  if (!Array.isArray(summary)) {
    if (typeof summary !== 'object') return null;
    list = Object.entries(summary).map(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? { connector: k, ...v } : { connector: k, value: v }));
  }
  if (!list.length) return null;
  const keys = [];
  for (const o of list) for (const k of Object.keys(o || {})) if (!keys.includes(k)) keys.push(k);
  const fmt = (v) => (Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? JSON.stringify(x) : x)).join(', ')
    : v && typeof v === 'object' ? JSON.stringify(v) : v);
  return [keys.map(headerLabel), ...list.map((o) => keys.map((k) => fmt(o?.[k])))];
}

const LABELS = { connector: 'Konnektör', pins: 'Pinler', used: 'Kullanılan', usedPins: 'Kullanılan pinler', count: 'Adet',
  maxPin: 'En büyük pin', missing: 'Boş pinler', gaps: 'Boşluklar', kind: 'Tür', wires: 'Kablo sayısı', duplicates: 'Tekrarlanan' };
export function headerLabel(k) { return LABELS[k] || k; }

export function saveBytes(bytes, fileName) {
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function downloadXlsx(sheets, fileName) { saveBytes(buildXlsx(sheets), fileName); }
