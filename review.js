// Turns engine evaluations into accuracy, move labels and plain-English notes. No UI here.
import { Chess } from './chess.js';
import { VAL, see, hanging, explain, play, fork, threat } from './coach.js';
export const LABEL = {
  brilliant: ['!!', 'Brilliant'], great: ['!', 'Great move'], tricky: ['!?', 'Tricky'], best: ['★', 'Best move'], excellent: ['✓', 'Excellent'], good: ['•', 'Good'],
  book: ['B', 'Book'], forced: ['→', 'Only move'], inaccuracy: ['?!', 'Inaccuracy'], mistake: ['?', 'Mistake'], miss: ['✕', 'Missed chance'], blunder: ['??', 'Blunder'],
};
export const VERSION = 9; // raise when labels or scores change, so saved reviews are re-scored
export const ERR = ['blunder', 'miss', 'mistake', 'inaccuracy'];
export const epd = fen => fen.split(' ').slice(0, 4).join(' ');
export const winPct = cp => cp > 90000 ? 100 : cp < -90000 ? 0 : 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp)))) - 1);
export const evalText = e => !e ? '' : e.m != null ? (e.m === 0 ? '#' : (e.m > 0 ? '+' : '-') + 'M' + Math.abs(e.m)) : (e.cp >= 0 ? '+' : '-') + (Math.abs(e.cp) / 100).toFixed(1);
export const uciObj = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

