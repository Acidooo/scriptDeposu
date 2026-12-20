// Drawing preview painter. Used inside preview-worker.js (OffscreenCanvas, off the main thread)
// and, where OffscreenCanvas is not available, directly on the page.
//
// scene: { lines: Float64Array [x0,y0,x1,y1, ...], fills: [{rings:[[x,y,...]], box:[x0,y0,x1,y1]}], texts: [{text,x,y,h,w,rot}], medianTextH }
// view:  { w, h, dpr, scale, cx, cy, tables:[{id,title,bbox,confidence,excluded}], selTable,
//          marks:[{x,y,severity}], focusMark:[x,y]|null, guides:{bbox, cols:[{i,x,x0,x1,key,label}], hot}|null,
//          region:[x0,y0,x1,y1]|null, route:{segs:[[x0,y0,x1,y1,colours?]], pts:[{x,y,label,kind}]}|null (pin trace, ui-trace.js;
//          colours = the wire's hex colours, stripes after the first) }

export const LOW_CONF = 0.6;
// row mark colours: check severities, and revision compare (ui-diff.js)
const MARK_COLOR = { error: '#ff0022', info: '#00a2ff', warn: '#ff8a00', 'diff-added': '#00b830', 'diff-removed': '#ff0022', 'diff-changed': '#b000ff', 'diff-same': '#9aa3ae', trace: '#00c8c8', find: '#e6007a' };

export function normBox(b) { return [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])]; }
export function textW(t) { return t.w > 0 ? t.w : String(t.text ?? '').length * (t.h || 1) * 0.6; }

export function makeScene(data) {
  let lines;
  if (data.linesFlat instanceof Float64Array && data.linesFlat.length) {
    // already flat (parser worker): copy, because the scene's buffer is handed to the preview worker
    lines = data.linesFlat.slice();
  } else {
    lines = new Float64Array(data.lines.length * 4);
    data.lines.forEach((l, i) => { lines[i * 4] = l[0]; lines[i * 4 + 1] = l[1]; lines[i * 4 + 2] = l[2]; lines[i * 4 + 3] = l[3]; });
  }
  const texts = data.texts.map((t) => ({ text: String(t.text), x: t.x, y: t.y, h: t.h, w: t.w, rot: t.rot }));
  const hs = texts.map((t) => t.h).filter((h) => h > 0).sort((a, b) => a - b);
  // solid fills (SOLID entities, solid hatches) with their bounding box for culling
  const fills = (data.fills || []).map((rings) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of rings) for (let i = 0; i + 1 < r.length; i += 2) { const x = r[i], y = r[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return { rings, box: [x0, y0, x1, y1] };
  }).filter((f) => Number.isFinite(f.box[0]));
  return { lines, fills, texts, medianTextH: hs.length ? hs[hs.length >> 1] : 1 };
}

