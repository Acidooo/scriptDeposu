// Wire size -> largest fuse for FLRY-B wires (all wires in these harnesses are FLRY-B).
// FLRY-B makers' datasheets (Prysmian, Letronic, BQ Cable, UE Cable) give no current rating:
// it depends on bundle size and ambient temperature. So the defaults below are a general guide
// and the user can replace them with their own or their supplier's values (kept in this browser).
export const FLRYB_DEFAULT = [
  { mm: 0.35, a: 5 }, { mm: 0.5, a: 7.5 }, { mm: 0.75, a: 10 }, { mm: 1, a: 15 }, { mm: 1.5, a: 20 },
  { mm: 2.5, a: 25 }, { mm: 3, a: 30 }, { mm: 4, a: 30 }, { mm: 6, a: 40 }, { mm: 10, a: 60 },
  { mm: 16, a: 80 }, { mm: 25, a: 100 },
];
export const FLRYB_NOTE = 'FLRY-B (ISO 6722, PVC, -40…+105 °C). Üretici veri sayfaları kesit başına akım vermiyor; akım demetteki kablo sayısına ve ortam sıcaklığına bağlı. Varsayılan değerler genel bir kılavuzdur; bunları firmanızın ya da tedarikçinizin değerleriyle değiştirin.';
export const FLRYB_REF = { text: '1,5 mm² tek kablo, açık havada, 30 °C: yaklaşık 22 A (UE Cable, IEC 60364-5-52 kılavuzu)', url: 'https://uecable.com/products/automotive-cables/iso-6722-flry-b-thin-wall-pvc-automotive-wire/flry-b-1-5-mm2/' };
const KEY = 'tesisat.flryb.v1';
const store = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };
const clean = (t) => (Array.isArray(t) ? t : [])
  .map((r) => ({ mm: Number(r?.mm), a: Number(r?.a) }))
  .filter((r) => r.mm > 0 && r.a > 0)
  .sort((x, y) => x.mm - y.mm);
export function loadAmpTable() {
  try { const t = clean(JSON.parse(store()?.getItem(KEY) || 'null')); return t.length ? t : FLRYB_DEFAULT.map((r) => ({ ...r })); } catch (e) { return FLRYB_DEFAULT.map((r) => ({ ...r })); }
}
export function saveAmpTable(t) {
  try { if (t == null) store()?.removeItem(KEY); else store()?.setItem(KEY, JSON.stringify(clean(t))); } catch (e) { /* ignore */ }
}
export const isCustomAmpTable = () => { try { return !!store()?.getItem(KEY); } catch (e) { return false; } };
// largest fuse for the biggest listed size not above `size`; null when below the table
export function maxFuseFor(size, table = FLRYB_DEFAULT) {
  if (!(size > 0)) return null;
  let best = null;
  for (const r of clean(table)) if (size + 1e-9 >= r.mm) best = r.a;
  return best;
}
