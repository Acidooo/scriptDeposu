// Harness drawing parser: reads DWG (via LibreDWG WebAssembly) or DXF (own reader),
// finds wire list ("pin list") tables by their header words and returns rows.
// Runs in the browser and in Node (ES module, no build step). See CONTRACT.md.

import { findConnectors } from './connectors.js?v=v1.10.11';

import { codeRgb } from './aci.js?v=v1.10.11';
const LIBREDWG_URL = new URL('../vendor/libredwg/dist/libredwg-web.js?v=v1.10.11', import.meta.url).href;

// ---------------------------------------------------------------- public API

export const COLUMN_KEYS = ['from', 'to', 'color', 'size', 'type', 'code'];

/**
 * @param {ArrayBuffer|Uint8Array} arrayBuffer file content
 * @param {string} fileName used to pick DWG or DXF
 * @param {{onProgress?:(msg:string)=>void}} [options]
 */
export async function parseFile(arrayBuffer, fileName = '', options = {}) {
  const progress = options.onProgress || (() => {});
  const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  const warnings = [];
  const kind = detectKind(bytes, fileName);
  let drawing;
  if (kind === 'dwg') {
    progress('DWG okunuyor…');
    drawing = await readDwg(bytes, warnings);
  } else if (kind === 'dxf') {
    progress('DXF okunuyor…');
    try {
      drawing = readDxf(bytes, warnings);
    } catch (e) {
      warnings.push('DXF okuyucu hata verdi, LibreDWG ile deneniyor: ' + e.message);
      drawing = await readDxfWithLibreDwg(bytes, warnings);
    }
  } else {
    throw new Error('Desteklenmeyen dosya türü. DWG veya DXF bekleniyor.');
  }
  progress('Tablolar aranıyor…');
  return analyzeDrawing(drawing, warnings);
}

/** Builds the result from an already-normalized drawing (used by tests too). */
export function analyzeDrawing(drawing, warnings = []) {
  let flat = flatten(drawing, drawing.model, warnings);
  let tables = findTables(flat.texts, warnings);
  let space = 'model';
  if (!tables.length && drawing.paper && drawing.paper.length) {
    const flatP = flatten(drawing, drawing.paper, warnings);
    const tablesP = findTables(flatP.texts, warnings);
    if (tablesP.length) { flat = flatP; tables = tablesP; space = 'paper'; }
  }
  if (!tables.length) warnings.push('Başlık satırı bulunan kablo listesi tablosu bulunamadı.');
  const blockTables = findAttributeTables(flat.inserts, tables.length);
  tables.push(...blockTables);
  const result = {
    tables: tables.map(publicTable),
    texts: flat.texts.map(t => ({ text: t.text, x: t.cx, y: t.cy, h: t.h, layer: t.layer, rot: t.rot, w: t.w, c: t.c ?? -1 })),
    lines: flat.lines,
    fills: flat.fills || [],
    fillCols: flat.fillCols || [],
    warnings,
    space,
    connectors: {},
  };
  try { result.connectors = findConnectors(flat.texts, tables, flat.inserts, warnings); }
  catch (e) { warnings.push('Konnektör açıklamaları okunamadı: ' + e.message); }
  Object.defineProperty(result, '_internal', { value: { texts: flat.texts, tables, inserts: flat.inserts }, enumerable: false });
  return result;
}

/**
 * Re-reads one table with user-chosen columns.
 * columns: [{key, x}] where key is one of COLUMN_KEYS (or 'ignore'), x in drawing units.
 * Returns the new table and replaces it in result.tables.
 */
export function rebuildTable(result, tableId, columns) {
  const internal = result._internal;
  const idx = result.tables.findIndex(t => t.id === tableId);
  if (!internal || idx < 0) throw new Error('Tablo bulunamadı: ' + tableId);
  const old = internal.tables.find(t => t.id === tableId);
  if (old.fromBlocks) throw new Error('Bu tablo blok özniteliklerinden okundu; sütunları çizimdeki etiketlerden geliyor, elle değiştirilemez.');
  const cols = columns.filter(c => c.key)
    .map(c => ({ key: c.key, header: c.header || c.key, x: +c.x }))
    .sort((a, b) => a.x - b.x);
  const t = buildTable(internal.texts, { id: tableId, title: old.title, columns: cols, headerBottom: old.headerBottom, headerTop: old.headerTop, h: old.h, manual: true }, internal.tables.filter(o => o !== old && o.hd).map(o => o.hd));
  if (!t) throw new Error('Bu sütunlarla satır bulunamadı.');
  t.confidence = 1;
  internal.tables[internal.tables.indexOf(old)] = t;
  result.tables[idx] = publicTable(t);
  refreshConnectors(result);
  return result.tables[idx];
}

/**
 * Builds a table from a user-drawn region. bbox [x0,y0,x1,y1] covers the data rows (header may be outside).
 * columns: [{key, x}]
 */
export function tableFromRegion(result, bbox, columns, title = 'Elle seçilen tablo') {
  const internal = result._internal;
  if (!internal) throw new Error('Sonuç nesnesi eksik.');
  const [x0, y0, x1, y1] = [Math.min(bbox[0], bbox[2]), Math.min(bbox[1], bbox[3]), Math.max(bbox[0], bbox[2]), Math.max(bbox[1], bbox[3])];
  const inside = internal.texts.filter(t => t.cx >= x0 && t.cx <= x1 && t.cy >= y0 && t.cy <= y1);
  const cols = columns.filter(c => c.key).map(c => ({ key: c.key, header: c.header || c.key, x: +c.x })).sort((a, b) => a.x - b.x);
  const id = 'T' + (result.tables.length + 1) + 'm';
  const h = median(inside.map(t => t.h)) || 1;
  const t = buildTable(inside, { id, title, columns: cols, headerBottom: y1 + 1e-6, headerTop: y1, h, manual: true, left: x0, right: x1, bottomLimit: y0 }, []);
  if (!t) throw new Error('Seçilen bölgede satır bulunamadı.');
  t.confidence = 1;
  internal.tables.push(t);
  const pub = publicTable(t);
  result.tables.push(pub);
  refreshConnectors(result);
  return pub;
}

function refreshConnectors(result) {
  const i = result._internal;
  try { result.connectors = findConnectors(i.texts, i.tables, i.inserts || [], []); } catch (e) { /* keep the old map */ }
}

// ---------------------------------------------------------------- file kind

function detectKind(bytes, name) {
  const head = String.fromCharCode(...bytes.slice(0, 6));
  if (/^AC10\d\d/.test(head)) return 'dwg';
  if (/\.dwg$/i.test(name)) return 'dwg';
  if (/\.dxf$/i.test(name)) return 'dxf';
  const start = new TextDecoder('latin1').decode(bytes.slice(0, 64));
  if (/^\s*0\s*\r?\n\s*SECTION/.test(start) || start.includes('Binary DXF\r\n')) return 'dxf';
  return 'unknown';
}

// ---------------------------------------------------------------- normalized drawing
// drawing = { model: Entity[], paper: Entity[], blocks: Map<name,{base:{x,y}, entities}>, blockByHandle: Map }
// Entity kinds:
//  {kind:'text', text, x, y, h, rot, wf, halign, valign, ax, ay, layer, invisible}
//  {kind:'mtext', text, x, y, h, rot, attach, width, layer}
//  {kind:'line', pts:[[x,y],...], closed, layer}
//  {kind:'insert', name, x, y, sx, sy, rot, cols, rows, colSp, rowSp, attribs:[text...], layer}
//  {kind:'table', block, x, y, rowHeights, colWidths, cells:[{text,h}], layer}

// ---------------------------------------------------------------- DWG via LibreDWG

let libPromise = null;

// Entity types the parser uses (LibreDWG fixed type numbers). Everything else (hatches, dimensions,
// solids, images, splines…) is skipped before LibreDWG converts it to JS, which saves time and memory.
const NEEDED_TYPES = new Set([1 /* TEXT */, 2 /* ATTRIB */, 6 /* SEQEND */, 7 /* INSERT */, 8 /* MINSERT */,
  10 /* VERTEX_2D */, 11 /* VERTEX_3D */, 15 /* POLYLINE_2D */, 16 /* POLYLINE_3D */, 19 /* LINE */,
  17 /* ARC */, 18 /* CIRCLE */, 35 /* ELLIPSE */, 31 /* SOLID */, 36 /* SPLINE */, 78 /* HATCH */,
  44 /* MTEXT */, 77 /* LWPOLYLINE */, 722 /* TABLE */]);
function keepOnlyNeededEntities(lib) {
  const orig = lib.dwg_object_to_entity && lib.dwg_object_to_entity.bind(lib);
  if (!orig || typeof lib.dwg_object_get_fixedtype !== 'function') return;
  lib.dwg_object_to_entity = (ptr) => (NEEDED_TYPES.has(lib.dwg_object_get_fixedtype(ptr)) ? orig(ptr) : 0);
}

/** Loads and compiles the DWG reader ahead of time (call early, e.g. in a worker on page load). */
export async function preloadDwgReader() { await getLibreDwg(); }
async function getLibreDwg() {
  if (!libPromise) {
    libPromise = (async () => {
      const mod = await import(LIBREDWG_URL);
      const lib = await mod.LibreDwg.create();
      keepOnlyNeededEntities(lib);
      return { mod, lib };
    })();
    libPromise.catch(() => { libPromise = null; });
  }
  return libPromise;
}

