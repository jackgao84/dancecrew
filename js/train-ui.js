// Small shared pieces for Training Tracks: kinds, the progress bar, the skill meter, the step strip
// and the grown-up rating picker. The bar only ever shows practice sessions — never a result.
import * as R from './rules.js';
import * as Sound from './sound.js';
import { esc, icon, modal } from './ui.js';
import { requirePin } from './screens/pin.js';

export const KIND = {
  dance: { label: 'Dance', icon: 'note', color: 'grape' },
  sport: { label: 'Sport', icon: 'ball', color: 'orange' },
  life: { label: 'Life skill', icon: 'hand', color: 'sky' },
  school: { label: 'School', icon: 'book', color: 'mint' },
  other: { label: 'Something else', icon: 'sparkle', color: 'pink' },
};
export const kindOf = k => KIND[k] || KIND.other;

/** Skill ideas for the Goal step: things a body or brain can learn (never a result). */
export const IDEAS = ['Land a spin', 'Shoot a hoop', 'Do my own belt', 'Spell my word list', 'Teach a grown-up a dance move', 'Tie my laces'];

/** A grown-up's rating of the skill, as words on a 5-step meter (dots: stars are the reward currency). */
export const SKILL_WORDS = ['Just starting', 'Getting there', 'Sometimes', 'Most times', 'Got it!'];
export function skillMeter(rating, label = 'Skill') {
  if (!rating) return '';
  const r = Math.max(1, Math.min(5, rating));
  return `<span class="skill-meter" role="img" aria-label="${esc(label)}: ${esc(SKILL_WORDS[r - 1])}">
    <span class="sm-dots">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= r ? 'on' : ''}"></i>`).join('')}</span><b>${esc(SKILL_WORDS[r - 1])}</b></span>`;
}

/** Progress bar: confirmed practice, plus a lighter "waiting for a grown-up" segment. */
export function trackMeter(t, cls = '') {
  const p = R.trackProgress(t);
  return `<div class="track-meter ${cls}" role="img" aria-label="${p.confirmed} of ${p.target} practice sessions${p.pending ? `, ${p.pending} waiting for a grown-up` : ''}">
    <i class="tm-done" style="--p:${p.frac}"></i><i class="tm-wait" style="--s:${p.frac};--p:${p.pendingFrac}"></i></div>`;
}
export function trackCount(t) {
  const p = R.trackProgress(t);
  return `<p class="track-count"><b>${p.confirmed}</b> of ${p.target} practice sessions${p.extra ? ` <span class="tag mint">+${p.extra} extra!</span>` : ''}
    ${p.pending ? `<span class="tag wait">${icon('clock')} ${p.pending} waiting for a grown-up</span>` : ''}</p>`;
}

/** Goal · Plan · Do · Check — the four steps from the brief, with the current one lit. */
export function stepStrip(current) {
  const steps = [['goal', 'Goal'], ['plan', 'Plan'], ['do', 'Do'], ['check', 'Check']];
  const at = current === 'end' ? steps.length : steps.findIndex(s => s[0] === current);
  return `<ol class="step-strip" aria-label="Training steps">${steps.map(([id, label], i) =>
    `<li class="${i < at ? 'done' : i === at ? 'now' : ''}">${i < at ? icon('check') : `<span>${i + 1}</span>`}<b>${label}</b></li>`).join('')}</ol>`;
}

export const fmtDay = (day, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(day + 'T12:00:00').toLocaleDateString('en', opts);
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * A grown-up rates the skill 1–5 (behind the PIN, without opening parent mode).
 * Resolves with 1–5, or null if cancelled.
 */
export async function askRating({ title = 'How well can they do it now?', who = '' } = {}) {
  if (!(await requirePin({ fresh: true, once: true }))) return null;
  return ratePicker({ title, who });
}

/** The 1–5 picker alone. No PIN of its own: only for screens already behind it (parent mode, the card editor). */
export function ratePicker({ title, who = '' }) {
  return new Promise(resolve => {
    const m = modal(`<h2>${esc(title)}</h2>${who ? `<p class="muted">${esc(who)}</p>` : ''}
      <div class="rate-grid">${SKILL_WORDS.map((w, i) => `<button class="rate-btn" data-r="${i + 1}">${skillMeter(i + 1, 'Rating')}</button>`).join('')}</div>
      <div class="row"><button class="btn white" data-a="cancel">Not now</button></div>`, { onClose: () => resolve(null) });
    m.el.addEventListener('click', e => {
      const b = e.target.closest('[data-r],[data-a]');
      if (!b) return;
      Sound.tap();
      if (b.dataset.r) { resolve(Number(b.dataset.r)); m.close(); } else m.close();
    });
  });
}
