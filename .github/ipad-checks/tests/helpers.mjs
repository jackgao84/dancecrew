// Shared helpers for the iPad checks: error capture, a seeded family, layout checks.
import { expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

export const QS = '?mute&seed=7&speed=3';

// Layout problems that a child would hit. Each one fails the test.
export const HARD = new Set([
  'page-scrolls-sideways', 'control-off-screen-sideways', 'control-off-screen-cannot-scroll',
  'control-clipped', 'control-covered', 'text-off-screen', 'text-cut-off',
]);

/** Runs inside the page. Looks at the top layer only (open modal, game card, or the page). */
export function CHECK(minTap) {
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
  if (docW > vw + 1) {
    issues.push({ kind: 'page-scrolls-sideways', el: 'html', text: '', rect: [0, 0, docW, 0], extra: `${docW}px wide in a ${vw}px screen` });
    // Name the deepest elements that reach past the right edge, and whether they are moving.
    const out = [...document.body.querySelectorAll('*')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1; });
    const leaves = out.filter(el => !out.some(o => o !== el && el.contains(o)));
    for (const el of leaves.slice(0, 6)) {
      const cs = getComputedStyle(el);
      const chain = []; for (let a = el; a && a !== document.body && chain.length < 4; a = a.parentElement) chain.push(a.tagName.toLowerCase() + (typeof a.className === 'string' && a.className ? '.' + a.className.trim().split(/\s+/).slice(0, 2).join('.') : ''));
      say('widener', el, `right=${Math.round(el.getBoundingClientRect().right)} w=${Math.round(el.getBoundingClientRect().width)} transform=${cs.transform} anim=${el.getAnimations().map(a => a.animationName || a.constructor.name + ':' + a.playState).join(',')} in ${chain.join(' < ')}`);
    }
  }
  const overlays = [...document.querySelectorAll('.overlay')].filter(o => !o.classList.contains('leaving') && shown(o));
  const gameOverlay = document.querySelector('.game-overlay');
  let scope = document.body;
  if (overlays.length) scope = overlays[overlays.length - 1];
  else if (gameOverlay && !gameOverlay.hidden && gameOverlay.children.length) scope = gameOverlay;

  const inFixed = el => { for (let a = el; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).position === 'fixed') return true; return false; };
  const scrollsY = el => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const cs = getComputedStyle(a); if (/(auto|scroll)/.test(cs.overflowY) && a.scrollHeight > a.clientHeight + 1) return true; } return false; };
  const scrollsX = el => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const cs = getComputedStyle(a); if (/(auto|scroll)/.test(cs.overflowX) && a.scrollWidth > a.clientWidth + 1) return true; } return false; };

  const controls = [...scope.querySelectorAll('button, a[href], input, select, textarea, [role=button], [data-act]')].filter(shown);
  for (const el of controls) {
    if (el.closest('[aria-hidden=true]')) continue;
    if (el.matches('input[type=file]')) continue; // hidden inside its label button
    const r = el.getBoundingClientRect();
    if ((r.right > vw + 2 || r.left < -2) && !scrollsX(el)) say('control-off-screen-sideways', el);
    if (inFixed(el) && !scrollsY(el) && (r.bottom > vh + 2 || r.top < -2)) say('control-off-screen-cannot-scroll', el, `screen is ${vh}px tall`);
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (/(auto|scroll)/.test(cs.overflowX + ' ' + cs.overflowY)) break;
      if (/(hidden|clip)/.test(cs.overflowX + ' ' + cs.overflowY)) {
        const ar = a.getBoundingClientRect();
        if (r.right > ar.right + 3 || r.left < ar.left - 3 || r.bottom > ar.bottom + 3 || r.top < ar.top - 3)
          say('control-clipped', el, 'cut by ' + a.tagName.toLowerCase() + '.' + String(a.className).split(/\s+/).slice(0, 2).join('.'));
        break;
      }
    }
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (cy > 0 && cy < vh && cx > 0 && cx < vw) {
      const top = document.elementFromPoint(cx, cy);
      if (top && !el.contains(top) && !top.contains(el) && getComputedStyle(top).pointerEvents !== 'none' && !top.closest('.toast')) { // a toast is brief and moves on
        const tcls = String(top.className?.baseVal ?? top.className).split(/\s+/).slice(0, 2).join('.');
        say('control-covered', el, 'under ' + top.tagName.toLowerCase() + (tcls ? '.' + tcls : ''));
      }
    }
    const tag = el.tagName.toLowerCase();
    // iPad Safari zooms the page in when a text box under 16px gets focus.
    if (['input', 'textarea', 'select'].includes(tag) && !/^(checkbox|radio|range|file|button|submit|color)$/.test(el.type || '') && parseFloat(getComputedStyle(el).fontSize) < 16)
      say('zooms-on-focus', el, getComputedStyle(el).fontSize);
    if ((r.width < minTap || r.height < minTap) && !['input', 'textarea', 'select'].includes(tag) && !el.classList.contains('linkish'))
      say('small-tap-target', el, `${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  for (const el of scope.querySelectorAll('h1,h2,h3,h4,p,b,strong,span,small,label,li,button,.btn,.chip')) {
    if (!shown(el) || el.closest('[aria-hidden=true]') || el.closest('svg')) continue;
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.right > vw + 2 && !scrollsX(el)) { say('text-off-screen', el); continue; }
    if (cs.textOverflow === 'ellipsis') continue;
    if (/(hidden|clip)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 2) say('text-cut-off', el, `${el.scrollWidth}px of text in ${el.clientWidth}px`);
    if (/(hidden|clip)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 3 && cs.webkitLineClamp === 'none') say('text-cut-off', el, `${el.scrollHeight}px tall text in ${el.clientHeight}px`);
  }
  return { issues, hash: location.hash, scope: scope === document.body ? 'page' : String(scope.className || 'overlay') };
}

/** Collects uncaught errors, console errors and failed requests for one page. */
export function watch(page) {
  const errs = [];
  page.on('pageerror', e => errs.push('uncaught: ' + String(e.stack || e.message || e).slice(0, 600)));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 400)); });
  page.on('requestfailed', r => { if (r.url().includes('/dancecrew/') && !page.__offline) errs.push('failed: ' + r.url() + ' ' + (r.failure()?.errorText || '')); });
  page.on('response', r => { if (r.url().includes('/dancecrew/') && r.status() >= 400) errs.push(`http ${r.status()}: ` + r.url()); });
  return errs;
}

/** One record per test: layout issues and errors, printed as ISSUE/ERROR lines so CI logs can be grepped. */
export class Sweep {
  constructor(page, testInfo) {
    this.page = page; this.info = testInfo; this.errs = watch(page); this.hard = []; this.soft = []; this.visited = [];
  }
  async look(where, { minTap = 44 } = {}) {
    await calm(this.page);
    let c;
    try { c = await this.page.evaluate(CHECK, minTap); } catch (e) { c = { issues: [{ kind: 'check-failed', el: '', text: e.message.slice(0, 160), rect: [] }], hash: '' }; }
    const seen = new Set();
    for (const i of c.issues) {
      const key = i.kind + i.el + i.text;
      if (seen.has(key)) continue;
      seen.add(key);
      const line = `${this.info.project.name} | ${where} | ${i.kind} | ${i.el} | ${i.text} | ${JSON.stringify(i.rect)} | ${i.extra || ''}`;
      if (HARD.has(i.kind) || i.kind === 'check-failed') { this.hard.push(line); console.log('ISSUE ' + line); }
      else { this.soft.push(line); console.log('NOTE ' + line); }
    }
    this.visited.push({ where, hash: c.hash, scope: c.scope, n: c.issues.length });
    return c;
  }
  takeErrors(where) {
    const out = this.errs.splice(0).map(e => `${this.info.project.name} | ${where} | ${e}`);
    for (const e of out) console.log('ERROR ' + e);
    return out;
  }
  async shot(name) {
    try { await this.info.attach(name, { body: await this.page.screenshot({ type: 'jpeg', quality: 50 }), contentType: 'image/jpeg' }); } catch { /* optional */ }
  }
  /** Fails the test (softly, so the sweep carries on) when anything hard was found. */
  async finish(where = 'end') {
    const errors = this.takeErrors(where);
    this.errorsAll = (this.errorsAll || []).concat(errors);
    const body = JSON.stringify({ test: this.info.title, project: this.info.project.name, hard: this.hard, soft: this.soft, errors: this.errorsAll, visited: this.visited, log: this.log || [] }, null, 1);
    const dir = path.join(this.info.config.rootDir, '..', 'results', 'sweep');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${this.info.project.name}--${this.info.title.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.json`), body);
    expect.soft(this.errorsAll, 'no uncaught or console errors, no failed loads').toEqual([]);
    expect.soft(this.hard, 'no sideways scroll, nothing cut off, covered or off screen').toEqual([]);
  }
  note(line) { (this.log ||= []).push(line); }
  collect(where) { this.errorsAll = (this.errorsAll || []).concat(this.takeErrors(where)); }
}

