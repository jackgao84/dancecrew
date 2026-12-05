// Story Studio: anyone writes (or dictates with the iPad keyboard's mic) a short scene with up to
// three choices, and it becomes a playable story for the crew, credited to its author.
// Words are kept exactly as written: no spelling correction, no underlines, no marking, no word
// counts. Open any time (no wind-down, no game time), and playing never uses up the daily mission.
//   #/studio              list (drafts, the starter template, crew stories)
//   #/studio/edit/<id>    write ("new" starts a fresh one)
//   #/studio/play/<id>    play
import * as State from '../state.js';
import * as Sound from '../sound.js';
import * as FX from '../fx.js';
import { STUDIO } from '../v3-config.js';
import { NPCS } from '../content.js';
import { castLookup, fillText } from '../data.js';
import { KEYS, readKey } from '../storage-keys.js';
import { avatarSVG } from '../avatar.js';
import { sceneSVG } from '../scenes.js';
import { actorsHTML } from '../comic.js';
import { el, esc, icon, actions, go, toast, confirmBox, reducedMotion } from '../ui.js';

const READ_KEY = KEYS.readAloud; // read-aloud on/off, per device (shared with missions)
const BGS = [['home', 'Home'], ['studio', 'Studio'], ['street', 'Street'], ['park', 'Park'], ['rain', 'Rain'], ['stage', 'Stage'], ['backstage', 'Backstage'], ['rooftop', 'Rooftop']];
// No spelling help and no red underlines: the words stay the writer's own.
const NO_MARKS = 'spellcheck="false" autocorrect="off" autocomplete="off" data-gramm="false"';

/** Cast options: the crew by role (so names stay current) and the friendly characters. */
function castOptions() {
  const crew = State.crewInOrder().map(p => ({ who: p.role, name: p.name, avatar: p.avatar }));
  const npcs = Object.entries(NPCS).map(([who, n]) => ({ who, name: n.name, avatar: n.avatar }));
  return [...crew, ...npcs];
}
const authorName = st => (st.author ? State.player(st.author)?.name : '') || '';

export default function studio(root, mode, id) {
  if (mode === 'edit') return editor(root, id);
  if (mode === 'play') return player(root, id);
  return list(root);
}

// ------------------------------------------------------------------ list
function list(root) {
  const stories = [...State.get().studio.stories].sort((a, b) => b.updated - a.updated);
  const drafts = stories.filter(x => x.status !== 'ready');
  const ready = stories.filter(x => x.status === 'ready');
  const row = (x, play) => `<div class="st-row panel white">
    <span class="st-art">${sceneSVG(x.bg || 'home')}</span>
    <span class="st-text"><b>${esc(x.title || 'Untitled')}</b><small>${x.template && !x.author ? 'A story starter: the rest is yours to write' : authorName(x) ? `A story by ${esc(authorName(x))}` : 'Draft'}</small></span>
    <span class="st-btns">${play ? `<button class="btn small pink" data-act="play" data-id="${esc(x.id)}">${icon('play')} Play</button>` : ''}
      <button class="btn small white" data-act="edit" data-id="${esc(x.id)}">${icon('pencil')} ${play ? 'Edit' : 'Write'}</button></span>
  </div>`;
  const screen = el(`<main class="screen studio">
    <header class="topbar">
      <button class="icon-btn" data-act="back" aria-label="Back">${icon('back')}</button>
      <div class="title"><h1>Story Studio</h1><div class="sub">Write a scene with choices. The crew plays it.</div></div>
    </header>
    <button class="btn huge pink new-story" data-act="new">${icon('pencil')} Write a new story</button>
    ${drafts.length ? `<section class="st-section"><h2>Drafts</h2>${drafts.map(x => row(x, false)).join('')}</section>` : ''}
    <section class="st-section"><h2>${icon('book')} Crew stories</h2>
      ${ready.length ? ready.map(x => row(x, true)).join('') : '<p class="muted">Stories you share with the crew show up here.</p>'}</section>
  </main>`);
  root.appendChild(screen);
  return actions(screen, {
    back: () => go('#/story'),
    new: () => go('#/studio/edit/new'),
    edit: b => go('#/studio/edit/' + b.dataset.id),
    play: b => go('#/studio/play/' + b.dataset.id),
  });
}

