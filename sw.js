// Keeps a copy of the site for when there is no connection. With a connection, the newest files are used.
const CACHE = 'darlin-2', SHELL = ["./", "app.js", "style.css", "board.js", "badges.js", "coach.js", "review.js", "engine.js", "store.js", "chess.js", "pieces.js", "scan.js", "logo.svg", "manifest.webmanifest", "data/openings.json", "data/pieces.json", "font/figtree-latin.woff2", "icons/192.png", "sf/worker.js", "sf/stockfish-19-lite-single.js", "sf/stockfish-19-single.js", "sound/move.wav", "sound/capture.wav", "sound/check.wav", "sound/end.wav"];
addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('darlin-') && k !== CACHE).map(k => caches.delete(k)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /\.(bin|wasm)$/.test(u.pathname)) return; // the page stores the engines itself
  e.respondWith((async () => {
    const c = await caches.open(CACHE), old = () => c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    net.catch(() => {});
    const slow = new Promise(r => setTimeout(r, 4000)).then(old); // a very weak connection: use the saved copy
    try { return await Promise.race([net, slow.then(r => r || net)]); } catch { return await old() || Response.error(); }
  })());
});