export const settle = (page, ms = 900) => page.waitForTimeout(ms);

/** Waits for pop-in animations, toasts and celebrations to finish, so only what stays on screen is checked. */
export async function calm(page) {
  await page.evaluate(async () => {
    // Celebrations either close by themselves or wait for "Tap to keep going": tap them like a child would.
    const until = Date.now() + 12000;
    let since = Date.now();
    const busy = () => document.querySelector('.celebrate');
    while (busy() && Date.now() < until) {
      await new Promise(r => setTimeout(r, 200));
      if (busy() && Date.now() - since > 3500) { (busy().querySelector('[data-close]') || busy()).dispatchEvent(new MouseEvent('click', { bubbles: true })); since = Date.now(); }
    }
    const anims = document.getAnimations().filter(a => { const t = a.effect?.getComputedTiming?.(); return t && Number.isFinite(t.endTime) && a.playState === 'running'; });
    await Promise.race([Promise.all(anims.map(a => a.finished.catch(() => {}))), new Promise(r => setTimeout(r, 2000))]);
  }).catch(() => {});
}
export async function go(page, hash, ms = 1100) {
  await page.evaluate(h => { location.hash = '#/' + h; }, hash);
  await settle(page, ms);
}

/** A family of five with some history, like the real iPad after a few weeks. */
export async function seed(page, { query = QS, names = null } = {}) {
  await page.goto(query);
  await page.waitForFunction(() => window.__crew, null, { timeout: 20000 });
  const info = await page.evaluate(async names => {
    const S = window.__crew.State;
    const R = await import('./js/rules.js');
    const n = names || { game: 'Dance Crew', crew: 'The Groove Squad', people: ['Aria', 'Jayden', 'Dad', 'Mum', 'Grandma'] };
    S.createGame({ gameName: n.game, crewName: n.crew, heroName: n.people[0], heroAvatar: null,
      others: n.people.slice(1).map(name => ({ name })), pin: '1234' });
    const s = S.get();
    const [hero, sib] = s.players;
    for (const t of ['firstAsk', 'words', 'kind', 'rewind', 'tryFirst']) S.addEntry(hero.id, t, 'test note');
    S.addEntry(sib.id, 'kind', '');
    const tr = S.createTrack(hero.id, { goal: 'Cartwheel', kind: 'move', how: 'Practise on the grass', perWeek: 3, weeks: 4 });
    const s2 = S.get();
    s2.arcade = { ...s2.arcade, capMin: 60, windDown: 'off' };
    s2.showdown = { openedWeek: R.weekKey(), opened: [R.weekKey()] };
    for (const p of s2.players) p.tickets = 10;
    s2.players[0].xp = Math.max(s2.players[0].xp, 1500);
    s2.players[0].stars = 120;
    localStorage.setItem('dancecrew:game-v1', JSON.stringify(s2));
    localStorage.setItem('dancecrew:calibration', JSON.stringify({ offset: 0, at: Date.now() }));
    return { hero: hero.id, sib: sib.id, track: tr?.id || null };
  }, names);
  await page.reload();
  await page.waitForFunction(() => window.__crew && window.__crew.State.hasGame(), null, { timeout: 20000 });
  await settle(page, 800);
  return info;
}

/** Types the PIN on the pad when it shows. */
export async function unlockParent(page, pin = '1234') {
  for (let i = 0; i < 2; i++) {
    if (!(await page.locator('.pin-overlay .pin-key[data-k="1"]').count())) return;
    for (const k of pin) await page.locator(`.pin-overlay .pin-key[data-k="${k}"]`).first().tap({ timeout: 3000 }).catch(() => {});
    await settle(page, 700);
  }
}
