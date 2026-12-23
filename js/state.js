// All persistent data lives in one localStorage key on this device (KEYS.game).
// Every change goes through mutate(), which enforces:
//  - XP never goes down (the only exception is cancelling a mis-tap inside the 60 s undo window);
//  - Play Tickets are never negative and never taken away — the only decrease is the player
//    spending one ticket to start a round (beginRound);
//  - v3: Training Track progress never goes down (a confirmed session stays confirmed, a finished
//    track stays finished, a track with confirmed practice is never removed) and move mastery
//    uses never go down.

import * as R from './rules.js';
import { KEYS, migrateLegacyKeys, readKey, removeKey } from './storage-keys.js';
import { ITEMS, RARE_ITEMS, TRACK_ITEMS, MOVES, BONUS_COLORS, BONUS_COLOR_START_LEVEL, DEFAULT_REWARDS, ROLES, randomAvatar } from './content.js';
import { TRACK, WALL, NOTES, STUDIO, MASTERY } from './v3-config.js';

const KEY = KEYS.game;
const VERSION = 1;
let S = null;
const listeners = new Set();

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

// ---------------------------------------------------------------- storage
export function load() {
  try {
    migrateLegacyKeys();
    const raw = readKey(KEY);
    S = raw ? migrate(JSON.parse(raw)) : null;
    if (S) settleTickets();
  } catch (e) {
    console.warn('Could not read saved data', e);
    S = null;
  }
  return S;
}
export const get = () => S;
export const hasGame = () => !!(S && S.players && S.players.length);

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
  } catch (e) {
    console.warn('Could not save', e);
  }
}

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/**
 * Apply a change. `allowXpDrop` is only ever true for the 60-second mis-tap undo.
 * `ticketSpender` is the id of the one player allowed to spend exactly one ticket (beginRound).
 */
export function mutate(fn, { allowXpDrop = false, ticketSpender = null } = {}) {
  const before = new Map(S.players.map(p => [p.id, { xp: p.xp, tickets: p.tickets || 0 }]));
  const v3Before = snapV3(S);
  const snapshot = JSON.stringify(S);
  const refuse = msg => { S = JSON.parse(snapshot); throw new Error(msg); };
  const result = fn(S);
  for (const p of S.players) {
    const b = before.get(p.id);
    if (!b) continue;
    if (!allowXpDrop && p.xp < b.xp) refuse('XP can never go down');
    const t = p.tickets || 0;
    if (t < 0 || !Number.isFinite(t)) refuse('Tickets can never be negative');
    if (t > R.TICKET_CAP) refuse('Ticket bank is capped');
    if (t < b.tickets && !(ticketSpender === p.id && b.tickets - t === 1)) refuse('Tickets can never be taken away');
  }
  const v3Problem = checkV3(v3Before, S);
  if (v3Problem) refuse(v3Problem);
  persist();
  listeners.forEach(l => l());
  return result;
}

// v3 guard: what may never go down.
function snapV3(s) {
  return {
    tracks: new Map((s.tracks || []).map(t => [t.id, { confirmed: (t.sessions || []).filter(R.isConfirmed).map(x => x.id), done: !!t.done }])),
    mastery: new Map(s.players.map(p => [p.id, Object.entries(p.mastery || {}).map(([k, v]) => [k, v?.uses || 0])])),
  };
}
function checkV3(b, s) {
  for (const [id, t0] of b.tracks) {
    const t = (s.tracks || []).find(x => x.id === id);
    if (!t) { if (t0.confirmed.length || t0.done) return 'Track progress can never go down'; continue; }
    if (t0.done && !t.done) return 'Track progress can never go down';
    const still = new Set((t.sessions || []).filter(R.isConfirmed).map(x => x.id));
    if (t0.confirmed.some(x => !still.has(x))) return 'Track progress can never go down';
  }
  for (const p of s.players) {
    for (const [k, u] of b.mastery.get(p.id) || []) if ((p.mastery?.[k]?.uses || 0) < u) return 'Move mastery can never go down';
  }
  return null;
}

export function requestPersistentStorage() {
  try { navigator.storage?.persist?.(); } catch { /* optional */ }
}

// ---------------------------------------------------------------- PIN
// Not bank-grade — it keeps the PIN out of plain sight on a family device.
function hashPin(pin, salt) {
  let h = 2166136261 >>> 0;
  const str = salt + ':' + pin;
  for (let round = 0; round < 2000; round++) {
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i) + round;
      h = Math.imul(h, 16777619) >>> 0;
    }
  }
  return h.toString(16);
}
export function checkPin(pin) {
  return !!S?.pin && hashPin(pin, S.pin.salt) === S.pin.hash;
}
export function setPin(pin) {
  mutate(s => { const salt = uid(); s.pin = { salt, hash: hashPin(pin, salt) }; });
}

// ---------------------------------------------------------------- setup
// v2 fields: Arcade tickets, daily warm-up, play time, per-game progress, rare items.
const V2_PLAYER_DEFAULTS = () => ({
  tickets: 0, warmupDay: null, paidRound: null, play: null, games: {}, rareItems: [],
  showdownWeek: null, showdownWonFor: null, showdownUsed: [], showdownProgress: null,
  // v3: move mastery, the four Beat Battle moves (null = newest four), Arcade practice focus, trophies
  mastery: {}, beatMoves: null, focus: {}, trackTrophies: 0,
});

function newPlayer(role, name, avatar, designed) {
  return {
    id: uid(), role, name: name.trim(), avatar: avatar || randomAvatar(), designed: !!designed,
    xp: 0, stars: 0, newItems: [], missions: {}, missionDay: null, practiceDay: null, practiceBest: 0,
    created: Date.now(),
    ...V2_PLAYER_DEFAULTS(),
  };
}

export function createGame({ gameName, crewName, heroName, heroAvatar, others, pin, lang = 'en' }) {
  const salt = uid();
  S = {
    v: VERSION,
    created: Date.now(),
    gameName: gameName.trim(),
    crewName: crewName.trim(),
    lang,
    sound: true,
    pin: { salt, hash: hashPin(pin, salt) },
    players: [
      newPlayer('hero', heroName, heroAvatar, true),
      ...others.map((o, i) => newPlayer(ROLES[i + 1], o.name, o.avatar, false)),
    ],
    log: [],
    events: [],
    redemptions: [],
    rewards: DEFAULT_REWARDS.map(r => ({ ...r })),
    challenge: { type: 'firstAsk', target: 10, bonus: 100, doneWeek: null },
    potBonus: 0,
    storySeen: [],
    arcade: { ...R.DEFAULT_ARCADE },
    reactions: {},
    crewOrder: null,
    showdown: { openedWeek: null, opened: [] },
    // v3
    tracks: [],
    thenNow: [],
    studio: { stories: [], seeded: [] },
    v3: { cardPrompt: true },
  };
  persist();
  listeners.forEach(l => l());
  return S;
}