// LibreDWG reports problems only as a bit mask written to console.warn ("Open dwg file with error code: N").
// Catch that line while reading: non-critical bits (below 128) go to the console as info, critical ones become a
// Turkish warning on the page.
const DWG_ERR_BITS = [
  [1, 'CRC uyuşmazlığı'], [2, 'henüz desteklenmeyen bölüm'], [4, 'tanınmayan nesne sınıfı'], [8, 'geçersiz nesne türü'],
  [16, 'geçersiz tutamaç'], [32, 'geçersiz ek veri (EED)'], [64, 'sınır dışı değer'], [128, 'sınıf tablosu yok'],
  [256, 'bölüm bulunamadı'], [512, 'sayfa bulunamadı'], [1024, 'okuyucu iç hatası'], [2048, 'geçersiz DWG'],
  [4096, 'dosya okuma hatası'], [8192, 'bellek yetmedi'],
];
export function explainDwgError(code) {
  const parts = DWG_ERR_BITS.filter(([b]) => code & b).map(([, t]) => t);
  const critical = code >= 128;
  const text = critical
    ? `Dosya okunurken ciddi bir sorun bildirildi (kod ${code}: ${parts.join(', ')}). Çizim eksik ya da hatalı okunmuş olabilir; dosyayı CAD programında açıp yeniden kaydetmeyi deneyin.`
    : `DWG okuyucu bilgisi: kod ${code} (${parts.join(', ')}). Kritik değil, bazı özel nesneler atlandı; dosya normal okundu.`;
  return { code, critical, parts, text };
}
function readWithCode(lib, bytes, type, warnings) {
  let code = 0;
  const orig = console.warn;
  console.warn = (...a) => { if (typeof a[0] === 'string' && /error code/i.test(a[0]) && typeof a[1] === 'number') code = a[1]; else orig.apply(console, a); };
  let data;
  try { data = lib.dwg_read_data(bytes, type); } finally { console.warn = orig; }
  if (code) { const e = explainDwgError(code); if (e.critical) warnings.push(e.text); else console.info(e.text); }
  return data;
}

async function readDwg(bytes, warnings) {
  const { mod, lib } = await getLibreDwg();
  const ver = String.fromCharCode(...bytes.slice(0, 6));
  const supported = ['AC1012', 'AC1014', 'AC1015', 'AC1018', 'AC1021', 'AC1024', 'AC1027', 'AC1032'];
  if (!supported.includes(ver)) warnings.push(`DWG sürümü ${ver} beklenmeyen bir sürüm, okuma eksik olabilir.`);
  const data = readWithCode(lib, bytes, mod.Dwg_File_Type.DWG, warnings);
  if (!data) throw new Error('DWG dosyası açılamadı.');
  let db;
  try { db = lib.convert(data); } finally { try { lib.dwg_free(data); } catch (e) { /* ignore */ } }
  return fromLibreDb(db, warnings);
}

async function readDxfWithLibreDwg(bytes, warnings) {
  const { mod, lib } = await getLibreDwg();
  const data = readWithCode(lib, bytes, mod.Dwg_File_Type.DXF, warnings);
  if (!data) throw new Error('DXF dosyası açılamadı.');
  let db;
  try { db = lib.convert(data); } finally { try { lib.dwg_free(data); } catch (e) { /* ignore */ } }
  return fromLibreDb(db, warnings);
}

/** exported for tests */
export function fromLibreDb(db, warnings = []) {
  const blocks = new Map();
  const blockByHandle = new Map();
  let model = [], paper = [];
  for (const br of db.tables.BLOCK_RECORD.entries) {
    const ents = [];
    for (const e of br.entities || []) {
      const n = libreEntity(e);
      if (n) ents.push(n);
    }
    const name = br.name || '';
    const up = name.toUpperCase();
    const base = br.basePoint ? { x: br.basePoint.x || 0, y: br.basePoint.y || 0 } : { x: 0, y: 0 };
    if (up === '*MODEL_SPACE') model = ents;
    else if (up.startsWith('*PAPER_SPACE')) paper = paper.concat(ents);
    blocks.set(up, { name, base, entities: ents });
    if (br.handle) blockByHandle.set(String(br.handle).toUpperCase(), up);
  }
  // table entities reference their anonymous block by handle
  const fixTables = list => list.forEach(e => {
    if (e.kind === 'table' && e.blockHandle && !e.block) e.block = blockByHandle.get(String(e.blockHandle).toUpperCase()) || '';
  });
  fixTables(model); fixTables(paper); blocks.forEach(b => fixTables(b.entities));
  if (!model.length && db.entities && db.entities.length) {
    warnings.push('Model alanı blok kaydı boş geldi, tüm varlıklar kullanılıyor.');
    model = db.entities.map(libreEntity).filter(Boolean);
  }
  // layer colours (negative ACI = layer off; the colour still counts)
  const layers = new Map();
  for (const l of db.tables.LAYER?.entries || []) {
    const ci = Math.abs(Number(l.colorIndex));
    layers.set(String(l.name || '').toUpperCase(), ci >= 1 && ci <= 255 ? ci : (typeof l.color === 'number' ? 0x1000000 + (l.color & 0xffffff) : 7));
  }
  return { model, paper, blocks, layers };
}

function pt(p) { return p ? [p.x || 0, p.y || 0] : [0, 0]; }

