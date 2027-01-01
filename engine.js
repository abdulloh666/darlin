// A pool of single-threaded Stockfish workers. Each analyses a different position,
// so a review uses several CPU cores without needing special server headers.
import { blobGet, blobPut } from './store.js';

export const ENGINES = {
  lite: { name: 'Stockfish 19 Lite', js: 'stockfish-19-lite-single.js', parts: ['stockfish-19-lite-single.wasm'], size: 1845971 },
  full: { name: 'Stockfish 19', js: 'stockfish-19-single.js', parts: ['full-0.bin', 'full-1.bin', 'full-2.bin', 'full-3.bin'], size: 99169054 },
};
const here = f => new URL('sf/' + f, import.meta.url).href;

const wait = ms => new Promise(r => setTimeout(r, ms));
// A phone connection often drops for a moment, so every file gets three tries.
async function grab(url, read) {
  for (let n = 1; ; n++) {
    try { const r = await fetch(url); if (!r.ok) throw Error('download error ' + r.status); return await read(r); }
    catch (e) { if (n === 3) throw Error(`Could not download the engine (${e.message})`); await wait(700 * n); }
  }
}
async function download(kind, onProgress, fresh) {
  const spec = ENGINES[kind], key = 'sf19-' + kind;
  const saved = !fresh && await Promise.race([blobGet(key), wait(5000)]);
  if (saved && saved.size === spec.size) { // a saved file can turn out to be unreadable, so look before trusting it
    try { return kind === 'lite' ? await saved.arrayBuffer() : (await saved.slice(-1000).arrayBuffer(), saved); } catch {}
  }
  const chunks = []; let got = 0;
  for (const p of spec.parts) {
    const part = await grab(here(p), async r => {
      const rd = r.body.getReader(), own = []; let n = 0;
      for (;;) { const { done, value } = await rd.read(); if (done) return { own, n }; own.push(value); n += value.length; onProgress?.((got + n) / spec.size); }
    });
    chunks.push(...part.own); got += part.n;
  }
  const blob = new Blob(chunks, { type: 'application/wasm' });
  if (blob.size !== spec.size) throw Error('The engine download was incomplete');
  blobPut(key, blob);
  return kind === 'lite' ? blob.arrayBuffer() : blob; // the small one goes to the workers as plain bytes
}
// Second way to start: the page fetches the scripts itself and hands them over in one piece.
async function inline(kind) {
  const [boot, js] = await Promise.all(['worker.js', ENGINES[kind].js].map(f => grab(here(f), r => r.text())));
  return { boot: URL.createObjectURL(new Blob([boot], { type: 'text/javascript' })), js: URL.createObjectURL(new Blob([js], { type: 'text/javascript' })) };
}

const DEFAULTS = { 'Skill Level': 20, UCI_LimitStrength: false, UCI_Elo: 3190, MultiPV: 1 };

class Worker1 {
  constructor(kind, blob, hash, src) {
    this.opts = {}; this.job = null;
    this.w = new Worker(src?.boot || here('worker.js'));
    this.ready = new Promise((ok, no) => {
      this.w.onerror = e => { e.preventDefault?.(); no(Error(e.message || 'The engine file could not be opened')); this.fail?.(Error('Engine stopped')); };
      this.w.onmessage = e => {
        const l = String(e.data);
        if (l === 'booted') { this.send('uci'); this.send('setoption name Hash value ' + hash); this.send('isready'); }
        else if (l === 'readyok') ok();
        else this.line(l);
      };
      setTimeout(() => no(Error('The engine took too long to start')), kind === 'full' ? 90000 : 30000);
    });
    this.w.postMessage({ js: src?.js || here(ENGINES[kind].js), blob });
  }
  send(s) { this.w.postMessage(s); }
  line(l) {
    const j = this.job; if (!j) return;
    if (l.startsWith('info ') && l.includes(' pv ') && !/(upper|lower)bound/.test(l)) {
      const m = l.match(/ depth (\d+).*?(?: multipv (\d+))?.* score (cp|mate) (-?\d+).* pv (.+)$/);
      if (!m) return;
      const mp = +(l.match(/ multipv (\d+)/)?.[1] || 1), s = j.fen.split(' ')[1] === 'w' ? 1 : -1, v = +m[4] * s;
      const e = m[3] === 'cp' ? { cp: v } : { cp: Math.sign(v || -s) * (100000 - Math.abs(v)), m: v };
      j.lines[mp - 1] = { ...e, depth: +m[1], pv: m[5].trim().split(' ').slice(0, 12) };
      j.onInfo?.(j.lines.filter(Boolean));
    } else if (l.startsWith('bestmove')) {
      this.job = null;
      j.resolve({ best: l.split(' ')[1], lines: j.lines.filter(Boolean), cancelled: j.cancelled });
      this.idle?.();
    }
  }
  run(j) {
    this.job = j; j.worker = this; j.lines = [];
    const want = { ...DEFAULTS, ...j.options };
    for (const k in want) if (this.opts[k] !== want[k]) { this.send(`setoption name ${k} value ${want[k]}`); this.opts[k] = want[k]; }
    this.send(j.moves?.length ? `position fen ${j.start} moves ${j.moves.join(' ')}` : 'position fen ' + j.fen); this.send('go ' + j.go);
  }
}