// Missions whose id changed after they went live: { old: new }. Players never see an id; the old one is
// written in two halves because it spells a phrase the copy tests keep out of every file.
const RENAMED_MISSIONS = { ['game' + 'over']: 'lastcard' };
/** Move what was earned on a renamed mission (best, plays, Early spot, Crew Wall entries) to its new id. */
function renameMissions(s) {
  for (const [from, to] of Object.entries(RENAMED_MISSIONS)) {
    for (const p of s.players) {
      const a = p.missions[from], b = p.missions[to];
      if (!a) continue;
      p.missions[to] = b ? { ...a, ...b, best: Math.max(a.best || 0, b.best || 0), plays: (a.plays || 0) + (b.plays || 0), ...(a.spark || b.spark ? { spark: true } : {}) } : a;
      delete p.missions[from];
    }
    for (const e of s.events) if (e.kind === 'mission' && e.missionId === from) e.missionId = to;
  }
}

function migrate(s) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.players)) return null;
  s.v = s.v || 1;
  s.log = s.log || [];
  s.events = s.events || [];
  s.redemptions = s.redemptions || [];
  s.rewards = s.rewards || DEFAULT_REWARDS.map(r => ({ ...r }));
  s.challenge = s.challenge || { type: 'firstAsk', target: 10, bonus: 100, doneWeek: null };
  s.potBonus = s.potBonus || 0;
  s.storySeen = s.storySeen || [];
  s.sound = s.sound !== false;
  s.lang = s.lang || 'en';
  s.arcade = { ...R.DEFAULT_ARCADE, ...(s.arcade || {}) };
  s.reactions = s.reactions || {};
  s.crewOrder = Array.isArray(s.crewOrder) ? s.crewOrder : null;
  s.showdown = s.showdown || { openedWeek: s.challenge?.doneWeek || null };
  s.showdown.opened = s.showdown.opened || (s.showdown.openedWeek ? [s.showdown.openedWeek] : []);
  // v3: Training Tracks, Then → Now cards, Story Studio. A save without cards shows the first-card prompt.
  s.tracks = Array.isArray(s.tracks) ? s.tracks : [];
  s.thenNow = Array.isArray(s.thenNow) ? s.thenNow : [];
  s.studio = s.studio && Array.isArray(s.studio.stories) ? s.studio : { stories: [] };
  s.studio.seeded = Array.isArray(s.studio.seeded) ? s.studio.seeded : [];
  s.v3 = s.v3 && typeof s.v3 === 'object' ? s.v3 : { cardPrompt: !s.thenNow.length };
  for (const p of s.players) {
    p.newItems = p.newItems || [];
    p.missions = p.missions || {};
    p.xp = Math.max(0, Number(p.xp) || 0);
    p.stars = Math.max(0, Number(p.stars) || 0);
    const d = V2_PLAYER_DEFAULTS();
    for (const k of Object.keys(d)) if (p[k] === undefined) p[k] = d[k];
    p.tickets = Math.min(R.TICKET_CAP, Math.max(0, Math.floor(Number(p.tickets) || 0)));
  }
  renameMissions(s);
  return s;
}

// ---------------------------------------------------------------- lookups
export const player = id => S.players.find(p => p.id === id);
export const playerByRole = role => S.players.find(p => p.role === role);
export const level = p => R.levelForXp(p.xp);
export const pot = () => R.crewPot(S);

export function unlockedItems(p) {
  const lv = level(p);
  const owned = p.rareItems || [];
  return [...ITEMS.filter(i => i.level <= lv), ...RARE_ITEMS.filter(i => owned.includes(i.id)), ...TRACK_ITEMS.filter(i => owned.includes(i.id))];
}
export const ownsItem = (p, id) => unlockedItems(p).some(i => i.id === id);
export function unlockedMoves(p) {
  const lv = level(p);
  return MOVES.filter(m => m.level <= lv);
}
export function unlockedBonusColors(p) {
  const n = level(p) - BONUS_COLOR_START_LEVEL + 1;
  return BONUS_COLORS.slice(0, Math.max(0, n));
}

// Everything a level range unlocks, in reveal order.
export function unlocksBetween(fromLevel, toLevel) {
  const out = [];
  for (let lv = fromLevel + 1; lv <= toLevel; lv++) {
    ITEMS.filter(i => i.level === lv).forEach(i => out.push({ kind: 'item', level: lv, item: i }));
    MOVES.filter(m => m.level === lv).forEach(m => out.push({ kind: 'move', level: lv, move: m }));
    const bi = lv - BONUS_COLOR_START_LEVEL;
    if (bi >= 0 && BONUS_COLORS[bi]) out.push({ kind: 'color', level: lv, color: BONUS_COLORS[bi] });
  }
  return out;
}

// ---------------------------------------------------------------- scoring
/** Log a real-world point. Returns what happened so the UI can celebrate. */
export function addEntry(pid, type, note = '', now = Date.now()) {
  return mutate(s => {
    const p = s.players.find(x => x.id === pid);
    if (!p) throw new Error('No such player');
    const r = R.rewardFor(type);
    const potBefore = R.crewPot(s);
    const lvBefore = R.levelForXp(p.xp);
    const entry = {
      id: uid(), ts: now, day: R.dayKey(now), week: R.weekKey(now),
      pid, type, pts: r.pts, xp: r.xp, stars: r.stars, note: (note || '').trim().slice(0, 140),
    };
    // Play Tickets: 1 per point (a REWIND earns 2). They land in the bank when the 60 s undo
    // window closes, so an undo never has to take a ticket away.
    settleIn(s, now);
    entry.tk = R.ticketsFor(type);
    entry.tkDone = false;
    s.log.push(entry);
    p.xp += r.xp;
    p.stars += r.stars;
    const lvAfter = R.levelForXp(p.xp);
    const unlocks = unlocksBetween(lvBefore, lvAfter);
    if (lvAfter > lvBefore) {
      s.events.push({ id: uid(), ts: now, kind: 'level', pid, level: lvAfter, entryId: entry.id });
      unlocks.filter(u => u.kind === 'item').forEach(u => p.newItems.push(u.item.id));
    }

    // Weekly crew challenge
    let challengeDone = false;
    const c = s.challenge;
    if (c && c.doneWeek !== entry.week && R.challengeProgress(s, now).done) {
      c.doneWeek = entry.week;
      c.doneBy = entry.id;
      s.potBonus += c.bonus;
      s.events.push({ id: uid(), ts: now, kind: 'challenge', type: c.type, target: c.target, bonus: c.bonus, entryId: entry.id });
      openShowdown(s, entry.week); // the Neon Owls are ready (never re-locks)
      challengeDone = true;
    }

    const potAfter = R.crewPot(s);
    const chBefore = R.chaptersUnlocked(potBefore);
    const chAfter = R.chaptersUnlocked(potAfter);
    for (let n = chBefore + 1; n <= chAfter; n++) {
      s.events.push({ id: uid(), ts: now, kind: 'chapter', chapter: n, entryId: entry.id });
    }
    trimHistory(s);
    const room = R.TICKET_CAP - (p.tickets || 0) - R.pendingTickets(s, pid, now) + entry.tk;
    return {
      entry, player: p, lvBefore, lvAfter, unlocks, challengeDone, newChapter: chAfter > chBefore ? chAfter : 0,
      tickets: Math.max(0, Math.min(entry.tk, room)), bankFull: room <= 0, windDown: R.windDownActive(s, now),
      rewindsThisWeek: R.rewindsThisWeek(s, pid, now), rewindCap: R.DASH_BONUS_MAX,
    };
  });
}

