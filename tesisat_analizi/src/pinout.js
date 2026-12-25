// Connector pinouts: pin name / function per connector pin.
//  - the user's own entries, kept in this browser (localStorage), for every file (keyed by connector id, e.g. "M/CN17")
//  - an optional company library: data/pinouts.enc on the site, encrypted to a key pair whose private key is locked
//    with the user's password (see the encryption part below). The page opens it with the password and, if asked,
//    keeps the opened library in this browser.
// The user's own entry wins over the library. No DOM here except storage and fetch.

const s = (v) => (v == null ? '' : String(v).trim());
const store = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };
const natural = (a, b) => String(a).localeCompare(String(b), 'tr', { numeric: true });
export const connKey = (c) => s(c).replace(/\s+/g, '').toLocaleUpperCase('tr-TR');

// ---------------------------------------------------------------- user entries
const USER_KEY = 'harness.pinout.v1';
let userCache = null;
export function loadUser() {
  if (userCache) return userCache;
  try { const v = JSON.parse(store()?.getItem(USER_KEY) || '{}'); userCache = v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  catch (e) { userCache = {}; }
  return userCache;
}
function saveUser() { try { store()?.setItem(USER_KEY, JSON.stringify(userCache || {})); return true; } catch (e) { return false; } }

/** Sets one pin's name ('' removes it). */
export function setPin(conn, pin, name) {
  const u = loadUser(), k = connKey(conn), p = s(pin), v = s(name);
  if (!k || !p) return;
  u[k] ||= {};
  if (v) u[k][p] = v; else delete u[k][p];
  if (!Object.keys(u[k]).length) delete u[k];
  saveUser();
}
/** Replaces or merges many pins of one connector: entries [{pin, name}]. */
export function setPins(conn, entries, { replace = false } = {}) {
  const u = loadUser(), k = connKey(conn);
  if (!k) return 0;
  if (replace) delete u[k];
  let n = 0;
  for (const e of entries || []) { const p = s(e.pin), v = s(e.name); if (!p || !v) continue; u[k] ||= {}; u[k][p] = v; n++; }
  saveUser();
  return n;
}
export function clearConn(conn) { const u = loadUser(); delete u[connKey(conn)]; saveUser(); }

// ---------------------------------------------------------------- company library (decrypted, in memory + storage)
/** Connectors the company library marks as options (fitted only on some machines), as their library names. */
export function libOptionConns() {
  const l = loadLibrary();
  return l ? [...l.info.entries()].filter(([, v]) => v.option).map(([k]) => k) : [];
}
const LIB_KEY = 'harness.pinoutLib.v1';
// Engine family of a harness (user's rule, 21.12.2026): the harness number in the file name says Deutz or Yanmar.
// Which number prefix means which family is kept in the encrypted library (rows {family, prefix}), not in this code.
// Library rows belong to the family of their "Tesisat" code; rows without one are Deutz (every document so far was
// for Deutz). The open file's family picks which rows the page uses, so a Yanmar harness never shows Deutz pin data.
export const FAMILIES = { deutz: 'Deutz', yanmar: 'Yanmar' };
const familyPrefixes = () => lib?.base?.prefixes || [];
/** family of a harness number or file name by the library's prefixes; '' when none fits (or no library) */
export function familyOfCode(code, prefixes = familyPrefixes()) {
  const t = s(code).toLocaleUpperCase('tr-TR');
  let best = null;
  for (const p of prefixes) if (p.prefix && t.includes(p.prefix) && (!best || p.prefix.length > best.prefix.length)) best = p;
  return best ? best.family : '';
}
/** "Aile; Önek" table (deutz; …) -> [{family, prefix}] */
export function parseFamilyTable(cells) {
  const up = (v) => s(v).toLocaleUpperCase('tr-TR');
  const h = (cells[0] || []).map(up);
  const fi = h.findIndex((x) => /^(A[Iİ]LE|FAMILY)$/.test(x)), pi = h.findIndex((x) => /^([ÖO]NEK|PREFIX)$/.test(x));
  if (fi < 0 || pi < 0) return [];
  return cells.slice(1).map((r) => ({ family: s(r[fi]).toLowerCase(), prefix: up(r[pi]) })).filter((e) => FAMILIES[e.family] && e.prefix);
}
/** Transition aliases from a sheet with the columns "Konnektör" and "Geçiş adı": a plain connector that is a
 * transition under another name, e.g. M/CN19 ; BC-M/CN1 (MAIN's boom transition). Not family-bound. */
export function parseAliasTable(cells) {
  const up = (v) => s(v).toLocaleUpperCase('tr-TR').replace(/\s+/g, ' ');
  const h = (cells[0] || []).map(up);
  const ci = h.findIndex((x) => /^(KONNEKT[ÖO]R|CONNECTOR)$/.test(x)), bi = h.findIndex((x) => /^(GE[ÇC][İI]Ş ADI|GE[ÇC][İI]Ş|TRANSITION)$/.test(x));
  if (ci < 0 || bi < 0) return [];
  return cells.slice(1).map((r) => ({ aliasConn: up(r[ci]).replace(/\s+/g, ''), aliasBridge: up(r[bi]).replace(/\s+/g, '') })).filter((e) => e.aliasConn && e.aliasBridge);
}
/** [{ conn, bridge }] from the library's alias rows */
export function libBridgeAliases() { return (loadLibrary()?.entries || []).filter((e) => e.aliasConn).map((e) => ({ conn: e.aliasConn, bridge: e.aliasBridge })); }
let activeFamily = 'deutz';
/** family whose library rows the page uses now (the open file's) */
export function setFamily(f) { if (FAMILIES[f] && f !== activeFamily) { activeFamily = f; if (lib) lib = viewOf(lib.base); } return activeFamily; }
export const getFamily = () => activeFamily;
let lib = null; // view for the active family: { hash, entries, byConn, byPn, info, family, familyRows, base }
function indexLib(entries, hash) {
  const fams = {};
  const fam = (f) => (fams[f] ||= { byConn: new Map(), byPn: new Map(), info: new Map(), rows: 0 });
  const prefixes = entries.filter((e) => e.family && e.prefix);
  for (const e of entries) {
    if ((e.family && e.prefix) || e.aliasConn) continue;
    const F = fam(familyOfCode(e.code, prefixes) || 'deutz');
    F.rows++;
    if (e.desc != null || e.descEn != null || e.pins != null) {           // connector description row
      F.info.set(connKey(e.conn), { desc: s(e.desc), descEn: s(e.descEn), pins: s(e.pins), code: s(e.code), note: s(e.note), option: !!e.option });
      continue;
    }
    const add = (m, k) => { if (!k) return; if (!m.has(k)) m.set(k, new Map()); m.get(k).set(s(e.pin), s(e.name)); };
    add(F.byConn, connKey(e.conn));
    add(F.byPn, connKey(e.pn));
  }
  return viewOf({ hash, entries, fams, prefixes });
}
function viewOf(base) {
  const F = base.fams[activeFamily] || { byConn: new Map(), byPn: new Map(), info: new Map(), rows: 0 };
  return { hash: base.hash, entries: base.entries, byConn: F.byConn, byPn: F.byPn, info: F.info, family: activeFamily, familyRows: F.rows, base };
}
export function loadLibrary() {
  if (lib) return lib;
  try { const v = JSON.parse(store()?.getItem(LIB_KEY) || 'null'); if (v && Array.isArray(v.entries)) lib = indexLib(v.entries, v.hash || ''); } catch (e) { lib = null; }
  return lib;
}
export function setLibrary(entries, hash, remember = true) {
  lib = indexLib(entries, hash);
  try { if (remember) store()?.setItem(LIB_KEY, JSON.stringify({ hash, entries })); else store()?.removeItem(LIB_KEY); }
  catch (e) { /* too big for storage: kept for this visit only */ }
  return lib;
}
/**
 * Fuse and relay duties from the library ("C/RA/2" Kısa far rölesi, note "diyotsuz"; "C/FA/4" Uzun far) as
 * box info defaults: { 'C/RA/2': { device, diode } }. What the user entered in this browser wins over these.
 */
export function libBoxDefaults() {
  const info = loadLibrary()?.info; const out = {};
  if (!info) return out;
  for (const [k, v] of info) {
    if (!/\/[FR][A-H]\/\d+$/.test(k)) continue;
    const d = {};
    if (v.desc) d.device = v.desc;
    const am = /\b(\d+(?:[.,]\d+)?)\s*A\b/.exec(v.note || '');   // "50 A" in the note: the fuse's rating
    if (am && /\/F[A-H]\/\d+$/.test(k)) d.amp = am[1].replace(',', '.');
    if (/diyotsuz|without diode/i.test(v.note || '')) d.diode = 'no';
    else if (/diyotlu|with diode/i.test(v.note || '')) d.diode = 'yes';
    out[k] = d;
  }
  return out;
}
/** box info with the library's defaults under the user's own entries */
export function mergeBoxInfo(user) {
  const lib = libBoxDefaults(), out = { ...lib };
  for (const [k, v] of Object.entries(user || {})) out[k] = { ...(lib[k] || {}), ...v };
  return out;
}
/** library info of one connector id ("M/CN17"): { desc, descEn, pins, code } or null */
export function libConnInfo(conn) {
  const info = loadLibrary()?.info;
  if (!info) return null;
  const k = connKey(conn);
  return info.get(k) || info.get(prefixMatch(k, info.keys())) || null;
}
/**
 * The one library name that differs from k only in its harness prefix ("C/CN38" ↔ "C-C/CN38", "C/CN7" ↔ "SC-C/CN7"):
 * same connector after the "/", and one prefix is a dash part of the other. '' when none or more than one fits.
 */
export function prefixMatch(k, keys) {
  const i = k.lastIndexOf('/');
  if (i < 1) return '';
  const pre = k.slice(0, i), tail = k.slice(i);
  const last = (p) => p.split('-').pop();
  const hits = [];
  for (const key of keys) {
    const j = key.lastIndexOf('/');
    if (j < 1 || key.slice(j) !== tail || key === k) continue;
    const kp = key.slice(0, j);
    if (kp.split('-').includes(last(pre)) || pre.split('-').includes(last(kp))) hits.push(key);
  }
  return hits.length === 1 ? hits[0] : '';
}
/** housing size from a "Pin sayısı" cell: "62" -> 62, "4→2" -> 4 (the rest is a note) */
export function housingPins(pins) { const m = /^\s*(\d+)/.exec(s(pins)); return m ? Number(m[1]) : null; }
export function forgetLibrary() { lib = null; try { store()?.removeItem(LIB_KEY); } catch (e) { /* ignore */ } }

/**
 * Pinout of one connector: Map(pin -> { name, source: 'user'|'library' }).
 * conn: connector id ("M/CN17"); parts: its part numbers from the drawing (a library row may name a part number instead of an id).
 */
export function pinoutOf(conn, parts = []) {
  const out = new Map();
  const L = loadLibrary();
  if (L) {
    const k = connKey(conn), short = k.replace(/^.*\//, '');
    const fromLib = L.byConn.get(k) || (k !== short ? L.byConn.get(short) : null);
    const src = fromLib || (parts || []).map((p) => L.byPn.get(connKey(p.pn || p))).find(Boolean);
    if (src) for (const [pin, name] of src) out.set(pin, { name, source: 'library' });
  }
  const u = loadUser()[connKey(conn)];
  if (u) for (const [pin, name] of Object.entries(u)) out.set(pin, { name, source: 'user' });
  return out;
}
export function hasUserPinout(conn) { return !!loadUser()[connKey(conn)]; }

// ---------------------------------------------------------------- parsing pasted text and tables
/** "1<TAB>+12V", "2;GND", "3 - CAN H", "A1 SENSOR 5V" -> [{pin, name}] */
export function parsePasted(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m = line.split(/\t|;|\|/).map((x) => x.trim()).filter((x, i) => x || i === 0);
    if (m.length < 2) {
      const mm = /^([A-Za-z]{0,2}\d{1,3}[A-Za-z]?)\s*(?:[-–:=.)]\s*|\s+)(.+)$/.exec(line);
      if (!mm) continue;
      m = [mm[1], mm[2]];
    }
    if (/^(pin|pim|no|kavite|cavity)$/i.test(m[0])) continue; // header line
    out.push({ pin: m[0], name: m.slice(1).filter(Boolean).join(' ') });
  }
  return out;
}