class Pool {
  // One engine is enough to work. The others join one at a time, and it is fine if the device has no room for them.
  constructor(kind, blob, n, src) {
    this.kind = kind; this.q = []; this.ws = [];
    this.add = () => {
      const w = new Worker1(kind, blob, kind === 'full' ? 64 : 32, src);
      w.idle = () => this.next();
      w.fail = err => this.lost(w, err);
      return w.ready.then(() => { if (this.over) return w.w.terminate(); w.up = true; this.ws.push(w); this.next(); }, e => { w.w.terminate(); throw e; });
    };
    this.ready = this.add();
    this.ready.then(async () => { for (let i = 1; i < n && !this.closing && !this.over; i++) await this.add(); }).catch(() => {});
  }
  stop() { this.over = true; this.ws.forEach(w => w.w.terminate()); }
  lost(w, err) { // an engine crashed while working: give its position to another one
    if (!w.up) return; w.up = false; w.w.terminate(); this.ws = this.ws.filter(x => x !== w);
    const j = w.job; w.job = null;
    if (j) { j.tries = (j.tries || 0) + 1; j.cancelled ? j.resolve({ lines: [], cancelled: true }) : j.tries > 2 ? j.reject(err) : this.q.unshift(j); }
    if (this.ws.length) return this.next();
    if (this.closing && !this.q.length) return;
    this.add().catch(e => { this.q.splice(0).forEach(x => x.reject(e)); this.dead?.(e); });
  }
  next() {
    for (const w of this.ws) if (!w.job && this.q.length) w.run(this.q.shift());
    if (this.closing && !this.q.length && this.ws.every(w => !w.job)) this.stop();
  }
}

// The Lite engine is ready almost at once. The full one replaces it when it has downloaded.
export const engine = {
  pool: null, status: 'starting', progress: 0, loading: null, error: '', onChange() {},
  get name() { return this.pool ? ENGINES[this.pool.kind].name : 'Stockfish'; },
  async use(kind) {
    if (this.pool?.kind === kind || this.loading === kind) return;
    this.loading = kind; this.progress = 0; this.error = ''; this.onChange();
    try {
      const cores = navigator.hardwareConcurrency || 2, phone = matchMedia('(pointer:coarse)').matches;
      const n = Math.max(1, Math.min(phone ? (kind === 'full' ? 1 : 2) : kind === 'full' ? (navigator.deviceMemory < 8 ? 1 : 3) : 4, cores - 1));
      let p, why = [];
      for (let t = 0; t < 2 && !p; t++) { // if it does not start, try once more with a fresh download and the second way of starting
        try {
          const blob = await download(kind, x => { if (this.loading === kind) { this.progress = x; this.onChange(); } }, t > 0);
          const q = new Pool(kind, blob, n, t ? await inline(kind) : null); await q.ready; p = q;
        } catch (e) { if (!why.includes(e.message)) why.push(e.message); if (this.loading !== kind) return; }
      }
      if (!p) throw Error(why.join('. Then: '));
      if (this.loading !== kind) { p.stop(); return; }
      p.dead = e => { if (this.pool === p) { this.pool = null; this.error = e.message; this.onChange(); } };
      const old = this.pool; this.pool = p; this.loading = null;
      if (old) { old.closing = true; old.next(); }
      this.waiters.splice(0).forEach(f => f[0]());
    } catch (e) {
      if (this.loading === kind) this.loading = null;
      this.error = e.message;
      if (!this.pool) this.waiters.splice(0).forEach(f => f[1](e));
    }
    this.onChange();
  },
  waiters: [],
  // go: UCI limits such as "movetime 800". Returns {promise, cancel}.
  job({ fen, start, moves, go, options, onInfo, first }) {
    const j = { fen, start, moves, go, options, onInfo };
    j.promise = (async () => {
      if (!this.pool) await new Promise((a, b) => this.waiters.push([a, b]));
      if (j.cancelled) return { lines: [], cancelled: true };
      const p = this.pool;
      return new Promise((resolve, reject) => { Object.assign(j, { resolve, reject, pool: p }); first ? p.q.unshift(j) : p.q.push(j); p.next(); });
    })();
    j.promise.catch(() => {});
    j.cancel = () => {
      if (j.cancelled) return; j.cancelled = true; j.onInfo = null;
      const i = j.pool ? j.pool.q.indexOf(j) : -1;
      if (i >= 0) { j.pool.q.splice(i, 1); j.resolve({ lines: [], cancelled: true }); }
      else if (j.worker?.job === j) j.worker.send('stop');
    };
    return j;
  },
};
