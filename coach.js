// Explains moves in words. Every claim is checked on the board with real captures and attacks,
// so a note only says what is true in the position. No engine and no AI here.
import { Chess } from './chess.js';
export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
// capitals make the pieces easy to spot in an explanation
export const NAME = { p: 'PAWN', n: 'KNIGHT', b: 'BISHOP', r: 'ROOK', q: 'QUEEN', k: 'KING' };
const other = c => c === 'w' ? 'b' : 'w', SIDE = { w: 'White', b: 'Black' };
const obj = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
const at = (c, sq) => { const p = c.get(sq); return p ? `${NAME[p.type]} on ${sq}` : sq; };

// chess.js builds notation for every public move, which is slow in bulk. These use the internals of the
// copy shipped beside this file, where squares are numbers: rank * 16 + file, from a8.
const raw = c => c._moves({ legal: true }), name = n => 'abcdefgh'[n & 15] + (8 - (n >> 4)), num = s => (8 - s[1]) * 16 + s.charCodeAt(0) - 97;
const cheap = (a, b) => (VAL[a.piece] || 99) - (VAL[b.piece] || 99);
// Material the side to move wins on one square by the best run of captures.
function swap(c, to, caps = raw(c).filter(m => m.to === to && m.captured)) {
  if (!caps.length) return 0;
  const m = caps.sort(cheap)[0];
  c._makeMove(m); const g = VAL[m.captured] + (m.promotion ? VAL[m.promotion] - 1 : 0) - swap(c, to); c._undoMove();
  return Math.max(0, g);
}
export const see = (c, sq) => swap(c, num(sq));
// The most the side to move can simply win: {gain, sq, type}
const seen = new Map();
export function hanging(fen) {
  let best = seen.get(fen); if (best) return best; best = { gain: 0 };
  const c = new Chess(fen), by = new Map(); for (const m of raw(c)) if (m.captured) by.set(m.to, [...(by.get(m.to) || []), m]);
  for (const [to, caps] of by) { const g = swap(c, to, caps); if (g > best.gain) best = { gain: g, sq: name(to), type: c.get(name(to))?.type || 'p' }; }
  if (seen.size > 2000) seen.clear(); seen.set(fen, best); return best;
}
function mateInOne(c) {
  for (const m of raw(c)) { c._makeMove(m); const hit = c.isCheckmate(); c._undoMove(); if (hit) return c.move({ from: name(m.from), to: name(m.to), promotion: m.promotion }); }
}
// The same position with the other side to move, or null if that makes no sense.
function pass(fen) {
  if (new Chess(fen).inCheck()) return null;
  const f = fen.split(' '); f[1] = other(f[1]); f[3] = '-';
  try { const c = new Chess(f.join(' ')); return c.isGameOver() ? null : c.fen(); } catch { return null; }
}
// Two or more pieces the moved piece attacks and could profitably take.
export function fork(c, sq) {
  const p = c.get(sq), them = other(p.color); if (see(c, sq) > 0) return null;
  const hit = c.board().flat().filter(x => x && x.color === them && x.type !== 'p' && c.attackers(x.square, p.color).includes(sq)
    && (x.type === 'k' || VAL[x.type] > VAL[p.type] || !c.attackers(x.square, them).length));
  return hit.length > 1 ? hit.sort((a, b) => (b.type === 'k') - (a.type === 'k') || VAL[b.type] - VAL[a.type]).slice(0, 2).map(x => x.square) : null;
}
const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] }; DIRS.q = [...DIRS.b, ...DIRS.r];
function pin(c, sq) {
  const p = c.get(sq), them = other(p.color); if (!DIRS[p.type]) return null;
  for (const [dx, dy] of DIRS[p.type]) {
    let first = null, x = sq.charCodeAt(0) - 97 + dx, y = +sq[1] + dy;
    for (; x >= 0 && x < 8 && y > 0 && y < 9; x += dx, y += dy) {
      const s = 'abcdefgh'[x] + y, q = c.get(s); if (!q) continue;
      if (q.color !== them) break;
      if (!first) { if (q.type === 'p' || q.type === 'k') break; first = s; continue; }
      if (q.type === 'k' || (q.type === 'q' && VAL[p.type] < 9 && c.get(first).type !== 'q')) return [first, s];
      break;
    }
  }
  return null;
}
function openFile(c, sq) { return ![1, 2, 3, 4, 5, 6, 7, 8].some(r => c.get(sq[0] + r)?.type === 'p'); }
function passed(c, sq, color) {
  const up = color === 'w' ? 1 : -1, f = sq.charCodeAt(0) - 97;
  for (let r = +sq[1] + up; r > 0 && r < 9; r += up) for (const g of [f - 1, f, f + 1]) { const p = g >= 0 && g < 8 && c.get('abcdefgh'[g] + r); if (p && p.type === 'p' && p.color !== color) return false; }
  return true;
}
const HOME = { n: ['b1', 'g1', 'b8', 'g8'], b: ['c1', 'f1', 'c8', 'f8'] };

