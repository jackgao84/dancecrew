// Training Tracks: one player's tracks (#/train/<pid>) and the kid-friendly setup
// (#/train/<pid>/new): Goal → Plan → Before, then the track page is the Do step and the Check
// comes at the end. Open any time: no wind-down, no game-time cap, no game time used.
import * as State from '../state.js';
import * as Sound from '../sound.js';
import * as R from '../rules.js';
import * as FX from '../fx.js';
import { TRACK } from '../v3-config.js';
import { avatarSVG } from '../avatar.js';
import { el, esc, icon, actions, go, toast } from '../ui.js';
import { KIND, kindOf, IDEAS, trackMeter, trackCount, stepStrip, fmtDay, plural } from '../train-ui.js';
import { beforeStep } from './track.js';

export default function train(root, pid, mode) {
  const p = State.player(pid);
  if (!p) { go('#/home'); return; }
  if (mode === 'new') return setup(root, p);
  return list(root, p);
}

// ------------------------------------------------------------------ list
function list(root, p) {
  const s = State.get();
  const active = R.activeTracks(s, p.id);
  const done = R.doneTracks(s, p.id).sort((a, b) => b.doneAt - a.doneAt);
  const canStart = active.length < TRACK.activeMax;
  const screen = el(`<main class="screen train">
    <header class="topbar">
      <button class="icon-btn" data-act="back" aria-label="Back">${icon('back')}</button>
      <div class="title"><h1>${esc(p.name)}’s Training</h1><div class="sub">Practice changes what you can do</div></div>
      <span class="av-chip">${avatarSVG(p.avatar, { crop: 'head' })}</span>
    </header>
    ${active.map(t => activeCard(t)).join('')}
    ${canStart ? `<section class="panel mint-l start-card">
      ${icon('sprout')}<div><h2>${active.length ? 'Start another track' : 'Start a Training Track'}</h2>
      <p>Pick one skill to get better at in 1–3 weeks. Practise, and watch what changes.</p></div>
      <button class="btn huge pink" data-act="new">${icon('plus')} Pick a skill</button></section>` : ''}
    <button class="big-link panel yellow" data-act="wall">${icon('thennow')}<span><b>My Then → Now</b><small>Things you couldn’t do yet, and can now</small></span></button>
    ${done.length ? `<section class="panel white done-list">
      <h2>${icon('check')} Finished tracks${p.trackTrophies ? ` <span class="tag">${icon('sprout')} ${p.trackTrophies} Training badge${p.trackTrophies === 1 ? '' : 's'}</span>` : ''}</h2>
      <ul class="plain">${done.map(t => `<li><button class="done-row" data-act="open" data-id="${t.id}">
        <span class="kind-ic ${kindOf(t.kind).color}">${icon(kindOf(t.kind).icon)}</span>
        <span class="dr-text"><b>${esc(t.goal)}</b><small>${plural(R.trackConfirmed(t), 'practice session')} · ${esc(fmtDay(R.dayKey(t.doneAt)))}</small></span>
        ${icon('next')}</button></li>`).join('')}</ul></section>` : ''}
  </main>`);
  root.appendChild(screen);
  return actions(screen, {
    back: () => go('#/player/' + p.id),
    new: () => go(`#/train/${p.id}/new`),
    open: b => go('#/track/' + b.dataset.id),
    wall: () => go('#/thennow/' + p.id),
  });
}

function activeCard(t) {
  const k = kindOf(t.kind);
  const ready = R.trackReady(t);
  return `<button class="panel white track-card" data-act="open" data-id="${t.id}">
    <span class="tc-head"><span class="kind-ic ${k.color}">${icon(k.icon)}</span><b>${esc(t.goal)}</b>${ready ? '<span class="tag new">After time!</span>' : ''}</span>
    ${trackMeter(t)}${trackCount(t)}
    <span class="tc-open">Open ${icon('next')}</span></button>`;
}

