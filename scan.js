// Reads a chess position from a picture, on this device. 1: find the 8x8 board by its checkered corners.
// 2: compare every square with the known piece drawings in data/pieces.json. No AI and no server.
const N = 28, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
// img: {width, height, data} with RGBA bytes, as a canvas gives them. g: brightness with running sums, for fast averages.
function bright(img, k = 1) {
  const w = Math.floor(img.width / k), h = Math.floor(img.height / k), sum = new Float64Array((w + 1) * (h + 1)), tint = new Float64Array((w + 1) * (h + 1)), d = img.data;
  for (let y = 0; y < h; y++) {
    let row = 0, hue = 0; const y0 = Math.floor(y * k), y1 = Math.max(y0 + 1, Math.floor((y + 1) * k));
    for (let x = 0; x < w; x++) {
      let t = 0, c = 0, n = 0; const x0 = Math.floor(x * k), x1 = Math.max(x0 + 1, Math.floor((x + 1) * k));
      for (let b = y0; b < y1; b++) for (let a = x0; a < x1; a++) { const i = (b * img.width + a) * 4; t += d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114; c += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); n++; }
      row += t / n; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row; hue += c / n; tint[(y + 1) * (w + 1) + x + 1] = tint[y * (w + 1) + x + 1] + hue;
    }
  }
  const over = sum => (x0, y0, x1, y1) => { const W = w + 1; x0 = clamp(Math.round(x0), 0, w - 1); y0 = clamp(Math.round(y0), 0, h - 1); x1 = clamp(Math.round(x1), x0 + 1, w); y1 = clamp(Math.round(y1), y0 + 1, h); return (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((x1 - x0) * (y1 - y0)); };
  return { w, h, mean: over(sum), tint: over(tint) }; // tint: how colourful, 0 for grey
}
const mid = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2; };
// The colour of a square, from its four corners: a badge or a coordinate can spoil one or two of them, not all.
const ground = (g, x, y, s, of = g.mean) => { const c = s * .1, o = s * .03; return mid([[x + o, y + o], [x + s - o - c, y + o], [x + o, y + s - o - c], [x + s - o - c, y + s - o - c]].map(([a, b]) => of(a, b, a + c, b + c))); };

export function findBoard(img) {
  const k = Math.max(1, Math.max(img.width, img.height) / 1000), g = bright(img, k), { w, h } = g, hits = [];
  // a corner where four squares meet: opposite quarters match, neighbours differ
  const val = new Float32Array(w * h), D = 4;
  for (let y = D + 1; y < h - D; y++) for (let x = D + 1; x < w - D; x++) {
    const a = g.mean(x - D - 1, y - D - 1, x - 1, y - 1), b = g.mean(x + 1, y - D - 1, x + D + 1, y - 1), c = g.mean(x - D - 1, y + 1, x - 1, y + D + 1), e = g.mean(x + 1, y + 1, x + D + 1, y + D + 1);
    const r = (a + e - b - c) / 2, q = Math.abs(r); if (q > 9 && Math.abs(a - e) < q * .6 && Math.abs(b - c) < q * .6) val[y * w + x] = r;
  }
  for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) {
    const v = Math.abs(val[y * w + x]); if (!v) continue; let top = true, sx = 0, sy = 0, sw = 0;
    for (let b = -3; b <= 3 && top; b++) for (let a = -3; a <= 3; a++) { const u = Math.abs(val[(y + b) * w + x + a]); if (u > v || u === v && (b < 0 || !b && a < 0)) { top = false; break; } if (u > v * .9) { sx += (x + a) * u; sy += (y + b) * u; sw += u; } }
    if (top) hits.push({ x: sx / sw, y: sy / sw, v, s: Math.sign(val[y * w + x]) });
  }
  hits.sort((a, b) => b.v - a.v); hits.length = Math.min(hits.length, 900);
  const cell = 8, grid = new Map(), key = (x, y) => (x >> 3) * 4096 + (y >> 3);
  for (const p of hits) { const q = key(p.x, p.y); grid.has(q) ? grid.get(q).push(p) : grid.set(q, [p]); }
  const near = (x, y, s, tol) => { let best = null, bd = tol; for (let a = -cell; a <= cell; a += cell) for (let b = -cell; b <= cell; b += cell) for (const p of grid.get(key(x + a, y + b)) || []) { const d = Math.max(Math.abs(p.x - x), Math.abs(p.y - y)); if (p.s === s && d <= bd) { bd = d; best = p; } } return best; };
  const big = Math.min(w, h) / 7.5, votes = new Float32Array(Math.ceil(big) + 3);
  for (const p of hits) for (const q of hits) { const dx = q.x - p.x; if (dx > 13 && dx < big && Math.abs(p.y - q.y) < 1.6 && p.s !== q.s) votes[Math.round(dx)]++; }
  const sizes = [...votes].map((v, i) => [v + .7 * ((votes[i - 1] || 0) + (votes[i + 1] || 0)), i]).filter(x => x[0] > 5).sort((a, b) => b[0] - a[0]).slice(0, 10).map(x => x[1]);
  let best = null;
  for (const s0 of sizes) for (const p of hits) {
    const m = []; for (let j = 0; j < 7 && (j < 4 || m.length > 7); j++) for (let i = 0; i < 7; i++) { const q = near(p.x + i * s0, p.y + j * s0, (i + j) % 2 ? -p.s : p.s, 1.5 + s0 * .035); if (q) m.push([i, j, q]); }
    if (m.length < 18 || best && m.length < best.n - 6) continue;
    // straighten: the size and start that fit all the corners found
    const mi = m.reduce((t, c) => t + c[0], 0) / m.length, mj = m.reduce((t, c) => t + c[1], 0) / m.length, mx = m.reduce((t, c) => t + c[2].x, 0) / m.length, my = m.reduce((t, c) => t + c[2].y, 0) / m.length;
    let a = 0, b = 0; for (const [i, j, q] of m) { a += (i - mi) * (q.x - mx) + (j - mj) * (q.y - my); b += (i - mi) ** 2 + (j - mj) ** 2; }
    const s = a / b, x = mx - mi * s - s, y = my - mj * s - s; if (!(s > 12) || x < -s * .2 || y < -s * .2 || x + 8 * s > w + s * .2 || y + 8 * s > h + s * .2) continue;
    // the outer squares must alternate too
    const c = [[], []]; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) c[(i + j) % 2].push(ground(g, x + i * s, y + j * s, s));
    const l = mid(c[0]), d = mid(c[1]), cut = (l + d) / 2; if (l - d < 8) continue;
    const fit = c[0].filter(v => v > cut).length + c[1].filter(v => v < cut).length, score = m.length + fit + 4 * Math.log2(s); // two boards in one picture: the bigger one
    if (!best || score > best.score) best = { score, n: m.length, fit, x: x * k, y: y * k, s: s * k };
  }
  return best && best.fit >= 50 ? best : null;
}

