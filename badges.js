// Flat, tinted badges for the move ratings: a pale circle with a rounded symbol in the same colour.
const ln=(d,w=6)=>`<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`,dot=(x,y=45)=>`<circle cx="${x}" cy="${y}" r="3.6" fill="currentColor"/>`;
const bang=x=>ln(`M${x} 19V34`)+dot(x),ask=x=>ln(`M${x-7} 24.500C${x-7} 16.500 ${x+7} 16.500 ${x+7} 24.500C${x+7} 30 ${x} 30 ${x} 35.500`,5.6)+dot(x);
const two=g=>[-6.8,13.2].map(x=>`<g transform="translate(${x} 3.8) scale(.88)">${g}</g>`).join('');
const star='M'+Array.from({length:10},(_,i)=>{const r=i%2?7:15,a=-Math.PI/2+i*Math.PI/5;return(32+r*Math.cos(a)).toFixed(1)+' '+(33+r*Math.sin(a)).toFixed(1)}).join('L')+'Z';
const ART = {
mate: ['#AF52DE', ln('M28 18L24 46M40 18L36 46M19 26.500H46M18 37.500H45', 5)],
stalemate: ['#8E8E93', ln('M18.500 22L23.500 18V31M42 17.500L22.500 46.500', 4.6) + ln('M36.500 37.500C37 32.500 45.500 32.500 45.500 37.500 45.500 41 40 42.500 36.500 47H46', 4.6)],
winner: ['#FFB800', '<path d="M17 24L25 31 32 19 39 31 47 24 44 41H20Z" fill="currentColor" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>' + ln('M21 47H43', 4)],
brilliant:['#00B8B0', bang(25)+bang(39)],
great:['#0A84FF', bang(32)],
best:['#34C759', `<path d="${star}" fill="currentColor" stroke="currentColor" stroke-width="3.500" stroke-linejoin="round"/>`],
excellent:['#34C759', '<rect x="16" y="29" width="7.500" height="18" rx="3" fill="currentColor"/><path d="M27 30.500C31 27.500 32.500 23 32.500 19 32.500 16 38 16 38.500 20.500 38.800 23.500 37.500 26 36.800 28H44.500C48.500 28 49 32 47.500 33.500 49 35.500 48.200 38.300 46.500 39 47.300 41.500 46 43.500 44.300 44 44 46 42.500 47 40.500 47H32.500C30 47 28.500 46 27 45Z" fill="currentColor" stroke="currentColor" stroke-width="1.500" stroke-linejoin="round"/>'],
good:['#34C759', ln('M20 33.500L28.500 42 44.500 23.500',6.5)],
book:['#A2845E', '<path d="M30.300 23C26.500 19.800 21.500 19.300 17.500 20.300V42.500C21.500 41.500 26.500 42 30.300 45ZM33.700 23C37.500 19.800 42.500 19.300 46.500 20.300V42.500C42.500 41.500 37.500 42 33.700 45Z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'],
forced: ['#8E8E93', ln('M19 32H44M34 21.500L44.500 32 34 42.500')],
inaccuracy:['#FFB800', '<g transform="translate(-8 3.2) scale(.9)">'+ask(32)+'</g><g transform="translate(11 3.2) scale(.9)">'+bang(35)+'</g>'],
tricky:['#7D5FFF', '<g transform="translate(-10 3.2) scale(.9)">'+bang(33)+'</g><g transform="translate(9.500 3.2) scale(.9)">'+ask(33)+'</g>'],
mistake:['#FF9500', ask(32)],
miss:['#FF3B30', ln('M23 23L41 41M41 23L23 41',6.5)],
blunder:['#FF3B30', two(ask(32))]};
const mix = (hex, f) => '#' + [1, 3, 5].map(i => Math.round(f(parseInt(hex.slice(i, i + 2), 16))).toString(16).padStart(2, '0')).join('');
const draw = ([c, g]) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="31" fill="${mix(c, v => 255 - (255 - v) * .2)}"/><g color="${mix(c, v => v * .8)}">${g}</g></svg>`;
export const BADGE = Object.fromEntries(Object.entries(ART).map(([k, v]) => [k, 'data:image/svg+xml,' + encodeURIComponent(draw(v))]));
export const badge = (k, alt = '') => `<img class="ic" src="${BADGE[k]}" alt="${alt}">`;
