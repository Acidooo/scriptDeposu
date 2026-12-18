// Reads a pin list from an Excel (.xlsx) or CSV file and lays its cells out as a drawing (a grid of
// centred texts), so the same table detection, manual column mapping and checks work on it.
// readTableFile(bytes, kind, fileName) -> { drawing, warnings, sheets:[{name, rows, cols}] }

const TEXT_H = 2.5;          // drawing units per cell text height
const ROW_H = TEXT_H * 2;    // row pitch
const CHAR_W = TEXT_H * 0.78;
const MAX_ROWS = 50000;

export async function readTableFile(bytes, kind, fileName = '') {
  const warnings = [];
  const sheets = kind === 'xlsx' ? await readXlsx(bytes, warnings) : [{ name: fileName.replace(/\.[^.]+$/, '') || 'CSV', cells: readCsv(bytes, warnings) }];
  const model = [];
  let xOff = 0;
  const info = [];
  for (const sh of sheets) {
    const rows = sh.cells.slice(0, MAX_ROWS);
    if (sh.cells.length > MAX_ROWS) warnings.push(`${sh.name}: ilk ${MAX_ROWS} satır okundu.`);
    const nCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
    if (!nCols) continue;
    info.push({ name: sh.name, rows: rows.length, cols: nCols });
    const widths = [];
    for (let c = 0; c < nCols; c++) {
      let L = 2;
      for (const r of rows) if (r[c]) L = Math.max(L, Math.min(60, String(r[c]).length));
      widths.push(L * CHAR_W + TEXT_H * 2);
    }
    const W = widths.reduce((a, b) => a + b, 0);
    const layer = sheets.length > 1 ? `Sayfa: ${sh.name}` : 'Tablo';
    // sheet name above the grid
    model.push({ kind: 'text', text: sh.name, x: xOff, y: ROW_H * 1.5, h: TEXT_H * 1.4, rot: 0, halign: 0, valign: 0, layer });
    rows.forEach((r, ri) => {
      let x = xOff;
      const yb = -ri * ROW_H;            // baseline-ish: cell spans (yb - ROW_H*0.3 .. yb + ROW_H*0.7)
      for (let c = 0; c < nCols; c++) {
        const v = r[c] == null ? '' : String(r[c]).replace(/\s+/g, ' ').trim();
        if (v) {
          const cxm = x + widths[c] / 2;
          model.push({ kind: 'text', text: v, x: cxm, y: yb, ax: cxm, ay: yb, h: TEXT_H, rot: 0, halign: 1, valign: 0, layer });
        }
        x += widths[c];
      }
    });
    // grid lines (row lines only every row when small, otherwise just the frame and columns)
    const top = ROW_H * 0.7, bottom = -(rows.length - 1) * ROW_H - ROW_H * 0.3;
    if (rows.length <= 3000) for (let i = 0; i <= rows.length; i++) { const y = top - i * ROW_H; model.push({ kind: 'line', pts: [[xOff, y], [xOff + W, y]], layer }); }
    else model.push({ kind: 'line', pts: [[xOff, top], [xOff + W, top], [xOff + W, bottom], [xOff, bottom]], closed: true, layer });
    let x = xOff;
    for (let c = 0; c <= nCols; c++) { model.push({ kind: 'line', pts: [[x, top], [x, bottom]], layer }); x += widths[c] || 0; }
    xOff += W + 20 * TEXT_H;
  }
  if (!info.length) throw new Error('Dosyada dolu hücre bulunamadı.');
  return { drawing: { model, paper: [], blocks: new Map(), blockByHandle: new Map() }, warnings, sheets: info };
}

// ---------------------------------------------------------------- CSV

export function decodeText(bytes) {
  let s;
  try { s = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch (e) { s = new TextDecoder('windows-1254').decode(bytes); } // Turkish Excel default
  return s.replace(/^\uFEFF/, '');
}

export function readCsv(bytes, warnings = []) {
  const text = typeof bytes === 'string' ? bytes : decodeText(bytes);
  const sample = text.split(/\r?\n/).slice(0, 30).filter((l) => l.trim());
  let best = ',', bestScore = -1;
  for (const d of [';', ',', '\t', '|']) {
    const counts = sample.map((l) => l.split(d).length - 1);
    const max = Math.max(0, ...counts);
    const same = counts.filter((c) => c === max).length;
    const score = max ? same * 10 + max : 0;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === best) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  while (rows.length && rows[rows.length - 1].every((c) => !c.trim())) rows.pop();
  return rows;
}

// ---------------------------------------------------------------- XLSX (minimal reader: values only)

async function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Excel dosyası bozuk (zip sonu bulunamadı).');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = new Map();
  const dec = new TextDecoder();
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nl));
    files.set(name, { method, csize, lho });
    p += 46 + nl + xl + cl;
  }
  return {
    has: (name) => files.has(name),
    async text(name) {
      const f = files.get(name);
      if (!f) return null;
      const lnl = dv.getUint16(f.lho + 26, true), lxl = dv.getUint16(f.lho + 28, true);
      const start = f.lho + 30 + lnl + lxl;
      const raw = bytes.subarray(start, start + f.csize);
      if (f.method === 0) return dec.decode(raw);
      if (f.method !== 8) throw new Error('Excel dosyası desteklenmeyen sıkıştırma kullanıyor.');
      const ds = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(ds).text();
    },
  };
}