// ---------------------------------------------------------------- curves as short line segments (preview only)
// Circles, arcs, ellipses and polyline bulges become polylines so pin circles of connector face views show.
function curveSteps(sweep) { return Math.max(4, Math.min(24, Math.ceil(Math.abs(sweep) / (2 * Math.PI) * 16))); }
/** points on an arc, angles in radians, counter-clockwise from a0 to a1 */
export function arcPoints(cx, cy, r, a0, a1) {
  let sweep = a1 - a0;
  while (sweep <= 0) sweep += 2 * Math.PI;
  if (sweep > 2 * Math.PI) sweep = 2 * Math.PI;
  const n = curveSteps(sweep), out = [];
  for (let k = 0; k <= n; k++) { const a = a0 + sweep * k / n; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return out;
}
/** points on an ellipse: centre, major axis end (relative), minor/major ratio, parameter range */
export function ellipsePoints(cx, cy, mx, my, ratio, t0 = 0, t1 = 2 * Math.PI) {
  let sweep = t1 - t0;
  while (sweep <= 0) sweep += 2 * Math.PI;
  if (sweep > 2 * Math.PI) sweep = 2 * Math.PI;
  const n = curveSteps(sweep), out = [];
  for (let k = 0; k <= n; k++) {
    const t = t0 + sweep * k / n, c = Math.cos(t), s = Math.sin(t) * (ratio || 1);
    out.push([cx + mx * c - my * s, cy + my * c + mx * s]);
  }
  return out;
}
/** polyline vertices [{x,y,bulge}] to points, arcs where bulge != 0 */
export function bulgePoints(verts, closed) {
  const out = [];
  const n = verts.length;
  for (let k = 0; k < n; k++) {
    const p = verts[k], q = verts[(k + 1) % n];
    out.push([p.x, p.y]);
    if (k === n - 1 && !closed) break;
    const b = p.bulge || 0;
    if (!b || (p.x === q.x && p.y === q.y)) continue;
    const th = 4 * Math.atan(b), dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
    const r = d / (2 * Math.sin(Math.abs(th) / 2));
    const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, hgt = Math.sqrt(Math.max(0, r * r - d * d / 4));
    const sgn = (b > 0) === (Math.abs(th) < Math.PI) ? 1 : -1;
    const cx = mx - sgn * hgt * dy / d, cy = my + sgn * hgt * dx / d;
    const a0 = Math.atan2(p.y - cy, p.x - cx);
    const steps = curveSteps(th);
    for (let j = 1; j < steps; j++) { const a = a0 + th * j / steps; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  }
  if (closed && n > 1) out.push([verts[0].x, verts[0].y]);
  return out;
}
/** points on a B-spline (de Boor; weights for rational splines); fit points when there are no control points */
export function splinePoints(degree, knots, ctrl, weights, fit) {
  const P = (ctrl || []).map(c => [c.x || 0, c.y || 0]);
  const p = degree || 3, U = knots || [];
  if (P.length < 2 || U.length !== P.length + p + 1) return (fit && fit.length > 1 ? fit : ctrl || []).map(c => [c.x || 0, c.y || 0]);
  const W = weights && weights.length === P.length ? weights : null;
  const u0 = U[p], u1 = U[P.length];
  const n = Math.min(48, Math.max(8, P.length * 2)), out = [];
  for (let i = 0; i <= n; i++) {
    const u = i === n ? u1 - 1e-9 * (u1 - u0) : u0 + (u1 - u0) * i / n;
    let k = p; while (k < P.length - 1 && U[k + 1] <= u) k++;
    const d = [];
    for (let j = 0; j <= p; j++) { const c = P[k - p + j], w = W ? W[k - p + j] : 1; d.push([c[0] * w, c[1] * w, w]); }
    for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) {
      const den = U[j + 1 + k - r] - U[j + k - p]; const a = den ? (u - U[j + k - p]) / den : 0;
      for (let q = 0; q < 3; q++) d[j][q] = (1 - a) * d[j - 1][q] + a * d[j][q];
    }
    out.push([d[p][0] / d[p][2], d[p][1] / d[p][2]]);
  }
  return out;
}

/** closed rings of a hatch boundary (LibreDWG paths: edges, or polyline vertices with bulges) */
export function hatchRings(paths) {
  const rings = [];
  for (const path of paths || []) {
    let pts = [];
    if (path.vertices) pts = bulgePoints(path.vertices.map(v => ({ x: v.x, y: v.y, bulge: v.bulge || 0 })), true);
    else for (const e of path.edges || []) {
      let q = [];
      if (e.type === 1) q = [pt(e.start), pt(e.end)];
      else if (e.type === 2 || e.type === 3) {
        const c = e.center || {}, ccw = e.isCCW !== 0 && e.isCCW !== false;
        let a0 = e.startAngle || 0, a1 = e.endAngle || 0;
        if (!ccw) { const t = a0; a0 = 2 * Math.PI - a1; a1 = 2 * Math.PI - t; }
        if (Math.abs(a1 - a0) >= 2 * Math.PI - 1e-9) a1 = a0 + 2 * Math.PI;
        q = e.type === 2 ? arcPoints(c.x || 0, c.y || 0, e.radius || 0, a0, a1)
          : ellipsePoints(c.x || 0, c.y || 0, e.end?.x || 0, e.end?.y || 0, e.lengthOfMinorAxis || 1, a0, a1);
        if (!ccw) q.reverse();
      } else if (e.type === 4) q = splinePoints(e.degree, e.knots, e.controlPoints, null, e.fitDatum);
      for (const x of q) { const l = pts[pts.length - 1]; if (!l || Math.abs(l[0] - x[0]) > 1e-9 || Math.abs(l[1] - x[1]) > 1e-9) pts.push(x); }
    }
    if (pts.length > 2) rings.push(pts);
  }
  return rings;
}

/** pattern lines of a hatch clipped to its rings (even-odd), dashes applied; null when it would be too dense */
export function hatchSegments(rings, deflines, maxSegs = 6000) {
  if (!rings.length || !deflines || !deflines.length) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings) for (const [x, y] of r) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const out = [];
  for (const dl of deflines) {
    const a = dl.angle || 0, ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
    const bx = dl.base?.x || 0, by = dl.base?.y || 0, ox = dl.offset?.x || 0, oy = dl.offset?.y || 0;
    const sp = ox * nx + oy * ny;                    // spacing between lines
    if (Math.abs(sp) < 1e-9) continue;
    const shift = ox * ux + oy * uy;                 // dash shift from one line to the next
    const ds = (dl.dashLengths || []).filter(Number.isFinite);
    const per = ds.reduce((t, v) => t + Math.abs(v), 0);
    const proj = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => (x - bx) * nx + (y - by) * ny);
    let k0 = Math.ceil(Math.min(...proj) / sp), k1 = Math.floor(Math.max(...proj) / sp);
    if (k0 > k1) [k0, k1] = [k1, k0];
    if (k1 - k0 > 2000) return null;
    for (let k = k0; k <= k1; k++) {
      const px = bx + k * ox, py = by + k * oy;
      const ts = [];
      for (const r of rings) for (let i = 0; i < r.length; i++) {
        const [ax, ay] = r[i], [cx, cy] = r[(i + 1) % r.length];
        const ex = cx - ax, ey = cy - ay;
        const den = ux * ey - uy * ex;
        if (Math.abs(den) < 1e-12) continue;
        const wx = ax - px, wy = ay - py;
        const t = (wx * ey - wy * ex) / den, s = (wx * uy - wy * ux) / den;
        if (s >= 0 && s < 1) ts.push(t);
      }
      ts.sort((p, q) => p - q);
      for (let i = 0; i + 1 < ts.length; i += 2) {
        const t0 = ts[i], t1 = ts[i + 1];
        if (!per) { out.push([px + ux * t0, py + uy * t0, px + ux * t1, py + uy * t1]); }
        else {
          // dashes start at the line's base point, shifted along the line from one line to the next
          let t = t0 - ((((t0 - k * shift) % per) + per) % per), j = 0;
          while (t < t1) {
            const L = ds[j % ds.length], e = t + Math.abs(L);
            if (L >= 0 && e > t0) { const s0 = Math.max(t, t0), s1 = Math.min(e || t, t1); if (L === 0) out.push([px + ux * s0, py + uy * s0, px + ux * s0, py + uy * s0]); else if (s1 > s0) out.push([px + ux * s0, py + uy * s0, px + ux * s1, py + uy * s1]); }
            t = e; j++;
            if (out.length > maxSegs) return null;
          }
        }
        if (out.length > maxSegs) return null;
      }
    }
  }
  return out;
}

// entities with a downward extrusion (mirrored) are stored with x flipped
const ocsX = (e) => (e.extrusionDirection && e.extrusionDirection.z < 0 ? -1 : 1);
const flipX = (pts, f) => (f < 0 ? pts.map(([x, y]) => [-x, y]) : pts);

// entity colour code (see aci.js): true colour, ACI 1–255, 0 ByBlock, 256 ByLayer (also when missing)
function libreColor(e) {
  if (typeof e.color === 'number' && e.color >= 0 && e.colorIndex !== 0 && !(e.colorIndex >= 1 && e.colorIndex <= 255)) return 0x1000000 + (e.color & 0xffffff);
  const ci = e.colorIndex;
  return ci >= 0 && ci <= 256 ? ci : 256;
}
function libreEntity(e) {
  const n = libreEntityShape(e);
  if (n) { n.col = libreColor(e); if (n.attribs) for (const a of n.attribs) if (a.col == null) a.col = 256; }
  return n;
}
function libreEntityShape(e) {
  if (!e || e.isVisible === false) return null;
  const layer = e.layer || '';
  switch (e.type) {
    case 'TEXT':
      return libreText(e, layer);
    case 'ATTDEF':
      return null; // ATTDEF are definitions inside blocks, values come from ATTRIB
    case 'ATTRIB': {
      const t = libreText(e.text || {}, layer);
      if (!t || (e.flags & 1)) return null;
      t.tag = e.tag || '';
      return t;
    }
    case 'MTEXT': {
      const dir = e.direction || { x: 1, y: 0 };
      const rot = (dir.x || dir.y) ? Math.atan2(dir.y || 0, dir.x || 0) * 180 / Math.PI : (e.rotation || 0);
      return { kind: 'mtext', text: e.text || '', x: e.insertionPoint?.x || 0, y: e.insertionPoint?.y || 0, h: e.textHeight || 1, rot, attach: e.attachmentPoint || 1, width: e.rectWidth || 0, layer };
    }
    case 'LINE': {
      return { kind: 'line', pts: [pt(e.startPoint), pt(e.endPoint)], closed: false, layer };
    }
    case 'LWPOLYLINE': {
      const vs = e.vertices || [], closed = !!(e.flag & 1);
      if (vs.some(v => v.bulge)) return { kind: 'line', pts: flipX(bulgePoints(vs, closed), ocsX(e)), closed: false, layer };
      return { kind: 'line', pts: vs.map(v => [v.x, v.y]), closed, layer };
    }
    case 'CIRCLE': {
      if (!(e.radius > 0)) return null;
      const f = ocsX(e), c = e.center || {};
      return { kind: 'line', pts: flipX(arcPoints(c.x || 0, c.y || 0, e.radius, 0, 2 * Math.PI), f), closed: false, layer };
    }
    case 'ARC': {
      if (!(e.radius > 0)) return null;
      const f = ocsX(e), c = e.center || {};
      return { kind: 'line', pts: flipX(arcPoints(c.x || 0, c.y || 0, e.radius, e.startAngle || 0, e.endAngle || 0), f), closed: false, layer };
    }
    case 'SOLID': {
      const c = [e.corner1, e.corner2, e.corner4, e.corner3].filter(Boolean).map(pt);
      return c.length >= 3 ? { kind: 'fill', rings: [flipX(c, ocsX(e))], layer } : null;
    }
    case 'SPLINE': {
      const pts = splinePoints(e.degree, e.knots, e.controlPoints, e.weights, e.fitPoints);
      return pts.length > 1 ? { kind: 'line', pts, closed: false, layer } : null;
    }
    case 'HATCH': {
      const f = ocsX(e);
      const rings = hatchRings(e.boundaryPaths).map(r => flipX(r, f));
      if (!rings.length) return null;
      if (e.solidFill === 1 || /^SOLID$/i.test(e.patternName || '')) return { kind: 'fill', rings, layer };
      let segs = hatchSegments(rings, e.definitionLines);
      if (!segs) segs = [];                         // too dense to draw: outline only
      for (const r of rings) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; segs.push([a[0], a[1], b[0], b[1]]); }
      return { kind: 'segs', segs, layer };
    }
    case 'ELLIPSE': {
      const c = e.center || {}, m = e.majorAxisEndPoint || {};
      if (!(m.x || m.y)) return null;
      const t0 = e.startAngle || 0, t1 = e.endAngle || 2 * Math.PI;
      return { kind: 'line', pts: ellipsePoints(c.x || 0, c.y || 0, m.x || 0, m.y || 0, e.axisRatio || 1, t0, Math.abs(t1 - t0) < 1e-9 ? t0 + 2 * Math.PI : t1), closed: false, layer };
    }
    case 'POLYLINE2D':
    case 'POLYLINE3D': {
      const v = (e.vertices || []).map(v => [v.x ?? v.point?.x ?? 0, v.y ?? v.point?.y ?? 0]);
      return v.length ? { kind: 'line', pts: v, closed: !!(e.flag & 1), layer } : null;
    }
    case 'INSERT': {
      const attribs = (e.attribs || []).map(a => {
        if (!a || (a.flags & 1)) return null;
        const t = libreText(a.text || {}, a.layer || layer);
        if (t) t.tag = a.tag || '';
        return t;
      }).filter(Boolean);
      return {
        kind: 'insert', name: (e.name || '').toUpperCase(), x: e.insertionPoint?.x || 0, y: e.insertionPoint?.y || 0,
        sx: e.xScale || 1, sy: e.yScale || 1, rot: radOrDeg(e.rotation),
        cols: e.columnCount || 1, rows: e.rowCount || 1, colSp: e.columnSpacing || 0, rowSp: e.rowSpacing || 0,
        attribs, layer,
      };
    }
    case 'ACAD_TABLE': {
      return {
        kind: 'table', blockHandle: e.blockRecordHandle || '', block: '', x: e.startPoint?.x || 0, y: e.startPoint?.y || 0,
        dir: e.directionVector, rowHeights: e.rowHeightArr || [], colWidths: e.columnWidthArr || [],
        cells: (e.cells || []).map(c => ({ text: c.text || '', h: c.textHeight || 0 })), layer,
      };
    }
    default:
      return null;
  }
}

