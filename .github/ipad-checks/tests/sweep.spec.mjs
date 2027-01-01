// Plays Dance Crew at iPad size the way a child would, and checks each screen for errors and layout problems.
import { test, expect } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Sweep, seed, go, settle, unlockParent, QS } from './helpers.mjs';

test.describe.configure({ mode: 'default' });

test('first launch: onboarding to the first chapter and home', async ({ page }, testInfo) => {
  const sw = new Sweep(page, testInfo);
  await page.goto(QS);
  await settle(page, 1500);
  const names = ['The Dance Crew', 'The Groove Squad', 'Aria', 'Jayden', 'Dad', 'Mum', 'Grandma'];
  let made = false;
  for (let step = 0; step < 20; step++) {
    await sw.look(`onboarding step ${step}`);
    sw.collect(`onboarding step ${step}`);
    if (await page.evaluate(() => !!window.__crew?.State.hasGame())) made = true;
    if (made && /#\/chapter\//.test(page.url())) break;
    if (await page.locator('.pin-overlay').count()) { await unlockParent(page); continue; }
    const inputs = page.locator('#app input.field:visible');
    for (let i = 0, n = await inputs.count(); i < n; i++) if (!(await inputs.nth(i).inputValue())) await inputs.nth(i).fill(names[(step + i) % names.length]);
    const btn = page.locator('#app [data-act="next"]:visible, #app [data-act="pin"]:visible, #app [data-act="go"]:visible').last();
    if (!(await btn.count())) break;
    await expect(btn, `a next button on onboarding step ${step}`).toBeEnabled();
    await btn.tap();
    await settle(page);
  }
  expect(made, 'onboarding creates the family').toBe(true);
  await settle(page, 1200);
  expect(page.url()).toContain('#/chapter/1');
  // Tap through the first chapter comic.
  for (let i = 0; i < 16; i++) {
    const nx = page.locator('#app .comic-nav [data-act="next"]:visible');
    if (!(await nx.count())) break;
    await sw.look(`chapter 1 panel ${i + 1}`);
    await nx.first().tap();
    await settle(page, 700);
  }
  await sw.look('chapter 1 end');
  await sw.shot('chapter-1-end');
  // Reload: the family is still there and home opens.
  await page.reload();
  await page.waitForFunction(() => window.__crew?.State.hasGame(), null, { timeout: 15000 });
  await go(page, 'home');
  await expect(page.locator('#app [data-act="player"]').first()).toBeVisible();
  expect(await page.locator('#app [data-act="player"]').count()).toBe(5);
  await sw.look('home after onboarding');
  await sw.shot('home');
  await sw.finish();
});

test('home: every tile a child can tap', async ({ page }, testInfo) => {
  const sw = new Sweep(page, testInfo);
  const ids = await seed(page);
  await go(page, 'home');
  await sw.look('home');
  await sw.shot('home');
  const acts = await page.$$eval('#app [data-act]', bs => bs.filter(b => b.getBoundingClientRect().width > 0).map((b, i) => ({ i, act: b.dataset.act, id: b.dataset.id || '' })));
  for (const a of acts) {
    if (a.act === 'village' || a.act === 'sound') continue; // village leaves the app; sound is a toggle
    await go(page, 'home', 600);
    const sel = `#app [data-act="${a.act}"]${a.id ? `[data-id="${a.id}"]` : ''}`;
    await page.locator(sel).first().tap();
    await settle(page, 1000);
    if (a.act === 'parent') await unlockParent(page);
    await sw.look(`home → ${a.act}${a.id === ids.hero ? ' (Aria)' : a.id === ids.sib ? ' (Jayden)' : a.id ? ' (grown-up)' : ''}`);
    sw.collect(`home → ${a.act}`);
  }
  // Aria's page: every link on it.
  await go(page, `player/${ids.hero}`);
  await sw.shot('player-page');
  const pacts = await page.$$eval('#app [data-act]', bs => [...new Set(bs.filter(b => b.getBoundingClientRect().width > 0).map(b => b.dataset.act))]);
  for (const act of pacts) {
    if (['home'].includes(act)) continue;
    await go(page, `player/${ids.hero}`, 700);
    const b = page.locator(`#app [data-act="${act}"]:visible`).first();
    if (!(await b.count())) continue;
    await b.tap();
    await settle(page, 1000);
    await unlockParent(page);
    await sw.look(`Aria's page → ${act}`);
    await page.keyboard.press('Escape').catch(() => {});
    sw.collect(`Aria's page → ${act}`);
  }
  await sw.finish();
});

test('every screen by address, with a lived-in family', async ({ page }, testInfo) => {
  const sw = new Sweep(page, testInfo);
  const ids = await seed(page);
  const content = await page.evaluate(async () => {
    const m = await (await fetch('./data/missions.json')).json();
    const st = await (await fetch('./data/story.json')).json();
    return { missions: (m.missions || []).map(x => x.id).filter(Boolean), chapters: (st.chapters || []).length };
  });
  expect(content.missions.length, 'missions.json has missions').toBeGreaterThan(5);
  expect(content.chapters, 'story.json has Season 1 and 2 chapters').toBeGreaterThanOrEqual(9);
  const routes = [
    'home', `player/${ids.hero}`, `player/${ids.sib}`, `closet/${ids.hero}`, `moves/${ids.hero}`, 'story',
    ...Array.from({ length: content.chapters }, (_, i) => `chapter/${i + 1}`),
    ...content.missions.map(id => `mission/${ids.hero}/${id}`),
    `practice/${ids.hero}`, 'wall', `rewards/${ids.hero}`, `rest/${ids.hero}`, `arcade/${ids.hero}`, `arcade/${ids.sib}`,
    `calibrate/${encodeURIComponent('/arcade/' + ids.hero)}`, `train/${ids.hero}`, `train/${ids.hero}/new`,
    ...(ids.track ? [`track/${ids.track}`] : []), `thennow/${ids.hero}`, 'studio', 'studio/edit/new',
  ];
  for (const r of routes) {
    const label = r.replace(ids.hero, 'Aria').replace(ids.sib, 'Jayden').replace(ids.track || '~', 'track');
    await go(page, r);
    await sw.look(label);
    sw.collect(label);
  }
  const stories = await page.evaluate(() => (window.__crew.State.get().studio?.stories || []).map(s => s.id));
  expect(stories.length, 'the Story Studio starter story is there').toBeGreaterThan(0);
  for (const r of [`studio/play/${stories[0]}`, `studio/edit/${stories[0]}`]) { await go(page, r); await sw.look(r.split('/').slice(0, 2).join(' ')); sw.collect(r); }
  await sw.finish();
});

test('parent mode and settings', async ({ page }, testInfo) => {
  const sw = new Sweep(page, testInfo);
  await seed(page);
  await go(page, 'home');
  await page.locator('#app [data-act="parent"]').first().tap();
  await settle(page, 800);
  await sw.look('PIN pad');
  await unlockParent(page);
  await expect(page).toHaveURL(/#\/parent/);
  for (const r of ['parent', 'parent/log', 'parent/rewards', 'parent/history', 'parent/challenge', 'parent/training', 'parent/settings']) {
    await go(page, r);
    await unlockParent(page);
    await sw.look(r);
    sw.collect(r);
  }
  await sw.shot('settings');
  // The Add a note link opens and closes.
  await go(page, 'parent/log');
  const addNote = page.locator('#app [data-act="addNote"]');
  if (await addNote.count()) { await addNote.tap(); await settle(page, 500); await sw.look('parent/log with note open'); }
  await sw.finish();
});

const GAMES = ['beat', 'dash', 'spark', 'showdown', 'combo'];
for (const gid of GAMES) {
  test(`arcade game: ${gid}, tapped then played to the end`, async ({ page }, testInfo) => {
    const sw = new Sweep(page, testInfo);
    const ids = await seed(page);
    const g = await page.evaluate(async id => { const r = await import('./js/games/registry.js'); const g = r.gameById(id); return g && { ready: !!g.ready, kind: g.kind, tiers: (g.tiers || []).map(t => t.id) }; }, gid);
    expect(g, `${gid} is in the registry`).toBeTruthy();
    test.skip(!g.ready, `${gid} is not switched on`);
    const tiers = g.tiers.length ? g.tiers : [null];
    for (const tier of tiers) {
      const tag = gid + (tier ? ` (${tier})` : '');
      // Go the way a child does: Aria's Arcade, then the game's tile.
      await go(page, `arcade/${ids.hero}`);
      const route = g.kind === 'coop' ? `play/${gid}/${ids.hero}/${ids.sib}` : `play/${gid}/${ids.hero}`;
      await go(page, route, 1300);
      if (tier) { const t = page.locator(`[data-act="tier"][data-tier="${tier}"]`); if (await t.count()) { await t.tap(); await settle(page, 400); } }
      await sw.look(`${tag} start card`);
      const start = page.locator('[data-act="start"]');
      const blocked = await page.evaluate(() => document.querySelector('.reason-card')?.dataset.reason || '');
      expect(await start.count(), `${tag} has a Let's go button (blocked: ${blocked})`).toBeGreaterThan(0);
      await start.first().tap();
      await page.waitForFunction(() => window.__game?.phase === 'playing', null, { timeout: 15000 });
      await settle(page, 1500);
      await sw.look(`${tag} playing`);
      await sw.shot(`${tag}-playing`);
      // Taps like a child: the game's own buttons, then the middle of the stage.
      for (let i = 0; i < 8; i++) {
        const b = page.locator('.game-host button:visible, .game-host [data-act]:visible, .game-host [role=button]:visible');
        const n = await b.count();
        if (n) await b.nth(i % n).tap({ timeout: 1500 }).catch(() => {});
        else {
          const box = await page.locator('.game-host').boundingBox();
          if (box) await page.touchscreen.tap(box.x + box.width * (0.3 + 0.1 * (i % 5)), box.y + box.height * 0.6);
        }
        await settle(page, 300);
        if (await page.evaluate(() => window.__game?.phase !== 'playing')) break;
      }
      const t0 = Date.now();
      let mid = false;
      while (Date.now() - t0 < 150000) {
        const ph = await page.evaluate(() => window.__game?.phase);
        if (ph === 'ended' || ph === 'left' || !ph) break;
        if (!mid && Date.now() - t0 > 5000) { mid = true; await sw.look(`${tag} mid-round`); }
        await page.evaluate(() => window.__game?.autoplay?.());
        await settle(page, 1200);
      }
      const phase = await page.evaluate(() => window.__game?.phase);
      expect.soft(phase, `${tag} round reaches its end card`).toBe('ended');
      await settle(page, 800);
      await sw.look(`${tag} end card`);
      await sw.shot(`${tag}-end`);
      if (phase === 'ended') await expect.soft(page.locator('[data-act="again"], [data-act="quit"], [data-act="arcade"]').first(), `${tag} end card has a way on`).toBeVisible();
      sw.collect(tag);
    }
    // Pausing mid-round shows the pause card.
    await go(page, `arcade/${ids.hero}`);
    await go(page, g.kind === 'coop' ? `play/${gid}/${ids.hero}/${ids.sib}` : `play/${gid}/${ids.hero}`, 1200);
    const start = page.locator('[data-act="start"]');
    if (await start.count()) {
      await start.first().tap();
      await settle(page, 1500);
      const leave = page.locator('[data-act="leave"]:visible');
      if (await leave.count()) { await leave.first().tap(); await settle(page, 700); await sw.look(`${gid} pause card`); }
    }
    await sw.finish();
  });
}

test('missions played to the results, and a Season 2 chapter', async ({ page }, testInfo) => {
  test.setTimeout(600_000);
  const sw = new Sweep(page, testInfo);
  const ids = await seed(page);
  const all = await page.evaluate(() => import('./js/data.js').then(d => d.content.missions.map(m => m.id)));
  const pick = [...new Set([all[0], 'keepgoing', 'lastcard', all[all.length - 1]])].filter(id => all.includes(id));
  for (const [n, id] of pick.entries()) {
    await go(page, 'home', 400);
    await page.evaluate(() => { for (const p of window.__crew.State.get().players) p.missionDay = null; });
    // The first one the way a child gets there: Aria's page, Today's mission.
    if (n === 0) {
      await go(page, `player/${ids.hero}`);
      await page.locator('#app [data-act="mission"]').first().tap();
      await settle(page, 1200);
      await sw.look('today’s mission (from Aria’s page)');
    }
    await go(page, `mission/${ids.hero}/${id}`, 1200);
    const start = page.locator('#app [data-act="start"]:visible');
    expect(await start.count(), `mission ${id} has a Start button`).toBeGreaterThan(0);
    await start.first().tap();
    await settle(page, 600);
    const t0 = Date.now(), steps = [], prefs = n % 2 ? ['calm', 'words', 'repair', 'minute'] : ['hot', 'repair', 'calm', 'words'];
    let looked = 0;
    while (Date.now() - t0 < 100000) {
      const st = await page.evaluate(() => { const m = window.__mission; return m ? { phase: m.phase, ready: m.ready } : null; });
      if (steps.at(-1) !== st?.phase) steps.push(st?.phase);
      if (!st || st.phase === 'results') break;
      if (st.phase === 'choices' && st.ready) {
        const opts = await page.$$eval('.choice[data-act="choose"]', bs => bs.filter(b => b.getBoundingClientRect().width > 0).map(b => ({ i: b.dataset.i, kind: b.dataset.kind })));
        if (opts.length) {
          if (looked++ < 2) await sw.look(`mission ${id} choices`);
          const o = prefs.map(k => opts.find(x => x.kind === k)).find(Boolean) || opts[0];
          await page.locator(`.choice[data-act="choose"][data-i="${o.i}"]`).first().tap({ timeout: 2000 }).catch(() => {});
          await settle(page, 600);
          continue;
        }
      }
      if (st.phase === 'line') { const a = page.locator('#app [data-act="advance"]:visible').first(); if (await a.count()) await a.tap({ timeout: 1500 }).catch(() => {}); }
      await settle(page, 450);
    }
    const endPhase = await page.evaluate(() => window.__mission?.phase || null);
    sw.note(`mission ${id}: ${steps.join(' > ')} in ${Math.round((Date.now() - t0) / 1000)}s`);
    expect.soft(endPhase, `mission ${id} reaches results (went ${steps.join(' > ')})`).toBe('results');
    await settle(page, 800);
    await sw.look(`mission ${id} results`);
    await sw.shot(`mission-${id}-results`);
    sw.collect(`mission ${id}`);
  }
  // Season 2: open chapter 8 once two tracks are finished, panel by panel.
  await page.evaluate(() => {
    const S = window.__crew.State;
    for (const p of S.get().players) { if ((S.get().tracks || []).length >= 3) break; try { S.createTrack(p.id, { goal: 'Goal', kind: 'move', how: 'Practise', perWeek: 3, weeks: 4 }); } catch { /* one at a time */ } }
    const s2 = S.get(); s2.tracks.forEach(t => { t.done = true; t.doneAt = Date.now(); });
    localStorage.setItem('dancecrew:game-v1', JSON.stringify(s2));
  });
  await page.reload();
  await page.waitForFunction(() => window.__crew?.State.hasGame(), null, { timeout: 15000 });
  await go(page, 'story');
  await sw.look('story list, Season 2 open');
  const open = await page.evaluate(async () => { const R = await import('./js/rules.js'); const { content } = await import('./js/data.js'); return [7, 8, 9].map(k => R.chapterOpen(window.__crew.State.get(), k, content.story)); });
  expect.soft(open, 'chapters 7 to 9 open after three finished tracks').toEqual([true, true, true]);
  await go(page, 'chapter/8', 1200);
  for (let i = 0; i < 16; i++) {
    const nx = page.locator('#app .comic-nav [data-act="next"]:visible');
    if (!(await nx.count())) break;
    await sw.look(`chapter 8 panel ${i + 1}`);
    await nx.first().tap();
    await settle(page, 700);
  }
  await sw.look('chapter 8 end');
  await sw.shot('chapter-8-end');
  await sw.finish();
});

test('progress is saved and survives a reload', async ({ page }, testInfo) => {
  const sw = new Sweep(page, testInfo);
  const ids = await seed(page);
  const before = await page.evaluate(id => { const p = window.__crew.State.player(id); return { xp: p.xp, log: window.__crew.State.get().log.length }; }, ids.sib);
  // A grown-up logs a good move for Jayden in Parent mode.
  await go(page, 'home');
  await page.locator('#app [data-act="parent"]').first().tap();
  await settle(page, 700);
  await unlockParent(page);
  await go(page, 'parent/log');
  await unlockParent(page);
  await page.locator(`#app .who[data-id="${ids.sib}"]`).first().tap();
  await settle(page, 300);
  await page.locator('#app [data-act="log"]').first().tap();
  await settle(page, 1500);
  await sw.look('after logging a point');
  const after = await page.evaluate(id => { const p = window.__crew.State.player(id); return { xp: p.xp, log: window.__crew.State.get().log.length }; }, ids.sib);
  expect(after.log, 'the point is logged').toBe(before.log + 1);
  expect(after.xp).toBeGreaterThan(before.xp);
  await page.reload();
  await page.waitForFunction(() => window.__crew?.State.hasGame(), null, { timeout: 15000 });
  const reloaded = await page.evaluate(id => { const p = window.__crew.State.player(id); return { xp: p.xp, log: window.__crew.State.get().log.length }; }, ids.sib);
  expect(reloaded, 'the logged point is still there after a reload').toEqual(after);
  // Only this app's prefixed keys are used (the origin is shared with other apps).
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.filter(k => !k.startsWith('dancecrew:')), 'no unprefixed storage keys').toEqual([]);
  await sw.finish();
});

test('manifest and icons load', async ({ page, request }, testInfo) => {
  const sw = new Sweep(page, testInfo);
  await page.goto(QS);
  await page.waitForFunction(() => window.__crew, null, { timeout: 20000 });
  const links = await page.evaluate(() => ({
    manifest: document.querySelector('link[rel=manifest]')?.href,
    touch: document.querySelector('link[rel=apple-touch-icon]')?.href,
    icon: document.querySelector('link[rel=icon]')?.href,
  }));
  const res = await request.get(links.manifest);
  expect(res.status()).toBe(200);
  const m = await res.json();
  expect(m.display).toBe('standalone');
  expect(new URL(m.start_url, links.manifest).href).toBe(new URL('./', links.manifest).href);
  const sizes = {};
  for (const ic of m.icons) {
    const url = new URL(ic.src, links.manifest).href;
    const r = await request.get(url);
    expect(r.status(), url).toBe(200);
    const body = await r.body();
    if (ic.type === 'image/png') { expect(body.subarray(1, 4).toString()).toBe('PNG'); sizes[ic.src] = `${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`; expect(sizes[ic.src], ic.src).toBe(ic.sizes); }
  }
  for (const u of [links.touch, links.icon]) expect((await request.get(u)).status(), u).toBe(200);
  const touch = await (await request.get(links.touch)).body();
  expect(touch.readUInt32BE(16), 'apple-touch-icon is at least 180px').toBeGreaterThanOrEqual(180);
  await sw.finish();
});

// A little static server the test can switch off, so "offline" is real (WebKit can't emulate offline with a service worker).
function staticServer(root) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
    '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let f = path.join(root, u);
    if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
      if (!u.endsWith('/')) { res.writeHead(301, { Location: u + '/' }); return res.end(); }
      f = path.join(f, 'index.html');
    }
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

