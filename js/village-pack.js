// village-pack.js: packs the family games' saved progress on this web address into one file.
//
// The same file, byte for byte, is in the Family Hub village (familyhub: src/move/village-pack.js, where it
// is written) and in each game the village hosts. Change it only in familyhub and copy it to the games;
// the village's check compares every copy with this one.
//
// Why it exists: an iPad keeps saved data separately for each web address, and separately again for each
// Home Screen icon. When the games moved under the village's address, their progress stayed behind in each
// game's old icon or in Safari. "Pack for the village" in a game at its old address makes the file, and the
// village's "Bring in old progress" reads it (village-bring.js, which only the village has: bringing in
// replaces other games' data, which a game must never do). The village's "Save everything to Files" makes
// the same kind of file as a backup.
//
// This file only reads: it never writes, changes or deletes any storage.
//
// The file is an ordinary zip, stored without compression (recordings and pictures are compressed already):
//   pack.json        what was packed: for each game, its localStorage entries and its IndexedDB databases
//                    (version, stores, indexes, every record), with every binary value (a recording, a
//                    picture) replaced by the name of the entry that holds its bytes
//   files/000001...  those binary values, byte for byte
//
// Only the names listed in GAMES are read: nothing of the village's own (fh- keys, Firebase's sign-in) and
// nothing of any other site. Plain ES2022, no imports, for iOS Safari 17.

export const PACK_APP = 'familyhub-pack';
export const PACK_VERSION = 1;

// The village writes its own address here every time it starts. A game that finds it (same address) is
// running inside the village: it shows a way back there, and has no need of "Pack for the village".
export const HOME_KEY = 'fh-home';

// Every game the village hosts, with the storage names it uses. local: localStorage key prefixes.
// dbs: IndexedDB database names. Dance Crew's crew- names are the ones it used before its prefix, which it
// still reads. Solo Studio joins later, after its showcase.
export const GAMES = [
  { id: 'upanyway', name: 'Up Anyway', local: ['upanyway:'], dbs: [] },
  { id: 'facelab', name: 'Face Lab', local: ['facelab.'], dbs: ['facelab-gallery'] },
  { id: 'sketchquest', name: 'Sketch Quest', local: [], dbs: ['sketch-quest'] },
  { id: 'voicebooth', name: 'Voice Booth', local: [], dbs: ['voice-booth'] },
  { id: 'cubequest', name: 'Cube Quest', local: ['cube-quest-', 'cq-voice'], dbs: [] },
  { id: 'dancecrew', name: 'Dance Crew', local: ['dancecrew:', 'crew-game-v1', 'crew-calibration', 'crew-readaloud'], dbs: ['dancecrew-media'] },
];

// A problem to show to the grown-up as it is.
export class PackError extends Error {}

export function gameOf(id) {
  const g = GAMES.find((x) => x.id === id);
  if (!g) throw new PackError(`Unknown game "${id}".`);
  return g;
}

// ---------------------------------------------------------------- the village's address

