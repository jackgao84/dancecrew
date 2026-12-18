import * as State from '../state.js';
import * as R from '../rules.js';
import { content } from '../data.js';
import { sceneSVG } from '../scenes.js';
import { el, esc, icon, actions, go } from '../ui.js';

export default function story(root) {
  const s = State.get();
  const pot = State.pot();
  const isOpen = n => R.chapterOpen(s, n, content.story);
  const screen = el(`<main class="screen story">
    <header class="topbar">
      <button class="icon-btn" data-act="home" aria-label="Home">${icon('home')}</button>
      <div class="title"><h1>Road to the Big Showcase</h1><div class="sub">Season 1 · the whole crew's XP unlocks each chapter</div></div>
      <button class="btn small sky" data-act="studio">${icon('pencil')} Story Studio</button>
    </header>
    <div class="chapters">${content.story.map((ch, i) => {
      const n = i + 1;
      const open = isOpen(n);
      const seen = s.storySeen.includes(n);
      const need = (R.CHAPTER_POT[i] ?? 0) - pot;
      const tracksLeft = R.tracksNeeded(ch) - R.tracksFinished(s);
      const lockText = ch.unlock === 'track'
        ? (tracksLeft > 1 ? `Finish ${tracksLeft} more Training Tracks to unlock` : R.tracksFinished(s) ? 'Finish one more Training Track to unlock' : 'Finish a Training Track to unlock')
        : `${need.toLocaleString()} more crew XP`;
      const season = ch.season && ch.season !== (content.story[i - 1]?.season || 1) ? `<h2 class="season-head">Season ${ch.season}</h2>` : '';
      return `${season}<button class="chapter-card ${open ? '' : 'locked'}" data-act="${open ? 'open' : 'locked'}" data-n="${n}" aria-label="Chapter ${n}: ${open ? esc(ch.title) : 'locked'}">
        <span class="cc-art">${sceneSVG(ch.panels[0].bg)}<span class="cc-num">${n}</span>${open ? '' : `<span class="cc-lock">${icon('lock')}</span>`}</span>
        <span class="cc-text"><b>${open ? esc(ch.title) : 'Locked'}</b><small>${open ? esc(ch.blurb) : esc(lockText)}</small></span>
        ${open && !seen ? '<span class="tag new">NEW</span>' : ''}${open && seen ? `<span class="cc-seen">${icon('check')}</span>` : ''}
      </button>`;
    }).join('')}</div>
  </main>`);
  root.appendChild(screen);
  return actions(screen, {
    home: () => go('#/home'),
    studio: () => go('#/studio'),
    open: b => go('#/chapter/' + b.dataset.n),
    locked: b => { b.classList.remove('nudge'); void b.offsetWidth; b.classList.add('nudge'); },
  });
}
