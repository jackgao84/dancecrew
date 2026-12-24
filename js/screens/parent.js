// Parent mode: log real-life points, edit rewards, set the weekly challenge,
// manage the crew and back up data (and, on the old address, pack it for the
// Family Hub village). Everything here sits behind the PIN.
import * as State from '../state.js';
import * as Sound from '../sound.js';
import * as R from '../rules.js';
import * as FX from '../fx.js';
import { avatarSVG } from '../avatar.js';
import { content } from '../data.js';
import { REWARD_ICONS } from '../content.js';
import { el, esc, icon, actions, go, toast, hideToast, modal, confirmBox, TYPE_ICON, TYPE_COLOR } from '../ui.js';
import { t, lang } from '../i18n.js';
import { TRACK, NOTES } from '../v3-config.js';
import * as Media from '../media.js';
import { editCard } from '../card-editor.js';
import { ratePicker } from '../train-ui.js';
import { cardHTML, showCard } from './thennow.js';
import { requirePin, parentUnlocked, touchParent, choosePin, lockParent } from './pin.js';
import { villageHome, pack, offerFile, PackError } from '../village-pack.js';

const TABS = ['log', 'training', 'rewards', 'challenge', 'crew', 'history', 'settings'];
const TAB_ICON = { log: 'star', training: 'sprout', rewards: 'gift', challenge: 'flag', crew: 'crew', history: 'clock', settings: 'gear' };
let selectedPid = null; // remembered while the app is open
let undoTicker = null;

export default function parent(root, tab = 'log') {
  if (!TABS.includes(tab)) tab = 'log';
  if (!parentUnlocked()) {
    requirePin().then(ok => (ok ? go('#/parent/' + tab) : go('#/home')));
    return;
  }
  const waiting = State.pendingSessions().length;
  const screen = el(`<main class="screen parent" lang="${lang()}">
    <header class="topbar">
      <div class="title"><h1>${icon('lock', '#9B6BFF', 'inline-ic')} ${esc(t('parentMode'))}</h1><div class="sub">${esc(State.get().gameName)}</div></div>
      <button class="btn small white" data-act="exit">${esc(t('lock'))}</button>
    </header>
    <nav class="ptabs" role="tablist">${TABS.map(x => `<button class="ptab ${x === tab ? 'on' : ''}" role="tab" aria-selected="${x === tab}" data-act="tab" data-tab="${x}">${icon(TAB_ICON[x])}<span>${esc(t('tab_' + x))}</span>${x === 'training' && waiting ? `<i class="ptab-badge" aria-label="${esc(t('waitingLine', { n: waiting }))}">${waiting}</i>` : ''}</button>`).join('')}</nav>
    <section class="pbody"></section>
  </main>`);
  root.appendChild(screen);
  const body = screen.querySelector('.pbody');
  const offBody = TAB_RENDER[tab](body);

  const offTop = actions(screen.querySelector('.topbar'), {
    exit: () => { lockParent(); go('#/home'); },
  });
  const offTabs = actions(screen.querySelector('.ptabs'), { tab: b => go('#/parent/' + b.dataset.tab) });
  // Any tap in parent mode keeps the session alive; an idle session re-locks.
  const guard = e => {
    if (!parentUnlocked()) {
      e.stopPropagation(); e.preventDefault();
      requirePin().then(ok => (ok ? go('#/parent/' + tab) : go('#/home')));
    } else touchParent();
  };
  screen.addEventListener('click', guard, true);
  return () => { offBody?.(); offTop(); offTabs(); screen.removeEventListener('click', guard, true); };
}