// The village's page on this address, or null when this page is not inside the village.
export function villageHome() {
  try {
    const v = window.localStorage.getItem(HOME_KEY);
    if (!v) return null;
    const u = new URL(v, window.location.href);
    return u.origin === window.location.origin ? u.href : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- reading storage

export function localKeys(g) {
  const out = [];
  const ls = window.localStorage;
  for (let i = 0; i < ls.length; i++) {
    const k = ls.key(i);
    if (k !== null && g.local.some((p) => k.startsWith(p))) out.push(k);
  }
  return out.sort();
}

export const request = (r) => new Promise((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
export const finished = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error || new Error('The database transaction was aborted.'));
});

// The databases on this address, or null when the browser can't list them.
export async function databaseNames() {
  if (typeof indexedDB === 'undefined') return new Set();
  if (typeof indexedDB.databases !== 'function') return null;
  return new Set((await indexedDB.databases()).map((d) => d.name));
}

// Open a database only if it already exists. Opening a missing one would create it empty, and its game
// would then never set it up, so a new one is aborted before it is made.
export function openExisting(name) {
  return new Promise((resolve, reject) => {
    let wasNew = false;
    const r = indexedDB.open(name);
    r.onupgradeneeded = () => { wasNew = true; r.transaction.abort(); };
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    r.onerror = (e) => {
      if (wasNew) { e.preventDefault(); resolve(null); } else reject(r.error);
    };
  });
}

// Every store, index and record of one database, read in one transaction.
async function readDatabase(name) {
  const db = await openExisting(name);
  if (!db) return null;
  try {
    const names = [...db.objectStoreNames];
    const out = { name, version: db.version, stores: [] };
    if (!names.length) return out;
    const tx = db.transaction(names, 'readonly');
    const reads = names.map((storeName) => {
      const s = tx.objectStore(storeName);
      const entry = {
        name: storeName, keyPath: s.keyPath, autoIncrement: s.autoIncrement, records: [],
        indexes: [...s.indexNames].map((n) => {
          const i = s.index(n);
          return { name: n, keyPath: i.keyPath, unique: i.unique, multiEntry: i.multiEntry };
        }),
      };
      out.stores.push(entry);
      return new Promise((resolve, reject) => {
        const c = s.openCursor();
        c.onsuccess = () => {
          const cur = c.result;
          if (!cur) { resolve(); return; }
          entry.records.push([cur.primaryKey, cur.value]);
          cur.continue();
        };
        c.onerror = () => reject(c.error);
      });
    });
    await Promise.all([...reads, finished(tx)]);
    return out;
  } finally {
    db.close();
  }
}

// ---------------------------------------------------------------- values to JSON and back

export const VIEWS = ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array',
  'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'DataView'];

// Turns a stored value into JSON. Binary values go to addFile(blob), which returns the entry's name.
function encoder(addFile) {
  const enc = (v) => {
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : { $t: 'num', v: String(v) };
    if (v === undefined) return { $t: 'undef' };
    if (typeof v === 'bigint') return { $t: 'bigint', v: String(v) };
    if (Array.isArray(v)) return Array.from(v, enc);
    if (v instanceof Date) return { $t: 'date', v: v.getTime() };
    if (typeof File !== 'undefined' && v instanceof File) {
      return { $t: 'file', f: addFile(v), type: v.type, name: v.name, lastModified: v.lastModified };
    }
    if (v instanceof Blob) return { $t: 'blob', f: addFile(v), type: v.type };
    if (v instanceof ArrayBuffer) return { $t: 'ab', f: addFile(new Blob([v])) };
    if (ArrayBuffer.isView(v)) {
      const kind = v.constructor.name;
      if (!VIEWS.includes(kind)) throw new PackError(`Can't pack a ${kind}.`);
      return { $t: 'view', kind, f: addFile(new Blob([new Uint8Array(v.buffer, v.byteOffset, v.byteLength)])) };
    }
    if (v instanceof Map) return { $t: 'map', v: [...v].map(([a, b]) => [enc(a), enc(b)]) };
    if (v instanceof Set) return { $t: 'set', v: [...v].map(enc) };
    if (typeof v === 'object') {
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw new PackError("Can't pack this kind of saved value.");
      const o = {};
      for (const k of Object.keys(v)) o[k] = enc(v[k]);
      return Object.prototype.hasOwnProperty.call(v, '$t') ? { $t: 'obj', v: o } : o;
    }
    throw new PackError(`Can't pack a ${typeof v}.`);
  };
  return enc;
}

// ---------------------------------------------------------------- what a game's data holds, in words

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// A short description of one game's packed data, such as "progress, 31 recordings".
export function describe(id, data) {
  const local = new Map(data.local);
  const count = (db, store) => {
    const d = data.dbs.find((x) => x.name === db);
    const s = d && d.stores.find((x) => x.name === store);
    return s ? s.records.length : 0;
  };
  const json = (key, fallback) => {
    try { const v = JSON.parse(local.get(key)); return v === null || v === undefined ? fallback : v; } catch { return fallback; }
  };
  const parts = [];
  if (id === 'upanyway') {
    if (local.has('upanyway:save')) parts.push('progress');
  } else if (id === 'facelab') {
    const players = json('facelab.profiles', []);
    if (Array.isArray(players) && players.length) parts.push(plural(players.length, 'player', 'players'));
    const pictures = count('facelab-gallery', 'snapshots');
    if (pictures) parts.push(plural(pictures, 'picture', 'pictures'));
  } else if (id === 'sketchquest') {
    if (count('sketch-quest', 'kv')) parts.push('progress');
    const drawings = count('sketch-quest', 'art');
    if (drawings) parts.push(plural(drawings, 'drawing', 'drawings'));
  } else if (id === 'voicebooth') {
    if (count('voice-booth', 'kv')) parts.push('progress');
    const takes = count('voice-booth', 'takes');
    if (takes) parts.push(plural(takes, 'recording', 'recordings'));
  } else if (id === 'cubequest') {
    const stars = json('cube-quest-stars', {});
    const n = stars && typeof stars === 'object' ? Object.values(stars).filter(Boolean).length : 0;
    if (n) parts.push(plural(n, 'star', 'stars'));
  } else if (id === 'dancecrew') {
    if (local.has('dancecrew:game-v1') || local.has('crew-game-v1')) parts.push('progress');
    const clips = count('dancecrew-media', 'clips');
    if (clips) parts.push(plural(clips, 'clip', 'clips'));
  }
  return parts.length ? parts.join(', ') : 'settings';
}

// ---------------------------------------------------------------- zip (stored), with CRC-32

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export async function crcOf(blob) {
  let c = 0xffffffff;
  const STEP = 8 * 1024 * 1024;
  for (let at = 0; at < blob.size; at += STEP) {
    const bytes = new Uint8Array(await blob.slice(at, at + STEP).arrayBuffer());
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

async function makeZip(entries, when) {
  if (entries.length > 0xffff) throw new PackError('Too much to pack into one file.');
  const text = new TextEncoder();
  const time = ((when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1)) & 0xffff;
  const date = (((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()) & 0xffff;
  const body = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const name = text.encode(e.name);
    const size = e.blob.size;
    if (size >= 0xffffffff || offset + 30 + name.length + size >= 0xffffffff) throw new PackError('Too much to pack into one file.');
    const crc = await crcOf(e.blob);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x0800, true); // names are UTF-8
    h.setUint16(8, 0, true); // stored
    h.setUint16(10, time, true);
    h.setUint16(12, date, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, size, true);
    h.setUint32(22, size, true);
    h.setUint16(26, name.length, true);
    h.setUint16(28, 0, true);
    body.push(h.buffer, name, e.blob);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, time, true);
    c.setUint16(14, date, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, size, true);
    c.setUint32(24, size, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(c.buffer, name);
    offset += 30 + name.length + size;
  }
  const centralSize = central.reduce((n, p) => n + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...body, ...central, end.buffer], { type: 'application/zip' });
}

// ---------------------------------------------------------------- packing

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => String(n).padStart(2, '0');

// "6 Dec 2026, 10:42" in the iPad's own time.
export function when(d) {
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

function fileName(kind, ids, d) {
  const what = kind === 'backup' ? 'Family Hub backup'
    : ids.length === 1 ? `${gameOf(ids[0]).name} for the village` : 'Games for the village';
  const stamp = `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} ${two(d.getHours())}${two(d.getMinutes())}`;
  return `${what} ${stamp}.zip`.replace(/[\\/:*?"<>|]/g, '');
}

// Pack every listed game that has anything saved on this address (or only the ids in `only`).
// kind: 'move' (Pack for the village) or 'backup' (Save everything to Files).
// Gives { blob, name, made, games: [{ id, name, summary }] }, or null when nothing is saved here.
export async function pack({ kind = 'move', only = null } = {}) {
  const files = [];
  const encode = encoder((blob) => {
    files.push(blob);
    return `files/${String(files.length).padStart(6, '0')}`;
  });
  const existing = await databaseNames();
  const games = {};
  for (const g of GAMES) {
    if (only && !only.includes(g.id)) continue;
    const local = localKeys(g).map((k) => [k, window.localStorage.getItem(k)]);
    const dbs = [];
    for (const name of g.dbs) {
      if (existing && !existing.has(name)) continue;
      const d = await readDatabase(name);
      if (!d) continue;
      dbs.push({
        name: d.name, version: d.version,
        stores: d.stores.map((s) => ({ ...s, records: s.records.map(([k, v]) => [encode(k), encode(v)]) })),
      });
    }
    if (local.length || dbs.some((d) => d.stores.some((s) => s.records.length))) games[g.id] = { local, dbs };
  }
  const ids = Object.keys(games);
  if (!ids.length) return null;
  const made = new Date();
  const header = {
    app: PACK_APP, version: PACK_VERSION, kind, made: made.toISOString(),
    from: window.location.origin + window.location.pathname,
    standalone: window.navigator.standalone === true, games,
  };
  const entries = [{ name: 'pack.json', blob: new Blob([JSON.stringify(header)], { type: 'application/json' }) }];
  files.forEach((blob, i) => entries.push({ name: `files/${String(i + 1).padStart(6, '0')}`, blob }));
  return {
    blob: await makeZip(entries, made), name: fileName(kind, ids, made), made,
    games: ids.map((id) => ({ id, name: gameOf(id).name, summary: describe(id, games[id]) })),
  };
}

// Offer the file: the share sheet where there is one (on the iPad: Save to Files), a download otherwise.
// Call it straight from a tap. Gives 'shared', 'cancelled' or 'downloaded'.
export async function offerFile(blob, name) {
  const file = new File([blob], name, { type: 'application/zip' });
  const nav = window.navigator;
  if (typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file] });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
      throw e;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return 'downloaded';
}