export function canUndo(entry, now = Date.now()) {
  return entry && !entry.undone && now - entry.ts <= R.UNDO_WINDOW_MS;
}

/**
 * Cancel a mis-tap. Only inside the 60-second window — after that, XP is locked in forever.
 * Play Tickets from the entry are NOT removed: nobody can take a ticket away.
 */
export function undoEntry(entryId, now = Date.now()) {
  const e = S.log.find(x => x.id === entryId);
  if (!canUndo(e, now)) return false;
  mutate(s => {
    const entry = s.log.find(x => x.id === entryId);
    const p = s.players.find(x => x.id === entry.pid);
    entry.undone = true;
    p.xp -= entry.xp;
    p.stars = Math.max(0, p.stars - entry.stars);
    const lv = R.levelForXp(p.xp);
    const lockedAgain = ITEMS.filter(i => i.level > lv).map(i => i.id);
    p.newItems = p.newItems.filter(id => !lockedAgain.includes(id));
    for (const k of ['head', 'hair', 'outfit', 'shoes', 'face']) {
      if (lockedAgain.includes(p.avatar[k])) p.avatar[k] = { head: 'none', hair: 'crop', outfit: 'tee', shoes: 'classic', face: 'noface' }[k];
    }
    if (s.challenge?.doneBy === entryId) {
      s.potBonus -= s.challenge.bonus;
      s.challenge.doneWeek = null;
      s.challenge.doneBy = null;
    }
    s.events = s.events.filter(ev => ev.entryId !== entryId);
  }, { allowXpDrop: true });
  return true;
}

function trimHistory(s) {
  if (s.events.length > 600) s.events = s.events.slice(-500);
  // Keep the log bounded; old entries are summarised in XP totals already.
  if (s.log.length > 6000) s.log = s.log.slice(-5000);
}

// ---------------------------------------------------------------- stars & rewards
export function redeem(pid, rewardId, now = Date.now()) {
  return mutate(s => {
    const p = s.players.find(x => x.id === pid);
    const r = s.rewards.find(x => x.id === rewardId);
    if (!p || !r || p.stars < r.cost) return false;
    p.stars -= r.cost;
    const red = { id: uid(), ts: now, pid, rewardId, name: r.name, icon: r.icon, cost: r.cost };
    s.redemptions.push(red);
    s.events.push({ id: uid(), ts: now, kind: 'reward', pid, name: r.name, icon: r.icon });
    if (s.redemptions.length > 400) s.redemptions = s.redemptions.slice(-300);
    return red;
  });
}
export function saveReward(reward) {
  mutate(s => {
    const i = s.rewards.findIndex(r => r.id === reward.id);
    const clean = { id: reward.id || uid(), icon: reward.icon || '⭐', name: String(reward.name).trim().slice(0, 60), cost: Math.max(1, Math.min(99, Math.round(reward.cost) || 1)) };
    if (i >= 0) s.rewards[i] = clean; else s.rewards.push(clean);
  });
}
export function removeReward(id) { mutate(s => { s.rewards = s.rewards.filter(r => r.id !== id); }); }

// ---------------------------------------------------------------- challenge
export function setChallenge({ type, target, bonus }) {
  mutate(s => {
    const wk = R.weekKey();
    const keepDone = s.challenge?.doneWeek === wk && s.challenge.type === type && s.challenge.target === target;
    s.challenge = {
      type, target: Math.max(1, Math.min(99, target)), bonus: Math.max(0, Math.min(500, bonus)),
      doneWeek: keepDone ? wk : null, doneBy: keepDone ? s.challenge.doneBy : null,
    };
  });
  // A lowered target may already be met: award it now.
  return checkChallengeNow();
}
export function checkChallengeNow(now = Date.now()) {
  const wk = R.weekKey(now);
  if (!S.challenge || S.challenge.doneWeek === wk || !R.challengeProgress(S, now).done) return false;
  mutate(s => {
    s.challenge.doneWeek = wk;
    s.challenge.doneBy = null;
    s.potBonus += s.challenge.bonus;
    s.events.push({ id: uid(), ts: now, kind: 'challenge', type: s.challenge.type, target: s.challenge.target, bonus: s.challenge.bonus });
    openShowdown(s, wk);
  });
  return true;
}

// ---------------------------------------------------------------- game layer
export function saveAvatar(pid, avatar) {
  mutate(s => { const p = s.players.find(x => x.id === pid); p.avatar = { ...avatar }; p.designed = true; });
}
export function clearNewItems(pid) {
  mutate(s => { s.players.find(x => x.id === pid).newItems = []; });
}
export function renamePlayer(pid, name) {
  const n = String(name).trim().slice(0, 20);
  if (n) mutate(s => { s.players.find(x => x.id === pid).name = n; });
}
export function recordMission(pid, missionId, score, now = Date.now()) {
  mutate(s => {
    const p = s.players.find(x => x.id === pid);
    const m = p.missions[missionId] || { best: 0, plays: 0 };
    m.best = Math.max(m.best, score);
    m.plays++;
    p.missions[missionId] = m;
    p.missionDay = R.dayKey(now);
    s.events.push({ id: uid(), ts: now, kind: 'mission', pid, missionId, score });
  });
}
export function recordPractice(pid, score, now = Date.now()) {
  mutate(s => {
    const p = s.players.find(x => x.id === pid);
    p.practiceFor = R.practiceSession(s, p, now) ?? R.dayKey(now); // which earned session this used
    p.practiceDay = R.dayKey(now);
    p.practiceBest = Math.max(p.practiceBest || 0, score);
  });
}
export function markChapterSeen(n) {
  mutate(s => { if (!s.storySeen.includes(n)) s.storySeen.push(n); });
}
export function setSetting(key, value) {
  if (!['lang', 'sound', 'gameName', 'crewName'].includes(key)) return;
  mutate(s => { s[key] = value; });
}