const H = {
  conn: /^(KONNEKT[OÖ]R|KONEKT[OÖ]R|CONNECTOR|CONN|CN|REF|REFERANS|ETIKET|LABEL|KONNEKT[OÖ]R NO|KONNEKT[OÖ]R ADI)$/,
  pin: /^(P[Iİ]N|P[Iİ]M|PIN NO|P[Iİ]N NO|KAV[Iİ]TE|CAVITY|NO|TERMINAL NO|POZ)$/,
  name: /^([Iİ]S[Iİ]M|AD|ADI|FONKS[Iİ]YON|FUNCTION|A[CÇ]IKLAMA|DESCRIPTION|S[Iİ]NYAL|SIGNAL|NAME|G[OÖ]REV|P[Iİ]N ADI|P[Iİ]N [Iİ]SM[Iİ])$/,
  pn: /^(PAR[CÇ]A NO|PART NO|P\/N|PN|PAR[CÇ]A NUMARASI|KONNEKT[OÖ]R P\/N|GÖVDE|HOUSING)$/,
};
/**
 * Rows of cells (first non-empty row with a pin header is the header) -> { entries:[{conn, pn, pin, name}], missing: [...] }.
 * defaultConn is used when the table has no connector column.
 */
export function parseTable(cells, defaultConn = '') {
  const up = (v) => s(v).toLocaleUpperCase('tr-TR').replace(/\s+/g, ' ');
  let hi = -1, col = {};
  for (let i = 0; i < Math.min(cells.length, 20); i++) {
    const c = {};
    (cells[i] || []).forEach((v, j) => { const u = up(v); for (const [k, re] of Object.entries(H)) if (c[k] == null && re.test(u)) c[k] = j; if (c.code == null && HC_CODE.test(u)) c.code = j; });
    if (c.pin != null && (c.name != null || c.conn != null)) { hi = i; col = c; break; }
  }
  if (hi < 0) return { entries: [], missing: ['Pin ve İsim sütun başlıkları bulunamadı'] };
  const missing = [];
  if (col.conn == null && col.pn == null && !defaultConn) missing.push('Konnektör sütunu yok');
  const entries = [];
  let lastConn = '';
  for (const r of cells.slice(hi + 1)) {
    const pin = s(r[col.pin]);
    const name = col.name != null ? s(r[col.name]) : '';
    let conn = col.conn != null ? s(r[col.conn]) : '';
    if (!conn && col.conn != null) conn = lastConn; // merged cells: connector written once
    if (conn) lastConn = conn;
    const pn = col.pn != null ? s(r[col.pn]) : '';
    if (!pin || !name) continue;
    const code = col.code != null ? s(r[col.code]) : '';
    entries.push({ conn: conn || (pn ? '' : defaultConn), pn, pin, name, ...(code ? { code } : {}) });
  }
  return { entries, missing };
}

