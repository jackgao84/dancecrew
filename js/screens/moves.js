import * as State from '../state.js';
import * as Sound from '../sound.js';
import * as R from '../rules.js';
import { MASTERY } from '../v3-config.js';
import { avatarSVG } from '../avatar.js';
import { MOVES } from '../content.js';
import { el, esc, icon, actions, go, toast } from '../ui.js';

// v3 move mastery: three levels per move, rising with uses in Beat Battle (capped per day). The
// dancer looks bigger and cleaner at each level; level 1 is the original look.
const LEVEL_WORDS = ['', 'Learned', 'Smooth', 'Super clean'];
const masteryDots = lv => `<span class="mastery-dots" aria-label="Mastery level ${lv} of 3">${[1, 2, 3].map(i => `<i class="${i <= lv ? 'on' : ''}"></i>`).join('')}</span>`;

export default function moves(root, pid) {
  const p = State.player(pid);
  if (!p) { go('#/home'); return; }
  const lv = State.level(p);
  let sel = State.unlockedMoves(p).slice(-1)[0] || MOVES[0];
  let beat = null;
  const battleSet = () => {
    const unlocked = State.unlockedMoves(State.player(pid));
    const picked = (State.player(pid).beatMoves || []).filter(id => unlocked.some(m => m.id === id));
    return picked.length ? picked : unlocked.slice(-4).map(m => m.id);
  };

  const screen = el(`<main class="screen moves">
    <header class="topbar">
      <button class="icon-btn" data-act="back" aria-label="Back">${icon('back')}</button>
      <div class="title"><h1>${esc(p.name)}’s Moves</h1><div class="sub">New moves unlock as you level up. Practice makes them cleaner.</div></div>
    </header>
    <div class="moves-layout">
      <section class="move-stage panel grape">
        <div class="ms-av allow-motion"></div>
        <div class="ms-info"><h2 class="ms-name"></h2><p class="ms-blurb"></p>
        <div class="ms-mastery"></div>
        <div class="row"><button class="btn" data-act="beat">${icon('note')} <span>Play a beat</span></button>
        <button class="btn small white ms-battle" data-act="battle"></button></div></div>
      </section>
      <section class="move-grid"></section>
    </div>
  </main>`);
  root.appendChild(screen);

  const paintGrid = () => {
    const set = battleSet();
    screen.querySelector('.move-grid').innerHTML = MOVES.map(m => {
      const locked = m.level > lv;
      const ml = State.moveLevel(p, m.id);
      return `<button class="move-card ${m.color} ${locked ? 'locked' : ''} ${m.id === sel.id ? 'on' : ''}" data-act="${locked ? 'locked' : 'pick'}" data-id="${m.id}">
        <span class="mc-av">${avatarSVG(p.avatar, { expr: locked ? 'focus' : 'happy' })}</span>
        <b>${esc(m.name)}</b>
        ${locked ? `<span class="mc-lock">${icon('lock')} Level ${m.level}</span>` : masteryDots(ml)}
        ${!locked && set.includes(m.id) ? `<span class="tag mc-battle">${icon('note')} Beat Battle</span>` : ''}
      </button>`;
    }).join('');
  };
  const paint = () => {
    const ml = State.moveLevel(p, sel.id);
    const rec = State.player(pid).mastery?.[sel.id] || {};
    const today = rec.day === R.dayKey() ? rec.dayUses || 0 : 0;
    const toNext = R.masteryToNext(rec.uses || 0);
    screen.querySelector('.ms-av').innerHTML = avatarSVG(p.avatar, { expr: 'grin', cls: `mv-${sel.id} ${State.masteryClass(p, sel.id)}` });
    screen.querySelector('.ms-name').textContent = sel.name;
    screen.querySelector('.ms-blurb').textContent = sel.blurb;
    screen.querySelector('.ms-mastery').innerHTML = `<p class="ms-level">${masteryDots(ml)} <b>Level ${ml}: ${LEVEL_WORDS[ml]}</b></p>
      <p class="small">${toNext ? `Dance it in Beat Battle to make it cleaner. It levels up over days, not hours${today >= MASTERY.dailyCap ? ': today’s practice for this move is done!' : '.'}` : 'Top level. Look how clean that is!'}</p>`;
    const inSet = battleSet().includes(sel.id);
    const btn = screen.querySelector('.ms-battle');
    btn.innerHTML = inSet ? `${icon('check')} In Beat Battle` : `${icon('plus')} Practise in Beat Battle`;
    btn.setAttribute('aria-pressed', inSet);
    paintGrid();
  };
  paint();
  const stopBeat = () => { beat?.stop(); beat = null; screen.querySelector('[data-act=beat] span').textContent = 'Play a beat'; };

  const off = actions(screen, {
    back: () => go('#/player/' + p.id),
    pick: b => { sel = MOVES.find(m => m.id === b.dataset.id); paint(); },
    locked: b => {
      const m = MOVES.find(x => x.id === b.dataset.id);
      Sound.soft();
      screen.querySelector('.ms-name').textContent = m.name;
      screen.querySelector('.ms-blurb').textContent = `Reach Level ${m.level} to learn this one. Every real-life point gets you closer!`;
      screen.querySelector('.ms-mastery').innerHTML = '';
    },
    battle: () => {
      const set = battleSet();
      if (set.includes(sel.id)) { toast('Beat Battle always has four moves. Pick another move to swap this one out.', { ms: 2600 }); return; }
      if (set.length < 4) State.setBeatMoves(pid, [...set, sel.id]);
      else State.setBeatMoves(pid, [...set.slice(1), sel.id]); // swaps out the longest-chosen one
      Sound.chime();
      toast(`${esc(sel.name)} is in Beat Battle now. Dance it to make it cleaner!`, { ms: 2400 });
      paint();
    },
    beat: () => {
      if (beat) return stopBeat();
      beat = Sound.startBeat({ bpm: 94, bars: 8, groove: Math.floor(Math.random() * 3), countIn: 0 });
      screen.querySelector('[data-act=beat] span').textContent = 'Stop the beat';
      setTimeout(() => beat && Sound.now() > beat.end - 0.1 && stopBeat(), (beat.end - Sound.now()) * 1000 + 200);
    },
  });
  return () => { off(); stopBeat(); };
}