test('service worker: works offline after the first visit', async ({ page }, testInfo) => {
  const site = process.env.SITE_DIR;
  test.skip(!site, 'SITE_DIR is not set');
  const server = await staticServer(path.resolve(site));
  const base = `http://127.0.0.1:${server.address().port}/dancecrew/`;
  const sw = new Sweep(page, testInfo);
  try {
    await page.goto(base + '?sw=1&mute&seed=7');
    await page.waitForFunction(() => window.__crew, null, { timeout: 20000 });
    const ids = await seed(page, { query: base + '?sw=1&mute&seed=7' });
    const files = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      const want = await (await fetch('./sw.js')).text();
      const list = [...new Set([...want.slice(want.indexOf('const FILES'), want.indexOf('];')).matchAll(/'(\.\/[^']*)'/g)].map(m => m[1]))];
      return { scope: reg.scope, list };
    });
    expect(files.scope).toMatch(/\/dancecrew\/$/);
    await expect.poll(() => page.evaluate(async () => { const ks = await caches.keys(); const k = ks.find(x => x.startsWith('dancecrew-')); return k ? (await (await caches.open(k)).keys()).length : 0; }), { timeout: 30000, message: 'every file is in the offline cache' }).toBeGreaterThanOrEqual(files.list.length);
    // Every file the game loaded is in sw.js's list (otherwise that part breaks offline).
    const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map(e => e.name).filter(u => u.includes('/dancecrew/') && !u.includes('sw.js')).map(u => './' + new URL(u).pathname.replace(/^\/dancecrew\//, '')));
    const missing = [...new Set(loaded)].filter(u => !files.list.includes(u) && u !== './');
    expect(missing, 'files the game loaded that sw.js does not cache').toEqual([]);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
    // Switch the "internet" off.
    page.__offline = true;
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
    await page.reload();
    await page.waitForFunction(() => window.__crew?.State.hasGame(), null, { timeout: 20000 });
    await go(page, 'home');
    await expect(page.locator('#app [data-act="player"]').first(), 'home opens offline').toBeVisible();
    await sw.look('home offline');
    await go(page, `play/beat/${ids.hero}`, 1500);
    await expect(page.locator('[data-act="start"]').first(), 'a game opens offline').toBeVisible();
    await go(page, `chapter/2`, 1500);
    await sw.look('chapter offline');
    const n = await page.evaluate(() => import('./js/data.js').then(d => d.content.missions.length));
    expect(n, 'missions load offline').toBeGreaterThan(5);
    // Offline, only the background refresh may fail to load; nothing may throw.
    sw.errs.splice(0, sw.errs.length, ...sw.errs.filter(e => !/^(failed|console: Failed to load|console: .*(network|offline|Could not connect|Load failed))/i.test(e)));
    await sw.finish();
  } finally { server.close(); }
});

// A 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('Before clip: photo, video and wrong file are handled, and survive a reload', async ({ page, browserName }, testInfo) => {
  const sw = new Sweep(page, testInfo);
  const ids = await seed(page);
  await go(page, `track/${ids.track}`);
  await page.locator('#app [data-act="before"]').first().tap();
  await settle(page, 900);
  await sw.look('Before step');
  const rec = page.locator('.cap-record').first();
  expect(await rec.getAttribute('capture'), 'Record now opens the camera').not.toBeNull();
  expect(await rec.getAttribute('accept')).toContain('video/*');
  // Wrong kind of file: a friendly message, nothing saved.
  await page.locator('.cap-pick').first().setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.locator('.cap-status').first()).toContainText('isn’t a video or a photo');
  // A video, when this browser can make one (MediaRecorder on a canvas).
  const video = await page.evaluate(async () => {
    if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return null;
    const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
    const stream = c.captureStream(15);
    const type = ['video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
    if (!type) return null;
    const mr = new MediaRecorder(stream, { mimeType: type });
    const parts = []; mr.ondataavailable = e => parts.push(e.data);
    let f = 0; const iv = setInterval(() => { g.fillStyle = `hsl(${(f++ * 30) % 360},80%,50%)`; g.fillRect(0, 0, 64, 64); }, 60);
    mr.start(200); await new Promise(r => setTimeout(r, 1800)); mr.stop(); await new Promise(r => { mr.onstop = r; }); clearInterval(iv);
    const blob = new Blob(parts, { type });
    const input = document.querySelector('.cap-pick');
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'clip.' + type.split('/')[1], { type }));
    input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
    return { type, size: blob.size };
  }).catch(e => ({ error: String(e) }));
  testInfo.annotations.push({ type: 'video', description: JSON.stringify(video) });
  const media = () => page.evaluate(id => window.__crew.State.trackById(id).before?.media || null, ids.track);
  if (video && !video.error) {
    // Saved: the step redraws with the clip in it. Not saved: a friendly line says why.
    await expect.poll(async () => !!(await media()) || /can’t|didn’t|too big|full|isn’t/.test(await page.locator('.cap-status').first().innerText().catch(() => '')), { timeout: 20000, message: `a ${video.type} clip is saved or explained` }).toBe(true);
    const kept = await page.evaluate(id => window.__crew.State.trackById(id).before, ids.track);
    sw.note(`video clip ${video.type} ${video.size} bytes: ${kept?.media ? 'saved as ' + kept.kind : 'not saved: ' + await page.locator('.cap-status').first().innerText().catch(() => '?')}`);
    if (kept?.media) await expect(page.locator('.slot-now video, .slot-now img').first(), 'the clip shows in the Before step').toBeVisible();
  } else sw.note('video clip: this browser cannot make one here ' + JSON.stringify(video));
  const prev = await media();
  // A photo: saved, shown, and still there after a reload.
  await page.locator('.cap-pick').first().setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
  await expect.poll(media, { timeout: 15000, message: 'the photo is saved' }).not.toBe(prev);
  await expect(page.locator('.slot-now img').first(), 'the photo shows in the Before step').toBeVisible();
  await settle(page, 600);
  await sw.look('Before step after a photo');
  const saved = await page.evaluate(id => window.__crew.State.trackById(id).before, ids.track);
  expect(saved?.media, 'the track points at the saved photo').toBeTruthy();
  await page.reload();
  await page.waitForFunction(() => window.__crew?.State.hasGame(), null, { timeout: 15000 });
  await go(page, `track/${ids.track}`, 1500);
  const found = await page.evaluate(async id => { const M = await import('./js/media.js'); const m = await M.getMedia(id); return m ? { kind: m.kind, size: m.size } : null; }, saved.media);
  expect(found, 'the photo is still in IndexedDB after a reload').toEqual({ kind: 'photo', size: PNG.length });
  await expect(page.locator('#app img, #app video').first(), 'the Before shows on the track page').toBeVisible();
  await sw.look('track page with a Before');
  await sw.shot('track-before');
  await sw.finish();
});

