// Module Web Worker that runs the parser off the main thread.
// Start it with: new Worker(new URL('./parser.worker.js', import.meta.url), { type: 'module' })
// Message shape is documented in CONTRACT.md ("Worker protocol"). Each worker can hold several
// parsed files (docs) so that rebuildTable / tableFromRegion can run later without re-parsing.
import { parseFile, rebuildTable, tableFromRegion, preloadDwgReader } from './parser.js';

const docs = new Map(); // docId -> full result (with hidden _internal)

function plain(result) {
  // structured clone drops the hidden _internal field; send only the public fields
  return { tables: result.tables, texts: result.texts, lines: result.lines, fills: result.fills, warnings: result.warnings, space: result.space, connectors: result.connectors };
}

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  const { id, type } = msg;
  const reply = (body) => self.postMessage({ id, ...body });
  try {
    if (type === 'warm') {
      await preloadDwgReader();
      reply({ type: 'warmed' });
    } else if (type === 'parse') {
      const t0 = performance.now();
      const result = await parseFile(msg.buffer, msg.fileName || '', {
        onProgress: (message) => reply({ type: 'progress', message }),
      });
      docs.set(msg.docId, result);
      reply({ type: 'result', docId: msg.docId, result: plain(result), ms: Math.round(performance.now() - t0) });
    } else if (type === 'rebuild') {
      const result = docs.get(msg.docId);
      if (!result) throw new Error('Dosya bellekte yok, yeniden yükleyin.');
      const table = rebuildTable(result, msg.tableId, msg.columns);
      reply({ type: 'table', docId: msg.docId, table, connectors: result.connectors });
    } else if (type === 'region') {
      const result = docs.get(msg.docId);
      if (!result) throw new Error('Dosya bellekte yok, yeniden yükleyin.');
      const table = tableFromRegion(result, msg.bbox, msg.columns, msg.title);
      reply({ type: 'table', docId: msg.docId, table, connectors: result.connectors });
    } else if (type === 'release') {
      docs.delete(msg.docId);
      reply({ type: 'released', docId: msg.docId });
    } else {
      throw new Error('Bilinmeyen istek: ' + type);
    }
  } catch (e) {
    reply({ type: 'error', docId: msg.docId, message: (e && e.message) || String(e) });
  }
};