export const pvSan = play;
export function terminal(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { cp: c.turn() === 'w' ? -100000 : 100000, m: 0, lines: [] };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { cp: 0, lines: [] };
  return null;
}
export function phaseOf(fen, ply) {
  let n = 0; for (const ch of fen.split(' ')[0].toLowerCase()) if ('nbrq'.includes(ch)) n += VAL[ch];
  return n <= 26 ? 'endgame' : ply < 20 ? 'opening' : 'middlegame';
}
// positions: array of {cp, m?, lines:[{cp,m?,pv}]}, one before every move and one after the last.
// history: verbose moves from chess.js. book: Map epd -> [eco, name]. Returns {moves, acc, opening}.
// elo: {w, b}, ratings if known.
// Label rules follow Chess.com's published descriptions. Losses are measured in winning chances at the player's
// rating; whether a position is winning, equal or losing is judged without it.
const WON = 70, LOST = 30; // about two pawns up or down
const USUAL = 1000; // assumed when no rating is known
export function classify(history, positions, book, you, known = {}) {
  const elo = { w: known.w || USUAL, b: known.b || USUAL };
  let inBook = true, opening = null, prevLoss = 0, prevBase = 0;
  const moves = history.map((h, i) => {
    const w = h.color === 'w', A = positions[i], B = positions[i + 1], uci = h.from + h.to + (h.promotion || '');
    const pov = cp => w ? winPct(cp) : 100 - winPct(cp), mine = cp => { const p = chances(cp, elo[h.color]); return w ? p : 100 - p; };
    const isBest = uci === A.lines[0]?.pv[0], before = pov(A.cp), after = isBest ? Math.max(pov(B.cp), before) : pov(B.cp);
    const loss = isBest ? 0 : Math.max(0, mine(A.cp) - mine(B.cp));
    const b = book.get(epd(h.after)); if (inBook && b) { if (b[1]) opening = b; } else inBook = false;
    const legal = new Chess(h.before).moves().length, next = A.lines[1], second = next ? pov(next.cp) : null, gap = next ? mine(A.cp) - mine(next.cp) : 0;
    let k, turn;
    if (inBook && loss < 10) k = 'book';
    else if (legal === 1) k = 'forced';
    else {
      k = loss >= 20 ? 'blunder' : loss >= 10 ? 'mistake' : loss >= 5 ? 'inaccuracy' : loss >= 2 ? 'good' : loss > 0 ? 'excellent' : 'best';
      if (prevLoss >= 8 && (loss >= 5 && before >= 55 && after < 52.5 || loss >= 10 && before >= WON && after < WON)) k = 'miss'; // the opponent slipped, and the advantage that gave is gone
      // In a lost position the percentages barely move, but giving a piece away is still a mistake.
      if (loss < 10 && !isBest && after < LOST && B.m == null && Math.abs(A.cp - B.cp) >= 50 && h.piece !== 'p' && given(h, { sq: h.to, gain: see(new Chess(h.after), h.to) }) >= 2) k = 'mistake';
      const offer = B.m !== 0 && sacrifice(h, before);
      if (offer && before - after <= 2.5 && after >= 45 && before < 85) k = 'brilliant';
      else if (isBest && B.m !== 0 && !easy(h, history[i - 1])) {
        const only = gap >= 10 && after >= 45, plain = before >= 85 && (h.san.includes('+') || new Chess(h.before).inCheck());
        if (gap >= 5 && prevLoss >= 5) turn = prevBase <= LOST && after >= 45 ? 'rescue' : prevBase > LOST && prevBase < WON && after >= WON ? 'win' : undefined;
        if ((only || turn) && !plain) k = 'great'; // when winning easily, giving or answering a check is routine
      } else if (['excellent', 'good', 'inaccuracy'].includes(k) && after >= LOST && before < 98 && (turn = trap(h, B, offer, elo[w ? 'b' : 'w']))) k = 'tricky';
    }
    prevLoss = loss; prevBase = 100 - before;
    const out = { san: h.san, uci, k, loss: +loss.toFixed(1), acc: moveAcc(w ? capped(A.cp) - capped(B.cp) : capped(B.cp) - capped(A.cp)), phase: phaseOf(h.before, i) };
    Object.assign(out, explain(h, A, B, { k, before, after, opening, phase: out.phase, prev: history[i - 1], you, turn }));
    return out;
  });
  const acc = accuracy(positions.map(p => p.cp), history[0]?.color), whole = x => x == null ? null : Math.round(x);
  return { v: VERSION, elo: known, moves, opening, acc: { w: whole(acc.w), b: whole(acc.b) } };
}
// Winning chances at a rating: the same advantage is worth less between newer players. Chess.com does not publish its
// curve, so this is an estimate: Lichess's curve (fitted on strong players) at 2300, flattening to about 80% of it at 800.
export function chances(cp, elo) {
  if (!elo || Math.abs(cp) > 90000) return winPct(cp);
  return winPct(Math.max(-1500, Math.min(1500, cp)) * Math.max(.7, Math.min(1.1, .7 + elo * .3 / 2300)));
}
// Taking back, or taking a piece for nothing: right, but nobody calls it great.
const easy = (h, prev) => !!h.captured && (prev?.to === h.to || VAL[h.captured] >= 3 && hanging(h.after).sq !== h.to);
// Tricky: a sacrifice, fork or mate threat with one good answer that is hard to see. Returns what it sets up.
function trap(h, B, offer, elo) {
  const [a, b] = B.lines; if (!a || !b || a.m != null && a.m * (h.color === 'w' ? 1 : -1) < 0) return;
  const c = new Chess(h.after), kind = offer ? 'sacrifice' : threat(h.after) ? 'mate' : fork(c, h.to) ? 'fork' : null; if (!kind) return;
  const them = cp => h.color === 'w' ? 100 - chances(cp, elo) : chances(cp, elo), gap = them(a.cp) - them(b.cp); if (gap < 10) return;
  const r = c.move(uciObj(a.pv[0])), take = hanging(h.after);
  if (r.captured && (r.to === h.to || r.to === take.sq) && kind !== 'sacrifice' || c.isCheckmate()) return; // simply taking a piece solves it
  // How hard the answer is: quiet, not a check, and every other move much worse. Stronger players need more.
  const hard = !r.captured + !r.san.includes('+') + (gap >= 20) + (r.from !== take.sq);
  return hard >= (elo >= 1800 ? 4 : elo >= 1200 || !elo ? 3 : 2) ? kind : undefined;
}
// Lichess's published formula (lila, AccuracyPercent.scala): each move is scored by the winning chances it
// gave away, then a volatility-weighted mean and a harmonic mean are averaged. cps: White's view, one per position.
const capped = cp => winPct(Math.max(-1000, Math.min(1000, cp)));
const moveAcc = lost => lost <= 0 ? 100 : Math.max(0, Math.min(100, 103.1668100711649 * Math.exp(-0.04354415386753951 * lost) - 3.166924740191411 + 1));
export function accuracy(cps, first = 'w') {
  if (cps.length < 3) return { w: null, b: null };
  const win = cps.map(capped), size = Math.max(2, Math.min(8, Math.floor((cps.length - 1) / 10))), wins = [];
  for (let i = 0; i < Math.min(size, win.length) - 2; i++) wins.push(win.slice(0, size));
  for (let i = 0; i + size <= win.length; i++) wins.push(win.slice(i, i + size));
  const weight = wins.map(a => { const m = a.reduce((x, y) => x + y) / a.length; return Math.max(.5, Math.min(12, Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length))); });
  const sum = { w: [0, 0, 0, 0], b: [0, 0, 0, 0] };
  for (let i = 0; i + 1 < win.length && i < weight.length; i++) {
    const c = (i % 2 === 0) === (first === 'w') ? 'w' : 'b', a = moveAcc(c === 'w' ? win[i] - win[i + 1] : win[i + 1] - win[i]), t = sum[c];
    t[0] += a * weight[i]; t[1] += weight[i]; t[2] += 1 / Math.max(a, 1e-3); t[3]++;
  }
  const out = ([aw, w, inv, n]) => n ? (aw / w + n / inv) / 2 : null;
  return { w: out(sum.w), b: out(sum.b) };
}

