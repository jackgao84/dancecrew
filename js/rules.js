// Pure game rules. No DOM, no storage — safe to unit test in Node.
import { TRACK, MASTERY, ATTRIBUTION } from './v3-config.js';

export const POINT_TYPES = {
  firstAsk: { pts: 1, color: 'sky' },
  words:    { pts: 1, color: 'mint' },
  kind:     { pts: 1, color: 'pink' },
  tryFirst: { pts: 1, color: 'orange' }, // v3 "Had a go first": tried it before asking for help
  rewind:   { pts: 2, color: 'grape' },
};
export const XP_PER_POINT = 10;
export const STARS_PER_POINT = 1;
export const DAILY_GOAL = 3;          // points
export const UNDO_WINDOW_MS = 60_000;

export function rewardFor(type) {
  const t = POINT_TYPES[type];
  if (!t) throw new Error('Unknown point type: ' + type);
  return { pts: t.pts, xp: t.pts * XP_PER_POINT, stars: t.pts * STARS_PER_POINT };
}

// ---- Levels ---------------------------------------------------------------
// XP needed to go from level n to n+1, starting at level 1.
const STEPS = [30, 50, 60, 70, 75, 80, 80, 85, 85, 90, 90, 95, 95, 100, 100, 100, 105, 105, 105, 105];
const LATE_STEP = 110;

export function xpForLevel(level) {
  let total = 0;
  for (let n = 1; n < level; n++) total += STEPS[n - 1] ?? LATE_STEP;
  return total;
}

export function levelForXp(xp) {
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level++;
  return level;
}

export function levelProgress(xp) {
  const level = levelForXp(xp);
  const base = xpForLevel(level);
  const next = xpForLevel(level + 1);
  return { level, into: xp - base, span: next - base, next, base };
}

// ---- Crew pot & chapters --------------------------------------------------
export const CHAPTER_POT = [0, 250, 700, 1400, 2300, 3500];

export function crewPot(state) {
  return state.players.reduce((s, p) => s + p.xp, 0) + (state.potBonus || 0);
}

export function chaptersUnlocked(pot) {
  return CHAPTER_POT.filter(t => pot >= t).length;
}

export function nextChapterTarget(pot) {
  return CHAPTER_POT.find(t => t > pot) ?? null;
}

// ---- Dates ---------------------------------------------------------------
const pad = n => String(n).padStart(2, '0');

export function dayKey(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Monday of the week containing ts (local time).
export function weekKey(ts = Date.now()) {
  const d = new Date(ts);
  d.setHours(12, 0, 0, 0);
  const dow = (d.getDay() + 6) % 7; // Mon=0 … Sun=6
  d.setDate(d.getDate() - dow);
  return dayKey(d.getTime());
}

export function weekDays(ts = Date.now()) {
  const start = new Date(weekKey(ts) + 'T12:00:00');
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return dayKey(d.getTime());
  });
}

// ---- Per-player derived stats --------------------------------------------
export function activeLog(state) {
  return state.log.filter(e => !e.undone);
}

export function pointsOn(state, pid, day) {
  return activeLog(state)
    .filter(e => e.pid === pid && e.day === day)
    .reduce((s, e) => s + e.pts, 0);
}

export function weekSummary(state, pid, ts = Date.now()) {
  const days = weekDays(ts);
  const perDay = days.map(d => pointsOn(state, pid, d));
  return {
    days,
    perDay,
    goalDays: perDay.filter(p => p >= DAILY_GOAL).length,
    total: perDay.reduce((a, b) => a + b, 0),
  };
}

// ---- Weekly challenge -----------------------------------------------------
export const CHALLENGE_TYPES = ['firstAsk', 'words', 'kind', 'tryFirst', 'rewind', 'any'];

export function challengeProgress(state, ts = Date.now()) {
  const c = state.challenge;
  if (!c) return { count: 0, target: 0, done: false };
  const wk = weekKey(ts);
  const entries = activeLog(state).filter(e => e.week === wk);
  const count = c.type === 'any'
    ? entries.reduce((s, e) => s + e.pts, 0)
    : entries.filter(e => e.type === c.type).length;
  return { count, target: c.target, done: count >= c.target };
}

// =====================================================================
// v2 — Arcade: tickets, warm-up, co-op, daily cap, wind-down, charges.
// =====================================================================
export const TICKET_CAP = 10;
export const ADULT_ROLES = ['p1', 'p2', 'gp'];
export const isAdult = p => !!p && ADULT_ROLES.includes(p.role);
export const DEFAULT_ARCADE = { capMin: 15, windDown: '19:00' };
export const CAP_OPTIONS = [5, 10, 15, 20, 25, 30, 45, 60];
export const WIND_DOWN_OPTIONS = ['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30', 'off'];
export const WAKE_HOUR = 5; // the Arcade reopens at 05:00
export const DASH_BASE_CHARGES = 3;
export const DASH_BONUS_MAX = 5;

