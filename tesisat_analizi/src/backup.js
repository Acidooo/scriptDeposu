// Encrypted backup of everything the user typed or picked in this page (kept in localStorage):
// connector descriptions, pinouts, voltage rules, exempt lists, fuse/relay info, options, transitions, FLRY-B table.
// It uses the same key pair as the pinout library (pinout.js): the backup is sealed to the public key
// (pinouts.pub.json, no password needed), and only the password-locked private key (pinouts.key.json) opens it.
// So one password covers both, and new files can be made for the user without knowing it. Only ciphertext is published.
// The page looks for data/yedek.enc.json next to itself and offers to open it.
import { sealToPub, openSealed, makeKeyFiles } from './pinout.js?v=v1.10.14';
export const BACKUP_FILE = 'yedek.enc.json';
export const BACKUP_FORMAT = 'harness-edits';
const PREFIXES = ['harness.', 'tesisat.'];
const SKIP = new Set(['harness.pinoutLib.v1', 'tesisat.backup.base', 'tesisat.backup.lastHash', 'tesisat.keys.local', 'tesisat.lang']); // cache / bookkeeping
const BASE_KEY = 'tesisat.backup.base';   // fingerprints of each value at the last backup or restore
const LAST_KEY = 'tesisat.backup.lastHash';
const store = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };

export const isEditKey = (k) => typeof k === 'string' && PREFIXES.some((p) => k.startsWith(p)) && !SKIP.has(k);

/** a short, readable name for a stored key */
export function labelOf(k) {
  if (k.startsWith('harness.desc.')) return `Konnektör açıklamaları: ${k.slice(13)}`;
  if (k.startsWith('harness.descEn.')) return `Konnektör açıklamaları (EN): ${k.slice(15)}`;
  const names = {
    'harness.pinout.v1': 'Girilen pinout\'lar', 'harness.potentialRules.v2': 'Voltaj kuralları', 'harness.exemptTypes': 'Muaf kablo tipleri',
    'harness.exemptJoints': 'Splice/şase muafiyeti', 'tesisat.boxinfo.v1': 'Sigorta cihaz/amper, röle diyot', 'tesisat.optionconns.v1': 'Opsiyon konnektörleri',
    'tesisat.bridges.v1': 'Tesisat geçişleri', 'tesisat.flryb.v1': 'FLRY-B tablosu',
  };
  return names[k] || k;
}

// small string fingerprint (FNV-1a 32 bit), enough to tell "changed since last sync"
export function fp(text) { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); }

/** all edit keys of this browser -> { key: string value } */
export function collectEdits(st = store()) {
  const out = {};
  if (!st) return out;
  for (let i = 0; i < st.length; i++) { const k = st.key(i); if (isEditKey(k)) out[k] = st.getItem(k); }
  return out;
}

/** 0..4 and a soft Turkish note. Short passwords are allowed (the user's data is not secret). */
export function passwordStrength(pw) {
  const p = String(pw || '');
  const kinds = [/[a-zçğıöşü]/, /[A-ZÇĞİÖŞÜ]/, /\d/, /[^A-Za-z0-9çğıöşüÇĞİÖŞÜ]/].filter((r) => r.test(p)).length;
  const words = p.trim().split(/[\s\-_.]+/).filter((w) => w.length >= 3).length;
  if (!p) return { score: 0, text: '' };
  if (p.length < 10) return { score: p.length < 8 ? 0 : 1, text: `${p.length} karakter. Bilgiler gizli değilse bu yeterli. Dosya herkese açık durduğu için daha uzun bir parolayı tahmin etmek daha zordur.` };
  if (p.length < 12 && kinds < 3) return { score: 2, text: 'Orta.' };
  if (p.length >= 16 || words >= 4 || kinds >= 3) return { score: 4, text: 'Güçlü.' };
  return { score: 3, text: 'İyi.' };
}