const HC_CODE = /^(TES[Iİ]SAT|TES[Iİ]SAT KODU|HARNESS|HARNESS CODE)$/;
const HC = {
  conn: H.conn, code: /^(TES[Iİ]SAT|TES[Iİ]SAT KODU|HARNESS|HARNESS CODE)$/,
  desc: /^(A[CÇ]IKLAMA|A[CÇ]IKLAMA \(TR\)|DESCRIPTION \(TR\)|TANIM)$/, descEn: /^(A[CÇ]IKLAMA \(EN\)|DESCRIPTION|DESCRIPTION \(EN\)|ENGLISH|[Iİ]NG[Iİ]L[Iİ]ZCE)$/,
  pins: /^(P[Iİ]N SAYISI|PIN COUNT|PINS|P[Iİ]N ADED[Iİ])$/,
  note: /^(NOT|NOTE|[CÇ][Iİ]Z[Iİ]M NOTU)$/, // "-" hides the note read from the drawing
  option: /^(OPS[Iİ]YON|OPTION|OPTIONAL)$/, // evet / yes / x: fitted only on some machines
};
/** connector list (Konnektör; Açıklama; Açıklama (EN); Pin sayısı; Tesisat) -> [{conn, desc, descEn, pins, code}] */
export function parseConnTable(cells) {
  const up = (v) => s(v).toLocaleUpperCase('tr-TR').replace(/\s+/g, ' ');
  for (let i = 0; i < Math.min(cells.length, 20); i++) {
    const c = {};
    (cells[i] || []).forEach((v, j) => { const u = up(v); for (const [k, re] of Object.entries(HC)) if (c[k] == null && re.test(u)) c[k] = j; });
    if (c.conn == null || (c.desc == null && c.descEn == null && c.pins == null)) continue;
    const out = [];
    for (const r of cells.slice(i + 1)) {
      const conn = s(r[c.conn]); if (!conn) continue;
      const e = { conn, desc: c.desc != null ? s(r[c.desc]) : '', descEn: c.descEn != null ? s(r[c.descEn]) : '', pins: c.pins != null ? s(r[c.pins]) : '', code: c.code != null ? s(r[c.code]) : '', ...(c.note != null && s(r[c.note]) ? { note: s(r[c.note]) } : {}), ...(c.option != null && /^(EVET|YES|X|1|OPS[Iİ]YON|OPTION)$/i.test(s(r[c.option])) ? { option: true } : {}) };
      if (e.desc || e.descEn || e.pins) out.push(e);
    }
    return out;
  }
  return [];
}