// The checkmate the player who just moved would give next, if any.
export function threat(fen) { const f = pass(fen); return f && mateInOne(new Chess(f)); }

// What a move does, as up to two verb phrases: "develops the knight and attacks the pawn on e5".
export function purpose(fen, move, prev, phase) {
  const c = new Chess(fen), us = c.turn(), them = other(us), danger = (f => f ? hanging(f) : { gain: 0 })(pass(fen));
  let m; try { m = c.move(typeof move === 'string' ? obj(move) : move); } catch { return ''; }
  if (c.isCheckmate()) return 'is checkmate';
  const out = [], after = c.fen(), loose = see(c, m.to), again = pass(after);
  if (m.promotion) out.push(`promotes to a ${NAME[m.promotion]}`);
  if (m.san.startsWith('O-O')) out.push('brings the KING to safety and the ROOK into play');
  if (m.captured && !m.promotion) {
    const net = VAL[m.captured] - loose;
    if (prev?.captured && prev.to === m.to) out.push(`takes back the ${NAME[m.captured]}`);
    else if (net >= VAL[m.captured]) out.push(`wins the ${NAME[m.captured]} for free`);
    else if (net > 0) out.push(`wins material by taking the ${NAME[m.captured]}`);
    else if (net === 0) out.push(m.piece === m.captured ? `trades ${NAME[m.piece]}S` : `trades the ${NAME[m.piece]} for the ${NAME[m.captured]}`);
    else out.push(`captures the ${NAME[m.captured]}`);
  }
  const f = fork(c, m.to), pn = !loose && pin(c, m.to);
  if (f) out.push(`attacks the ${at(c, f[0])} and the ${at(c, f[1])} at the same time`);
  else if (m.san.endsWith('+')) out.push('gives check');
  if (danger.gain >= 2) {
    if (danger.sq === m.from && !loose) out.push(`moves the ${NAME[m.piece]} out of danger`);
    else if (danger.sq !== m.from && c.get(danger.sq)?.color === us && hanging(after).gain < 1) out.push(`${c.attackers(danger.sq, us).length > new Chess(fen).attackers(danger.sq, us).length ? 'protects' : 'stops the attack on'} the ${at(c, danger.sq)}`);
  }
  if (again && !f) {
    const mate = mateInOne(new Chess(again)), t = hanging(again), had = hanging(fen);
    if (mate) out.push(`threatens checkmate with ${say(mate)}`);
    else if (t.gain >= 2 && !(had.sq === t.sq && had.gain >= t.gain) && t.sq !== m.to) out.push(`threatens the ${at(c, t.sq)}`);
  }
  if (pn) out.push(`pins the ${at(c, pn[0])} to the ${NAME[c.get(pn[1]).type]}`);
  if (HOME[m.piece]?.includes(m.from) && +m.from[1] === (us === 'w' ? 1 : 8)) out.push(`develops the ${NAME[m.piece]}`);
  if (m.piece === 'r' && !m.captured && openFile(c, m.to) && m.from[0] !== m.to[0]) out.push(`puts the ROOK on the open ${m.to[0]}-file`);
  if (m.piece === 'p' && !m.captured && phase !== 'opening' && (us === 'w' ? m.to[1] > 4 : m.to[1] < 5) && passed(c, m.to, us)) out.push('pushes a passed PAWN');
  if (m.piece === 'p' && phase === 'opening' && 'cde'.includes(m.to[0]) && '45'.includes(m.to[1]) && !m.captured) out.push('takes space in the center');
  const mid = s => Math.abs(s.charCodeAt(0) - 100.5) + Math.abs(s[1] - 4.5);
  if (m.piece === 'k' && phase === 'endgame' && mid(m.to) < mid(m.from) && !out.length) out.push('brings the KING toward the center');
  return out.slice(0, 2).join(' and ');
}

