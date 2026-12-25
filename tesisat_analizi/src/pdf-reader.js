// Reads a vector PDF (a CAD program's "Print as PDF") into the parser's normalized drawing shape,
// so the same table detection (parser.js analyzeDrawing) runs on it.
// pdf.js does the heavy PDF parsing in its own Web Worker; this module only converts its output.
// readPdf(bytes, {onProgress}) -> { drawing, warnings, pages }   (throws a Turkish Error for scanned / empty PDFs)

const PDFJS_URL = new URL('../vendor/pdfjs/pdf.min.js?v=v1.10.13', import.meta.url).href;
const PDFJS_WORKER_URL = new URL('../vendor/pdfjs/pdf.worker.min.js?v=v1.10.13', import.meta.url).href;
const MAX_SEGMENTS = 600000;
const CAP = 0.7; // CAD text height (cap height) ≈ 0.7 × PDF font size

let libPromise = null;
function loadPdfjs() {
  if (!libPromise) {
    libPromise = import(PDFJS_URL).then((m) => { m.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL; return m; });
    libPromise.catch(() => { libPromise = null; });
  }
  return libPromise;
}

const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
  A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
const ap = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
const r3 = (v) => Math.round(v * 1000) / 1000;

export async function readPdf(bytes, { onProgress, pdfjsLib } = {}) {
  const progress = onProgress || (() => {});
  const pdfjs = pdfjsLib || await loadPdfjs();
  const OPS = pdfjs.OPS;
  progress('PDF açılıyor…');
  let doc, task;
  try {
    task = pdfjs.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false });
    doc = await task.promise;
  } catch (e) {
    if (e && e.name === 'PasswordException') throw new Error('PDF şifreli. Şifresiz bir kopya ile deneyin.');
    throw new Error('PDF açılamadı: ' + ((e && e.message) || e));
  }
  const warnings = [];
  const model = [];
  let numPages = 0;
  let xOff = 0, nText = 0, nImages = 0, nSeg = 0, cut = false;
  try {
    numPages = doc.numPages;
    for (let p = 1; p <= doc.numPages; p++) {
      progress(`PDF sayfa ${p}/${doc.numPages} okunuyor…`);
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      // viewport.transform maps PDF space to a y-down page (handles /Rotate and the page origin); flip back to y-up
      const P = mul([1, 0, 0, -1, xOff, vp.height], vp.transform);
      const layer = doc.numPages > 1 ? `PDF sayfa ${p}` : 'PDF';

      const tc = await page.getTextContent();
      for (const it of tc.items) {
        const s = it.str && it.str.replace(/\s+/g, ' ').trim();
        if (!s) continue;
        const T = mul(P, it.transform);
        const fs = Math.hypot(T[2], T[3]);
        if (!(fs > 0)) continue;
        const h = fs * CAP;
        const scaleX = Math.hypot(P[0], P[1]) || 1;
        const lead = it.str.length - it.str.trimStart().length;
        const width = (it.width || 0) * scaleX * (s.length / Math.max(1, it.str.length));
        const rot = Math.atan2(T[1], T[0]) * 180 / Math.PI;
        // shift the anchor past leading spaces
        const ux = T[0] / (Math.hypot(T[0], T[1]) || 1), uy = T[1] / (Math.hypot(T[0], T[1]) || 1);
        const skip = lead ? (it.width || 0) * scaleX * lead / it.str.length : 0;
        const wf = width > 0 ? width / (s.length * h * 0.78) : 1;
        model.push({ kind: 'text', text: s, x: T[4] + ux * skip, y: T[5] + uy * skip, h, rot, wf, halign: 0, valign: 0, layer });
        nText++;
      }

      const ol = await page.getOperatorList();
      const stack = [];
      let ctm = [1, 0, 0, 1, 0, 0];
      for (let i = 0; i < ol.fnArray.length; i++) {
        const fn = ol.fnArray[i], args = ol.argsArray[i];
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
        else if (fn === OPS.transform) ctm = mul(ctm, args);
        else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm); if (args && args[0]) ctm = mul(ctm, args[0]); }
        else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
        else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject) nImages++;
        else if (fn === OPS.constructPath && !cut) {
          if (args[0] === OPS.endPath) continue; // clip-only path, not drawn
          const data = args[1] && args[1][0];
          if (!data || typeof data.length !== 'number') continue;
          const M = mul(P, ctm);
          let pts = [], start = null, cx = 0, cy = 0;
          const flush = (closed) => { if (pts.length > 1) { model.push({ kind: 'line', pts, closed, layer }); nSeg += pts.length; } pts = []; };
          for (let k = 0; k < data.length;) {
            const op = data[k++];
            if (op === 0) { flush(false); cx = data[k++]; cy = data[k++]; start = [cx, cy]; pts.push(ap(M, cx, cy).map(r3)); }
            else if (op === 1) { cx = data[k++]; cy = data[k++]; pts.push(ap(M, cx, cy).map(r3)); }
            else if (op === 2) { k += 4; cx = data[k++]; cy = data[k++]; pts.push(ap(M, cx, cy).map(r3)); } // curve: keep end point (preview only)
            else if (op === 3) { k += 2; cx = data[k++]; cy = data[k++]; pts.push(ap(M, cx, cy).map(r3)); }
            else if (op === 4) { if (start) pts.push(ap(M, start[0], start[1]).map(r3)); flush(false); }
            else break;
          }
          flush(false);
          if (nSeg > MAX_SEGMENTS) { cut = true; warnings.push('PDF çok fazla çizgi içeriyor; önizlemede bir kısmı gösterilmiyor.'); }
        }
      }
      xOff += vp.width * 1.05;
      page.cleanup();
    }
  } finally {
    task.destroy();
  }
  if (nText < 10) {
    if (nImages) throw new Error('Bu PDF taranmış veya resim olarak kaydedilmiş görünüyor; içinde okunabilir yazı yok. CAD programında "Yazdır → PDF" ile vektör PDF alın ya da DWG/DXF kullanın.');
    throw new Error('PDF\'te okunabilir yazı bulunamadı (yazılar çizgiye çevrilmiş olabilir). DWG/DXF kullanın ya da PDF\'i yazılar metin kalacak şekilde alın.');
  }
  if (nImages && nText < 200) warnings.push('PDF\'te resimler var; resim içindeki yazılar okunamaz.');
  return { drawing: { model, paper: [], blocks: new Map(), blockByHandle: new Map() }, warnings, pages: numPages };
}