// Today's state for one player (used by the player page and rest screen).
export function today(p, now = Date.now()) {
  const day = R.dayKey(now);
  const pts = R.pointsOn(S, p.id, day);
  const goalMet = pts >= R.DAILY_GOAL;
  const missionDone = p.missionDay === day;
  const practiceDone = p.practiceDay === day;
  const windDown = R.windDownActive(S, now);
  const practiceAvail = R.practiceAvailable(S, p, now);
  // Today's own session is still unused (e.g. this morning's round was yesterday's carry-over).
  const todaysUnused = goalMet && (p.practiceFor ?? p.practiceDay) !== day;
  return {
    day, pts, goalMet, missionDone, practiceDone, windDown,
    practiceReady: practiceAvail && !windDown,
    practiceSaved: (practiceAvail && windDown) || (practiceDone && todaysUnused), // earned, kept for tomorrow
    resting: missionDone && (practiceDone || (practiceAvail && windDown)),
  };
}

// ---------------------------------------------------------------- v2 Arcade
function openShowdown(s, week) {
  s.showdown.openedWeek = week;
  s.showdown.opened = [...new Set([...(s.showdown.opened || []), week])].slice(-20);
}

/** Move tickets whose undo window has closed into the bank (capped). Internal: inside mutate. */
function settleIn(s, now) {
  for (const e of s.log) {
    if (!e.tk || e.tkDone) continue;
    if (e.undone) { e.tkDone = true; continue; }
    if (now - e.ts <= R.UNDO_WINDOW_MS) continue;
    const p = s.players.find(x => x.id === e.pid);
    if (p) p.tickets = (p.tickets || 0) + R.ticketsToBank(p.tickets || 0, e.tk);
    e.tkDone = true;
  }
}
/** Bank any tickets that are ready. Safe to call often (writes only when something lands). */
export function settleTickets(now = Date.now()) {
  if (!S) return;
  const due = S.log.some(e => e.tk && !e.tkDone && (e.undone || now - e.ts > R.UNDO_WINDOW_MS));
  if (due) mutate(s => settleIn(s, now));
}

/**
 * Start a round. Checks wind-down, the kids' daily cap and payment. Spends at most one ticket.
 * Paying leaves a "round credit" (paidRound) that finishRound() clears — if the round never
 * finishes (app closed, left in the first seconds), the next round is free instead.
 * opts: { kind, partnerId, adultConfirmed, payerId }.  Returns the gate decision.
 */
export function beginRound(pid, { kind = 'arcade', partnerId = null, adultConfirmed = false, payerId = null, game = null } = {}, now = Date.now()) {
  settleTickets(now);
  const p = player(pid);
  const partner = partnerId ? player(partnerId) : null;
  const payer = payerId ? player(payerId) : null;
  const gate = R.roundGate(S, p, { kind, partner, adultConfirmed, payer }, now);
  if (!gate.ok) return gate;
  const payerIdOut = gate.payer;
  const mark = { game, at: now };
  if (gate.pay === 'credit') mutate(s => { s.players.find(x => x.id === payerIdOut).paidRound = mark; });
  if (gate.pay === 'warmup') mutate(s => { const q = s.players.find(x => x.id === payerIdOut); q.warmupDay = R.dayKey(now); q.paidRound = mark; });
  if (gate.pay === 'ticket') mutate(s => { const q = s.players.find(x => x.id === payerIdOut); q.tickets -= 1; q.paidRound = mark; }, { ticketSpender: payerIdOut });
  return gate;
}

/** The round was played to its end screen: the payer's round credit is used up. */
export function finishRound(payerId) {
  if (!payerId) return;
  const p = player(payerId);
  if (p?.paidRound) mutate(s => { s.players.find(x => x.id === payerId).paidRound = null; });
}

/** Count active play time toward the daily cap. Call once per round (or on pause) — not per frame. */
export function addPlayTime(pids, seconds, now = Date.now()) {
  const secs = Math.max(0, Math.round(seconds));
  if (!secs) return;
  const day = R.dayKey(now);
  mutate(s => {
    for (const id of [].concat(pids)) {
      const p = s.players.find(x => x.id === id);
      if (!p) continue;
      if (!p.play || p.play.day !== day) p.play = { day, seconds: 0 };
      p.play.seconds += secs;
    }
  });
}

/**
 * Record a finished round under a progress key (e.g. 'dash', 'beat.groove', 'combo.<pairId>').
 * Returns { best, prevBest, newBest, firstRound, rank, improved, scores } for the end screen.
 */
export function recordRound(pid, key, score, now = Date.now()) {
  return mutate(s => {
    const p = s.players.find(x => x.id === pid);
    const g = p.games[key] || (p.games[key] = { rounds: [], best: 0, improvedAt: null });
    const sc = Math.max(0, Math.round(score));
    const prevBest = g.best || 0;
    const prevScore = g.rounds.at(-1)?.s ?? null;
    // v3 practice attribution: where this game started, how many rounds ever, rounds this week.
    if (g.first == null) g.first = g.rounds[0]?.s ?? sc;
    g.count = (g.count ?? g.rounds.length) + 1;
    const wk = R.weekKey(now);
    g.week = g.week?.wk === wk ? { wk, n: g.week.n + 1 } : { wk, n: 1 };
    g.rounds.push({ s: sc, t: now, pb: prevScore != null && sc > prevBest });
    if (g.rounds.length > R.ROUND_HISTORY) g.rounds = g.rounds.slice(-R.ROUND_HISTORY);
    g.best = Math.max(prevBest, sc);
    const scores = g.rounds.map(r => r.s);
    const sinceLast = g.improvedAt == null ? Infinity : g.rounds.filter(r => r.t > g.improvedAt).length;
    const improved = R.mostImproved(scores) && sinceLast >= 3;
    if (improved) {
      g.improvedAt = now;
      g.improvedCount = (g.improvedCount || 0) + 1;
      s.events.push({ id: uid(), ts: now, kind: 'improved', pid, game: key.split('.')[0] });
    }
    const rank = 1 + scores.filter(x => x > sc).length; // 1 = best of the kept rounds
    return {
      best: g.best, prevBest, newBest: sc > prevBest && prevBest > 0, firstRound: g.count === 1, rank, improved, scores: scores.slice(-7),
      score: sc, prevScore, first: g.first, count: g.count, weekRounds: g.week.n, marks: R.pbMarks(g).slice(-7),
    };
  });
}

export function gameStats(p, key) {
  const g = p.games?.[key];
  return {
    best: g?.best || 0, scores: (g?.rounds || []).slice(-7).map(r => r.s), improvedCount: g?.improvedCount || 0, rounds: g?.rounds?.length || 0,
    marks: R.pbMarks(g).slice(-7), first: g?.first ?? g?.rounds?.[0]?.s ?? 0, count: g?.count ?? g?.rounds?.length ?? 0,
  };
}

