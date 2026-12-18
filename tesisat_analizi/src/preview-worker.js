// Paints the drawing preview on an OffscreenCanvas, off the page's main thread.
import { paint } from './draw.js';

let canvas = null, ctx = null, scene = null, view = null, pending = false;
const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(f, 16);

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') { canvas = m.canvas; ctx = canvas.getContext('2d'); }
  else if (m.type === 'scene') scene = m.scene;
  else if (m.type === 'view') {
    view = m.view;
    const W = Math.round(view.w * view.dpr), H = Math.round(view.h * view.dpr);
    if (canvas && (canvas.width !== W || canvas.height !== H)) { canvas.width = W; canvas.height = H; }
  }
  if (pending || !ctx) return;
  pending = true;
  raf(() => { pending = false; if (view) paint(ctx, scene, view); });
};
