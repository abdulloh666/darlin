// Games live in this browser (IndexedDB) and, on claude.ai, also in the viewer's private
// data area, so they follow the person to other devices.
const mem = { games: new Map(), blobs: new Map() };
const open = new Promise(ok => {
  try {
    const r = indexedDB.open('chess-review', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('games', { keyPath: 'id' }); r.result.createObjectStore('blobs'); };
    r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null);
  } catch { ok(null); }
});
async function tx(store, mode, f) {
  const d = await open; if (!d) return undefined;
  return new Promise(ok => {
    try { const t = d.transaction(store, mode), q = f(t.objectStore(store)); q.onsuccess = () => ok(q.result); q.onerror = t.onabort = () => ok(undefined); }
    catch { ok(undefined); }
  });
}
export const blobGet = k => tx('blobs', 'readonly', s => s.get(k));
export const blobPut = (k, b) => tx('blobs', 'readwrite', s => s.put(b, k));

let cloud = null;           // {db, base}
export const sync = { state: 'local', onChange() {} };
const chain = new Map();    // one write at a time per document
function push(g) {
  if (!cloud) return;
  const c = cloud, body = { t: g.t, deleted: !!g.deleted, json: JSON.stringify(g) };
  chain.set(g.id, (chain.get(g.id) || Promise.resolve()).then(() => c.db.doc(c.base + '/' + g.id).set(body))
    .then(() => { sync.state = 'synced'; }, () => { sync.state = 'error'; }).then(() => sync.onChange()));
}
export async function loadGames() {
  for (const g of await tx('games', 'readonly', s => s.getAll()) || []) mem.games.set(g.id, g);
}
export const games = () => [...mem.games.values()].filter(g => !g.deleted).sort((a, b) => b.added - a.added);
export const getGame = id => { const g = mem.games.get(id); return g && !g.deleted ? g : null; };
export function saveGame(g) { g.t = Date.now(); mem.games.set(g.id, g); tx('games', 'readwrite', s => s.put(g)); push(g); }
export function deleteGame(id) { const g = mem.games.get(id); if (g) saveGame({ id, added: g.added, deleted: true }); }

export async function connect(onMerged) {
  try {
    const db = await window.claude?.use?.('db'), user = db && await window.claude.use('user'), id = user && await user.id();
    if (!id) return;
    const base = 'data/users/' + id, snap = await db.collection(base).get();
    cloud = { db, base }; const seen = new Map(); let changed = false;
    for (const d of snap.docs) {
      const v = d.data(); let g; try { g = JSON.parse(v.json); } catch { continue; }
      if (!g || !g.id) continue;
      seen.set(g.id, g.t); const mine = mem.games.get(g.id);
      if (!mine || mine.t < g.t) { mem.games.set(g.id, g); tx('games', 'readwrite', s => s.put(g)); changed = true; }
    }
    for (const g of mem.games.values()) if (!(seen.get(g.id) >= g.t)) push(g);
    sync.state = 'synced'; sync.onChange(); if (changed) onMerged();
  } catch { sync.state = 'error'; sync.onChange(); }
}