/** User pinouts as sheet rows (for Excel). Only connectors given (or all when null). */
export function userRows(conns = null) {
  const u = loadUser();
  const keys = Object.keys(u).filter((k) => !conns || conns.has(k)).sort(natural);
  const rows = [];
  for (const k of keys) for (const pin of Object.keys(u[k]).sort(natural)) rows.push([k, pin, u[k][pin]]);
  return rows;
}

// ---------------------------------------------------------------- encryption (WebCrypto, also runs in Node 18+)
// Key pair scheme, so the library can be updated without the password:
//  - one-time setup in the page: an ECDH P-256 key pair is made in the browser. The private key is locked with the
//    user's password (PBKDF2-SHA256 -> AES-256-GCM). Two files come out: pinouts.pub.json (public key) and
//    pinouts.key.json (locked private key). Both are safe to publish; the password never leaves the browser.
//  - each library file (pinouts.enc) is encrypted to the public key: a fresh ECDH key, HKDF-SHA256 -> AES-256-GCM.
//    Anyone with the public key can make a new library file; only the password opens it.
const ITER = 600000;
const subtle = () => globalThis.crypto.subtle;
const b64 = (u8) => { let x = ''; for (let i = 0; i < u8.length; i += 0x8000) x += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(x); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const EC = { name: 'ECDH', namedCurve: 'P-256' };
async function passKey(password, salt, iter) {
  const base = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function sharedKey(privateKey, publicKey, salt) {
  const bits = await subtle().deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256);
  const hk = await subtle().importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode('harness-pinouts v2') }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** One-time setup: password -> { pub: text of pinouts.pub.json, key: text of pinouts.key.json } */
export async function makeKeyFiles(password) {
  if (s(password).length < 6) throw new Error('Parola en az 6 karakter olmalı.');
  const pair = await subtle().generateKey(EC, true, ['deriveBits']);
  const pubJwk = await subtle().exportKey('jwk', pair.publicKey);
  const pkcs8 = new Uint8Array(await subtle().exportKey('pkcs8', pair.privateKey));
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await passKey(password, salt, ITER);
  const data = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, k, pkcs8));
  const id = (await sha256Hex(JSON.stringify([pubJwk.x, pubJwk.y]))).slice(0, 16);
  return {
    pub: JSON.stringify({ format: 'harness-pinouts-pub', v: 2, id, jwk: { kty: pubJwk.kty, crv: pubJwk.crv, x: pubJwk.x, y: pubJwk.y } }),
    key: JSON.stringify({ format: 'harness-pinouts-key', v: 2, id, kdf: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(data) }),
  };
}
/** Text of pinouts.key.json + password -> private CryptoKey (throws 'Parola yanlış.'). */
export async function unlockKey(keyText, password) {
  let env; try { env = JSON.parse(keyText); } catch (e) { throw new Error('Anahtar dosyası okunamadı.'); }
  if (env?.format !== 'harness-pinouts-key') throw new Error('Bu bir anahtar dosyası değil.');
  const k = await passKey(password, unb64(env.salt), env.iter || ITER);
  let pkcs8;
  try { pkcs8 = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(env.iv) }, k, unb64(env.data)); } catch (e) { throw new Error('Parola yanlış.'); }
  return subtle().importKey('pkcs8', pkcs8, EC, false, ['deriveBits']);
}
/** any JSON object + text of pinouts.pub.json -> sealed text (no password needed); `format` names the file kind. */
export async function sealToPub(obj, pubText, format) {
  let pub; try { pub = JSON.parse(pubText); } catch (e) { throw new Error('Açık anahtar dosyası okunamadı.'); }
  if (pub?.format !== 'harness-pinouts-pub') throw new Error('Bu bir açık anahtar dosyası değil.');
  const pubKey = await subtle().importKey('jwk', { ...pub.jwk, ext: true }, EC, false, []);
  const eph = await subtle().generateKey(EC, true, ['deriveBits']);
  const epk = await subtle().exportKey('jwk', eph.publicKey);
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await sharedKey(eph.privateKey, pubKey, salt);
  const data = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify(obj))));
  return JSON.stringify({ format, v: 2, keyId: pub.id, scheme: 'ECDH-P256+HKDF-SHA256+AES-256-GCM',
    epk: { kty: epk.kty, crv: epk.crv, x: epk.x, y: epk.y }, salt: b64(salt), iv: b64(iv), data: b64(data) });
}
/** sealed text + unlocked private key -> the JSON object (throws when the key does not fit) */
export async function openSealed(text, privateKey, format, what = 'Dosya') {
  let env; try { env = JSON.parse(text); } catch (e) { throw new Error(`${what} okunamadı.`); }
  if (env?.format !== format) throw new Error(`${what} beklenen türde değil.`);
  const epk = await subtle().importKey('jwk', { ...env.epk, ext: true }, EC, false, []);
  const k = await sharedKey(privateKey, epk, unb64(env.salt));
  let plain;
  try { plain = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(env.iv) }, k, unb64(env.data)); }
  catch (e) { throw new Error(`${what} bu anahtarla açılamadı (anahtar değişmiş olabilir).`); }
  return JSON.parse(new TextDecoder().decode(plain));
}
/** entries + text of pinouts.pub.json -> text of pinouts.enc (no password needed). */
export const encryptLibrary = (entries, pubText) => sealToPub({ v: 2, made: new Date().toISOString().slice(0, 10), entries }, pubText, 'harness-pinouts');
/** text of pinouts.enc + unlocked private key -> entries */
export async function decryptLibrary(encText, privateKey) {
  const obj = await openSealed(encText, privateKey, 'harness-pinouts', 'Kütüphane dosyası');
  return Array.isArray(obj.entries) ? obj.entries : [];
}
export async function sha256Hex(text) {
  const d = new Uint8Array(await subtle().digest('SHA-256', new TextEncoder().encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Looks for the site's library files in `base` (e.g. 'data/'). Returns
 *  { pub, key, enc, hash, state } with state 'none' (no key yet), 'empty' (key, no library),
 *  'ready' (library already open in this browser) or 'locked' (password needed).
 */
// The three site files are fetched once per page load, even when several parts of the page ask at the same time.
const siteFiles = new Map();
function fetchSiteFiles(base) {
  if (!siteFiles.has(base)) {
    const get = async (name) => { try { const r = await fetch(base + name, { cache: 'no-cache' }); return r.ok ? await r.text() : null; } catch (e) { return null; } };
    siteFiles.set(base, Promise.all([get('pinouts.pub.json'), get('pinouts.key.json'), get('pinouts.enc')]));
  }
  return siteFiles.get(base);
}
export async function checkSiteLibrary(base = 'data/') {
  const [pub, key, enc] = await fetchSiteFiles(base);
  const ok = (t, f) => t && t.slice(0, 200).includes(`"${f}"`);
  const out = { pub: ok(pub, 'harness-pinouts-pub') ? pub : null, key: ok(key, 'harness-pinouts-key') ? key : null, enc: ok(enc, 'harness-pinouts') ? enc : null };
  if (!out.key) return { ...out, state: 'none' };
  if (!out.enc) return { ...out, state: 'empty' };
  out.hash = await sha256Hex(out.enc);
  const L = loadLibrary();
  return { ...out, state: L && L.hash === out.hash ? 'ready' : 'locked', count: L?.entries.length || 0 };
}

// ---------------------------------------------------------------- "remember on this device"
// The unlocked private key is kept in IndexedDB as a non-extractable CryptoKey: scripts on this page can use it to
// open a new library file, but nobody can read the key bytes back out. No password is stored.
const IDB = 'harness-pinouts', IDB_STORE = 'keys';
function idb() {
  return new Promise((ok, bad) => {
    if (!globalThis.indexedDB) { bad(new Error('no indexedDB')); return; }
    const r = indexedDB.open(IDB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(IDB_STORE);
    r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  try {
    return await new Promise((ok, bad) => {
      const tx = db.transaction(IDB_STORE, mode); const req = fn(tx.objectStore(IDB_STORE));
      tx.oncomplete = () => ok(req?.result); tx.onerror = () => bad(tx.error);
    });
  } finally { db.close(); }
}
export async function saveKey(privateKey) { try { await idbDo('readwrite', (st) => st.put(privateKey, 'private')); return true; } catch (e) { return false; } }
export async function loadSavedKey() { try { return (await idbDo('readonly', (st) => st.get('private'))) || null; } catch (e) { return null; } }
export async function forgetKey() { try { await idbDo('readwrite', (st) => st.delete('private')); } catch (e) { /* ignore */ } }
