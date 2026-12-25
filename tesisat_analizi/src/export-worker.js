// Builds the .xlsx file off the page's main thread.
import { harnessSheets, buildXlsx } from './export.js?v=v1.10.12';

self.onmessage = (e) => {
  try {
    const d = e.data;
    d.issueIndex = new Map(d.issueIndex);
    d.rowKey = (r) => `${r.tableId}\u0001${r.rowIndex}`;
    const bytes = buildXlsx(harnessSheets(d));
    self.postMessage({ ok: true, bytes }, [bytes.buffer]);
  } catch (err) {
    self.postMessage({ ok: false, error: String(err?.message || err) });
  }
};