/** Tickets earned for one real-world entry: 1 per point, so a REWIND earns 2. */
export const ticketsFor = type => rewardFor(type).pts;

/** How many of `earned` tickets fit in the bank (never more than the cap, never negative). */
export function ticketsToBank(current, earned) {
  return Math.max(0, Math.min(earned, TICKET_CAP - current));
}

export function arcadeSettings(state) {
  return { ...DEFAULT_ARCADE, ...(state?.arcade || {}) };
}

/** True between the parent-set wind-down time and 05:00. */
export function windDownActive(state, now = Date.now()) {
  const { windDown } = arcadeSettings(state);
  if (!windDown || windDown === 'off') return false;
  const [h, m] = windDown.split(':').map(Number);
  const d = new Date(now);
  const mins = d.getHours() * 60 + d.getMinutes();
  return mins >= h * 60 + m || mins < WAKE_HOUR * 60;
}

export function playSecondsToday(player, now = Date.now()) {
  return player?.play?.day === dayKey(now) ? player.play.seconds : 0;
}

export function playSecondsLeft(state, player, now = Date.now()) {
  return Math.max(0, arcadeSettings(state).capMin * 60 - playSecondsToday(player, now));
}

export function rewindsThisWeek(state, pid, now = Date.now()) {
  const wk = weekKey(now);
  return activeLog(state).filter(e => e.pid === pid && e.type === 'rewind' && e.week === wk).length;
}

/** City Dash "Run it back" charges for one run: base + this week's real-world Rewinds. */
export function dashCharges(state, pid, now = Date.now()) {
  return DASH_BASE_CHARGES + Math.min(DASH_BONUS_MAX, rewindsThisWeek(state, pid, now));
}

/** Yesterday's day key (local). */
export function prevDayKey(now = Date.now()) {
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - 1);
  return dayKey(d.getTime());
}

/**
 * v1 Practice Session: one free round a day, earned by 3 real-life points. A session earned but not
 * played (e.g. the goal was reached after wind-down) carries over to the next day. We track which
 * earned day a session used (`practiceFor`), so playing yesterday's carried session never uses up
 * today's — a kid who always reaches the goal in the evening still gets one every day.
 * Returns the day key of the session to play now (the older one first), or null.
 */
export function practiceSession(state, player, now = Date.now()) {
  const day = dayKey(now);
  if (player.practiceDay === day) return null; // one Practice a day
  const used = player.practiceFor ?? player.practiceDay ?? null; // v1 saves only knew practiceDay
  const earned = d => pointsOn(state, player.id, d) >= DAILY_GOAL && used !== d;
  const y = prevDayKey(now);
  if (earned(y)) return y;
  if (earned(day)) return day;
  return null;
}
export const practiceAvailable = (state, player, now = Date.now()) => practiceSession(state, player, now) !== null;

/**
 * Showdown: unlocked when a Weekly Crew Challenge completes (the unlock never re-locks and carries
 * into later weeks until used). One win per player per calendar week.
 */
/** Crew-challenge unlocks this player hasn't used yet, oldest first. */
export function showdownPending(state, player) {
  const sd = state?.showdown || {};
  const opened = [...new Set([...(sd.opened || []), sd.openedWeek].filter(Boolean))];
  const used = player.showdownUsed || (player.showdownWonFor ? [player.showdownWonFor] : []);
  return opened.filter(w => !used.includes(w)).sort();
}
export function showdownStatus(state, player, now = Date.now()) {
  if (player.showdownWeek === weekKey(now)) return 'done';
  return showdownPending(state, player).length ? 'open' : 'locked';
}
export const showdownOpen = (state, player, now = Date.now()) => showdownStatus(state, player, now) === 'open';

/** Tickets still inside the 60 s undo window ("ticket incoming"). */
export function pendingTickets(state, pid, now = Date.now()) {
  return state.log.filter(e => e.pid === pid && !e.undone && e.tk && !e.tkDone && now - e.ts <= UNDO_WINDOW_MS)
    .reduce((n, e) => n + e.tk, 0);
}

/**
 * Can this round start, and who pays? Pure — changes nothing.
 * kind: 'arcade' · 'showdown' · 'coop' · 'practice' (v1, free, ignores the cap).
 * opts.adultConfirmed: a grown-up partner confirmed with the PIN → co-op is free.
 * opts.payer: in kid + kid co-op, the player covering the round (default: best option).
 * Returns { ok, pay: 'credit'|'warmup'|'ticket'|'adult'|'free', payer, reason }.
 */