// ------------------------------------------------------------------ editor
function editor(root, id) {
  const existing = id && id !== 'new' ? State.get().studio.stories.find(x => x.id === id) : null;
  if (id !== 'new' && !existing) { go('#/studio'); return; }
  const d = existing ? JSON.parse(JSON.stringify(existing)) : { title: '', scene: '', bg: 'home', cast: [], choices: [], author: null, status: 'draft' };
  if (!d.choices.length && !existing?.template) d.choices = [{ label: '', next: '' }];
  const cast = castOptions();
  const screen = el(`<main class="screen studio-edit">
    <header class="topbar">
      <button class="icon-btn" data-act="back" aria-label="Back">${icon('back')}</button>
      <div class="title"><h1>${existing ? 'Write your story' : 'A new story'}</h1><div class="sub">Type, or tap the mic on the keyboard and talk</div></div>
    </header>
    <section class="panel white st-form">
      <div class="lbl"><span>Who’s writing?</span><div class="chips st-author">${State.crewInOrder().map(p => `<button class="chip who-chip ${d.author === p.id ? 'on' : ''}" data-act="author" data-id="${p.id}" aria-pressed="${d.author === p.id}">
        <span class="who-av xs">${avatarSVG(p.avatar, { crop: 'head' })}</span>${esc(p.name)}</button>`).join('')}</div></div>
      <label class="lbl">Title<input class="field" data-k="title" maxlength="${STUDIO.titleMax}" value="${esc(d.title)}" ${NO_MARKS} autocapitalize="words"></label>
      <div class="lbl"><span>Where does it happen?</span><div class="chips st-bg">${BGS.map(([b, l]) => `<button class="chip ${d.bg === b ? 'on' : ''}" data-act="bg" data-v="${b}" aria-pressed="${d.bg === b}">${esc(l)}</button>`).join('')}</div></div>
      <div class="lbl"><span>Who’s in it? <small>(up to ${STUDIO.maxCast})</small></span><div class="chips st-cast">${cast.map(c => `<button class="chip who-chip ${d.cast.includes(c.who) ? 'on' : ''}" data-act="cast" data-v="${c.who}" aria-pressed="${d.cast.includes(c.who)}">
        <span class="who-av xs">${avatarSVG(c.avatar, { crop: 'head' })}</span>${esc(c.name)}</button>`).join('')}</div></div>
      <label class="lbl">The scene<textarea class="field st-scene" data-k="scene" rows="5" maxlength="${STUDIO.sceneMax}" ${NO_MARKS} autocapitalize="sentences" placeholder="Type, or tap the mic on the keyboard and talk">${esc(d.scene)}</textarea></label>
      <p class="tiny-hint">${icon('mic', null, 'inline-ic')} Tip: on the iPad keyboard, tap the microphone to talk instead of typing.</p>
      <div class="st-choices"></div>
      <button class="btn small white add-choice" data-act="addChoice">${icon('plus')} Add a choice</button>
      <div class="row st-save">
        <button class="btn white" data-act="save">${icon('check')} Save draft</button>
        <button class="btn sky" data-act="try">${icon('play')} Try it</button>
        <button class="btn pink" data-act="share">${icon('crew')} Share with the crew</button>
      </div>
      ${existing ? `<button class="linkish" data-act="remove">Delete this story</button>` : ''}
    </section>
  </main>`);
  root.appendChild(screen);
  const field = k => screen.querySelector(`[data-k=${k}]`);

  const paintChoices = () => {
    screen.querySelector('.st-choices').innerHTML = d.choices.map((c, i) => `<div class="st-choice" data-i="${i}">
      <div class="row between"><b>Choice ${i + 1}</b><button class="icon-btn sm" data-act="dropChoice" data-i="${i}" aria-label="Remove choice ${i + 1}">${icon('trash')}</button></div>
      <input class="field" data-c="label" data-i="${i}" maxlength="${STUDIO.choiceMax}" value="${esc(c.label)}" placeholder="Choice ${i + 1}" ${NO_MARKS} autocapitalize="sentences" aria-label="Choice ${i + 1}">
      <textarea class="field" data-c="next" data-i="${i}" rows="3" maxlength="${STUDIO.outcomeMax}" placeholder="What happens next?" ${NO_MARKS} autocapitalize="sentences" aria-label="What happens after choice ${i + 1}">${esc(c.next)}</textarea>
    </div>`).join('');
    screen.querySelector('.add-choice').hidden = d.choices.length >= STUDIO.maxChoices;
  };
  const read = () => {
    d.title = field('title').value;
    d.scene = field('scene').value;
    screen.querySelectorAll('[data-c]').forEach(inp => { d.choices[Number(inp.dataset.i)][inp.dataset.c] = inp.value; });
  };
  paintChoices();
  const pickToggle = (sel, v, on) => screen.querySelectorAll(sel).forEach(b => { const x = on(b.dataset.v ?? b.dataset.id); b.classList.toggle('on', x); b.setAttribute('aria-pressed', x); });

  const save = status => {
    read();
    const empty = !d.title.trim() && !d.scene.trim() && !d.choices.some(c => c.label.trim() || c.next.trim());
    if (empty) { toast('Write a few words first.', { ms: 1800 }); return null; }
    if (status === 'ready' && !d.author) {
      Sound.soft();
      const row = screen.querySelector('.st-author');
      row.classList.remove('shake'); void row.offsetWidth; row.classList.add('shake');
      row.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
      toast('Tap who wrote it, so the crew knows.', { ms: 2200 });
      return null;
    }
    const firstShare = status === 'ready' && !existing?.sharedAt;
    const saved = State.saveStory({ ...d, id: existing?.id || d.id, status: status === 'ready' ? 'ready' : (existing?.status || 'draft') });
    d.id = saved.id;
    if (firstShare) { Sound.levelUp(); FX.confetti(80); }
    else Sound.chime();
    return saved;
  };

  return actions(screen, {
    back: () => { read(); go('#/studio'); },
    author: b => { d.author = b.dataset.id; pickToggle('.st-author .chip', d.author, v => v === d.author); },
    bg: b => { d.bg = b.dataset.v; pickToggle('.st-bg .chip', d.bg, v => v === d.bg); },
    cast: b => {
      const v = b.dataset.v;
      if (d.cast.includes(v)) d.cast = d.cast.filter(x => x !== v);
      else if (d.cast.length < STUDIO.maxCast) d.cast.push(v);
      else { toast(`Up to ${STUDIO.maxCast} in a scene. Tap one to swap.`, { ms: 1800 }); return; }
      pickToggle('.st-cast .chip', null, x => d.cast.includes(x));
    },
    addChoice: () => { read(); if (d.choices.length < STUDIO.maxChoices) d.choices.push({ label: '', next: '' }); paintChoices(); screen.querySelector('.st-choice:last-child input')?.focus(); },
    dropChoice: b => { read(); d.choices.splice(Number(b.dataset.i), 1); paintChoices(); },
    save: () => { if (save('draft')) toast('Saved.', { ms: 1400 }); },
    try: () => { const s = save('draft'); if (s) go('#/studio/play/' + s.id); },
    share: () => { const s = save('ready'); if (s) { toast(`Shared! The crew can play “${esc(s.title || 'your story')}”.`); go('#/studio'); } },
    remove: async () => {
      if (await confirmBox({ title: 'Delete this story?', text: 'It can’t be brought back.', yes: 'Delete', no: 'Keep it', yesCls: 'pink' })) {
        State.removeStory(existing.id); go('#/studio');
      }
    },
  });
}

