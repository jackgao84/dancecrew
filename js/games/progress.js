// Personal progress for one player in one game: best, last 7 rounds, "Most improved".
// Never compares players.
import { esc, icon } from '../ui.js';

/**
 * Tiny bar chart of the last 7 rounds (oldest → newest). The newest bar is highlighted.
 * v3: `marks` (booleans, aligned with `scores`) put a little star over each round that set a new
 * personal best when it was played — practice made visible.
 */
export function sparkline(scores, { best = 0, label = 'Your last rounds', marks = [] } = {}) {
  const s = scores.slice(-7);
  const m = marks.slice(-s.length || 0);
  const max = Math.max(1, best, ...s);
  const off = 8; // room above the bars for the best-jump stars
  const slots = Array.from({ length: 7 }, (_, i) => s[i - (7 - s.length)]);
  const flags = Array.from({ length: 7 }, (_, i) => !!m[i - (7 - s.length)]);
  const bars = slots.map((v, i) => {
    if (v == null) return `<rect x="${i * 16 + 2}" y="${34 + off}" width="12" height="4" rx="2" class="sp-empty"/>`;
    const h = Math.max(4, Math.round((v / max) * 34));
    const last = i === 6;
    return `<rect x="${i * 16 + 2}" y="${38 + off - h}" width="12" height="${h}" rx="3" class="${last ? 'sp-last' : v === best ? 'sp-best' : 'sp-bar'}"/>`
      + (flags[i] ? `<polygon class="sp-pb" points="${star(i * 16 + 8, 38 + off - h - 5, 5)}"/>` : '');
  }).join('');
  const jumps = flags.filter(Boolean).length;
  return `<svg class="sparkline" viewBox="0 0 114 ${40 + off}" role="img" aria-label="${esc(label)}: ${s.join(', ') || 'no rounds yet'}${jumps ? ` (${jumps} new best${jumps === 1 ? '' : 's'} marked with a star)` : ''}">${bars}</svg>`;
}

function star(cx, cy, r) {
  const p = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    p.push(`${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`);
  }
  return p.join(' ');
}

export function improvedBadge(count) {
  return count ? `<span class="tag improved">${icon('sparkle')} Most improved${count > 1 ? ' ×' + count : ''}</span>` : '';
}