export function roundGate(state, player, { kind = 'arcade', partner = null, adultConfirmed = false, payer = null } = {}, now = Date.now()) {
  if (windDownActive(state, now)) return { ok: false, reason: 'windDown' };
  if (kind === 'practice') {
    if (player.practiceDay === dayKey(now)) return { ok: false, reason: 'practiceDone' };
    return practiceAvailable(state, player, now) ? { ok: true, pay: 'free', payer: player.id } : { ok: false, reason: 'practiceLocked' };
  }
  const need = 30; // a round needs 30 s of today's play time left (kids only — grown-ups have no cap)
  for (const p of [player, partner]) {
    if (p && !isAdult(p) && playSecondsLeft(state, p, now) < need) return { ok: false, reason: 'cap', who: p.id };
  }
  if (kind === 'showdown') {
    const st = showdownStatus(state, player, now);
    if (st !== 'open') return { ok: false, reason: st === 'done' ? 'showdownDone' : 'showdownLocked' };
  }
  if (kind === 'coop' && adultConfirmed && (isAdult(player) || isAdult(partner))) return { ok: true, pay: 'adult', payer: null };
  const day = dayKey(now);
  const canPay = p => (p.paidRound ? 'credit' : p.warmupDay !== day ? 'warmup' : (p.tickets || 0) >= 1 ? 'ticket' : null);
  let candidates = [player];
  if (kind === 'coop' && partner && !isAdult(partner)) candidates = payer ? [payer] : [player, partner];
  if (kind === 'coop' && isAdult(player) && partner && !isAdult(partner)) candidates = [partner];
  const rank = { credit: 0, warmup: 1, ticket: 2 };
  const options = candidates.map(p => ({ p, pay: canPay(p) })).filter(o => o.pay)
    .sort((a, b) => rank[a.pay] - rank[b.pay] || (b.p.tickets || 0) - (a.p.tickets || 0));
  if (!options.length) return { ok: false, reason: 'tickets' };
  return { ok: true, pay: options[0].pay, payer: options[0].p.id };
}

// ---- v2: per-game progress (never compared across players) ----------------
export const ROUND_HISTORY = 20;

/** "Most improved": average of the last 3 rounds ≥ 115% of the 4 before them. */
export function mostImproved(scores) {
  if (scores.length < 7) return false;
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  const last = avg(scores.slice(-3));
  const prev = avg(scores.slice(-7, -3));
  return prev > 0 ? last >= prev * 1.15 : last > 0;
}

// =====================================================================
// v3 — Training Tracks, chapters, move mastery, practice attribution.
// Practice is what counts: track progress = confirmed practice sessions, never results.
// =====================================================================