// ------------------------------------------------------------------ LOG
function renderLog(body) {
  const s = State.get();
  if (!State.player(selectedPid)) selectedPid = s.players[0].id;
  const today = R.dayKey();
  const types = ['firstAsk', 'words', 'kind', 'tryFirst', 'rewind'];
  const waiting = State.pendingSessions().length;
  body.innerHTML = `
    ${s.v3?.cardPrompt ? `<section class="panel yellow-l card-prompt">${icon('thennow')}<div><h2>${esc(t('cardPromptTitle'))}</h2><p>${esc(t('cardPromptText'))}</p></div>
      <div class="row"><button class="btn pink" data-act="firstCard">${icon('plus')} ${esc(t('cardPromptAdd'))}</button><button class="btn small white" data-act="laterCard">${esc(t('cardPromptLater'))}</button></div></section>` : ''}
    ${waiting ? `<button class="wait-line panel mint-l" data-act="training">${icon('sprout')}<b>${esc(t('waitingLine', { n: waiting }))}</b><span class="btn small mint">${esc(t('review'))} ${icon('next')}</span></button>` : ''}
    <h2>${esc(t('whoDidIt'))}</h2>
    <div class="who-row">${s.players.map(p => `
      <button class="who ${p.id === selectedPid ? 'on' : ''}" data-act="who" data-id="${p.id}" aria-pressed="${p.id === selectedPid}">
        <span class="who-av">${avatarSVG(p.avatar, { crop: 'head' })}</span>
        <b>${esc(p.name)}</b><small>${esc(t('ptsToday', { n: R.pointsOn(s, p.id, today) }))}</small>
      </button>`).join('')}</div>
    <button class="linkish add-note" data-act="addNote" aria-expanded="false" aria-controls="log-notes">${icon('pencil', null, 'inline-ic')} <span>${esc(t('addNote'))}</span></button>
    <div class="log-notes" id="log-notes" hidden>
    <label class="note-row"><span>${esc(t('noteLabel'))}</span><input class="field note-in" maxlength="140" placeholder="${esc(t('notePh'))}" autocomplete="off"></label>
    <label class="note-row practice-row"><span>${icon('sprout', null, 'inline-ic')} ${esc(t('practiceLabel'))}</span><input class="field practice-in" maxlength="${NOTES.practiceMax}" placeholder="${esc(t('practicePh'))}" autocomplete="off"></label>
    </div>
    <h2>${esc(t('whatHappened'))}</h2>
    <div class="type-grid">${types.map(ty => `
      <button class="type-btn ${TYPE_COLOR[ty]}" data-act="log" data-type="${ty}">
        ${icon(TYPE_ICON[ty])}
        <span><b>${esc(t('type_' + ty))}</b><small>${esc(t('hint_' + ty))}</small></span>
        ${ty === 'rewind' ? '<i class="x2-badge">x2</i>' : ''}
      </button>`).join('')}</div>
    <p class="muted small center">${esc(t('undoHint'))}</p>`;
  const note = body.querySelector('.note-in');
  const practice = body.querySelector('.practice-in');
  // Logging is two taps (who, then what). Both optional notes wait behind one link. Closing keeps what was
  // typed, and the link then says a note is ready, so nothing is ever attached unseen.
  const noteBox = body.querySelector('.log-notes'), noteLink = body.querySelector('.add-note');
  const showNotes = open => {
    noteBox.hidden = !open;
    noteLink.setAttribute('aria-expanded', open);
    noteLink.querySelector('span').textContent = t(open ? 'hideNote' : note.value.trim() || practice.value.trim() ? 'noteReady' : 'addNote');
  };

  return actions(body, {
    addNote: () => { const open = noteBox.hidden; showNotes(open); if (open) note.focus(); },
    training: () => go('#/parent/training'),
    firstCard: async () => { const c = await editCard({}); if (c) go('#/parent/log'); },
    laterCard: () => { State.dismissCardPrompt(); go('#/parent/log'); },
    who: b => {
      selectedPid = b.dataset.id;
      body.querySelectorAll('.who').forEach(w => { const on = w.dataset.id === selectedPid; w.classList.toggle('on', on); w.setAttribute('aria-pressed', on); });
    },
    log: b => {
      const type = b.dataset.type;
      const res = State.addEntry(selectedPid, type, note.value);
      if (practice.value.trim()) State.setPracticeNote(res.entry.id, practice.value); // v3: "What I practised"
      const p = res.player;
      // Instant feedback (sound + overlay) happens synchronously inside this tap.
      FX.celebratePoint(p, res.entry, State.unlockedMoves(p), res);
      if (res.lvAfter > res.lvBefore) FX.celebrateLevelUp(p, res.lvAfter, res.unlocks);
      if (res.newChapter) FX.celebrateChapter(res.newChapter, content.story[res.newChapter - 1]?.title || '');
      if (res.challengeDone) FX.showcase(State.get().players, { sub: `+${State.get().challenge.bonus} XP to the Crew Pot` });
      note.value = '';
      practice.value = '';
      showNotes(false);
      showUndo(res.entry, p.name, () => go('#/parent/log'));
      // refresh the "pts today" counters
      const who = body.querySelector(`.who[data-id="${p.id}"] small`);
      if (who) who.textContent = t('ptsToday', { n: R.pointsOn(State.get(), p.id, R.dayKey()) });
    },
  });
}

function showUndo(entry, name, after) {
  clearInterval(undoTicker);
  const left = () => Math.max(0, Math.ceil((entry.ts + R.UNDO_WINDOW_MS - Date.now()) / 1000));
  const node = toast(`${esc(t('logged', { name }))} · <span class="cd">${left()}s</span>`, {
    ms: R.UNDO_WINDOW_MS,
    action: {
      label: t('undo'),
      fn: () => {
        clearInterval(undoTicker);
        if (State.undoEntry(entry.id)) { Sound.soft(); toast(esc(t('undone'))); after?.(); }
      },
    },
  });
  undoTicker = setInterval(() => {
    const cd = node.querySelector('.cd');
    if (!cd || !document.body.contains(node)) return clearInterval(undoTicker);
    cd.textContent = left() + 's';
    if (left() <= 0) { clearInterval(undoTicker); hideToast(); }
  }, 1000);
}

// ------------------------------------------------------------------ REWARDS
function renderRewards(body) {
  const s = State.get();
  const reds = [...s.redemptions].reverse().slice(0, 8);
  body.innerHTML = `
    <div class="panel white">
      <h2>${esc(t('rewardsTitle'))}</h2>
      <p class="muted">${esc(t('rewardsHint'))}</p>
      <div class="reward-list">${s.rewards.map(r => `
        <div class="reward-row"><span class="r-ic">${esc(r.icon)}</span><span class="r-name">${esc(r.name)}</span>
        <span class="tag">${icon('star')} ${r.cost}</span>
        <button class="btn small white" data-act="edit" data-id="${r.id}">${icon('pencil')} ${esc(t('edit'))}</button></div>`).join('')}
      </div>
      <button class="btn mint" data-act="add">${icon('plus')} ${esc(t('addReward'))}</button>
    </div>
    <div class="panel mint-l">
      <h3>${esc(t('recentCashIns'))}</h3>
      ${reds.length ? `<ul class="plain">${reds.map(r => `<li>${esc(r.icon)} <b>${esc(State.player(r.pid)?.name || '')}</b> — ${esc(r.name)} <span class="muted small">(${new Date(r.ts).toLocaleDateString(lang())})</span></li>`).join('')}</ul>` : `<p class="muted">${esc(t('none'))}</p>`}
    </div>`;
  return actions(body, {
    add: () => editReward(null, () => go('#/parent/rewards')),
    edit: b => editReward(s.rewards.find(r => r.id === b.dataset.id), () => go('#/parent/rewards')),
  });
}