// ------------------------------------------------------------------ setup: Goal → Plan → Before
function setup(root, p) {
  if (R.activeTracks(State.get(), p.id).length >= TRACK.activeMax) { go('#/train/' + p.id); return; }
  const draft = { goal: '', kind: null, how: '', perWeek: TRACK.defaultPerWeek, weeks: TRACK.defaultWeeks };
  const screen = el('<main class="screen train-setup"></main>');
  root.appendChild(screen);
  let off = null;
  let created = null;

  const head = (step, title) => `<header class="topbar">
      <button class="icon-btn" data-act="back" aria-label="Back">${icon('back')}</button>
      <div class="title"><h1>${esc(title)}</h1><div class="sub">${esc(p.name)}’s new Training Track</div></div>
    </header>${stepStrip(step)}`;

  function goalStep() {
    screen.innerHTML = `${head('goal', 'Goal')}
      <section class="panel white setup-card pop-in">
        <h2>What do you want to be able to do?</h2>
        <p class="muted">Pick a skill: something your body or brain can learn.</p>
        <input class="field big goal-in" maxlength="${TRACK.goalMax}" value="${esc(draft.goal)}" placeholder="Land a spin" autocomplete="off" enterkeyhint="next" aria-label="What do you want to be able to do?">
        <p class="nudge" hidden>${icon('sparkle')} Winning is up to judges and luck. What skill would help you? Like “land my spin every time”.</p>
        <div class="ideas chips">${IDEAS.map(i => `<button class="chip" data-act="idea" data-v="${esc(i)}">${esc(i)}</button>`).join('')}</div>
        <h3>What kind of skill?</h3>
        <div class="chips kinds" role="radiogroup" aria-label="What kind of skill?">${Object.entries(KIND).map(([id, k]) =>
          `<button class="chip kind ${draft.kind === id ? 'on' : ''}" role="radio" aria-checked="${draft.kind === id}" data-act="kind" data-v="${id}">${icon(k.icon)} ${esc(k.label)}</button>`).join('')}</div>
        <div class="row between"><span></span><button class="btn pink" data-act="next">Next ${icon('next')}</button></div>
      </section>`;
    const inp = screen.querySelector('.goal-in');
    const nudge = screen.querySelector('.nudge');
    const check = () => { draft.goal = inp.value; nudge.hidden = !R.goalNudge(inp.value); };
    inp.addEventListener('input', check);
    check();
    off?.();
    off = actions(screen, {
      back: () => go('#/train/' + p.id),
      idea: b => { inp.value = b.dataset.v; check(); Sound.pop(); },
      kind: b => {
        draft.kind = b.dataset.v;
        screen.querySelectorAll('.kind').forEach(c => { const on = c.dataset.v === draft.kind; c.classList.toggle('on', on); c.setAttribute('aria-checked', on); });
      },
      next: () => {
        draft.goal = inp.value.trim();
        if (!draft.goal) { bump(inp); return; }
        if (!draft.kind) { bump(screen.querySelector('.kinds')); return; }
        planStep();
      },
    });
  }

  function planStep() {
    screen.innerHTML = `${head('plan', 'Plan')}
      <section class="panel white setup-card pop-in">
        <h2>How will you practise?</h2>
        <textarea class="field how-in" rows="2" maxlength="${TRACK.planMax}" placeholder="Five spins after school" aria-label="How will you practise?">${esc(draft.how)}</textarea>
        <h3>How often?</h3>
        <div class="stepper"><button class="icon-btn" data-act="less" aria-label="Fewer times a week">${icon('minus')}</button>
          <b class="st-val per">${draft.perWeek}</b><button class="icon-btn" data-act="more" aria-label="More times a week">${icon('plus')}</button>
          <span class="st-unit">times a week</span></div>
        <h3>For how long?</h3>
        <div class="chips weeks" role="radiogroup" aria-label="For how long?">${TRACK.weeks.map(w =>
          `<button class="chip ${draft.weeks === w ? 'on' : ''}" role="radio" aria-checked="${draft.weeks === w}" data-act="weeks" data-v="${w}">${plural(w, 'week')}</button>`).join('')}</div>
        <p class="plan-sum">${icon('sprout')} <span></span></p>
        <div class="row between"><button class="btn white" data-act="prev">${icon('back')} Back</button><button class="btn pink" data-act="next">Next ${icon('next')}</button></div>
      </section>`;
    const how = screen.querySelector('.how-in');
    const sum = () => {
      screen.querySelector('.per').textContent = draft.perWeek;
      screen.querySelector('.plan-sum span').textContent = `That’s ${plural(draft.perWeek * draft.weeks, 'practice session')}. Every one counts.`;
    };
    sum();
    off?.();
    off = actions(screen, {
      back: () => go('#/train/' + p.id),
      prev: () => { draft.how = how.value; goalStep(); },
      less: () => { draft.perWeek = Math.max(TRACK.perWeek[0], draft.perWeek - 1); sum(); },
      more: () => { draft.perWeek = Math.min(TRACK.perWeek.at(-1), draft.perWeek + 1); sum(); },
      weeks: b => {
        draft.weeks = Number(b.dataset.v);
        screen.querySelectorAll('.weeks .chip').forEach(c => { const on = Number(c.dataset.v) === draft.weeks; c.classList.toggle('on', on); c.setAttribute('aria-checked', on); });
        sum();
      },
      next: () => {
        draft.how = how.value.trim();
        if (!draft.how) { bump(how); return; }
        created = State.createTrack(p.id, draft);
        if (!created || created.error) { go('#/train/' + p.id); return; }
        Sound.levelUp();
        FX.confetti(40);
        before();
      },
    });
  }

  function before() {
    off?.();
    screen.innerHTML = `${head('do', 'Before')}<section class="panel white setup-card before-step pop-in"></section>`;
    off = beforeStep(screen.querySelector('.before-step'), State.trackById(created.id), {
      title: 'Before you start: show where you are now',
      done: () => go('#/track/' + created.id),
    });
    const offBack = actions(screen.querySelector('.topbar'), { back: () => go('#/track/' + created.id) });
    const inner = off;
    off = () => { inner?.(); offBack(); };
  }

  goalStep();
  return () => off?.();
}

function bump(node) {
  Sound.soft();
  node.classList.remove('shake'); void node.offsetWidth; node.classList.add('shake');
  if (node.focus && node.matches('input,textarea')) node.focus();
  toast(node.matches('input,textarea') ? 'Type a few words first.' : 'Pick one to keep going.', { ms: 1800 });
}
