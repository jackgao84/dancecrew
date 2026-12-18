// Plays Dance Crew on one emulated device and writes report.json plus screenshots.
// run 8: Season 2 chapters 7 to 9, all missions played to the end, the new Spot the Spark scenes
// Usage: node run.mjs "<Playwright device name>" <out dir>
import { chromium, webkit, devices } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const DEVICE = process.argv[2];
const OUT = process.argv[3];
const BASE = 'http://127.0.0.1:8080/';
const QS = '?mute&seed=7&speed=3';
const slug = DEVICE.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
const SHOTS = path.join(OUT, slug);
fs.mkdirSync(SHOTS, { recursive: true });

const dev = devices[DEVICE];
if (!dev) { console.error('Unknown device', DEVICE); process.exit(1); }
const engine = dev.defaultBrowserType === 'chromium' ? chromium : webkit;
const report = { device: DEVICE, viewport: dev.viewport, engine: dev.defaultBrowserType, pages: [], games: [], onboarding: [], clicks: [], errors: [], story: [], chapters: [], missions: [], sparks: [] };
const save = () => fs.writeFileSync(path.join(OUT, slug + '.json'), JSON.stringify(report, null, 1));
let shotN = 0;

const browser = await engine.launch();

// ------------------------------------------------------------------ in-page layout checks
const CHECK = () => {
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  const issues = [];
  const say = (kind, el, extra = '') => {
    const r = el.getBoundingClientRect();
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    const txt = (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 50);
    issues.push({ kind, el: `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}${el.dataset?.act ? `[data-act=${el.dataset.act}]` : ''}`, text: txt,
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], extra });
  };
  const shown = el => {
    for (let a = el; a && a !== document; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
      if (a.hidden) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const docW = document.documentElement.scrollWidth;
  if (docW > vw + 1) issues.push({ kind: 'page-scrolls-sideways', el: 'html', text: '', rect: [0, 0, docW, 0], extra: `${docW}px wide in a ${vw}px screen` });
  if (docW > vw + 1) {
    // Name the innermost elements that stick out past the right edge (the cause of the sideways scroll).
    const over = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1; };
    let n = 0;
    for (const el of document.body.querySelectorAll('*')) {
      if (n >= 8 || !over(el)) continue;
      let clipped = false;
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const ox = getComputedStyle(a).overflowX; if (ox !== 'visible') { clipped = true; break; } }
      if (clipped || [...el.children].some(over)) continue;
      const cs = getComputedStyle(el);
      say('widener', el, `w=${Math.round(el.getBoundingClientRect().width)} ws=${cs.whiteSpace} minw=${cs.minWidth}`); n++;
    }
  }

  // Only look at the top layer: an open modal, else a shown game overlay card, else the whole page.
  const overlays = [...document.querySelectorAll('.overlay')].filter(o => !o.classList.contains('leaving') && shown(o));
  const gameOverlay = document.querySelector('.game-overlay');
  let scope = document.body;
  if (overlays.length) scope = overlays[overlays.length - 1];
  else if (gameOverlay && !gameOverlay.hidden && gameOverlay.children.length) scope = gameOverlay;

  const inFixed = el => { for (let a = el; a && a !== document.body; a = a.parentElement) { const p = getComputedStyle(a).position; if (p === 'fixed') return true; } return false; };
  const scrollsY = el => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const cs = getComputedStyle(a); if (/(auto|scroll)/.test(cs.overflowY) && a.scrollHeight > a.clientHeight + 1) return true; } return false; };

  const controls = [...scope.querySelectorAll('button, a[href], input, select, textarea, [role=button], [data-act]')].filter(shown);
  for (const el of controls) {
    if (el.closest('[aria-hidden=true]')) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 2 || r.left < -2) say('control-off-screen-sideways', el);
    if (inFixed(el) && !scrollsY(el) && (r.bottom > vh + 2 || r.top < -2)) say('control-off-screen-cannot-scroll', el, `screen is ${vh}px tall`);
    // clipped by an ancestor that hides overflow
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const ov = cs.overflowX + ' ' + cs.overflowY;
      if (/(auto|scroll)/.test(ov)) break;
      if (/(hidden|clip)/.test(ov)) {
        const ar = a.getBoundingClientRect();
        if (r.right > ar.right + 3 || r.left < ar.left - 3 || r.bottom > ar.bottom + 3 || r.top < ar.top - 3) {
          say('control-clipped', el, 'cut by ' + a.tagName.toLowerCase() + '.' + String(a.className).split(/\s+/).slice(0, 2).join('.'));
        }
        break;
      }
    }
    // covered by something else at its centre
    const cx = Math.min(Math.max(r.left + r.width / 2, 1), vw - 1), cy = r.top + r.height / 2;
    if (cy > 0 && cy < vh && r.left + r.width / 2 > 0 && r.left + r.width / 2 < vw) {
      const top = document.elementFromPoint(cx, cy);
      if (top && !el.contains(top) && !top.contains(el) && getComputedStyle(top).pointerEvents !== 'none') {
        const tcls = String(top.className?.baseVal ?? top.className).split(/\s+/).slice(0, 2).join('.');
        say('control-covered', el, 'under ' + top.tagName.toLowerCase() + (tcls ? '.' + tcls : ''));
      }
    }
    if ((r.width < 36 || r.height < 36) && !['input', 'textarea', 'select'].includes(el.tagName.toLowerCase()) && !el.classList.contains('linkish')) say('small-tap-target', el);
  }
  // text that spills out of its box or off the screen
  for (const el of scope.querySelectorAll('h1,h2,h3,h4,p,b,strong,span,small,label,li,button,.btn,.chip')) {
    if (!shown(el) || el.closest('[aria-hidden=true]') || el.closest('svg')) continue;
    if (!el.childNodes.length || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.right > vw + 2) { say('text-off-screen', el); continue; }
    if (cs.textOverflow === 'ellipsis') continue;
    if (/(hidden|clip)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 2) say('text-cut-off', el, `${el.scrollWidth}px of text in ${el.clientWidth}px`);
    if (/(hidden|clip)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 3 && cs.webkitLineClamp === 'none') say('text-cut-off', el, `${el.scrollHeight}px tall text in ${el.clientHeight}px`);
  }
  return { issues, title: document.title, hash: location.hash, scope: scope === document.body ? 'page' : (scope.className || 'overlay') };
};