export function play(fen, pv, n = 8) { const c = new Chess(fen), out = []; for (const u of pv.slice(0, n)) { try { out.push(c.move(obj(u))); } catch { break; } } return out; }
function balance(c, side) { let s = 0; for (const p of c.board().flat()) if (p) s += (p.color === side ? 1 : -1) * VAL[p.type]; return s; }
// Net material for the side to move once the captures in the engine's line have settled.
export function lineGain(fen, pv) {
  const ms = play(fen, pv, 10); if (!ms.length) return 0;
  const side = ms[0].color, start = balance(new Chess(fen), side); let g = 0;
  for (let i = 0; i < ms.length; i++) { g = balance(new Chess(ms[i].after), side) - start; if (i >= 5 && !ms[i].captured && !ms[i + 1]?.captured) return g; }
  const last = ms.at(-1); return last.captured && last.color === side ? Math.min(g, g - VAL[last.captured]) : g;
}
const amount = g => g >= 8 ? 'a QUEEN' : g >= 5 ? 'a ROOK' : g >= 3 ? 'a piece' : g === 1 ? 'a PAWN' : 'material';
const standing = w => w >= 97 ? 'completely winning' : w >= 80 ? 'winning' : w >= 62 ? 'better' : w > 38 ? 'about equal' : w > 20 ? 'worse' : 'losing';
export const up = s => s[0].toUpperCase() + s.slice(1);
// A move in plain words with its code behind it: knight to g6 (Ng6)
export function say(m) {
  if (m.san.startsWith('O-O')) return `castling ${m.san.startsWith('O-O-O') ? 'long' : 'short'} (${m.san})`;
  const two = m.piece !== 'p' && /^[A-Z](?:[a-h]|[1-8]|[a-h][1-8])x?[a-h][1-8]/.test(m.san); // two pieces could go there, so say which one
  return `${NAME[m.piece]}${two ? ' from ' + m.from : ''} ${m.captured ? 'takes' : 'to'} ${m.to}${m.promotion ? `, becoming a ${NAME[m.promotion]},` : ''} (${m.san})`;
}
// the same for titles, in normal letters
export const title = m => up(say(m).replace(/[A-Z]{4,}/g, w => w.toLowerCase()));
const by = m => `the ${NAME[m.piece]} (${m.san})`;

