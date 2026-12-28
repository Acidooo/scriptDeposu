// "Pin izleme" tab: what a connector is (description and part numbers from the drawing), its pinout
// (typed, pasted, imported or from the encrypted company library) and where each pin goes, through splices.
// Wired into ui.js through initTrace(ctx); all DOM for the tab lives here and in index.html (#pane-trace).
import { fold } from './fold.js?v=v1.11.8';
import { pinGroup, pinGroupLabel } from './pinfn.js?v=v1.11.8';
import { buildGraph, trace, pathTo, addrInfo, addrKey } from './trace.js?v=v1.11.8';
import { PART_ROLE_LABEL, BOX_RE, boxPinRole, boxExpectedPins, KIND_DESC, rowKind, connIconHtml, sortConnIds } from './connectors.js?v=v1.11.8';
import * as po from './pinout.js?v=v1.11.8';
import { loadBoxInfo, setBoxInfo, isOptionConn } from './boxinfo.js?v=v1.11.8';
import { bridgeOf, mateAddress, harnessOf, harnessCode, bridgeConnMap, loadBridgeTable, saveBridgeTable, HARNESS_NAMES } from './interharness.js?v=v1.11.8';
import { readCells } from './table-import.js?v=v1.11.8';
import { terminalRole } from './checks.js?v=v1.11.8';
import { loadAmpTable, saveAmpTable, isCustomAmpTable, maxFuseFor as flrybMax, FLRYB_NOTE, FLRYB_REF } from './flryb.js?v=v1.11.8';
import { parseColor, swatchHtml } from './wirecolor.js?v=v1.11.8';

const natural = (a, b) => String(a).localeCompare(String(b), 'tr', { numeric: true });
const KIND_TR = { pin: 'pin', splice: 'splice', ground: 'şase', connector: 'konnektör', fuse: 'sigorta kutusu', relay: 'röle modülü', other: 'nokta' };
const LIB_BASE = 'data/';

