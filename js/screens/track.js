// One Training Track (#/track/<id>): the Do step. One tap logs a practice session (pending until a
// grown-up confirms it in parent mode). When the plan is done — or its weeks are over — the player
// does their After, then the Check, and the track finishes with a celebration, the Then vs Now
// replay and a card on their Then → Now wall.
// The bar only ever counts practice sessions. Nothing here checks wind-down or game time.
import * as State from '../state.js';
import * as Sound from '../sound.js';
import * as R from '../rules.js';
import * as FX from '../fx.js';
import { TRACK, MEDIA } from '../v3-config.js';
import { content } from '../data.js';
import { avatarSVG } from '../avatar.js';
import { el, esc, icon, actions, go, toast, modal, reducedMotion } from '../ui.js';
import { kindOf, trackMeter, trackCount, stepStrip, fmtDay, plural, skillMeter, askRating } from '../train-ui.js';
import { thenNowHTML, mountThenNow } from '../thennow-view.js';
import { captureBlock } from '../capture.js';
import * as Media from '../media.js';

const WORKED = [['yes', 'Yes!'], ['some', 'Some of it'], ['notyet', 'Not yet']];

export default function trackPage(root, trackId) {
  let t = State.trackById(trackId);
  if (!t) { go('#/home'); return; }
  const p = State.player(t.pid);
  if (!p) { go('#/home'); return; }
  const rm = reducedMotion();
  const screen = el('<main class="screen track-page"></main>');
  root.appendChild(screen);
  let unmount = null, sub = null, danceTimer = null;

  function paint() {
    unmount?.(); unmount = null;
    t = State.trackById(trackId);
    const k = kindOf(t.kind);
    const ready = R.trackReady(t);
    const head = `<header class="topbar">
      <button class="icon-btn" data-act="back" aria-label="Back">${icon('back')}</button>
      <div class="title"><h1>${esc(t.goal)}</h1><div class="sub">${esc(p.name)}’s Training Track</div></div>
      <span class="kind-ic big ${k.color}" aria-label="${esc(k.label)}">${icon(k.icon)}</span>
    </header>`;
    screen.innerHTML = head + (t.done ? doneView(t, p) : doView(t, p, ready));
    if (t.done) unmount = mountThenNow(screen.querySelector('.thennow'));
    else {
      const thumb = screen.querySelector('.thennow');
      if (thumb) unmount = mountThenNow(thumb);
    }
  }

  function doView(t, p, ready) {
    const wk = R.trackWeek(t);
    const pr = R.trackProgress(t);
    const can = R.canLogSession(t);
    const timeUp = R.trackTimeUp(t);
    const readyText = pr.confirmed >= pr.target ? 'You did your whole plan!' : timeUp ? `Your training weeks are done. You practised ${plural(pr.confirmed, 'time')}!` : 'A grown-up says it’s time!';
    return `${stepStrip(ready ? 'check' : 'do')}
      ${ready ? `<section class="panel yellow ready-banner pop-in">${icon('sparkle')}<div><h2>${esc(readyText)}</h2><p>Time for your After: show what you can do now.</p></div>
        <button class="btn huge pink" data-act="after">${icon('camera')} Do my After</button></section>` : ''}
      <section class="panel sky-l practice-panel">
        <div class="pp-dancer">${avatarSVG(p.avatar, { expr: 'happy', cls: rm ? '' : 'mv-idle' })}</div>
        <div class="pp-prog">
          ${trackMeter(t, 'big')}${trackCount(t)}
          <p class="small week-line"><b>This week:</b> ${wk.confirmed + wk.pending} of ${wk.goal}${wk.pending ? ` (${wk.pending} waiting)` : ''}</p>
          <button class="btn huge ${can ? 'pink' : 'white rested'}" data-act="${can ? 'practised' : 'rest'}">${icon(can ? 'check' : 'moon')} ${can ? 'I practised!' : 'Practised enough today'}</button>
        </div>
      </section>
      <div class="track-grid">
        <section class="panel white plan-panel">
          <h2>${icon('sprout')} My plan</h2>
          <p class="plan-how">${esc(t.how || '—')}</p>
          <p class="small muted">${t.perWeek}× a week · ${plural(t.weeks + (t.extraWeeks || 0), 'week')} · until ${esc(fmtDay(R.trackEndDay(t)))}</p>
          <button class="btn small white" data-act="checkin">${icon('calm')} Check in: is my plan working?</button>
        </section>
        <section class="panel white before-panel">
          <h2>${icon('thennow')} Then</h2>
          ${hasSlot(t.before) ? thenNowHTML({ before: t.before, after: null, compact: true, startDay: t.startDay })
            : `<p class="muted">Show where you are now, so you can see what practice changes.</p>`}
          <button class="btn small ${hasSlot(t.before) ? 'white' : 'mint'}" data-act="before">${icon('camera')} ${hasSlot(t.before) ? 'Redo my Before' : 'Add my Before'}</button>
        </section>
      </div>`;
  }

  function doneView(t, p) {
    const n = R.trackConfirmed(t);
    const c = t.check || {};
    const canStart = R.activeTracks(State.get(), p.id).length < TRACK.activeMax;
    return `${stepStrip('end')}
      <section class="panel yellow-l done-panel">
        <h2>${icon('sprout')} Track complete: ${plural(n, 'practice session')}</h2>
        ${thenNowHTML({ before: t.before, after: t.after, sessions: n, startDay: t.startDay, endDay: R.dayKey(t.doneAt) })}
      </section>
      <section class="panel white check-panel">
        <h2>${icon('calm')} My check</h2>
        ${c.worked ? `<p><b>Did my plan work?</b> ${esc(WORKED.find(w => w[0] === c.worked)?.[1] || '')}</p>` : ''}
        ${c.change ? `<p><b>Next time I’d change:</b> ${esc(c.change)}</p>` : ''}
        ${c.canNow ? `<p><b>Now I can:</b> ${esc(c.canNow)}</p>` : ''}
        <p><b>How I practised:</b> ${esc(t.how)}</p>
        ${R.trackPending(t) ? `<p class="small muted">${icon('clock')} ${plural(R.trackPending(t), 'session')} still waiting for a grown-up to tick off.</p>` : ''}
      </section>
      <div class="row center-row">
        <button class="btn sky" data-act="wall">${icon('thennow')} My Then → Now</button>
        ${canStart ? `<button class="btn pink" data-act="new">${icon('plus')} Start a new track</button>` : ''}
      </div>`;
  }

  // ---------------------------------------------------------------- actions
  function practised() {
    const sess = State.logSession(trackId);
    if (!sess) { rest(); return; }
    Sound.sparkle(); Sound.combo(3);
    FX.confetti(36);
    paint();
    const dancer = screen.querySelector('.pp-dancer');
    if (dancer && !rm) {
      dancer.innerHTML = avatarSVG(p.avatar, { expr: 'grin', cls: 'mv-cheer' });
      clearTimeout(danceTimer);
      danceTimer = setTimeout(() => { const d = screen.querySelector('.pp-dancer'); if (d) d.innerHTML = avatarSVG(p.avatar, { expr: 'happy', cls: 'mv-idle' }); }, 2200);
    }
    toast(`${icon('check', null, 'inline-ic')} Practice logged! A grown-up will tick it off.`, {
      ms: TRACK.undoMs,
      action: { label: 'Oops, undo', fn: () => { if (State.undoSession(trackId, sess.id)) { toast('Taken back. No problem.'); paint(); } } },
    });
  }
  function rest() {
    Sound.soft();
    toast(`That’s ${TRACK.sessionsPerDayMax} today. Rest is part of practice too!`);
  }

  function slotModal(slot) {
    const m = modal('<div class="slot-step"></div>', { cls: 'slot-overlay' });
    const off = beforeStep(m.el.querySelector('.slot-step'), t, {
      slot, title: slot === 'before' ? 'Show where you are now' : 'Show what you can do now',
      done: () => { m.close(); paint(); },
      cancel: () => m.close(),
    });
    const close = m.close;
    m.close = () => { off?.(); close(); };
  }

  function checkinModal() {
    let working = null;
    const m = modal(`<h2>Is your plan working?</h2>
      <div class="chips worked">${WORKED.map(([id, l]) => `<button class="chip" data-w="${id}">${esc(l)}</button>`).join('')}</div>
      <p class="ci-say muted" aria-live="polite"></p>
      <label class="lbl">How will you practise now?<textarea class="field" rows="2" maxlength="${TRACK.planMax}">${esc(t.how)}</textarea></label>
      <div class="row"><button class="btn white" data-a="cancel">Not now</button><button class="btn mint" data-a="save">${icon('check')} Save</button></div>`);
    const say = m.el.querySelector('.ci-say');
    m.el.addEventListener('click', e => {
      const w = e.target.closest('[data-w]');
      if (w) {
        working = w.dataset.w;
        m.el.querySelectorAll('[data-w]').forEach(x => x.classList.toggle('on', x === w));
        say.textContent = working === 'yes' ? 'Keep going!' : 'Good to notice. Change the plan if you like: plans get better when you check them.';
        Sound.pop();
        return;
      }
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'cancel') m.close();
      if (a === 'save') { State.checkIn(trackId, { working, how: m.el.querySelector('textarea').value }); Sound.chime(); m.close(); paint(); toast('Plan saved.'); }
    });
  }

  // After → Check → finish.
  function afterFlow() {
    sub?.();
    screen.innerHTML = `<header class="topbar"><button class="icon-btn" data-act="back" aria-label="Back">${icon('back')}</button>
      <div class="title"><h1>${esc(t.goal)}</h1><div class="sub">Your After</div></div></header>
      ${stepStrip('check')}<section class="panel white setup-card after-step pop-in"></section>`;
    sub = beforeStep(screen.querySelector('.after-step'), t, { slot: 'after', title: 'Now show what you can do', done: checkStep, cancel: paint });
  }

  function checkStep() {
    sub?.(); sub = null;
    let worked = null;
    screen.innerHTML = `<header class="topbar"><button class="icon-btn" data-act="back" aria-label="Back">${icon('back')}</button>
      <div class="title"><h1>${esc(t.goal)}</h1><div class="sub">Check</div></div></header>
      ${stepStrip('check')}
      <section class="panel white setup-card check-step pop-in">
        <h2>Did your plan work?</h2>
        <div class="chips worked">${WORKED.map(([id, l]) => `<button class="chip" data-w="${id}">${esc(l)}</button>`).join('')}</div>
        <p class="ci-say muted" aria-live="polite"></p>
        <label class="lbl">What would you change next time?<textarea class="field change-in" rows="2" maxlength="${TRACK.checkMax}" placeholder="Type, or tap the mic on the keyboard to talk"></textarea></label>
        <label class="lbl">What can you do now?<input class="field can-in" maxlength="${TRACK.checkMax}" placeholder="A skill, like “land the spin most times”" autocomplete="off"></label>
        <button class="btn huge pink" data-a="finish">${icon('check')} Finish my track</button>
      </section>`;
    const box = screen.querySelector('.check-step');
    const say = box.querySelector('.ci-say');
    box.addEventListener('click', async e => {
      const w = e.target.closest('[data-w]');
      if (w) {
        worked = w.dataset.w;
        box.querySelectorAll('[data-w]').forEach(x => x.classList.toggle('on', x === w));
        say.textContent = worked === 'yes' ? 'Brilliant! That plan worked.' : worked === 'some' ? 'Good to know which bits helped.' : 'That’s useful to know. Next time you can try a new plan.';
        Sound.pop();
        return;
      }
      if (e.target.closest('[data-a=finish]')) {
        const res = State.finishTrack(trackId, { worked, change: box.querySelector('.change-in').value, canNow: box.querySelector('.can-in').value });
        if (!res) { paint(); return; }
        await FX.celebrateTrack(p, State.trackById(trackId), res);
        paint();
        if (res.chapter && content.story[res.chapter - 1]) FX.celebrateChapter(res.chapter, content.story[res.chapter - 1]?.title || '', res.chapter === 7 ? 'The crew’s first Training Track unlocked it.' : 'Another finished Training Track unlocked it.');
        // The Then vs Now replay: the clips play together once the celebration closes.
        const tn = screen.querySelector('.thennow');
        tn?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
        if (!reducedMotion()) setTimeout(() => tn?.querySelector('.tn-play')?.click(), 600);
      }
    });
  }

  paint();
  const off = actions(screen, {
    back: () => go('#/train/' + p.id),
    practised,
    rest,
    before: () => slotModal('before'),
    after: afterFlow,
    checkin: checkinModal,
    wall: () => go('#/thennow/' + p.id),
    new: () => go(`#/train/${p.id}/new`),
  });
  return () => { off(); sub?.(); unmount?.(); clearTimeout(danceTimer); };
}

