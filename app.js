import { Chess } from './chess.js';
import { Board, SRC } from './board.js';
import { badge } from './badges.js';
import { ORDER, unpack, readBoard, seat, mover, toFen, problem } from './scan.js';
import { engine, ENGINES } from './engine.js';
import { loadGames, games, getGame, saveGame, deleteGame, connect, sync } from './store.js';
import { whyBest, purpose, up, title, ending, atEnd, say as words } from './coach.js';
import { LABEL, ERR, winPct, evalText, pvSan, terminal, classify, analyse, VERSION } from './review.js';

const $ = s => document.querySelector(s), panel = $('#panel');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fail = f => (...a) => Promise.resolve(f(...a)).catch(e => say(e.message || 'Something went wrong'));
let prefs = {}; try { prefs = JSON.parse(localStorage.getItem('cr.prefs')) || {}; } catch {}
const setPref = (k, v) => { prefs[k] = v; try { localStorage.setItem('cr.prefs', JSON.stringify(prefs)); } catch {} };
let sayT; const say = t => { $('#say').textContent = t; clearTimeout(sayT); sayT = setTimeout(() => $('#say').textContent = '', 4000); };
const TABS = [['home', 'Home'], ['review', 'Review'], ['games', 'Games'], ['practice', 'Practice'], ['play', 'Play'], ['progress', 'Progress']];
const SPEED = { quick: ['Quick', 300], normal: ['Normal', 1000], deep: ['Deep', 3000] };
const st = { tab: 'home', id: null, ply: 0, flip: null, draft: '' };
let play = { you: 'w', level: prefs.level || 'club', moves: [], on: false }, prac = null, book = new Map();
const board = new Board($('#board'));

/* board colours: light square, dark square, arrow */
const BOARDS = { green: ['Green', '#eef0d8', '#74975a', '#0a6fe0'], blue: ['Blue', '#eaf0f6', '#7b9dc2', '#1f9150'], wood: ['Wood', '#f2dfc0', '#b88a63', '#0a6fe0'], grey: ['Grey', '#e8eaed', '#8d99a6', '#0a6fe0'], purple: ['Purple', '#efe9f7', '#9b88c6', '#1f9150'] };
function paint() {
  const k = BOARDS[prefs.board] ? prefs.board : 'green', [, l, d, a] = BOARDS[k], z = $('#stage').style;
  z.setProperty('--bl', l); z.setProperty('--bd', d); z.setProperty('--arr', a);
  $('#brd i').style.background = `linear-gradient(135deg,${l} 50%,${d} 50%)`;
  $('#themes').innerHTML = Object.entries(BOARDS).map(([n, [t, x, y]]) => `<button data-board="${n}" aria-label="${t} board" title="${t}" aria-pressed="${n === k}"><i style="background:linear-gradient(135deg,${x} 50%,${y} 50%)"></i></button>`).join('');
}

