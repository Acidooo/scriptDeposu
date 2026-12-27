// Small legend under each tab: what the colours, tints and icons on that tab mean.
// Only what the tab really shows is listed; it is read from the tab's own content, so it follows the page as it changes.
// Items stay once seen for the open file (the pin table only draws the rows on screen), and reset when the file changes.

const row = (bg, label) => `<span class="lg"><i class="lgRow" style="background:${bg}"></i>${label}</span>`;
const chip = (html, label) => `<span class="lg">${html}${label}</span>`;
const dot = (c, label) => `<span class="lg"><i class="lgDot" style="background:${c}"></i>${label}</span>`;

const SEV_ROWS = [
  ['tr.err', row('var(--err-bg)', 'hatalı satır')],
  ['tr.warn', row('var(--warn-bg)', 'uyarılı satır')],
  ['tr.info', row('#d6eeff', 'bilgi')],
];
const SEV_DOTS = [
  ['.sevdot.error, .pinDot.error', dot('var(--err)', 'hata')],
  ['.sevdot.warn, .pinDot.warn, .pinDot:not(.error):not(.info)', dot('var(--warn)', 'uyarı')],
  ['.sevdot.info, .pinDot.info', dot('#00a2ff', 'bilgi')],
];
const POTS = [
  ['.pot-hi:not(.weak)', chip('<span class="pot pot-hi">12V</span>', 'besleme')],
  ['.sup-bat', chip('<span class="pot pot-hi sup-bat">12V akü</span>', 'sarı kablo (6 mm² altı): sürekli akü 12V (T30)')],
  ['.sup-ign', chip('<span class="pot pot-hi sup-ign">12V kontak</span>', 'kırmızı kablo (6 mm² altı): kontaktan sonra 12V (T15)')],
  ['.pot-gnd:not(.weak)', chip('<span class="pot pot-gnd">GND</span>', 'şase')],
  ['.pot-lo:not(.weak)', chip('<span class="pot pot-lo">5V</span>', 'düşük voltaj')],
  ['.pot-sw:not(.weak)', chip('<span class="pot pot-sw">K15</span>', 'anahtarlı')],
  ['.pot-other:not(.weak)', chip('<span class="pot pot-other">CAN</span>', 'diğer')],
  ['.pot.weak', chip('<span class="pot pot-hi weak">12V</span>', 'kesik çizgi: yalnız kablo renginden tahmin')],
  ['.pot-bad', chip('<span class="pot pot-bad">?</span>', 'voltaj çelişiyor')],
];
const KINDS = [
  ['tr.rk-splice', row('rgba(140, 90, 220, 0.18)', 'splice satırı')],
  ['tr.rk-fuse', row('rgba(230, 140, 20, 0.22)', 'sigorta kutusu')],
  ['tr.rk-relay', row('rgba(20, 160, 150, 0.2)', 'röle modülü')],
  ['.kIcon.k-bridge', chip('<span class="kIcon k-bridge">⇄</span>', 'tesisat geçişi')],
  ['.kIcon.k-splice', chip('<span class="kIcon k-splice">⊥</span>', 'splice')],
  ['.kIcon.k-fuse', chip('<span class="kIcon k-fuse">▬</span>', 'sigorta')],
  ['.kIcon.k-relay', chip('<span class="kIcon k-relay">▣</span>', 'röle')],
];
const SWATCH = ['.wsw', chip('<span class="wsw" style="background:#00b830"></span><span class="wsw" style="background:linear-gradient(135deg,#ffd600 50%,#00b830 50%)"></span>', 'kablo rengi (iki renkli: çizgili)')];

const PINFN = ['.pinFn', chip('<span class="pinFn">Besleme 12V</span>', 'pinin işlevi (pinout)')];
// controller pin groups (pinfn.js): one item per colour, shown only when the tab has such a pin
const PF = [['v12', '#ff0022', '12V besleme / kontak'], ['pgnd', '#000000', 'güç GND'], ['sgnd', '#6b6b6b', 'sinyal / sensör GND'],
  ['vss', '#ffc400', 'sensör besleme 5V / 10V'], ['in', '#0057ff', 'giriş'], ['hs', '#ff7a00', 'HS çıkış'], ['ls', '#b000ff', 'LS çıkış'],
  ['aout', '#a0522d', 'PWM / analog çıkış'], ['bus', '#00a651', 'CAN / LIN / Ethernet'], ['nc', '#c8c8c8', 'kullanılmıyor']]
  .map(([k, c, label]) => [`.pf-${k}, .pfc-${k}`, `<span class="lg"><i class="lgDot" style="background:${c};border-radius:2px${k === 'nc' ? ';border:1px dashed #999;background:transparent' : ''}"></i>pin: ${label}</span>`]);
