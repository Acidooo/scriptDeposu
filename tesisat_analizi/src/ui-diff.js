// "Revizyon" tab: compare two open harness files (old / new) with diff.js.
// Wired into ui.js through initDiff(ctx); all DOM for the tab lives here and in index.html (#pane-diff).
import { fold } from './fold.js?v=v1.10.14';
import { diffHarness, diffSheets, FIELD_LABEL } from './diff.js?v=v1.10.14';

const STATUS_LABEL = { added: 'Eklendi', removed: 'Silindi', changed: 'Değişti', same: 'Aynı' };
const BY_LABEL = { code: 'kablo kodu ile eşleşti', ends: 'iki ucu ile eşleşti', oneEnd: 'tek ucu ile eşleşti', same: 'aynı kablo' };
const COLS = ['from', 'to', 'color', 'size', 'type', 'code'];

export function initDiff(ctx) {
  const { docs, getCur, selectDoc, preview, esc, setStatus, saveBytes, buildXlsx } = ctx;
  const $ = (s) => document.querySelector(s);
  const st = { old: null, neu: null, tab: false, show: { added: true, removed: true, changed: true, same: false }, q: '', focus: null, memo: null };
  const rowsOf = (d) => (d?.rows?.length ? d.rows : (d?.result?.tables || []).flatMap((t) => t.rows || []));

  function pickDefaults() {
    if (!docs.includes(st.old)) st.old = null;
    if (!docs.includes(st.neu)) st.neu = null;
    if (docs.length < 2) return;
    if (!st.neu) st.neu = docs.filter((d) => d !== st.old).at(-1);
    if (!st.old) st.old = docs.filter((d) => d !== st.neu).at(-1);
  }
  function diff() {
    if (!st.old || !st.neu || st.old === st.neu) return null;
    const ra = rowsOf(st.old), rb = rowsOf(st.neu);
    const m = st.memo;
    if (m && m.a === st.old && m.b === st.neu && m.ra === ra && m.rb === rb && m.la === ra.length && m.lb === rb.length) return m.d;
    const d = diffHarness(ra, rb, { oldConnectors: st.old.result?.connectors, newConnectors: st.neu.result?.connectors });
    st.memo = { a: st.old, b: st.neu, ra, rb, la: ra.length, lb: rb.length, d };
    return d;
  }
  const entries = (d) => [...d.changed, ...d.added, ...d.removed, ...(st.show.same ? d.same : [])];

  function renderSelects() {
    // the file chosen on one side is greyed out on the other, so old and new can never be the same file
    const opts = (sel, other) => docs.map((d, i) => `<option value="${i}" ${d === sel ? 'selected' : ''}${docs.length > 1 && d === other ? ' disabled' : ''}>${esc(d.fileName)}${docs.length > 1 && d === other ? (other === st.old ? ' (eski)' : ' (yeni)') : ''}</option>`).join('') || '<option>Dosya yok</option>';
    $('#diffOld').innerHTML = opts(st.old, st.neu); $('#diffNew').innerHTML = opts(st.neu, st.old);
    $('#diffOld').disabled = $('#diffNew').disabled = docs.length < 2;
  }

  function cellHtml(e, k) {
    const r = e.new || e.old;
    const f = e.fields?.find((x) => x.key === k);
    if (f) return `<td class="dchg" title="${esc(`${f.old || '(boş)'} → ${f.new || '(boş)'}`)}"><del>${esc(f.old || '∅')}</del> ${esc(f.new || '∅')}</td>`;
    return `<td>${esc(r[k])}</td>`;
  }

  function render() {
    pickDefaults();
    renderSelects();
    const box = $('#diffBox');
    const badge = $('#diffCount');
    const d = diff();
    $('#diffXlsBtn').disabled = !d;
    $('#diffShowBtn').disabled = !d;
    const cur = getCur();
    $('#diffShowBtn').textContent = cur === st.old ? 'Çizimde: eski (yeniye geç)' : cur === st.neu ? 'Çizimde: yeni (eskiye geç)' : 'Çizimde göster';
    if (!d) {
      badge.textContent = '0'; badge.className = 'badge';
      for (const k of ['added', 'removed', 'changed', 'same']) $(`#dc-${k}`).textContent = '';
      box.innerHTML = `<div class="note info">${docs.length < 2
        ? 'Karşılaştırmak için ikinci dosyayı açın (ör. aynı tesisatın eski ve yeni revizyonu). Dosyaları birlikte sürükleyebilirsiniz.'
        : 'Eski ve yeni için iki farklı dosya seçin.'}</div>`;
      return;
    }
    const s = d.stats;
    const n = s.added + s.removed + s.changed;
    badge.textContent = n; badge.className = 'badge' + (n ? ' warn' : ' ok');
    for (const k of ['added', 'removed', 'changed', 'same']) $(`#dc-${k}`).textContent = `(${s[k]})`;
    const q = fold(st.q);
    const match = (e) => !q || [e.old, e.new].some((r) => r && COLS.some((k) => fold(r[k]).includes(q)));
    const list = entries(d).filter((e) => st.show[e.status] && match(e));
    const c = d.connectors;
    const connHtml = (c.added.length || c.removed.length || c.changed.length) ? `<details class="dconn" ${c.added.length + c.removed.length ? 'open' : ''}><summary>Konnektör / nokta: ${c.added.length} eklendi, ${c.removed.length} kaldırıldı, ${c.changed.length} pin değişikliği</summary>
      <div>${c.added.map((x) => `<span class="dtag added" title="${esc(x.description || '')}">+ ${esc(x.name)}</span>`).join('')}
      ${c.removed.map((x) => `<span class="dtag removed" title="${esc(x.description || '')}">− ${esc(x.name)}</span>`).join('')}</div>
      ${c.changed.length ? `<div class="muted" style="margin-top:4px">${c.changed.map((x) => `<b>${esc(x.name)}</b>${x.pinsAdded.length ? ` +pin ${esc(x.pinsAdded.join(', '))}` : ''}${x.pinsRemoved.length ? ` −pin ${esc(x.pinsRemoved.join(', '))}` : ''}${x.description ? ` açıklama: ${esc(x.description.old)} → ${esc(x.description.new)}` : ''}${x.parts ? ` parça no: ${x.parts.added.map((p) => '+' + esc(p)).concat(x.parts.removed.map((p) => '−' + esc(p))).join(', ')}` : ''}`).join(' · ')}</div>` : ''}
    </details>` : '';
    const extra = d.fields.filter((k) => !['from', 'to', 'color', 'size', 'type', 'code', 'twisted'].includes(k));
    const head = `<tr><th>Durum</th><th>Satır (eski → yeni)</th>${COLS.map((k) => `<th>${esc(FIELD_LABEL[k])}</th>`).join('')}<th>Diğer</th></tr>`;
    const MAX = 2000;
    const body = list.slice(0, MAX).map((e, i) => {
      const pos = (r) => (r ? `${esc(r.tableId)}#${esc(r.rowIndex)}` : '–');
      const other = (e.fields || []).filter((f) => !COLS.includes(f.key)).map((f) => `${esc(FIELD_LABEL[f.key] || f.key)}: ${esc(f.old || '∅')} → ${esc(f.new || '∅')}`);
      if (e.swapped) other.push('<span class="muted">uçlar ters yazılmış</span>');
      return `<tr class="d-${e.status} ${st.focus === e ? 'sel' : ''}" data-i="${i}" title="${esc(BY_LABEL[e.by] || '')}"><td><span class="dtag ${e.status}">${STATUS_LABEL[e.status]}</span></td>
        <td>${pos(e.old)} → ${pos(e.new)}</td>${COLS.map((k) => cellHtml(e, k)).join('')}<td>${other.join(' · ')}</td></tr>`;
    }).join('');
    st.list = list;
    const notes = [];
    if (s.swapped) notes.push(`${s.swapped} kablonun 1. ve 2. adresi yer değiştirmiş; bunlar fark sayılmadı.`);
    if (!extra.length) notes.push('Kablo uzunlukları ve konnektör/pin/terminal parça numaraları henüz okunmuyor, bu yüzden karşılaştırmada yok.');
    box.innerHTML = connHtml + (notes.length ? `<div class="note info">${notes.map(esc).join('<br>')}</div>` : '') +
      (list.length ? `<table class="grid" id="diffTable"><thead>${head}</thead><tbody>${body}</tbody></table>` : `<div class="note info">${n ? 'Filtreye uyan satır yok.' : 'İki revizyon arasında kablo farkı yok.'}</div>`) +
      (list.length > MAX ? `<div class="note">İlk ${MAX} satır gösteriliyor (${list.length}).</div>` : '');
  }

  // where an entry's wire sits in a document (null when it is not in that one)
  const rowIn = (e, doc) => (doc === st.old ? e.old : doc === st.neu ? e.new : null);
  async function showEntry(e, prefer) {
    const target = prefer || (e.status === 'removed' ? st.old : e.status === 'added' ? st.neu : (getCur() === st.old ? st.old : st.neu));
    if (getCur() !== target) await selectDoc(target);
    const r = rowIn(e, target);
    if (r && Number.isFinite(Number(r.x)) && Number.isFinite(Number(r.y))) preview.focus(Number(r.x), Number(r.y));
    else if (!r) setStatus(e.status === 'removed' ? 'Bu kablo yeni revizyonda yok.' : 'Bu kablo eski revizyonda yok.');
  }

  $('#diffOld').onchange = (e) => { if (docs[Number(e.target.value)] === st.neu) return render(); st.old = docs[Number(e.target.value)]; st.focus = null; render(); ctx.updateMarks(); };
  $('#diffNew').onchange = (e) => { if (docs[Number(e.target.value)] === st.old) return render(); st.neu = docs[Number(e.target.value)]; st.focus = null; render(); ctx.updateMarks(); };
  $('#diffSwapBtn').onclick = () => { [st.old, st.neu] = [st.neu, st.old]; st.focus = null; render(); ctx.updateMarks(); };
  $('#diffSearch').oninput = (e) => { st.q = e.target.value.trim(); render(); };
  for (const k of ['added', 'removed', 'changed', 'same']) $(`#dshow-${k}`).onchange = (e) => { st.show[k] = e.target.checked; render(); ctx.updateMarks(); };
  $('#diffShowBtn').onclick = async () => {
    const other = getCur() === st.old ? st.neu : st.old;
    if (st.focus && rowIn(st.focus, other)) await showEntry(st.focus, other);
    else { await selectDoc(other); }
  };
  $('#diffBox').addEventListener('click', (ev) => {
    const tr = ev.target.closest('tr[data-i]');
    if (!tr) return;
    const e = st.list[Number(tr.dataset.i)];
    st.focus = st.focus === e ? null : e;
    render(); ctx.updateMarks();
    if (st.focus) showEntry(e);
  });
  $('#diffXlsBtn').onclick = () => {
    const d = diff();
    if (!d) return;
    const base = (f) => f.fileName.replace(/\.(dwg|dxf|pdf|xlsx|csv|tsv|txt)$/i, '');
    try { saveBytes(buildXlsx(diffSheets(d, st.old.fileName, st.neu.fileName)), `revizyon_${base(st.old)}_${base(st.neu)}.xlsx`); setStatus('Revizyon farkı indirildi.'); }
    catch (err) { console.error(err); setStatus('Excel oluşturulamadı: ' + (err.message || err), true); }
  };

  return {
    render,
    onDocsChanged() { if (st.tab) render(); else { pickDefaults(); const d = diff(); const b = $('#diffCount'); const n = d ? d.stats.added + d.stats.removed + d.stats.changed : 0; b.textContent = n; b.className = 'badge' + (d ? (n ? ' warn' : ' ok') : ''); } },
    onTab(name) { st.tab = name === 'diff'; if (st.tab) render(); },
    // preview marks while the Revizyon tab is open and the shown file is one of the pair
    marksFor(doc) {
      if (!st.tab || !doc || (doc !== st.old && doc !== st.neu)) return null;
      const d = diff();
      if (!d) return null;
      const out = [];
      const list = st.focus ? [st.focus] : entries(d).filter((e) => st.show[e.status] && e.status !== 'same');
      for (const e of list) {
        const r = rowIn(e, doc);
        if (r && Number.isFinite(Number(r.x)) && Number.isFinite(Number(r.y))) out.push({ x: Number(r.x), y: Number(r.y), severity: 'diff-' + e.status });
      }
      return out;
    },
    // revision sheets for the main Excel export, when the exported file is part of the compared pair
    sheetsFor(doc) {
      const d = diff();
      return d && (doc === st.old || doc === st.neu) ? diffSheets(d, st.old.fileName, st.neu.fileName) : [];
    },
  };
}
