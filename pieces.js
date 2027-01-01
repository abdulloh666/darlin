// Simple rounded chess pieces, drawn for this app. Each shape is shared by both colours.
// {F}: fill, {S}: outline, {D}: small details, {B}: shade on the foot.
const foot = (x, w) => `<rect x="${x}" y="77" width="${w}" height="13" rx="4.5" fill="{B}"/>`;
const SHAPES = {
  p: '<path d="M41 43H59C59 58 68 65 71 78H29C32 65 41 58 41 43Z"/><circle cx="50" cy="32" r="14"/>' + foot(24, 52),
  r: '<path d="M33 42H67L70 78H30Z"/><path d="M25 18H38V26H44.500V18H55.500V26H62V18H75V36C75 41 71 44 67 44H33C29 44 25 41 25 36Z"/>' + foot(21, 58),
  n: '<path d="M29 78C29 64 45 58 46 47C40 51 35 50 31 55C27 60 18 58 16 51C15 45 23 38 26 31C28 26 32 22 37 20L38 10L49 18C69 20 80 39 77 78Z"/><circle cx="38" cy="33" r="3.600" fill="{D}" stroke="none"/>' + foot(24, 57),
  b: '<path d="M40 60H60L66 78H34Z"/><path d="M50 19C68 31 74 44 67 57C65 61 61 63 57 63H43C39 63 35 61 33 57C26 44 32 31 50 19Z"/><path d="M57 34L50 46" fill="none" stroke="{D}"/><circle cx="50" cy="15" r="6"/>' + foot(24, 52),
  q: '<path d="M17 33L32 50L34 25L45 47L50 20L55 47L66 25L68 50L83 33L74 78H26Z"/><circle cx="16" cy="30" r="6"/><circle cx="33.500" cy="20" r="6"/><circle cx="50" cy="15" r="6"/><circle cx="66.500" cy="20" r="6"/><circle cx="84" cy="30" r="6"/>' + foot(22, 56),
  k: '<path d="M45.500 8H54.500V15H62V23.500H54.500V34H45.500V23.500H38V15H45.500Z"/><path d="M28 78L20 62C10 48 18 33 33 33C42 33 48 38 50 46C52 38 58 33 67 33C82 33 90 48 80 62L72 78Z"/><path d="M50 34C61 42 61 55 50 67C39 55 39 42 50 34Z"/>' + foot(22, 56),
};
const TONE = {
  w: { F: '#ffffff', S: '#4d4a47', D: '#4d4a47', B: '#e6e4e1' },
  b: { F: '#2f2d2c', S: '#0b0b0a', D: '#ebe8e4', B: '#201f1e' },
};
export const PIECES = {};
for (const [c, t] of Object.entries(TONE)) for (const [p, s] of Object.entries(SHAPES))
  PIECES[c + p] = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g fill="${t.F}" stroke="${t.S}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">${s.replace(/\{(\w)\}/g, (_, k) => t[k])}</g></svg>`;
