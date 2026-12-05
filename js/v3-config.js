// Every v3 tunable number lives here (Training Tracks, clips, mastery, practice lines, Studio).
// Tests check behaviour against these values and only range-check them, so retuning never means
// editing a test.

export const TRACK = {
  kinds: ['dance', 'sport', 'life', 'school', 'other'],
  recognitionKinds: ['dance', 'sport'], // default reward mode "recognition only"; the rest default to + stars
  weeks: [1, 2, 3],
  perWeek: [1, 2, 3, 4, 5, 6, 7],
  defaultWeeks: 2,
  defaultPerWeek: 3,
  maxExtraWeeks: 3,      // "Add a week" (grown-up): more time, same target
  sessionsPerDayMax: 2,  // per track
  activeMax: 1,          // unfinished tracks per player ("picks one skill")
  starsPerSession: 1,    // reward mode "recognition + stars": given when a grown-up confirms
  undoMs: 60_000,        // the player can take back a mis-tap on "I practised!"
  goalMax: 60,
  planMax: 140,
  checkMax: 200,
};

export const MEDIA = {
  dbName: 'dancecrew-media', // IndexedDB; the origin is shared with another app, so keep the prefix
  maxClipSeconds: 15,
  clipToleranceSeconds: 0.5,
  maxClipMB: 60,
  maxPhotoMB: 15,
  totalMB: 500,
};

export const MASTERY = {
  levelAt: [0, 6, 15], // uses needed for level 1, 2, 3
  dailyCap: 3,         // uses per move per day, so it never becomes a grind
  minHits: 3,          // a Beat Battle round is one use of each move the dancer did at least this often
};

export const ATTRIBUTION = {
  minRounds: 2,     // "Your best went from X to Y over N rounds" needs at least this many rounds
  minWeekRounds: 2, // "You've played this N times this week" needs at least this many
};

export const STUDIO = {
  titleMax: 60,
  sceneMax: 800,
  choiceMax: 60,
  outcomeMax: 600,
  maxChoices: 3,
  maxCast: 3,
};

export const WALL = { textMax: 120, momentMax: 80 };
export const NOTES = { practiceMax: 100 };