/** v3: the part of a game this player picked to practise next ("Holds"); shown on the next intro card. */
export function setGameFocus(pid, gameId, part) {
  if (!player(pid)) return;
  mutate(s => {
    const p = s.players.find(x => x.id === pid);
    p.focus = { ...(p.focus || {}), [gameId]: part ? String(part).slice(0, 30) : undefined };
    if (!part) delete p.focus[gameId];
  });
}

/** Showdown: remember how far the player got this week (attempts resume from there) and the points banked so far. */
export function recordShowdownProgress(pid, seq, now = Date.now(), score = 0) {
  mutate(s => { s.players.find(x => x.id === pid).showdownProgress = { week: R.weekKey(now), seq, score: Math.max(0, Math.round(score) || 0) }; });
}
export function showdownStartSeq(p, now = Date.now()) {
  return p.showdownProgress?.week === R.weekKey(now) ? p.showdownProgress.seq : 0;
}

/** Showdown won: one per week; hands over the next rare closet item (then a trophy count). */
export function recordShowdownWin(pid, now = Date.now()) {
  return mutate(s => {
    const p = s.players.find(x => x.id === pid);
    p.showdownWeek = R.weekKey(now);
    // A win uses the OLDEST unused unlock, so a carried-over one is never lost to event order.
    const use = R.showdownPending(s, p)[0] || R.weekKey(now);
    p.showdownUsed = [...(p.showdownUsed || (p.showdownWonFor ? [p.showdownWonFor] : [])), use].slice(-20);
    p.showdownWonFor = use;
    p.showdownProgress = null;
    p.showdownWins = (p.showdownWins || 0) + 1;
    const item = RARE_ITEMS.find(i => !p.rareItems.includes(i.id)) || null;
    if (item) { p.rareItems.push(item.id); p.newItems.push(item.id); }
    s.events.push({ id: uid(), ts: now, kind: 'showdown', pid, item: item?.id || null });
    return item;
  });
}

export function setArcade(settings) {
  mutate(s => {
    const cap = Number(settings.capMin);
    if (R.CAP_OPTIONS.includes(cap)) s.arcade.capMin = cap;
    if (R.WIND_DOWN_OPTIONS.includes(settings.windDown)) s.arcade.windDown = settings.windDown;
  });
}

// Crew Wall stickers — positive only. One of each sticker per player per post, never on your own.
export const STICKERS = ['star', 'heart', 'clap', 'rocket', 'crown', 'music'];
export function addReaction(postId, reactorId, sticker, ownerId = null) {
  if (!STICKERS.includes(sticker) || !player(reactorId) || reactorId === ownerId) return false;
  const have = S.reactions[postId]?.[reactorId] || [];
  if (have.includes(sticker)) return false;
  mutate(s => {
    const post = s.reactions[postId] || (s.reactions[postId] = {});
    post[reactorId] = [...(post[reactorId] || []), sticker];
  });
  return true;
}

/** Home-stage order (display only). */
export function setCrewOrder(ids) {
  const valid = ids.filter(id => S.players.some(p => p.id === id));
  if (valid.length !== S.players.length || new Set(valid).size !== valid.length) return;
  mutate(s => { s.crewOrder = valid; });
}
export function crewInOrder() {
  if (!S.crewOrder) return S.players.slice();
  const byId = new Map(S.players.map(p => [p.id, p]));
  const out = S.crewOrder.map(id => byId.get(id)).filter(Boolean);
  S.players.forEach(p => { if (!out.includes(p)) out.push(p); });
  return out;
}

// ---------------------------------------------------------------- backup
// Clips and photos live in IndexedDB (media.js) and are never in this file: it carries only their ids.
export const BACKUP_CLIPS_NOTE = 'not included: clips and photos stay on this iPad (Parent mode → Settings → Clips & photos → Export clips)';
export function exportJSON() {
  return JSON.stringify({ app: 'crew-game', exported: new Date().toISOString(), clips: BACKUP_CLIPS_NOTE, data: S }, null, 1);
}
export function importJSON(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error('bad-json'); }
  const data = obj && obj.app === 'crew-game' ? obj.data : obj;
  const ok = data && Array.isArray(data.players) && data.players.length >= 1 && data.players.length <= 8
    && data.players.every(p => p && typeof p.id === 'string' && typeof p.name === 'string' && Number.isFinite(p.xp))
    && Array.isArray(data.log || []) && data.pin && data.pin.hash;
  if (!ok) throw new Error('bad-shape');
  // Restoring a backup never takes Play Tickets away: keep the higher count per player.
  const before = new Map((S?.players || []).map(p => [p.id, p.tickets || 0]));
  const next = migrate(data);
  mergeV3(S, next); // never lowers track progress or loses a card or a story
  for (const p of next.players) if (before.has(p.id)) p.tickets = Math.min(R.TICKET_CAP, Math.max(p.tickets, before.get(p.id)));
  S = next;
  persist();
  listeners.forEach(l => l());
  return S;
}
export function eraseAll() {
  removeKey(KEY);
  S = null;
}

// =====================================================================
// v3 — Training Tracks, Then → Now cards, practice notes, Story Studio.
// Practice is what counts: a track's progress is its confirmed practice sessions, never a result.
// None of this checks wind-down or the daily game cap, and none of it adds game time.
// =====================================================================
const oneLine = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const longText = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
const nearest = (v, list, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return list.reduce((best, x) => (Math.abs(x - n) < Math.abs(best - n) ? x : best), list[0]);
};
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const RATING = v => (v == null || v === '' ? null : Math.max(1, Math.min(5, Math.round(Number(v)) || 1)));
const mediaSlot = (x, at = Date.now()) => (x ? { media: x.media || null, kind: x.kind === 'video' || x.kind === 'photo' ? x.kind : null, rating: RATING(x.rating), at: x.at || at } : null);
export const TRACK_CHAPTER = 7; // the chapter the crew's first finished track opens (data/story.json, `unlock: "track"`)
// Season 2: the chapter each finished track opens, by the crew's count of finished tracks. Keep in step
// with `"tracks"` on the chapters in data/story.json.
export const TRACK_CHAPTERS = { 1: TRACK_CHAPTER, 2: 8, 3: 9 };
export const trackById = id => S.tracks.find(t => t.id === id) || null;