function editReward(r, after) {
  const draft = r ? { ...r } : { id: null, icon: '⭐', name: '', cost: 5 };
  const m = modal(`
    <h2>${esc(r ? t('edit') : t('addReward'))}</h2>
    <label class="lbl">${esc(t('rewardName'))}<input class="field" maxlength="60" value="${esc(draft.name)}"></label>
    <div class="lbl">${esc(t('stars'))}
      <div class="stepper"><button class="icon-btn" data-a="minus" aria-label="-">${icon('minus')}</button><b class="st-val">${draft.cost}</b><button class="icon-btn" data-a="plus" aria-label="+">${icon('plus')}</button></div></div>
    <div class="lbl">${esc(t('icon'))}<div class="emoji-grid">${REWARD_ICONS.map(i => `<button class="emoji ${i === draft.icon ? 'on' : ''}" data-a="icon" data-v="${i}">${i}</button>`).join('')}</div></div>
    <div class="row between">
      ${r ? `<button class="btn small white" data-a="remove">${icon('trash')} ${esc(t('remove'))}</button>` : '<span></span>'}
      <div class="row"><button class="btn white" data-a="cancel">${esc(t('cancel'))}</button><button class="btn mint" data-a="save">${esc(t('save'))}</button></div>
    </div>`);
  const name = m.el.querySelector('input');
  const val = m.el.querySelector('.st-val');
  m.el.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    Sound.tap();
    const a = b.dataset.a;
    if (a === 'minus') { draft.cost = Math.max(1, draft.cost - 1); val.textContent = draft.cost; }
    if (a === 'plus') { draft.cost = Math.min(99, draft.cost + 1); val.textContent = draft.cost; }
    if (a === 'icon') { draft.icon = b.dataset.v; m.el.querySelectorAll('.emoji').forEach(x => x.classList.toggle('on', x === b)); }
    if (a === 'cancel') m.close();
    if (a === 'save') {
      if (!name.value.trim()) { name.classList.add('shake'); setTimeout(() => name.classList.remove('shake'), 500); return; }
      State.saveReward({ ...draft, name: name.value });
      m.close(); after();
    }
    if (a === 'remove') {
      m.close();
      if (await confirmBox({ title: esc(t('remove')) + '?', text: esc(draft.name), yes: t('remove'), no: t('cancel'), yesCls: 'pink' })) { State.removeReward(draft.id); after(); }
    }
  });
}

// ------------------------------------------------------------------ CHALLENGE
function renderChallenge(body) {
  const s = State.get();
  const c = { ...s.challenge };
  const prog = R.challengeProgress(s);
  const done = s.challenge.doneWeek === R.weekKey();
  const typeLabel = ty => (ty === 'any' ? t('any') : t('type_' + ty));
  body.innerHTML = `
    <div class="panel pink-l">
      <h2>${esc(t('thisWeek'))}</h2>
      <div class="meter" style="--p:${Math.min(1, prog.count / Math.max(1, prog.target))};--fill:var(--sky)"><i></i></div>
      <p><b>${esc(t('weekProgress', { n: prog.count, t: prog.target }))}</b> — ${esc(typeLabel(s.challenge.type))}${done ? ` · <b>${esc(t('completed'))}</b>` : ''}</p>
    </div>
    <div class="panel white">
      <h2>${esc(t('challengeTitle'))}</h2>
      <p class="muted">${esc(t('challengeHint'))}</p>
      <div class="lbl">${esc(t('count'))}<div class="chips">${R.CHALLENGE_TYPES.map(ty => `<button class="chip ${c.type === ty ? 'on' : ''}" data-act="type" data-v="${ty}">${esc(typeLabel(ty))}</button>`).join('')}</div></div>
      <div class="lbl">${esc(t('target'))}<div class="stepper"><button class="icon-btn" data-act="tminus" aria-label="-">${icon('minus')}</button><b class="st-val tv">${c.target}</b><button class="icon-btn" data-act="tplus" aria-label="+">${icon('plus')}</button></div></div>
      <div class="lbl">${esc(t('bonus'))}<div class="chips">${[50, 100, 150, 200].map(b => `<button class="chip ${c.bonus === b ? 'on' : ''}" data-act="bonus" data-v="${b}">+${b} XP</button>`).join('')}</div></div>
      <button class="btn grape" data-act="save">${icon('check')} ${esc(t('saveChallenge'))}</button>
    </div>`;
  const tv = body.querySelector('.tv');
  const pick = (sel, v) => body.querySelectorAll(sel).forEach(x => x.classList.toggle('on', x.dataset.v === String(v)));
  return actions(body, {
    type: b => { c.type = b.dataset.v; pick('[data-act=type]', c.type); },
    bonus: b => { c.bonus = Number(b.dataset.v); pick('[data-act=bonus]', c.bonus); },
    tminus: () => { c.target = Math.max(1, c.target - 1); tv.textContent = c.target; },
    tplus: () => { c.target = Math.min(99, c.target + 1); tv.textContent = c.target; },
    save: () => {
      const won = State.setChallenge(c);
      toast(esc(t('challengeSaved')));
      if (won) FX.showcase(State.get().players, { sub: `+${c.bonus} XP to the Crew Pot` });
      go('#/parent/challenge');
    },
  });
}

