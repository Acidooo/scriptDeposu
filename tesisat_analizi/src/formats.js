// Decides what a dropped file is by its content (not only its name) and rejects what the tool can't read.
// sniff(bytes, fileName) -> { kind:'dwg'|'dxf'|'pdf'|'xlsx'|'csv', label, version?, binary? }  or throws Error (Turkish message).

export const ACCEPT = '.dwg,.dxf,.pdf,.xlsx,.csv,.tsv,.txt';
export const ACCEPT_TEXT = 'DWG (R13–R2018), DXF, vektör PDF, Excel (.xlsx) veya CSV pin listesi';

// DWG version strings → DWG release names. LibreDWG reads R13 (AC1012) to R2018 (AC1032).
const DWG_VERSIONS = {
  'AC1.50': 'R2.05', 'AC2.10': 'R2.10', AC1001: 'R2.22', AC1002: 'R2.5', AC1003: 'R2.6', AC1004: 'R9',
  AC1006: 'R10', AC1009: 'R11/R12',
  AC1012: 'R13', AC1014: 'R14', AC1015: 'R2000', AC1018: 'R2004', AC1021: 'R2007',
  AC1024: 'R2010', AC1027: 'R2013', AC1032: 'R2018',
};
export const DWG_SUPPORTED = ['AC1012', 'AC1014', 'AC1015', 'AC1018', 'AC1021', 'AC1024', 'AC1027', 'AC1032'];
const SAVE_AS = 'CAD programında "Farklı Kaydet" ile R2000–R2018 DWG (en güvenlisi R2000) olarak kaydedip tekrar deneyin.';

function ascii(bytes, n, from = 0) {
  let s = '';
  for (let i = from; i < Math.min(bytes.length, from + n); i++) s += String.fromCharCode(bytes[i]);
  return s;
}

export function dwgVersionName(code) { return DWG_VERSIONS[code] || code; }

export function sniff(bytes, fileName = '') {
  const name = String(fileName);
  const ext = (name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
  if (!bytes || !bytes.length) throw new Error('Dosya boş.');
  const head = ascii(bytes, 2048);

  // DWG: starts with the version string
  if (/^AC(1\.50|2\.10|10\d\d)/.test(head)) {
    const code = head.slice(0, 6);
    const rel = dwgVersionName(code);
    if (DWG_SUPPORTED.includes(code)) return { kind: 'dwg', label: `DWG ${rel}`, version: code };
    if (/^AC10\d\d$/.test(code) && code > 'AC1032') throw new Error(`Bu DWG sürümü (${code}) okuyucunun tanıdığından daha yeni. ${SAVE_AS}`);
    throw new Error(`Bu DWG sürümü (${rel}) desteklenmiyor. ${SAVE_AS}`);
  }
  if (ext === 'dwg') throw new Error('Dosya .dwg uzantılı ama içeriği DWG değil (bozuk olabilir). ' + SAVE_AS);

  // DXF
  if (head.slice(0, 30).includes('Binary DXF\r\n')) return { kind: 'dxf', label: 'İkili DXF', binary: true };
  const t = head.replace(/^\uFEFF|^\xEF\xBB\xBF/, '');
  if (/^\s*(0\s*\r?\n\s*SECTION|999\s*\r?\n)/.test(t)) return { kind: 'dxf', label: 'DXF' };
  if (ext === 'dxf') throw new Error('Dosya .dxf uzantılı ama içeriği DXF değil (bozuk olabilir).');

  // PDF (the header may follow a little junk)
  if (head.slice(0, 1024).includes('%PDF-')) return { kind: 'pdf', label: 'PDF' };
  if (ext === 'pdf') throw new Error('Dosya .pdf uzantılı ama içeriği PDF değil (bozuk olabilir).');

  // Office files
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const inner = ascii(bytes, Math.min(bytes.length, 200000));
    if (inner.includes('xl/workbook.xml') || inner.includes('xl/worksheets/')) return { kind: 'xlsx', label: 'Excel' };
    if (inner.includes('word/document.xml')) throw new Error('Word dosyaları desteklenmiyor. Pin listesini Excel (.xlsx) veya CSV olarak kaydedin.');
    throw new Error('Bu bir ZIP arşivi. İçindeki DWG/DXF/PDF dosyalarını çıkarıp onları sürükleyin.');
  }
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new Error('Eski Excel (.xls) biçimi desteklenmiyor. Excel\'de "Farklı Kaydet" ile .xlsx olarak kaydedin.');
  }

  // Pictures and other binary files
  if (/^\x89PNG|^\xFF\xD8\xFF|^GIF8|^RIFF....WEBP|^II\*\0|^MM\0\*|^BM/.test(head)) {
    throw new Error('Bu bir resim dosyası. Resimden pin listesi okunamaz; DWG, DXF veya vektör PDF kullanın.');
  }

  // CSV / TSV / TXT pin list
  if (['csv', 'tsv', 'txt'].includes(ext)) {
    if (!looksLikeText(bytes)) throw new Error('Dosya metin (CSV) gibi görünmüyor.');
    return { kind: 'csv', label: 'CSV' };
  }
  throw new Error(`Desteklenmeyen dosya: ${name || 'adsız'}. Açılabilenler: ${ACCEPT_TEXT}.`);
}

function looksLikeText(bytes) {
  const n = Math.min(bytes.length, 4096);
  let bad = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i];
    if (b === 0) return false;
    if (b < 9 || (b > 13 && b < 32)) bad++;
  }
  return bad < n * 0.01;
}