// h: the move. A, B: engine results before and after it. x: {k, before, after, prev, opening, phase, you}
export function explain(h, A, B, x) {
  const mine = h.color === x.you, S = mine ? 'you' : SIDE[h.color], O = mine ? SIDE[other(h.color)] : x.you ? 'you' : SIDE[other(h.color)];
  const my = mine ? 'your' : `${SIDE[h.color]}'s`, err = ['blunder', 'mistake', 'miss', 'inaccuracy'].includes(x.k), s = h.color === 'w' ? 1 : -1;
  const best = A.lines[0], bm = best && play(h.before, best.pv, 1)[0], reply = B.lines[0] && play(h.after, B.lines[0].pv, 1)[0];
  const does = purpose(h.before, h, x.prev, x.phase), r = { best: bm?.san || null };
  const better = () => { const p = bm && purpose(h.before, bm, x.prev, x.phase); return bm ? `Better was ${say(bm)}${p ? `, which ${p}` : ''}.` : ''; };
  if (B.m === 0) return { ...r, note: `Checkmate. ${up(S)} ${mine ? 'win' : 'wins'} the game.` };
  if (!B.lines.length) return { ...r, ...(err && { tag: 'Positional' }), note: `${new Chess(h.after).isStalemate() ? `Stalemate. ${up(O)} ${O === 'you' ? 'have' : 'has'} no legal move, so the game is a draw.` : 'This ends the game in a draw.'}${err && bm ? ` ${up(say(bm))} would have kept winning chances.` : ''}` };
  if (x.k === 'book') return { ...r, note: `${x.opening ? `A known move in the ${x.opening[1]}.` : 'A known opening move.'}${does ? ` It ${does}.` : ''}` };
  if (x.k === 'forced') return { ...r, note: 'This was the only legal move.' };
  if (!err) {
    if (x.k === 'brilliant') { const t = hanging(h.after); return { ...r, note: `${up(S)} ${mine ? 'offer' : 'offers'} the ${NAME[t.type]} on ${t.sq}. Even if ${O} ${O === 'you' ? 'take' : 'takes'} it, ${S} ${mine ? 'are' : 'is'} still ${standing(x.after)}.` }; }
    const second = A.lines[1] && play(h.before, A.lines[1].pv, 1)[0];
    if (x.k === 'tricky') {
      const f = fork(new Chess(h.after), h.to), t = hanging(h.after), c = new Chess(h.after);
      const set = x.turn === 'sacrifice' ? `It offers the ${NAME[t.type]} on ${t.sq}` : x.turn === 'mate' ? `It threatens checkmate with ${say(threat(h.after))}` : `It attacks the ${at(c, f[0])} and the ${at(c, f[1])} at the same time`;
      return { ...r, note: `Not the best move, but hard to answer. ${set}, and ${O} ${O === 'you' ? 'have' : 'has'} only one good reply: ${say(reply)}.${bm ? ` The best move was ${say(bm)}.` : ''}` };
    }
    if (x.k === 'great' && x.turn) return { ...r, note: `${up(O)} slipped, and ${S} found the move that ${x.turn === 'win' ? 'turns the game into a win' : 'rescues a losing position'}.${does ? ` It ${does}.` : ''}${second ? ` The next best, ${say(second)}, is weaker.` : ''}` };
    if (x.k === 'best' && bm && bm.san !== h.san) return { ...r, note: `Just as good as the engine's first choice, ${say(bm)}.${does ? ` It ${does}.` : ''}` };
    if (x.k === 'great') return { ...r, note: `The only move that keeps ${my} position ${standing(x.after)}.${does ? ` It ${does}.` : ''}${second ? ` The next best, ${say(second)}, is much weaker.` : ''}` };
    if (x.k === 'best') return { ...r, note: does ? `The best move. It ${does}.` : `The best move. ${up(my)} position stays ${standing(x.after)}.` };
    let p = bm && purpose(h.before, bm, x.prev, x.phase); if (p === does) p = '';
    return { ...r, note: `${does ? `This ${does}.` : x.k === 'good' ? 'A reasonable move.' : 'A strong move.'}${bm && bm.san !== h.san && (x.k === 'good' || p) ? ` ${up(say(bm))} was a little better${p ? `: it ${p}` : ''}.` : ''}` };
  }
  const t = [], hang = hanging(h.after), took = h.captured ? VAL[h.captured] : 0, lost = lineGain(h.after, B.lines[0].pv) - took, could = best ? lineGain(h.before, best.pv) : 0;
  const mateFor = A.m != null && A.m * s > 0, mateAgainst = B.m != null && B.m * s < 0, after = new Chess(h.after), big = x.before - x.after >= 15;
  const fk = reply && (() => { const c = new Chess(reply.after); return fork(c, reply.to); })();
  const free = bm?.captured && VAL[bm.captured] >= 3 && see(new Chess(bm.after), bm.to) < VAL[bm.captured];
  let same = false; // the best move is already in the text
  if (x.k === 'miss') t.push(`${mine ? `${O} had just made a mistake, but you missed the chance.` : `${up(O)} had just made a mistake, but ${S} missed the chance.`}`);
  if (mateFor && !(B.m != null && B.m * s > 0)) { r.tag = 'Missed mate'; same = true; t.push(Math.abs(A.m) === 1 ? `${up(say(bm))} was checkmate.` : `There was a forced checkmate in ${Math.abs(A.m)} moves, starting with ${say(bm)}.`); }
  else if (mateAgainst) { r.tag = 'Allowed mate'; t.push(Math.abs(B.m) === 1 ? `Now ${say(reply)} is checkmate.` : `Now ${O} can force checkmate in ${Math.abs(B.m)} moves, starting with ${say(reply)}.`); }
  else if (reply?.captured && hang.sq === reply.to && hang.gain - took >= 2) {
    r.tag = 'Hung a piece'; const q = after.get(hang.sq), def = after.attackers(hang.sq, h.color).length, n = `${my} ${NAME[q.type]} on ${hang.sq}`;
    const old = hang.sq !== h.to && (f => f && hanging(f).sq === hang.sq)(pass(h.before));
    t.push(`${hang.sq === h.to ? `This puts ${n}, where ${O} can take it` : old ? `This ignores the attack on ${n}. ${up(O)} can take it` : `This leaves ${n} open to capture`} with ${by(reply)}.`);
    t.push(!def ? 'Nothing protects it.' : VAL[reply.piece] < VAL[q.type] ? `It is protected, but losing a ${NAME[q.type]} for a ${NAME[reply.piece]} is a bad trade.` : 'It is attacked more times than it is protected.');
  } else if (fk && (lost >= 1 || big)) {
    r.tag = 'Allowed a tactic'; const c = new Chess(reply.after);
    t.push(`${up(O)} can play ${say(reply)}, attacking ${fk.map(q => `${my} ${at(c, q)}`).join(' and ')} at the same time.${fk.some(q => c.get(q).type === 'k') ? '' : ` ${up(S)} can't save both.`}`);
  } else if (free) { r.tag = 'Missed a tactic'; same = true; const net = VAL[bm.captured] - see(new Chess(bm.after), bm.to); t.push(`${up(S)} could take the ${NAME[bm.captured]} on ${bm.to} with ${by(bm)}${net >= VAL[bm.captured] ? ', and nothing could take back' : ' and win material'}.`); }
  else if (lost >= 1) { r.tag = 'Allowed a tactic'; const p = purpose(h.after, reply, h, x.phase); t.push(`${up(O)} can answer with ${say(reply)}${p ? `, which ${p}` : ''}${/for free|wins material/.test(p) ? '' : `. The line wins ${big && lost < 3 ? 'material' : amount(lost)}`}.`); }
  else if (could >= 1) { r.tag = 'Missed a tactic'; same = true; const p = purpose(h.before, bm, x.prev, x.phase); t.push(`${up(S)} missed ${say(bm)}${p ? `, which ${p}` : ''}${/for free|wins material/.test(p) ? '' : `. The line wins ${big && could < 3 ? 'material' : amount(could)}`}.`); }
  else { r.tag = 'Positional'; const p = reply && purpose(h.after, reply, h, x.phase), calm = /for free|wins material/.test(p) ? '' : 'No material is lost, but '; t.push(reply ? x.after >= 55 ? up(`${calm}it gives away part of ${my} advantage. ${up(O)} can answer with ${say(reply)}${p ? `, which ${p}` : ''}.`) : up(`${calm}${O} ${O === 'you' ? 'get' : 'gets'} the easier game after ${say(reply)}${p ? `, which ${p}` : ''}.`) : 'This makes the position harder to play.'); }
  if (!same) t.push(better());
  const a = standing(x.before), b = standing(x.after); if (a !== b) t.push(`${up(my)} position goes from ${a} to ${b}.`);
  return { ...r, note: t.filter(Boolean).join(' ') };
}

// Why the engine's first choice is best in a single position. lines: engine lines; pct(line): winning chances in % for the side to move.
export function whyBest(fen, lines, pct, prev) {
  const c = new Chess(fen), us = c.turn(), S = SIDE[us], O = SIDE[other(us)], s = us === 'w' ? 1 : -1, [a, b] = lines, t = [];
  const big = c.board().flat().filter(p => p && !'pk'.includes(p.type)).length, phase = big <= 5 ? 'endgame' : 'middlegame', first = l => play(fen, l.pv, 1)[0], m = first(a), mate = l => l.m != null ? l.m * s : 0;
  const does = purpose(fen, m, prev, phase), only = c.moves().length === 1, it = does ? `It ${does}.` : '', n = Math.abs(a.m), moves = k => `${k} move${k === 1 ? '' : 's'}`;
  if (only) t.push(`${up(say(m))} is the only legal move.`);
  if (mate(a) > 0) {
    if (n === 1) return `${up(say(m))} is checkmate.`;
    t.push(`${it ? it + ' ' : ''}${S} can now force checkmate in ${moves(n)}, whatever ${O} plays.`);
    if (b) t.push(mate(b) > 0 ? Math.abs(b.m) > n ? `${up(say(first(b)))} also wins, but takes ${moves(Math.abs(b.m))}.` : `${up(say(first(b)))} mates just as fast.` : `${up(say(first(b)))} would not force checkmate.`);
    return t.join(' ');
  }
  if (mate(a) < 0) {
    if (!only) t.push(`${O} can force checkmate whatever ${S} plays, so the best move is the one that lasts longest.`); else t.push(`${O} can force checkmate.`);
    if (it) t.push(it); t.push(`After ${say(m)}, ${O} needs ${moves(n)} to give mate.`);
    const worse = lines.slice(1).filter(l => mate(l) < 0 && Math.abs(l.m) < n).map(l => `${say(first(l))}, in ${moves(Math.abs(l.m))}`);
    if (worse.length) t.push(`It comes sooner after ${worse.join(' or ')}.`); return t.join(' ');
  }
  if (it) t.push(it);
  const gain = lineGain(fen, a.pv), now = pct(a), r = play(fen, a.pv, 2)[1];
  if (gain >= 1 && !/for free|wins material|promotes/.test(does)) t.push(`If both sides play well, the line wins ${amount(gain)}.`);
  if (r) { const p = purpose(r.before, r, m, phase); if (p) t.push(`${O}'s best answer is ${say(r)}, which ${p}.`); }
  if (b) {
    const x = first(b), gap = now - pct(b), y = play(fen, b.pv, 2)[1], p = y && purpose(y.before, y, x, phase);
    if (mate(b) < 0) t.push(`${up(say(x))} would allow a forced checkmate.`);
    else if (gap >= 10) t.push(`The next best, ${say(x)}, is much weaker${p ? `: ${O} can answer with ${say(y)}, which ${p}` : ''}.`);
    else if (gap < 3) t.push(`${up(say(x))} is almost as good.`);
  }
  t.push(`After ${say(m)}, ${S} is ${standing(now)}.`); return t.join(' ');
}

// How a finished game ended: `s` for lists, `t` as a sentence, `calm` when the board itself doesn't show it. Null for unfinished games.
export function ending(g, moves) {
  if (!moves.length || !/^(1-0|0-1|1\/2-1\/2)$/.test(g.result)) return null;
  const end = new Chess(moves.at(-1).after), tag = k => (g.pgn.match(new RegExp(`\\[${k} "([^"]*)"`)) || [])[1] || '', T = tag('Termination').toLowerCase(), lichess = /lichess\.org/i.test(tag('Site'));
  const on = (s, t) => ({ s, t, calm: false }), off = (s, t) => ({ s, t, calm: true });
  if (g.result === '1/2-1/2') {
    const spot = f => f.split(' ').slice(0, 4).join(' '), last = spot(end.fen()), seen = [moves[0].before, ...moves.map(m => m.after)].filter(f => spot(f) === last).length;
    if (end.isStalemate()) return on('by stalemate', 'The side to move had no legal move and was not in check.');
    if (/timeout|time forfeit/.test(T)) return off('time ran out', 'One player ran out of time, but the other did not have enough pieces left to give checkmate, so it is a draw.');
    if (/agreement/.test(T)) return off('by agreement', 'Both players agreed to a draw.');
    if (/insufficient/.test(T) || end.isInsufficientMaterial()) return off('not enough pieces', 'Neither side had enough pieces left to give checkmate.');
    if (/repetition/.test(T) || seen >= 3) return off('by repetition', 'The same position came up three times.');
    if (/50|fifty/.test(T) || +end.fen().split(' ')[4] >= 100) return off('by the 50-move rule', 'There were 50 moves in a row without a capture or a PAWN move.');
    return off('', lichess && T === 'normal' ? 'The players most likely agreed to a draw. The game file does not say it exactly.' : 'The game file does not say why it was a draw.');
  }
  const loser = g.result === '1-0' ? 'b' : 'w', you = loser === g.you, L = you ? 'You' : (loser === 'w' ? g.white : g.black) || 'Your opponent', o = you ? 'you' : 'opponent';
  if (end.isCheckmate()) return on('by checkmate', `${L} got checkmated.`);
  if (/resign/.test(T)) return off(`${o} resigned`, `${L} resigned, which means giving up the game.`);
  if (/on time|time forfeit|timeout/.test(T)) return off(`${o} ran out of time`, `${L} ran out of time.`);
  if (/abandon/.test(T)) return off(`${o} left the game`, `${L} left the game or lost connection and did not come back in time.`);
  if (/rules infraction/.test(T)) return off('rules broken', `${L} lost for breaking the site's rules.`);
  if (lichess && T === 'normal') return off(`${o} resigned`, `${L} most likely resigned. There was no checkmate, and the clock did not run out.`);
  return off('', 'There was no checkmate, and the game file does not say why it ended.');
}
// Who was ahead on the board when such a game stopped. w is White's winning chance, 0 to 100.
export function atEnd(g, w) {
  const s = g.you === 'w' ? w : 100 - w, k = standing(Math.max(s, 100 - s)), them = (g.you === 'w' ? g.black : g.white) || 'your opponent';
  return `On the board, ${k === 'about equal' ? 'the position was about equal' : s > 50 ? `you were ${k}` : `${them} was ${k}`} at that point.`;
}