// ------------------------------------------------------------------ helpers
async function newPage(context) {
  const page = await context.newPage();
  page._errs = [];
  page.on('pageerror', e => page._errs.push('uncaught: ' + String(e.stack || e.message || e).slice(0, 500)));
  page.on('console', m => { if (m.type() === 'error') page._errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('requestfailed', r => { if (r.url().startsWith(BASE)) page._errs.push('failed: ' + r.url().replace(BASE, '/') + ' ' + (r.failure()?.errorText || '')); });
  page.on('response', r => { if (r.url().startsWith(BASE) && r.status() >= 400) page._errs.push(`http ${r.status()}: ` + r.url().replace(BASE, '/')); });
  return page;
}
const takeErrs = page => page._errs.splice(0);
async function shot(page, name, full = true) {
  const file = `${String(++shotN).padStart(3, '0')}-${name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.jpg`;
  try { await page.screenshot({ path: path.join(SHOTS, file), fullPage: full, type: 'jpeg', quality: 55, timeout: 15000 }); } catch (e) { return 'shot failed: ' + e.message.slice(0, 80); }
  return `${slug}/${file}`;
}
async function settle(page, ms = 900) { await page.waitForTimeout(ms); }
async function check(page) { try { return await page.evaluate(CHECK); } catch (e) { return { issues: [{ kind: 'check-failed', el: '', text: e.message.slice(0, 120) }] }; } }

async function seed(page) {
  await page.goto(BASE + QS);
  await page.waitForFunction(() => window.__crew, null, { timeout: 15000 });
  const info = await page.evaluate(async () => {
    const S = window.__crew.State;
    const R = await import('./js/rules.js');
    S.createGame({ gameName: 'Dance Crew', crewName: 'The Groove Squad', heroName: 'Aria', heroAvatar: null,
      others: [{ name: 'Jayden' }, { name: 'Dad' }, { name: 'Mum' }, { name: 'Grandma' }], pin: '1234' });
    const s = S.get();
    const [hero, sib] = s.players;
    for (const t of ['firstAsk', 'words', 'kind', 'rewind', 'tryFirst']) S.addEntry(hero.id, t, 'test note');
    S.addEntry(sib.id, 'kind', '');
    const tr = S.createTrack(hero.id, { goal: 'Cartwheel', kind: 'move', how: 'Practise on the grass', perWeek: 3, weeks: 4 });
    const s2 = S.get();
    s2.arcade = { capMin: 60, windDown: 'off' };
    s2.showdown = { openedWeek: R.weekKey(), opened: [R.weekKey()] };
    for (const p of s2.players) { p.tickets = 10; }
    s2.players[0].xp = Math.max(s2.players[0].xp, 1500);
    s2.players[0].stars = 120;
    localStorage.setItem('dancecrew:game-v1', JSON.stringify(s2));
    localStorage.setItem('dancecrew:calibration', JSON.stringify({ offset: 0, at: Date.now() }));
    return { ids: s2.players.map(p => ({ id: p.id, role: p.role, name: p.name })), track: tr?.id || null };
  });
  await page.reload();
  await page.waitForFunction(() => window.__crew && window.__crew.State.hasGame(), null, { timeout: 15000 });
  await settle(page, 800);
  takeErrs(page);
  return info;
}

async function unlockParent(page) {
  // Typing the PIN on the pad if it is showing.
  for (let i = 0; i < 2; i++) {
    const pad = page.locator('.pin-overlay .pin-key[data-k="1"]');
    if (!(await pad.count())) return;
    for (const k of ['1', '2', '3', '4']) await page.locator(`.pin-overlay .pin-key[data-k="${k}"]`).first().click({ timeout: 3000 }).catch(() => {});
    await settle(page, 700);
  }
}

// ------------------------------------------------------------------ 1. onboarding, fresh device
async function onboarding() {
  const context = await browser.newContext({ ...dev, timezoneId: 'Asia/Bangkok', locale: 'en-GB' });
  const page = await newPage(context);
  await page.goto(BASE + QS);
  await settle(page, 1500);
  const names = ['The Dance Crew', 'The Groove Squad', 'Aria', 'Jayden', 'Dad', 'Mum', 'Grandma'];
  for (let step = 0; step < 16; step++) {
    const c = await check(page);
    report.onboarding.push({ step, shot: await shot(page, `onboarding-${step}`), ...c, errors: takeErrs(page) });
    if (await page.evaluate(() => !!(window.__crew?.State.hasGame()))) { if (!/chapter/.test(page.url())) break; }
    if (await page.locator('.pin-overlay').count()) { await unlockParent(page); await settle(page); continue; }
    const inputs = page.locator('#app input.field:visible');
    const n = await inputs.count();
    for (let i = 0; i < n; i++) { const v = await inputs.nth(i).inputValue(); if (!v) await inputs.nth(i).fill(names[(step + i) % names.length]); }
    const btn = page.locator('#app [data-act="next"]:visible, #app [data-act="pin"]:visible, #app [data-act="go"]:visible').last();
    if (!(await btn.count())) { if (/chapter/.test(page.url())) { // tap through the first chapter comic
        const nx = page.locator('#app .comic-nav button:visible, #app [data-act="next"]:visible').last();
        if (await nx.count()) { await nx.click({ timeout: 3000 }).catch(() => {}); await settle(page); continue; }
      } break; }
    await btn.click({ timeout: 4000 }).catch(e => report.errors.push('onboarding click: ' + e.message.slice(0, 120)));
    await settle(page);
  }
  await context.close();
}

// ------------------------------------------------------------------ 2. every screen
async function screens() {
  const context = await browser.newContext({ ...dev, timezoneId: 'Asia/Bangkok', locale: 'en-GB' });
  const page = await newPage(context);
  const info = await seed(page);
  const [hero, sib] = info.ids;
  const content = await page.evaluate(async () => {
    const m = await (await fetch('./data/missions.json')).json();
    const st = await (await fetch('./data/story.json')).json();
    return { missions: (m.missions || []).map(x => x.id).filter(Boolean), chapters: (st.chapters || []).length };
  });
  report.seed = { ...info, missions: content.missions.length, chapters: content.chapters };
  const routes = [
    'home', `player/${hero.id}`, `player/${sib.id}`, `closet/${hero.id}`, `moves/${hero.id}`, 'story',
    ...Array.from({ length: Math.min(content.chapters, 12) }, (_, i) => `chapter/${i + 1}`),
    ...content.missions.slice(0, 40).map(id => `mission/${hero.id}/${id}`),
    `practice/${hero.id}`, 'wall', `rewards/${hero.id}`, `rest/${hero.id}`, `arcade/${hero.id}`, `arcade/${sib.id}`,
    `calibrate/${encodeURIComponent('/arcade/' + hero.id)}`, `train/${hero.id}`, `train/${hero.id}/new`,
    ...(info.track ? [`track/${info.track}`] : []), `thennow/${hero.id}`, 'studio', 'studio/edit/new',
    'parent', 'parent/log', 'parent/rewards', 'parent/history', 'parent/challenge', 'parent/training', 'parent/settings',
  ];
  for (const r of routes) {
    try {
      await page.evaluate(h => { location.hash = '#/' + h; }, r);
      await settle(page, 1100);
      if (r.startsWith('parent')) { await unlockParent(page); await settle(page, 600); }
      const c = await check(page);
      const entry = { route: r, landed: c.hash, shot: await shot(page, r.replace(hero.id, 'hero').replace(sib.id, 'sib')), issues: c.issues, scope: c.scope, errors: takeErrs(page) };
      // Screens that scroll inside a fixed box: also look at the bottom of the page.
      report.pages.push(entry);
    } catch (e) { report.pages.push({ route: r, errors: ['harness: ' + e.message.slice(0, 200)] }); }
    save();
  }
  // studio stories (seeded template) and a played story
  const storyIds = await page.evaluate(() => (window.__crew.State.get().studio?.stories || []).map(s => s.id));
  for (const id of storyIds.slice(0, 2)) {
    for (const r of [`studio/play/${id}`, `studio/edit/${id}`]) {
      await page.evaluate(h => { location.hash = '#/' + h; }, r);
      await settle(page, 1100);
      const c = await check(page);
      report.pages.push({ route: r, landed: c.hash, shot: await shot(page, r.split('/').slice(0, 2).join('-')), issues: c.issues, errors: takeErrs(page) });
    }
  }
  await context.close();
  return info;
}

// ------------------------------------------------------------------ 3. every mini game
async function games() {
  const context = await browser.newContext({ ...dev, timezoneId: 'Asia/Bangkok', locale: 'en-GB' });
  const page = await newPage(context);
  const info = await seed(page);
  const [hero, sib] = info.ids;
  const list = await page.evaluate(async () => (await import('./js/games/registry.js')).readyGames().map(g => ({ id: g.id, kind: g.kind, tiers: (g.tiers || []).map(t => t.id) })));
  report.gameList = list;
  for (const g of list) {
    const tiers = g.tiers.length ? g.tiers : [null];
    for (const tier of tiers) {
      const rec = { game: g.id, tier, steps: [] };
      report.games.push(rec);
      try {
        const route = g.kind === 'coop' ? `play/${g.id}/${hero.id}/${sib.id}` : `play/${g.id}/${hero.id}`;
        await page.evaluate(h => { location.hash = '#/' + h; }, 'home');
        await settle(page, 400);
        await page.evaluate(h => { location.hash = '#/' + h; }, route);
        await settle(page, 1200);
        if (tier) { const t = page.locator(`[data-act="tier"][data-tier="${tier}"]`); if (await t.count()) { await t.click(); await settle(page, 400); } }
        let c = await check(page);
        rec.steps.push({ at: 'intro', shot: await shot(page, `${g.id}-${tier || ''}-intro`, false), issues: c.issues, errors: takeErrs(page) });
        const start = page.locator('[data-act="start"]');
        if (!(await start.count())) { rec.blocked = await page.evaluate(() => document.querySelector('.reason-card')?.dataset.reason || 'no start button'); rec.steps.push({ at: 'blocked', shot: await shot(page, `${g.id}-blocked`, false), errors: takeErrs(page) }); continue; }
        await start.click();
        await page.waitForFunction(() => window.__game?.phase === 'playing', null, { timeout: 15000 }).catch(() => {});
        await settle(page, 1800);
        c = await check(page);
        rec.steps.push({ at: 'playing', shot: await shot(page, `${g.id}-${tier || ''}-play`, false), issues: c.issues, errors: takeErrs(page) });
        // Tap the real controls a few times like a child would, then let the built-in autoplay finish the round.
        const taps = await page.evaluate(() => [...document.querySelectorAll('.game-host button, .game-host [data-act], .game-host [role=button]')].filter(b => b.getBoundingClientRect().width > 0).length);
        rec.controls = taps;
        for (let i = 0; i < 6; i++) {
          const b = page.locator('.game-host button:visible, .game-host [data-act]:visible, .game-host [role=button]:visible');
          const n = await b.count();
          if (!n) break;
          await b.nth(i % n).click({ timeout: 1500, force: false }).catch(e => rec.tapFail = (rec.tapFail || 0) + 1);
          await settle(page, 350);
        }
        rec.autoplay = await page.evaluate(() => window.__game?.autoplay?.() ?? 'none');
        let midShot = false;
        const t0 = Date.now();
        while (Date.now() - t0 < 120000) {
          const ph = await page.evaluate(() => window.__game?.phase);
          if (ph === 'ended' || ph === 'left') break;
          if (!midShot && Date.now() - t0 > 6000) { midShot = true; c = await check(page); rec.steps.push({ at: 'mid', shot: await shot(page, `${g.id}-${tier || ''}-mid`, false), issues: c.issues, errors: takeErrs(page) }); }
          await page.evaluate(() => window.__game?.autoplay?.());
          await settle(page, 1500);
        }
        rec.phase = await page.evaluate(() => window.__game?.phase);
        rec.seconds = Math.round((Date.now() - t0) / 1000);
        c = await check(page);
        rec.steps.push({ at: 'end', shot: await shot(page, `${g.id}-${tier || ''}-end`, false), issues: c.issues, errors: takeErrs(page) });
        // end card may scroll: full page too
        if (rec.phase === 'ended') {
          const again = page.locator('[data-act="again"]');
          rec.again = await again.count();
        }
      } catch (e) { rec.errors = ['harness: ' + e.message.slice(0, 200)]; }
      save();
    }
  }
  // pause card mid-round
  try {
    await page.evaluate(h => { location.hash = '#/' + h; }, `play/${list[0].id}/${hero.id}`);
    await settle(page, 1000);
    await page.locator('[data-act="start"]').click({ timeout: 3000 });
    await settle(page, 1500);
    await page.locator('[data-act="leave"]').click({ timeout: 3000 });
    await settle(page, 700);
    const c = await check(page);
    report.games.push({ game: 'pause-card', steps: [{ at: 'paused', shot: await shot(page, 'pause-card', false), issues: c.issues, errors: takeErrs(page) }] });
  } catch (e) { report.errors.push('pause: ' + e.message.slice(0, 120)); }
  await context.close();
}

// ------------------------------------------------------------------ 3b. Season 2 content: chapters 7 to 9, every mission played, new spark scenes
const NEW_MISSIONS = ['screen', 'homework', 'pancake', 'gameover', 'leftout', 'keepgoing'];
const NEW_SPARKS = ['timer', 'cards', 'spill', 'pass', 'rip', 'flyers', 'missed', 'tall', 'spin', 'rainbow'];
async function finishTracks(page, n) {
  const done = await page.evaluate(n => {
    const S = window.__crew.State;
    let s = S.get();
    for (let i = (s.tracks || []).length; i < n; i++) {
      try { S.createTrack(s.players[i % s.players.length].id, { goal: 'Goal ' + i, kind: 'move', how: 'Practise', perWeek: 3, weeks: 4 }); } catch (e) {}
    }
    s = S.get();
    (s.tracks || []).forEach((t, i) => { t.done = i < n; t.doneAt = i < n ? Date.now() : null; });
    localStorage.setItem('dancecrew:game-v1', JSON.stringify(s));
    return (s.tracks || []).filter(t => t.done).length;
  }, n);
  await page.reload();
  await page.waitForFunction(() => window.__crew && window.__crew.State.hasGame(), null, { timeout: 15000 });
  await settle(page, 800);
  takeErrs(page);
  return done;
}
async function goHash(page, r, ms = 1100) { await page.evaluate(h => { location.hash = '#/' + h; }, r); await settle(page, ms); }
const lockLines = page => page.evaluate(() => (document.querySelector('#app')?.innerText || '').split('\n').map(x => x.trim()).filter(x => /Training Track/.test(x)));

async function playMission(page, heroId, id, prefs) {
  const rec = { mission: id, prefs: prefs.join('>'), path: [], steps: [] };
  report.missions.push(rec);
  try {
    await goHash(page, 'home', 400);
    await page.evaluate(() => { for (const p of window.__crew.State.get().players) p.missionDay = null; }); // one mission a day: let the test play them all
    await goHash(page, `mission/${heroId}/${id}`, 1200);
    const start = page.locator('#app [data-act="start"]:visible');
    if (!(await start.count())) { rec.blocked = true; rec.steps.push({ at: 'no start', landed: await page.evaluate(() => location.hash), shot: await shot(page, `m-${id}-nostart`, false), errors: takeErrs(page) }); return; }
    await start.first().click({ timeout: 3000 });
    await settle(page, 600);
    let choiceShots = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 150000) {
      const st = await page.evaluate(() => { const m = window.__mission; return m ? { phase: m.phase, ready: m.ready } : null; });
      if (!st) { rec.lost = await page.evaluate(() => location.hash); break; }
      if (st.phase === 'results') break;
      if (st.phase === 'choices' && st.ready) {
        const opts = await page.$$eval('.choice[data-act="choose"]', bs => bs.filter(b => b.getBoundingClientRect().width > 0).map(b => ({ i: b.dataset.i, kind: b.dataset.kind, text: b.innerText.replace(/\s+/g, ' ').trim().slice(0, 70) })));
        if (opts.length) {
          const pick = prefs.map(k => opts.find(o => o.kind === k)).find(Boolean) || opts[0];
          rec.path.push(pick.kind);
          if (choiceShots < 2) { choiceShots++; const c = await check(page); rec.steps.push({ at: 'choices', options: opts.map(o => o.kind + ': ' + o.text), shot: await shot(page, `m-${id}-${prefs[0]}-choice${choiceShots}`, false), issues: c.issues, errors: takeErrs(page) }); }
          await page.locator(`.choice[data-act="choose"][data-i="${pick.i}"]`).first().click({ timeout: 2000 }).catch(e => rec.clickFail = (rec.clickFail || 0) + 1);
          await settle(page, 600);
          continue;
        }
      }
      if (st.phase === 'line') { const a = page.locator('#app [data-act="advance"]:visible').first(); if (await a.count()) await a.click({ timeout: 1500 }).catch(() => {}); }
      await settle(page, 450);
    }
    rec.phase = await page.evaluate(() => window.__mission?.phase || null);
    rec.kinds = await page.evaluate(() => window.__mission?.kinds || null);
    rec.seconds = Math.round((Date.now() - t0) / 1000);
    const c = await check(page);
    rec.steps.push({ at: 'end', shot: await shot(page, `m-${id}-${prefs[0]}-end`, true), issues: c.issues, errors: takeErrs(page) });
  } catch (e) { rec.errors = ['harness: ' + e.message.slice(0, 200)]; }
  save();
}

async function season2() {
  const context = await browser.newContext({ ...dev, timezoneId: 'Asia/Bangkok', locale: 'en-GB' });
  const page = await newPage(context);
  const info = await seed(page);
  const [hero] = info.ids;
  // story list before any finished track, after one, after three
  for (const n of [0, 1, 3]) {
    try {
      const done = await finishTracks(page, n);
      await goHash(page, 'story');
      const c = await check(page);
      report.story.push({ finished: done, open: await page.evaluate(async () => { const R = await import('./js/rules.js'); const { content } = await import('./js/data.js'); return [7, 8, 9].map(k => R.chapterOpen(window.__crew.State.get(), k, content.story)); }), lockLines: await lockLines(page), shot: await shot(page, `story-tracks-${n}`), issues: c.issues, errors: takeErrs(page) });
    } catch (e) { report.story.push({ finished: n, errors: ['harness: ' + e.message.slice(0, 200)] }); }
    save();
  }
  // chapters 7, 8 and 9 panel by panel (three tracks finished now)
  for (const k of [7, 8, 9]) {
    const rec = { chapter: k, panels: [] };
    report.chapters.push(rec);
    try {
      await goHash(page, 'story', 500);
      await goHash(page, `chapter/${k}`, 1200);
      rec.landed = await page.evaluate(() => location.hash);
      for (let i = 0; i < 14; i++) {
        if (!(await page.locator('#app .comic-nav [data-act="next"]:visible').count())) break;
        const c = await check(page);
        rec.panels.push({ panel: i + 1, caption: await page.evaluate(() => document.querySelector('#app .comic .caption')?.innerText || ''), bubbles: await page.evaluate(() => [...document.querySelectorAll('#app .comic .bubble, #app .comic [class*=bubble]')].map(b => b.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 4)), shot: await shot(page, `ch${k}-p${i + 1}`, false), issues: c.issues, errors: takeErrs(page) });
        await page.locator('#app .comic-nav [data-act="next"]:visible').first().click({ timeout: 3000 });
        await settle(page, 700);
      }
      const c = await check(page);
      rec.done = { text: await page.evaluate(() => document.querySelector('.chapter-done')?.innerText.replace(/\s+/g, ' ').trim() || ''), shot: await shot(page, `ch${k}-done`, false), issues: c.issues, errors: takeErrs(page) };
    } catch (e) { rec.errors = ['harness: ' + e.message.slice(0, 200)]; }
    save();
  }
  // every mission to the end along the hot-then-repair path; the new ones also along the calm path
  const all = await page.evaluate(async () => (await (await fetch('./data/missions.json')).json()).missions.map(m => m.id));
  for (const id of all) await playMission(page, hero.id, id, ['hot', 'repair', 'calm', 'words', 'minute']);
  for (const id of all.filter(x => NEW_MISSIONS.includes(x))) await playMission(page, hero.id, id, ['minute', 'words', 'calm', 'repair']);
  // Spot the Spark with only the new scenes in the pool
  try {
    const gid = await page.evaluate(async () => (await import('./js/games/registry.js')).readyGames().map(g => g.id).find(x => /spark/.test(x)) || null);
    const rec = { game: gid, scenes: [], steps: [] };
    report.sparks.push(rec);
    if (gid) {
      await goHash(page, 'home', 400);
      await page.evaluate(async ids => { const { content } = await import('./js/data.js'); content.sparks = content.sparks.filter(s => ids.includes(s.id)); }, NEW_SPARKS);
      await goHash(page, `play/${gid}/${hero.id}`, 1200);
      await page.locator('[data-act="start"]').first().click({ timeout: 3000 });
      await page.waitForFunction(() => window.__game?.phase === 'playing', null, { timeout: 15000 }).catch(() => {});
      await page.evaluate(() => window.__game?.autoplay?.());
      const t0 = Date.now(); let last = '';
      while (Date.now() - t0 < 110000) {
        const ph = await page.evaluate(() => window.__game?.phase);
        if (ph === 'ended' || ph === 'left') break;
        const cap = await page.evaluate(() => document.querySelector('.sp-cap-text')?.textContent || '');
        if (cap && cap !== last) { last = cap; if (!rec.scenes.includes(cap)) { rec.scenes.push(cap); if (rec.steps.length < 12) { const c = await check(page); rec.steps.push({ at: cap, shot: await shot(page, `spark-${rec.steps.length + 1}`, false), issues: c.issues, errors: takeErrs(page) }); } } }
        await page.evaluate(() => window.__game?.autoplay?.());
        await settle(page, 700);
      }
      rec.phase = await page.evaluate(() => window.__game?.phase);
      const c = await check(page);
      rec.steps.push({ at: 'end', shot: await shot(page, 'spark-end', false), issues: c.issues, errors: takeErrs(page) });
    }
  } catch (e) { report.errors.push('sparks: ' + e.message.slice(0, 160)); }
  save();
  await context.close();
}

// ------------------------------------------------------------------ 4. click every control once (two devices only)
const DENY = /erase|delete|remove|reset|import|export|wipe|forget|undo|leave|quit|back|logout|lock/i;
async function clickAll(info) {
  const context = await browser.newContext({ ...dev, timezoneId: 'Asia/Bangkok', locale: 'en-GB' });
  const page = await newPage(context);
  const s = await seed(page);
  const [hero] = s.ids;
  const routes = ['home', `player/${hero.id}`, `closet/${hero.id}`, `moves/${hero.id}`, 'story', `practice/${hero.id}`, 'wall', `rewards/${hero.id}`,
    `arcade/${hero.id}`, `train/${hero.id}`, `train/${hero.id}/new`, `thennow/${hero.id}`, 'studio', 'studio/edit/new', 'parent/settings', 'parent/training', 'parent/rewards', 'parent/log'];
  for (const r of routes) {
    for (let i = 0; i < 30; i++) {
      await page.evaluate(h => { if (location.hash !== '#/' + h) location.hash = '#/' + h; else window.__crew.render(); }, r);
      await settle(page, 600);
      if (r.startsWith('parent')) await unlockParent(page);
      document: {
        const ctl = page.locator('#app button:visible, #app [data-act]:visible, #app a[href]:visible');
        const n = await ctl.count();
        if (i >= n) break;
        const el = ctl.nth(i);
        const label = ((await el.getAttribute('data-act')) || '') + ' ' + ((await el.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 40);
        if (DENY.test(label)) continue;
        takeErrs(page);
        await el.click({ timeout: 2000 }).catch(e => report.clicks.push({ route: r, label, fail: e.message.split('\n')[0].slice(0, 140) }));
        await settle(page, 700);
        // after the click, look at whatever opened
        const c = await check(page);
        const errs = takeErrs(page);
        const bad = c.issues.filter(x => x.kind !== 'small-tap-target');
        if (errs.length || bad.length) report.clicks.push({ route: r, label, landed: c.hash, errors: errs, issues: bad, shot: await shot(page, `click-${r}-${i}`.replace(hero.id, 'hero')) });
        // close any modal left open
        await page.keyboard.press('Escape').catch(() => {});
        await page.evaluate(() => document.querySelectorAll('.overlay').forEach(o => o.remove()));
      }
    }
    save();
  }
  await context.close();
}

try {
  await onboarding(); save();
  const info = await screens(); save();
  await season2(); save();
  await games(); save();
  if (['iPhone SE', 'iPad Mini', 'iPhone 13', 'iPad (gen 7) landscape'].includes(DEVICE)) await clickAll(info);
} catch (e) {
  report.errors.push('fatal: ' + String(e.stack || e).slice(0, 800));
}
save();
await browser.close();
console.log('done', DEVICE);
