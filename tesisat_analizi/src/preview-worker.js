// Paints the drawing preview on an OffscreenCanvas, off the page's main thread.
// While the user zooms or pans (view.interactive), a heavy drawing is shown as a scaled copy of the last
// full frame, and painted in full once the movement pauses, so the wheel stays smooth on large drawings.
import { paint } from './draw.js?v=v1.10.14';

let canvas = null, ctx = null, scene = null, view = null, pending = false;
let snap = null, snapView = null, lastPaintMs = 0, idleTimer = 0, snapping = false;
const SLOW_MS = 18;      // a full paint slower than this uses the scaled copy while moving
const SETTLE_MS = 140;   // full paint after this long without movement
const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(f, 16);

function dropSnap() { if (snap) { snap.close?.(); snap = null; snapView = null; } }

function fullPaint() {
  if (!ctx || !view) return;
  const t0 = performance.now();
  paint(ctx, scene, view);
  lastPaintMs = performance.now() - t0;
  const v = view;
  if (!snapping && self.createImageBitmap) {
    snapping = true;
    createImageBitmap(canvas).then((bm) => { dropSnap(); snap = bm; snapView = v; })
      .catch(() => {}).finally(() => { snapping = false; });
  }
}

function quickPaint() {
  // place the last full frame where its world coordinates fall in the new view
  const v = view, o = snapView, dpr = v.dpr || 1;
  const k = v.scale / o.scale;
  const left = v.w / 2 + (o.cx - o.w / 2 / o.scale - v.cx) * v.scale;
  const top = v.h / 2 - (o.cy + o.h / 2 / o.scale - v.cy) * v.scale;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, v.w, v.h);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(snap, left, top, o.w * k, o.h * k);
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') { canvas = m.canvas; ctx = canvas.getContext('2d'); }
  else if (m.type === 'scene') { scene = m.scene; dropSnap(); }
  else if (m.type === 'view') {
    view = m.view;
    const W = Math.round(view.w * view.dpr), H = Math.round(view.h * view.dpr);
    if (canvas && (canvas.width !== W || canvas.height !== H)) { canvas.width = W; canvas.height = H; dropSnap(); }
  }
  if (pending || !ctx) return;
  pending = true;
  raf(() => {
    pending = false;
    if (!view) return;
    clearTimeout(idleTimer);
    const quick = view.interactive && snap && snapView && lastPaintMs > SLOW_MS && snapView.w === view.w && snapView.h === view.h;
    if (quick) { quickPaint(); idleTimer = setTimeout(fullPaint, SETTLE_MS); }
    else fullPaint();
  });
};