// ------------------------------------------------------------------ CREW
function renderCrew(body) {
  const s = State.get();
  body.innerHTML = `<div class="panel white"><h2>${esc(t('crewTitle'))}</h2>
    <div class="crew-list">${s.players.map(p => `
      <div class="crew-line">
        <span class="who-av">${avatarSVG(p.avatar, { crop: 'head' })}</span>
        <div class="cl-main">
          <input class="field" data-id="${p.id}" maxlength="20" value="${esc(p.name)}" aria-label="${esc(t('name'))}">
          <small>${esc(t('role_' + p.role))} · ${esc(t('level', { n: State.level(p) }))} · ${p.xp} XP · ${p.stars} ★ · ${p.tickets || 0} ${esc(t('tickets'))}</small>
        </div>
        <button class="btn small pink" data-act="design" data-id="${p.id}">${icon('shirt')} ${esc(t('designLook'))}</button>
      </div>`).join('')}</div></div>`;
  body.querySelectorAll('input[data-id]').forEach(inp => {
    inp.addEventListener('change', () => { State.renamePlayer(inp.dataset.id, inp.value); Sound.chime(); });
  });
  return actions(body, { design: b => go('#/closet/' + b.dataset.id) });
}

// ------------------------------------------------------------------ HISTORY
function renderHistory(body) {
  const s = State.get();
  const items = R.activeLog(s).slice().sort((a, b) => b.ts - a.ts).slice(0, 50);
  const paint = () => {
    const now = Date.now();
    body.innerHTML = `<div class="panel white"><h2>${esc(t('historyTitle'))}</h2><p class="muted">${esc(t('historyHint'))}</p>
      ${items.length ? `<ul class="hist">${items.map(e => {
        const p = State.player(e.pid);
        const canUndo = State.canUndo(e, now);
        return `<li>
          <span class="h-ic ${TYPE_COLOR[e.type]}">${icon(TYPE_ICON[e.type])}</span>
          <span class="h-main"><b>${esc(p?.name || '')}</b> · ${esc(t('type_' + e.type))}${e.note ? ` — “${esc(e.note)}”` : ''}
          ${e.practice ? `<span class="h-practice">${icon('sprout', null, 'inline-ic')} ${esc(t('practiced', { text: e.practice }))}</span>` : ''}
          <small>${new Date(e.ts).toLocaleString(lang(), { weekday: 'short', hour: 'numeric', minute: '2-digit' })} · +${e.xp} XP</small></span>
          <span class="h-btns">${canUndo ? `<button class="btn small white" data-act="undo" data-id="${e.id}">${esc(t('undo'))}</button>` : ''}
          <button class="btn small white" data-act="practice" data-id="${e.id}" aria-label="${esc(t('addPracticeNote'))}">${icon('sprout')}${e.practice ? icon('pencil') : icon('plus')}</button></span>
        </li>`;
      }).join('')}</ul>` : `<p class="muted">${esc(t('none'))}</p>`}</div>`;
  };
  paint();
  const off = actions(body, {
    undo: b => { if (State.undoEntry(b.dataset.id)) { Sound.soft(); toast(esc(t('undone'))); } go('#/parent/history'); },
    practice: b => practiceNoteModal(State.get().log.find(e => e.id === b.dataset.id), () => go('#/parent/history')),
  });
  const timer = setInterval(() => { if (items.some(e => State.canUndo(e))) paint(); }, 5000);
  return () => { off(); clearInterval(timer); };
}

/** v3: attach (or edit) a short "What I practised" note on any point, any time. Never touches XP. */
function practiceNoteModal(entry, after) {
  if (!entry) return;
  const m = modal(`<h2>${icon('sprout', null, 'inline-ic')} ${esc(t('practiceNote'))}</h2>
    <p class="muted">${esc(State.player(entry.pid)?.name || '')} · ${esc(t('type_' + entry.type))}</p>
    <label class="lbl">${esc(t('practiceLabel'))}<input class="field" maxlength="${NOTES.practiceMax}" value="${esc(entry.practice || '')}" placeholder="${esc(t('practicePh'))}" autocomplete="off"></label>
    <div class="row"><button class="btn white" data-a="cancel">${esc(t('cancel'))}</button><button class="btn mint" data-a="save">${esc(t('save'))}</button></div>`);
  m.el.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'cancel') m.close();
    if (a === 'save') { State.setPracticeNote(entry.id, m.el.querySelector('input').value); Sound.chime(); m.close(); after(); }
  });
}