test('long names (as long as the boxes allow) still fit', async ({ page }, testInfo) => {
  const sw = new Sweep(page, testInfo);
  const ids = await seed(page, { names: { game: 'Super Mega Dance Party Time', crew: 'The Extraordinary Groovers X', people: ['Anastasia-Rose Smith', 'Maximilian Alexander', 'Bartholomew Jones', 'Mum', 'Great-Grandma Eloise'] } });
  for (const r of ['home', `player/${ids.hero}`, `player/${ids.sib}`, 'story', 'chapter/1', `mission/${ids.hero}`, 'wall', `arcade/${ids.hero}`, `rewards/${ids.hero}`, `train/${ids.hero}`, `track/${ids.track}`, `thennow/${ids.hero}`, `closet/${ids.hero}`, `play/showdown/${ids.hero}/${ids.sib}`, `play/beat/${ids.hero}`]) {
    await go(page, r);
    await sw.look(r.replace(ids.hero, 'hero').replace(ids.sib, 'sib').replace(ids.track, 'track'));
    sw.collect(r);
  }
  await page.locator('#app').evaluate(() => { location.hash = '#/parent/log'; });
  await settle(page, 900);
  await unlockParent(page);
  await sw.look('parent/log');
  await sw.finish();
});

test('turning the iPad round mid-game, mid-mission and mid-chapter', async ({ page }, testInfo) => {
  test.setTimeout(480_000);
  const sw = new Sweep(page, testInfo);
  const ids = await seed(page);
  const vp = page.viewportSize();
  const turned = { width: vp.height, height: vp.width };
  const turn = async (size, where) => { await page.setViewportSize(size); await settle(page, 900); await sw.look(where); sw.collect(where); };
  for (const gid of ['beat', 'dash', 'spark', 'showdown', 'combo']) {
    const coop = await page.evaluate(async id => (await import('./js/games/registry.js')).gameById(id)?.kind === 'coop', gid);
    await go(page, coop ? `play/${gid}/${ids.hero}/${ids.sib}` : `play/${gid}/${ids.hero}`, 1300);
    await turn(turned, `${gid} start card, turned`);
    await turn(vp, `${gid} start card, back`);
    const card = await page.evaluate(() => { const o = document.querySelector('.game-overlay'); return { phase: window.__game?.phase, reason: o?.querySelector('.reason-card')?.dataset.reason || '', text: (o?.innerText || '').replace(/\s+/g, ' ').slice(0, 160), hash: location.hash }; });
    sw.note(`${gid} after turning on the start card: ${JSON.stringify(card)}`);
    expect(await page.locator('[data-act="start"]').count(), `${gid} still has its Let's go button after turning (${JSON.stringify(card)})`).toBeGreaterThan(0);
    await page.locator('[data-act="start"]').first().tap();
    await page.waitForFunction(() => window.__game?.phase === 'playing', null, { timeout: 15000 });
    await settle(page, 1200);
    await turn(turned, `${gid} playing, turned`);
    await page.evaluate(() => window.__game?.autoplay?.());
    await settle(page, 1500);
    expect.soft(await page.evaluate(() => window.__game?.phase), `${gid} keeps playing after turning`).toMatch(/playing|ended/);
    await turn(vp, `${gid} playing, back`);
    await go(page, `arcade/${ids.hero}`, 600);
  }
  await page.evaluate(() => { for (const p of window.__crew.State.get().players) p.missionDay = null; });
  await go(page, `mission/${ids.hero}/snap`, 1200);
  await page.locator('#app [data-act="start"]:visible').first().tap();
  await settle(page, 1500);
  await turn(turned, 'mission, turned');
  await turn(vp, 'mission, back');
  await go(page, 'chapter/3', 1200);
  await turn(turned, 'chapter, turned');
  await turn(vp, 'chapter, back');
  await sw.finish();
});

