// Starts Stockfish from bytes the page has already downloaded, so several
// engines can share one download. First message: {js, blob}. After that: UCI text.
addEventListener('message', function boot(e) {
  removeEventListener('message', boot);
  e.stopImmediatePropagation();
  self.fetch = async () => new Response(e.data.blob, { headers: { 'Content-Type': 'application/wasm' } });
  importScripts(e.data.js);
  postMessage('booted');
});