// Which positions deserve a second, longer look: before and after every move whose label could change.
export function critical(history, pos) {
  const pick = [];
  history.forEach((h, i) => {
    const A = pos[i], B = pos[i + 1], s = h.color === 'w' ? 1 : -1, pov = cp => s > 0 ? winPct(cp) : 100 - winPct(cp);
    if (!A.lines[0]) return;
    const before = pov(A.cp), loss = before - pov(B.cp), isBest = A.lines[0].pv[0] === h.from + h.to + (h.promotion || ''), gap = A.lines[1] ? before - pov(A.lines[1].cp) : 0;
    let rank = 0;
    if (loss >= 3 && !isBest) rank = 100 + loss;
    else if (loss <= 4 && before < 85 && sacrifice(h, before)) rank = 80;
    else if (isBest && gap > 7) rank = 40 + Math.min(gap, 30);
    else if (isBest && loss > 6) rank = 60; // the two searches disagree
    if (rank) pick.push([rank, i]);
  });
  const ids = new Set();
  for (const [, i] of pick.sort((a, b) => b[0] - a[0]).slice(0, Math.max(6, Math.round(history.length / 5)))) for (const k of [i, i + 1]) if (pos[k].lines.length) ids.add(k);
  return [...ids].sort((a, b) => a - b);
}

// The whole review. run({fen, start, moves, ms, lines}) asks the engine about one position.
export async function analyse(history, start, run, ms, step = () => {}) {
  const uci = history.map(h => h.from + h.to + (h.promotion || '')), fens = [start, ...history.map(h => h.after)], pos = [];
  const c = new Chess(start); for (const h of history) c.move(h.san);
  const drawn = c.isDraw(); // includes repetition, which one position alone can't show
  const look = async (i, t) => {
    const l = await run({ fen: fens[i], start, moves: uci.slice(0, i), ms: t, lines: 2 });
    if (!l[0]) throw Error('The engine gave no answer for one position');
    pos[i] = { cp: l[0].cp, ...(l[0].m != null && { m: l[0].m }), lines: l };
  };
  await Promise.all(fens.map(async (f, i) => {
    const t = i === history.length && drawn ? { cp: 0, lines: [] } : terminal(f);
    if (t) pos[i] = t; else await look(i, ms);
    step(pos, 1, fens.length);
  }));
  // Measured on 160 moves: a second look helps short searches a little and does nothing from 1 s up.
  const again = ms < 1000 ? critical(history, pos) : [];
  await Promise.all(again.map(async i => { await look(i, ms * 3); step(pos, 2, again.length); }));
  return pos;
}
// Does this move offer a piece that can really be taken, without winning the material straight back?
function sacrifice(h, before) {
  if (h.promotion) return false;
  const g = hanging(h.after);
  return !!g.type && g.type !== 'p' && (g.sq === h.to || before < 85) && given(h, g) >= 2;
}
// Points a move really gives up: what is taken, less what it took and what can be won back at once after the best capture.
function given(h, g) {
  const net = g.gain - (h.captured ? VAL[h.captured] : 0); if (net < 2) return net;
  const c = new Chess(h.after), takes = c.moves({ verbose: true }).filter(m => m.to === g.sq);
  return net - Math.min(...takes.map(m => hanging(m.after)).map(b => b.sq === g.sq || b.gain < 3 ? 0 : b.gain));
}
