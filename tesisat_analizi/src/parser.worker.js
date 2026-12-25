// Module Web Worker that runs the parser off the main thread.
// Start it with: new Worker(new URL('./parser.worker.js?v=v1.10.10', import.meta.url), { type: 'module' })
// Message shape is documented in CONTRACT.md ("Worker protocol"). Each worker can hold several
// parsed files (docs) so that rebuildTable / tableFromRegion can run later without re-parsing.
//
// Speed:
// - The result goes to the page with the drawing lines as one Float64Array (transferred, not copied) and the
//   view bounds already worked out, so the page does no heavy work when a big file arrives.
// - Parsed results are kept in IndexedDB (in this browser only), keyed by the file's SHA-256 and a hash of the
//   reader's own code, so reopening the same file is near instant and a new reader version reads it again.
import { parseFile, rebuildTable, tableFromRegion, preloadDwgReader } from './parser.js?v=v1.10.10';

const docs = new Map(); // docId -> full result (with hidden _internal), or { lazy, buffer, fileName } after a cache hit

function plain(result) {
  // structured clone drops the hidden _internal field; send only the public fields
  const { flat, cols, bounds } = flatLines(result.lines || [], result.texts || [], result.tables || []);
  return { tables: result.tables, texts: result.texts, lines: [], linesFlat: flat, lineCols: cols, bounds, fills: result.fills, fillCols: result.fillCols, warnings: result.warnings, space: result.space, connectors: result.connectors };
}

// lines [[x0,y0,x1,y1]] -> Float64Array without bad ones, plus the robust view bounds the page used to work
// out itself (outermost 0.5% of points ignored so stray entities don't shrink the view)
export function flatLines(lines, texts, tables) {
  const flat = new Float64Array(lines.length * 4);
  const col = new Int32Array(lines.length);   // drawing colour per line: rgb, or -1 for the default ink
  let n = 0;
  for (const l of lines) {
    if (!Array.isArray(l) || l.length < 4) continue;
    const a = l[0], b = l[1], c = l[2], d = l[3];
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c) || !Number.isFinite(d)) continue;
    col[n >> 2] = Number.isFinite(l[4]) ? l[4] : -1;
    flat[n++] = a; flat[n++] = b; flat[n++] = c; flat[n++] = d;
  }
  const out = n === flat.length ? flat : flat.slice(0, n);
  const cols = n === flat.length ? col : col.slice(0, n >> 2);
  const okTexts = texts.filter((t) => t && Number.isFinite(t.x) && Number.isFinite(t.y));
  const boxes = tables.filter((t) => Array.isArray(t.bbox) && t.bbox.length === 4);
  const m = n / 2 + okTexts.length + boxes.length * 2;
  if (!m) return { flat: out, cols, bounds: null };
  const xs = new Float64Array(m), ys = new Float64Array(m);
  let k = 0;
  for (let i = 0; i < n; i += 4) { xs[k] = out[i]; ys[k++] = out[i + 1]; xs[k] = out[i + 2]; ys[k++] = out[i + 3]; }
  for (const t of okTexts) { xs[k] = t.x; ys[k++] = t.y; }
  for (const t of boxes) {
    const [x0, y0, x1, y1] = t.bbox;
    xs[k] = Math.min(x0, x1); ys[k++] = Math.min(y0, y1); xs[k] = Math.max(x0, x1); ys[k++] = Math.max(y0, y1);
  }
  xs.sort(); ys.sort();
  const cut = m > 400 ? 0.005 : 0;
  const q = (a, p) => a[Math.min(m - 1, Math.max(0, Math.round(p * (m - 1))))];
  return { flat: out, cols, bounds: [q(xs, cut), q(ys, cut), q(xs, 1 - cut), q(ys, 1 - cut)] };
}

// ---------------------------------------------------------------- cache (IndexedDB, this browser only)
const DB_NAME = 'tesisat-analizi-cache';
const MAX_ENTRIES = 12;
const MAX_BYTES = 400 * 1048576;
let versionP = null, dbP = null;

async function sha256(buf) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
}
// the reader's own code: a changed parser or connector matcher must not reuse old results
function readerVersion() {
  versionP ||= (async () => {
    const parts = await Promise.all(['./parser.js?v=v1.10.10', './connectors.js?v=v1.10.10', './aci.js?v=v1.10.10'].map(async (f) => {
      const r = await fetch(new URL(f, import.meta.url), { cache: 'no-cache' });
      if (!r.ok) throw new Error('version');
      return r.text();
    }));
    return (await sha256(new TextEncoder().encode(parts.join('\n')))).slice(0, 16);
  })();
  versionP.catch(() => { versionP = null; });
  return versionP;
}
function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('no indexedDB'));
  dbP ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('parsed')) db.createObjectStore('parsed', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });
  dbP.catch(() => { dbP = null; });
  return dbP;
}
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
const ask = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