// Tap every control once on the main screens (not the ones that delete or leave).
const DENY = /erase|delete|remove|reset|import|export|wipe|forget|undo|leave|quit|back|lock|exit|village|share|saveFile|pack/i;
test('tap every control once on the main screens', async ({ page }, testInfo) => {
  test.setTimeout(600_000);
  const sw = new Sweep(page, testInfo);
  const ids = await seed(page);
  const routes = ['home', `player/${ids.hero}`, `closet/${ids.hero}`, `moves/${ids.hero}`, 'story', 'wall', `rewards/${ids.hero}`,
    `arcade/${ids.hero}`, `train/${ids.hero}`, `train/${ids.hero}/new`, `track/${ids.track}`, `thennow/${ids.hero}`, 'studio', 'studio/edit/new', 'parent/settings', 'parent/training', 'parent/rewards', 'parent/log'];
  let tapped = 0;
  for (const r of routes) {
    const label = r.replace(ids.hero, 'Aria').replace(ids.track, 'track');
    for (let i = 0; i < 30; i++) {
      await page.evaluate(h => { if (location.hash !== '#/' + h) location.hash = '#/' + h; else window.__crew.render(); }, r);
      await settle(page, 500);
      if (r.startsWith('parent')) await unlockParent(page);
      const ctl = page.locator('#app button:visible, #app [data-act]:visible, #app a[href]:visible');
      const n = await ctl.count();
      if (i >= n) break;
      const el = ctl.nth(i);
      const name = (((await el.getAttribute('data-act')) || '') + ' ' + ((await el.innerText().catch(() => '')) || '')).replace(/\s+/g, ' ').trim().slice(0, 40);
      if (DENY.test(name)) continue;
      sw.collect(`${label} before tap`);
      await el.tap({ timeout: 2000 }).catch(() => {});
      tapped++;
      await settle(page, 600);
      await unlockParent(page);
      await sw.look(`${label} → ${name}`);
      sw.collect(`${label} → ${name}`);
      await page.keyboard.press('Escape').catch(() => {});
      await page.evaluate(() => document.querySelectorAll('.overlay').forEach(o => o.remove()));
    }
  }
  sw.note(`tapped ${tapped} controls`);
  await sw.finish();
});