// ------------------------------------------------------------------ SETTINGS
function renderSettings(body) {
  const s = State.get();
  const last = s.lastBackup ? new Date(s.lastBackup).toLocaleDateString(lang()) : t('never');
  const village = villageHome();
  let packed = null; // the last "Pack for the village" file, until it's saved
  body.innerHTML = `
    <div class="settings-grid">
      <div class="panel white">
        <h3>${esc(t('sound'))}</h3>
        <div class="seg"><button class="chip ${s.sound ? 'on' : ''}" data-act="sound" data-v="1">${esc(t('on'))}</button><button class="chip ${!s.sound ? 'on' : ''}" data-act="sound" data-v="0">${esc(t('off'))}</button></div>
        <label class="lbl">${esc(t('gameName'))}<input class="field" data-key="gameName" maxlength="28" value="${esc(s.gameName)}"></label>
        <label class="lbl">${esc(t('crewName'))}<input class="field" data-key="crewName" maxlength="28" value="${esc(s.crewName)}"></label>
        <button class="btn grape" data-act="pin">${icon('lock')} ${esc(t('changePin'))}</button>
      </div>
      <div class="panel sky-l">
        <h3>${esc(t('backup'))}</h3>
        <p>${esc(t('backupHint'))}</p>
        <p class="small"><b>${esc(t('lastBackup', { when: last }))}</b></p>
        <p class="small backup-clips">${icon('camera', null, 'inline-ic')} ${esc(t('backupClips'))}</p>
        <div class="row"><button class="btn mint" data-act="export">${icon('download')} ${esc(t('exportBtn'))}</button>
        <button class="btn white" data-act="import">${icon('upload')} ${esc(t('importBtn'))}</button></div>
        <input type="file" accept="application/json,.json" hidden>
        <p class="small muted">${esc(t('installTip'))}</p>
      </div>
      <div class="panel grape-l arcade-settings">
        <h3>${esc(t('capLabel'))}</h3>
        <div class="chips">${R.CAP_OPTIONS.map(m => `<button class="chip ${s.arcade.capMin === m ? 'on' : ''}" data-act="cap" data-v="${m}">${esc(t('minutes', { n: m }))}</button>`).join('')}</div>
        <p class="small muted">${esc(t('capHint'))}</p>
        <h3>${esc(t('windDownLabel'))}</h3>
        <div class="chips">${R.WIND_DOWN_OPTIONS.map(w => `<button class="chip ${s.arcade.windDown === w ? 'on' : ''}" data-act="wind" data-v="${w}">${w === 'off' ? esc(t('off')) : w}</button>`).join('')}</div>
        <p class="small muted">${esc(t('windDownHint'))}</p>
        <button class="linkish" data-act="tune">${esc(t('tune'))}</button>
      </div>
      <div class="panel mint-l clips-panel">
        <h3>${icon('camera', null, 'inline-ic')} ${esc(t('clipsTitle'))}</h3>
        <p class="small">${esc(t('clipsHint'))}</p>
        <div class="clips-usage" aria-live="polite"><p class="muted small">…</p></div>
        <ul class="clip-list plain"></ul>
        <button class="btn mint" data-act="exportClips">${icon('download')} ${esc(t('exportClips'))}</button>
      </div>
      ${village ? '' : `<div class="panel yellow-l village-move">
        <h3>${icon('home', '#5EE0B0', 'inline-ic')} ${esc(t('villageTitle'))}</h3>
        <p class="small">${esc(t('villageHint'))}</p>
        <button class="btn mint" data-act="pack">${icon('download')} ${esc(t('villagePack'))}</button>
        <div class="vm-out" aria-live="polite"></div>
      </div>`}
      <div class="panel orange-l">
        <h3>${esc(t('startOver'))}</h3>
        <p class="small">${esc(t('startOverHint'))}</p>
        <button class="btn small white" data-act="erase">${icon('trash')} ${esc(t('erase'))}</button>
      </div>
    </div>`;
  body.querySelectorAll('input[data-key]').forEach(inp => inp.addEventListener('change', () => {
    if (inp.value.trim()) { State.setSetting(inp.dataset.key, inp.value.trim().slice(0, 28)); Sound.chime(); }
  }));
  const file = body.querySelector('input[type=file]');
  file.addEventListener('change', async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    const text = await f.text();
    if (!(await confirmBox({ title: esc(t('importBtn')), text: esc(t('importWarn')), yes: t('yes'), no: t('cancel'), yesCls: 'pink' }))) return;
    try {
      State.importJSON(text);
      Sound.setEnabled(State.get().sound);
      toast(esc(t('importOk')));
      go('#/parent/settings');
    } catch {
      toast(esc(t('importBad')));
    }
  });
  let alive = true;
  const fillClips = async () => {
    const u = await Media.usage().catch(() => null);
    if (!alive || !u) return;
    const usage = body.querySelector('.clips-usage');
    usage.innerHTML = `<p><b>${esc(t('clipsUsage', { n: u.count, used: Media.formatMB(u.bytes), cap: Media.formatMB(u.capBytes) }))}</b></p>
      <div class="track-meter sm" role="img" aria-label="${esc(Media.formatMB(u.bytes))}"><i class="tm-done" style="--p:${Math.min(1, u.bytes / u.capBytes)}"></i></div>
      ${u.site ? `<p class="small muted">${esc(t('siteUsage', { used: Media.formatMB(u.site.usage) }))}</p>` : ''}
      ${u.count ? `<p class="small">${esc(t(u.persisted ? 'keptSafe' : 'notKeptSafe'))}</p>` : ''}`;
    body.querySelector('.clip-list').innerHTML = u.list.length ? u.list.map(m => {
      const o = State.mediaOwner(m.id);
      return `<li class="clip-row" data-id="${esc(m.id)}"><span class="clip-ic">${icon(m.kind === 'photo' ? 'photo' : 'camera')}</span>
        <span class="clip-text"><b>${o ? `${esc(o.who)} · ${esc(t('slot_' + o.slot))}` : esc(t('clipUnused'))}</b>
        <small>${o ? esc(o.what) + ' · ' : ''}${esc(Media.formatMB(m.size))}${m.duration ? ` · ${Math.round(m.duration)} s` : ''} · ${new Date(m.created).toLocaleDateString(lang())}</small></span>
        <button class="btn small white" data-act="delClip" data-id="${esc(m.id)}">${icon('trash')} ${esc(t('deleteClip'))}</button></li>`;
    }).join('') : `<li class="muted small">${esc(t('clipsNone'))}</li>`;
  };
  fillClips();
  const off = actions(body, {
    exportClips: () => exportClips(),
    delClip: async b => {
      const id = b.dataset.id;
      const onlyNow = State.isOnlyNow(id); // a finished track keeps a Now: a rating takes the clip's place
      if (!(await confirmBox({ title: esc(t('deleteClip')) + '?', text: esc(t(onlyNow ? 'deleteNowQ' : 'deleteClipQ')), yes: t(onlyNow ? 'deleteNowYes' : 'deleteClip'), no: t('cancel'), yesCls: 'pink' }))) return;
      const rating = onlyNow ? await ratePicker({ title: t('rateInstead'), who: State.mediaOwner(id)?.what || '' }) : null;
      if (!State.forgetMedia(id, { rating })) { toast(esc(t('clipKept'))); return; }
      await Media.deleteMedia(id).catch(() => {});
      toast(esc(t('clipDeleted')));
      fillClips();
    },
    sound: b => { State.setSetting('sound', b.dataset.v === '1'); Sound.setEnabled(State.get().sound); go('#/parent/settings'); },
    pin: async () => {
      if (!(await requirePin({ fresh: true }))) return;
      const pin = await choosePin();
      if (pin) { State.setPin(pin); toast(esc(t('pinSaved'))); }
    },
    export: () => exportBackup(() => go('#/parent/settings')),
    pack: async b => { packed = await packForVillage(b, body.querySelector('.vm-out')); },
    saveFile: b => { if (packed) saveForVillage(b, packed); },
    import: () => file.click(),
    cap: b => { State.setArcade({ capMin: Number(b.dataset.v) }); toast(esc(t('arcadeSaved'))); go('#/parent/settings'); },
    wind: b => { State.setArcade({ windDown: b.dataset.v }); toast(esc(t('arcadeSaved'))); go('#/parent/settings'); },
    tune: () => go('#/calibrate/' + encodeURIComponent('/parent/settings')),
    erase: () => eraseFlow(),
  });
  return () => { alive = false; off(); };
}