function libreText(t, layer) {
  if (t == null || t.text == null) return null;
  // LibreDWG gives radians
  return {
    kind: 'text', text: String(t.text), x: t.startPoint?.x || 0, y: t.startPoint?.y || 0,
    ax: t.endPoint?.x || 0, ay: t.endPoint?.y || 0, h: t.textHeight || 1,
    rot: radOrDeg(t.rotation), wf: t.xScale || 1, halign: t.halign || 0, valign: t.valign || 0, layer,
  };
}
function radOrDeg(r) { return r ? r * 180 / Math.PI : 0; }

// ---------------------------------------------------------------- DXF reader

/** exported for tests */
export function readDxf(bytes, warnings = []) {
  let text = decodeDxf(bytes);
  if (text.slice(0, 40).includes('Binary DXF')) throw new Error('İkili (binary) DXF desteklenmiyor');
  const lines = text.split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) throw new Error('DXF biçimi bozuk (satır ' + (i + 1) + ')');
    pairs.push([code, lines[i + 1]]);
  }
  const blocks = new Map(), layers = new Map();
  let model = [], paper = [];
  let i = 0;
  const n = pairs.length;
  while (i < n) {
    if (pairs[i][0] === 0 && pairs[i][1].trim() === 'SECTION') {
      const name = pairs[i + 1][1].trim();
      i += 2;
      if (name === 'ENTITIES') {
        const r = readEntityList(pairs, i, ['ENDSEC']);
        i = r.next;
        for (const e of r.entities) (e.paper ? paper : model).push(e);
      } else if (name === 'BLOCKS') {
        while (i < n && !(pairs[i][0] === 0 && pairs[i][1].trim() === 'ENDSEC')) {
          if (pairs[i][0] === 0 && pairs[i][1].trim() === 'BLOCK') {
            const head = readGroup(pairs, i + 1);
            const bname = (head.get(2) || head.get(3) || '').toUpperCase();
            const base = { x: num(head.get(10)), y: num(head.get(20)) };
            const r = readEntityList(pairs, head.next, ['ENDBLK']);
            i = r.next;
            // skip ENDBLK group
            i = readGroup(pairs, i + 1).next;
            blocks.set(bname, { name: bname, base, entities: r.entities });
            if (bname === '*MODEL_SPACE' && !model.length) model = r.entities.slice();
            if (bname.startsWith('*PAPER_SPACE')) paper = paper.concat(r.entities);
          } else i++;
        }
      } else if (name === 'TABLES') {
        // only the layer colours are needed
        while (i < n && !(pairs[i][0] === 0 && pairs[i][1].trim() === 'ENDSEC')) {
          if (pairs[i][0] === 0 && pairs[i][1].trim() === 'LAYER') {
            const g = readGroup(pairs, i + 1);
            if (g.has(2)) layers.set(String(g.get(2)).trim().toUpperCase(), g.has(420) ? 0x1000000 + (parseInt(g.get(420), 10) & 0xffffff) : Math.abs(parseInt(g.get(62) || '7', 10)));
            i = g.next;
          } else i++;
        }
      } else {
        while (i < n && !(pairs[i][0] === 0 && pairs[i][1].trim() === 'ENDSEC')) i++;
      }
    }
    i++;
  }
  return { model, paper, blocks, layers };
}

function decodeDxf(bytes) {
  // ASCII DXF: R2007+ is UTF-8, older uses $DWGCODEPAGE
  const latin = new TextDecoder('latin1').decode(bytes.slice(0, Math.min(bytes.length, 20000)));
  const ver = (latin.match(/\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(AC\d{4})/) || [])[1] || '';
  const cp = (latin.match(/\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*(\S+)/) || [])[1] || '';
  if (ver >= 'AC1021' || !ver) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { /* fall through */ }
  }
  const m = cp.match(/(\d{3,4})/);
  const enc = m ? 'windows-' + m[1] : 'windows-1254';
  try { return new TextDecoder(enc).decode(bytes); } catch (e) { return new TextDecoder('windows-1252').decode(bytes); }
}

function num(v) { const f = parseFloat(v); return Number.isFinite(f) ? f : 0; }

// reads group codes until the next code 0; returns Map (first value per code) plus all pairs
function readGroup(pairs, i) {
  const map = new Map();
  const all = [];
  while (i < pairs.length && pairs[i][0] !== 0) {
    all.push(pairs[i]);
    if (!map.has(pairs[i][0])) map.set(pairs[i][0], pairs[i][1]);
    i++;
  }
  map.next = i; map.all = all;
  return map;
}

function readEntityList(pairs, i, endNames) {
  const entities = [];
  while (i < pairs.length) {
    const [code, raw] = pairs[i];
    const type = raw.trim();
    if (code === 0 && endNames.includes(type)) break;
    if (code !== 0) { i++; continue; }
    const g = readGroup(pairs, i + 1);
    i = g.next;
    const layer = g.get(8) || '';
    const paper = g.get(67) && g.get(67).trim() === '1';
    let e = null;
    switch (type) {
      case 'TEXT': e = dxfText(g, layer); break;
      case 'MTEXT': e = dxfMtext(g, layer); break;
      case 'LINE': e = { kind: 'line', pts: [[num(g.get(10)), num(g.get(20))], [num(g.get(11)), num(g.get(21))]], closed: false, layer }; break;
      case 'LWPOLYLINE': {
        const vs = []; let cur = null;
        for (const [c, v] of g.all) {
          if (c === 10) { cur = { x: num(v), y: 0, bulge: 0 }; vs.push(cur); } else if (c === 20 && cur) cur.y = num(v); else if (c === 42 && cur) cur.bulge = num(v);
        }
        const closed = (parseInt(g.get(70) || '0', 10) & 1) === 1;
        const f = num(g.get(230)) < 0 ? -1 : 1;
        if (vs.some(v => v.bulge)) e = { kind: 'line', pts: flipX(bulgePoints(vs, closed), f), closed: false, layer };
        else e = { kind: 'line', pts: vs.map(v => [v.x, v.y]), closed, layer };
        break;
      }
      case 'CIRCLE':
      case 'ARC': {
        const r = num(g.get(40));
        if (!(r > 0)) break;
        const f = num(g.get(230)) < 0 ? -1 : 1, d = Math.PI / 180;
        const pts = type === 'CIRCLE' ? arcPoints(num(g.get(10)), num(g.get(20)), r, 0, 2 * Math.PI) : arcPoints(num(g.get(10)), num(g.get(20)), r, num(g.get(50)) * d, num(g.get(51)) * d);
        e = { kind: 'line', pts: flipX(pts, f), closed: false, layer };
        break;
      }
      case 'ELLIPSE': {
        const t0 = g.has(41) ? num(g.get(41)) : 0, t1 = g.has(42) ? num(g.get(42)) : 2 * Math.PI;
        e = { kind: 'line', pts: ellipsePoints(num(g.get(10)), num(g.get(20)), num(g.get(11)), num(g.get(21)), num(g.get(40)) || 1, t0, t1), closed: false, layer };
        break;
      }
      case 'POLYLINE': {
        const pts = [];
        while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1].trim() === 'SEQEND')) {
          if (pairs[i][0] === 0 && pairs[i][1].trim() === 'VERTEX') {
            const v = readGroup(pairs, i + 1); pts.push([num(v.get(10)), num(v.get(20))]); i = v.next;
          } else i++;
        }
        if (i < pairs.length) i = readGroup(pairs, i + 1).next;
        e = { kind: 'line', pts, closed: (parseInt(g.get(70) || '0', 10) & 1) === 1, layer };
        break;
      }
      case 'INSERT': {
        e = {
          kind: 'insert', name: (g.get(2) || '').toUpperCase(), x: num(g.get(10)), y: num(g.get(20)),
          sx: g.has(41) ? num(g.get(41)) : 1, sy: g.has(42) ? num(g.get(42)) : 1, rot: num(g.get(50)),
          cols: parseInt(g.get(70) || '1', 10) || 1, rows: parseInt(g.get(71) || '1', 10) || 1,
          colSp: num(g.get(44)), rowSp: num(g.get(45)), attribs: [], layer,
        };
        if (g.get(66) && g.get(66).trim() === '1') {
          while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1].trim() === 'SEQEND')) {
            if (pairs[i][0] === 0 && pairs[i][1].trim() === 'ATTRIB') {
              const a = readGroup(pairs, i + 1);
              i = a.next;
              const flags = parseInt(a.get(70) || '0', 10);
              if (!(flags & 1)) {
                const t = dxfText(a, a.get(8) || layer);
                if (t) { t.tag = a.get(2) || ''; e.attribs.push(t); }
              }
            } else i++;
          }
          if (i < pairs.length) i = readGroup(pairs, i + 1).next;
        }
        break;
      }
      case 'ACAD_TABLE': {
        // DXF table points to an anonymous block (*T..) holding its rendered text and lines
        e = { kind: 'insert', name: (g.get(2) || '').toUpperCase(), x: num(g.get(10)), y: num(g.get(20)), sx: 1, sy: 1, rot: 0, cols: 1, rows: 1, colSp: 0, rowSp: 0, attribs: [], layer, isTable: true };
        break;
      }
      default: break;
    }
    if (e) {
      e.paper = paper;
      e.col = g.has(420) ? 0x1000000 + (parseInt(g.get(420), 10) & 0xffffff) : g.has(62) ? Math.abs(parseInt(g.get(62), 10)) : 256;
      entities.push(e);
    }
  }
  return { entities, next: i };
}