const hasSlot = x => !!(x && (x.media || x.rating));

/**
 * Before / After step: a clip or photo (capture.js), or a grown-up's rating. The Before can be
 * skipped; skipping the After's clip asks a grown-up to rate it instead.
 * opts: { slot: 'before'|'after', title, done(), cancel?() }. Returns a cleanup function.
 */
export function beforeStep(box, track, { slot = 'before', title, done, cancel = null }) {
  const isAfter = slot === 'after';
  const render = () => {
    const cur = State.trackById(track.id)[slot];
    box.innerHTML = `<h2>${esc(title)}</h2>
      <p class="muted">A short clip (up to ${MEDIA.maxClipSeconds} seconds) or a photo. Or a grown-up can rate it instead.</p>
      <div class="slot-now">${hasSlot(cur) ? thenNowHTML({ [slot]: cur, compact: true, startDay: track.startDay }) : ''}</div>
      <div class="cap-host"></div>
      <div class="row center-row">
        <button class="btn sky" data-a="rate">${icon('lock')} A grown-up rates it</button>
      </div>
      <div class="row between slot-foot">
        ${cancel ? `<button class="btn white" data-a="cancel">${icon('back')} Back</button>` : '<span></span>'}
        <button class="btn ${hasSlot(cur) ? 'pink' : 'white'}" data-a="next">${hasSlot(cur) ? `${isAfter ? 'Next' : 'Done'} ${icon('next')}` : isAfter ? 'Skip the clip' : 'Skip for now'}</button>
      </div>
      <p class="slot-note small muted" aria-live="polite"></p>`;
    unmountMedia?.();
    unmountMedia = mountThenNow(box.querySelector('.slot-now'));
    offCap?.();
    offCap = captureBlock(box.querySelector('.cap-host'), {
      owner: { trackId: track.id, slot },
      saved: m => {
        const old = State.trackById(track.id)[slot]?.media;
        State.setTrackMedia(track.id, slot, { media: m.id, kind: m.kind });
        if (old && old !== m.id && !State.mediaInUse(old)) Media.deleteMedia(old).catch(() => {}); // a redo replaces the old clip
        Sound.chime(); render();
      },
    });
  };
  let unmountMedia = null, offCap = null, asking = false;
  const ask = async title => { // one grown-up question at a time: a double tap opens one PIN pad
    if (asking) return null;
    asking = true;
    try { return await askRating({ title, who: State.trackById(track.id).goal }); } finally { asking = false; }
  };
  const onClick = async e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a || asking) return;
    Sound.tap();
    if (a === 'rate') {
      const r = await ask(isAfter ? 'How well can they do it now?' : 'How well can they do it right now?');
      if (r) { State.setTrackMedia(track.id, slot, { rating: r }); Sound.chime(); render(); }
    }
    if (a === 'next') {
      // The After can't be left empty: skipping the clip asks a grown-up for a 1–5 rating instead
      // (behind the PIN, like the Before), so a skipped After still has a Now.
      if (isAfter && !hasSlot(State.trackById(track.id).after)) {
        const r = await ask('No clip this time. How well can they do it now?');
        if (!r) { box.querySelector('.slot-note').textContent = 'Your Now needs a clip, a photo or a grown-up’s rating.'; return; }
        State.setTrackMedia(track.id, 'after', { rating: r });
        Sound.chime();
      }
      done?.();
    }
    if (a === 'cancel') cancel?.();
  };
  box.addEventListener('click', onClick);
  render();
  return () => { box.removeEventListener('click', onClick); unmountMedia?.(); offCap?.(); };
}
