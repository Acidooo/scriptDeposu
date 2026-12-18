// Synthetic parser output for UI work while parser.js is not ready.
// Made-up harness, NOT derived from any real drawing.

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const HEADERS = {
  from: '1. ADRES (FROM)', to: '2. ADRES (TO)', color: 'RENK (COLOR)',
  size: 'KABLO CAPI (WIRE SIZE)', type: 'KABLO TIPI (WIRE TYPE)', code: 'KABLO KODU (CABLE NUMBER)',
};
const WIDTH = { from: 32, to: 32, color: 14, size: 18, type: 18, code: 18 };
const COLORS = ['W', 'B', 'R', 'G', 'Y', 'Bl', 'Br', 'BlW', 'RW', 'GY'];
const SIZES = ['0,50mm', '0,75mm', '1,00mm', '1,50mm'];

export function mockResult() {
  const rnd = rng(42);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const texts = [], lines = [], tables = [];
  const TH = 2.5, RH = 5;

  // --- harness drawing (left part) ---
  const trunk = [[60, 420], [300, 430], [520, 400], [760, 420]];
  for (let i = 0; i < trunk.length - 1; i++) lines.push([...trunk[i], ...trunk[i + 1]]);
  for (let i = 1; i <= 24; i++) {
    const bx = 60 + (i % 12) * 60, up = i <= 12;
    const by = up ? 430 : 410;
    const ey = up ? 560 + rnd() * 160 : 280 - rnd() * 160;
    const ex = bx + (rnd() - 0.5) * 60;
    lines.push([bx, by, ex, ey]);
    const w = 24, h = 14;
    lines.push([ex - w / 2, ey, ex + w / 2, ey], [ex + w / 2, ey, ex + w / 2, ey + (up ? h : -h)],
      [ex + w / 2, ey + (up ? h : -h), ex - w / 2, ey + (up ? h : -h)], [ex - w / 2, ey + (up ? h : -h), ex - w / 2, ey]);
    texts.push({ text: `CN${i}`, x: ex - 8, y: ey + (up ? h + 3 : -h - 6), h: 4, layer: 'LABEL' });
  }
  for (let s = 1; s <= 8; s++) texts.push({ text: `S${s}`, x: 80 + s * 85, y: 440, h: 3, layer: 'LABEL' });
  // frame
  lines.push([0, 0, 1460, 0], [1460, 0, 1460, 841], [1460, 841, 0, 841], [0, 841, 0, 0]);
  texts.push({ text: 'MOCK HARNESS (ÖRNEK VERİ)', x: 1200, y: 20, h: 6, layer: 'TITLE' });

  // --- wire tables (right part) ---
  let code = 1001;
  const used = new Set();
  const addr = () => {
    for (;;) {
      const r = rnd();
      const a = r < 0.12 ? `M/S${1 + Math.floor(rnd() * 8)}`
        : r < 0.3 ? `C-M/CN${1 + Math.floor(rnd() * 6)}/${1 + Math.floor(rnd() * 12)}`
        : `M/CN${1 + Math.floor(rnd() * 24)}/${1 + Math.floor(rnd() * 16)}`;
      if (/\/S\d+$/.test(a) || !used.has(a)) { used.add(a); return a; }
    }
  };

  const specs = [
    { id: 'T1', order: ['from', 'to', 'color', 'size', 'type', 'code'], n: 70, conf: 0.93 },
    { id: 'T2', order: ['from', 'to', 'color', 'size', 'type', 'code'], n: 70, conf: 0.88 },
    { id: 'T3', order: ['code', 'from', 'to', 'size', 'color', 'type'], n: 45, conf: 0.42 },
  ];
  let x0 = 800;
  const top = 825;
  for (const sp of specs) {
    const cols = [];
    let cx = x0;
    for (const k of sp.order) { cols.push({ key: k, header: HEADERS[k], x: cx + 1, cxm: cx + WIDTH[k] / 2 }); cx += WIDTH[k]; }
    const noteX = cx + 1;
    const right = cx + 16;
    // header
    for (const c of cols) texts.push({ text: c.header, x: c.x, y: top - 4, h: TH * 0.8, layer: 'TABLE' });
    texts.push({ text: 'NOT', x: noteX, y: top - 4, h: TH * 0.8, layer: 'TABLE' });
    const rows = [];
    for (let i = 0; i < sp.n; i++) {
      const y = top - 6 - (i + 1) * RH + 1.2;
      const row = { from: addr(), to: addr(), color: pick(COLORS), size: pick(SIZES), type: 'FLRY-B', code: String(code++) };
      let note = '';
      if (rnd() < 0.06) note = 'TWISTED';
      rows.push({ row, y, note });
    }
    // injected problems (for the checks panel)
    if (sp.id === 'T1') { rows[5].row.code = ''; rows[12].row.to = ''; }
    if (sp.id === 'T2') { rows[3].row.from = rows[4].row.from.replace(/\/S\d+$/, '/CN99/1'); rows[4].row.from = rows[3].row.from; rows[20].row.code = rows[21].row.code; }
    if (sp.id === 'T3') { rows[7].row.to = rows[7].row.from; }

    for (const { row, y, note } of rows) {
      for (const c of cols) if (row[c.key]) texts.push({ text: row[c.key], x: c.x, y, h: TH, layer: 'TABLE' });
      if (note) texts.push({ text: note, x: noteX, y, h: TH, layer: 'TABLE' });
    }
    const bottom = top - 6 - sp.n * RH - 1;
    // grid
    lines.push([x0, top, right, top], [x0, top - 6, right, top - 6], [x0, bottom, right, bottom]);
    for (let i = 1; i < sp.n; i++) lines.push([x0, top - 6 - i * RH, right, top - 6 - i * RH]);
    let gx = x0;
    for (const k of sp.order) { lines.push([gx, top, gx, bottom]); gx += WIDTH[k]; }
    lines.push([gx, top, gx, bottom], [right, top, right, bottom]);

    // what a parser would return; T3 got two columns mixed up on purpose
    let pcols = cols.map(({ key, header, cxm }) => ({ key, header, x: cxm }));
    if (sp.id === 'T3') {
      const a = pcols.find((c) => c.key === 'color'), b = pcols.find((c) => c.key === 'size');
      [a.key, b.key] = [b.key, a.key];
    }
    const keyAt = new Map(cols.map((c, k) => [c.x, pcols[k].key]));
    const prow = rows.map(({ row, y, note }, i) => {
      const r = { tableId: sp.id, rowIndex: i + 1, from: '', to: '', color: '', size: '', type: '', code: '', twisted: note === 'TWISTED', note, x: x0 + 1, y };
      for (const c of cols) r[keyAt.get(c.x)] = row[c.key];
      return r;
    });
    tables.push({ id: sp.id, title: `Kablo listesi ${sp.id.slice(1)}`, bbox: [x0, bottom, right, top], confidence: sp.conf, columns: pcols, rows: prow });
    x0 = right + 8;
  }

  // like the real parser: x,y is the text centre and w its estimated width
  for (const t of texts) { t.w = t.text.length * t.h * 0.6; t.x += t.w / 2; }
  return { tables, texts, lines, warnings: ['Bu örnek veridir: gerçek çizim okunmadı.'], mock: true };
}