/* Pieces. Every drawing is kept as 28x28 numbers: how solid each point is, and how bright. */
export const ORDER = ['wk', 'wq', 'wr', 'wb', 'wn', 'wp', 'bk', 'bq', 'br', 'bb', 'bn', 'bp'];
export function unpack(json) { // {set: base64}, one byte a point: solidity in the high half, brightness in the low half
  return Object.entries(json).map(([name, b64]) => { const s = atob(b64), m = N * N; return { name, men: ORDER.map((k, t) => { const a = new Float32Array(m), l = new Float32Array(m); for (let i = 0; i < m; i++) { const c = s.charCodeAt(t * m + i); a[i] = (c >> 4) / 15; l[i] = (c & 15) * 17; } return { k, a, l }; }) }; });
}
const edge = (x, y) => (x < 7 && y < 7) || (x > 20 && y < 7) || (x > 20 && y > 21); // where badges and coordinates sit
export function square(g, x, y, s, of = g.mean) { const v = new Float32Array(N * N), c = s / N; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) v[j * N + i] = of(x + i * c, y + j * c, x + (i + 1) * c, y + (j + 1) * c); return v; }
function gap(v, bg, man, sure) { // how far the square is from this piece standing on this colour, trying small shifts
  let best = 1e9;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    let e = 0, n = 0;
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const w = sure[y * N + x], i = (y + dy) * N + x + dx, a = man ? man.a[i] : 0, t = man ? a * man.l[i] + (1 - a) * bg : bg; e += w * Math.min(70, Math.abs(v[y * N + x] - t)); n += w; }
    if (e / n < best) best = e / n; if (!man) break;
  }
  return best;
}
const KNOWN = 9; // pieces of a familiar style differ less than this from their drawing
// sets: from unpack(). Gives rows from the top of the picture: piece codes like 'wk' or null, and how sure each one is.
export function readBoard(img, sets, box = findBoard(img)) {
  if (!box) return null; const k = Math.max(1, box.s / 56), g = bright(img, k), s = box.s / k, sq = [];
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const x = box.x / k + i * s, y = box.y / k + j * s, v = square(g, x, y, s), bg = ground(g, x, y, s);
    // pieces are black, white or grey, so points more colourful than the square itself are arrows and badges: they count for little
    const c = square(g, x, y, s, g.tint), c0 = ground(g, x, y, s, g.tint), w = c.map((t, n) => (edge(n % N, n / N | 0) ? .25 : 1) * (t > c0 + 22 ? .12 : 1));
    sq.push({ v, bg, w, hue: c0, none: gap(v, bg, null, w) }); }
  const fits = sets.map(set => set.men.map(m => sq.map(q => gap(q.v, q.bg, m, q.w))));
  const judge = (n, loose) => { // loose: for a style not seen before, anything clearly drawn on a square is a piece
    let total = 0; const cells = sq.map((q, c) => {
      const r = fits[n].map((f, t) => [f[c], ORDER[t]]).sort((a, b) => a[0] - b[0]), piece = r[0][0] < q.none * .9 || loose && q.none > 3.2 && r[0][0] < q.none * 1.9, best = piece ? r[0][0] : q.none, next = piece ? Math.min(r[1][0], Math.max(q.none, best)) : r[0][0];
      total += best; return { k: piece ? r[0][1] : null, err: best, sure: (next - best) / (next + 1) };
    });
    return { total, n, cells };
  };
  let out = sets.map((_, n) => judge(n)).sort((a, b) => a.total - b.total)[0]; // one drawing style for the whole board
  const men = out.cells.filter(c => c.k), known = men.length > 0 && mid(men.map(c => c.err)) < KNOWN;
  if (!known) out = sets.map((_, n) => judge(n, true)).sort((a, b) => a.total - b.total)[0];
  out.known = known; out.set = sets[out.n].name; out.typical = men.length ? mid(men.map(c => c.err)) : 0;
  return { ...out, box, bg: sq.map(q => [q.bg, q.hue]) };
}