export function initTrace(ctx) {
  const { getCur, preview, esc, setStatus, saveBytes, describe, potInfo, potHtml, showTab, updateMarks } = ctx;
  const $ = (s) => document.querySelector(s);
  let crossGraphs = new WeakMap();
  const crossGraphsReset = () => { crossGraphs = new WeakMap(); };
  const st = { conn: null, pin: null, ground: false, q: '', active: false, memo: null, site: null, editing: null, hist: [], firstHit: null };

  // ---------- data for the current file ----------
  function data() {
    const d = getCur();
    if (!d) return null;
    const rows = d.rows || [];
    if (st.memo && st.memo.d === d && st.memo.rows === rows && st.memo.n === rows.length) return st.memo;
    const graph = buildGraph(rows);
    const conns = new Map(); // id -> { id, pins:Set }
    const add = (id) => { if (!conns.has(id)) conns.set(id, { id, pins: new Set() }); return conns.get(id); };
    for (const [c, pins] of graph.pinsOf) { const e = add(c); for (const p of pins.keys()) e.pins.add(p); }
    for (const n of graph.nodes.values()) if (n.info.kind !== 'pin') add(n.info.conn || n.addr);
    for (const [id, c] of Object.entries(d.result?.connectors || {})) if (c.used !== false || c.kind === 'connector') add(id);
    st.memo = { d, rows, n: rows.length, graph, conns };
    return st.memo;
  }
  const connInfo = (d, id) => d.result?.connectors?.[id] || null;
  const partsOf = (d, id) => connInfo(d, id)?.parts || [];
  // fuse box / relay module: the pin's role (fuse 3 input, relay 1 coil 86…) stands in where no pinout name is given
  const boxKind = (id) => { const m = BOX_RE.exec(String(id || '').replace(/^.*\//, '')); return m ? (m[1] === 'F' ? 'fuse' : 'relay') : ''; };
  const pinoutOf = (d, id) => {
    const out = po.pinoutOf(id, partsOf(d, id));
    const k = boxKind(id);
    if (k) {
      const pins = new Set([...(st.memo?.conns.get(id)?.pins || []), ...boxExpectedPins(k, st.memo?.conns.get(id)?.pins || []).map((p) => p.toUpperCase())]);
      for (const p of pins) { const r = boxPinRole(k, p); if (r && !out.has(p)) out.set(p, { name: r.name, source: 'box' }); }
    }
    return out;
  };
  const pinName = (d, addr) => { const a = addrInfo(addr); return a.kind === 'pin' ? pinoutOf(d, a.conn).get(a.pin)?.name || '' : ''; };
  const pos = (d, addr) => {
    const a = addrInfo(addr);
    const c = connInfo(d, a.conn) || connInfo(d, a.addr);
    if (c && Number.isFinite(c.x) && Number.isFinite(c.y) && c.x !== null) return [c.x, c.y];
    return ctx.nodeAt?.(d, a.conn || a.addr) || null; // a label in the drawing with that name
  };

  function pinsOfConn(d, m, id) {
    const set = new Set(m.conns.get(id)?.pins || []);
    for (const p of pinoutOf(d, id).keys()) set.add(p);
    const nums = [...set].filter((p) => /^\d+$/.test(p)).map(Number);
    const max = nums.length ? Math.max(...nums) : 0;
    if (max && max <= 200) for (let i = 1; i <= max; i++) set.add(String(i));
    return [...set].sort(natural);
  }
  const traceOf = (m, addr) => trace(m.graph, addr, { throughGround: st.ground });
  // the address as written in the wire list (voltage lookup is keyed by it)
  const raw = (m, addr) => m.graph.nodes.get(addrKey(addr))?.addr || addr;

  // ---------- route on the drawing ----------
  function route(d, res) {
    if (!res?.found) return null;
    const segs = [], pts = [];
    const by = new Map(res.steps.map((x) => [x.key, x]));
    for (const x of res.steps) {
      const p = pos(d, x.addr);
      if (p) pts.push({ x: p[0], y: p[1], label: x.depth === 0 ? x.addr : (x.pin ? `${x.conn.replace(/^.*\//, '')}/${x.pin}` : x.addr.replace(/^.*\//, '')), kind: x.depth === 0 ? 'start' : x.kind });
      const par = x.parent ? by.get(x.parent) : null;
      const q = par ? pos(d, par.addr) : null;
      // the wire's own colours (stripes) travel with the segment so the preview draws it in that colour
      if (p && q && (p[0] !== q[0] || p[1] !== q[1])) segs.push([q[0], q[1], p[0], p[1], parseColor(x.row?.color, d.colorLegend).map((c) => c.hex)]);
    }
    // the same connector label carries several pins: one point per label is enough
    const seen = new Set();
    const uniq = pts.filter((p) => { const k = `${p.x},${p.y}`; if (seen.has(k) && p.kind !== 'start') return false; seen.add(k); return true; });
    return { segs, pts: uniq };
  }
  function applyPreview() {
    const d = getCur();
    preview.route = st.active && d && st.res ? route(d, st.res) : null;
    updateMarks();
  }

  // another harness on screen: start again from its connector list (the old one's connector and pin mean nothing there)
  function syncDoc() {
    const d = getCur();
    if (d !== st.doc) { st.doc = d; st.conn = null; st.pin = null; st.hist = []; st.memo = null; }
  }

  // ---------- rendering ----------
  function render() {
    const box = $('#trBox');
    if (!box) return;
    const d = getCur();
    syncDoc();
    renderLibNote();
    if (!d) { box.innerHTML = '<div class="emptyState"><b>Henüz açık dosya yok</b><span>Pin izleme için tesisat dosyasını soldaki alana sürükleyin.</span><button class="mini" data-act="sample">Örnek veriyle dene</button></div>'; return; }
    const m = data();
    // datalist: every connector with its description
    // a word like KOAKSIYEL in an address column is not a connector; order as in Konnektörler (sortConnIds)
    const ids = sortConnIds([...m.conns.keys()].filter((id) => id.includes("/")), (id) => ({ pins: [...(m.conns.get(id)?.pins || [])], description: describe(d, id).description }));
    if (!st.conn || !m.conns.has(st.conn)) { st.conn = null; renderList(d, m, ids); return; }
    renderConn(d, m);
  }

  // every token of the query must appear (Turkish lower case, spaces ignored inside a token)
  const toks = (q) => fold(q || '').split(/\s+/).filter(Boolean);
  const hit = (hay, ts) => { const h = fold(hay); return ts.every((t) => h.includes(t)); };
  function matches(d, id, q) {
    const ts = toks(q);
    if (!ts.length) return true;
    const ds = describe(d, id);
    return hit([id, ds.description, ds.conn?.label, ...partsOf(d, id).map((p) => p.pn)].join(' '), ts);
  }

  function renderList(d, m, ids) {
    const ts = toks(st.q);
    st.firstHit = null;
    if (!ts.length) {
      $('#trBox').innerHTML = `<div class="toolbar muted" style="padding:4px 8px">${ids.length} nokta · bir konnektöre tıklayın ya da arayın (/)</div>` +
        '<table class="grid trList"><thead><tr><th>Ad</th><th>Açıklama</th><th>Parça no</th><th>Pin</th></tr></thead><tbody>' +
        ids.map((id) => connRow(d, m, id)).join('') + '</tbody></table>';
      return;
    }
    // 1) connectors  2) pins (address or pin name)  3) wire codes
    const conns = ids.filter((id) => matches(d, id, st.q));
    const pins = [];
    for (const id of ids) {
      const pout = pinoutOf(d, id), ds = describe(d, id).description;
      for (const p of m.conns.get(id)?.pins || []) {
        const addr = `${id}/${p}`, nm = pout.get(p)?.name || '';
        if (hit(`${addr} ${nm}`, ts) || (ts.length > 1 && hit(`${addr} ${nm} ${ds}`, ts) && !hit(`${id} ${ds}`, ts))) pins.push({ addr, nm, ds });
      }
    }
    const wires = [], seen = new Set();
    for (const r of d.rows || []) {
      if (!r.code || seen.has(r.code + '|' + r.from) || !hit(String(r.code), ts)) continue;
      seen.add(r.code + '|' + r.from); wires.push(r);
    }
    const MAX = 8, more = (n) => (n > MAX ? `<div class="muted trMore">+${n - MAX} daha</div>` : '');
    const grp = (title, n, body) => (n ? `<div class="trGroup"><div class="trGroupHead">${title} <span class="badge">${n}</span></div>${body}${more(n)}</div>` : '');
    st.firstHit = conns[0] ? { conn: conns[0] } : pins[0] ? { addr: pins[0].addr } : wires[0] ? { addr: wires[0].from } : null;
    const html =
      grp('Konnektörler', conns.length, `<table class="grid trList"><tbody>${conns.slice(0, MAX).map((id) => connRow(d, m, id)).join('')}</tbody></table>`) +
      grp('Pinler', pins.length, `<table class="grid trList"><tbody>${pins.slice(0, MAX).map((p) => `<tr class="tr-go" data-addr="${esc(p.addr)}" style="cursor:pointer"><td><b>${esc(p.addr)}</b></td><td>${p.nm ? `<span class="pinname pf-${pinGroup(p.nm)}">${esc(p.nm)}</span>` : ''}</td><td class="trDesc">${esc(p.ds)}</td></tr>`).join('')}</tbody></table>`) +
      grp('Kablo kodları', wires.length, `<table class="grid trList"><tbody>${wires.slice(0, MAX).map((r) => `<tr class="tr-go" data-addr="${esc(r.from)}" style="cursor:pointer"><td><b>#${esc(r.code)}</b></td><td>${wireHtml(d, r)}</td><td>${esc(r.from)} → ${esc(r.to)}</td></tr>`).join('')}</tbody></table>`);
    $('#trBox').innerHTML = html || '<div class="note info">Eşleşen konnektör, pin ya da kablo kodu yok.</div>';
  }
  function connRow(d, m, id) {
    const ds = describe(d, id), parts = partsOf(d, id);
    const used = m.conns.get(id)?.pins.size || 0;
    const ki = { pins: [...(m.conns.get(id)?.pins || [])], description: ds.description };
    const rk = rowKind(id, ki);
    return `<tr data-conn="${esc(id)}"${rk ? ` class="rk-${rk}"` : ''} style="cursor:pointer"><td>${connIconHtml(id, ki)}<b>${esc(id)}</b></td><td class="trDesc">${ds.description ? esc(ds.description) : '<span class="muted noName">ad yok</span>'}${ds.note ? ` <span class="muted">· ${esc(ds.note)}</span>` : ''}</td>
      <td class="muted">${esc(parts.slice(0, 2).map((p) => p.pn).join(', '))}${parts.length > 2 ? '…' : ''}</td><td class="num">${used || ''}${ds.pins ? `<span class="muted">/${esc(ds.pins)}</span>` : ''}</td></tr>`;
  }

  // one wire, always in the same order: ■ colour  size  type  #code  TWS-n
  function wireHtml(d, r, { mm = false } = {}) {
    if (!r) return '';
    const size = r.size ? esc(String(r.size)) + (mm && !/mm/i.test(String(r.size)) ? ' mm²' : '') : '';
    return `<span class="trW">${swatchHtml(r.color, d.colorLegend)}<b>${esc(r.color || '')}</b> ${size} ${r.type ? `<span class="muted">${esc(r.type)}</span>` : ''} ${r.code && !(r.twistPair && /^TWS/i.test(r.code)) ? `#${esc(r.code)}` : ''} ${r.twistPair ? `<span class="pill tws">TWS-${esc(String(r.twistPair).replace(/^TWS-/i, ''))}</span>` : r.twisted ? '<span class="pill tws">TWS</span>' : ''}</span>`;
  }
  // a T point is chassis ground only when its name says so (user); other T points are supply points
  function tName(d, addr) { return po.libConnInfo(addr)?.desc || d?.result?.connectors?.[addr]?.description || ''; }
  function kindOf(d, x) { return x.kind === 'ground' && terminalRole(x.addr, { [x.addr]: tName(d, x.addr) }) !== 'GND' ? 'terminal' : x.kind; }
  // what a point is, with its description as visible text
  function nodeDesc(d, x) {
    if (kindOf(d, x) === 'terminal') return tName(d, x.addr) || 'T noktası';
    if (x.kind === 'ground') return 'Şase';
    const v = x.kind === 'splice' ? describe(d, x.addr).description || '' : describe(d, x.conn || x.addr).description || '';
    return Object.values(KIND_DESC).includes(v) ? '' : v; // the node's own SPLICE / ŞASE tag already says it
  }
  function nodeTag(d, x) {
    const bk = boxKind(x.conn || '');
    if (bk === 'fuse') { const r = boxPinRole('fuse', x.pin || ''); const inf = loadBoxInfo()[`${x.conn}/${r?.slot || ''}`.toUpperCase()] || {}; return `<span class="tag fuse">SİGORTA${r ? ` ${esc(String(x.conn).split('/').pop().toLocaleUpperCase('tr-TR'))}${r.slot} ${r.side === 'A' || r.side === 'a' ? 'giriş' : 'çıkış'}` : ''}${inf.amp ? ` · ${esc(inf.amp)} A` : ''}${inf.device ? ` · ${esc(inf.device)}` : ''}</span>`; }
    if (bk === 'relay') { const r = boxPinRole('relay', x.pin || ''); return `<span class="tag relay">RÖLE${r ? ` ${esc(String(x.conn).split('/').pop().toLocaleUpperCase('tr-TR'))}${r.slot} · ${esc(r.term)}` : ''}</span>`; }
    if (x.kind === 'splice') return '<span class="tag splice">SPLICE</span>';
    if (x.kind === 'ground' && kindOf(d, x) === 'ground') return '<span class="tag ground">ŞASE</span>';
    if (bridgeOf(x.addr)) return '<span class="tag cross">GEÇİŞ</span>';
    return '';
  }
  function nodeHtml(d, x, { link = true } = {}) {
    const ds = nodeDesc(d, x), pn = pinName(d, x.addr);
    const k = kindOf(d, x);
    const icon = k === 'splice' ? '⊥' : k === 'ground' ? '⏚' : k === 'terminal' ? '◉' : bridgeOf(x.addr) ? '⇄' : '●';
    const addr = link ? `<button class="link tr-go" data-addr="${esc(x.addr)}">${esc(x.addr)}</button>` : `<b>${esc(x.addr)}</b>`;
    return `<span class="trIco k-${esc(k)}">${icon}</span> ${addr} ${nodeTag(d, x)}${ds && k !== 'ground' ? ` <span class="trDesc">${esc(ds)}</span>` : ''}${pn && !nodeTag(d, x).includes('tag fuse') && !nodeTag(d, x).includes('tag relay') ? ` <span class="pinname pf-${pinGroup(pn)}">${esc(pn)}</span>` : ''}`;
  }

  function endpointText(d, res) {
    if (!res?.found) return '<span class="muted">bağlantı yok</span>';
    const eps = res.endpoints;
    if (!eps.length) return res.splices.length ? `<span class="muted">${esc(res.splices.map((x) => x.addr).join(', '))} (başka uç yok)</span>` : '<span class="muted">—</span>';
    const one = (x) => {
      const ds = nodeDesc(d, x);
      const k = kindOf(d, x);
      return `<button class="link tr-go" data-addr="${esc(x.addr)}">${esc(x.addr)}</button>${ds && k !== 'ground' ? ` <span class="trDesc">${esc(ds)}</span>` : k === 'ground' ? ' <span class="tag ground">ŞASE</span>' : ''}`;
    };
    const via = res.splices.length ? ` <span class="muted">· ${esc(res.splices.map((x) => x.addr.replace(/^.*\//, '')).join(', '))} üzerinden</span>` : '';
    return one(eps[0]) + (eps.length > 1 ? ` <span class="muted">+${eps.length - 1}</span>` : '') + via;
  }

  function wireLabel(r) { return [r.code && `kod ${r.code}`, r.color, r.size, r.twisted && (r.twistPair ? `twisted kablo çifti ${r.twistPair}` : 'twisted kablo')].filter(Boolean).join(' · '); }

  // the path goes on in another open harness through a mating connector (MAIN C-M/CN1/5 -> CABIN M-C/CN1/5)
  function crossFor(d, addr) {
    const b = bridgeOf(addr);
    if (!b || !b.pin) return '';
    const far = HARNESS_NAMES[b.far] || b.far;
    const o = (ctx.getDocs?.() || []).find((x) => x !== d && x.rows?.length && harnessOf(x.rows) === b.far);
    if (!o) return `<div class="trCross muted">${esc(far)} tesisatı açık değil; açarsanız iz orada devam eder.</div>`;
    if (!crossGraphs.has(o) || crossGraphs.get(o).rows !== o.rows || crossGraphs.get(o).near !== d.rows) crossGraphs.set(o, { rows: o.rows, near: d.rows, g: buildGraph(o.rows), map: bridgeConnMap(d.rows, o.rows, { table: loadBridgeTable(), nearCode: harnessCode(d.fileName), farCode: harnessCode(o.fileName) }) });
    const mate = mateAddress({ ...b, conn: crossGraphs.get(o).map.get(b.conn) || b.conn }, o.rows), r2 = trace(crossGraphs.get(o).g, mate, { throughGround: st.ground });
    const ends = r2?.found && r2.endpoints.length
      ? r2.endpoints.map((e) => { const ds = describe(o, e.conn || e.addr).description; return `<div>● <button class="link tr-cross" data-doc="${esc(o.fileName)}" data-addr="${esc(e.addr)}">${esc(e.addr)}</button>${ds ? ` <span class="trDesc">${esc(ds)}</span>` : ''}</div>`; }).join('')
      : '<div class="muted">karşı tarafta bu pin boş</div>';
    return `<div class="trCross"><span class="tag cross">GEÇİŞ → ${esc(far)}</span> <span class="muted">(${esc(o.fileName)})</span> ${esc(mate)}${ends}</div>`;
  }

  // end-to-end tree from the trace steps: a point, the wire to the next point, the next point… (branches indented)
  function treeHtml(d, res) {
    const kids = new Map();
    for (const x of res.steps) if (x.parent) { if (!kids.has(x.parent)) kids.set(x.parent, []); kids.get(x.parent).push(x); }
    const root = res.steps.find((x) => !x.parent);
    const node = (x, depth) => {
      const ch = (kids.get(x.key) || []).sort((a, b) => natural(a.addr, b.addr));
      let h = depth ? `<div class="trNodeLine">${nodeHtml(d, x)}</div>${crossFor(d, x.addr)}` : '';
      for (const c of ch) h += `<div class="trBranch"><div class="trWireLine">${wireHtml(d, c.row, { mm: true })}</div>${node(c, depth + 1)}</div>`;
      return h;
    };
    return root ? node(root, 0) : '';
  }

  function tracePanel(d, m) {
    if (!st.pin && !st.res) return '';
    const start = st.pin ? `${st.conn}/${st.pin}` : st.conn;
    const res = st.res;
    const pot = potInfo(d, raw(m, start));
    if (!res?.found) return `<div class="trPanel"><div class="muted">Buraya kablo bağlı değil (boş pin).</div>${crossFor(d, start)}</div>`;
    const startStep = res.steps.find((x) => !x.parent) || { addr: start, kind: 'pin', conn: st.conn, pin: st.pin };
    const stopped = res.stoppedAt.length ? `<div class="muted" style="margin-top:4px">Şasede durdu (${esc(res.stoppedAt.join(', '))}). Devamını görmek için “Şaseden geç”i işaretleyin.</div>` : '';
    return `<div class="trPanel">
      <div class="trSum">${nodeHtml(d, startStep, { link: false })} ${pot ? potHtml(pot) : ''}
        <span class="muted">· ${res.endpoints.length} uç, ${res.splices.length} splice, ${res.rows.length} kablo</span>
        <button class="mini" id="trZoomRoute" title="Rotayı çizimde göster">Çizimde göster</button></div>
      ${crossFor(d, start)}${driveFor(d, start)}
      <div class="trTree">${treeHtml(d, res) || '<div class="muted">Başka uç yok.</div>'}</div>
      ${stopped}</div>`;
  }

  // relay drive results (relaydrive.js) that name this pin: an MCU/TCU output or a relay pin
  function driveFor(d, start) {
    const rel = d.relayDrive?.relays; if (!rel) return '';
    const re = new RegExp(`(^|[\\s(←,])${start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s:,)])`, 'i');
    const seen = new Set(), out = [];
    for (const list of rel.values()) for (const x of list) if (!seen.has(x.text) && re.test(x.text)) { seen.add(x.text); out.push(x); }
    if (!out.length) return '';
    const CLS = { error: 'note', warn: 'note', info: 'note info', ok: 'note info' };
    return `<div class="trDrive">${out.map((x) => `<div class="${CLS[x.severity] || 'note'}"><b>Röle sürüşü:</b> ${esc(x.text)}</div>`).join('')}</div>`;
  }

  function crumbs() {
    return `<div class="trCrumb"><button class="mini" id="trBack" title="Geri (Alt+←)">‹</button>
      <button class="link" id="trHome">Liste</button>${st.conn ? ` › <button class="link" id="trConnCrumb">${esc(st.conn)}</button>` : ''}${st.pin ? ` › <b>${esc(st.pin)}</b>` : ''}</div>`;
  }
  function firstWire(res) {
    const root = res?.steps.find((x) => !x.parent);
    return root ? res.steps.filter((x) => x.parent === root.key).map((x) => x.row) : [];
  }
  function renderConn(d, m) {
    const id = st.conn;
    const ds = describe(d, id);
    const c = connInfo(d, id);
    const parts = c?.parts || [];
    const pout = pinoutOf(d, id);
    const pins = pinsOfConn(d, m, id);
    const wired = m.conns.get(id)?.pins || new Set();
    const head = `<div class="trHead">${crumbs()}
      <div class="trTitle">${connIconHtml(id, { pins: [...wired], description: ds.description })}<span class="trId">${esc(id)}</span>
        ${ds.description ? `<span class="trTitleDesc">${esc(ds.description)}</span>` : '<span class="muted noName">ad yok</span> <button class="link" id="trAddDesc">Açıklama ekle</button>'}${ds.note ? ` <span class="muted" title="Çizimdeki not">${esc(ds.note)}</span>` : ''}
        ${ds.sourceLabel ? `<span class="trSrc" title="Kaynak: ${esc(ds.sourceLabel)}${ds.unsure ? ' (emin değil)' : ''}">?</span>` : ''}
        ${isOptionConn(id, po.libOptionConns()) ? '<span class="pill opt">Opsiyon</span>' : ''}
        <span class="spacer"></span>${pos(d, id) ? '<button class="mini" id="trLocate">Çizimde göster</button>' : ''}</div>
      <div class="trParts">${parts.map((p) => `<span class="partchip" title="${esc(p.text || '')}"><span class="muted">${esc(PART_ROLE_LABEL[p.role] || 'Parça no')}:</span> ${esc(p.pn)}</span>`).join('')}
        <span class="muted">${wired.size}${ds.pins ? '/' + esc(ds.pins) : ''} pin kullanılıyor</span></div></div>`;
    const panel = tracePanel(d, m);
    // worst issue on the wires at each pin, for the dot in the pin column
    const RANK = { error: 0, warn: 1, info: 2 }, pinIssue = new Map();
    if (d.issueIndex?.size) for (const r of d.rows || []) {
      const e = d.issueIndex.get(`${r.tableId}\u0001${r.rowIndex}`);
      if (!e) continue;
      for (const a of [r.from, r.to]) {
        if (!a) continue;
        const k = addrKey(a), o = pinIssue.get(k);
        if (!o || RANK[e.severity] < RANK[o.severity]) pinIssue.set(k, { severity: e.severity, messages: e.messages });
      }
    }
    const rows = pins.map((p) => {
      const addr = `${id}/${p}`;
      const used = wired.has(p);
      const e = pout.get(p);
      const res = used ? (st.pin === p && st.res ? st.res : traceOf(m, addr)) : null;
      const pot = used ? potInfo(d, raw(m, addr)) : null;
      const sel = st.pin === p;
      const ws = used ? firstWire(res) : [];
      // relay module pins "1/30", "1/85"…: each relay gets its own faint tint, a line where the next relay starts
      const slot = /^(\d{1,3})\/(30|85|86|87A?)$/i.exec(String(p));
      // in a relay module the pin reads RA/1/30 as in the drawing, its name "Röle RA/1 · 30 ortak"
      const relMod = slot && boxKind(id) === 'relay' ? String(id).split('/').pop().toLocaleUpperCase('tr-TR') : '';
      // in a fuse box the pin reads FA/3a as in the drawing, its name "Sigorta FA/3 · giriş (a)"
      const fuseMod = !relMod && /^\d{1,3}[ab]$/i.test(String(p)) && boxKind(id) === 'fuse' ? String(id).split('/').pop().toLocaleUpperCase('tr-TR') : '';
      const pinLabel = relMod ? `${relMod}/${String(p).toLowerCase()}` : fuseMod ? `${fuseMod}/${String(p).toLowerCase()}` : p;
      const nameOf = (v) => (relMod ? String(v || '').replace(/^Röle (\d+)/, `Röle ${relMod}/$1`) : fuseMod ? String(v || '').replace(/^Sigorta (\d+)/, `Sigorta ${fuseMod}/$1`) : v);
      const slotCls = slot ? ` rslot${(Number(slot[1]) - 1) % 6}${/^30$/.test(slot[2]) ? ' rslot-first' : ''}` : '';
      const tr = `<tr data-pin="${esc(p)}" class="${sel ? 'sel' : ''}${used ? '' : ' unused'}${slotCls}"><td class="num"><b>${sel ? '▾' : '▸'} ${esc(pinLabel)}</b>${(() => { const g = pinGroup(e?.name); return g ? `<span class="pfDot pf-${g}" title="${esc(pinGroupLabel(g))}"></span>` : ''; })()}${(() => { const iss = used && pinIssue.get(addrKey(addr)); return iss ? ` <span class="pinDot ${esc(iss.severity)}" title="${esc([...new Set(iss.messages)].join('\n'))}"></span>` : ''; })()}</td>
        <td><input class="pinIn${pinGroup(e?.name) ? ' pf-' + pinGroup(e?.name) : ''}" data-pin="${esc(p)}" value="${esc(e?.source === 'box' ? '' : e?.name || '')}" placeholder="${e?.source === 'box' ? esc(nameOf(e.name)) + (used ? '' : ' · boş') : used ? 'pin adı / fonksiyon' : 'boş pin'}" title="${e?.source === 'library' ? 'Firma kütüphanesinden; değiştirirseniz sizin yazdığınız geçerli olur' : 'Yazın, sonra Enter’a basın ya da başka bir yere tıklayın'}"${e?.source === 'library' ? ' data-lib="1"' : ''}></td>
        <td>${used ? (ws.length ? wireHtml(d, ws[0]) + (ws.length > 1 ? ` <span class="muted">+${ws.length - 1}</span>` : '') : '') : '<span class="muted">kablo yok</span>'} ${pot ? potHtml(pot) : ''}</td>
        <td class="trTo">${used ? endpointText(d, res) : ''}</td></tr>`;
      return sel && panel ? tr + `<tr class="trExp"><td colspan="4">${panel}</td></tr>` : tr;
    }).join('');
    const noPins = !pins.length && panel ? panel : '';
    $('#trBox').innerHTML = head + boxPanel(d, id) + noPins +
      `<table class="grid trPins"><thead><tr><th style="width:76px">Pin</th><th style="width:24%">Pinout adı</th><th style="width:30%">Kablo</th><th>Gittiği yer</th></tr></thead><tbody>${rows}</tbody></table>
      <details class="trPaste"><summary>Pinout'u toplu yapıştır (Excel'den iki sütun: pin, ad)</summary>
        <textarea id="trPasteText" rows="6" placeholder="1&#9;+12V BESLEME&#10;2&#9;GND&#10;3&#9;CAN H"></textarea>
        <div><button id="trPasteBtn" class="primary">Ekle</button> <label><input type="checkbox" id="trPasteReplace"> Bu konnektördeki eski girişleri sil</label>
        ${po.hasUserPinout(id) ? ' <button id="trClearBtn" class="mini">Yazdığım pinout\'u sil</button>' : ''}</div></details>`;
    $('#pane-trace')?.querySelector('tr.trExp')?.scrollIntoView({ block: 'nearest' });
  }

  // ---------- library ----------
  function renderLibNote() {
    const el = $('#trLibNote');
    if (!el) return;
    const s = st.site;
    if (s?.state === 'locked') el.innerHTML = '<div class="note warn" style="margin:6px 8px">Firma pinout kütüphanesi kilitli. <button id="trUnlockBtn" class="mini primary">Parolayı gir</button></div>';
    else if (s?.state === 'ready') { const L = po.loadLibrary(), fam = po.FAMILIES[po.getFamily()]; el.innerHTML = L?.familyRows ? `<div class="muted" style="padding:2px 8px">Firma pinout kütüphanesi açık: ${esc(fam)}, ${L.familyRows} satır.</div>` : `<div class="note info" style="margin:2px 8px">Firma kütüphanesi açık ama ${esc(fam)} için bilgi yok; bu tesisatta başka motor ailesinin bilgisi kullanılmıyor.</div>`; }
    else el.innerHTML = '';
  }

  async function refreshSite(autoAsk = false) {
    st.site = await po.checkSiteLibrary(LIB_BASE);
    if (st.site.state === 'locked') {
      // a key remembered on this device opens a new library file without the password
      const k = await po.loadSavedKey();
      if (k) {
        try { po.setLibrary(await po.decryptLibrary(st.site.enc, k), st.site.hash, true); st.site.state = 'ready'; }
        catch (e) { /* key changed: ask again */ }
      }
    }
    render();
    if (autoAsk) { st.askLib = true; maybeAskLib(); }
  }
  // ask for the library password once per session, and only once a file is open (not over the empty start screen)
  function maybeAskLib() {
    if (!st.askLib || st.site?.state !== 'locked') return;
    if (!(ctx.getDocs?.() || []).some((x) => x.rows?.length)) return;
    st.askLib = false;
    if (sessionStorage.getItem('harness.libAsked')) return;
    sessionStorage.setItem('harness.libAsked', '1'); openLib();
  }

  function libDialog() {
    let dlg = $('#trLibDlg');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'trLibDlg';
    dlg.innerHTML = `<div class="dlgHead"><b>Firma pinout kütüphanesi</b><button class="mini" data-close>Kapat</button></div>
      <div class="dlgBody" style="max-width:560px">
        <div id="trLibState"></div>
        <form id="trUnlockForm" class="trForm" hidden>
          <input type="text" autocomplete="username" value="pinout-kutuphanesi" hidden>
          <label>Parola <input type="password" id="trPw" autocomplete="current-password" required></label>
          <label><input type="checkbox" id="trRemember" checked> Bu cihazda hatırla (ortak bilgisayarda işaretlemeyin)</label>
          <button class="primary" type="submit">Aç</button> <span id="trUnlockMsg" class="muted"></span>
        </form>
        <details id="trSetup"><summary><b>İlk kurulum</b> (bir kez): anahtar dosyalarını oluştur</summary>
          <p class="muted">Tarayıcınız bir anahtar çifti üretir. Gizli anahtar parolanızla kilitlenir; parola hiçbir yere gönderilmez.
          İnen iki dosyayı (pinouts.pub.json, pinouts.key.json) sitenin <code>tesisat_analizi/data/</code> klasörüne konmak üzere verin; parolayı vermeyin.
          Parolayı unutursanız kütüphane açılmaz, yeni kurulum gerekir.</p>
          <form id="trSetupForm" class="trForm">
            <input type="text" autocomplete="username" value="pinout-kutuphanesi" hidden>
            <label>Parola (en az 6 karakter) <input type="password" id="trNewPw" autocomplete="new-password" minlength="6" required></label>
            <label>Parola tekrar <input type="password" id="trNewPw2" autocomplete="new-password" minlength="6" required></label>
            <button class="primary" type="submit">Anahtar dosyalarını oluştur</button> <span id="trSetupMsg" class="muted"></span>
          </form></details>
        <details id="trEnc"><summary><b>Kütüphane dosyası oluştur</b> (parola gerekmez)</summary>
          <p class="muted">CSV veya Excel: pinout (Konnektör, Pin, İsim/Fonksiyon, isteğe bağlı Parça no) ya da konnektör listesi (Konnektör, Açıklama, Açıklama (EN), Pin sayısı) sitedeki açık anahtarla şifrelenir ve pinouts.enc olarak iner.</p>
          <div class="trForm"><input type="file" id="trEncFile" accept=".csv,.tsv,.txt,.xlsx">
            <label><input type="checkbox" id="trEncMine" checked> Bu tarayıcıda yazdığım pinout'ları da ekle</label>
            <button id="trEncBtn">Şifrele ve indir</button> <span id="trEncMsg" class="muted"></span></div></details>
        <p><button id="trForget" class="mini">Kütüphaneyi bu tarayıcıdan kaldır</button></p>
      </div>`;
    document.body.appendChild(dlg);
    dlg.querySelector('[data-close]').onclick = () => dlg.close();
    dlg.querySelector('#trUnlockForm').onsubmit = async (e) => {
      e.preventDefault();
      const msg = dlg.querySelector('#trUnlockMsg');
      const pw = dlg.querySelector('#trPw');
      msg.textContent = 'Açılıyor…';
      try {
        const k = await po.unlockKey(st.site.key, pw.value);
        const entries = await po.decryptLibrary(st.site.enc, k);
        const remember = dlg.querySelector('#trRemember').checked;
        po.setLibrary(entries, st.site.hash, remember);
        if (remember) await po.saveKey(k); else await po.forgetKey();
        pw.value = '';
        st.site.state = 'ready';
        msg.textContent = '';
        dlg.close();
        setStatus(`Firma pinout kütüphanesi açıldı: ${entries.length} pin.`);
        render(); ctx.onPinoutChanged?.();
      } catch (err) { msg.textContent = err.message || String(err); pw.select(); }
    };
    dlg.querySelector('#trSetupForm').onsubmit = async (e) => {
      e.preventDefault();
      const a = dlg.querySelector('#trNewPw'), b = dlg.querySelector('#trNewPw2'), msg = dlg.querySelector('#trSetupMsg');
      if (a.value !== b.value) { msg.textContent = 'Parolalar aynı değil.'; return; }
      try {
        const f = await po.makeKeyFiles(a.value);
        a.value = b.value = '';
        // one download per click: browsers block a second automatic download
        msg.innerHTML = '';
        for (const [name, text] of [['pinouts.pub.json', f.pub], ['pinouts.key.json', f.key]]) {
          const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'mini'; btn.textContent = `${name} indir`;
          btn.onclick = () => { saveBytes(new TextEncoder().encode(text), name); btn.textContent = `${name} indi ✓`; };
          msg.append(btn, ' ');
        }
        msg.append('İki dosyayı da indirin. Parolanızı güvenli bir yerde saklayın.');
      } catch (err) { msg.textContent = err.message || String(err); }
    };
    dlg.querySelector('#trEncBtn').onclick = async () => {
      const msg = dlg.querySelector('#trEncMsg');
      if (!st.site?.pub) { msg.textContent = 'Sitede açık anahtar (pinouts.pub.json) yok; önce ilk kurulum yapılmalı.'; return; }
      try {
        const entries = [];
        const f = dlg.querySelector('#trEncFile').files[0];
        if (f) for (const sh of await readCells(new Uint8Array(await f.arrayBuffer()), /\.xlsx$/i.test(f.name) ? 'xlsx' : 'csv', f.name)) entries.push(...po.parseTable(sh.cells).entries, ...po.parseConnTable(sh.cells), ...po.parseAliasTable(sh.cells));
        if (dlg.querySelector('#trEncMine').checked) for (const [conn, pin, name] of po.userRows()) entries.push({ conn, pn: '', pin, name });
        if (!entries.length) { msg.textContent = 'Şifrelenecek pinout ya da konnektör listesi yok.'; return; }
        saveBytes(new TextEncoder().encode(await po.encryptLibrary(entries, st.site.pub)), 'pinouts.enc');
        msg.textContent = `${entries.length} satır şifrelendi, pinouts.enc indi.`;
      } catch (err) { msg.textContent = err.message || String(err); }
    };
    dlg.querySelector('#trForget').onclick = async () => {
      po.forgetLibrary(); await po.forgetKey();
      if (st.site && st.site.state === 'ready') st.site.state = 'locked';
      renderLibState(); render(); ctx.onPinoutChanged?.();
      setStatus('Firma pinout kütüphanesi bu tarayıcıdan kaldırıldı.');
    };
    return dlg;
  }
  function renderLibState() {
    const dlg = libDialog();
    const s = st.site || { state: 'none' };
    const L = po.loadLibrary();
    const text = { none: 'Sitede henüz anahtar yok. Aşağıdaki ilk kurulumla başlayın.',
      empty: 'Anahtar kurulu, henüz kütüphane dosyası (pinouts.enc) konmamış.',
      locked: 'Kütüphane sitede var. Açmak için parolanızı girin.',
      ready: `Kütüphane açık: ${L?.entries.length || 0} pin.` }[s.state];
    dlg.querySelector('#trLibState').innerHTML = `<p>${esc(text)}</p>`;
    dlg.querySelector('#trUnlockForm').hidden = s.state !== 'locked';
    dlg.querySelector('#trSetup').open = s.state === 'none';
    dlg.querySelector('#trForget').hidden = !L;
  }
  async function openLib() {
    if (!st.site) st.site = await po.checkSiteLibrary(LIB_BASE);
    renderLibState();
    const dlg = libDialog();
    if (!dlg.open) dlg.showModal();
    if (st.site.state === 'locked') dlg.querySelector('#trPw').focus();
  }

  // ---------- actions ----------
  function selectConn(id, pin = null, { noHist = false } = {}) {
    if (!noHist && st.active && !st.opening && (st.conn !== id || st.pin !== pin)) ctx.onNav?.();   // page history (Alt+← / Alt+→)
    if (!noHist && (st.conn || st.q) && (st.conn !== id || st.pin !== pin)) { st.hist.push({ conn: st.conn, pin: st.pin, q: st.q }); if (st.hist.length > 50) st.hist.shift(); }
    st.conn = id; st.pin = pin; st.res = null;
    const m = data();
    if (pin && m) st.res = traceOf(m, `${id}/${pin}`);
    // a splice or chassis point has no pins: trace from the point itself
    else if (m && !m.graph.pinsOf.has(id) && m.graph.nodes.has(addrKey(id))) st.res = traceOf(m, id);
    render(); applyPreview();
  }
  function goBack() {
    const h = st.hist.pop();
    if (!h) { st.conn = null; st.pin = null; st.res = null; render(); applyPreview(); return; }
    if (h.conn) selectConn(h.conn, h.pin, { noHist: true });
    else { st.conn = null; st.pin = null; st.res = null; st.q = h.q || ''; $('#trSearch').value = st.q; render(); applyPreview(); }
  }
  function toList() { if (st.conn && st.active) ctx.onNav?.(); if (st.conn) st.hist.push({ conn: st.conn, pin: st.pin, q: st.q }); st.conn = null; st.pin = null; st.res = null; render(); applyPreview(); }
  // open the trace under a pin row without redrawing the table (keeps focus in the pin name box)
  function showExp(pin) {
    const m = data(), box = $('#trBox');
    st.pin = pin; st.res = m ? traceOf(m, `${st.conn}/${pin}`) : null;
    box.querySelector('tr.trExp')?.remove();
    box.querySelectorAll('tr[data-pin]').forEach((r) => { const on = r.dataset.pin === pin; r.classList.toggle('sel', on); const b = r.querySelector('td.num b'); if (b) b.textContent = `${on ? '▾' : '▸'} ${r.dataset.pin}`; });
    const row = box.querySelector(`tr[data-pin="${CSS.escape(pin)}"]`);
    if (row) { row.insertAdjacentHTML('afterend', `<tr class="trExp"><td colspan="4">${tracePanel(getCur(), m)}</td></tr>`); row.nextElementSibling.scrollIntoView({ block: 'nearest' }); }
    applyPreview();
  }
  function selectPin(pin) {
    if (st.pin === pin) { st.pin = null; st.res = null; render(); applyPreview(); return; }   // second click closes it
    const m = data();
    st.pin = pin;
    st.res = m ? traceOf(m, `${st.conn}/${pin}`) : null;
    render(); applyPreview();
  }
  function goAddr(addr) {
    const a = addrInfo(addr);
    const m = data();
    if (!m) return;
    if (a.kind === 'pin' && m.conns.has(a.conn)) selectConn(a.conn, a.pin);
    else if (m.conns.has(a.conn || addr)) selectConn(a.conn || addr);
    const p = pos(getCur(), addr);
    if (p) preview.focus(p[0], p[1], 18);
  }
  /** Opens a connector or a pin address ("M/CN17" or "M/CN17/3"); used by the Konnektörler tab too. */
  function open(name) { st.opening = true; try { openIn(name); } finally { st.opening = false; } }
  function openIn(name) {
    syncDoc();
    showTab('trace');
    const m = data();
    if (!m) return;
    const t = String(name || '').trim();
    const k = [...m.conns.keys()].find((id) => id.toLocaleUpperCase('tr') === t.toLocaleUpperCase('tr'));
    if (k) { selectConn(k); return; }
    const a = addrInfo(t);
    if (a.kind === 'pin' && m.conns.has(a.conn)) { selectConn(a.conn, a.pin); return; }
    // short label typed without prefix ("CN17")
    const hits = [...m.conns.keys()].filter((id) => id.replace(/^.*\//, '').toLocaleUpperCase('tr') === t.replace(/\/.*$/, '').toLocaleUpperCase('tr'));
    if (hits.length === 1) { const pin = t.includes('/') ? t.split('/').pop() : null; selectConn(hits[0], pin); return; }
    st.conn = null; st.q = t; $('#trSearch').value = t; render();
  }

  function savePin(input) {
    const pin = input.dataset.pin, v = input.value.trim();
    const d = getCur();
    const cur = pinoutOf(d, st.conn).get(pin);
    if ((cur?.source === 'box' ? '' : cur?.name || '') === v) return;
    if (cur?.source === 'library' && !v) { input.value = cur.name; return; } // clearing a library name: keep it
    po.setPin(st.conn, pin, v);
    setStatus(v ? `${st.conn}/${pin}: “${v}” kaydedildi.` : `${st.conn}/${pin} pinout adı silindi.`);
    ctx.onPinoutChanged?.();
  }

  // ---------- fuse box / relay module panel ----------
  const FUSE_AMPS = ['', '1', '2', '3', '4', '5', '7.5', '10', '15', '20', '25', '30', '40', '50', '60'];
  const maxFuse = (mm) => flrybMax(mm, loadAmpTable());
  const sizeOf = (v) => { const m = /(\d+(?:[.,]\d+)?)/.exec(String(v || '')); return m ? parseFloat(m[1].replace(',', '.')) : null; };
  // wires at one address: [{ other, color, size, code }]
  function wiresAt(d, addr) {
    const k = addrKey(addr), out = [];
    for (const r of d.rows || []) {
      if (addrKey(r.from) === k) out.push({ other: r.to || '', color: r.color, size: r.size, code: r.code });
      else if (addrKey(r.to) === k) out.push({ other: r.from || '', color: r.color, size: r.size, code: r.code });
    }
    return out;
  }
  const endsHtml = (d, ws) => ws.length ? ws.map((w) => `<span class="boxEnd">${swatchHtml(w.color, d.colorLegend)}<button class="link tr-go" data-addr="${esc(w.other)}">${esc(w.other || '?')}</button> <span class="muted">${esc(w.size || '')}</span></span>`).join('') : '<span class="muted">boş</span>';
  function boxPanel(d, id) {
    const k = boxKind(id);
    if (!k) return '';
    const pins = st.memo?.conns.get(id)?.pins || new Set();
    const slots = [...new Set([...pins].map((p) => (k === 'fuse' ? /^(\d+)/ : /^(\d+)\//).exec(p)?.[1]).filter(Boolean))].map(Number);
    const max = slots.length ? Math.max(...slots) : 0;
    if (!max) return '';
    const userInfo = loadBoxInfo(), info = po.mergeBoxInfo(userInfo), key = (n) => `${id}/${n}`.toLocaleUpperCase('tr-TR');
    // relays and fuses are named with their box (user's rule): RA/1, RA/2… in module RA, FA/1, FA/3… in box FA
    const mod = String(id).split('/').pop().toLocaleUpperCase('tr-TR'), rl = (n) => `${mod}/${n}`;
    let rows = '';
    if (k === 'fuse') {
      for (let n = 1; n <= max; n++) {
        const inf = info[key(n)] || {}, a = wiresAt(d, `${id}/${n}a`), b = wiresAt(d, `${id}/${n}b`);
        const sizes = b.map((w) => sizeOf(w.size)).filter((v) => v > 0), min = sizes.length ? Math.min(...sizes) : null, lim = maxFuse(min);
        const over = Number(inf.amp) > 0 && lim != null && Number(inf.amp) > lim;
        rows += `<tr class="${a.length || b.length ? '' : 'unused'}"><td><b>${esc(rl(n))}</b></td>
          <td><input class="boxIn" data-key="${esc(key(n))}" data-f="device" value="${esc(userInfo[key(n)]?.device || '')}" placeholder="${esc(info[key(n)]?.device || 'bağlı cihaz')}"></td>
          <td><select class="boxIn" data-key="${esc(key(n))}" data-f="amp">${FUSE_AMPS.map((v) => `<option value="${v}" ${String(inf.amp || '') === v ? 'selected' : ''}>${v ? v + ' A' : '—'}</option>`).join('')}</select>
            ${over ? `<span class="pill bad" title="Çıkıştaki en ince kablo ${esc(String(min))} mm²; FLRY-B tablosuna göre bu kesite en fazla ${lim} A sigorta konur">kablo ince</span>` : ''}</td>
          <td>${endsHtml(d, a)}</td><td>${endsHtml(d, b)}</td></tr>`;
      }
      const cards = [];
      for (let n = 1; n <= max; n++) {
        const inf = info[key(n)] || {}, a = wiresAt(d, `${id}/${n}a`), b = wiresAt(d, `${id}/${n}b`);
        const sizes = b.map((w) => sizeOf(w.size)).filter((v) => v > 0), lim = maxFuse(sizes.length ? Math.min(...sizes) : null);
        const over = Number(inf.amp) > 0 && lim != null && Number(inf.amp) > lim;
        const sw = (ws) => ws.map((w) => swatchHtml(w.color, d.colorLegend)).join('') || '<span class="muted">·</span>';
        const empty = !a.length && !b.length;
        cards.push(`<button class="boxCard${empty ? ' empty' : ''}${over ? ' warn' : ''}" data-pinsel="${n}${a.length || !b.length ? 'a' : 'b'}" title="${esc(`${rl(n)}${inf.device ? ' · ' + inf.device : ''}${over ? ` · ${inf.amp} A, çıkıştaki kablonun kesitine göre büyük` : ''}`)}">
          <span class="bcRow">${sw(a)}</span><b>${esc(rl(n))}</b><span class="bcAmp">${inf.amp ? esc(inf.amp) + ' A' : '—'}</span><span class="bcDev">${esc(inf.device || '')}</span><span class="bcRow">${sw(b)}</span></button>`);
      }
      const grid = `<div class="boxGrid">${cards.join('')}</div><div class="muted bcLegend">Üstte giriş (a), altta çıkış (b) kabloları · kesikli: boş yuva · turuncu: amper, kablonun kesitine göre büyük · tıklayınca pin izleme</div>`;
      return `<div class="boxPanel">${grid}<div class="muted">Sigorta kutusu: a giriş (besleme), b çıkış (yük). Cihaz ve amper bu tarayıcıda saklanır; amper, çıkıştaki en ince kabloya göre kontrol edilir.</div>
        <table class="grid"><thead><tr><th>No</th><th>Bağlı cihaz</th><th>Amper</th><th>Giriş (a)</th><th>Çıkış (b)</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    const DIODE = { yes: ['Diyotlu', 'diode'], no: ['Diyotsuz', 'nodiode'] };
    for (let n = 1; n <= max; n++) {
      const inf = info[key(n)] || {}, dz = DIODE[inf.diode];
      const cell = (t) => `<td>${endsHtml(d, wiresAt(d, `${id}/${n}/${t}`))}</td>`;
      rows += `<tr class="rslot${(n - 1) % 6}"><td><b>${esc(rl(n))}</b>${inf.device ? `<div class="muted rcFn">${esc(inf.device)}</div>` : ''}</td><td><select class="boxIn" data-key="${esc(key(n))}" data-f="diode">
          <option value="" ${!dz ? 'selected' : ''}>bilinmiyor</option><option value="yes" ${inf.diode === 'yes' ? 'selected' : ''}>diyotlu</option><option value="no" ${inf.diode === 'no' ? 'selected' : ''}>diyotsuz</option></select>
          ${dz ? `<span class="pill ${dz[1]}">${dz[0]}</span>` : ''}</td>${['30', '85', '86', '87', '87a'].map(cell).join('')}</tr>`;
    }
    const shortA = (x) => String(x || '?').replace(/^.*?\/(?=[^/]*\/[^/]*$)/, '');
    const cards = [];
    for (let n = 1; n <= max; n++) {
      const inf = info[key(n)] || {}, dz = DIODE[inf.diode];
      const t = (term) => wiresAt(d, `${id}/${n}/${term}`);
      // one line per pin, 86 85 30 87 87a in that order; an unused 87a says so
      const part = (term, arrow) => { const ws = t(term); return `<span class="bcT"><b>${term}</b>${ws.length ? arrow + ws.map((w) => swatchHtml(w.color, d.colorLegend) + esc(shortA(w.other))).join(', ') : ': <span class="muted">boş</span>'}</span>`; };
      const used = ['30', '85', '86', '87', '87a'].some((x) => t(x).length);
      // the contact's two ends on the same point (30 and 87, or 30 and 87a) would short the relay out
      const ends = (term) => new Set(t(term).map((w) => String(w.other || '').toUpperCase()).filter(Boolean));
      const e30 = ends('30'), same = ['87', '87a'].filter((x) => [...ends(x)].some((o) => e30.has(o)));
      const warn = same.length ? `30 ve ${same.join(', ')} aynı yere gidiyor: kontak kısa devre olur` : '';
      // MCU/TCU output drive check (relaydrive.js), worst result first
      const RANK = { error: 0, warn: 1, info: 2, ok: 3 };
      const drv = (d.relayDrive?.relays.get(String(key(n)).replace(/\s+/g, '').toLocaleUpperCase('tr-TR')) || []).slice().sort((p, q) => RANK[p.severity] - RANK[q.severity]);
      const DRV = { error: ['bad', 'Sürüş hatası'], warn: ['warnp', 'Sürüş: kontrol edin'], info: ['ok', 'HS/LS sürüş doğru'], ok: ['ok', 'Sürüş doğru'] };
      const dv = drv[0] && DRV[drv[0].severity];
      const drvPill = dv ? `<span class="pill ${dv[0]}" title="${esc(drv.map((x) => x.text).join('\n'))}">${dv[1]}</span>` : '';
      cards.push(`<button class="relayCard rslot${(n - 1) % 6}${used ? '' : ' empty'}${inf.diode === 'yes' ? ' diode' : ''}${warn ? ' warn' : ''}" data-pinsel="${n}/86"${warn ? ` title="${esc(warn)}"` : ''}>
        <span class="rcHead"><b>${esc(rl(n))}${inf.device ? ` <span class="rcFn">${esc(inf.device)}</span>` : ''}</b>${dz ? `<span class="pill ${dz[1]}">${dz[0]}</span>` : '<span class="pill unk">diyot ?</span>'}</span>
        ${used ? `<span class="rcLine">${[part('86', ' ← '), part('85', ' ← '), part('30', ' ← '), part('87', ' → '), part('87a', ' → ')].join('')}</span>` : '<span class="rcLine muted">boş</span>'}
        ${warn ? `<span class="pill bad">${esc(warn)}</span>` : ''}${drvPill}${drv[0] && drv[0].severity !== 'ok' && drv[0].severity !== 'info' ? `<span class="rcLine rcDrv">${esc(drv[0].text.replace(/^.*?: (?=[^:]*$)/, ''))}</span>` : ''}</button>`);
    }
    return `<div class="boxPanel"><div class="relayGrid">${cards.join('')}</div><div class="muted">Röleler 5 pinli SPDT: 30 ortak, 85/86 bobin, 87 normalde açık, 87a normalde kapalı. Diyotlu rölede 86 artı, 85 eksi olmalı; seçim bu tarayıcıda saklanır.</div>
      <table class="grid"><thead><tr><th>No</th><th>Diyot</th><th>30 ortak</th><th>85 bobin</th><th>86 bobin</th><th>87 NO</th><th>87a NC</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  // ---------- events ----------
  const pane = $('#pane-trace');
  $('#trSearch').addEventListener('input', (e) => {
    st.q = e.target.value;
    const d = getCur(); const m = data();
    if (m && m.conns.has(st.q.trim())) { open(st.q.trim()); return; }
    if (st.conn) { st.conn = null; st.pin = null; st.res = null; applyPreview(); }
    if (d) render();
  });
  $('#trSearch').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const h = st.firstHit;
    if (h?.conn) selectConn(h.conn); else if (h?.addr) goAddr(h.addr); else open(e.target.value);
  });
  // keys while the tab is open: / search, Esc list, ↑/↓ pins, Alt+← back
  document.addEventListener('keydown', (e) => {
    if (!st.active) return;
    const inField = e.target.closest?.('input, textarea, select, [contenteditable]');
    if (inField || document.querySelector('dialog[open]')) return;
    if (e.key === '/') { e.preventDefault(); $('#trSearch').focus(); $('#trSearch').select(); }
    else if (e.key === 'Escape' && st.conn) toList();
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && st.conn) {
      const m = data(); if (!m) return;
      const pins = pinsOfConn(getCur(), m, st.conn).filter((p) => m.conns.get(st.conn)?.pins.has(p));
      if (!pins.length) return;
      e.preventDefault();
      const i = pins.indexOf(st.pin);
      showExp(pins[Math.max(0, Math.min(pins.length - 1, i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1)))]);
    }
  });
  $('#trGround').onchange = (e) => { st.ground = e.target.checked; if (st.conn) selectConn(st.conn, st.pin); else render(); };
  $('#trLibBtn').onclick = () => openLib();
  // ---------- transitions between harnesses (by harness code) ----------
  function openBridges() {
    let dlg = $('#trBridgeDlg');
    if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'trBridgeDlg'; document.body.appendChild(dlg); }
    const docs = (ctx.getDocs?.() || []).filter((x) => x.rows?.length);
    const found = [];
    for (let i = 0; i < docs.length; i++) for (let j = i + 1; j < docs.length; j++) {
      const a = docs[i], b = docs[j], src = new Map();
      const ha = harnessOf(a.rows), hb = harnessOf(b.rows);
      const map = bridgeConnMap(a.rows, b.rows, { table: loadBridgeTable(), nearCode: harnessCode(a.fileName), farCode: harnessCode(b.fileName), sources: src });
      for (const [ca, cb] of map) found.push([harnessCode(a.fileName) || a.fileName, `${hb}-${ha}/${ca}`, harnessCode(b.fileName) || b.fileName, `${ha}-${hb}/${cb}`, src.get(ca)]);
    }
    const table = loadBridgeTable();
    const inp = (v, f, i) => `<input class="brIn" data-i="${i}" data-f="${f}" value="${esc(v || '')}" style="width:120px">`;
    dlg.innerHTML = `<div class="dlgHead"><b>Tesisatlar arası geçişler</b><button class="mini" data-close>Kapat</button></div>
      <div class="dlgBody">
        <p class="muted">Açık dosyalarda bulunan eşler. Numarası iki tarafta farklı olan geçişleri aşağıdaki tabloya tesisat koduyla yazın; tablo bu tarayıcıda saklanır ve otomatik eşleştirmenin önüne geçer.</p>
        <table class="grid"><thead><tr><th>Tesisat</th><th>Konnektör</th><th>Karşı tesisat</th><th>Konnektör</th><th>Nasıl bulundu</th></tr></thead><tbody>
          ${found.map((r) => `<tr>${r.map((c) => `<td>${esc(c || '')}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="5" class="muted">İki tesisat birlikte açık değil ya da ara konnektör yok.</td></tr>'}</tbody></table>
        <h4 style="margin:12px 0 4px">Elle girilen geçişler</h4>
        <table class="grid"><thead><tr><th>Tesisat kodu</th><th>Konnektör</th><th>Karşı tesisat kodu</th><th>Konnektör</th><th></th></tr></thead><tbody>
          ${table.map((t, i) => `<tr><td>${inp(t.a, 'a', i)}</td><td>${inp(t.ac, 'ac', i)}</td><td>${inp(t.b, 'b', i)}</td><td>${inp(t.bc, 'bc', i)}</td><td><button class="mini brDel" data-i="${i}">Sil</button></td></tr>`).join('')}</tbody></table>
        <div style="margin-top:6px"><button class="mini" id="brAdd">Satır ekle</button> <span class="muted">Örnek: T…01 · CA-C/CN6 · T…17 · C-CA/CN1</span></div></div>`;
    dlg.querySelector('[data-close]').onclick = () => dlg.close();
    dlg.querySelector('#brAdd').onclick = () => { const t = loadBridgeTable(); t.push({ a: harnessCode(getCur()?.fileName), ac: '', b: '', bc: '' }); saveBridgeTable(t); openBridges(); };
    dlg.onclick = (e) => { const d = e.target.closest('.brDel'); if (!d) return; const t = loadBridgeTable(); t.splice(Number(d.dataset.i), 1); saveBridgeTable(t); crossGraphsReset(); ctx.onBridgesChanged?.(); openBridges(); };
    dlg.onchange = (e) => { const el = e.target.closest('.brIn'); if (!el) return; const t = loadBridgeTable(); if (!t[el.dataset.i]) return; t[el.dataset.i][el.dataset.f] = el.value.trim().toUpperCase(); saveBridgeTable(t); crossGraphsReset(); ctx.onBridgesChanged?.(); };
    if (!dlg.open) dlg.showModal();
  }
  function openAmps() {
    let dlg = $('#trAmpDlg');
    if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'trAmpDlg'; document.body.appendChild(dlg); }
    const t = loadAmpTable(), custom = isCustomAmpTable();
    const num = (v, f, i) => `<input type="number" step="any" min="0" class="ampIn" data-i="${i}" data-f="${f}" value="${esc(String(v))}" style="width:90px">`;
    dlg.innerHTML = `<div class="dlgHead"><b>FLRY-B kesit / sigorta tablosu</b><button class="mini" data-close>Kapat</button></div>
      <div class="dlgBody">
        <p class="muted">${esc(FLRYB_NOTE)}</p>
        <p class="muted">Tek ölçülü değer: ${esc(FLRYB_REF.text)}. <a href="${esc(FLRYB_REF.url)}" target="_blank" rel="noopener noreferrer">Kaynak</a></p>
        <p class="muted">Sigorta uyarısı bu tabloyu kullanır: sigortanın amperi, çıkıştaki (b) en ince kablonun kesitine yazılan değerden büyükse uyarı verir. ${custom ? '<b>Kendi değerleriniz kullanılıyor.</b>' : 'Varsayılan değerler kullanılıyor.'}</p>
        <table class="grid"><thead><tr><th>Kesit (mm²)</th><th>En büyük sigorta (A)</th><th></th></tr></thead><tbody>
          ${t.map((r, i) => `<tr><td>${num(r.mm, 'mm', i)}</td><td>${num(r.a, 'a', i)}</td><td><button class="mini ampDel" data-i="${i}">Sil</button></td></tr>`).join('')}</tbody></table>
        <div style="margin-top:6px"><button class="mini" id="ampAdd">Satır ekle</button> <button class="mini" id="ampReset"${custom ? '' : ' disabled'}>Varsayılana dön</button></div></div>`;
    const changed = () => ctx.onBoxInfoChanged?.();
    dlg.querySelector('[data-close]').onclick = () => dlg.close();
    dlg.querySelector('#ampAdd').onclick = () => { const x = loadAmpTable(); const last = x[x.length - 1]; x.push({ mm: last ? last.mm * 2 : 1, a: last ? last.a : 10 }); saveAmpTable(x); changed(); openAmps(); };
    dlg.querySelector('#ampReset').onclick = () => { saveAmpTable(null); changed(); openAmps(); };
    dlg.onclick = (e) => { const d = e.target.closest('.ampDel'); if (!d) return; const x = loadAmpTable(); x.splice(Number(d.dataset.i), 1); saveAmpTable(x); changed(); openAmps(); };
    dlg.onchange = (e) => { const el = e.target.closest('.ampIn'); if (!el) return; const x = loadAmpTable(); const v = Number(el.value); if (!x[el.dataset.i] || !(v > 0)) { openAmps(); return; } x[el.dataset.i][el.dataset.f] = v; saveAmpTable(x); changed(); };
    if (!dlg.open) dlg.showModal();
  }
  $('#trAmpBtn').onclick = () => openAmps();
  $('#trBridgeBtn').onclick = () => openBridges();
  $('#trImportBtn').onclick = () => $('#trImportFile').click();
  $('#trImportFile').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      let n = 0; const conns = new Set(); const miss = [];
      for (const sh of await readCells(new Uint8Array(await f.arrayBuffer()), /\.xlsx$/i.test(f.name) ? 'xlsx' : 'csv', f.name)) {
        const { entries, missing } = po.parseTable(sh.cells, st.conn || '');
        miss.push(...missing);
        const by = new Map();
        for (const x of entries) { const c = x.conn; if (!c) continue; if (!by.has(c)) by.set(c, []); by.get(c).push(x); }
        for (const [c, list] of by) { n += po.setPins(c, list); conns.add(c); }
      }
      setStatus(n ? `${n} pin adı içe aktarıldı (${conns.size} konnektör).` : `Pinout bulunamadı. ${[...new Set(miss)].join(', ')}`, !n);
      render(); ctx.onPinoutChanged?.();
    } catch (err) { setStatus('Pinout okunamadı: ' + (err.message || err), true); }
  };
  pane.addEventListener('click', (e) => {
    if (e.target.closest('.toolsList button')) e.target.closest('details').open = false;
    const cx = e.target.closest('.tr-cross');
    if (cx) { ctx.openInDoc?.(cx.dataset.doc, cx.dataset.addr); return; }
    const bc = e.target.closest('[data-pinsel]');
    if (bc) { selectPin(bc.dataset.pinsel); return; }
    const go = e.target.closest('.tr-go');
    if (go) { goAddr(go.dataset.addr); return; }
    if (e.target.closest('#trUnlockBtn')) { openLib(); return; }
    if (e.target.closest('#trBack')) { if (ctx.onBack) ctx.onBack(); else goBack(); return; }
    if (e.target.closest('#trHome')) { toList(); return; }
    if (e.target.closest('#trConnCrumb')) { if (st.pin) selectConn(st.conn); return; }
    if (e.target.closest('#trAddDesc')) { ctx.showTab('summary'); return; }
    if (e.target.closest('#trLocate')) { const p = pos(getCur(), st.conn); if (p) preview.focus(p[0], p[1], 18); return; }
    if (e.target.closest('#trZoomRoute')) {
      // the route's points in the drawing only (the pin list rows sit far away in the table and would zoom out to the whole sheet)
      const r = route(getCur(), st.res);
      const xs = (r?.pts || []).map((p) => p.x), ys = (r?.pts || []).map((p) => p.y);
      if (xs.length === 1) { preview.focus(xs[0], ys[0], 18); return; }
      if (xs.length) { const pad = Math.max((preview.medianTextH || 1) * 10, (Math.max(...xs) - Math.min(...xs)) * 0.05); preview.fit([Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad], 0.05); return; }
      const row = (st.res?.rows || []).find((x) => Number.isFinite(Number(x.x)));
      if (row) preview.focus(Number(row.x), Number(row.y), 18); // not in the drawing: its pin list row
      return;
    }
    if (e.target.closest('#trPasteBtn')) {
      const list = po.parsePasted($('#trPasteText').value);
      const n = po.setPins(st.conn, list, { replace: $('#trPasteReplace').checked });
      setStatus(n ? `${st.conn}: ${n} pin adı eklendi.` : 'Yapıştırılan metinde pin bulunamadı (her satır: pin, ad).', !n);
      render(); ctx.onPinoutChanged?.();
      return;
    }
    if (e.target.closest('#trClearBtn')) { po.clearConn(st.conn); setStatus(`${st.conn}: yazdığınız pinout silindi.`); render(); ctx.onPinoutChanged?.(); return; }
    const row = e.target.closest('tr[data-conn]');
    if (row) { selectConn(row.dataset.conn); $('#trBox').scrollTop = 0; return; }
    const pr = e.target.closest('tr[data-pin]');
    if (pr && !e.target.closest('input')) selectPin(pr.dataset.pin);
  });
  pane.addEventListener('keydown', (e) => {
    const inp = e.target.closest('.pinIn');
    if (!inp) return;
    if (e.key === 'Enter') { e.preventDefault(); savePin(inp); const next = inp.closest('tr').nextElementSibling?.querySelector('.pinIn'); if (next) next.focus(); else render(); }
    else if (e.key === 'Escape') { const c = pinoutOf(getCur(), st.conn).get(inp.dataset.pin); inp.value = c?.source === 'box' ? '' : c?.name || ''; inp.blur(); }
  });
  pane.addEventListener('change', (e) => {
    const el = e.target.closest('.boxIn');
    if (!el) return;
    setBoxInfo(el.dataset.key, { [el.dataset.f]: el.value.trim() });
    setStatus(`${el.dataset.key}: kaydedildi.`);
    if (el.tagName === 'SELECT') render();
    ctx.onBoxInfoChanged?.();
  });
  pane.addEventListener('focusout', (e) => { const inp = e.target.closest('.pinIn'); if (inp) savePin(inp); });
  pane.addEventListener('focusin', (e) => { const inp = e.target.closest('.pinIn'); if (inp && st.pin !== inp.dataset.pin) showExp(inp.dataset.pin); });

  setTimeout(() => refreshSite(true), 300);

  return {
    open,
    /** the connector list with a search text (page history) */
    showList(q = '') { st.conn = null; st.pin = null; st.res = null; st.q = q; const el = $('#trSearch'); if (el) el.value = q; render(); applyPreview(); },
    /** where the tab stands (for the page's Geri) */
    state: () => ({ conn: st.conn, pin: st.pin, q: st.q, h: st.hist.length }),
    /** one step back inside the tab, when it has its own history; false when it has none */
    back() { if (!st.active || !st.hist.length) return false; goBack(); return true; },
    onTab(name) { st.active = name === 'trace'; if (st.active) render(); applyPreview(); },
    onDocsChanged() { maybeAskLib(); syncDoc(); st.memo = null; if (st.active) { if (st.conn) selectConn(st.conn, st.pin); else render(); } applyPreview(); },
    /** Marks for the preview while this tab shows a traced pin: the wire-list rows on its path. */
    marksFor(d) {
      if (!st.active || !st.res?.found || d !== getCur()) return null;
      return st.res.rows.filter((r) => Number.isFinite(Number(r.x))).map((r) => ({ x: Number(r.x), y: Number(r.y), severity: 'trace' }));
    },
    pinName: (d, addr) => pinName(d, addr),
    /** "Pinout" sheet for the Excel export: every connector of this file that has pin names. */
    sheetsFor(d) {
      if (!d) return [];
      st.memo = null;
      const m = data();
      if (!m || getCur() !== d) return [];
      const out = [['Konnektör', 'Açıklama', 'Pin', 'Pinout adı', 'Kaynak', 'Voltaj', 'Gittiği yer']];
      for (const id of [...m.conns.keys()].sort(natural)) {
        const pout = pinoutOf(d, id);
        if (!pout.size) continue;
        const ds = describe(d, id).description;
        for (const p of pinsOfConn(d, m, id)) {
          const e = pout.get(p);
          const addr = `${id}/${p}`;
          const res = m.conns.get(id)?.pins.has(p) ? traceOf(m, addr) : null;
          const pot = res ? potInfo(d, raw(m, addr)) : null;
          out.push([id, ds, p, e?.name || '', e ? ({ library: 'firma kütüphanesi', box: 'sigorta/röle düzeni' }[e.source] || 'elle') : '', pot?.label || '',
            res ? res.endpoints.map((x) => x.addr + (pinName(d, x.addr) ? ` (${pinName(d, x.addr)})` : '')).join(', ') : 'kablo yok']);
        }
      }
      return out.length > 1 ? [{ name: 'Pinout', rows: out }] : [];
    },
  };
}
