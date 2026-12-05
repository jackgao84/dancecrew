// The Then → Now wall (#/thennow/<pid>): one player's own dated cards — "Couldn't yet → Now I can",
// with the practice behind it. Only this player's progress: no one else's cards, no comparison.
// Grown-ups add and edit cards (PIN). Finished Training Tracks add one automatically.
import * as State from '../state.js';
import * as R from '../rules.js';
import { avatarSVG } from '../avatar.js';
import { el, esc, icon, actions, go, modal } from '../ui.js';
import { fmtDay, plural } from '../train-ui.js';
import { thenNowHTML, mountThenNow } from '../thennow-view.js';
import { editCard } from '../card-editor.js';
import { requirePin } from './pin.js';

const hasMedia = c => !!(c.before?.media || c.after?.media || c.before?.rating || c.after?.rating);

/** What a card says for "Now I can" (an automatic track card counts its practice live). */
export function nowText(card, track = null) {
  if (card.autoNow && track) { const n = R.trackConfirmed(track); return `${plural(n, 'practice session')} later`; }
  return card.canNow;
}

export function cardHTML(c, { editable = true } = {}) {
  const track = c.trackId ? State.trackById(c.trackId) : null;
  return `<article class="tn-card panel white" data-id="${esc(c.id)}">
    <div class="tnc-top"><span class="tag">${icon('clock')} ${esc(fmtDay(c.date, { day: 'numeric', month: 'short', year: 'numeric' }))}</span>
      ${track ? `<span class="tag mint">${icon('sprout')} Training Track</span>` : ''}
      ${editable ? `<button class="icon-btn sm" data-act="edit" data-id="${esc(c.id)}" aria-label="Edit card (grown-ups)">${icon('pencil')}</button>` : ''}</div>
    ${c.moment ? `<p class="tnc-moment">${icon('sparkle')} ${esc(c.moment)}</p>` : ''}
    <div class="tnc-pair">
      ${c.couldnt ? `<p class="tnc-then"><small>Couldn’t yet</small><span>${esc(c.couldnt)}</span></p>` : ''}
      ${c.couldnt && nowText(c, track) ? `<span class="tnc-arrow" aria-hidden="true">${icon('next')}</span>` : ''}
      ${nowText(c, track) ? `<p class="tnc-now"><small>Now I can</small><span>${esc(nowText(c, track))}</span></p>` : ''}
    </div>
    ${c.practised ? `<p class="tnc-practised">${icon('sprout')} <span><b>Practised:</b> ${esc(c.practised)}</span></p>` : ''}
    ${hasMedia(c) ? `<button class="btn sky show-me" data-act="show" data-id="${esc(c.id)}">${icon('play')} Show me</button>` : ''}
  </article>`;
}

/** "Show me": Then vs Now for one card. */
export function showCard(c) {
  const track = c.trackId ? State.trackById(c.trackId) : null;
  const m = modal(`<div class="show-card">
    <h2>${esc(c.couldnt || 'Then')} ${icon('next', null, 'inline-ic')} ${esc(nowText(c, track) || 'Now')}</h2>
    ${thenNowHTML({ before: c.before, after: c.after, sessions: track ? R.trackConfirmed(track) : null, startDay: c.startDay || null, endDay: c.date })}
    <div class="row"><button class="btn pink" data-a="close">Done</button></div></div>`, { cls: 'show-overlay', onClose: () => unmount?.() });
  const unmount = mountThenNow(m.el.querySelector('.thennow'));
  m.el.querySelector('[data-a=close]').addEventListener('click', () => m.close());
  return m;
}

export default function thennow(root, pid) {
  const p = State.player(pid);
  if (!p) { go('#/home'); return; }
  const cards = State.get().thenNow.filter(c => c.pid === p.id).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
  const screen = el(`<main class="screen thennow-wall">
    <header class="topbar">
      <button class="icon-btn" data-act="back" aria-label="Back">${icon('back')}</button>
      <div class="title"><h1>${esc(p.name)}’s Then → Now</h1><div class="sub">What practice changed</div></div>
      <span class="av-chip">${avatarSVG(p.avatar, { crop: 'head' })}</span>
    </header>
    ${cards.length ? `<div class="tn-cards">${cards.map(c => cardHTML(c)).join('')}</div>`
      : `<div class="panel white center empty">${icon('thennow')}<h2>No cards yet</h2>
        <p>Something you can do now that you couldn’t before goes here, with the practice behind it. Finish a Training Track, or ask a grown-up to add one.</p></div>`}
    <div class="row center-row">
      <button class="btn white" data-act="add">${icon('lock')} Add a card (grown-ups)</button>
      <button class="btn mint" data-act="train">${icon('sprout')} Training</button>
    </div>
  </main>`);
  root.appendChild(screen);
  let open = null;
  const off = actions(screen, {
    back: () => go('#/player/' + p.id),
    train: () => go('#/train/' + p.id),
    show: b => { open = showCard(State.get().thenNow.find(c => c.id === b.dataset.id)); },
    add: async () => { if (await requirePin({ once: true })) { await editCard({ pid: p.id }); go('#/thennow/' + p.id); } },
    edit: async b => {
      if (!(await requirePin({ once: true }))) return;
      await editCard({ card: State.get().thenNow.find(c => c.id === b.dataset.id) });
      go('#/thennow/' + p.id);
    },
  });
  return () => { off(); open?.close(); };
}