/** edits + text of pinouts.pub.json -> text of the backup file (no password needed) */
export const encryptEdits = (edits, pubText) => sealToPub({ v: 1, made: new Date().toISOString(), edits }, pubText, BACKUP_FORMAT);

/** text of the backup file + unlocked private key -> { made, edits } (only edit keys, string values) */
export async function decryptEdits(text, privateKey) {
  const obj = await openSealed(text, privateKey, BACKUP_FORMAT, 'Yedek dosyası');
  const edits = {};
  for (const [kk, v] of Object.entries(obj?.edits || {})) if (isEditKey(kk) && typeof v === 'string') edits[kk] = v;
  return { made: obj?.made || '', edits };
}

// key files made in this browser but not yet on the site: kept here so a backup can be made right away
const LOCAL_KEYS = 'tesisat.keys.local';
export function loadLocalKeys(st = store()) { try { const v = JSON.parse(st?.getItem(LOCAL_KEYS) || 'null'); return v?.pub && v?.key ? v : null; } catch (e) { return null; } }
export function dropLocalKeys(st = store()) { try { st?.removeItem(LOCAL_KEYS); } catch (e) { /* ignore */ } }
/** one-time setup: password -> { pub, key } (texts of pinouts.pub.json / pinouts.key.json), also kept locally */
export async function setupKeys(password, st = store()) {
  const f = await makeKeyFiles(password);
  try { st?.setItem(LOCAL_KEYS, JSON.stringify(f)); } catch (e) { /* ignore */ }
  return f;
}

const loadBase = (st = store()) => { try { return JSON.parse(st?.getItem(BASE_KEY) || '{}') || {}; } catch (e) { return {}; } };
/** remember what was synced, so a later restore can tell which local values changed since */
export function markSynced(edits, fileText = null, st = store()) {
  const base = {}; for (const [k, v] of Object.entries(edits)) base[k] = fp(v);
  try { st?.setItem(BASE_KEY, JSON.stringify(base)); if (fileText) st?.setItem(LAST_KEY, fp(fileText)); } catch (e) { /* ignore */ }
}
export const lastSyncedFile = (st = store()) => { try { return st?.getItem(LAST_KEY) || ''; } catch (e) { return ''; } };

/**
 * Compares the backup with this browser. Each changed key gets take=true when it is safe to take the backup's
 * value (the local value is missing, or did not change since the last backup/restore here).
 *  -> [{ key, label, state: 'new' | 'changed' | 'localOnly', localChanged, take }]
 */
export function diffEdits(local, incoming, base = loadBase()) {
  const out = [];
  for (const k of new Set([...Object.keys(local), ...Object.keys(incoming)])) {
    const a = local[k], b = incoming[k];
    if (a === b) continue;
    const label = labelOf(k);
    if (b == null) { out.push({ key: k, label, state: 'localOnly', localChanged: true, take: false }); continue; }
    if (a == null) { out.push({ key: k, label, state: 'new', localChanged: false, take: true }); continue; }
    const localChanged = !base[k] || base[k] !== fp(a);
    out.push({ key: k, label, state: 'changed', localChanged, take: !localChanged });
  }
  return out.sort((x, y) => x.label.localeCompare(y.label, 'tr'));
}

/** writes the chosen backup values into this browser */
export function applyEdits(incoming, keys, st = store()) {
  let n = 0;
  for (const k of keys) if (isEditKey(k) && typeof incoming[k] === 'string') { try { st?.setItem(k, incoming[k]); n++; } catch (e) { /* full */ } }
  return n;
}

/** fetches the site's backup file (or null) */
export async function fetchSiteBackup(base = 'data/') {
  try { const r = await fetch(base + BACKUP_FILE, { cache: 'no-cache' }); if (!r.ok) return null; const t = await r.text(); return t.slice(0, 200).includes(`"${BACKUP_FORMAT}"`) ? t : null; } catch (e) { return null; }
}