export function paint(ctx, scene, v) {
  ctx.setTransform(v.dpr || 1, 0, 0, v.dpr || 1, 0, 0);
  ctx.clearRect(0, 0, v.w, v.h);
  if (!scene) return;
  const s = v.scale, ox = v.w / 2 - v.cx * s, oy = v.h / 2 + v.cy * s;
  const X = (x) => x * s + ox, Y = (y) => oy - y * s;
  const vx0 = -ox / s, vx1 = (v.w - ox) / s, vy1 = oy / s, vy0 = (oy - v.h) / s;

  // solid fills, under the lines
  if (scene.fills && scene.fills.length) {
    ctx.fillStyle = '#6f7a88'; ctx.beginPath();
    for (const f of scene.fills) {
      const b = f.box;
      if (b[2] < vx0 || b[0] > vx1 || b[3] < vy0 || b[1] > vy1) continue;
      for (const r of f.rings) {
        if (r.length < 6) continue;
        ctx.moveTo(X(r[0]), Y(r[1]));
        for (let i = 2; i + 1 < r.length; i += 2) ctx.lineTo(X(r[i]), Y(r[i + 1]));
        ctx.closePath();
      }
    }
    ctx.fill('evenodd');
  }

  // lines
  const L = scene.lines;
  const tiny = 0.33 / s;
  ctx.strokeStyle = '#6f7a88'; ctx.lineWidth = 0.6; ctx.beginPath();
  for (let i = 0; i < L.length; i += 4) {
    const x0 = L[i], y0 = L[i + 1], x1 = L[i + 2], y1 = L[i + 3];
    if ((x0 > x1 ? x0 : x1) < vx0 || (x0 < x1 ? x0 : x1) > vx1 || (y0 > y1 ? y0 : y1) < vy0 || (y0 < y1 ? y0 : y1) > vy1) continue;
    if (Math.abs(x1 - x0) < tiny && Math.abs(y1 - y0) < tiny) continue; // shorter than a third of a pixel
    ctx.moveTo(X(x0), Y(y0)); ctx.lineTo(X(x1), Y(y1));
  }
  ctx.stroke();

  // texts: x,y is the text centre, rot in degrees; drawn only when readable
  ctx.fillStyle = '#2b3440'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  let lastPx = -1;
  const mh = scene.medianTextH || 1;
  if (mh * s * 4 >= 3.5) {
    for (const t of scene.texts) {
      const th = t.h || mh;
      const px = th * s;
      if (px < 3.5) continue;
      const half = Math.max(textW(t), th) / 2;
      if (t.x - half > vx1 || t.x + half < vx0 || t.y - half > vy1 || t.y + half < vy0) continue;
      const fpx = Math.round(px * 10) / 10;
      if (fpx !== lastPx) { ctx.font = `${fpx}px system-ui, sans-serif`; lastPx = fpx; }
      const rot = ((Number(t.rot) || 0) % 360 + 360) % 360;
      if (rot > 0.5 && rot < 359.5) {
        ctx.save(); ctx.translate(X(t.x), Y(t.y)); ctx.rotate(-rot * Math.PI / 180); ctx.fillText(t.text, 0, 0); ctx.restore();
      } else ctx.fillText(t.text, X(t.x), Y(t.y));
    }
  }
  ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';

  // tables
  for (const t of v.tables || []) {
    if (!t.bbox) continue;
    const [x0, y0, x1, y1] = normBox(t.bbox);
    const a = X(x0), b = Y(y1), c = X(x1), e = Y(y0);
    const sel = v.selTable === String(t.id);
    const low = t.confidence < LOW_CONF;
    ctx.strokeStyle = sel ? '#0057ff' : t.excluded ? '#9aa3ae' : low ? '#ff8a00' : '#00b830';
    ctx.lineWidth = sel ? 3 : 2;
    ctx.setLineDash(low || t.excluded ? [6, 4] : []);
    ctx.strokeRect(a, b, c - a, e - b);
    ctx.setLineDash([]);
    if (sel) { ctx.fillStyle = 'rgba(31,111,235,.06)'; ctx.fillRect(a, b, c - a, e - b); }
    const label = `${t.title} · %${Math.round(t.confidence * 100)}${t.excluded ? ' · dahil değil' : ''}`;
    ctx.font = '600 12px system-ui, sans-serif';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = ctx.strokeStyle; ctx.fillRect(a, b - 18, tw + 10, 18);
    ctx.fillStyle = '#fff'; ctx.fillText(label, a + 5, b - 5);
  }

  // column bands (mapping dialog)
  if (v.guides) {
    const { bbox, cols, hot } = v.guides;
    const [, y0, , y1] = normBox(bbox);
    for (const g of cols) {
      const sx0 = X(g.x0 ?? g.x), sx1 = X(g.x1 ?? g.x), sy0 = Y(y1), sy1 = Y(y0);
      const col = g.i === hot ? '207,34,46' : g.key ? '31,111,235' : '120,130,140';
      ctx.fillStyle = `rgba(${col},${g.i === hot ? 0.18 : 0.08})`;
      ctx.fillRect(sx0, sy0, Math.max(2, sx1 - sx0), sy1 - sy0);
      ctx.strokeStyle = `rgb(${col})`; ctx.lineWidth = g.i === hot ? 2 : 1;
      ctx.strokeRect(sx0, sy0, Math.max(2, sx1 - sx0), sy1 - sy0);
      if (g.label) { ctx.font = '600 11px system-ui, sans-serif'; ctx.fillStyle = `rgb(${col})`; ctx.fillText(g.label, sx0 + 2, sy0 + 12); }
    }
  }
  if (v.region) {
    const [x0, y0, x1, y1] = normBox(v.region);
    const a = X(x0), b = Y(y1), c = X(x1), e = Y(y0);
    ctx.fillStyle = 'rgba(31,111,235,.08)'; ctx.fillRect(a, b, c - a, e - b);
    ctx.strokeStyle = '#0057ff'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 3]); ctx.strokeRect(a, b, c - a, e - b); ctx.setLineDash([]);
  }
  if (v.route) paintRoute(ctx, v.route, X, Y);
  // row marks
  ctx.lineWidth = 2;
  for (const m of v.marks || []) {
    const sx = X(m.x), sy = Y(m.y);
    if (sx < -20 || sy < -20 || sx > v.w + 20 || sy > v.h + 20) continue;
    ctx.strokeStyle = MARK_COLOR[m.severity] || '#ff8a00';
    ctx.beginPath(); ctx.arc(sx, sy, 7, 0, Math.PI * 2); ctx.stroke();
  }
  if (v.focusMark) {
    ctx.strokeStyle = '#0057ff'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(X(v.focusMark[0]), Y(v.focusMark[1]), 10, 0, Math.PI * 2); ctx.stroke();
  }
}