const xmlDecode = (s) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (m, e) => (
  e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'amp' ? '&' : e === 'quot' ? '"' : e === 'apos' ? "'"
    : e[1] === 'x' ? String.fromCodePoint(parseInt(e.slice(2), 16)) : String.fromCodePoint(parseInt(e.slice(1), 10))));
const textOf = (xml) => { let s = ''; xml.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, (m, t) => { s += t; return m; }); return xmlDecode(s); };
const attr = (tag, name) => { const m = tag.match(new RegExp('\\s' + name + '="([^"]*)"')); return m ? xmlDecode(m[1]) : null; };

function colIndex(ref) {
  const m = /^([A-Z]+)/.exec(ref || '');
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

async function readXlsx(bytes, warnings) {
  const z = await unzip(bytes);
  const wb = await z.text('xl/workbook.xml');
  if (!wb) throw new Error('Excel dosyasında çalışma kitabı bulunamadı.');
  const rels = (await z.text('xl/_rels/workbook.xml.rels')) || '';
  const relMap = new Map();
  rels.replace(/<Relationship\b[^>]*>/g, (tag) => { relMap.set(attr(tag, 'Id'), attr(tag, 'Target')); return tag; });
  const shared = [];
  const sst = await z.text('xl/sharedStrings.xml');
  if (sst) sst.replace(/<si>([\s\S]*?)<\/si>/g, (m, inner) => { shared.push(textOf(inner)); return m; });
  const sheets = [];
  const list = [];
  wb.replace(/<sheet\b[^>]*>/g, (tag) => { list.push({ name: attr(tag, 'name') || 'Sayfa', rid: attr(tag, 'r:id'), state: attr(tag, 'state') }); return tag; });
  for (const s of list) {
    if (s.state === 'hidden' || s.state === 'veryHidden') continue;
    let target = relMap.get(s.rid) || '';
    target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
    const path = 'xl/' + target;
    const xml = await z.text(path);
    if (!xml) { warnings.push(`${s.name} sayfası okunamadı.`); continue; }
    const cells = [];
    const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
    let rm, autoR = 0;
    while ((rm = rowRe.exec(xml))) {
      const rAttr = attr('<row' + rm[1] + '>', 'r');
      const ri = rAttr ? parseInt(rAttr, 10) - 1 : autoR;
      autoR = ri + 1;
      if (ri >= MAX_ROWS) break;
      const out = [];
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm, autoC = 0;
      while ((cm = cellRe.exec(rm[2]))) {
        const open = '<c' + cm[1] + '>';
        const ref = attr(open, 'r');
        const ci = ref ? colIndex(ref) : autoC;
        autoC = ci + 1;
        const t = attr(open, 't');
        const inner = cm[2] || '';
        const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
        let v = '';
        if (t === 's') v = vm ? (shared[parseInt(vm[1], 10)] ?? '') : '';
        else if (t === 'inlineStr') v = textOf(inner);
        else if (t === 'b') v = vm ? (vm[1] === '1' ? 'DOĞRU' : 'YANLIŞ') : '';
        else if (vm) v = xmlDecode(vm[1]);
        if (t !== 's' && t !== 'inlineStr' && t !== 'str' && /^-?\d+\.\d{6,}$/.test(v)) v = String(+(+v).toPrecision(10));
        if (v !== '' && ci >= 0) out[ci] = v;
      }
      cells[ri] = out;
    }
    for (let i = 0; i < cells.length; i++) if (!cells[i]) cells[i] = [];
    if (cells.some((r) => r.length)) sheets.push({ name: s.name, cells });
  }
  return sheets;
}

/** Cells of an Excel or CSV file without the drawing layout: [{ name, cells: string[][] }] (hidden sheets left out). */
export async function readCells(bytes, kind, fileName = '') {
  const warnings = [];
  return kind === 'xlsx' ? readXlsx(bytes, warnings) : [{ name: fileName.replace(/\.[^.]+$/, '') || 'CSV', cells: readCsv(bytes, warnings) }];
}