const CATALOG = {
  pins: [...SEV_ROWS, ...SEV_DOTS, SWATCH, ...POTS, PINFN, ...PF],
  tables: [
    ['.card:not(.low)', row('#00b830', 'tablo bulundu')],
    ['.card.low', row('var(--warn)', 'tablo kontrol edilmeli')],
  ],
  checks: [...SEV_DOTS, PINFN, ...PF],
  summary: [...KINDS, ['.pinchip.multi', chip('<span class="pinchip multi">3</span>', 'pinde birden fazla kablo')],
    ['.pinchip[class*="p-pot-"]', chip('<span class="pinchip p-pot-hi">1</span>', 'alt çizgi: pinin voltajı')],
    ['.pinchip[class*="pfc-"]', chip('<span class="pinchip pfc-hs">1</span>', 'üst çizgi: pinin işlevi')], ...PF],
  trace: [...KINDS, ...SEV_ROWS, ...SEV_DOTS.slice(0, 3), SWATCH, ...POTS,
    ['.trIco.k-ground, .tag.ground', chip('<span class="tag ground">ŞASE</span>', 'şase noktası')],
    ['.tag.fuse', chip('<span class="tag fuse">SİGORTA</span>', 'sigorta pini')],
    ['.tag.relay', chip('<span class="tag relay">RÖLE</span>', 'röle pini')],
    ['.relayCard.warn', row('var(--warn-bg)', 'rölede 30 ile 87 aynı yere gidiyor')], ...PF],
  diff: [
    ['.dtag.added', chip('<span class="dtag added">eklendi</span>', 'yeni revizyonda var')],
    ['.dtag.removed', chip('<span class="dtag removed">silindi</span>', 'eski revizyonda vardı')],
    ['.dtag.changed', chip('<span class="dtag changed">değişti</span>', 'renk, kesit, kod ya da uç değişti')],
  ],
};

export function initLegends(root = document) {
  const seen = new Map(); // pane -> Set of catalog index
  let pending = false;
  const panes = Object.keys(CATALOG).map((k) => [k, root.getElementById?.(`pane-${k}`) || root.querySelector(`#pane-${k}`)]).filter(([, p]) => p);
  for (const [, p] of panes) {
    if (!p.querySelector(':scope > .paneLegend')) { const el = document.createElement('div'); el.className = 'paneLegend'; el.hidden = true; p.appendChild(el); }
  }
  function refresh() {
    pending = false;
    for (const [k, p] of panes) {
      if (!p.classList.contains('active')) continue;
      const s = seen.get(k) || new Set();
      CATALOG[k].forEach(([sel], i) => { try { if (p.querySelector(sel)) s.add(i); } catch (e) { /* bad selector */ } });
      seen.set(k, s);
      const el = p.querySelector(':scope > .paneLegend');
      const html = [...s].sort((a, b) => a - b).map((i) => CATALOG[k][i][1]).join('');
      if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; el.hidden = !html; }
    }
  }
  const schedule = () => { if (!pending) { pending = true; (window.requestAnimationFrame || setTimeout)(refresh); } };
  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver((list) => { if (list.some((m) => !m.target.closest?.('.paneLegend'))) schedule(); });
    for (const [, p] of panes) mo.observe(p, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  schedule();
  return { refresh: schedule, reset() { seen.clear(); schedule(); } };
}

// Legend for the drawing: what the rings and dots on the preview mean, for what is on it now.
const RING = (c, label) => `<span class="lg"><i class="lgRing" style="border-color:${c}"></i>${label}</span>`;
const PT = (c, label) => `<span class="lg"><i class="lgDot" style="background:${c}"></i>${label}</span>`;
export function drawLegendHtml(v) {
  const out = [];
  const tables = v.tables || [];
  if (tables.length) {
    out.push('<b>Tablolar:</b>');
    if (tables.some((t) => !t.excluded && !(t.confidence < 0.6))) out.push(`<span class="lg"><i class="lgBox" style="border-color:#00b830"></i>bulundu</span>`);
    if (tables.some((t) => !t.excluded && t.confidence < 0.6)) out.push(`<span class="lg"><i class="lgBox dashed" style="border-color:#ff8a00"></i>kontrol et</span>`);
    if (tables.some((t) => t.excluded)) out.push(`<span class="lg"><i class="lgBox" style="border-color:#9aa3ae"></i>hariç</span>`);
    if (v.selTable != null) out.push(`<span class="lg"><i class="lgBox" style="border-color:#0057ff"></i>seçili</span>`);
  }
  const sev = new Set((v.marks || []).map((m) => m.severity));
  const rings = [
    ['error', '#ff0022', 'hatalı satır'], ['warn', '#ff8a00', 'uyarı'], ['info', '#00a2ff', 'bilgi'],
    ['diff-added', '#00b830', 'eklenen kablo'], ['diff-removed', '#ff0022', 'silinen kablo'], ['diff-changed', '#b000ff', 'değişen kablo'],
    ['find', '#e6007a', 'arama sonucu'], ['trace', '#00c8c8', 'izlenen pin'],
  ].filter(([k]) => sev.has(k));
  if (rings.length) { out.push('<b>Halkalar:</b>'); for (const [, c, l] of rings) out.push(RING(c, l)); }
  const pts = v.route?.pts || [];
  if (pts.length) {
    out.push('<b>Pin izleme:</b>');
    if (pts.some((p) => p.kind === 'start')) out.push(PT('#00c8c8', 'başlangıç'));
    if (pts.some((p) => p.kind !== 'start' && p.kind !== 'splice' && p.kind !== 'ground')) out.push(PT('#00b830', 'konnektör'));
    if (pts.some((p) => p.kind === 'splice')) out.push('<span class="lg"><b style="color:#b000ff;display:inline-block;width:12px;text-align:center">⊥</b>splice</span>');
    if (pts.some((p) => p.kind === 'ground')) out.push(PT('#1a1a1a', 'şase'));
    out.push(`<span class="lg"><i class="lgLine"></i>kablo yolu, kendi renginde</span>`);
  }
  if (v.focusMark) out.push(RING('#0057ff', 'gösterilen yer'));
  return out.join('');
}