function dxfText(g, layer) {
  const s = g.get(1);
  if (s == null) return null;
  return {
    kind: 'text', text: s, x: num(g.get(10)), y: num(g.get(20)), ax: num(g.get(11)), ay: num(g.get(21)),
    h: num(g.get(40)) || 1, rot: num(g.get(50)), wf: g.has(41) ? num(g.get(41)) || 1 : 1,
    halign: parseInt(g.get(72) || '0', 10), valign: parseInt(g.get(g.has(74) && !g.has(73) ? 74 : 73) || '0', 10), layer,
  };
}

function dxfMtext(g, layer) {
  let s = '';
  for (const [c, v] of g.all) if (c === 3) s += v;
  s += g.get(1) || '';
  let rot = num(g.get(50));
  if (g.has(11) && !g.has(50)) rot = Math.atan2(num(g.get(21)), num(g.get(11))) * 180 / Math.PI;
  return { kind: 'mtext', text: s, x: num(g.get(10)), y: num(g.get(20)), h: num(g.get(40)) || 1, rot, attach: parseInt(g.get(71) || '1', 10), width: num(g.get(41)), layer };
}

// ---------------------------------------------------------------- flatten (expand blocks)

const CHAR_W = 0.78; // average glyph width / text height, rough

function flatten(drawing, entities, warnings) {
  const texts = [], lines = [], inserts = [], fills = [], fillCols = [];
  // colours: ByLayer from the layer table (an entity on layer 0 inside a block takes the block reference's layer),
  // ByBlock from the block reference; resolved to rgb or -1 (default ink), see aci.js
  const layerCol = drawing.layers || new Map();
  const resolve = (e, ctx) => {
    let c = e.col == null ? 256 : e.col;
    const lay = (!e.layer || e.layer === '0') && ctx ? ctx.layer : e.layer;
    if (c === 0) c = ctx ? ctx.code : 7;
    if (c === 256) c = layerCol.get(String(lay || '0').toUpperCase()) ?? 7;
    if (c === 0 || c === 256) c = 7;
    return { code: c, layer: lay };
  };
  const I = [1, 0, 0, 1, 0, 0]; // affine [a,b,c,d,e,f]: x'=a*x+c*y+e, y'=b*x+d*y+f
  let count = 0;
  const visit = (list, M, depth, owner, ctx) => {
    for (const e of list) {
      if (++count > 2e6) { warnings.push('Çizim çok büyük, bir kısmı atlandı.'); return; }
      const rc = resolve(e, ctx), rgb = codeRgb(rc.code);
      if (e.kind === 'text' || e.kind === 'mtext') {
        const t = placeText(e, M);
        if (t) { t.owner = owner; t.c = rgb; texts.push(t); }
      } else if (e.kind === 'line') {
        for (let k = 0; k + 1 < e.pts.length; k++) lines.push(seg(M, e.pts[k], e.pts[k + 1], rgb));
        if (e.closed && e.pts.length > 2) lines.push(seg(M, e.pts[e.pts.length - 1], e.pts[0], rgb));
      } else if (e.kind === 'segs') {
        for (const q of e.segs) lines.push(seg(M, [q[0], q[1]], [q[2], q[3]], rgb));
      } else if (e.kind === 'fill') {
        // solid fill: one flat [x,y,x,y,...] ring per boundary, painted even-odd under the lines
        if (fills.length < 20000) { fills.push(e.rings.map(r => r.flatMap(p => { const q = ap(M, p[0], p[1]); return [round(q[0]), round(q[1])]; }))); fillCols.push(rgb); }
      } else if (e.kind === 'insert') {
        const blk = drawing.blocks.get(e.name);
        if (depth > 10) continue;
        const atts = [];
        for (let r = 0; r < Math.max(1, e.rows); r++) {
          for (let c = 0; c < Math.max(1, e.cols); c++) {
            const local = insertMatrix(e, blk ? blk.base : { x: 0, y: 0 }, c * e.colSp, r * e.rowSp);
            const MM = mul(M, local);
            if (blk && !/^\*D/.test(e.name)) visit(blk.entities, MM, depth + 1, owner || e, rc);
          }
        }
        for (const a of e.attribs) {
          const t = placeText(a, M);
          if (t) { t.tag = a.tag; t.owner = e; t.c = codeRgb(resolve(a, rc).code); texts.push(t); atts.push(t); }
        }
        if (atts.length) inserts.push({ name: e.name, attribs: atts });
      } else if (e.kind === 'table') {
        const blk = e.block && drawing.blocks.get(e.block);
        if (blk && blk.entities.length) {
          visit(blk.entities, mul(M, insertMatrix({ x: e.x, y: e.y, sx: 1, sy: 1, rot: 0 }, blk.base, 0, 0)), depth + 1, owner, rc);
        } else {
          // fall back to the cell grid: rows go down from the insertion point
          const nC = e.colWidths.length, nR = e.rowHeights.length;
          let yy = e.y;
          for (let r = 0; r < nR; r++) {
            let xx = e.x;
            for (let c = 0; c < nC; c++) {
              const cell = e.cells[r * nC + c];
              const s = cell ? cleanMtext(cell.text) : '';
              if (s) {
                const h = cell.h || e.rowHeights[r] * 0.4;
                const t = placeText({ kind: 'mtext', text: s, x: xx + e.colWidths[c] / 2, y: yy - e.rowHeights[r] / 2, h, rot: 0, attach: 5, width: 0, layer: e.layer }, M);
                if (t) texts.push(t);
              }
              xx += e.colWidths[c];
            }
            yy -= e.rowHeights[r];
          }
        }
      }
    }
  };
  visit(entities, I, 0, null, null);
  return { texts, lines, inserts, fills, fillCols };
}

