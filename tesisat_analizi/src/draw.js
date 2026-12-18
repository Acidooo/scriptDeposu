// Drawing preview painter. Used inside preview-worker.js (OffscreenCanvas, off the main thread)
// and, where OffscreenCanvas is not available, directly on the page.
//
// scene: { lines: Float64Array [x0,y0,x1,y1, ...], texts: [{text,x,y,h,w,rot}], medianTextH }
// view:  { w, h, dpr, scale, cx, cy, tables:[{id,title,bbox,confidence,excluded}], selTable,
//          marks:[{x,y,severity}], focusMark:[x,y]|null, guides:{bbox, cols:[{i,x,x0,x1,key,label}], hot}|null,
//          region:[x0,y0,x1,y1]|null, route:{segs:[[x0,y0,x1,y1]], pts:[{x,y,label,kind}]}|null (pin trace, ui-trace.js) }

export const LOW_CONF = 0.6;
// row mark colours: check severities, and revision compare (ui-diff.js)
const MARK_COLOR = { error: '#cf222e', info: '#4f86d9', warn: '#b7791f', 'diff-added': '#1a7f37', 'diff-removed': '#cf222e', 'diff-changed': '#8250df', 'diff-same': '#9aa3ae', trace: '#0a8f8f' };

export function normBox(b) { return [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])]; }
export function textW(t) { return t.w > 0 ? t.w : String(t.text ?? '').length * (t.h || 1) * 0.6; }

export function makeScene(data) {
  const lines = new Float64Array(data.lines.length * 4);
  data.lines.forEach((l, i) => { lines[i * 4] = l[0]; lines[i * 4 + 1] = l[1]; lines[i * 4 + 2] = l[2]; lines[i * 4 + 3] = l[3]; });
  const texts = data.texts.map((t) => ({ text: String(t.text), x: t.x, y: t.y, h: t.h, w: t.w, rot: t.rot }));
  const hs = texts.map((t) => t.h).filter((h) => h > 0).sort((a, b) => a - b);
  return { lines, texts, medianTextH: hs.length ? hs[hs.length >> 1] : 1 };
}

export function paint(ctx, scene, v) {
  ctx.setTransform(v.dpr || 1, 0, 0, v.dpr || 1, 0, 0);
  ctx.clearRect(0, 0, v.w, v.h);
  if (!scene) return;
  const s = v.scale, ox = v.w / 2 - v.cx * s, oy = v.h / 2 + v.cy * s;
  const X = (x) => x * s + ox, Y = (y) => oy - y * s;
  const vx0 = -ox / s, vx1 = (v.w - ox) / s, vy1 = oy / s, vy0 = (oy - v.h) / s;

  // lines
  const L = scene.lines;
  const tiny = 0.33 / s;
  ctx.strokeStyle = '#8a94a3'; ctx.lineWidth = 0.6; ctx.beginPath();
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
    ctx.strokeStyle = sel ? '#1f6feb' : t.excluded ? '#9aa3ae' : low ? '#b7791f' : '#1a7f37';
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
    ctx.strokeStyle = '#1f6feb'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 3]); ctx.strokeRect(a, b, c - a, e - b); ctx.setLineDash([]);
  }
  if (v.route) paintRoute(ctx, v.route, X, Y);
  // row marks
  ctx.lineWidth = 2;
  for (const m of v.marks || []) {
    const sx = X(m.x), sy = Y(m.y);
    if (sx < -20 || sy < -20 || sx > v.w + 20 || sy > v.h + 20) continue;
    ctx.strokeStyle = MARK_COLOR[m.severity] || '#b7791f';
    ctx.beginPath(); ctx.arc(sx, sy, 7, 0, Math.PI * 2); ctx.stroke();
  }
  if (v.focusMark) {
    ctx.strokeStyle = '#1f6feb'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(X(v.focusMark[0]), Y(v.focusMark[1]), 10, 0, Math.PI * 2); ctx.stroke();
  }
}

// Pin trace: dashed lines from the traced pin to every connector, splice and ground point it reaches, with labels.
function paintRoute(ctx, r, X, Y) {
  ctx.save();
  ctx.strokeStyle = 'rgba(10,143,143,.85)'; ctx.lineWidth = 2.5; ctx.setLineDash([8, 5]);
  for (const s of r.segs || []) { ctx.beginPath(); ctx.moveTo(X(s[0]), Y(s[1])); ctx.lineTo(X(s[2]), Y(s[3])); ctx.stroke(); }
  ctx.setLineDash([]);
  ctx.font = '600 12px system-ui, sans-serif';
  for (const p of r.pts || []) {
    const sx = X(p.x), sy = Y(p.y), start = p.kind === 'start';
    ctx.fillStyle = start ? '#0a8f8f' : p.kind === 'splice' ? '#8250df' : p.kind === 'ground' ? '#57606a' : '#1a7f37';
    ctx.beginPath(); ctx.arc(sx, sy, start ? 8 : 6, 0, Math.PI * 2); ctx.fill();
    if (p.label) {
      const w = ctx.measureText(p.label).width;
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(sx + 9, sy - 9, w + 6, 16);
      ctx.fillStyle = '#0b3d3d'; ctx.fillText(p.label, sx + 12, sy + 3);
    }
  }
  ctx.restore();
}
