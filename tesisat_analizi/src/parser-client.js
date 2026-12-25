// Main-thread front end for parser.worker.js. Drop-in for parser.js:
//   import * as parser from './parser-client.js?v=v1.10.15';
//   const result = await parser.parseFile(buf, name, { onProgress });   // runs in a worker
//   await parser.rebuildTable(result, 'T1', columns);                     // async here
//   await parser.tableFromRegion(result, bbox, columns, title);
//   parser.releaseFile(result);                                           // frees worker memory
// Several parseFile calls run in parallel, one file per worker, up to poolSize() workers
// (navigator.hardwareConcurrency - 1, at most 6). Extra files wait in a queue.
// The ArrayBuffer is transferred to the worker, so the caller's buffer becomes empty
// (pass buf.slice(0) if you still need it). No SharedArrayBuffer, so no COOP/COEP headers needed.
// If module workers are unavailable (old browser, file://), it falls back to parser.js on the main thread.

export const COLUMN_KEYS = ['from', 'to', 'color', 'size', 'type', 'code'];

const WORKER_URL = new URL('./parser.worker.js?v=v1.10.15', import.meta.url);
const MAX_WORKERS = 6;

export function poolSize() {
  const nav = globalThis.navigator || {};
  const cores = nav.hardwareConcurrency || 2;
  let n = Math.max(1, Math.min(MAX_WORKERS, cores - 1));
  // each worker holding the DWG reader can use a few hundred MB, so low-memory PCs get fewer workers
  const mem = nav.deviceMemory; // Chrome only, in GB (0.25…8); undefined elsewhere
  if (mem && mem <= 2) n = 1; else if (mem && mem <= 4) n = Math.min(n, 2);
  return n;
}

/**
 * Starts one worker and loads the DWG reader in it, so the first DWG opens faster.
 * Called automatically when this module is imported in a page; safe to call again.
 */
let warmed = null;
export function warmUp() {
  if (warmed || !canUseWorkers()) return warmed || Promise.resolve(false);
  const slot = workers.find(s => !s.busy) || spawn();
  slot.busy = true;
  warmed = call(slot, { type: 'warm' })
    .then(() => { slot.started = true; return true; }, () => false)
    .finally(() => { slot.busy = false; pump(); });
  return warmed;
}

let seq = 0;
const workers = [];          // { w, busy, docs:Set, pending:Map }
const queue = [];            // parse jobs waiting for a free worker
let fallback = null;         // parser.js module when workers can't be used
let workerBroken = false;

function canUseWorkers() {
  return !workerBroken && typeof Worker !== 'undefined' && globalThis.location && location.protocol !== 'file:';
}

async function mainThreadParser() {
  if (!fallback) fallback = await import('./parser.js?v=v1.10.15');
  return fallback;
}

function spawn() {
  const w = new Worker(WORKER_URL, { type: 'module', name: 'harness-parser-' + workers.length });
  const slot = { w, busy: false, docs: new Set(), pending: new Map() };
  w.onmessage = (ev) => {
    const m = ev.data; const p = slot.pending.get(m.id);
    if (!p) return;
    if (m.type === 'progress') { p.onProgress && p.onProgress(m.message); return; }
    slot.pending.delete(m.id);
    if (m.type === 'error') p.reject(new Error(m.message)); else p.resolve(m);
  };
  w.onerror = (ev) => {
    // worker failed to load (e.g. module workers blocked): fail its jobs, mark workers unusable
    ev.preventDefault && ev.preventDefault();
    workerBroken = workerBroken || !slot.started;
    for (const p of slot.pending.values()) p.reject(Object.assign(new Error('Worker hatası: ' + (ev.message || 'yüklenemedi')), { workerLoad: !slot.started }));
    slot.pending.clear();
    w.terminate();
    workers.splice(workers.indexOf(slot), 1);
    pump();
  };
  workers.push(slot);
  return slot;
}

function call(slot, body, transfer = [], onProgress) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    slot.pending.set(id, { resolve, reject, onProgress });
    slot.w.postMessage({ id, ...body }, transfer);
  });
}

function pump() {
  while (queue.length) {
    let slot = workers.find(s => !s.busy);
    if (!slot && workers.length < poolSize()) slot = spawn();
    if (!slot) return;
    const job = queue.shift();
    slot.busy = true;
    call(slot, { type: 'parse', docId: job.docId, fileName: job.fileName, buffer: job.buffer }, [job.buffer], job.onProgress)
      .then(m => { slot.started = true; slot.docs.add(job.docId); job.resolve({ m, slot }); },
        e => job.reject(e))
      .finally(() => { slot.busy = false; pump(); });
  }
}