function seg(M, p, q, rgb = -1) {
  const a = ap(M, p[0], p[1]), b = ap(M, q[0], q[1]);
  return [round(a[0]), round(a[1]), round(b[0]), round(b[1]), rgb];
}
function round(v) { return Math.round(v * 1000) / 1000; }
function ap(M, x, y) { return [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]]; }
function mul(A, B) {
  return [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
}
function insertMatrix(e, base, dx, dy) {
  const r = (e.rot || 0) * Math.PI / 180; // degrees (LibreDWG radians converted on read)
  const cs = Math.cos(r), sn = Math.sin(r);
  const sx = e.sx || 1, sy = e.sy || 1;
  // translate(-base) then array offset, scale, rotate, translate(ins)
  const T1 = [1, 0, 0, 1, -base.x + dx / sx, -base.y + dy / sy];
  const S = [sx, 0, 0, sy, 0, 0];
  const R = [cs, sn, -sn, cs, 0, 0];
  const T2 = [1, 0, 0, 1, e.x, e.y];
  return mul(T2, mul(R, mul(S, T1)));
}

/** Places a text: returns {text, cx, cy, h, w, rot, layer} in world coords (estimated center). */
function placeText(e, M) {
  let raw = e.kind === 'mtext' ? cleanMtext(e.text) : cleanText(e.text);
  if (!raw || !raw.trim()) return null;
  const linesT = raw.split('\n');
  const nLines = linesT.length;
  const maxLen = Math.max(...linesT.map(l => l.length));
  const h = e.h || 1;
  let w = maxLen * h * CHAR_W * (e.wf || 1);
  if (e.kind === 'mtext' && e.width > 0 && e.width < w) w = Math.max(e.width, h);
  const lineH = h * 1.667;
  const H = e.kind === 'mtext' ? h + (nLines - 1) * lineH : h;
  // local offset from anchor to center (unrotated)
  let ox = 0, oy = 0, axp = e.x, ayp = e.y;
  if (e.kind === 'mtext') {
    const a = e.attach || 1;
    const col = (a - 1) % 3, row = Math.floor((a - 1) / 3);
    ox = col === 0 ? w / 2 : col === 1 ? 0 : -w / 2;
    oy = row === 0 ? -H / 2 : row === 1 ? 0 : H / 2;
  } else {
    const ha = e.halign || 0, va = e.valign || 0;
    const useAlign = ha !== 0 || va !== 0;
    if (useAlign && (e.ax || e.ay)) { axp = e.ax; ayp = e.ay; }
    if (ha === 3 || ha === 5) { // aligned / fit between the two points
      axp = (e.x + (e.ax || e.x)) / 2; ayp = (e.y + (e.ay || e.y)) / 2; ox = 0; oy = h / 2;
      const len = Math.hypot((e.ax || e.x) - e.x, (e.ay || e.y) - e.y);
      if (len > 0) w = len;
    } else {
      ox = ha === 0 ? w / 2 : (ha === 1 || ha === 4) ? 0 : -w / 2;
      if (ha === 4) oy = 0; // middle: centered both ways
      else oy = va === 0 ? h / 2 : va === 1 ? h / 2 + h * 0.2 : va === 2 ? 0 : -h / 2;
    }
  }
  const r = (e.rot || 0) * Math.PI / 180;
  const lx = axp + ox * Math.cos(r) - oy * Math.sin(r);
  const ly = ayp + ox * Math.sin(r) + oy * Math.cos(r);
  const [cx, cy] = ap(M, lx, ly);
  const scale = Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])) || 1;
  const rotW = (Math.atan2(M[1], M[0]) * 180 / Math.PI + (e.rot || 0)) % 360;
  return { text: raw.replace(/\n/g, ' ').trim(), lines: linesT.map(l => l.trim()).filter(Boolean), cx, cy, h: h * scale, w: w * scale, hh: H * scale, rot: rotW, layer: e.layer || '' };
}

function cleanText(s) {
  return decodeSpecial(String(s)).replace(/%%[uUoO]/g, '').replace(/\s+/g, ' ').trim();
}

