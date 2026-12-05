// Before/After clips and photos. IndexedDB on this device only: never uploaded, never in
// localStorage, never in a backup file (the backup carries only their ids). The database name
// carries the app prefix because the origin is shared with another app (see storage-keys.js);
// only this app's own database is ever deleted.
// Importable in Node (tests): nothing touches IndexedDB or the DOM until a function is called.
import { MEDIA } from './v3-config.js';

const STORE = 'clips';
const MB = 1024 * 1024;
let dbp = null;

export const DB_NAME = MEDIA.dbName;
export const mediaId = () => 'm' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
export const kindOf = type => (/^video\//.test(type || '') ? 'video' : /^image\//.test(type || '') ? 'photo' : null);
export const supported = () => typeof indexedDB !== 'undefined';

/**
 * Can this clip or photo be kept? Pure.
 * meta: { kind, size (bytes), duration (s, videos only) }; usedBytes: what is stored already.
 * → { ok: true } or { ok: false, reason: 'kind' | 'unplayable' | 'long' | 'big' | 'full', seconds? }
 */
export function checkMedia({ kind, size = 0, duration = 0 } = {}, usedBytes = 0) {
  if (kind !== 'video' && kind !== 'photo') return { ok: false, reason: 'kind' };
  if (kind === 'video' && !(duration > 0 && Number.isFinite(duration))) return { ok: false, reason: 'unplayable' };
  if (kind === 'video' && duration > MEDIA.maxClipSeconds + MEDIA.clipToleranceSeconds) return { ok: false, reason: 'long', seconds: Math.round(duration) };
  if (size > (kind === 'video' ? MEDIA.maxClipMB : MEDIA.maxPhotoMB) * MB) return { ok: false, reason: 'big' };
  if (usedBytes + size > MEDIA.totalMB * MB) return { ok: false, reason: 'full' };
  return { ok: true };
}

export const formatMB = bytes => (bytes < MB ? `${Math.max(0.1, bytes / MB).toFixed(1)} MB` : `${Math.round(bytes / MB)} MB`);

// ---------------------------------------------------------------- IndexedDB
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
      req.onsuccess = () => {
        const d = req.result;
        d.onversionchange = () => { d.close(); dbp = null; };
        resolve(d);
      };
      req.onerror = () => { dbp = null; reject(req.error); };
      req.onblocked = () => { dbp = null; reject(new Error('blocked')); };
    });
  }
  return dbp;
}
async function run(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    let out;
    const req = fn(store);
    if (req) req.onsuccess = () => { out = req.result; };
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('abort'));
  });
}

/** Keep a clip/photo. Stored as bytes + type (the most dependable form in iPad home-screen apps). */
export async function saveMedia(file, meta = {}) {
  const buf = await file.arrayBuffer();
  const rec = {
    id: mediaId(), type: file.type || 'application/octet-stream', kind: meta.kind || kindOf(file.type), size: buf.byteLength,
    duration: meta.duration || 0, width: meta.width || 0, height: meta.height || 0, created: Date.now(),
    owner: meta.owner || null, name: String(file.name || '').slice(0, 80), data: buf,
  };
  await run('readwrite', s => s.put(rec));
  requestPersist();
  return { id: rec.id, kind: rec.kind, size: rec.size, duration: rec.duration };
}

/** One clip as a Blob (or null when it isn't on this device). */
export async function getMedia(id) {
  if (!id || !supported()) return null;
  try {
    const rec = await run('readonly', s => s.get(id));
    return rec ? { ...rec, blob: new Blob([rec.data], { type: rec.type }) } : null;
  } catch { return null; }
}

/** Everything stored, without the bytes (for the parent list and usage). */
export async function listMedia() {
  if (!supported()) return [];
  const out = [];
  const d = await db();
  await new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      const { data, ...meta } = c.value;
      out.push(meta);
      c.continue();
    };
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  return out.sort((a, b) => b.created - a.created);
}

export async function deleteMedia(id) {
  await run('readwrite', s => s.delete(id));
}

/** Bytes used by this app's clips, the device's view of this website, and whether it is kept safe. */
export async function usage() {
  const list = await listMedia().catch(() => []);
  const bytes = list.reduce((n, m) => n + (m.size || 0), 0);
  let site = null, persisted = null;
  try { const e = await navigator.storage?.estimate?.(); if (e) site = { usage: e.usage || 0, quota: e.quota || 0 }; } catch { /* optional */ }
  try { persisted = await navigator.storage?.persisted?.() ?? null; } catch { /* optional */ }
  return { bytes, count: list.length, capBytes: MEDIA.totalMB * MB, site, persisted, list };
}

/** Ask the browser to keep this app's data even when space runs low (iPad decides). */
export function requestPersist() {
  try { return navigator.storage?.persist?.() ?? Promise.resolve(false); } catch { return Promise.resolve(false); }
}

/** Start over: delete this app's media database (and only this app's). */
export async function eraseAllMedia() {
  if (!supported()) return;
  try { (await dbp)?.close(); } catch { /* not open */ }
  dbp = null;
  await new Promise(resolve => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

// ---------------------------------------------------------------- measuring a picked file
/** Reads a video's length (or a photo's size) in the browser. Resolves { kind, duration, width, height, ok }. */
export function measure(file, timeoutMs = 8000) {
  const kind = kindOf(file.type) || (/\.(mov|mp4|m4v|webm)$/i.test(file.name || '') ? 'video' : /\.(jpe?g|png|heic|gif|webp)$/i.test(file.name || '') ? 'photo' : null);
  const url = URL.createObjectURL(file);
  const done = r => { URL.revokeObjectURL(url); return r; };
  if (kind === 'photo') {
    return new Promise(resolve => {
      const img = new Image();
      const t = setTimeout(() => resolve(done({ kind, ok: true, width: 0, height: 0 })), timeoutMs); // HEIC etc.: keep it, the iPad shows it
      img.onload = () => { clearTimeout(t); resolve(done({ kind, ok: true, width: img.naturalWidth, height: img.naturalHeight })); };
      img.onerror = () => { clearTimeout(t); resolve(done({ kind, ok: true, width: 0, height: 0 })); };
      img.src = url;
    });
  }
  if (kind !== 'video') return Promise.resolve(done({ kind: null, ok: false }));
  return new Promise(resolve => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'metadata';
    let settled = false;
    const finish = r => { if (settled) return; settled = true; clearTimeout(t); v.removeAttribute('src'); v.load?.(); resolve(done(r)); };
    const t = setTimeout(() => finish({ kind, ok: false, duration: 0 }), timeoutMs);
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration) && v.duration > 0) return finish({ kind, ok: true, duration: v.duration, width: v.videoWidth, height: v.videoHeight });
      // Some recordings only learn their length after a seek to the end.
      v.ondurationchange = () => { if (Number.isFinite(v.duration) && v.duration > 0) finish({ kind, ok: true, duration: v.duration, width: v.videoWidth, height: v.videoHeight }); };
      try { v.currentTime = 1e7; } catch { finish({ kind, ok: false, duration: 0 }); }
    };
    v.onerror = () => finish({ kind, ok: false, duration: 0 });
    v.src = url;
  });
}