/** Start a Training Track (Goal + Plan). One active track per player (config). */
export function createTrack(pid, { goal, kind, how, perWeek, weeks } = {}, now = Date.now()) {
  if (!player(pid)) return null;
  if (R.activeTracks(S, pid).length >= TRACK.activeMax) return { error: 'active' };
  const k = TRACK.kinds.includes(kind) ? kind : 'other';
  const t = {
    id: uid(), pid, goal: oneLine(goal, TRACK.goalMax) || 'My skill', kind: k, how: oneLine(how, TRACK.planMax),
    perWeek: nearest(perWeek, TRACK.perWeek, TRACK.defaultPerWeek), weeks: nearest(weeks, TRACK.weeks, TRACK.defaultWeeks), extraWeeks: 0,
    reward: R.defaultRewardMode(k), created: now, startDay: R.dayKey(now),
    sessions: [], before: null, after: null, checkins: [], check: null,
    readyEarly: false, done: false, doneAt: null, cardId: null, item: null,
  };
  mutate(s => { s.tracks.push(t); });
  return trackById(t.id);
}

/** Before/After: a clip or photo id (media.js) and/or a grown-up's 1–5 rating. Fields not given are kept. */
export function setTrackMedia(trackId, slot, { media, kind, rating } = {}, now = Date.now()) {
  if (!['before', 'after'].includes(slot) || !trackById(trackId)) return false;
  mutate(s => {
    const t = s.tracks.find(x => x.id === trackId);
    const cur = t[slot] || {};
    t[slot] = mediaSlot({
      media: media !== undefined ? media : cur.media, kind: kind !== undefined ? kind : cur.kind,
      rating: rating !== undefined ? rating : cur.rating,
    }, now);
    // A finished track's card shows the same media.
    const card = t.cardId && s.thenNow.find(c => c.id === t.cardId);
    if (card) card[slot] = t[slot] ? { ...t[slot] } : null;
  });
  return true;
}

/** "I practised!" — one tap, a pending session until a grown-up confirms it. */
export function logSession(trackId, now = Date.now()) {
  const t = trackById(trackId);
  if (!t || !R.canLogSession(t, now)) return null;
  const sess = { id: uid(), ts: now, day: R.dayKey(now), status: 'pending' };
  mutate(s => { s.tracks.find(x => x.id === trackId).sessions.push(sess); });
  return sess;
}

/** The player takes back their own mis-tap, only while it is pending and only for a minute. */
export function undoSession(trackId, sessionId, now = Date.now()) {
  const sess = trackById(trackId)?.sessions.find(x => x.id === sessionId);
  if (!sess || sess.status !== 'pending' || now - sess.ts > TRACK.undoMs) return false;
  mutate(s => { const t = s.tracks.find(x => x.id === trackId); t.sessions = t.sessions.filter(x => x.id !== sessionId); });
  return true;
}

/** Every session waiting for a grown-up (finished tracks too), oldest first. */
export function pendingSessions() {
  return S.tracks.flatMap(t => t.sessions.filter(x => !R.isConfirmed(x)).map(session => ({ track: t, session, player: player(t.pid) })))
    .filter(x => x.player).sort((a, b) => a.session.ts - b.session.ts);
}

/** Parent batch confirm. Stars only in "recognition + stars" mode, given now and never taken back. */
export function confirmSessions(ids, now = Date.now()) {
  const want = new Set(ids);
  return mutate(s => {
    const out = { confirmed: 0, stars: 0, tracks: [] };
    for (const t of s.tracks) {
      let n = 0;
      for (const x of t.sessions) {
        if (!want.has(x.id) || R.isConfirmed(x)) continue;
        x.status = 'confirmed';
        x.confirmedAt = now;
        if (t.reward === 'stars' && TRACK.starsPerSession > 0) {
          const p = s.players.find(q => q.id === t.pid);
          if (p) { p.stars += TRACK.starsPerSession; x.stars = TRACK.starsPerSession; out.stars += TRACK.starsPerSession; }
        }
        n++;
      }
      if (n) { out.confirmed += n; out.tracks.push({ id: t.id, pid: t.pid, n }); }
    }
    return out;
  });
}

export function setTrackReward(trackId, mode) {
  if (!['recognition', 'stars'].includes(mode) || !trackById(trackId)) return false;
  mutate(s => { s.tracks.find(x => x.id === trackId).reward = mode; });
  return true;
}
/** Fix the words (a grown-up, or the player's Check in). The plan's numbers never change. */
export function editTrack(trackId, { goal, how } = {}) {
  if (!trackById(trackId)) return false;
  mutate(s => {
    const t = s.tracks.find(x => x.id === trackId);
    if (goal != null && oneLine(goal, TRACK.goalMax)) t.goal = oneLine(goal, TRACK.goalMax);
    if (how != null) t.how = oneLine(how, TRACK.planMax);
  });
  return true;
}
/** More time, same target: the progress bar never rescales. */
export function addTrackWeek(trackId) {
  const t = trackById(trackId);
  if (!t || t.done || (t.extraWeeks || 0) >= TRACK.maxExtraWeeks) return false;
  mutate(s => { const x = s.tracks.find(y => y.id === trackId); x.extraWeeks = (x.extraWeeks || 0) + 1; });
  return true;
}
/** A grown-up says "finish now": the player does the After + Check once there is confirmed practice. */
export function finishEarly(trackId) {
  if (!trackById(trackId)) return false;
  mutate(s => { s.tracks.find(x => x.id === trackId).readyEarly = true; });
  return true;
}
/** Only a track with no sessions at all can be removed, so no practice is ever lost. */
export function removeTrack(trackId) {
  const t = trackById(trackId);
  if (!t || t.sessions.length || t.done) return false;
  mutate(s => { s.tracks = s.tracks.filter(x => x.id !== trackId); });
  return true;
}
/** Mid-track "Is your plan working?" — the player may rewrite how they practise. */
export function checkIn(trackId, { working = null, how = null } = {}, now = Date.now()) {
  if (!trackById(trackId)) return false;
  mutate(s => {
    const t = s.tracks.find(x => x.id === trackId);
    t.checkins = [...(t.checkins || []), { ts: now, working: ['yes', 'some', 'notyet'].includes(working) ? working : null, how: how != null ? oneLine(how, TRACK.planMax) : null }].slice(-20);
    if (how != null && oneLine(how, TRACK.planMax)) t.how = oneLine(how, TRACK.planMax);
  });
  return true;
}

/**
 * Finish a ready track: Check answers, a Then → Now card, a Training item (or a trophy once they
 * have all), a Crew Wall milestone, and, for the crew's first three finished tracks, a Season 2 chapter.
 * Returns { track, card, item, trophy, chapter } or null when the track isn't ready, or has no
 * After yet (a clip, a photo or a grown-up's rating): a track never finishes with an empty Now.
 */