// Pin trace: dashed lines from the traced pin to every connector, splice and ground point it reaches, with labels.
function paintRoute(ctx, r, X, Y) {
  ctx.save();
  ctx.lineCap = 'round';
  for (const s of r.segs || []) {
    const cols = Array.isArray(s[4]) ? s[4] : [];
    ctx.beginPath(); ctx.moveTo(X(s[0]), Y(s[1])); ctx.lineTo(X(s[2]), Y(s[3]));
    if (!cols.length) { ctx.strokeStyle = 'rgba(0,200,200,.9)'; ctx.lineWidth = 2.5; ctx.setLineDash([8, 5]); ctx.stroke(); ctx.setLineDash([]); continue; }
    // the wire in its own colour: grey outline (keeps black and white visible), base colour, second colour as stripes
    ctx.strokeStyle = '#6e6e6e'; ctx.lineWidth = 7; ctx.stroke();
    ctx.strokeStyle = cols[0]; ctx.lineWidth = 5; ctx.stroke();
    if (cols[1]) { ctx.strokeStyle = cols[1]; ctx.setLineDash([7, 7]); ctx.lineCap = 'butt'; ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'round'; }
  }
  ctx.font = '600 12px system-ui, sans-serif';
  for (const p of r.pts || []) {
    const sx = X(p.x), sy = Y(p.y), start = p.kind === 'start';
    ctx.fillStyle = start ? '#00c8c8' : p.kind === 'splice' ? '#b000ff' : p.kind === 'ground' ? '#1a1a1a' : '#00b830';
    if (p.kind === 'splice') {
      // splice = inverted T (⊥) in purple, white halo so it stays visible on the drawing
      const T = () => { ctx.beginPath(); ctx.moveTo(sx, sy - 7); ctx.lineTo(sx, sy + 6); ctx.moveTo(sx - 7, sy + 6); ctx.lineTo(sx + 7, sy + 6); };
      ctx.lineCap = 'square'; T(); ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 7; ctx.stroke();
      T(); ctx.strokeStyle = '#b000ff'; ctx.lineWidth = 3.5; ctx.stroke(); ctx.lineCap = 'round';
    } else { ctx.beginPath(); ctx.arc(sx, sy, start ? 8 : 6, 0, Math.PI * 2); ctx.fill(); }
    if (p.label) {
      const w = ctx.measureText(p.label).width;
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(sx + 9, sy - 9, w + 6, 16);
      ctx.fillStyle = '#0b3d3d'; ctx.fillText(p.label, sx + 12, sy + 3);
    }
  }
  ctx.restore();
}