/** Clips and photos, separately from the backup: the share sheet on iPad (→ Save to Files), downloads elsewhere. */
async function exportClips() {
  const list = await Media.listMedia().catch(() => []);
  if (!list.length) { toast(esc(t('exportClipsNone'))); return; }
  const ext = type => ({ 'video/quicktime': 'mov', 'video/mp4': 'mp4', 'video/webm': 'webm', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/gif': 'gif', 'image/webp': 'webp' }[type] || (type.split('/')[1] || 'bin'));
  const safe = v => String(v || '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 30) || 'clip';
  const files = [];
  for (const m of list) {
    const rec = await Media.getMedia(m.id);
    if (!rec) continue;
    const o = State.mediaOwner(m.id);
    const name = `${R.dayKey(m.created)}-${safe(o?.who)}-${safe(o?.what)}-${o ? o.slot : 'clip'}.${ext(rec.type)}`;
    files.push(new File([rec.blob], name, { type: rec.type }));
  }
  try {
    if (navigator.canShare?.({ files }) && navigator.maxTouchPoints > 1) { await navigator.share({ files, title: t('exportClips') }); return; }
  } catch (e) {
    if (e?.name === 'AbortError') return;
  }
  for (const f of files) {
    const url = URL.createObjectURL(f);
    const a = el(`<a href="${url}" download="${esc(f.name)}"></a>`);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    await new Promise(r => setTimeout(r, 300));
  }
}

async function exportBackup(after) {
  const json = State.exportJSON();
  const name = `crew-backup-${R.dayKey()}.json`;
  const blob = new Blob([json], { type: 'application/json' });
  let shared = false;
  try {
    const f = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [f] }) && /iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) {
      await navigator.share({ files: [f], title: name });
      shared = true;
    }
  } catch (e) {
    if (e?.name === 'AbortError') return;
  }
  if (!shared) {
    const url = URL.createObjectURL(blob);
    const a = el(`<a href="${url}" download="${name}"></a>`);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  State.mutate(s => { s.lastBackup = Date.now(); });
  after?.();
}

// ------------------------------------------------------------------ MOVING TO THE VILLAGE
// Only on the game's old address: "Pack for the village" makes one file of everything saved here, which the
// village's "Bring in old progress" reads. js/village-pack.js is the village's own module, copied byte for
// byte; it only reads storage.
const packMessage = e => (e instanceof PackError ? e.message : t('villageError'));

async function packForVillage(btn, out) {
  btn.disabled = true;
  out.innerHTML = `<p class="small"><b>${esc(t('villagePacking'))}</b></p>`;
  try {
    const r = await pack({ kind: 'move' });
    if (!r) { out.innerHTML = `<p class="small"><b>${esc(t('villageNothing'))}</b></p>`; return null; }
    out.innerHTML = `<p class="small"><b>${esc(t('villagePacked'))}</b></p>
      <ul class="plain">${r.games.map(g => `<li><b>${esc(g.name)}</b>: ${esc(g.summary)}</li>`).join('')}</ul>
      <div class="row"><button class="btn mint" data-act="saveFile">${icon('download')} ${esc(t('villageSave'))}</button></div>
      <p class="small vm-msg" role="status"></p>`;
    return r;
  } catch (e) {
    console.warn('Pack', e);
    out.innerHTML = `<p class="small"><b>${esc(packMessage(e))}</b></p>`;
    return null;
  } finally {
    btn.disabled = false;
  }
}

// Called straight from the tap: the iPad only opens the share sheet (Save to Files) from one.
function saveForVillage(btn, r) {
  const msg = btn.closest('.vm-out').querySelector('.vm-msg');
  msg.textContent = '';
  offerFile(r.blob, r.name).then(how => {
    if (how === 'cancelled') return; // the button stays for another go
    btn.closest('.row').remove();
    msg.textContent = t('villageSaved');
  }, e => {
    console.warn('Save', e);
    msg.textContent = packMessage(e);
  });
}

function eraseFlow() {
  const m = modal(`<h2>${esc(t('startOver'))}</h2><p>${esc(t('startOverHint'))}</p>
    <label class="lbl">${esc(t('eraseConfirm'))}<input class="field" autocapitalize="characters" autocomplete="off"></label>
    <div class="row"><button class="btn white" data-a="no">${esc(t('cancel'))}</button><button class="btn pink" data-a="yes" disabled>${esc(t('erase'))}</button></div>`);
  const inp = m.el.querySelector('input');
  const yes = m.el.querySelector('[data-a=yes]');
  inp.addEventListener('input', () => { yes.disabled = inp.value.trim().toUpperCase() !== 'ERASE'; });
  m.el.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'no') m.close();
    if (a === 'yes' && !yes.disabled) {
      yes.disabled = true;
      Media.eraseAllMedia().finally(() => { State.eraseAll(); lockParent(); location.hash = ''; location.reload(); });
    }
  });
}