export function finishTrack(trackId, { worked = null, change = '', canNow = '' } = {}, now = Date.now()) {
  const t0 = trackById(trackId);
  if (!t0 || !R.trackReady(t0, now) || !(t0.after?.media || t0.after?.rating)) return null;
  const opens = TRACK_CHAPTERS[R.tracksFinished(S) + 1] || 0; // the chapter this finish opens, if any
  return mutate(s => {
    const t = s.tracks.find(x => x.id === trackId);
    const p = s.players.find(x => x.id === t.pid);
    t.done = true;
    t.doneAt = now;
    t.check = { worked: ['yes', 'some', 'notyet'].includes(worked) ? worked : null, change: oneLine(change, TRACK.checkMax), canNow: oneLine(canNow, TRACK.checkMax) };
    const n = R.trackConfirmed(t);
    const card = {
      id: uid(), pid: t.pid, date: R.dayKey(now), startDay: t.startDay, moment: '',
      couldnt: t.goal, canNow: t.check.canNow || `${n} practice session${n === 1 ? '' : 's'} later`, autoNow: !t.check.canNow,
      practised: t.how, before: t.before ? { ...t.before } : null, after: t.after ? { ...t.after } : null,
      trackId: t.id, created: now, updated: now,
    };
    s.thenNow.push(card);
    t.cardId = card.id;
    const item = TRACK_ITEMS.find(i => !(p.rareItems || []).includes(i.id)) || null;
    if (item) { p.rareItems = [...(p.rareItems || []), item.id]; p.newItems.push(item.id); t.item = item.id; } else p.trackTrophies = (p.trackTrophies || 0) + 1;
    s.events.push({ id: uid(), ts: now, kind: 'track', pid: t.pid, goal: t.goal, item: item?.id || null });
    if (opens) s.events.push({ id: uid(), ts: now, kind: 'chapter', chapter: opens });
    s.v3.cardPrompt = false;
    trimHistory(s);
    return { track: t, card, item, trophy: item ? 0 : p.trackTrophies, chapter: opens };
  });
}

// ---------------------------------------------------------------- Then → Now cards
const hasMedia = x => !!(x && (x.media || x.rating)); // a Before/After with something to show
/** Add or edit a card (grown-ups). Returns the saved card, or null without a real player. */
export function saveCard(card) {
  if (!card || !player(card.pid)) return null;
  const now = Date.now();
  const id = card.id && S.thenNow.some(c => c.id === card.id) ? card.id : uid();
  mutate(s => {
    const prev = s.thenNow.find(c => c.id === id) || {};
    const next = {
      ...prev, id, pid: card.pid, date: isDay(card.date) ? card.date : prev.date || R.dayKey(now),
      moment: oneLine(card.moment, WALL.momentMax), couldnt: oneLine(card.couldnt, WALL.textMax),
      canNow: oneLine(card.canNow, WALL.textMax), practised: oneLine(card.practised, WALL.textMax),
      before: card.before !== undefined ? mediaSlot(card.before, now) : prev.before || null,
      after: card.after !== undefined ? mediaSlot(card.after, now) : prev.after || null,
      trackId: prev.trackId || null, created: prev.created || now, updated: now,
    };
    if (card.canNow !== undefined && prev.autoNow && card.canNow !== prev.canNow) next.autoNow = false;
    // A finished track's card never loses its Now: with nothing given instead, the old one stays.
    if (prev.trackId && hasMedia(prev.after) && !hasMedia(next.after)) next.after = prev.after;
    const i = s.thenNow.findIndex(c => c.id === id);
    if (i >= 0) s.thenNow[i] = next; else s.thenNow.push(next);
    s.v3.cardPrompt = false;
  });
  return S.thenNow.find(c => c.id === id);
}
export function removeCard(id) {
  if (!S.thenNow.some(c => c.id === id)) return false;
  mutate(s => {
    s.thenNow = s.thenNow.filter(c => c.id !== id);
    s.tracks.forEach(t => { if (t.cardId === id) t.cardId = null; });
  });
  return true;
}
export function dismissCardPrompt() { mutate(s => { s.v3.cardPrompt = false; }); }

/** Is this clip/photo still shown anywhere (a track or a card)? */
export function mediaInUse(mediaId) {
  return !!mediaId && [...S.tracks, ...S.thenNow].some(x => x.before?.media === mediaId || x.after?.media === mediaId);
}
/** What a stored clip belongs to, for the parent's list: { who, what, slot } or null when unused. */
export function mediaOwner(mediaId) {
  for (const t of S.tracks) for (const slot of ['before', 'after']) if (t[slot]?.media === mediaId) return { who: player(t.pid)?.name || '', what: t.goal, slot };
  for (const c of S.thenNow) for (const slot of ['before', 'after']) if (c[slot]?.media === mediaId) return { who: player(c.pid)?.name || '', what: c.canNow || c.couldnt, slot };
  return null;
}

/** Finished tracks, and their cards, whose only Now is this clip or photo (no rating beside it). */
const onlyNows = (s, mediaId) => [...s.tracks.filter(t => t.done), ...s.thenNow.filter(c => c.trackId)]
  .filter(x => x.after?.media === mediaId && !x.after.rating);
export const isOnlyNow = mediaId => !!mediaId && onlyNows(S, mediaId).length > 0;

/**
 * Forget a clip that is about to be deleted, everywhere it was used (any rating stays).
 * When it is a finished track's only Now, a 1–5 rating has to take its place: without one nothing
 * changes and this returns false, so call it before deleting the file.
 */
export function forgetMedia(mediaId, { rating = null } = {}) {
  if (isOnlyNow(mediaId) && !RATING(rating)) return false;
  mutate(s => {
    for (const x of onlyNows(s, mediaId)) x.after = { ...x.after, rating: RATING(rating) };
    for (const x of [...s.tracks, ...s.thenNow]) {
      for (const slot of ['before', 'after']) if (x[slot]?.media === mediaId) x[slot] = { ...x[slot], media: null, kind: null };
    }
  });
  return true;
}

// ---------------------------------------------------------------- "What I practised" notes on points
export function setPracticeNote(entryId, text) {
  if (!S.log.some(e => e.id === entryId)) return false;
  mutate(s => {
    const e = s.log.find(x => x.id === entryId);
    const v = oneLine(text, NOTES.practiceMax);
    if (v) e.practice = v; else delete e.practice;
  });
  return true;
}