async function cacheKey(buffer) {
  const [h, v] = await Promise.all([sha256(buffer), readerVersion()]);
  return h + ':' + v;
}
async function cacheGet(key) {
  const db = await openDb();
  const tx = db.transaction(['parsed', 'meta'], 'readwrite');
  const hit = await ask(tx.objectStore('parsed').get(key));
  if (hit) { const meta = await ask(tx.objectStore('meta').get(key)); if (meta) { meta.at = Date.now(); tx.objectStore('meta').put(meta); } }
  await done(tx);
  return hit ? hit.result : null;
}
async function cachePut(key, fileName, result) {
  const db = await openDb();
  const size = result.linesFlat.byteLength + (result.texts?.length || 0) * 120 + JSON.stringify(result.tables || []).length * 2;
  let tx = db.transaction(['parsed', 'meta'], 'readwrite');
  tx.objectStore('parsed').put({ key, result });
  tx.objectStore('meta').put({ key, fileName, size, at: Date.now() });
  await done(tx);
  // keep only the newest files, under the size limit
  tx = db.transaction(['parsed', 'meta'], 'readwrite');
  const metas = (await ask(tx.objectStore('meta').getAll())).sort((a, b) => b.at - a.at);
  let total = 0;
  metas.forEach((m, i) => {
    total += m.size || 0;
    if (i >= MAX_ENTRIES || total > MAX_BYTES) { tx.objectStore('meta').delete(m.key); tx.objectStore('parsed').delete(m.key); }
  });
  await done(tx);
}
async function cacheClear() {
  const db = await openDb();
  const tx = db.transaction(['parsed', 'meta'], 'readwrite');
  tx.objectStore('parsed').clear(); tx.objectStore('meta').clear();
  await done(tx);
}

async function docFor(docId) {
  const d = docs.get(docId);
  if (!d) throw new Error('Dosya bellekte yok, yeniden yükleyin.');
  if (!d.lazy) return d;
  // opened from the cache: read the file now, the first time a table is read again with other columns
  const result = await parseFile(d.buffer, d.fileName);
  docs.set(docId, result);
  return result;
}

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  const { id, type } = msg;
  const reply = (body, transfer = []) => self.postMessage({ id, ...body }, transfer);
  try {
    if (type === 'warm') {
      await preloadDwgReader();
      readerVersion().catch(() => {});
      reply({ type: 'warmed' });
    } else if (type === 'parse') {
      const t0 = performance.now();
      let key = null;
      if (msg.useCache !== false) {
        try { key = await cacheKey(msg.buffer); } catch (e) { key = null; }
        let hit = null;
        if (key) { try { hit = await cacheGet(key); } catch (e) { hit = null; } }
        if (hit && hit.linesFlat instanceof Float64Array) {
          docs.set(msg.docId, { lazy: true, buffer: msg.buffer, fileName: msg.fileName || '' });
          reply({ type: 'result', docId: msg.docId, result: hit, fromCache: true, ms: Math.round(performance.now() - t0) }, [hit.linesFlat.buffer]);
          return;
        }
      }
      const result = await parseFile(msg.buffer, msg.fileName || '', {
        onProgress: (message) => reply({ type: 'progress', message }),
      });
      docs.set(msg.docId, result);
      const out = plain(result);
      // answer first, store afterwards; the stored copy keeps its own line buffer
      const store = key ? { ...out, linesFlat: out.linesFlat.slice() } : null;
      reply({ type: 'result', docId: msg.docId, result: out, ms: Math.round(performance.now() - t0) }, [out.linesFlat.buffer]);
      if (store) cachePut(key, msg.fileName || '', store).catch(() => { /* full or private mode: skip */ });
    } else if (type === 'rebuild') {
      const result = await docFor(msg.docId);
      const table = rebuildTable(result, msg.tableId, msg.columns);
      reply({ type: 'table', docId: msg.docId, table, connectors: result.connectors });
    } else if (type === 'region') {
      const result = await docFor(msg.docId);
      const table = tableFromRegion(result, msg.bbox, msg.columns, msg.title);
      reply({ type: 'table', docId: msg.docId, table, connectors: result.connectors });
    } else if (type === 'release') {
      docs.delete(msg.docId);
      reply({ type: 'released', docId: msg.docId });
    } else if (type === 'clearCache') {
      await cacheClear();
      reply({ type: 'cleared' });
    } else {
      throw new Error('Bilinmeyen istek: ' + type);
    }
  } catch (e) {
    reply({ type: 'error', docId: msg.docId, message: (e && e.message) || String(e) });
  }
};