function attach(result, docId, slot) {
  Object.defineProperty(result, '_internal', { value: { docId, slot, remote: true }, enumerable: false, configurable: true });
  return result;
}

/**
 * Same contract as parser.js parseFile, but runs in a worker.
 * @param {ArrayBuffer|Uint8Array} data
 * @param {string} fileName
 * @param {{onProgress?:(msg:string)=>void}} [options]
 */
export async function parseFile(data, fileName = '', options = {}) {
  let buffer = data instanceof ArrayBuffer ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  if (canUseWorkers()) {
    const keep = buffer.slice(0); // kept only until the worker answers, for the fallback path
    const docId = 'd' + (++seq);
    try {
      const { m, slot } = await new Promise((resolve, reject) => {
        queue.push({ docId, fileName, buffer, onProgress: options.onProgress, resolve, reject });
        pump();
      });
      const result = attach(m.result, docId, slot);
      result.parseMs = m.ms;
      if (m.fromCache) result.fromCache = true;
      return result;
    } catch (e) {
      if (!e.workerLoad) throw e;
      console.warn('Worker kullanılamadı, ana iş parçacığında çalışılıyor:', e.message);
      buffer = keep;
    }
  }
  const p = await mainThreadParser();
  return p.parseFile(buffer, fileName, options);
}

/** Parses several files at once; resolves to [{fileName, result} | {fileName, error}] in input order. */
export function parseFiles(files, { onProgress } = {}) {
  return Promise.all(files.map(f => parseFile(f.buffer, f.fileName, { onProgress: m => onProgress && onProgress(f.fileName, m) })
    .then(result => ({ fileName: f.fileName, result }), error => ({ fileName: f.fileName, error }))));
}

function remote(result) {
  const i = result && result._internal;
  return i && i.remote ? i : null;
}

/** Same as parser.js rebuildTable, async. Replaces the table in result.tables. */
export async function rebuildTable(result, tableId, columns) {
  const r = remote(result);
  if (!r) return (await mainThreadParser()).rebuildTable(result, tableId, columns);
  const m = await call(r.slot, { type: 'rebuild', docId: r.docId, tableId, columns: columns.map(c => ({ key: c.key, header: c.header, x: c.x })) });
  const idx = result.tables.findIndex(t => t.id === tableId);
  if (idx >= 0) result.tables[idx] = m.table;
  if (m.connectors) result.connectors = m.connectors;
  return m.table;
}

/** Same as parser.js tableFromRegion, async. Appends the table to result.tables. */
export async function tableFromRegion(result, bbox, columns, title) {
  const r = remote(result);
  if (!r) return (await mainThreadParser()).tableFromRegion(result, bbox, columns, title);
  const m = await call(r.slot, { type: 'region', docId: r.docId, bbox, columns: columns.map(c => ({ key: c.key, header: c.header, x: c.x })), title });
  result.tables.push(m.table);
  if (m.connectors) result.connectors = m.connectors;
  return m.table;
}

/** Empties the browser cache of parsed files (IndexedDB, see parser.worker.js). */
export async function clearCache() {
  if (canUseWorkers()) {
    const slot = workers.find(s => !s.busy) || spawn();
    try { await call(slot, { type: 'clearCache' }); return true; } catch (e) { /* fall through */ }
  }
  if (globalThis.indexedDB) await new Promise((res) => { const r = indexedDB.deleteDatabase('tesisat-analizi-cache'); r.onsuccess = r.onerror = r.onblocked = () => res(); });
  return true;
}

/** Frees the worker memory held for this file (call when the user closes it). */
export async function releaseFile(result) {
  const r = remote(result);
  if (!r || !workers.includes(r.slot)) return;
  await call(r.slot, { type: 'release', docId: r.docId });
  r.slot.docs.delete(r.docId);
}

// warm one worker when the page is idle
if (globalThis.document) {
  const go = () => { try { warmUp(); } catch (e) { /* workers unavailable: parse falls back */ } };
  if (globalThis.requestIdleCallback) requestIdleCallback(go, { timeout: 2000 }); else setTimeout(go, 500);
}