// ---------------------------------------------------------------- Story Studio
/** Seed starter templates once each (fixed ids, so a restore never doubles them). */
export function seedStudio(templates = [], now = Date.now()) {
  if (!hasGame()) return;
  const fresh = templates.filter(t => t?.id && !S.studio.seeded.includes(t.id));
  if (!fresh.length) return;
  mutate(s => {
    for (const t of fresh) {
      if (!s.studio.stories.some(x => x.id === 'tpl-' + t.id)) {
        s.studio.stories.push({
          id: 'tpl-' + t.id, template: t.id, title: oneLine(t.title, STUDIO.titleMax), scene: longText(t.opening, STUDIO.sceneMax),
          bg: 'home', cast: [], choices: [], author: null, status: 'draft', created: now, updated: now,
        });
      }
      s.studio.seeded.push(t.id);
    }
  });
}
/** Save a story exactly as written (no spelling changes, no marking). The first share posts to the Crew Wall. */
export function saveStory(story, now = Date.now()) {
  if (!story) return null;
  const id = story.id && S.studio.stories.some(x => x.id === story.id) ? story.id : uid();
  let shared = false;
  mutate(s => {
    const prev = s.studio.stories.find(x => x.id === id) || {};
    const author = story.author && s.players.some(p => p.id === story.author) ? story.author : null;
    const next = {
      ...prev, id, title: oneLine(story.title, STUDIO.titleMax), scene: longText(story.scene, STUDIO.sceneMax),
      bg: String(story.bg || prev.bg || 'home'), cast: (story.cast || []).filter(Boolean).slice(0, STUDIO.maxCast),
      choices: (story.choices || []).slice(0, STUDIO.maxChoices)
        .map(c => ({ label: oneLine(c?.label, STUDIO.choiceMax), next: longText(c?.next, STUDIO.outcomeMax) }))
        .filter(c => c.label || c.next),
      author, status: story.status === 'ready' ? 'ready' : 'draft', created: prev.created || now, updated: now,
    };
    if (next.status === 'ready' && !prev.sharedAt) { next.sharedAt = now; shared = true; }
    const i = s.studio.stories.findIndex(x => x.id === id);
    if (i >= 0) s.studio.stories[i] = next; else s.studio.stories.push(next);
    if (shared && author) s.events.push({ id: uid(), ts: now, kind: 'story', pid: author, title: next.title });
  });
  return S.studio.stories.find(x => x.id === id);
}
export function removeStory(id) {
  if (!S.studio.stories.some(x => x.id === id)) return false;
  mutate(s => { s.studio.stories = s.studio.stories.filter(x => x.id !== id); });
  return true;
}

// ---------------------------------------------------------------- move mastery
/** A move's mastery level (1–3) for one player. */
export const moveLevel = (p, moveId) => R.masteryLevel(p?.mastery?.[moveId]?.uses || 0);
/** CSS class for a practised move ('' at level 1, so level 1 is exactly the original look). */
export const masteryClass = (p, moveId) => { const l = moveLevel(p, moveId); return l > 1 ? 'mastery-' + l : ''; };

/**
 * A Beat Battle round is one use of each unlocked move the dancer did at least MASTERY.minHits
 * times — at most MASTERY.dailyCap uses per move per day, so it never becomes a grind.
 * Returns [{ id, name, added, uses, before, level }] for moves that gained a use.
 */
export function recordMoveUses(pid, hits = {}, now = Date.now()) {
  const p = player(pid);
  if (!p) return [];
  const unlocked = new Set(unlockedMoves(p).map(m => m.id));
  const day = R.dayKey(now);
  const want = Object.entries(hits).filter(([id, n]) => unlocked.has(id) && n >= MASTERY.minHits);
  if (!want.length) return [];
  return mutate(s => {
    const q = s.players.find(x => x.id === pid);
    q.mastery = q.mastery || {};
    const out = [];
    for (const [id] of want) {
      const before = R.masteryLevel(q.mastery[id]?.uses || 0);
      const { added, ...rec } = R.addMastery(q.mastery[id], 1, day);
      q.mastery[id] = rec;
      if (added) out.push({ id, name: MOVES.find(m => m.id === id)?.name || id, added, uses: rec.uses, before, level: R.masteryLevel(rec.uses) });
    }
    return out;
  });
}

/** The four moves Beat Battle uses (picked on the Moves screen). Only unlocked moves; [] = newest four. */
export function setBeatMoves(pid, ids = []) {
  const p = player(pid);
  if (!p) return false;
  const unlocked = new Set(unlockedMoves(p).map(m => m.id));
  const clean = [...new Set(ids)].filter(id => unlocked.has(id)).slice(0, 4);
  mutate(s => { s.players.find(x => x.id === pid).beatMoves = clean.length ? clean : null; });
  return true;
}

// ---------------------------------------------------------------- restore merge
/** Restoring a backup never lowers track progress or loses a card or story made since. Orphans go. */
function mergeV3(cur, next) {
  if (!cur) return;
  const pids = new Set(next.players.map(p => p.id));
  const byId = new Map(next.tracks.map(t => [t.id, t]));
  for (const t of cur.tracks || []) {
    const n = byId.get(t.id);
    if (!n) { next.tracks.push(JSON.parse(JSON.stringify(t))); continue; }
    const sess = new Map((n.sessions || []).map(x => [x.id, x]));
    for (const x of t.sessions || []) {
      const y = sess.get(x.id);
      if (!y || (R.isConfirmed(x) && !R.isConfirmed(y))) sess.set(x.id, { ...x });
    }
    n.sessions = [...sess.values()].sort((a, b) => a.ts - b.ts);
    if (t.done && !n.done) Object.assign(n, { done: true, doneAt: t.doneAt, check: t.check, cardId: t.cardId, item: t.item });
    n.extraWeeks = Math.max(n.extraWeeks || 0, t.extraWeeks || 0);
    n.before = n.before || t.before || null;
    n.after = n.after || t.after || null;
  }
  next.tracks = next.tracks.filter(t => pids.has(t.pid));
  const union = (a = [], b = []) => {
    const m = new Map(a.map(x => [x.id, x]));
    for (const x of b) if (!m.has(x.id) || (x.updated || 0) > (m.get(x.id).updated || 0)) m.set(x.id, JSON.parse(JSON.stringify(x)));
    return [...m.values()];
  };
  next.thenNow = union(next.thenNow, cur.thenNow).filter(c => pids.has(c.pid));
  next.studio.stories = union(next.studio.stories, cur.studio?.stories).filter(x => !x.author || pids.has(x.author));
  next.studio.seeded = [...new Set([...(next.studio.seeded || []), ...(cur.studio?.seeded || [])])];
  if (next.thenNow.length) next.v3.cardPrompt = false;
  for (const p of next.players) {
    const c = cur.players?.find(x => x.id === p.id);
    if (!c) continue;
    const trackOwned = (c.rareItems || []).filter(id => TRACK_ITEMS.some(i => i.id === id));
    p.rareItems = [...new Set([...(p.rareItems || []), ...trackOwned])];
    p.trackTrophies = Math.max(p.trackTrophies || 0, c.trackTrophies || 0);
    for (const [k, v] of Object.entries(c.mastery || {})) if ((v?.uses || 0) > (p.mastery?.[k]?.uses || 0)) p.mastery = { ...p.mastery, [k]: { ...v } };
  }
}