const TAB_RENDER = { log: renderLog, training: renderTraining, rewards: renderRewards, challenge: renderChallenge, crew: renderCrew, history: renderHistory, settings: renderSettings };

// ------------------------------------------------------------------ TRAINING (v3)
// Batch confirm practice, per-track reward mode, more time, finish now. Nothing here can lower
// progress: there is no reject, and a track with practice logged can't be removed.
function renderTraining(body) {
  const s = State.get();
  const pending = State.pendingSessions();
  const picked = new Set(pending.map(x => x.session.id)); // everything starts ticked
  const groups = [];
  for (const x of pending) {
    const g = groups.find(y => y.track.id === x.track.id);
    if (g) g.items.push(x); else groups.push({ track: x.track, player: x.player, items: [x] });
  }
  const tracks = s.tracks.filter(tr => State.player(tr.pid) && (!tr.done || R.trackPending(tr)))
    .sort((a, b) => Number(a.done) - Number(b.done) || b.created - a.created);
  const day = d => new Date(d + 'T12:00:00').toLocaleDateString(lang(), { weekday: 'short', day: 'numeric', month: 'short' });
  body.innerHTML = `
    <div class="panel white waiting-panel">
      <h2>${icon('clock')} ${esc(t('waitingTitle'))}</h2>
      ${groups.length ? `<p class="muted small">${esc(t('waitingHint'))}</p>
        ${groups.map(g => `<div class="wait-group">
          <h3><span class="who-av sm">${avatarSVG(g.player.avatar, { crop: 'head' })}</span> ${esc(g.player.name)} · ${esc(g.track.goal)}</h3>
          <div class="wait-items">${g.items.map(x => `<button class="wait-item on" data-act="pick" data-id="${x.session.id}" aria-pressed="true">
            <span class="tick">${icon('check')}</span>${esc(day(x.session.day))}</button>`).join('')}</div></div>`).join('')}
        <button class="btn huge mint confirm-btn" data-act="confirm">${icon('check')} <span>${esc(t('confirmN', { n: picked.size }))}</span></button>`
      : `<p class="muted">${esc(t('nothingWaiting'))}</p>`}
    </div>
    <div class="panel white tracks-panel">
      <h2>${icon('sprout')} ${esc(t('tracksTitle'))}</h2>
      <p class="muted small">${esc(t('tracksHint'))}</p>
      ${tracks.length ? tracks.map(tr => trackRow(tr)).join('') : `<p class="muted">${esc(t('noTracks'))}</p>`}
      <p class="small muted">${esc(t('rewardHint', { n: TRACK.starsPerSession }))}</p>
    </div>
    <div class="cards-host"></div>`;
  const confirmBtn = body.querySelector('.confirm-btn span');
  const offCards = renderCardsPanel(body.querySelector('.cards-host'));
  const off = actions(body, {
    pick: b => {
      const id = b.dataset.id;
      if (picked.has(id)) picked.delete(id); else picked.add(id);
      b.classList.toggle('on', picked.has(id));
      b.setAttribute('aria-pressed', picked.has(id));
      confirmBtn.textContent = t('confirmN', { n: picked.size });
    },
    confirm: () => {
      if (!picked.size) return;
      const res = State.confirmSessions([...picked]);
      Sound.star(); FX.confetti(50);
      const starLines = res.tracks.map(x => {
        const tr = State.trackById(x.id);
        return tr.reward === 'stars' ? t('starsFor', { n: x.n, name: State.player(x.pid)?.name || '' }) : '';
      }).filter(Boolean);
      toast(esc([t('confirmedN', { n: res.confirmed }), ...starLines].join(' · ')));
      go('#/parent/training');
    },
    reward: b => { State.setTrackReward(b.dataset.id, b.dataset.v); Sound.chime(); go('#/parent/training'); },
    week: b => { if (State.addTrackWeek(b.dataset.id)) toast(esc(t('weekAdded'))); go('#/parent/training'); },
    finish: b => {
      const tr = State.trackById(b.dataset.id);
      if (!R.trackConfirmed(tr)) { toast(esc(t('finishNeeds'))); return; }
      State.finishEarly(tr.id);
      toast(esc(t('finishNowDone', { name: State.player(tr.pid)?.name || '' })));
      go('#/parent/training');
    },
    words: b => editTrackWords(State.trackById(b.dataset.id), () => go('#/parent/training')),
    remove: async b => {
      if (await confirmBox({ title: esc(t('removeTrack')) + '?', text: esc(t('removeTrackQ')), yes: t('removeTrack'), no: t('cancel'), yesCls: 'pink' })) {
        State.removeTrack(b.dataset.id);
        go('#/parent/training');
      }
    },
  });
  return () => { off(); offCards?.(); };
}