function decodeSpecial(s) {
  return s
    .replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%%/g, '%')
    .replace(/%%(\d{3})/g, (_, d) => String.fromCharCode(+d))
    .replace(/\\U\+([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\M\+[0-9a-fA-F](\w{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/** exported for tests: strips MTEXT formatting, returns text with \n line breaks */
export function cleanMtext(s) {
  if (s == null) return '';
  let t = decodeSpecial(String(s));
  t = t.replace(/\\P/g, '\n').replace(/\\X/g, '\n').replace(/\\~/g, ' ');
  t = t.replace(/\\[ACcFfHhQqTtWw][^;\\{}]*;/g, '');
  t = t.replace(/\\p[^;]*;/g, '');
  t = t.replace(/\\S([^;]*)[\^/#]([^;]*);/g, '$1/$2');
  t = t.replace(/\\[LlOoKkNn]/g, '');
  t = t.replace(/\\\\/g, '\u0000').replace(/\\\{/g, '\u0001').replace(/\\\}/g, '\u0002');
  t = t.replace(/[{}]/g, '');
  t = t.replace(/\u0000/g, '\\').replace(/\u0001/g, '{').replace(/\u0002/g, '}');
  return t.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).join('\n').trim();
}

// ---------------------------------------------------------------- header recognition

export function normalizeWord(s) {
  return String(s).toLocaleUpperCase('tr-TR')
    .replace(/İ/g, 'I').replace(/I/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G').replace(/Ü/g, 'U')
    .replace(/Ö/g, 'O').replace(/Ç/g, 'C').replace(/Â/g, 'A').replace(/Î/g, 'I').replace(/Û/g, 'U');
}

function words(s) { return normalizeWord(s).replace(/[^A-Z0-9.]+/g, ' ').trim().split(' ').filter(Boolean); }

const ROLE_WORDS = {
  code: ['KODU', 'KOD', 'CODE', 'CIRCUIT', 'DEVRE', 'NUMBER', 'NUMARASI', 'NUMARA', 'WIRENO', 'NO', 'ID'],
  type: ['TIPI', 'TIP', 'TYPE', 'CINSI'],
  size: ['CAPI', 'CAP', 'KESIT', 'KESITI', 'SIZE', 'GAUGE', 'AWG', 'CSA', 'SECTION', 'MM2'],
  color: ['RENK', 'RENGI', 'COLOR', 'COLOUR', 'RENKI'],
};
const FROM_WORDS = ['FROM', 'BASLANGIC', 'KAYNAK', 'START', 'SOURCE'];
const TO_WORDS = ['TO', 'BITIS', 'HEDEF', 'END', 'DEST', 'DESTINATION', 'TARGET'];
const ADDR_WORDS = ['ADRES', 'ADRESI', 'ADDRESS', 'PIN', 'KONNEKTOR', 'CONNECTOR', 'TERMINAL'];
const NEUTRAL_WORDS = ['KABLO', 'WIRE', 'CABLE', 'TEL', '1.', '2.', '1', '2'];

/** role of a header fragment: 'from'|'to'|'addr'|'color'|'size'|'type'|'code'|'neutral'|null */
function headerRole(text) {
  const ws = words(text);
  if (!ws.length || ws.length > 8) return null;
  const has = list => ws.some(w => list.includes(w.replace(/\.$/, '')) || list.includes(w));
  const joined = ws.join(' ');
  if (has(FROM_WORDS) || /^1\.? ?(ADRES|ADDRESS|PIN)/.test(joined)) return 'from';
  if ((has(TO_WORDS) && ws.length <= 4) || /^2\.? ?(ADRES|ADDRESS|PIN)/.test(joined)) return 'to';
  // a sentence that only mentions "konnektör" (a drawing note) is not a header
  if (has(ADDR_WORDS)) return ws.length <= 4 ? 'addr' : null;
  if (has(['WIRE', 'CABLE', 'KABLO']) && has(['NO', 'NO.', 'NR', 'NR.', 'ID'])) return 'code';
  // a header that is only "NO", "NR", "ID" or "#" is the wire number column
  if (ws.length === 1 && ['NO', 'NR', 'ID', '#'].includes(ws[0].replace(/[.:]+$/, ''))) return 'code';
  // "RENK KODU" / "COLOR CODE" is the colour column, not the wire code
  if (has(ROLE_WORDS.color)) return 'color';
  for (const role of ['code', 'type', 'size', 'color']) {
    const list = ROLE_WORDS[role].filter(w => !['NO', 'ID'].includes(w));
    if (has(list)) return role;
  }
  if (ws.every(w => NEUTRAL_WORDS.includes(w) || /^\($/.test(w))) return 'neutral';
  return null;
}

// ---------------------------------------------------------------- table finding

function findTables(texts, warnings) {
  // candidate header fragments
  const frags = [];
  for (const t of texts) {
    if (Math.abs(((t.rot % 180) + 180) % 180) > 5 && Math.abs(((t.rot % 180) + 180) % 180) < 175) continue;
    const role = headerRole(t.text);
    if (role && role !== 'neutral') frags.push({ t, role });
  }
  if (!frags.length) return [];
  // cluster fragments into header cells (same column: x close, y close)
  const cells = [];
  for (const f of frags) {
    const t = f.t;
    let cell = cells.find(c => Math.abs(c.cx - t.cx) < Math.max(c.w, t.w) * 0.6 + t.h && Math.abs(c.cy - t.cy) < 4 * t.h && compatible(c.role, f.role));
    if (!cell) { cell = { frags: [], role: f.role, cx: t.cx, cy: t.cy, w: t.w, h: t.h }; cells.push(cell); }
    cell.frags.push(f);
    cell.role = mergeRole(cell.role, f.role);
    const xs = cell.frags.flatMap(g => [g.t.cx - g.t.w / 2, g.t.cx + g.t.w / 2]);
    const ys = cell.frags.flatMap(g => [g.t.cy - g.t.hh / 2, g.t.cy + g.t.hh / 2]);
    cell.x0 = Math.min(...xs); cell.x1 = Math.max(...xs); cell.y0 = Math.min(...ys); cell.y1 = Math.max(...ys);
    cell.cx = (cell.x0 + cell.x1) / 2; cell.cy = (cell.y0 + cell.y1) / 2; cell.w = cell.x1 - cell.x0;
    cell.h = Math.max(cell.h, t.h);
  }
  // group cells into header rows: overlapping y bands, then split by x into tables
  cells.sort((a, b) => b.cy - a.cy);
  const bands = [];
  for (const c of cells) {
    let b = bands.find(b => c.y1 >= b.y0 - c.h * 0.5 && c.y0 <= b.y1 + c.h * 0.5);
    if (!b) { b = { cells: [], y0: c.y0, y1: c.y1 }; bands.push(b); }
    b.cells.push(c); b.y0 = Math.min(b.y0, c.y0); b.y1 = Math.max(b.y1, c.y1);
  }
  const tables = [];
  // header-band texts between two header cells, with gaps no wider than the normal limit
  const bridged = (prev, c, b, cur) => {
    const h = Math.max(prev.h, c.h);
    const mids = texts.filter((t) => t.cx > prev.x1 && t.cx < c.x0 && t.cy <= b.y1 + h * 0.5 && t.cy >= b.y0 - h * 0.5 && t.h <= h * 2)
      .map((t) => [t.cx - t.w / 2, t.cx + t.w / 2]).sort((p, q) => p[0] - q[0]);
    if (!mids.length) return false;
    let x = prev.x1;
    for (const [x0, x1] of mids) { if (x0 - x > h * 30) return false; x = Math.max(x, x1); }
    if (c.x0 - x > h * 30) return false;
    // remember them as columns without a role, so their cells are not read into a neighbouring column
    cur.extras = (cur.extras || []).concat(texts.filter((t) => t.cx > prev.x1 && t.cx < c.x0 && t.cy <= b.y1 + h * 0.5 && t.cy >= b.y0 - h * 0.5 && t.h <= h * 2)
      .map((t) => ({ key: 'ignore', header: t.text, x: t.cx, x0: t.cx - t.w / 2, x1: t.cx + t.w / 2 })));
    return true;
  };
  for (const b of bands) {
    const row = b.cells.sort((a, c) => a.cx - c.cx);
    const hMed = median(row.map(c => c.h));
    let cur = [];
    const flush = () => { if (cur.length) { const t = makeHeader(cur, b, cur.extras); if (t) tables.push(t); } cur = []; };
    for (const c of row) {
      const prev = cur[cur.length - 1];
      const gap = prev ? c.x0 - prev.x1 : 0;
      const roles = assignRoles(cur.concat([c]));
      const dup = !roles;
      // a wide gap starts a new table, unless another header text (an "Açıklama"/"Not" column the reader
      // has no role for) fills it: then it is one table with an extra column in between
      if (prev && (dup || (gap > hMed * 30 && !bridged(prev, c, b, cur)))) flush();
      cur.push(c);
    }
    flush();
  }
  // build rows for each header
  const built = [];
  const headers = tables.sort((a, b) => b.headerTop - a.headerTop);
  for (const hd of headers) {
    const others = headers.filter(o => o !== hd);
    const t = buildTable(texts, hd, others);
    if (t) { Object.defineProperty(t, 'hd', { value: hd, enumerable: false }); built.push(t); }
  }
  built.sort((a, b) => (b.bbox[3] - a.bbox[3]) > Math.max(a.h, b.h) * 20 ? 1 : (a.bbox[3] - b.bbox[3]) > Math.max(a.h, b.h) * 20 ? -1 : a.bbox[0] - b.bbox[0]);
  built.forEach((t, k) => { t.id = 'T' + (k + 1); t.title = t.title || ('Tablo ' + (k + 1)); t.rows.forEach(r => (r.tableId = t.id)); });
  return built;
}

function compatible(a, b) {
  if (a === b) return true;
  const addr = r => r === 'addr' || r === 'from' || r === 'to';
  if (addr(a) && addr(b)) return !(a === 'from' && b === 'to') && !(a === 'to' && b === 'from');
  return false;
}
function mergeRole(a, b) { return a === 'addr' ? b : a; }

// returns roles array or null if a role repeats
function assignRoles(cells) {
  const out = [];
  const used = new Set();
  for (const c of cells) {
    let r = c.role;
    if (r === 'addr') r = used.has('from') ? 'to' : 'from';
    if (used.has(r)) return null;
    used.add(r); out.push(r);
  }
  return out;
}

function makeHeader(cells, band, extras = []) {
  const roles = assignRoles(cells);
  if (!roles) return null;
  if (!roles.includes('from') || !roles.includes('to')) {
    if (roles.length < 3) return null;
  }
  const columns = cells.map((c, k) => ({ key: roles[k], header: c.frags.map(f => f.t.text).join(' '), x: c.cx, x0: c.x0, x1: c.x1 }))
    .concat(extras || []).sort((a, b) => a.x - b.x);
  const h = median(cells.map(c => c.h));
  return {
    columns,
    headerTop: Math.max(...cells.map(c => c.y1)),
    headerBottom: Math.min(...cells.map(c => c.y0)),
    h,
    roleScore: roles.length,
  };
}

function median(a) {
  const v = a.filter(Number.isFinite).sort((x, y) => x - y);
  if (!v.length) return 0;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

const TWIST_RE = /^T\s*W\s*I\s*S\s*T\s*E\s*D$|^TWIST(ED)?$|^BURGU(LU)?$|^TW$/;

function buildTable(texts, hd, otherHeaders) {
  const cols = hd.columns.slice().sort((a, b) => a.x - b.x);
  if (!cols.length) return null;
  const h = hd.h || 1;
  // column boundaries from the header
  const bounds = cols.map((c, k) => {
    const prev = cols[k - 1], next = cols[k + 1];
    const half = next ? (next.x - c.x) / 2 : prev ? (c.x - prev.x) / 2 : h * 6;
    let left = prev ? (prev.x + c.x) / 2 : c.x - half;
    let right = next ? (c.x + next.x) / 2 : c.x + half;
    if (!prev && c.x0 != null) left = Math.min(left, c.x0 - h);
    if (!next && c.x1 != null) right = Math.max(right, c.x1 + h * 0.5);
    return { key: c.key, left, right, hx: c.x };
  });
  let left = hd.left != null ? hd.left : bounds[0].left;
  let right = hd.right != null ? hd.right : bounds[bounds.length - 1].right;
  let bottomLimit = hd.bottomLimit != null ? hd.bottomLimit : -Infinity;
  for (const o of otherHeaders) {
    const ox0 = Math.min(...o.columns.map(c => c.x0 ?? c.x)), ox1 = Math.max(...o.columns.map(c => c.x1 ?? c.x));
    if (o.headerTop < hd.headerBottom) {
      // another header below us in the same x range ends this table
      // (overlap measured against our own column centres, so a touching neighbour's header does not count)
      if (ox1 > cols[0].x && ox0 < cols[cols.length - 1].x) bottomLimit = Math.max(bottomLimit, o.headerTop);
    } else if (o.headerBottom <= hd.headerTop + h && o.headerTop >= hd.headerBottom - h) {
      // side by side: do not reach into the neighbour
      if (ox0 > cols[0].x && ox0 - h * 0.5 < right) right = ox0 - h * 0.5;
      if (ox1 < cols[0].x && ox1 > left) left = ox1;
    }
  }
  bounds[bounds.length - 1].right = Math.max(right, bounds[bounds.length - 1].left + h);
  bounds[0].left = Math.min(left, bounds[0].right - h);
  const yTop = hd.headerBottom - h * 0.15;
  const cand = texts.filter(t => t.cx >= left && t.cx <= right && t.cy < yTop && t.cy > bottomLimit);
  // notes (twisted pairs, shield remarks) are kept apart from the cells
  const notes = [], data = [];
  for (const t of cand) {
    const nw = normalizeWord(t.text).replace(/[^A-Z]/g, '');
    if (TWIST_RE.test(nw)) notes.push({ t, kind: 'twisted' });
    else data.push(t);
  }
  for (const t of texts) {
    if (t.cx > right && t.cx < right + h * 6 && t.cy < yTop && t.cy > bottomLimit) {
      if (TWIST_RE.test(normalizeWord(t.text).replace(/[^A-Z]/g, ''))) notes.push({ t, kind: 'twisted' });
    }
  }
  if (!data.length) return null;
  data.sort((a, b) => b.cy - a.cy);
  const inCol = (t, b) => t.cx >= b.left && t.cx < b.right;
  // row pitch from the address columns
  const addrB = bounds.filter(b => b.key === 'from' || b.key === 'to');
  const addrTexts = data.filter(t => addrB.some(b => inCol(t, b)));
  const ysA = uniqSorted((addrTexts.length > 3 ? addrTexts : data).map(t => t.cy));
  const diffs = [];
  for (let k = 1; k < ysA.length && k < 300; k++) { const d = ysA[k - 1] - ysA[k]; if (d > h * 0.6 && d < h * 6) diffs.push(d); }
  const pitch = median(diffs) || h * 2;
  // split into blocks at large vertical gaps
  const blocks = [];
  let prevY = yTop;
  for (const t of data) {
    if (!blocks.length || prevY - t.cy > pitch * 4.6) blocks.push({ gap: prevY - t.cy, items: [] });
    blocks[blocks.length - 1].items.push(t);
    prevY = t.cy;
  }
  if (blocks[0].gap > Math.max(pitch * 4, h * 8)) return null;
  // learn column anchors (left / center / right edge) from the first block
  const anchors = bounds.map(b => {
    const its = blocks[0].items.filter(t => inCol(t, b));
    const a = { key: b.key, n: its.length };
    for (const [name, f] of [['L', t => t.cx - t.w / 2], ['C', t => t.cx], ['R', t => t.cx + t.w / 2]]) {
      const v = its.map(f);
      const m = median(v);
      const mad = median(v.map(x => Math.abs(x - m)));
      a[name] = m; a[name + 'tight'] = its.length >= 3 && mad < h * 0.3;
    }
    return a;
  });
  const anchorDist = (t, a) => {
    let d = Infinity;
    if (a.Ltight) d = Math.min(d, Math.abs(t.cx - t.w / 2 - a.L));
    if (a.Ctight) d = Math.min(d, Math.abs(t.cx - a.C));
    if (a.Rtight) d = Math.min(d, Math.abs(t.cx + t.w / 2 - a.R));
    return d;
  };
  const assign = t => {
    // nearest tight anchor among this column and its neighbours, else header bounds
    let k = bounds.findIndex(b => inCol(t, b));
    if (k < 0) k = t.cx >= right ? bounds.length - 1 : t.cx < bounds[0].left && anchorDist(t, anchors[0]) < h * 0.5 ? 0 : -1;
    if (k < 0) return null;
    let best = k, bestD = anchorDist(t, anchors[k]);
    for (const j of [k - 1, k + 1]) {
      if (j < 0 || j >= anchors.length) continue;
      const d = anchorDist(t, anchors[j]);
      if (d < bestD - h * 0.2 && d < h * 0.5) { best = j; bestD = d; }
    }
    return { b: bounds[best], d: bestD };
  };
  // accept later blocks only while they still line up with the columns
  const kept = blocks[0].items.slice();
  for (let k = 1; k < blocks.length; k++) {
    const bl = blocks[k];
    if (bl.gap > pitch * 30) break;
    const aligned = bl.items.filter(t => { const r = assign(t); return r && r.d < h * 0.5; }).length;
    if (aligned / bl.items.length < 0.7 || aligned < 2) break;
    kept.push(...bl.items);
  }
  // first column cells written left-aligned can start left of the header's reach: take those
  // that line up with the column's left edge
  const a0 = anchors[0];
  if (a0 && a0.Ltight && kept.length) {
    const yLow = Math.min(...kept.map(t => t.cy)) - pitch / 2;
    const span = bounds[0].right - bounds[0].left;
    for (const t of texts) {
      if (t.cx < bounds[0].left && t.cx >= bounds[0].left - span && t.cy < yTop && t.cy > Math.max(bottomLimit, yLow)
        && Math.abs(t.cx - t.w / 2 - a0.L) < h * 0.5 && !TWIST_RE.test(normalizeWord(t.text).replace(/[^A-Z]/g, ''))) kept.push(t);
    }
    kept.sort((p, q) => q.cy - p.cy);
  }
  // cluster into rows
  const rowsC = [];
  for (const t of kept) {
    const r = rowsC[rowsC.length - 1];
    if (r && r.top - t.cy < pitch * 0.5) { r.items.push(t); r.ys.push(t.cy); } else rowsC.push({ top: t.cy, items: [t], ys: [t.cy] });
  }
  const rows = [];
  let unassigned = 0;
  // rows written in another text size (a revision block or title under the table) are not wire rows
  const hBody = median(kept.map(t => t.h));
  for (const rc of rowsC) {
    if (hBody && rc.items.every(t => t.h > hBody * 1.35 || t.h < hBody * 0.65)) { unassigned += rc.items.length; continue; }
    const row = { tableId: hd.id || '', rowIndex: 0, from: '', to: '', color: '', size: '', type: '', code: '', twisted: false, note: '', x: 0, y: median(rc.ys) };
    let any = false;
    for (const t of rc.items.sort((a, b) => a.cx - b.cx)) {
      const r = assign(t);
      if (!r) { unassigned++; continue; }
      if (!r.b.key || r.b.key === 'ignore') continue;   // a column without a role (description, note): not read
      row[r.b.key] = row[r.b.key] ? row[r.b.key] + ' ' + t.text : t.text;
      if (r.b.key === 'from') row.x = t.cx;
      any = true;
    }
    if (!row.x) row.x = rc.items[0].cx;
    if (any) rows.push(row);
  }
  // a twisted note marks the two nearest rows (a twisted pair)
  const twistGroups = [];
  for (const n of notes) {
    const near = rows.map(r => ({ r, d: Math.abs(r.y - n.t.cy) })).filter(o => o.d < pitch * 1.6).sort((a, b) => a.d - b.d).slice(0, 2);
    if (!near.length) continue;
    near.forEach(o => (o.r.twisted = true));
    twistGroups.push(near.map(o => o.r));
  }
  twistGroups.forEach((g, k) => g.forEach(r => { r.twistGroup = k + 1; if (!r.note) r.note = 'TWISTED'; }));
  // a wire code with TWS names a twisted pair: TWS-3 = pair 3 (user's convention)
  for (const r of rows) {
    const m = /^TWS[\s\-_.]*(\d+)$/i.exec(String(r.code || '').trim());
    if (!m) continue;
    r.twisted = true; r.twistPair = `TWS-${m[1]}`;
    if (!r.note) r.note = 'TWISTED';
  }
  rows.forEach((r, k) => (r.rowIndex = k));
  // confidence
  const keys = new Set(cols.map(c => c.key).filter(k => k && k !== 'ignore'));
  let conf = 0.35;
  if (keys.has('from') && keys.has('to')) conf += 0.3;
  conf += 0.06 * [...keys].filter(k => !['from', 'to'].includes(k)).length;
  const addrCells = rows.flatMap(r => [r.from, r.to]).filter(Boolean);
  const addrLike = addrCells.length ? addrCells.filter(s => !/\s/.test(s) && s.length <= 24).length / addrCells.length : 0;
  const full = rows.filter(r => r.from && r.to).length;
  if (rows.length) conf *= (0.6 + 0.4 * (full / rows.length)) * (0.5 + 0.5 * addrLike);
  if (rows.length < 2) conf *= 0.6;
  if (!hd.manual && keys.size <= 2 && addrLike < 0.5) return null; // e.g. a parts list that mentions "konnektör"
  const allY = kept.map(t => t.cy);
  const bbox = [left, Math.min(...allY) - pitch / 2, right, hd.headerTop];
  return {
    id: hd.id || '', title: hd.title || '', bbox, confidence: Math.min(1, Math.round(conf * 100) / 100),
    columns: cols.map(c => ({ key: c.key, header: c.header, x: c.x, x0: c.x0, x1: c.x1 })),
    rows, h, pitch, headerTop: hd.headerTop, headerBottom: hd.headerBottom, unassigned,
  };
}

function uniqSorted(a) {
  const s = a.slice().sort((x, y) => y - x);
  const out = [];
  for (const v of s) if (!out.length || Math.abs(out[out.length - 1] - v) > 1e-6) out.push(v);
  return out;
}

// tables made of block inserts whose attribute tags name the columns (FROM, TO, COLOR ...)
function findAttributeTables(inserts, offset) {
  const byName = new Map();
  for (const ins of inserts) {
    const roles = {};
    for (const a of ins.attribs) {
      let r = headerRole(a.tag || '');
      if (r === 'addr') r = roles.from == null ? 'from' : 'to';
      if (r && r !== 'neutral' && roles[r] == null) roles[r] = a;
    }
    if (roles.from && roles.to) {
      if (!byName.has(ins.name)) byName.set(ins.name, []);
      byName.get(ins.name).push(roles);
    }
  }
  const tables = [];
  let k = offset;
  for (const [name, list] of byName) {
    if (list.length < 2) continue;
    k++;
    const id = 'B' + k;
    list.sort((a, b) => b.from.cy - a.from.cy || a.from.cx - b.from.cx);
    const keys = COLUMN_KEYS.filter(key => list.some(r => r[key]));
    const rows = list.map((r, i) => {
      const row = { tableId: id, rowIndex: i, twisted: false, note: '', x: r.from.cx, y: r.from.cy };
      for (const key of COLUMN_KEYS) row[key] = r[key] ? r[key].text : '';
      return row;
    });
    const xs = list.flatMap(r => Object.values(r).map(a => a.cx)), ys = list.flatMap(r => Object.values(r).map(a => a.cy));
    tables.push({
      id, title: 'Blok: ' + name, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], confidence: 0.9,
      columns: keys.map(key => ({ key, header: (list[0][key] && list[0][key].tag) || key, x: list[0][key] ? list[0][key].cx : 0 })),
      rows, h: 1, pitch: 1, headerTop: Math.max(...ys), headerBottom: Math.max(...ys), fromBlocks: true,
    });
  }
  return tables;
}

function publicTable(t) {
  return {
    id: t.id, title: t.title, bbox: t.bbox.map(round), confidence: t.confidence,
    columns: t.columns.filter(c => c.key !== 'ignore').map(c => ({ key: c.key, header: c.header, x: round(c.x) })),
    rows: t.rows.map(r => ({
      tableId: t.id, rowIndex: r.rowIndex, from: r.from || '', to: r.to || '', color: r.color || '', size: r.size || '',
      type: r.type || '', code: r.code || '', twisted: !!r.twisted, note: r.note || '', x: round(r.x), y: round(r.y),
      ...(r.twistGroup ? { twistGroup: r.twistGroup } : {}),
      ...(r.twistPair ? { twistPair: r.twistPair } : {}),
    })),
  };
}