test('flows a child finishes: a new Training Track, a Story Studio story, a new look', async ({ page }, testInfo) => {
  test.setTimeout(360_000);
  const sw = new Sweep(page, testInfo);
  const ids = await seed(page);
  // 1. Jayden starts a Training Track with the wizard.
  await go(page, `train/${ids.sib}/new`);
  for (let step = 0; step < 12 && !/#\/track\//.test(page.url()); step++) {
    const c = await sw.look(`new track step ${step + 1}`);
    if (c.issues.some(i => i.kind === 'page-scrolls-sideways')) { await settle(page, 2500); await sw.look(`new track step ${step + 1}, 2.5 s later`); }
    const boxes = page.locator('#app input.field:visible, #app textarea.field:visible');
    for (let i = 0, n = await boxes.count(); i < n; i++) if (!(await boxes.nth(i).inputValue())) await boxes.nth(i).fill(i ? 'Five goes after school' : 'Handstand');
    const kind = page.locator('#app [data-act="kind"]:visible');
    if ((await kind.count()) && !(await page.locator('#app [data-act="kind"].on').count())) await kind.first().tap();
    const next = page.locator('#app [data-act="next"]:visible, #app [data-act="done"]:visible, #app [data-act="go"]:visible, #app [data-act="start"]:visible, #app [data-a="next"]:visible').last();
    if (!(await next.count())) break;
    await next.tap();
    await settle(page, 900);
    await unlockParent(page);
  }
  await settle(page, 800);
  const made = await page.evaluate(id => (window.__crew.State.get().tracks || []).filter(t => t.pid === id).map(t => t.goal), ids.sib);
  expect.soft(made, 'Jayden has the new track').toContain('Handstand');
  await sw.look('new track page');
  sw.note(`new track ends on ${await page.evaluate(() => location.hash.replace(/[a-z0-9]{8,}/g, 'id'))}: ${await page.evaluate(() => document.querySelector('#app')?.innerText.replace(/\s+/g, ' ').slice(0, 200))}`);
  // 2. Aria writes a story in the Story Studio, tries it, saves it.
  await go(page, 'studio/edit/new');
  await page.locator('#app [data-act="author"]').first().tap();
  await page.locator('#app input.field[data-k="title"]').fill('The Big Show');
  await page.locator('#app textarea.st-scene').fill('Aria forgets the last step of the dance. What does she do?');
  await sw.look('studio editor filled');
  await page.locator('#app [data-act="try"]').tap();
  await settle(page, 1200);
  await sw.look('studio try-out');
  const endBtn = page.locator('[data-act="end"]:visible, [data-act="pick"]:visible').first();
  if (await endBtn.count()) { await endBtn.tap(); await settle(page, 900); await sw.look('studio try-out end'); }
  await page.keyboard.press('Escape').catch(() => {});
  await go(page, 'studio');
  let stories = await page.evaluate(() => (window.__crew.State.get().studio?.stories || []).map(s => s.title));
  if (!stories.includes('The Big Show')) {
    // Try-out may not save: save the draft from the editor.
    await go(page, 'studio/edit/new');
    await page.locator('#app [data-act="author"]').first().tap();
    await page.locator('#app input.field[data-k="title"]').fill('The Big Show');
    await page.locator('#app textarea.st-scene').fill('Aria forgets the last step of the dance. What does she do?');
    await page.locator('#app [data-act="save"]').tap();
    await settle(page, 1200);
    await unlockParent(page);
  }
  await page.reload();
  await page.waitForFunction(() => window.__crew?.State.hasGame(), null, { timeout: 15000 });
  stories = await page.evaluate(() => (window.__crew.State.get().studio?.stories || []).map(s => s.title));
  expect.soft(stories, 'the story is still there after a reload').toContain('The Big Show');
  await go(page, 'studio');
  await sw.look('studio list with the new story');
  // 3. Aria changes her look in the Closet; it stays after a reload.
  const before = await page.evaluate(id => JSON.stringify(window.__crew.State.player(id).avatar), ids.hero);
  await go(page, `closet/${ids.hero}`);
  const sw2 = page.locator('#app .swatch:not(.on):visible');
  if (await sw2.count()) await sw2.nth(Math.min(2, (await sw2.count()) - 1)).tap();
  const tabs = page.locator('#app [data-act="tab"]:visible');
  if ((await tabs.count()) > 1) { await tabs.nth(1).tap(); await settle(page, 500); const it = page.locator('#app .editor-host button:not(.on):not([data-act="tab"]):visible'); if (await it.count()) await it.nth(1).tap().catch(() => {}); }
  await settle(page, 500);
  await sw.look('closet after changes');
  await page.locator('#app [data-act="done"]').tap();
  await settle(page, 800);
  await page.reload();
  await page.waitForFunction(() => window.__crew?.State.hasGame(), null, { timeout: 15000 });
  const after = await page.evaluate(id => JSON.stringify(window.__crew.State.player(id).avatar), ids.hero);
  expect.soft(after, 'the new look is kept after a reload').not.toBe(before);
  await sw.finish();
});