function trackRow(tr) {
  const p = State.player(tr.pid);
  const pr = R.trackProgress(tr);
  const mode = m => `<button class="chip ${tr.reward === m ? 'on' : ''}" data-act="reward" data-id="${tr.id}" data-v="${m}" aria-pressed="${tr.reward === m}">${esc(t(m === 'stars' ? 'rewardStars' : 'rewardRecognition'))}</button>`;
  return `<div class="track-row" data-track="${tr.id}">
    <div class="tr-head"><span class="who-av sm">${avatarSVG(p.avatar, { crop: 'head' })}</span>
      <span class="tr-title"><span><b>${esc(p.name)}</b> · ${esc(tr.goal)}${tr.done ? ` <span class="tag">${esc(t('finished'))}</span>` : ''}</span><small>${pr.confirmed} / ${pr.target}${pr.pending ? ` · ${pr.pending} waiting` : ''} · ${esc(tr.how)}</small></span></div>
    <div class="track-meter sm" role="img" aria-label="${pr.confirmed} of ${pr.target}"><i class="tm-done" style="--p:${pr.frac}"></i><i class="tm-wait" style="--s:${pr.frac};--p:${pr.pendingFrac}"></i></div>
    ${tr.done ? '' : `<div class="lbl">${esc(t('rewardMode'))}<div class="chips">${mode('recognition')}${mode('stars')}</div></div>
    <div class="row tr-actions">
      <button class="btn small white" data-act="words" data-id="${tr.id}">${icon('pencil')} ${esc(t('editWords'))}</button>
      ${(tr.extraWeeks || 0) < TRACK.maxExtraWeeks ? `<button class="btn small white" data-act="week" data-id="${tr.id}">${icon('plus')} ${esc(t('addWeek'))}</button>` : ''}
      ${!tr.readyEarly && !R.trackReady(tr) ? `<button class="btn small white" data-act="finish" data-id="${tr.id}">${icon('check')} ${esc(t('finishNow'))}</button>` : ''}
      ${tr.sessions.length ? '' : `<button class="btn small white" data-act="remove" data-id="${tr.id}">${icon('trash')} ${esc(t('removeTrack'))}</button>`}
    </div>`}
  </div>`;
}

function editTrackWords(tr, after) {
  const m = modal(`<h2>${esc(t('editWords'))}</h2>
    <label class="lbl">${esc(t('goalLabel'))}<input class="field" data-k="goal" maxlength="${TRACK.goalMax}" value="${esc(tr.goal)}"></label>
    <label class="lbl">${esc(t('howLabel'))}<textarea class="field" data-k="how" rows="2" maxlength="${TRACK.planMax}">${esc(tr.how)}</textarea></label>
    <div class="row"><button class="btn white" data-a="cancel">${esc(t('cancel'))}</button><button class="btn mint" data-a="save">${esc(t('save'))}</button></div>`);
  m.el.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'cancel') m.close();
    if (a === 'save') {
      State.editTrack(tr.id, { goal: m.el.querySelector('[data-k=goal]').value, how: m.el.querySelector('[data-k=how]').value });
      Sound.chime(); m.close(); after();
    }
  });
}

// Then → Now cards for every player (grown-ups add, edit, remove; "Show me" replays them).
function renderCardsPanel(host) {
  const s = State.get();
  const cards = [...s.thenNow].sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
  host.innerHTML = `<div class="panel white cards-panel">
    <h2>${icon('thennow')} ${esc(t('cardsTitle'))}</h2>
    <p class="muted small">${esc(t('cardsHint'))}</p>
    <button class="btn pink" data-act="addCard">${icon('plus')} ${esc(t('addCard'))}</button>
    ${cards.length ? State.crewInOrder().filter(p => cards.some(c => c.pid === p.id)).map(p => `<h3 class="cards-who"><span class="who-av sm">${avatarSVG(p.avatar, { crop: 'head' })}</span> ${esc(p.name)}</h3>
      <div class="tn-cards">${cards.filter(c => c.pid === p.id).map(c => cardHTML(c)).join('')}</div>`).join('') : `<p class="muted">${esc(t('noCards'))}</p>`}
  </div>`;
  return actions(host, {
    addCard: async () => { if (await editCard({})) go('#/parent/training'); },
    edit: async b => { const r = await editCard({ card: State.get().thenNow.find(c => c.id === b.dataset.id) }); if (r) go('#/parent/training'); },
    show: b => showCard(State.get().thenNow.find(c => c.id === b.dataset.id)),
  });
}