// ------------------------------------------------------------------ player
function player(root, id) {
  const st = State.get().studio.stories.find(x => x.id === id);
  if (!st) { go('#/studio'); return; }
  const lookup = castLookup();
  const rm = reducedMotion();
  const by = authorName(st);
  const X = [[50], [32, 68], [20, 50, 80]][Math.max(0, Math.min(3, st.cast.length) - 1)] || [];
  const castAt = (expr, move) => st.cast.map((who, i) => ({ who, x: X[i], expr, move }));
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
  let readOn = canSpeak && (() => { try { return readKey(READ_KEY) === '1'; } catch { return false; } })();

  const screen = el(`<main class="screen studio-play">
    <header class="topbar">
      <button class="icon-btn" data-act="back" aria-label="Back">${icon('back')}</button>
      <div class="title"><h1>${esc(st.title || 'Untitled')}</h1><div class="sub">${by ? `A story by ${esc(by)}` : 'A crew story'}</div></div>
      ${canSpeak ? `<button class="btn small white" data-act="read" aria-pressed="${readOn}">${icon('sound')} Read it to me</button>` : ''}
    </header>
    <div class="st-stage"></div>
  </main>`);
  root.appendChild(screen);
  const stage = screen.querySelector('.st-stage');
  const speak = text => {
    if (!readOn || !canSpeak) return;
    try { window.speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 0.95; window.speechSynthesis.speak(u); } catch { /* optional */ }
  };
  const panel = (expr, move) => `<div class="comic-panel bg-${esc(st.bg || 'home')}">${sceneSVG(st.bg || 'home')}<div class="cast">${actorsHTML(castAt(expr, rm ? null : move), lookup)}</div></div>`;
  const text = s => `<div class="st-words">${s.trim() ? esc(fillText(s, lookup)).replace(/\n/g, '<br>') : '<span class="muted">…</span>'}</div>`;

  function scene() {
    stage.innerHTML = `${panel('happy', null)}${text(st.scene)}
      ${st.choices.length ? `<h2 class="st-what">What happens?</h2><div class="st-picks">${st.choices.map((c, i) => `<button class="btn ${['pink', 'sky', 'mint'][i]} st-pick" data-act="pick" data-i="${i}">${esc(fillText(c.label || `Choice ${i + 1}`, lookup))}</button>`).join('')}</div>`
        : `<button class="btn huge pink" data-act="end">The end ${icon('next')}</button>`}`;
    speak(fillText(st.scene, lookup));
  }
  function outcome(i) {
    const c = st.choices[i];
    stage.innerHTML = `${panel('grin', 'bounce')}<p class="st-chose">${icon('sparkle')} ${esc(fillText(c.label || `Choice ${i + 1}`, lookup))}</p>${text(c.next || '')}
      <div class="row center-row"><button class="btn white" data-act="again">${icon('back')} Choose again</button><button class="btn huge pink" data-act="end">The end ${icon('next')}</button></div>`;
    speak(fillText(c.next || '', lookup));
  }
  function end() {
    Sound.levelUp();
    FX.confetti(60);
    stage.innerHTML = `<section class="panel yellow st-end pop-in">
      <h2>The end!</h2>
      ${by ? `<p class="st-by">A story by <b>${esc(by)}</b></p>` : ''}
      <div class="st-crew">${State.crewInOrder().map(p => avatarSVG(p.avatar, { expr: 'grin', cls: rm ? '' : 'mv-cheer' })).join('')}</div>
      <div class="row center-row"><button class="btn white" data-act="again">${icon('play')} Play again</button><button class="btn pink" data-act="back">${icon('book')} Story Studio</button></div>
    </section>`;
  }
  scene();
  const off = actions(screen, {
    back: () => go('#/studio'),
    pick: b => { Sound.whoosh(); outcome(Number(b.dataset.i)); },
    again: () => { Sound.whoosh(); scene(); },
    end,
    read: b => {
      readOn = !readOn;
      try { localStorage.setItem(READ_KEY, readOn ? '1' : '0'); } catch { /* private mode */ }
      b.setAttribute('aria-pressed', readOn);
      if (readOn) speak(stage.querySelector('.st-words')?.innerText || ''); else try { window.speechSynthesis.cancel(); } catch { /* optional */ }
    },
  });
  return () => { off(); if (canSpeak) try { window.speechSynthesis.cancel(); } catch { /* optional */ } };
}