/* From squares to a position. P: 64 codes from the top left of the picture. flip: Black sits at the bottom. */
export function seat(P) { // who sits at the bottom: each side's pawns (or else pieces) stay nearer its own edge
  for (const t of ['p', '']) { const row = c => { const r = P.flatMap((k, i) => k && k[0] === c && k.endsWith(t) ? [i >> 3] : []); return r.length ? r.reduce((a, b) => a + b) / r.length : null; }, w = row('w'), b = row('b'); if (w != null && b != null && w !== b) return w < b; }
  return false;
}
export function mover(P, bg, flip) { // the last move is shown by two coloured squares; the side that did not make it is to move
  const c = [[], []]; bg.forEach((v, i) => c[(i + (i >> 3)) % 2].push(v)); const m = c.map(a => [mid(a.map(v => v[0])), mid(a.map(v => v[1]))]);
  const ink = bg.map((v, i) => { const t = m[(i + (i >> 3)) % 2]; return Math.abs(v[0] - t[0]) + Math.abs(v[1] - t[1]); });
  const could = (a, b) => { // can the piece on b have come from a?
    const [side, t] = P[b], x = b % 8 - a % 8, y = (b >> 3) - (a >> 3), X = Math.abs(x), Y = Math.abs(y), up = (side === 'w') !== flip ? -1 : 1;
    if (t === 'n') return X * Y === 2; if (t === 'k') return Math.max(X, Y) === 1 || X === 2 && !Y; if (t === 'p') return y * up === 1 && X < 2 || y * up === 2 && !X;
    if (X && Y && X !== Y || t === 'r' && X && Y || t === 'b' && !(X && Y)) return false;
    for (let n = 1; n < Math.max(X, Y); n++) if (P[a + Math.sign(x) * n + Math.sign(y) * n * 8]) return false; return true;
  };
  let best = 0, who = null; for (let a = 0; a < 64; a++) if (!P[a] && ink[a] >= 20) for (let b = 0; b < 64; b++) if (P[b] && ink[b] >= 8 && could(a, b) && Math.min(ink[a], ink[b]) > best) { best = Math.min(ink[a], ink[b]); who = P[b][0]; }
  return { turn: who ? (who === 'w' ? 'b' : 'w') : flip ? 'b' : 'w', seen: !!who };
}
export function toFen(P, flip, turn, castle = true) {
  const q = flip ? [...P].reverse() : P, at = s => q['abcdefgh'.indexOf(s[0]) + (8 - s[1]) * 8], rows = [];
  for (let j = 0; j < 8; j++) rows.push(q.slice(j * 8, j * 8 + 8).map(k => !k ? '1' : k[0] === 'w' ? k[1].toUpperCase() : k[1]).join('').replace(/1+/g, r => r.length));
  const rights = castle ? [['K', 'e1', 'h1', 'w'], ['Q', 'e1', 'a1', 'w'], ['k', 'e8', 'h8', 'b'], ['q', 'e8', 'a8', 'b']].filter(([, k, r, c]) => at(k) === c + 'k' && at(r) === c + 'r').map(x => x[0]).join('') : '';
  return `${rows.join('/')} ${turn} ${rights || '-'} - 0 1`;
}
export function problem(P) { // what makes this board impossible, in plain words
  const n = k => P.filter(x => x === k).length, side = c => P.filter(x => x?.[0] === c).length;
  for (const [c, name] of [['w', 'white'], ['b', 'black']]) { if (n(c + 'k') !== 1) return n(c + 'k') ? `There are ${n(c + 'k')} ${name} kings. Keep only one.` : `The ${name} king is missing.`; if (n(c + 'p') > 8) return `There are more than 8 ${name} pawns.`; if (side(c) > 16) return `There are more than 16 ${name} pieces.`; }
  return P.some((k, i) => k?.[1] === 'p' && (i < 8 || i > 55)) ? 'A pawn cannot stand on the first or last row.' : '';
}