const menu = on => { $('#themes').hidden = !on; $('#brd').setAttribute('aria-expanded', on); };
document.addEventListener('pointerdown', e => { if (!e.target.closest('#pick')) menu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#themes').hidden) { menu(false); $('#brd').focus(); } });

/* sound */
const files = Object.fromEntries(['move', 'capture', 'check', 'end'].map(k => [k, fetch(`sound/${k}.wav`).then(r => { if (!r.ok) throw Error('Sound missing'); return r.arrayBuffer(); }).catch(() => null)]));
let ac, clips; // the audio context has to be made after a click or key press
async function sound(m) {
  if (prefs.mute) return;
  try {
    ac ||= new AudioContext(); ac.resume();
    clips ||= Object.fromEntries(Object.entries(files).map(([k, f]) => [k, f.then(b => b && ac.decodeAudioData(b))]));
    const buf = await clips[m === 'end' ? 'end' : /[+#]$/.test(m?.san) ? 'check' : m?.captured ? 'capture' : 'move']; if (!buf) return;
    const n = ac.createBufferSource(); n.buffer = buf; n.connect(ac.destination); n.start();
  } catch {}
}
function sndBtn() { const b = $('#snd'); b.setAttribute('aria-label', prefs.mute ? 'Turn sound on' : 'Turn sound off'); b.title = b.getAttribute('aria-label'); b.innerHTML = svg('M4 9.5v5h3.5L12 18V6L7.5 9.5z' + (prefs.mute ? 'M16 9.5l5 5M21 9.5l-5 5' : 'M15.5 9a4 4 0 010 6M18 6.5a8 8 0 010 11')); }

/* games */
const cache = new Map();
function hist(g) { // verbose moves, parsed once
  let h = cache.get(g.id); if (!h) { const c = new Chess(); c.loadPgn(g.pgn); h = { moves: c.history({ verbose: true }) }; h.start = h.moves[0]?.before || c.fen(); cache.set(g.id, h); } return h;
}
const fenAt = (g, p) => p ? hist(g).moves[p - 1].after : hist(g).start;
const who = (g, c) => (c === 'w' ? g.white : g.black) || (c === 'w' ? 'White' : 'Black');
const outcome = g => g.result === '1/2-1/2' ? 'Draw' : g.result === '1-0' ? (g.you === 'w' ? 'Win' : 'Loss') : g.result === '0-1' ? (g.you === 'b' ? 'Win' : 'Loss') : 'Unfinished';
const fin = g => ending(g, hist(g).moves);
const short = g => { const s = fin(g)?.s; return s ? ', ' + esc(s) : ''; };
function finBox(g) { // why the game stopped, when the last position doesn't show it
  const f = fin(g); if (!f?.calm) return ''; const p = g.review?.pos.at(-1);
  return `<p class="fin"><b>${{ Win: 'You won.', Loss: 'You lost.', Draw: 'Draw.' }[outcome(g)]}</b> ${esc(f.t)}${p?.cp != null ? ' ' + esc(atEnd(g, winPct(p.cp))) : ''}</p>`;
}
function split(text) { // one string per game in a PGN file
  text = text.replace(/\r/g, '').trim(); if (!text) return [];
  return text.split(/\n(?=\[Event\s)/).map(s => s.trim()).filter(Boolean);
}
const hash = s => { let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { a = a * 33 ^ s.charCodeAt(i); b = b * 31 ^ s.charCodeAt(i); } return 'g' + (a >>> 0).toString(36) + (b >>> 0).toString(36); };
function addPgn(text, side, me) {
  const out = []; let bad = 0, i = 0;
  for (const s of split(text)) {
    const c = new Chess(); try { c.loadPgn(s); } catch { bad++; continue; }
    const H = c.getHeaders(), v = c.history(); if (!v.length || (H.Variant && !/standard|chess|from position/i.test(H.Variant))) { bad++; continue; }
    const same = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase(), val = x => x && x !== '?' ? x : '';
    const you = same(H.Black, me) ? 'b' : same(H.White, me) ? 'w' : side, id = hash([H.White, H.Black, H.UTCDate || H.Date, H.UTCTime || '', H.SetUp ? H.FEN : '', v.join(' ')].join('|'));
    let res = H.Result || '*'; if (res === '*' && c.isCheckmate()) res = c.turn() === 'w' ? '0-1' : '1-0'; else if (res === '*' && c.isDraw()) res = '1/2-1/2';
    if (!getGame(id)) saveGame({ id, added: Date.now() + i++, you, white: val(H.White), black: val(H.Black), result: res, date: (H.UTCDate || H.Date || '').replace(/\?.*/, '').replace(/\.$/, ''), pgn: c.pgn(), plies: v.length, practice: {} });
    out.push(id);
  }
  return { ids: out, bad };
}

/* Ratings shape the labels: from the game file if it has them, otherwise yours for both sides. */
const goodElo = v => (v = Math.round(+v)) >= 100 && v <= 3500 ? v : null;
function elos(g) { const mine = goodElo(prefs.rating), tag = n => goodElo((g.pgn.match(RegExp(`\\[${n}Elo "(\\d+)`)) || [])[1]); return { w: tag('White') ?? mine, b: tag('Black') ?? mine }; }
const label = (g, pos) => classify(hist(g).moves, pos, book, g.you, elos(g));

/* reviewing */
let busy = null; const queue = [];
function enqueue(ids) { for (const id of ids) if (busy?.id !== id && !queue.includes(id)) queue.push(id); pump(); render(); }
async function pump() {
  if (busy || !queue.length) return;
  const id = queue.shift(), g = getGame(id); if (!g) return pump();
  const h = hist(g).moves, per = SPEED[prefs.speed || 'normal'][1];
  const b = busy = { id, done: 0, total: h.length + 1, stage: 1, pos: [], jobs: [] }; const used = new Set(), stopped = Error('stopped');
  try {
    await bookReady;
    const ask = async ({ fen, start, moves, ms, lines }) => {
      if (b.stop) throw stopped;
      const j = engine.job({ fen, start, moves, go: `depth 30 movetime ${ms}`, options: { MultiPV: lines } }); b.jobs.push(j);
      const res = await j.promise; if (b.stop) throw stopped; used.add(j.pool.kind); return res.lines;
    };
    const pos = await analyse(h, hist(g).start, ask, per, (p, stage, total) => { if (stage !== b.stage) { b.stage = stage; b.done = 0; } b.pos = p; b.total = total; b.done++; tick(); });
    if (!b.stop && getGame(id)) { const cur = getGame(id); cur.review = { engine: [...used].map(k => ENGINES[k].name).join(' and '), per, checked: per < 1000, pos, ...label(cur, pos) }; saveGame(cur); if (!queue.length) say('Review ready'); }
  } catch (e) { b.jobs.forEach(j => j.cancel()); if (!b.stop) say('Review stopped: ' + e.message); }
  busy = null; render(); pump();
}
function stopReview(id) { const i = queue.indexOf(id); if (i >= 0) queue.splice(i, 1); if (busy?.id === id) { busy.stop = true; busy.jobs.forEach(j => j.cancel()); } render(); }
function tick() { const p = $('#prog'); if (!p || !busy) return; p.value = busy.done / busy.total; $('#progt').textContent = busy.stage === 2 ? `Double-checking the key moves: ${busy.done} of ${busy.total}` : `${busy.done} of ${busy.total} positions`; if (busy.id === st.id) drawGraph(); }

/* live analysis of one position */
let live = null;
function watch(fen, then, ms = 12000) {
  if (live?.fen === fen) { live.then = then; if (live.lines) then(live.lines); return; }
  live?.job?.cancel(); if (!fen) { live = null; return; }
  const L = live = { fen, then }, t = terminal(fen);
  if (t) { L.lines = [{ ...t, pv: [] }]; then(L.lines); return; }
  L.job = engine.job({ fen, go: 'movetime ' + ms, options: { MultiPV: 3 }, first: true, onInfo: l => { L.lines = l; if (live === L && !L.raf) L.raf = setTimeout(() => { L.raf = 0; if (live === L) L.then(L.lines); }, 120); } });
}
const pvHtml = (fen, l) => `<div class="pv"><b>${evalText(l)}</b><span>${lineText(fen, l.pv)}</span></div>`;
function lineText(fen, pv) {
  let n = +fen.split(' ')[5], w = fen.split(' ')[1] === 'w';
  return pvSan(fen, pv, 9).map((m, i) => { const s = (w ? n + '. ' : i ? '' : n + '... ') + m.san; if (!w) n++; w = !w; return s; }).join(' ');
}
function setBar(cp, flip) { $('#bar i').style.height = (cp == null ? 50 : winPct(cp)) + '%'; $('#bar').classList.toggle('flip', !!flip); }
function sides(flip, w, b) { const W = `<span>${esc(w[0])}</span><span>${esc(w[1])}</span>`, B = `<span>${esc(b[0])}</span><span>${esc(b[1])}</span>`; $('#top').innerHTML = flip ? W : B; $('#bot').innerHTML = flip ? B : W; }
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

/* Review */
const errs = g => g.review ? g.review.moves.map((m, i) => ({ m, i })).filter(x => ERR.includes(x.m.k)) : [];
const mine = (g, i) => hist(g).moves[i].color === g.you;
function viewReview() {
  const g = getGame(st.id);
  if (!g) { st.tab = games().length ? 'games' : 'add'; return render(); }
  const h = hist(g).moves, R = g.review, flip = st.flip ?? g.you === 'b', working = busy?.id === g.id || queue.includes(g.id);
  const acc = c => R?.acc[c] != null ? `Accuracy ${R.acc[c]}%` : '';
  sides(flip, [who(g, 'w') + (g.you === 'w' && !/^you$/i.test(g.white) ? ' (you)' : ''), acc('w')], [who(g, 'b') + (g.you === 'b' && !/^you$/i.test(g.black) ? ' (you)' : ''), acc('b')]);
  $('#ctl').innerHTML = [['first', 'First move', 'M6 5v14M18 5l-8 7 8 7'], ['prev', 'Previous move', 'M15 5l-7 7 7 7'], ['next', 'Next move', 'M9 5l7 7-7 7'], ['last', 'Last move', 'M18 5v14M6 5l8 7-8 7']].map(([a, l, d]) => `<button data-a="${a}" aria-label="${l}">${svg(d)}</button>`).join('') + '<button data-a="flip">Flip</button>';
  panel.innerHTML = `
  ${working ? `<div class="card"><h2>${busy?.id === g.id ? 'Reviewing with ' + engine.name : 'Waiting for the engine'}</h2><p id="progt" class="mut" role="status"></p><progress id="prog" value="0"></progress><button data-a="stop" class="txt">Stop</button></div>` : ''}
  ${!R && !working ? `<div class="card"><h2>This game has not been reviewed yet</h2><p>Stockfish will check all ${h.length} moves.</p><button class="go" data-a="review">Review this game</button></div>` : ''}
  <div class="card" id="note"></div><svg id="graph" role="img" aria-label="Evaluation through the game. White area is White's advantage."></svg>
  ${R ? (() => { const k = errs(g).filter(x => mine(g, x.i) && x.m.k !== 'inaccuracy'); return k.length ? `<h3 style="margin-top:0">Your key moments</h3><div class="keys">${k.map(x => `<button data-ply="${x.i + 1}">${num(h[x.i])} ${badge(x.m.k, LABEL[x.m.k][1])}</button>`).join('')}</div>` : ''; })() : ''}
  <div class="card moves" id="moves">${rows(g)}</div>
  ${R ? summary(g) : ''}
  <div class="row">${R && !working ? `<button data-a="review">Review again</button>` : ''}<button data-a="side">I played ${g.you === 'w' ? 'Black' : 'White'}, not ${g.you === 'w' ? 'White' : 'Black'}</button></div>`;
  if (working) tick();
  step();
}
const num = m => { const f = m.before.split(' '); return f[5] + (f[1] === 'w' ? '. ' : '... ') + m.san; };
function rows(g) {
  const h = hist(g).moves, R = g.review; let o = '';
  h.forEach((m, i) => {
    const w = m.color === 'w', k = R?.moves[i].k, mate = m.san.endsWith('#'), sh = !mate && k && !['best', 'excellent', 'good', 'book', 'forced'].includes(k);
    if (w || !i) o += `<span>${m.before.split(' ')[5]}</span>`; if (!w && !i) o += '<span></span>';
    o += `<button data-ply="${i + 1}"${sh ? ` title="${LABEL[k][1]}"` : ''}>${m.san}${sh ? ` ${badge(k, LABEL[k][1])}` : mate ? ' ' + badge('mate', 'Checkmate') : ''}${stale(m) ? ' ' + badge('stalemate', 'Stalemate') : ''}</button>`;
  }); return o;
}
function summary(g) {
  const h = hist(g).moves, n = {}; g.review.moves.forEach((m, i) => { (n[m.k] ||= { w: 0, b: 0 })[h[i].color]++; });
  return `<div class="card"><table><tr><th>Move quality</th><th>${esc(who(g, 'w'))}</th><th>${esc(who(g, 'b'))}</th></tr>${Object.keys(LABEL).filter(k => n[k]).map(k => `<tr><td>${badge(k)} ${LABEL[k][1]}</td><td>${n[k].w}</td><td>${n[k].b}</td></tr>`).join('')}</table><p class="mut" style="margin-top:10px">${esc(g.review.engine)}, ${g.review.per / 1000} s per position${g.review.checked ? `, and ${g.review.per * 3 / 1000} s more for each key move` : ''}. ${(e => e.w || e.b ? `Labels fit ${e.w === e.b ? `a rating of ${e.w}` : `ratings of ${e.w ?? 'unknown'} for White and ${e.b ?? 'unknown'} for Black`}.` : 'No rating is set, so labels assume about 1000. You can add yours in Games.')(elos(g))} Labels are based on Chess.com's published rules. Accuracy uses the formula Lichess publishes, so it differs from Chess.com's.</p></div>`;
}
function step() { endDemo(); // redraw only what depends on the current move
  const g = getGame(st.id), h = hist(g).moves, R = g.review, i = st.ply - 1, m = R?.moves[i], flip = st.flip ?? g.you === 'b', fen = fenAt(g, st.ply);
  const pos = R?.pos[st.ply] || (busy?.id === g.id && busy.pos[st.ply]), prevPos = R?.pos[i];
  const arrows = []; if (m && prevPos?.lines[0] && ERR.includes(m.k)) arrows.push({ uci: prevPos.lines[0].pv[0], cls: 'best-a' });
  const last = st.ply ? [h[i].from, h[i].to] : [];
  board.set({ fen, flip, last, badge: m ? { sq: h[i].to, k: m.k } : null, arrows, movable: null }); // a finished game is read-only
  setBar(pos?.cp, flip);
  const N = $('#note'), lines = `<div id="lines"></div>`;
  if (!st.ply && R) N.innerHTML = report(g);
  else if (!st.ply) N.innerHTML = `<div class="head"><div><h2>${esc(who(g, 'w'))} vs ${esc(who(g, 'b'))}</h2><small>${[g.result !== '*' && g.result, g.date].filter(Boolean).map(esc).join(', ')}</small></div></div><p>${R?.opening ? esc(R.opening[1]) + '. ' : ''}Step through with the buttons or the arrow keys.</p>${lines}`;
  else N.innerHTML = `<div class="head">${h[i].san.endsWith('#') ? badge('mate') : stale(h[i]) ? badge('stalemate') : m ? badge(m.k) : ''}<div><h2>${title(h[i])}</h2><small>Move ${h[i].before.split(' ')[5]}. ${h[i].san.endsWith('#') ? `Checkmate, ${h[i].color === 'w' ? 'White' : 'Black'} wins` : stale(h[i]) ? 'Stalemate, draw' + (m && ERR.includes(m.k) ? `. ${LABEL[m.k][1]}` : '') : m ? LABEL[m.k][1] : 'Not reviewed yet'}</small></div><output id="ev">${h[i].san.endsWith('#') ? '' : evalText(pos)}</output></div>${st.ply === h.length ? finBox(g) : ''}${m && !h[i].san.endsWith('#') ? `<p>${esc(m.note)}</p>` : ''}${m && ERR.includes(m.k) ? `<div class="row">${mine(g, i) ? '<button data-a="retry" class="go">Try it yourself</button>' : ''}<button data-a="why">Show why</button><button data-a="best">Show best line</button></div>` : ''}${h[i].san.endsWith('#') ? '' : `<div class="row">${m && !ERR.includes(m.k) && !['best', 'book', 'forced'].includes(m.k) && prevPos.lines[0]?.pv[0] !== m.uci ? '<button data-a="best" class="txt" style="padding-left:0">Show best line</button>' : ''}<button data-a="live" class="txt" style="padding-left:0">${prefs.live ? 'Hide engine lines' : 'Show engine lines'}</button></div>`}${lines}`;
  if (prefs.live && busy?.id !== g.id) watch(fen, l => { const el = $('#lines'); if (!el || st.tab !== 'review') return; el.innerHTML = l[0].pv.length ? l.map(x => pvHtml(fen, x)).join('') + `<small class="mut">${esc(engine.name)}, depth ${l[0].depth}</small>` : '<p>The game is over here.</p>'; });
  else watch(null);
  for (const b of document.querySelectorAll('#moves button')) { const on = +b.dataset.ply === st.ply; if (on) { b.setAttribute('aria-current', 'true'); const p = $('#moves'); if (b.offsetTop < p.scrollTop + 10 || b.offsetTop > p.scrollTop + p.clientHeight - 50) p.scrollTop = b.offsetTop - p.clientHeight / 2; } else b.removeAttribute('aria-current'); }
  const q = (a, d) => { const b = $(`#ctl [data-a=${a}]`); if (b) b.disabled = d; }; q('first', !st.ply); q('prev', !st.ply); q('next', st.ply >= h.length); q('last', st.ply >= h.length);
  drawGraph(); keep();
}
/* Playing out a line on the board. The game itself never changes. */
let demo = null; const endDemo = () => { if (demo) clearTimeout(demo.t); demo = null; };
function startDemo(kind) {
  endDemo(); const g = getGame(st.id), i = st.ply - 1, h = hist(g).moves[i], A = g.review.pos[i], B = g.review.pos[i + 1];
  const why = kind === 'why', moves = pvSan(h.before, why ? [h.from + h.to + (h.promotion || ''), ...(B.lines[0]?.pv || [])] : A.lines[0].pv, 8);
  if (!moves.length) return;
  watch(null); demo = { why, moves, at: 0, start: h.before, ev: why ? B : A }; drawDemo(); runDemo();
}
function runDemo() { const d = demo; clearTimeout(d.t); d.t = setTimeout(() => { if (demo !== d || d.at >= d.moves.length) return; stepDemo(d.at + 1); runDemo(); }, d.at ? 1100 : 500); }
function stepDemo(n) { if (n < 0 || n > demo.moves.length) return; if (n) sound(demo.moves[Math.max(n, demo.at) - 1]); demo.at = n; drawDemo(); }
function drawDemo() {
  const g = getGame(st.id), d = demo, m = d.moves[d.at - 1], flip = st.flip ?? g.you === 'b';
  board.set({ fen: m ? m.after : d.start, flip, last: m ? [m.from, m.to] : [], badge: d.why && d.at === 1 ? { sq: m.to, k: g.review.moves[st.ply - 1].k } : null, movable: null }); setBar(d.ev.cp, flip);
  $('#note').innerHTML = `<div class="head"><div><h2>${d.why ? 'Why it was a mistake' : 'The better line'}</h2><small>${d.why ? `After: ${title(d.moves[0])}` : `${d.moves[0].color === 'w' ? 'White' : 'Black'} plays: ${title(d.moves[0])}`}</small></div><output>${evalText(d.ev)}</output></div>
  <div class="line">${d.moves.map((x, i) => `<button data-demo="${i + 1}"${i + 1 === d.at ? ' aria-current="true"' : ''}>${i && x.color === 'b' ? '' : num(x).split(' ')[0] + ' '}${x.san}</button>`).join('')}</div>
  <div class="row" style="margin-top:12px"><button class="go" data-a="enddemo">Back to the game</button><button data-a="replay">Play again</button></div>`;
  for (const [a, off] of [['first', !d.at], ['prev', !d.at], ['next', d.at >= d.moves.length], ['last', d.at >= d.moves.length]]) $(`#ctl [data-a=${a}]`).disabled = off;
}

/* The report shown before the first move */
function report(g) {
  const R = g.review, h = hist(g).moves, P = {}; R.moves.forEach((m, i) => { const p = (P[m.phase] ||= { w: [], b: [] }); p[h[i].color].push(m.acc); });
  const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) + '%' : '–', out = R.moves.findIndex(m => m.k !== 'book'), big = errs(g).sort((a, b) => b.m.loss - a.m.loss)[0], first = errs(g).find(x => mine(g, x.i) && x.m.k !== 'inaccuracy');
  const res = { Win: 'You won', Loss: 'You lost', Draw: 'Draw', Unfinished: 'Unfinished game' }[outcome(g)], turn = big && (big.m.note.match(/position goes from (.+? to .+?)\./) || [])[1];
  return `<div class="head"><div><h2>${g.name ? esc(g.name) : 'Game report'}</h2><small>${res}${short(g)}${g.date ? ', ' + esc(g.date) : ''}</small></div></div>${finBox(g)}
  <div class="two">${['w', 'b'].map(c => `<div><span>${esc(who(g, c))}</span><b>${R.acc[c] ?? '–'}${R.acc[c] == null ? '' : '%'}</b><span>accuracy as ${c === 'w' ? 'White' : 'Black'}</span></div>`).join('')}</div>
  <p>${R.opening ? `Opening: ${esc(R.opening[1])}. ` : ''}${out > 0 ? `The first move outside known theory was ${num(h[out])}. ` : ''}${big ? `The game turned most on <b>${num(h[big.i])}</b>${turn ? `, when ${mine(g, big.i) ? 'your' : 'your opponent\'s'} position went from ${turn}` : ''}.` : 'Neither side made a serious mistake.'}</p>
  <table><tr><th>Average by phase</th><th>White</th><th>Black</th></tr>${['opening', 'middlegame', 'endgame'].filter(p => P[p]).map(p => `<tr><td>${p[0].toUpperCase() + p.slice(1)}</td><td>${avg(P[p].w)}</td><td>${avg(P[p].b)}</td></tr>`).join('')}</table>
  <div class="row" style="margin-top:12px">${first ? `<button class="go" data-ply="${first.i + 1}">Go to your first mistake</button>` : ''}<button data-a="next">Start from move 1</button></div>`;
}
function drawGraph() {
  const el = $('#graph'), g = getGame(st.id); if (!el || !g) return;
  const pos = g.review?.pos || (busy?.id === g.id ? busy.pos : []), n = hist(g).moves.length, W = el.clientWidth || 300, H = 76, x = i => i / Math.max(1, n) * W, y = p => H - winPct(p.cp) / 100 * H;
  let d = '', lastY = H / 2; for (let i = 0; i <= n; i++) { if (pos[i]) lastY = y(pos[i]); d += `L${x(i).toFixed(1)} ${lastY.toFixed(1)}`; }
  el.setAttribute('viewBox', `0 0 ${W} ${H}`);
  el.innerHTML = `<path d="M0 ${H}${pos.length ? d : `L0 ${H / 2}L${W} ${H / 2}`}L${W} ${H}Z" fill="#e6eef2"/><path d="M0 ${H / 2}H${W}" stroke="#5f88a6"/>` + errs(g).filter(e => e.m.k !== 'inaccuracy').map(e => `<circle cx="${x(e.i + 1)}" cy="${Math.max(6, Math.min(H - 6, y(pos[e.i + 1])))}" r="${mine(g, e.i) ? 5.5 : 3.5}" fill="var(--${e.m.k})" stroke="#13202a" stroke-width="1.5"/>`).join('') + `<path d="M${Math.max(1, Math.min(W - 1, x(st.ply)))} 0V${H}" stroke="#1fa97a" stroke-width="2.5"/>`;
}
const ro = new ResizeObserver(() => st.tab === 'review' && drawGraph()); ro.observe(panel);
function goto(p) { endDemo(); const g = getGame(st.id), h = hist(g).moves; p = Math.max(0, Math.min(h.length, p)); if (p === st.ply) return step(); const back = p === st.ply - 1; st.ply = p; sound(back ? h[p] : h[p - 1]); step(); /* one step back sounds like the move being undone */ }

/* Games */
/* Adding games has its own page; Games is the folder they are kept in */
function viewAdd() {
  panel.innerHTML = `<div class="addpage"><button class="txt" data-tab="games" style="padding-left:0">Back to your games</button><div class="card"><h2>Add a game</h2>
  <label for="pgn">Paste a Chess.com link or a PGN</label><textarea id="pgn" placeholder="https://www.chess.com/game/live/… or 1. e4 e5 2. Nf3 …" spellcheck="false">${esc(st.draft)}</textarea><p id="find" role="status"></p>
  ${st.who ? `<div id="whois" class="bar"><span><b>Found it.</b> Which player are you?</span><button data-iam="w">${esc(st.who.W)}</button><button data-iam="b">${esc(st.who.B)}</button><button data-iam="x">Neither</button></div>` : ''}
  <div class="row" style="margin:10px 0"><div style="flex:1 1 180px"><label for="me">Your username</label><input id="me" autocomplete="off" value="${esc(prefs.me)}" placeholder="Finds your side for you"></div><div><label for="side">Otherwise I played</label><select id="side"><option value="w">White</option><option value="b"${prefs.side === 'b' ? ' selected' : ''}>Black</option></select></div></div>
  <label for="rating">Your rating</label><input id="rating" type="number" inputmode="numeric" min="100" max="3500" step="1" value="${esc(prefs.rating || '')}" placeholder="For example 900" style="max-width:180px"><p class="mut" style="margin:4px 0 14px">Move labels adjust to it. Ratings inside a game file are used first.</p>
  <div class="row"><button class="go" data-a="add">Add and review</button><button data-a="file">Open PGN file</button><input type="file" id="file" accept=".pgn,.txt,.json,text/plain,application/json" hidden></div>
  <p class="mut" style="margin-top:12px">On Chess.com, open a finished game, tap Share and copy the link. You can also paste one or many games as PGN. On Lichess, your profile can export all your games as one PGN file.</p>
  <p class="shotlink"><span>Only have a screenshot? It shows one position, so you get the best move for it.</span><button data-tab="scan">Read a screenshot</button></p>
  <p class="mut">Moving from another device? Paste your Darlin' backup in the box above.</p>
  <label for="speed">Time per position</label><select id="speed">${Object.entries(SPEED).map(([k, v]) => `<option value="${k}"${k === (prefs.speed || 'normal') ? ' selected' : ''}>${v[0]}, ${v[1] / 1000} s</option>`).join('')}</select></div></div>`;
}
/* One position from a screenshot: read it, let the person correct it, then ask Stockfish */
let scan = null, drawings = null; // scan: {P, flip, turn, seen, castle, unsure, known, tool, pic, best, busy, fail}
async function readShot(file) {
  const S = scan = { busy: true }; st.tab = 'scan'; render();
  try {
    let bmp; try { bmp = await createImageBitmap(file); } catch { throw Error('That file could not be opened as a picture. Try a PNG or JPEG screenshot.'); }
    const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
    drawings ||= unpack(await fetch('data/pieces.json').then(r => r.json())); await new Promise(r => setTimeout(r, 30));
    const r = readBoard(x.getImageData(0, 0, c.width, c.height), drawings); if (scan !== S) return;
    if (!r) throw Error('No full chessboard was found in that picture. The whole board must be visible, all 64 squares, seen straight from above.');
    const P = r.cells.map(q => q.k), flip = seat(P), { turn, seen } = mover(P, r.bg, flip), o = document.createElement('canvas'), b = r.box; o.width = o.height = 320;
    o.getContext('2d').drawImage(c, b.x, b.y, b.s * 8, b.s * 8, 0, 0, 320, 320);
    scan = { P, flip, turn, seen, castle: true, known: r.known, unsure: r.cells.flatMap((q, i) => q.sure < .2 ? [i] : []), tool: null, pic: o.toDataURL('image/jpeg', .85), best: false };
    for (const t of [turn, turn === 'w' ? 'b' : 'w']) { scan.turn = t; if (!scanProblem()) break; scan.turn = turn; } // a side in check must be the one to move
  } catch (e) { if (scan !== S) return; scan = { fail: e.message }; }
  if (st.tab === 'scan') render();
}
const scanFen = () => toFen(scan.P, scan.flip, scan.turn, scan.castle);
function scanProblem() {
  const p = problem(scan.P); if (p) return p;
  const other = scan.turn === 'w' ? 'b' : 'w'; return new Chess(toFen(scan.P, scan.flip, other, false), { skipValidation: true }).inCheck() ? `${other === 'w' ? 'White' : 'Black'} is in check, so it must be ${other === 'w' ? 'White' : 'Black'}'s move.` : '';
}
const spot = i => { const j = scan.flip ? 63 - i : i; return 'abcdefgh'[j % 8] + (8 - (j >> 3)); }, spotOf = sq => { const j = 'abcdefgh'.indexOf(sq[0]) + (8 - sq[1]) * 8; return scan.flip ? 63 - j : j; };
function placePiece(sq) {
  const i = spotOf(sq); if (!scan.tool) return say('First choose a piece or the eraser');
  scan.P[i] = scan.tool === 'x' || scan.P[i] === scan.tool ? null : scan.tool; scan.unsure = scan.unsure.filter(u => u !== i); render();
}
const NAME = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
/* The answer for a screenshot: a board to play on, with the best move and the reason for it at every step */
const here = () => scan.at ? scan.path[scan.at - 1].after : scan.root;
const calm = () => { if (scan?.auto) clearTimeout(scan.auto); if (scan) scan.auto = null; };
function toSpot(n, loud = true) { if (n < 0 || n > scan.path.length) return; const m = scan.path[Math.max(n, scan.at) - 1]; if (loud && n !== scan.at) sound(m); scan.at = n; render(); }
function playOn(ms) { calm(); scan.path = [...scan.path.slice(0, scan.at), ...ms]; toSpot(scan.at + 1); }
function playLine(i) {
  const fen = here(), l = scan.cache.get(fen)?.[i]; if (!l) return; calm(); scan.path = [...scan.path.slice(0, scan.at), ...pvSan(fen, l.pv, l.m != null ? 30 : 10)];
  const go = first => { scan.auto = setTimeout(() => { if (st.tab !== 'scan' || !scan?.best || !scan.auto) return; if (scan.at + 1 >= scan.path.length) scan.auto = null; else go(); toSpot(scan.at + 1); }, first ? 350 : 2200); };
  go(true); render(); $('#board').scrollIntoView({ block: 'nearest' });
}
const inWords = l => l.m != null ? `${l.cp > 0 ? 'White' : 'Black'} mates in ${Math.abs(l.m)}` : Math.abs(l.cp) < 30 ? 'Equal' : `${l.cp > 0 ? 'White' : 'Black'} is ${Math.abs(l.cp) < 100 ? 'slightly better' : Math.abs(l.cp) < 250 ? 'better' : 'winning'}`;
function viewBest(pick) {
  const fen = here(), T = new Chess(fen), m = scan.path[scan.at - 1], prev = scan.path[scan.at - 2], who = T.turn(), name = who === 'w' ? 'White' : 'Black', over = T.isGameOver(), chance = l => who === 'w' ? winPct(l.cp) : 100 - winPct(l.cp);
  const back = document.activeElement?.dataset?.a; let shown;
  const draw = uci => { if (uci === shown || shown !== undefined && (board.drag || board.sel)) return; shown = uci; board.set({ fen, flip: scan.flip, last: m ? [m.from, m.to] : [], arrows: uci ? [{ uci, cls: 'best-a' }] : [], movable: over || scan.auto ? null : who, onMove: x => playOn([x]) }); };
  draw('');
  $('#ctl').innerHTML = [['spot0', 'Back to the start', 'M6 5v14M18 5l-8 7 8 7', !scan.at], ['spotprev', 'Previous move', 'M15 5l-7 7 7 7', !scan.at], ['spotnext', 'Next move', 'M9 5l7 7-7 7', over]].map(([a, l, d, off]) => `<button data-a="${a}" aria-label="${l}"${off ? ' disabled' : ''}>${svg(d)}</button>`).join('');
  const did = m && purpose(m.before, m, prev, 'middlegame');
  panel.innerHTML = `${scan.path.length ? `<div class="card"><h3 style="margin-top:0">On the board</h3><div class="line">${scan.path.map((x, i) => `<button data-spot="${i + 1}"${i + 1 === scan.at ? ' aria-current="true"' : ''}>${i && x.color === 'b' ? '' : num(x).split(' ')[0] + ' '}${x.san}</button>`).join('')}</div>
    <p id="did">${m ? `<b>${up(words(m))}</b>${did ? `: it ${did}` : ' is a quiet move with no direct threat'}.` : 'This is your screenshot.'} <span id="drop"></span></p></div>` : ''}
  <div class="card" id="answer">${scan.auto ? `<h2>Playing the line</h2><p>Watch the board. Each move is explained above.</p><button data-a="calm">Stop here</button>` : `<div class="head"><div><h2 id="sbest" role="status">${T.isCheckmate() ? `Checkmate. ${who === 'w' ? 'Black' : 'White'} wins` : T.isStalemate() ? 'Stalemate. It is a draw' : over ? 'The game is a draw' : 'Stockfish is thinking…'}</h2><small id="stand">${over ? '' : name + ' to move'}</small></div><output id="sev"></output></div>
    ${over ? '' : '<p id="swhy"></p><button class="go" data-a="watchline" id="wl" disabled>Show me on the board</button><h3>Top moves</h3><div id="slines"></div><p class="mut" style="margin:10px 0 0">Tap a line to watch it, or move the pieces yourself to test an idea.</p>'}`}</div>
  <div class="row"><button data-a="editshot">Change the position</button><button data-a="shot">Read another</button></div>${pick}`;
  if (back) $(`#ctl [data-a="${back}"]`)?.focus({ preventScroll: true });
  if (scan.auto) { watch(null); return; }
  if (over) { watch(null); setBar(T.isCheckmate() ? who === 'w' ? -1e5 : 1e5 : 0, scan.flip); return; }
  const show = l => {
    l = l.filter(x => x.pv.length); if (st.tab !== 'scan' || !scan?.best || here() !== fen || !$('#swhy') || !l.length) return;
    const old = scan.cache.get(fen); if (old && old[0].depth > l[0].depth) l = old; else scan.cache.set(fen, l);
    const top = l[0], mv = pvSan(fen, top.pv, 1)[0], set = (id, v, html) => { const e = $(id); if (e[html ? 'innerHTML' : 'textContent'] !== v) e[html ? 'innerHTML' : 'textContent'] = v; };
    set('#sbest', `Best move: ${title(mv)}`); set('#stand', `${name} to move. ${inWords(top)}`); set('#sev', evalText(top)); set('#swhy', whyBest(fen, l, chance, m)); $('#wl').disabled = false; setBar(top.cp, scan.flip); draw(top.pv[0]);
    const html = l.map((x, i) => { const f = pvSan(fen, x.pv, 1)[0], p = purpose(fen, f, m, 'middlegame'); return `<button class="pvb" data-line="${i}"><b>${evalText(x)}</b><span>${p ? `<em>${up(words(f))}: ${p}</em>` : ''}${lineText(fen, x.pv)}</span></button>`; }).join('') + `<small class="mut">${esc(engine.name)}, depth ${top.depth}</small>`;
    if (scan.html !== html || !$('#slines').innerHTML) { const on = document.activeElement?.dataset?.line; $('#slines').innerHTML = scan.html = html; if (on) $(`[data-line="${on}"]`)?.focus({ preventScroll: true }); }
    const was = m && scan.cache.get(m.before)?.[0], best = was && pvSan(m.before, was.pv, 1)[0]; // how good was the move just played?
    if (was && $('#drop')) { const v = q => m.color === 'w' ? winPct(q.cp) : 100 - winPct(q.cp), gone = v(was) - v(top); set('#drop', best.san === m.san ? 'This was the best move.' : was.m != null && top.m != null && (was.cp > 0) === (top.cp > 0) ? ((was.cp > 0) === (m.color === 'w') ? Math.abs(top.m) >= Math.abs(was.m) ? `Still winning, but ${words(best)} was faster.` : 'A good move too.' : Math.abs(top.m) < Math.abs(was.m) ? `${up(words(best))} would have lasted longer.` : 'A good move too.') : gone >= 6 ? `${up(words(best))} was ${gone >= 20 ? 'much ' : ''}better.` : 'A good move too.'); }
  };
  if (scan.cache.has(fen)) show(scan.cache.get(fen)); watch(fen, show);
}
function viewScan() {
  sides(false, ['', ''], ['', '']); $('#ctl').innerHTML = ''; if (!scan?.best) setBar(0);
  const pick = '<input type="file" id="shot" accept="image/*" hidden>', back = '<button class="txt" data-tab="add" style="padding-left:0">Back to adding games</button>';
  if (!scan?.P) {
    board.set({ fen: new Chess().fen(), movable: null });
    panel.innerHTML = `${back}<div class="card"><h2>Read a screenshot</h2>${scan?.busy ? '<p role="status">Reading the board…</p>' : `${scan?.fail ? `<p role="alert"><b>${esc(scan.fail)}</b></p>` : ''}<p>Paste a screenshot with Ctrl+V, drop it here, or choose a picture. The app finds the board, and Stockfish shows the best move.</p><button class="go" data-a="shot">Choose a picture</button>`}
    <p class="mut" style="margin-top:14px">It knows the standard Chess.com and Lichess pieces. The picture stays on your device.</p>${pick}</div>`; return;
  }
  const fen = scanFen();
  if (scan.best) return viewBest(pick);
  const bad = scanProblem(), rook = / [KQkq]+ - /.test(toFen(scan.P, scan.flip, scan.turn, true));
  board.set({ fen, flip: scan.flip, edit: placePiece, unsure: scan.unsure.map(spot), movable: null });
  $('#ctl').innerHTML = '<button data-a="turnshot">Turn the board around</button>';
  panel.innerHTML = `${back}<div class="card"><div class="shot"><img src="${scan.pic}" alt="The board from your screenshot"><div><h2>Is this right?</h2><p>Compare it with your picture.${scan.known ? '' : ' These pieces are in a style the app does not know, so expect some mistakes.'}${scan.unsure.length ? ` Check the ${scan.unsure.length === 1 ? 'ringed square' : scan.unsure.length + ' ringed squares'} first.` : ''}</p></div></div>
  <h3>Who moves next?</h3><div class="seg">${[['w', 'White'], ['b', 'Black']].map(([c, n]) => `<button data-turn="${c}" aria-pressed="${scan.turn === c}">${n}</button>`).join('')}</div><p class="mut" style="margin:6px 0 0">${scan.seen ? 'Guessed from the last move shown in the picture.' : 'A picture does not always show this, so please check.'}</p>
  ${rook ? `<label class="castle"><input type="checkbox" id="castle"${scan.castle ? ' checked' : ''}>Castling is still allowed</label>` : ''}
  ${bad ? `<p role="alert" class="warnp"><b>${bad}</b></p>` : ''}<button class="go" data-a="bestshot" style="margin-top:14px"${bad ? ' disabled' : ''}>Find the best move</button></div>
  <div class="card"><h3 style="margin-top:0">Fix a square</h3><p>${scan.tool ? `Now tap a square to ${scan.tool === 'x' ? 'clear it' : `put a ${scan.tool[0] === 'w' ? 'white' : 'black'} ${NAME[scan.tool[1]]} there`}.` : 'Choose a piece, then tap a square on the board.'}</p><div class="tools">${ORDER.map(k => `<button data-tool="${k}" aria-pressed="${scan.tool === k}" aria-label="${k[0] === 'w' ? 'White' : 'Black'} ${NAME[k[1]]}"><img alt="" src="${SRC[k]}"></button>`).join('')}<button class="wipe" data-tool="x" aria-pressed="${scan.tool === 'x'}">Eraser</button></div></div>
  <button data-a="shot">Read another screenshot</button>${pick}`;
}
let sure = null, edit = null; // sure: the game whose Delete was tapped once. edit: {id, text} while renaming
let picked = null, undo = null; // picked: a Set of ids while selecting. undo: the games just deleted
const plural = n => `${n} ${n === 1 ? 'game' : 'games'}`;
const waitText = g => busy?.id === g.id ? 'Reviewing now' : queue.includes(g.id) ? 'Waiting' : 'Not reviewed';
function gameMenu(g) {
  if (sure === g.id) return `<div class="pop"><p>Delete this game?</p><button class="bad" data-del="${g.id}">Yes, delete it</button><button data-opt="${g.id}">Keep it</button></div>`;
  const n = deck().filter(x => x.id === g.id).length;
  return `<div class="pop"><button data-prac="${g.id}"${n ? '' : ' disabled'}>Practise this game<small>${n ? plural(n).replace('game', 'puzzle') : g.review ? 'No puzzles in it' : 'Review it first'}</small></button><button data-ren="${g.id}">Rename</button><button class="warn" data-sure="${g.id}">Delete game</button></div>`;
}
function gameRow(g, sel) {
  const res = outcome(g), n = errs(g).filter(x => mine(g, x.i) && x.m.k !== 'inaccuracy').length, pair = `${esc(who(g, 'w'))} vs ${esc(who(g, 'b'))}`, names = g.name ? esc(g.name) : pair;
  const info = `<span class="res ${res.toLowerCase()}">${res}</span><span class="nm">${names}<small>${g.name ? pair + '. ' : ''}${fin(g)?.s ? up(esc(fin(g).s)) + '. ' : ''}As ${g.you === 'w' ? 'White' : 'Black'}${g.date ? ', ' + esc(g.date) : ''}${g.review?.opening ? '. ' + esc(g.review.opening[1]) : ''}</small></span><span class="sc">${g.review ? `<b>${g.review.acc[g.you] ?? '–'}%</b><small>${n ? plural(n).replace('game', 'mistake') : 'No mistakes'}</small>` : `<small>${waitText(g)}</small>`}</span>`;
  return sel ? `<label class="game pick"><input type="checkbox" data-pick="${g.id}"${picked.has(g.id) ? ' checked' : ''}>${info}</label>`
    : edit?.id === g.id ? `<div class="game ren" id="ren"><label for="newname">Name for this game</label><input id="newname" maxlength="60" autocomplete="off" value="${esc(edit.text)}" placeholder="${pair}"><button class="go" data-a="name">Save</button><button data-a="noname">Cancel</button><p class="mut">Leave it empty to show the players' names.</p></div>`
    : `<div class="game"><button class="open" data-open="${g.id}">${info}</button><button class="dots" data-opt="${g.id}" aria-expanded="${st.del === g.id}" aria-label="Options for ${names}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg></button>${st.del === g.id ? gameMenu(g) : ''}</div>`;
}
function viewGames() {
  const all = games(), done = all.filter(g => g.review), wait = all.filter(g => !g.review), un = wait.filter(g => busy?.id !== g.id && !queue.includes(g.id)), max = st.more || 40;
  if (picked) for (const id of [...picked]) if (!getGame(id)?.review) picked.delete(id);
  if (!done.length) picked = null;
  panel.innerHTML = `<div class="folder"><div class="head"><div><h2>Your games</h2><small>${done.length ? plural(done.length) + ' reviewed' : 'No reviewed games yet'}</small></div>${picked ? '' : `<div class="row">${done.length > 1 ? '<button data-a="pick">Select</button>' : ''}<button class="go" data-tab="add">Add a game</button></div>`}</div>
  ${undo ? `<div class="bar" role="status"><span>${undo.length === 1 ? 'Game' : plural(undo.length)} deleted, with ${undo.length === 1 ? 'its' : 'their'} practice puzzles.</span><button data-a="undo">Undo</button></div>` : ''}
  ${picked ? `<div class="bar"><span id="npick"></span><button data-a="pickall"></button><button class="bad" data-a="delpicked"></button><button data-a="unpick">Cancel</button></div>` : ''}
  ${wait.length && !picked ? `<div class="card"><div class="head"><h3>Not reviewed yet</h3>${un.length ? `<button data-a="all" style="margin-left:auto">Review ${un.length === 1 ? 'it' : 'all ' + un.length}</button>` : ''}</div>${wait.slice(0, max).map(g => gameRow(g)).join('')}</div>` : ''}
  ${done.length ? `<div class="card">${done.slice(0, max).map(g => gameRow(g, !!picked)).join('')}</div>` : wait.length ? '' : '<div class="card"><p>Every game you review is kept here. Add your first one to start.</p></div>'}
  ${Math.max(done.length, wait.length) > max ? '<button data-a="more">Show more</button>' : ''}
  <p class="mut" style="margin-top:12px">${sync.state === 'synced' ? 'Saved privately to your account, so they open on your other devices too.' : sync.state === 'error' ? 'Saved in this browser. Copying them to your account did not work this time.' : 'Saved in this browser.'}</p>
  ${picked ? '' : st.backup ? `<div class="card"><h3 style="margin-top:0">Move or back up your games</h3><p>Copy this text or save it as a file. On the other device, go to Add a game and paste it there, or open the file.</p><textarea id="pack" readonly aria-label="Backup text" style="height:90px">${esc(packed())}</textarea><div class="row" style="margin-top:10px"><button class="go" data-a="copypack">Copy</button><button data-a="savepack">Save as file</button><button data-a="nopack">Close</button></div></div>` : all.length ? '<button class="txt" data-a="pack" style="padding-left:0">Move or back up your games</button>' : ''}</div>`;
  pickCount(); const f = $('#newname'); if (f && document.activeElement !== f) { f.focus({ preventScroll: true }); f.setSelectionRange(edit.at ?? 0, edit.at ?? f.value.length); }
}
function pickCount() {
  if (!picked || !$('#npick')) return; const n = picked.size, all = n === games().filter(g => g.review).length, del = $('[data-a=delpicked]');
  $('#npick').textContent = n ? plural(n) + ' selected' : 'Choose the games to delete'; $('[data-a=pickall]').textContent = all ? 'Select none' : 'Select all';
  del.disabled = !n; del.textContent = !n ? 'Delete' : st.del === 'picked' ? `Really delete ${plural(n)}?` : `Delete ${plural(n)}`;
}
function remove(ids) {
  undo = ids.map(getGame).filter(Boolean); st.del = sure = null;
  for (const id of ids) { stopReview(id); deleteGame(id); if (st.id === id) st.id = null; if (prac?.id === id) prac = null; if (only?.id === id) only = null; }
}
/* Backup: every game with its review and practice, as one text that can be moved to another device */
const packed = () => JSON.stringify({ darlin: 1, games: games() });
function restore(text) {
  let list; try { list = JSON.parse(text).games; } catch {} if (!Array.isArray(list)) return say('That backup is damaged or incomplete');
  const clean = (v, k) => typeof v === 'string' ? (k === 'pgn' ? v : v.replace(/[<>"]/g, '')) : Array.isArray(v) ? v.map(x => clean(x)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([n, x]) => [clean(n), clean(x, n)])) : v;
  let n = 0, same = 0, bad = 0;
  for (const raw of list) {
    try { const g = clean(raw); if (!/^[\w.-]{1,80}$/.test(g.id) || typeof g.pgn !== 'string') throw 0; new Chess().loadPgn(g.pgn); if (getGame(g.id)) { same++; continue; } saveGame(g); n++; } catch { bad++; }
  }
  cache.clear(); st.draft = ''; st.tab = 'games'; st.backup = false; render(); rescore();
  say(`${plural(n)} restored${same ? `, ${same} already here` : ''}${bad ? `, ${bad} could not be read` : ''}`);
}
/* A Chess.com link has no moves in it, but a player's finished games are public: find the one with the same number */
const LINK = /chess\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:analysis\/)?(?:game\/(?:(live|daily)\/)?|(live|daily)\/game\/)(\d{5,})/i;
const linkIn = text => !/^\s*\[\w+ "/m.test(text) && !/(^|\s)1\.\s*[a-hNO]/.test(text) && text.match(LINK);
async function ask(path) {
  let r; try { r = await fetch('https://api.chess.com/pub/player/' + path); } catch { throw Error(window.claude ? 'Links only work on the Darlin\' website, not inside Claude. Paste the PGN here instead' : 'Could not reach Chess.com. Check your connection and try again'); }
  if (r.status === 404) return null; if (!r.ok) throw Error(`Chess.com did not answer properly (${r.status}). Try again in a minute`); return r.json();
}
let finding = null;
async function fromLink(text, [, a, b, num]) {
  const kind = (a || b || '').toLowerCase(), names = (text.match(/([\w-]{2,30})\s+vs\.?\s+([\w-]{2,30})/i) || []).slice(1, 3), me = (prefs.me || '').trim(), who = [...new Set([...names, me].filter(n => /^[\w-]{2,30}$/.test(n)).map(n => n.toLowerCase()))];
  if (!who.length) { say('Type your Chess.com username below, then try again'); return $('#me').focus(); }
  const F = finding = {}, tell = t => { const e = $('#find'); if (e) e.textContent = t; }; tell('Looking for the game on Chess.com…');
  try {
    let hit = null, known = false;
    for (const n of who) {
      const months = (await ask(n + '/games/archives'))?.archives; if (!months) continue; known = true;
      for (const m of months.slice(-36).reverse()) { // newest first. Numbers grow with time, so a month with only older games ends the search
        const path = m.match(/player\/([\w-]+\/games\/\d{4}\/\d\d)$/)?.[1]; if (!path) continue;
        const list = ((await ask(path))?.games || []).map(g => ({ g, k: g.url?.match(/(live|daily)\/(\d+)/) })).filter(x => x.k && (!kind || x.k[1] === kind)); if (finding !== F) return;
        hit = list.find(x => x.k[2] === num)?.g; if (hit || kind && list.length && list.every(x => +x.k[2] < +num)) break;
      }
      if (hit) break;
    }
    if (!hit) throw Error(!known ? `Chess.com has no player called ${who.join(' or ')}` : names.length ? 'That game is not in the public list yet. New games can take a while to appear, so try later or paste the PGN' : `That game was not found in the games of ${me}. Paste the whole share text with both names, or the PGN`);
    if (!hit.pgn) throw Error('Chess.com gave no moves for that game');
    const W = hit.white.username, B = hit.black.username, mineIs = n => n.toLowerCase() === me.toLowerCase();
    finding = null; tell(''); if (mineIs(W) || mineIs(B)) return add(hit.pgn);
    st.who = { pgn: hit.pgn, W, B }; st.draft = text; render(); $('[data-iam]').focus({ preventScroll: true }); $('#whois').scrollIntoView({ block: 'nearest' });
  } catch (e) { if (finding === F) { finding = null; tell(''); say(e.message); } }
}
function iam(c) { // c: w, b, or x for somebody else's game
  const { pgn, W, B } = st.who; st.who = null; if (c !== 'x') { $('#me').value = c === 'w' ? W : B; $('#side').value = c; } add(pgn);
}
function add(text) {
  if (/^\s*\{\s*"darlin"/.test(text)) return restore(text);
  setPref('me', $('#me').value.trim()); setPref('side', $('#side').value);
  const link = linkIn(text); if (link) return finding || fromLink(text, link);
  const { ids, bad } = addPgn(text, $('#side').value, prefs.me);
  if (!ids.length) return say(text.trim() ? 'No standard chess game found in that text' : 'Paste a game first');
  st.draft = ''; if (bad) say(`${ids.length} added, ${bad} could not be read`);
  if (ids.length === 1) openGame(ids[0]); else st.tab = 'games';
  enqueue(ids.filter(i => !getGame(i).review).slice(0, 20));
  if (ids.length > 20) say(`${ids.length} games added. Reviewing the first 20.`);
}
function openGame(id, ply = 0) { Object.assign(st, { tab: 'review', id, ply, flip: null }); render(); }

/* Practice: your own mistakes, repeated at growing gaps */
const DAY = 864e5, GAPS = [1, 3, 7, 21, 60];
function deck() { const o = []; for (const g of games()) for (const { m, i } of errs(g)) if (mine(g, i) && m.k !== 'inaccuracy' && g.review.pos[i].lines[0] && 100 - winSide(g, i) < 97) o.push({ id: g.id, i, m, p: g.practice?.[i] }); return o; }
const winSide = (g, i) => { const w = winPct(g.review.pos[i].cp); return g.you === 'w' ? w : 100 - w; };
const due = () => deck().filter(x => !x.p || x.p.due <= Date.now());
let only = null; // {id, todo, all}: practising the mistakes of one game
function nextPuzzle(pick) { const x = pick || (only ? only.todo.shift() : due()[0]); prac = x ? { id: x.id, i: x.i, fen: hist(getGame(x.id)).moves[x.i].before, state: 'ask', tries: 0 } : null; }
function viewPractice() {
  if (only && !getGame(only.id)?.review) only = null; if (prac && !getGame(prac.id)?.review) prac = null; if (!prac && !only) nextPuzzle();
  const n = due().length, all = deck().length;
  if (!prac) {
    sides(false, ['', ''], ['', '']); $('#ctl').innerHTML = ''; setBar(0); board.set({ fen: new Chess().fen() });
    if (only) { panel.innerHTML = `<div class="card"><h2>You finished this game</h2><p>${only.all === 1 ? 'You went through its puzzle.' : `You went through all ${only.all} of its puzzles.`}</p><div class="row"><button class="go" data-tab="games">Back to your games</button><button data-prac="${only.id}">Practise it again</button></div></div>`; return; }
    const t = Math.min(...deck().map(x => x.p?.due || Infinity));
    panel.innerHTML = `<div class="card"><h2>${all ? 'All done for now' : 'Nothing to practise yet'}</h2><p>${all ? `Your next mistake comes back ${new Date(t).toLocaleDateString()}.` : 'Review a game and your mistakes from it will appear here as puzzles.'}</p><div class="row"><button class="go" data-tab="add">Add a game</button>${all ? '<button data-a="again">Practise them all again</button>' : ''}</div></div>`; return;
  }
  const g = getGame(prac.id), m = g.review.moves[prac.i], hm = hist(g).moves[prac.i], pv = g.review.pos[prac.i].lines[0].pv, s = prac.state, done = s === 'right' || s === 'shown';
  const flip = g.you === 'b', before = hist(g).moves[prac.i - 1];
  sides(flip, [who(g, 'w'), ''], [who(g, 'b'), '']); setBar(g.review.pos[prac.i].cp, flip);
  $('#ctl').innerHTML = done ? '' : '<button data-a="hint">Hint</button><button data-a="show">Show the answer</button>';
  const sh = prac.move ? new Chess(prac.fen) : null, mv = sh && sh.move(prac.move);
  board.set({ fen: mv && s !== 'wrong' ? mv.after : prac.fen, flip, last: mv && s !== 'wrong' ? [mv.from, mv.to] : before ? [before.from, before.to] : [], arrows: s === 'shown' ? [{ uci: pv[0], cls: 'best-a' }] : s === 'ask' || s === 'wrong' ? [{ uci: hm.from + hm.to, cls: 'alt-a' }] : [], movable: s === 'ask' || s === 'wrong' ? g.you : null, onMove: fail(tryMove) });
  if (prac.hint && !done) { board.sel = pv[0].slice(0, 2); board.draw(); }
  const head = { ask: 'Find a better move', check: 'Checking your move…', wrong: 'Not that one', right: 'Yes, that works', shown: `The answer was ${m.best}` }[s];
  panel.innerHTML = `<div class="card"><h2 role="status">${head}</h2>
  ${s === 'ask' ? `<p>In the game you played <b>${num(hm)}</b>, shown by the red arrow. ${LABEL[m.k][1] === 'Blunder' ? 'It was a blunder.' : `It was rated: ${LABEL[m.k][1].toLowerCase()}.`} You are ${g.you === 'w' ? 'White' : 'Black'}. What should you play instead?</p>` : ''}
  ${s === 'wrong' ? `<p>${esc(prac.msg)}</p>` : ''}
  ${done ? `<p>${s === 'right' && prac.san !== m.best ? `${up(words(pvSan(prac.fen, [prac.move], 1)[0]))} is good enough. The engine's top choice was ${words(pvSan(prac.fen, pv, 1)[0])}. ` : ''}About the move you played: ${esc(m.note)}</p><p class="mut">Best line: ${lineText(prac.fen, pv)}</p><div class="row"><button class="go" data-a="nextp">${only && !only.todo.length ? 'Finish' : 'Next puzzle'}</button><button data-a="ingame">See it in the game</button></div>` : ''}</div>
  <p class="mut">${only ? `Puzzle ${only.all - only.todo.length} of ${only.all} from this game.` : `${n} of ${all} to practise today.`} Solve one and it comes back after ${GAPS[0]} day, then ${GAPS.slice(1, 4).join(', ')} days. Miss it and you see it again tomorrow.</p>`;
  keep();
}
async function tryMove(mv) {
  const P = prac, g = getGame(P.id), u = mv.from + mv.to + (mv.promotion || ''), m = g.review.moves[P.i], A = g.review.pos[P.i]; sound(mv);
  P.move = u; P.san = mv.san; let ok = u === A.lines[0].pv[0], msg = '';
  if (!ok && u === m.uci) msg = 'That is the move from the game. Look for something else.';
  else if (!ok) {
    P.state = 'check'; viewPractice();
    let e = terminal(mv.after); if (!e) { const r = await engine.job({ fen: mv.after, go: 'movetime 900', first: true }).promise; e = r.lines[0]; e.reply = r.best; }
    if (prac !== P || P.state !== 'check') return;
    const w = winPct(e.cp), a = g.you === 'w' ? w : 100 - w; ok = winSide(g, P.i) - a < 5;
    msg = `${up(words(mv))} is ${a > winSide(g, P.i) - 10 ? 'close, but a little too weak' : 'not good enough'}${e.reply ? `. The opponent answers ${words(pvSan(mv.after, [e.reply], 1)[0])}` : ''}. Try again.`;
  }
  if (ok) { P.state = 'right'; if (!P.tries && !P.hint) grade(true); else grade(false); } else { P.state = 'wrong'; P.msg = msg; P.tries++; }
  if (st.tab === 'practice') viewPractice();
}
function grade(good) { const g = getGame(prac.id), o = g.practice?.[prac.i] || { n: 0 }, n = good ? o.n + 1 : 0; if (good && o.due > Date.now()) return; /* solved again early: its date stays */ g.practice = { ...g.practice, [prac.i]: { n, due: Date.now() + GAPS[Math.min(good ? n - 1 : 0, 4)] * DAY - DAY / 4 } }; saveGame(g); }

/* Play */
const LEVELS = { new: ['Beginner', { 'Skill Level': 0 }, 'depth 1'], easy: ['Easy', { 'Skill Level': 3 }, 'depth 4'], club: ['Club, about 1500', { UCI_LimitStrength: true, UCI_Elo: 1500 }, 'movetime 500'], strong: ['Strong club, about 1900', { UCI_LimitStrength: true, UCI_Elo: 1900 }, 'movetime 600'], master: ['Master, about 2300', { UCI_LimitStrength: true, UCI_Elo: 2300 }, 'movetime 800'], max: ['Full strength', {}, 'movetime 2000'] };
const playPos = () => { const c = new Chess(); for (const m of play.moves) c.move(m); return c; };
const over = c => play.end || (c.isCheckmate() ? (c.turn() === 'w' ? '0-1' : '1-0') : c.isDraw() ? '1/2-1/2' : null);
// The game-over sound belongs to Play only. It replaces the sound of a checkmate and follows the last move of a draw.
const stale = m => !/[+#]$/.test(m.san) && new Chess(m.after).isStalemate();
const playSound = m => { if (!m.san.endsWith('#')) sound(m); else if (st.tab === 'play') sound('end'); };
function ended() { const P = play, c = playPos(); if (over(c) && !c.isCheckmate()) setTimeout(() => { if (play === P && st.tab === 'play') sound('end'); }, 280); }
function viewPlay() {
  const c = playPos(), flip = play.you === 'b', h = c.history({ verbose: true }), l = h.at(-1), end = play.on && over(c), me = c.turn() === play.you, sf = ['Stockfish, ' + LEVELS[play.level][0], ''], y = ['You', ''];
  sides(flip, flip ? sf : y, flip ? y : sf); setBar(0, flip); $('#ctl').innerHTML = play.on && !end ? '<button data-a="takeback">Take back</button><button data-a="resign">Resign</button>' : '';
  board.set({ fen: c.fen(), flip, last: l ? [l.from, l.to] : [], movable: play.on && !end && me ? play.you : null, onMove: m => { play.moves.push(m.san); playSound(m); viewPlay(); ended(); reply(); } });
  const why = c.isCheckmate() ? 'by checkmate' : c.isStalemate() ? 'by stalemate' : c.isThreefoldRepetition() ? 'by repetition' : play.end ? 'by resignation' : '';
  panel.innerHTML = `${play.on ? `<div class="card"><h2 role="status">${end && c.isCheckmate() ? badge(c.turn() === play.you ? 'mate' : 'winner') + ' ' : end && c.isStalemate() ? badge('stalemate') + ' ' : ''}${end ? (end === '1/2-1/2' ? 'Draw' : (end === '1-0') === (play.you === 'w') ? 'You won' : 'You lost') + ' ' + why : me ? 'Your move' : 'Stockfish is thinking…'}</h2>${end && h.length ? '<button class="go" data-a="saveplay">Review this game</button>' : end ? '' : '<p class="mut">No evaluation is shown while you play. You get the full review afterwards.</p>'}</div>${h.length ? `<div class="card moves" id="moves">${h.map((m, i) => (i % 2 ? '' : `<span>${i / 2 + 1}</span>`) + `<button disabled style="opacity:1">${m.san}${m.san.endsWith('#') ? ' ' + badge('mate', 'Checkmate') : stale(m) ? ' ' + badge('stalemate', 'Stalemate') : ''}</button>`).join('')}</div>` : ''}` : ''}
  ${!play.on || end ? `<div class="card"><h2>${play.on ? 'Play again' : 'Play Stockfish'}</h2><label for="lvl">Opponent</label><select id="lvl">${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}"${k === play.level ? ' selected' : ''}>${v[0]}</option>`).join('')}</select><div class="row" style="margin-top:14px"><button class="go" data-new="w">Play as White</button><button data-new="b">Play as Black</button></div></div>` : ''}`;
  const mv = $('#moves'); if (mv) mv.scrollTop = 1e6; keep();
}
let botJob; async function reply() {
  const c = playPos(); if (!play.on || over(c) || c.turn() === play.you) return;
  const P = play, n = play.moves.length, [, options, go] = LEVELS[play.level]; botJob = engine.job({ fen: c.fen(), go, options, first: true });
  const [r] = await Promise.all([botJob.promise, new Promise(f => setTimeout(f, 350))]);
  if (play !== P || play.moves.length !== n || play.end || r.cancelled) return;
  const m = c.move({ from: r.best.slice(0, 2), to: r.best.slice(2, 4), promotion: r.best[4] }); play.moves.push(m.san); playSound(m); if (st.tab === 'play') { viewPlay(); ended(); } else keep();
}

/* Progress */
function viewProgress() {
  const L = games().filter(g => g.review).reverse(), E = [], ph = {}, op = {}; let total = 0;
  for (const g of L) {
    g.review.moves.forEach((m, i) => { if (!mine(g, i)) return; total++; const p = ph[m.phase] ||= { n: 0, a: 0 }; p.n++; p.a += m.acc; if (ERR.includes(m.k)) E.push(m); });
    const o = (g.review.opening?.[1] || 'Other').split(':')[0] + (g.you === 'w' ? ' (White)' : ' (Black)'), q = op[o] ||= { n: 0, a: 0, w: 0 }; q.n++; q.a += g.review.acc[g.you] || 0; q.w += { Win: 1, Draw: .5 }[outcome(g)] || 0;
  }
  if (!L.length) return panel.innerHTML = '<div class="card"><h2>No reviewed games yet</h2><p>Review a few games to see which mistakes you repeat.</p><button class="go" data-tab="add">Add a game</button></div>';
  const cnt = {}, cost = {}; for (const m of E) { cnt[m.tag] = (cnt[m.tag] || 0) + 1; cost[m.tag] = (cost[m.tag] || 0) + m.loss; }
  const tags = Object.keys(cost).sort((a, b) => cost[b] - cost[a]), sum = E.reduce((a, m) => a + m.loss, 0), kinds = ERR.map(k => [k, E.filter(m => m.k === k).length]), mk = Math.max(1, ...kinds.map(k => k[1]));
  const TIP = { 'Allowed a tactic': 'Before each move, ask what the opponent can check, capture or attack next. Look hardest at pawn moves and forks that hit two pieces.', 'Hung a piece': 'Before you let go of a piece, count attackers and defenders of the square it lands on and the one it leaves.', 'Missed a tactic': 'When the opponent moves, look first for every check and capture you have, even if you plan something else.', 'Allowed mate': 'When your king has few squares, check every enemy check before anything else.', 'Missed mate': 'When the enemy king is exposed, work through all your checks first.', Positional: 'These cost you slowly. Compare your move with the best line and ask which piece it improves.' };
  const HEAD = { 'Allowed a tactic': 'Allowing tactics costs you the most', 'Hung a piece': 'Loose pieces cost you the most', 'Missed a tactic': 'Missed tactics cost you the most', 'Allowed mate': 'King safety costs you the most', 'Missed mate': 'Missed mates cost you the most', Positional: 'Small positional slips cost you the most' };
  panel.innerHTML = `<h2 class="lead">${tags.length ? HEAD[tags[0]] : 'No mistakes found so far'}</h2><p style="max-width:62ch">${tags.length ? TIP[tags[0]] : ''}</p><p class="mut">From ${L.length} reviewed ${L.length === 1 ? 'game' : 'games'}, ${total} of your moves.${L.length < 5 ? ' That is a small sample. Add at least five games for a reliable picture.' : ''}</p>
  <div class="row" style="margin-bottom:18px"><button class="go" data-tab="practice">Practise your mistakes</button><button data-tab="add">Add games</button></div>
  <div class="cols"><div class="card"><h2>Accuracy, oldest to newest</h2><div class="trend">${L.slice(-24).map(g => `<button data-open="${g.id}" aria-label="${esc(who(g, 'w'))} vs ${esc(who(g, 'b'))}, ${g.review.acc[g.you]}%">${g.review.acc[g.you]}%<u style="height:${(g.review.acc[g.you] || 0) * .8}%"></u></button>`).join('')}</div></div>
  <div class="card"><h2>What your mistakes cost</h2>${tags.map(t => `<div class="hb"><span>${t}</span><i><u style="width:${cost[t] / sum * 100}%"></u></i><b>${Math.round(cost[t] / sum * 100)}%</b></div>`).join('') || '<p>Nothing to show.</p>'}<p class="mut">Share of all the winning chances you gave away.</p></div>
  <div class="card"><h2>Mistakes by size</h2>${kinds.map(([k, n]) => `<div class="hb ${k}"><span>${badge(k)} ${LABEL[k][1]}</span><i><u style="width:${n / mk * 100}%"></u></i><b>${n}</b></div>`).join('')}</div>
  <div class="card"><h2>Accuracy by phase</h2>${['opening', 'middlegame', 'endgame'].filter(p => ph[p]).map(p => `<div class="hb"><span>${p[0].toUpperCase() + p.slice(1)}</span><i><u style="width:${ph[p].a / ph[p].n}%"></u></i><b>${Math.round(ph[p].a / ph[p].n)}%</b></div>`).join('')}<p class="mut">Average over single moves, so it reads higher than game accuracy. Moves in a lost position also score high, because little is left to lose.</p></div>
  <div class="card"><h2>Your openings</h2><table><tr><th>Opening</th><th>Games</th><th>Score</th><th>Accuracy</th></tr>${Object.entries(op).sort((a, b) => b[1].n - a[1].n).slice(0, 10).map(([k, o]) => `<tr><td>${esc(k)}</td><td>${o.n}</td><td>${Math.round(o.w / o.n * 100)}%</td><td>${Math.round(o.a / o.n)}%</td></tr>`).join('')}</table></div></div>`;
}

/* shell */
function chip() {
  const b = $('#eng'), k = engine.pool?.kind;
  const pct = Math.round(engine.progress * 100) + '%';
  b.textContent = engine.loading ? `${engine.loading === 'full' ? 'Loading full engine' : 'Starting engine'} ${pct}` : engine.error && !k ? 'Engine not working. Tap to fix' : engine.error ? 'Full engine did not start' : k === 'full' ? 'Engine: Full strength' : 'Engine: Light';
  b.title = engine.error || ''; b.disabled = !!engine.loading; if (engine.loading) engMenu(false);
  $('#engs').innerHTML = `${engine.error ? `<p class="why" role="alert"><strong>${k ? 'The full engine did not start, so the light one is working instead.' : 'Stockfish did not start.'}</strong><span>Reason: ${esc(engine.error)}</span></p>${k ? '' : '<button class="go" data-eng="lite">Try again</button>'}` : ''}<b>Which Stockfish checks your games?</b>${[['full', 'Full strength', 'Best analysis. Downloads 99 MB once, then it stays on this device. Good for computers.'], ['lite', 'Light', 'Small and quick to start, a bit less exact. Good for phones.']].map(([n, t, d]) => `<button data-eng="${n}" aria-pressed="${k === n}"><strong>${t}${k === n ? '<i>In use</i>' : ''}</strong><span>${d}</span></button>`).join('')}`;
}
const engMenu = on => { $('#engs').hidden = !on; if (on) $('#engs').style.setProperty('--r', Math.max(16, document.documentElement.getBoundingClientRect().right - $('#eng').getBoundingClientRect().right) + 'px'); $('#eng').setAttribute('aria-expanded', on); };
document.addEventListener('pointerdown', e => { if (!e.target.closest('#engs,#eng')) engMenu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#engs').hidden) { e.stopImmediatePropagation(); engMenu(false); $('#eng').focus(); } });
engine.onChange = chip;
/* Greeting, beside one famous moment to look at */
const LEGEND = 'r1bk2nr/p2p1pNp/n2B1Q2/1p1NP2P/6P1/3P4/P1P1K3/q5b1 b - - 2 22';
function viewHome() {
  const hour = new Date().getHours(), n = due().length, all = deck().length, name = (prefs.me || '').trim();
  const hello = hour < 5 || hour >= 18 ? 'Good evening' : hour < 12 ? 'Good morning' : 'Good afternoon';
  sides(false, ['Anderssen', ''], ['Kieseritzky', '']);
  board.set({ fen: LEGEND, flip: false, last: ['f3', 'f6'], badge: { sq: 'f6', k: 'brilliant' }, movable: null });
  $('#ctl').innerHTML = `<div><h2>The Immortal Game, London, 1851</h2><p>White has already given up a bishop and both rooks. Now he gives up his queen too, with <b>22. Qf6+</b> ${badge('brilliant', 'Brilliant')}. Black's knight takes the queen, and White plays <b>23. Be7#</b>, checkmate.</p></div>`;
  const row = (tab, title, sub, go) => `<button data-tab="${tab}"${go ? ' class="go"' : ''}><b>${title}</b><span>${sub}</span></button>`;
  panel.innerHTML = `<h2>${hello}${name ? ', ' + esc(name) : ''}</h2>
  <p>Add a game you played, and Stockfish will show you where it turned.</p>
  <div class="menu">${row('add', 'Add a game', 'Paste a Chess.com link or a PGN', true)}
  ${all ? row('practice', 'Practise your mistakes', n ? `${n} ready now` : 'All done for now') : ''}
  ${row('play', 'Play Stockfish', play.on && !over(playPos()) ? 'Continue your game' : `Level: ${LEVELS[play.level][0]}`)}</div>`;
}
function render() {
  if (st.tab !== 'games') { picked = undo = edit = sure = null; st.del = null; }
  const wide = st.tab === 'games' || st.tab === 'add' || st.tab === 'progress'; $('main').classList.toggle('wide', wide); $('main').classList.toggle('home', st.tab === 'home'); $('#board').classList.toggle('live', st.tab === 'play' || st.tab === 'practice');
  $('#tabs').innerHTML = TABS.map(([k, l]) => `<button data-tab="${k}"${k === (st.tab === 'add' || st.tab === 'scan' ? 'games' : st.tab) ? ' aria-current="page"' : ''}>${l}</button>`).join('');
  endDemo(); if (st.tab !== 'scan') calm(); if (st.tab !== 'review' && !(st.tab === 'scan' && scan?.best)) watch(null);
  if ($('#pgn')) st.draft = $('#pgn').value;
  ({ home: viewHome, review: viewReview, games: viewGames, add: viewAdd, scan: viewScan, practice: viewPractice, play: viewPlay, progress: viewProgress })[st.tab](); keep();
}
const keep = () => window.claude?.hot?.snapshot?.(() => ({ st: { ...st, draft: $('#pgn')?.value ?? st.draft }, play }));
const hold = n => { clearTimeout(demo.t); stepDemo(n); }; // stepping by hand stops the playback
const act = {
  first: () => demo ? hold(0) : goto(0), last: () => demo ? hold(demo.moves.length) : goto(1e4), next: () => demo ? hold(demo.at + 1) : goto(st.ply + 1), prev: () => demo ? hold(demo.at - 1) : goto(st.ply - 1),
  why: () => startDemo('why'), best: () => startDemo('best'), enddemo: () => step(), replay() { demo.at = 0; drawDemo(); runDemo(); },
  flip() { st.flip = !(st.flip ?? getGame(st.id).you === 'b'); viewReview(); },
  live() { setPref('live', !prefs.live); step(); },
  review: () => enqueue([st.id]), stop: () => stopReview(st.id),
  side() { const g = getGame(st.id); g.you = g.you === 'w' ? 'b' : 'w'; g.practice = {}; st.flip = null; if (g.review && book.size) g.review = { ...g.review, ...label(g, g.review.pos) }; saveGame(g); render(); },
  retry() { const i = st.ply - 1, g = getGame(st.id); if (!mine(g, i)) return; only = null; nextPuzzle({ id: st.id, i }); st.tab = 'practice'; render(); },
  add: () => add($('#pgn').value), file: () => $('#file').click(), all: () => enqueue(games().filter(g => !g.review).map(g => g.id)), more() { st.more = (st.more || 40) + 40; render(); },
  name() { const g = getGame(edit.id), name = $('#newname').value.trim().replace(/\s+/g, ' '); if (g) { if (name) g.name = name; else delete g.name; saveGame(g); } act.noname(); },
  noname() { const id = edit.id; edit = null; render(); $(`[data-opt="${id}"]`)?.focus({ preventScroll: true }); },
  pick() { picked = new Set(); undo = st.del = edit = sure = null; render(); }, unpick() { picked = st.del = null; render(); },
  pickall() { const ids = games().filter(g => g.review).map(g => g.id); picked = new Set(picked.size === ids.length ? [] : ids); st.del = null; viewGames(); },
  delpicked() { if (st.del !== 'picked') { st.del = 'picked'; return pickCount(); } const ids = [...picked]; picked = null; remove(ids); render(); $('[data-a=undo]')?.focus({ preventScroll: true }); },
  undo() { for (const g of undo) saveGame(g); undo = null; render(); },
  pack() { st.backup = true; render(); $('#pack').scrollIntoView({ block: 'center' }); }, nopack() { st.backup = false; render(); },
  async copypack() { const t = $('#pack'); try { await navigator.clipboard.writeText(t.value); } catch { t.focus(); t.select(); if (!document.execCommand('copy')) return say('Copying is blocked here. Select the text and copy it yourself'); } say('Copied. Paste it under Add a game on the other device'); },
  savepack() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([$('#pack').value], { type: 'application/json' })); a.download = 'darlin-games.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); },
  shot: () => $('#shot').click(), newshot() { scan = null; render(); }, turnshot() { scan.flip = !scan.flip; if (!scan.seen) scan.turn = scan.flip ? 'b' : 'w'; render(); }, editshot() { calm(); scan.best = false; render(); },
  calm() { calm(); render(); }, watchline: () => playLine(0), spot0() { calm(); toSpot(0); }, spotprev() { calm(); toSpot(scan.at - 1); },
  spotnext() { calm(); if (scan.at < scan.path.length) return toSpot(scan.at + 1); const l = scan.cache.get(here())?.[0]; if (l) playOn(pvSan(here(), l.pv, 1)); else say('Stockfish is still thinking'); },
  bestshot() { if (!scanProblem()) { scan.best = true; scan.root = scanFen(); scan.path = []; scan.at = 0; scan.cache = new Map(); render(); panel.scrollIntoView({ block: 'nearest' }); } },
  hint() { prac.hint = true; viewPractice(); }, show() { prac.state = 'shown'; prac.move = null; grade(false); viewPractice(); }, nextp() { nextPuzzle(); viewPractice(); },
  ingame: () => openGame(prac.id, prac.i + 1), again() { for (const g of games()) if (Object.keys(g.practice || {}).length) { g.practice = {}; saveGame(g); } nextPuzzle(); viewPractice(); },
  takeback() { botJob?.cancel(); const mineTurn = playPos().turn() === play.you; if (play.moves.length > (play.you === 'b' ? 1 : 0)) play = { ...play, moves: play.moves.slice(0, mineTurn ? -2 : -1) }; sound(); viewPlay(); reply(); },
  resign() { botJob?.cancel(); play.end = play.you === 'w' ? '0-1' : '1-0'; viewPlay(); sound('end'); },
  saveplay() { const c = playPos(), d = new Date(), p = n => String(n).padStart(2, '0'), bot = 'Stockfish, ' + LEVELS[play.level][0]; c.setHeader('White', play.you === 'w' ? 'You' : bot); c.setHeader('Black', play.you === 'b' ? 'You' : bot); c.setHeader('Date', `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`); c.setHeader('Result', over(c)); if (play.end) c.setHeader('Termination', bot + ' won by resignation'); const { ids } = addPgn(c.pgn(), play.you, 'You'); play = { ...play, moves: [], on: false, end: null }; openGame(ids[0]); if (!getGame(ids[0]).review) enqueue(ids); },
};
document.addEventListener('click', fail(e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset;
  if (d.tool) { scan.tool = scan.tool === d.tool ? null : d.tool; render(); $(`[data-tool="${d.tool}"]`)?.focus({ preventScroll: true }); }
  else if (d.turn) { scan.turn = d.turn; render(); $(`[data-turn="${d.turn}"]`)?.focus({ preventScroll: true }); }
else if (d.iam) iam(d.iam); else if (d.line) playLine(+d.line); else if (d.spot) { calm(); toSpot(+d.spot); }
  else if (d.a) act[d.a](); else if (d.tab) { if (d.tab === 'review' && !getGame(st.id)) st.id = games()[0]?.id; if (d.tab === 'practice' && st.tab !== 'practice' && prac && (only || prac.state !== 'ask' && prac.state !== 'wrong')) prac = null; if (d.tab === 'practice') only = null; st.tab = d.tab; render(); }
  else if (d.board) { setPref('board', d.board); paint(); $(`[data-board=${d.board}]`).focus({ preventScroll: true }); }
  else if (d.demo) hold(+d.demo);
  else if (d.ply) goto(+d.ply); else if (d.open) openGame(d.open);
  else if (d.opt) { if (e.detail > 1) return; st.del = st.del === d.opt ? null : d.opt; sure = edit = null; render(); $(`[data-opt="${d.opt}"]`)?.focus({ preventScroll: true }); }
  else if (d.sure) { sure = d.sure; render(); $('.pop [data-opt]')?.focus({ preventScroll: true }); }
  else if (d.ren) { edit = { id: d.ren, text: getGame(d.ren).name || '' }; st.del = null; render(); }
  else if (d.prac) { const todo = deck().filter(x => x.id === d.prac); only = { id: d.prac, todo, all: todo.length }; nextPuzzle(); st.tab = 'practice'; render(); }
  else if (d.del) { remove([d.del]); render(); $('[data-a=undo]')?.focus({ preventScroll: true }); }
  else if (d.new) { setPref('level', $('#lvl').value); botJob?.cancel(); play = { you: d.new, level: prefs.level, moves: [], on: true, end: null }; viewPlay(); return reply(); }
  else if (b.id === 'brd') menu($('#themes').hidden);
  else if (b.id === 'snd') { setPref('mute', !prefs.mute); sndBtn(); sound(); }
  else if (d.eng) { engMenu(false); if (d.eng === engine.pool?.kind && !engine.error) return; if (!b.matches('.go')) setPref('engine', d.eng); return engine.use(d.eng); }
  else if (b.id === 'eng') { engMenu($('#engs').hidden); }
}));
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'newname' && !e.isComposing) { e.preventDefault(); act.name(); } });
document.addEventListener('input', e => { if (e.target.id === 'newname') { edit.text = e.target.value; edit.at = e.target.selectionStart; } });
const shut = () => { if (!st.del || st.del === 'picked') return false; const id = st.del; st.del = sure = null; $('.pop')?.remove(); $(`[data-opt="${id}"]`)?.setAttribute('aria-expanded', 'false'); return id; };
document.addEventListener('click', e => { if (!e.target.closest('.pop,[data-opt]')) shut(); }, true);
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (edit) act.noname(); else { const id = shut(); if (id) $(`[data-opt="${id}"]`)?.focus(); } });
document.addEventListener('change', fail(async e => { const id = e.target.dataset.pick; if (id) { e.target.checked ? picked.add(id) : picked.delete(id); st.del = null; pickCount(); } if (e.target.id === 'shot' && e.target.files[0]) return readShot(e.target.files[0]); if (e.target.id === 'castle') { scan.castle = e.target.checked; render(); $('#castle')?.focus({ preventScroll: true }); } if (e.target.id === 'speed') setPref('speed', e.target.value);
  if (e.target.id === 'rating') { const v = goodElo(e.target.value); if (e.target.value && !v) return say('Enter a rating from 100 to 3500'); setPref('rating', v); await rescore(); say(v ? `Labels now fit a rating of ${v}` : 'Rating cleared'); } if (e.target.id === 'file' && e.target.files[0]) add(await e.target.files[0].text()); }));
document.addEventListener('keydown', e => { if (st.tab !== 'scan' || !scan?.best || e.target.closest('input,textarea,select') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; const a = { ArrowLeft: 'spotprev', ArrowRight: 'spotnext', Home: 'spot0' }[e.key]; if (a) { e.preventDefault(); act[a](); } });
document.addEventListener('keydown', e => { if (st.tab !== 'review' || e.target.closest('input,textarea,select') || e.altKey || e.ctrlKey || e.metaKey) return; const a = { ArrowLeft: 'prev', ArrowRight: 'next', Home: 'first', End: 'last', f: 'flip' }[e.key]; if (a) { e.preventDefault(); act[a](); } });
let scrub = false; panel.addEventListener('pointerdown', e => { if (e.target.closest('#graph')) { scrub = true; seek(e); } }); addEventListener('pointermove', e => scrub && seek(e)); for (const x of ['pointerup', 'pointercancel']) addEventListener(x, () => scrub = false);
function seek(e) { const r = $('#graph').getBoundingClientRect(); goto(Math.round((e.clientX - r.left) / r.width * hist(getGame(st.id)).moves.length)); }

const wanted = () => prefs.engine || (matchMedia('(pointer:fine)').matches && !(navigator.deviceMemory < 8) ? 'full' : 'lite');
const bookReady = fetch('data/openings.json').then(r => r.json()).then(a => { book = new Map(a.map(([k, ...v]) => [k, v])); }).catch(() => {});
// Reviews saved before a scoring change get new labels and accuracy from the evaluations they already hold.
async function rescore() {
  await bookReady; let n = 0; if (!book.size) return;
  for (const g of games()) if (g.review && (g.review.v !== VERSION || JSON.stringify(g.review.elo) !== JSON.stringify(elos(g)))) { try { g.review = { ...g.review, ...label(g, g.review.pos) }; saveGame(g); n++; } catch {} }
  if (n) render();
}
async function start(saved = {}) {
  sndBtn(); paint();
  await loadGames();
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear saved games
  Object.assign(st, saved.st); if (saved.play?.moves) play = saved.play;
  if (!getGame(st.id)) { const g = games()[0]; st.id = g?.id; st.ply = 0; }
  render(); reply(); rescore(); connect(() => { cache.clear(); if (!getGame(st.id)) { st.id = games()[0]?.id; st.ply = 0; } render(); rescore(); });
  sync.onChange = () => st.tab === 'games' && !picked && !st.del && !edit && document.activeElement?.dataset?.a !== 'undo' && render();
  await engine.use('lite'); if (wanted() === 'full') engine.use('full');
}
/* a picture pasted or dropped on the Add and Screenshot pages */
const picture = list => [...list || []].find(f => f.type.startsWith('image/')), takes = () => st.tab === 'scan' || st.tab === 'add';
document.addEventListener('paste', e => { const f = takes() && picture(e.clipboardData?.files); if (f) { e.preventDefault(); readShot(f); } });
document.addEventListener('dragover', e => { if (takes()) e.preventDefault(); });
document.addEventListener('drop', e => { if (!takes()) return; const f = picture(e.dataTransfer?.files); if (f) { e.preventDefault(); readShot(f); } else if (e.dataTransfer?.files.length) e.preventDefault(); });
/* phone menu */
const burger = open => { $('header').classList.toggle('open', open); $('#burger').setAttribute('aria-expanded', open); $('#burger path').setAttribute('d', open ? 'M6 6l12 12M18 6L6 18' : 'M4 7h16M4 12h16M4 17h16'); };
$('#burger').onclick = () => burger(!$('header').classList.contains('open'));
document.addEventListener('click', e => { if (e.target.closest('[data-tab]') || e.target.matches('header') || !e.target.closest('header')) burger(false); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('header').classList.contains('open')) { burger(false); $('#burger').focus(); } });
// the page behind the open menu stays still, without moving its layout
for (const ev of ['wheel', 'touchmove']) document.addEventListener(ev, e => { const n = e.target.closest('#tabs'); if ($('header').classList.contains('open') && !(n && n.scrollHeight > n.clientHeight)) e.preventDefault(); }, { passive: false });
const hot = window.claude?.hot; hot?.ready ? hot.ready(fail(start)) : fail(start)(hot?.data);

// keeps the site working without a connection
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
