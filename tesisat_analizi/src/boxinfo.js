// What the user enters for fuse boxes and relay modules, kept in this browser (like typed pinouts):
// per fuse   "C/FA/3" -> { device: 'Çalışma lambası', amp: 15 }
// per relay  "C/RA/1" -> { diode: 'yes' | 'no' }   (missing = not known)
const KEY = 'tesisat.boxinfo.v1';
const store = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };
export const boxKey = (id) => String(id || '').replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
export function loadBoxInfo() {
  try { return JSON.parse(store()?.getItem(KEY) || '{}') || {}; } catch (e) { return {}; }
}
export function setBoxInfo(id, patch) {
  const all = loadBoxInfo(), k = boxKey(id);
  const next = { ...(all[k] || {}), ...patch };
  for (const f of Object.keys(next)) if (next[f] === '' || next[f] == null) delete next[f];
  if (Object.keys(next).length) all[k] = next; else delete all[k];
  try { store()?.setItem(KEY, JSON.stringify(all)); } catch (e) { /* storage full or blocked */ }
  return all;
}
