// Art for the Training Track closet items (TRACK_ITEMS in content.js), registered into avatar.js.
// Same construction as the base closet: shapes drawn once thick in ink, then filled on top;
// flat bright fills, small white shines. Each one is about practice, not winning: worn-in tape,
// level-up chevrons, a focus band, a gold practice star.
import { EXTRA_ART, shade, INK } from './avatar.js';

const blob = (shapes, fill, sw = 10) =>
  `<g fill="${INK}" stroke="${INK}" stroke-width="${sw}" stroke-linejoin="round">${shapes}</g><g fill="${fill}">${shapes}</g>`;
const line = (d, color, w, extra = '') =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const glint = (x, y, s, fill = '#fff') =>
  `<path d="M${x},${y - s} Q${x},${y} ${x + s},${y} Q${x},${y} ${x},${y + s} Q${x},${y} ${x - s},${y} Q${x},${y} ${x},${y - s}Z" fill="${fill}"/>`;
function star(cx, cy, r, fill, sw = 3) {
  const p = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.48 : r;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    p.push(`${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`);
  }
  return `<polygon points="${p.join(' ')}" fill="${fill}" stroke="${INK}" stroke-width="${sw}" stroke-linejoin="round"/>`;
}

// ---- Practice Kicks: sneakers with a tape cross and two scuffs. Every scuff is a session.
const SHOE = '<path d="M62,276 Q60,258 76,254 L94,254 Q102,256 102,266 L102,276 Q102,282 96,282 L68,282 Q62,282 62,276 Z"/>';
EXTRA_ART.shoes.practicekicks = c => blob(SHOE, c, 9)
  + `<path d="M62,272 L102,272 L102,277 Q102,282 96,282 L68,282 Q62,282 62,277 Z" fill="#5EE0B0" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>`
  + `<g transform="rotate(-14 76 263)"><rect x="66" y="260" width="20" height="6" rx="2" fill="#F4F1EA" stroke="${INK}" stroke-width="2.5"/></g>`
  + `<g transform="rotate(16 76 263)"><rect x="66" y="260" width="20" height="6" rx="2" fill="#F4F1EA" stroke="${INK}" stroke-width="2.5"/></g>`
  + line('M92,258 L98,258 M92,264 L98,264', '#fff', 3)
  + line('M88,276 l3,-2 M95,276 l3,-2', shade(c, -0.35), 2);

// ---- Focus Band: a grape headband with a gold up-arrow badge.
EXTRA_ART.head.focusband = () => ({
  front: blob('<path d="M44,90 Q100,68 156,90 L157,106 Q100,84 43,106 Z"/>', '#9B6BFF', 8)
    + line('M50,97 Q100,77 150,97', '#C9B3FF', 3)
    + blob('<circle cx="100" cy="84" r="11"/>', '#FFD23F', 6)
    + line('M100,90 L100,78 M94,83 L100,77 L106,83', INK, 3.5),
});

// ---- Training Hoodie: the player's colour, three level-up chevrons on the chest.
const TORSO = '<rect x="68" y="156" width="64" height="72" rx="24"/>';
EXTRA_ART.outfit.traininghoodie = c => ({
  under: blob('<path d="M64,172 Q62,150 84,150 L116,150 Q138,150 136,172 Z"/>', shade(c, -0.15)),
  torso: blob(TORSO, c)
    + line('M86,206 L100,194 L114,206', '#fff', 6) + line('M86,194 L100,182 L114,194', '#FFD23F', 6) + line('M86,182 L100,170 L114,182', '#fff', 6)
    + `<path d="M80,212 L120,212 L124,226 L76,226 Z" fill="${shade(c, -0.12)}" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>`,
  sleeve: c, long: true, cuff: shade(c, -0.15),
});

// ---- Practice Star: a gold star sticker on the cheek.
EXTRA_ART.face.practicestar = () => star(140, 142, 11, '#FFD23F', 3) + glint(146, 132, 4) + glint(131, 151, 3, '#FFE89A');