test('first time on this iPad: tune the beat, then play', async ({ page }, testInfo) => {
  const sw = new Sweep(page, testInfo);
  const ids = await seed(page);
  await page.evaluate(() => localStorage.removeItem('dancecrew:calibration'));
  await page.reload();
  await page.waitForFunction(() => window.__crew?.State.hasGame(), null, { timeout: 15000 });
  await go(page, `play/beat/${ids.hero}`, 1300);
  const tune = page.locator('[data-act="calibrate"]:visible');
  await expect(tune, 'a new iPad is asked to tune the beat').toBeVisible();
  await sw.look('beat start card, not tuned');
  await tune.tap();
  await settle(page, 900);
  await expect(page).toHaveURL(/#\/calibrate\//);
  await sw.look('tune the beat');
  await page.locator('[data-act="begin"]').tap();
  await settle(page, 300);
  await page.evaluate(() => window.__calibrate?.autoplay(0.03, 0.01));
  await expect.poll(() => page.evaluate(() => window.__calibrate?.phase ?? 'left'), { timeout: 30000, message: 'tuning finishes' }).toMatch(/done|saved|again|left/);
  await settle(page, 1200);
  await sw.look('tune the beat, finished');
  const phase = await page.evaluate(() => window.__calibrate?.phase ?? 'left');
  const saved = await page.evaluate(() => localStorage.getItem('dancecrew:calibration'));
  sw.note(`tuning ended in phase ${phase}, saved ${saved}`);
  expect.soft(saved, 'the tuning is saved on this iPad').toBeTruthy();
  // Back at the game (by itself or with the back button), the tune step is gone and Let's go works.
  if (!/#\/play\//.test(page.url())) { const b = page.locator('#app [data-act="back"]:visible').first(); if (await b.count()) await b.tap(); await settle(page, 1200); }
  await expect(page, 'tuning goes back to the game').toHaveURL(/#\/play\/beat\//);
  await expect(page.locator('[data-act="calibrate"]:visible')).toHaveCount(0);
  await page.locator('[data-act="start"]').first().tap();
  await page.waitForFunction(() => window.__game?.phase === 'playing', null, { timeout: 15000 });
  await sw.finish();
});
