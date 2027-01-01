// The chessboard: drawing, dragging, tapping, arrows. It knows nothing about reviews.
import { Chess } from './chess.js';
import { PIECES } from './pieces.js';
import { badge } from './badges.js';
export const SRC = Object.fromEntries(Object.entries(PIECES).map(([k, v]) => [k, 'data:image/svg+xml,' + encodeURIComponent(v)]));
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const calm = matchMedia('(prefers-reduced-motion:reduce)');
const TRAIL = 18, LAG = 2.6; // copies behind a fast piece, and how many ms each one lags
const ink = e => e.shiftKey ? 'ink-g' : e.ctrlKey || e.metaKey ? 'ink-r' : e.altKey ? 'ink-b' : 'ink-o';
export class Board {
  constructor(el) {
    this.el = el; this.s = { fen: new Chess().fen() }; this.men = []; this.marks = new Map(); this.sel = null; this.cur = 'e2';
    el.innerHTML = '<div class="sqs"></div><svg class="arrows tint" viewBox="0 0 8 8" aria-hidden="true"></svg><div class="men"></div><svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg><svg class="arrows own" viewBox="0 0 8 8" aria-hidden="true"></svg><div class="badges"></div><div class="promo" hidden></div>';
    [this.sqs, this.tint, this.layer, this.svg, this.own, this.badges, this.promo] = el.children;
    this.sqs.innerHTML = Array.from({ length: 64 }, () => '<i></i>').join('');
    el.addEventListener('pointerdown', e => this.down(e));
    el.addEventListener('pointermove', e => this.move(e));
    el.addEventListener('pointerup', e => this.up(e));
    el.addEventListener('pointercancel', () => { this.drag = null; this.draw(); });
    el.addEventListener('keydown', e => this.key(e));
    // The right button draws your own arrows and marked squares. Moving on, or a left click, clears them.
    // Nothing shows while dragging: the mark appears on the square where the button is released.
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('mousedown', e => { if (e.button !== 2 || this.drag || !this.promo.hidden) return; e.preventDefault(); const from = this.sqOf(e); if (from) this.pen = { from, ink: ink(e) }; });
    addEventListener('mouseup', e => {
      const p = this.pen; if (e.button !== 2 || !p) return; this.pen = null;
      const to = this.sqOf(e), id = p.from + to;
      if (to) this.marks.get(id) === p.ink ? this.marks.delete(id) : this.marks.set(id, p.ink); // the same mark twice removes it
      this.drawMarks();
    });
  }
  xy(sq) { const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1; return this.s.flip ? [7 - f, r] : [f, 7 - r]; }
  at(x, y) { return x < 0 || y < 0 || x > 7 || y > 7 ? null : this.s.flip ? 'hgfedcba'[x] + (y + 1) : 'abcdefgh'[x] + (8 - y); }
  // With edit(square) the board is being set up by hand: any position, and a tap only reports the square. unsure: squares to ring.
  // s: {fen, flip, last:[from,to], badge:{sq,k}, arrows:[{uci,cls}], movable:'w'|'b'|'both'|null, onMove(move)}
  set(s) { if (s.fen !== this.s.fen) { this.marks.clear(); this.pen = null; } this.s = s; this.sel = null; this.drag = null; this.promo.hidden = true; this.chess = new Chess(s.fen, { skipValidation: !!s.edit }); this.draw(); }
  targets(sq) { return this.chess.moves({ square: sq, verbose: true }); }
  can(sq) { const p = this.chess.get(sq); return p && p.color === this.chess.turn() && (this.s.movable === 'both' || this.s.movable === p.color); }
  draw() {
    const s = this.s, last = s.last || [], hints = this.sel ? this.targets(this.sel).map(m => m.to) : [], king = !s.edit && this.chess.inCheck() ? this.chess.findPiece({ type: 'k', color: this.chess.turn() })[0] : null;
    [...this.sqs.children].forEach((c, i) => {
      const x = i % 8, y = i >> 3, sq = this.at(x, y);
      c.className = ((x + y) % 2 ? 'dk' : 'lt') + (last.includes(sq) ? ' last ' + (s.badge?.k || '') : '') + (sq === this.sel ? ' sel' : '') + (hints.includes(sq) ? (this.chess.get(sq) ? ' cap' : ' dot') : '') + (sq === king ? ' chk' : '') + (s.unsure?.includes(sq) ? ' ask' : '') + (sq === this.cur ? ' cur' : '');
      c.dataset.r = x === 0 ? sq[1] : ''; c.dataset.f = y === 7 ? sq[0] : '';
    });
    this.settle();
    const want = this.chess.board().flat().filter(Boolean).map(p => ({ k: p.color + p.type, sq: p.square })), pool = this.men.slice(), next = [];
    const take = (w, f) => { const i = pool.findIndex(m => m.k === w.k && f(m)); if (i < 0) return false; const m = pool.splice(i, 1)[0]; m.from = m.sq; m.sq = w.sq; next.push(m); return true; };
    let rest = want.filter(w => !take(w, m => m.sq === w.sq));
    rest = rest.filter(w => !take(w, () => true));
    for (const w of rest) { const el = new Image(); el.src = SRC[w.k]; el.alt = ''; el.draggable = false; this.layer.append(el); next.push({ ...w, el }); }
    this.men = next;
    const moved = next.filter(m => m.from && m.from !== m.sq), turned = this.flipped !== !!s.flip; this.flipped = !!s.flip;
    const soft = moved.length > 0 && moved.length <= 2 && !turned && !calm.matches; // one move, not a jump
    let hit = 50; // when the capturing piece arrives, in ms
    for (const m of next) {
      const [x, y] = this.xy(m.sq), to = `translate(${x * 100}%,${y * 100}%)`, dropped = m.el.classList.contains('drag');
      if (dropped) hit = 0;
      m.el.classList.remove('drag');
      if (soft && moved.includes(m) && !dropped && 'qrb'.includes(m.k[1])) {
        const [a, b] = this.xy(m.from), far = Math.max(Math.abs(a - x), Math.abs(b - y));
        if (far >= 3) hit = this.glide(m, `translate(${a * 100}%,${b * 100}%)`, to, far) * .45;
      }
      m.el.style.transform = to; m.from = null;
    }
    for (const m of pool) soft ? this.fade(m.el, hit) : m.el.remove();
    if (soft && rest.length === 1) next.at(-1).el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' }); // a capture taken back
    this.svg.innerHTML = (s.arrows || []).map(a => {
      const [x1, y1] = this.xy(a.uci.slice(0, 2)), [x2, y2] = this.xy(a.uci.slice(2, 4)), d = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / d, uy = (y2 - y1) / d;
      const bx = x2 + .5 - ux * .42, by = y2 + .5 - uy * .42, tx = x2 + .5 - ux * .05, ty = y2 + .5 - uy * .05;
      return `<g class="${a.cls}"><line x1="${x1 + .5 + ux * .3}" y1="${y1 + .5 + uy * .3}" x2="${bx}" y2="${by}"/><path d="M${tx} ${ty}L${bx - uy * .24} ${by + ux * .24}L${bx + uy * .24} ${by - ux * .24}Z"/></g>`;
    }).join('');
    this.drawMarks();
    // At the end the kings carry the result: a crown for the winner, # for the loser, ½ on both for stalemate.
    const kings = c => this.chess.findPiece({ type: 'k', color: c })[0], turn = this.chess.turn();
    const marks = s.edit ? [] : this.chess.isCheckmate() ? [{ sq: kings(turn === 'w' ? 'b' : 'w'), k: 'winner' }, { sq: kings(turn), k: 'mate' }]
      : this.chess.isStalemate() ? [...['w', 'b'].map(c => ({ sq: kings(c), k: 'stalemate' })), ...(s.badge && this.chess.get(s.badge.sq)?.type !== 'k' ? [s.badge] : [])] : s.badge ? [s.badge] : [];
    this.badges.innerHTML = marks.map(m => { const [x, y] = this.xy(m.sq); return `<div class="badge" style="left:${Math.min(x * 12.5 + 8.6, 93.4)}%;top:${Math.max(y * 12.5 - 3.2, -1)}%">${badge(m.k)}</div>`; }).join('');
    const cp = this.chess.get(this.cur);
    this.el.setAttribute('aria-label', `Chessboard, ${this.chess.turn() === 'w' ? 'White' : 'Black'} to move. ${this.cur}${cp ? ', ' + (cp.color === 'w' ? 'white ' : 'black ') + NAMES[cp.type] : ', empty'}${s.edit ? '. Setting up the position' : this.chess.isCheckmate() ? '. Checkmate' : this.chess.isStalemate() ? '. Stalemate' : ''}${this.sel ? '. Moving from ' + this.sel : ''}`);
  }
  drawMarks() {
    const all = [...this.marks];
    const mid = sq => this.xy(sq).map(v => v + .5), sq = all.filter(([id]) => id.slice(0, 2) === id.slice(2)), arrows = all.filter(a => !sq.includes(a));
    this.tint.innerHTML = sq.map(([id, c]) => { const [x, y] = this.xy(id.slice(0, 2)); return `<rect class="${c}" x="${x}" y="${y}" width="1" height="1"/>`; }).join('');
    this.own.innerHTML = arrows.map(([id, c]) => {
      const [x1, y1] = mid(id.slice(0, 2)), [x2, y2] = mid(id.slice(2)), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
      const pts = [[x1, y1], ...(w * h === 2 ? [w > h ? [x2, y1] : [x1, y2]] : []), [x2, y2]]; // a knight's arrow bends like its move
      const dir = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
      const [sx, sy] = dir(pts[0], pts[1]), [ux, uy] = dir(pts.at(-2), pts.at(-1)), bx = x2 - ux * .36, by = y2 - uy * .36;
      const line = [[x1 + sx * .3, y1 + sy * .3], ...pts.slice(1, -1), [bx + ux * .02, by + uy * .02]];
      return `<g class="${c}"><polyline points="${line.map(q => q.join()).join(' ')}"/><path d="M${x2} ${y2}L${bx - uy * .26} ${by + ux * .26}L${bx + uy * .26} ${by - ux * .26}Z"/></g>`;
    }).join('');
  }
  // A long queen, rook or bishop move. Faint copies follow the same path a few ms behind, so the
  // smear grows with speed, points along the move and closes up as the piece lands.
  glide(m, from, to, far) {
    const time = { duration: 210 + far * 18, easing: 'cubic-bezier(.45,.05,.2,1)', fill: 'both' }, path = [{ transform: from }, { transform: to }];
    const ghosts = Array.from({ length: TRAIL }, (_, i) => { const g = m.el.cloneNode(); g.className = 'ghost'; g.style.opacity = (.2 * (1 - i / TRAIL)).toFixed(3); this.layer.append(g); return g; });
    m.el.classList.add('fast');
    const runs = [m.el.animate(path, time), ...ghosts.map((g, i) => g.animate(path, { ...time, delay: (i + 1) * LAG }))];
    const end = this.landing = () => { if (this.landing === end) this.landing = null; runs.forEach(r => r.cancel()); ghosts.forEach(g => g.remove()); m.el.classList.remove('fast'); };
    runs.at(-1).onfinish = end;
    return time.duration;
  }
  // A captured piece melts away underneath the piece that took it.
  fade(el, delay) {
    el.classList.add('gone'); (this.fading ||= new Set()).add(el);
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, delay, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'both' }).onfinish = () => { el.remove(); this.fading.delete(el); };
  }
  settle() { this.landing?.(); this.fading?.forEach(el => el.remove()); this.fading?.clear(); }
  sqOf(e) { const r = this.el.getBoundingClientRect(); return this.at(Math.floor((e.clientX - r.left) / r.width * 8), Math.floor((e.clientY - r.top) / r.height * 8)); }
  pick(sq) {
    if (this.sel && sq !== this.sel && this.targets(this.sel).some(m => m.to === sq)) return this.go(this.sel, sq);
    this.sel = sq && sq !== this.sel && this.can(sq) ? sq : null; this.draw();
  }
  down(e) {
    if (!e.button && this.marks.size) { this.marks.clear(); this.drawMarks(); }
    if (!(this.s.movable || this.s.edit) || e.button || !this.promo.hidden) return;
    const sq = this.sqOf(e); if (!sq) return; this.cur = sq; if (this.s.edit) return this.s.edit(sq);
    if (this.can(sq)) { e.preventDefault(); this.el.focus({ preventScroll: true }); this.drag = { sq, was: this.sel === sq, x: e.clientX, y: e.clientY }; this.el.setPointerCapture(e.pointerId); this.sel = sq; this.draw(); }
    else this.pick(sq);
  }
  move(e) {
    const d = this.drag; if (d && e.buttons & 2) { this.drag = null; this.sel = null; return this.draw(); } // right button lets go of the piece
    if (!d || (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5)) return;
    d.on = true; const m = this.men.find(m => m.sq === d.sq), r = this.el.getBoundingClientRect(), z = r.width / 8;
    m.el.classList.add('drag'); m.el.style.transform = `translate(${e.clientX - r.left - z / 2}px,${e.clientY - r.top - z / 2}px)`;
  }
  up(e) {
    const d = this.drag; if (!d) return; this.drag = null;
    if (d.on) { const sq = this.sqOf(e); if (sq && sq !== d.sq && this.targets(d.sq).some(m => m.to === sq)) return this.go(d.sq, sq); this.draw(); }
    else if (d.was) { this.sel = null; this.draw(); }
  }
  key(e) {
    if (!this.promo.hidden) { if (e.key === 'Escape') { this.promo.hidden = true; this.sel = null; this.draw(); } return; }
    if (!this.s.movable && !this.s.edit) return;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (step && e.shiftKey) { const [x, y] = this.xy(this.cur); this.cur = this.at(x + step[0], y + step[1]) || this.cur; this.draw(); }
    else if (e.key === 'Enter' || e.key === ' ') this.s.edit ? this.s.edit(this.cur) : this.pick(this.cur); else return;
    e.preventDefault(); e.stopPropagation();
  }
  go(from, to) {
    const ms = this.targets(from).filter(m => m.to === to); this.sel = null;
    if (ms.length === 1) return this.s.onMove(ms[0]);
    this.draw(); const c = this.chess.turn(); this.promo.hidden = false;
    this.promo.innerHTML = '<p>Promote to</p>' + ['q', 'r', 'b', 'n'].map(t => `<button data-t="${t}" aria-label="${NAMES[t]}"><img alt="" src="${SRC[c + t]}"></button>`).join('');
    this.promo.onpointerdown = e => e.stopPropagation();
    this.promo.onclick = e => { const b = e.target.closest('button'); if (b) { this.promo.hidden = true; this.s.onMove(ms.find(m => m.promotion === b.dataset.t)); } };
    this.promo.querySelector('button').focus();
  }
}