/** Day key n days after `day` (noon-anchored, so a clock change never skips a day). */
export function addDays(day, n) {
  const d = new Date(day + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return dayKey(d.getTime());
}

export const defaultRewardMode = kind => (TRACK.recognitionKinds.includes(kind) ? 'recognition' : 'stars');
export const isConfirmed = s => s.status === 'confirmed';
export const trackTarget = t => Math.max(1, (t.perWeek || 1) * (t.weeks || 1));
export const trackConfirmed = t => (t.sessions || []).filter(isConfirmed).length;
export const trackPending = t => (t.sessions || []).filter(s => !isConfirmed(s)).length;
/** The last day of the plan, including any weeks a grown-up added (more time, same target). */
export const trackEndDay = t => addDays(t.startDay, ((t.weeks || 1) + (t.extraWeeks || 0)) * 7 - 1);
export const trackTimeUp = (t, now = Date.now()) => dayKey(now) > trackEndDay(t);

/** What the progress bar shows: confirmed practice against the plan; pending is a separate, lighter segment. */
export function trackProgress(t) {
  const target = trackTarget(t);
  const confirmed = trackConfirmed(t);
  const pending = trackPending(t);
  const frac = Math.min(1, confirmed / target);
  return {
    target, confirmed, pending, frac,
    pendingFrac: Math.min(1, (confirmed + pending) / target) - frac,
    extra: Math.max(0, confirmed - target),
  };
}

export const sessionsOn = (t, day) => (t.sessions || []).filter(s => s.day === day).length;
export const canLogSession = (t, now = Date.now()) => !t.done && sessionsOn(t, dayKey(now)) < TRACK.sessionsPerDayMax;

/** Ready for the After + Check: the plan is done, or its weeks are over, or a grown-up said so — and
 *  there is at least one confirmed practice session. */
export function trackReady(t, now = Date.now()) {
  if (!t || t.done) return false;
  const p = trackProgress(t);
  if (p.confirmed < 1) return false;
  return p.confirmed >= p.target || trackTimeUp(t, now) || !!t.readyEarly;
}

export const activeTracks = (state, pid) => (state.tracks || []).filter(t => t.pid === pid && !t.done);
export const doneTracks = (state, pid) => (state.tracks || []).filter(t => t.pid === pid && t.done);
export const anyTrackDone = state => (state.tracks || []).some(t => t.done);
/** Training Tracks the whole crew has finished (Season 2 chapters open at 1, 2, 3…). */
export const tracksFinished = state => (state.tracks || []).filter(t => t.done).length;
/** How many finished tracks a track chapter needs (`"tracks"` in data/story.json, 1 when left out). */
export const tracksNeeded = ch => Math.max(1, Number(ch?.tracks) || 1);

/** This week (Mon–Sun) on one track, for the "This week: 2 of 3" line. */
export function trackWeek(t, now = Date.now()) {
  const days = weekDays(now);
  const s = (t.sessions || []).filter(x => days.includes(x.day));
  return { confirmed: s.filter(isConfirmed).length, pending: s.filter(x => !isConfirmed(x)).length, goal: t.perWeek };
}

// A goal about results or other people (judges, places, beating someone) gets a friendly nudge
// towards a skill. Never a block: the player can keep their words.
const RESULT_WORDS = /\b(win|wins|winning|won|beat|beats|beating|first|1st|second|2nd|third|3rd|place|trophy|trophies|medal|gold|champion|champ|best in|better than|faster than|top)\b/i;
export const goalNudge = text => RESULT_WORDS.test(String(text || ''));

// ---- chapters: Season 1 opens from the Crew Pot; Season 2 opens one chapter per finished track
//      (chapter 7 with the crew's first, 8 with its second, 9 with its third)
/** Is chapter n (1-based) open? `chapters` is the story list (content.story). */
export function chapterOpen(state, n, chapters) {
  const ch = chapters?.[n - 1];
  if (!ch) return false;
  if (ch.unlock === 'track') return tracksFinished(state) >= tracksNeeded(ch);
  return n <= chaptersUnlocked(crewPot(state));
}
export const chaptersOpen = (state, chapters) => (chapters || []).filter((_, i) => chapterOpen(state, i + 1, chapters)).length;

// ---- move mastery (levels rise with uses in games, capped per day)
export function masteryLevel(uses = 0) {
  return Math.max(1, MASTERY.levelAt.filter(n => uses >= n).length);
}
/** Uses still needed for the next level (0 at the top). */
export function masteryToNext(uses = 0) {
  const next = MASTERY.levelAt.find(n => n > uses);
  return next == null ? 0 : next - uses;
}
/** Add up to `n` uses on `day`, honouring the daily cap. Pure: returns a new record + how many landed. */
export function addMastery(rec, n, day) {
  const dayUses = rec?.day === day ? rec.dayUses || 0 : 0;
  const added = Math.max(0, Math.min(Math.floor(n) || 0, MASTERY.dailyCap - dayUses));
  return { uses: (rec?.uses || 0) + added, day, dayUses: dayUses + added, added };
}

// ---- Arcade: connect practice to change (one player's own rounds only — never anyone else's)
/** Which kept rounds set a new personal best when they were played (the first round sets none). */
export function pbMarks(g) {
  const rounds = g?.rounds || [];
  let best = null;
  return rounds.map((r, i) => {
    const mark = r.pb != null ? !!r.pb : (i > 0 && best != null && r.s > best);
    best = Math.max(best ?? r.s, r.s);
    return mark;
  });
}

/**
 * The practice lines for an end card. `rec` comes from recordRound.
 * journey: "Your best in Beat Battle went from 420 to 980 over 12 rounds."
 * why (after a new best): "You've played this 6 times this week. That's why."
 * tricky (a weaker round): curiosity, never blame.
 */
export function practiceLines(rec, title, { crew = false } = {}) {
  if (!rec) return { journey: '', why: '', tricky: false };
  const journey = rec.count >= ATTRIBUTION.minRounds && rec.best > rec.first
    ? `Your ${crew ? 'crew ' : ''}best in ${title} went from ${rec.first.toLocaleString()} to ${rec.best.toLocaleString()} over ${rec.count} rounds.` : '';
  const why = !rec.newBest ? ''
    : rec.weekRounds >= ATTRIBUTION.minWeekRounds ? `You've played this ${crew ? 'together ' : ''}${rec.weekRounds} times this week. That's why.`
      : 'Every round you play is practice. That\'s why.';
  const tricky = !rec.firstRound && !rec.newBest && rec.prevScore != null && rec.score < rec.prevScore && rec.score < rec.best;
  return { journey, why, tricky };
}
