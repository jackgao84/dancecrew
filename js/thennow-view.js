// "Then vs Now": the Before and After side by side (stacked on phones), with the practice in
// between. Videos are muted, inline and never autoplay; a big play button on each (tap the clip to
// pause), and "Play both" starts them together. A
// grown-up's rating shows as a skill meter in words. A clip that isn't on this iPad (deleted, or a
// backup restored on another iPad) shows a friendly placeholder — never an error.
import * as Media from './media.js';
import { esc, icon } from './ui.js';
import { skillMeter, fmtDay, plural } from './train-ui.js';

const has = x => !!(x && (x.media || x.rating));

function side(slot, x, label, day, compact) {
  const media = x?.media
    ? `<div class="tn-media loading" data-id="${esc(x.media)}" data-kind="${esc(x.kind || '')}"><span class="tn-ph">${icon(x.kind === 'photo' ? 'photo' : 'camera')}</span></div>`
    : x?.rating ? '' : `<div class="tn-media empty"><span class="tn-ph">${icon('camera')}<small>${slot === 'before' ? 'No Before saved' : 'No After saved'}</small></span></div>`;
  return `<figure class="tn-side tn-${slot}">
    ${compact ? '' : `<figcaption><b>${label}</b>${day ? `<small>${esc(fmtDay(day))}</small>` : ''}</figcaption>`}
    ${media}${x?.rating ? skillMeter(x.rating, label) : ''}
  </figure>`;
}

/**
 * opts: { before, after, sessions (number, optional), startDay, endDay, compact }
 * With only one side given (compact), shows just that side.
 */
export function thenNowHTML({ before = null, after = null, sessions = null, startDay = null, endDay = null, compact = false } = {}) {
  const sides = [];
  if (has(before) || !compact) sides.push(side('before', before, 'Then', startDay, compact));
  if (sessions != null || (!compact && sides.length)) sides.push(`<div class="tn-mid">${icon('sprout')}<b>${sessions != null ? esc(plural(sessions, 'practice session')) : 'Practice'}</b></div>`);
  if (has(after) || !compact) sides.push(side('after', after, 'Now', endDay, compact));
  const videos = [before, after].filter(x => x?.media && x.kind === 'video').length;
  const flat = before?.rating && after?.rating && after.rating <= before.rating;
  return `<div class="thennow ${compact ? 'compact' : ''}">
    <div class="tn-row">${sides.join('')}</div>
    ${flat && !compact ? '<p class="tn-note">Some skills take more than one track. What’s the tricky bit?</p>' : ''}
    ${videos === 2 ? `<div class="row center-row"><button class="btn sky tn-play" type="button">${icon('play')} Play both</button></div>` : ''}
  </div>`;
}

/** Loads the clips/photos into a rendered thenNowHTML. Returns a cleanup (revokes URLs, stops playback). */
export function mountThenNow(root) {
  if (!root) return null;
  const urls = [];
  let alive = true;
  root.querySelectorAll('.tn-media[data-id]').forEach(async box => {
    const rec = await Media.getMedia(box.dataset.id).catch(() => null);
    if (!alive) return;
    box.classList.remove('loading');
    if (!rec) {
      box.classList.add('missing');
      box.innerHTML = `<span class="tn-ph">${icon('camera')}<small>Clip not on this iPad</small></span>`;
      return;
    }
    const url = URL.createObjectURL(rec.blob);
    urls.push(url);
    const which = box.closest('.tn-before') ? 'Before' : 'After';
    box.innerHTML = rec.kind === 'photo'
      ? `<img src="${url}" alt="${which} photo">`
      : `<video src="${url}" playsinline muted preload="metadata" aria-label="${which} clip"></video>
        <button class="tn-one" type="button" aria-label="Play the ${which} clip">${icon('play')}</button>`;
    const v = box.querySelector('video');
    if (v) {
      const sync = () => box.classList.toggle('playing', !v.paused && !v.ended);
      v.addEventListener('play', sync); v.addEventListener('pause', sync); v.addEventListener('ended', sync);
    }
  });
  const play = v => { try { if (v.ended) v.currentTime = 0; } catch { /* not loaded */ } v.play?.().catch(() => {}); };
  const onClick = e => {
    if (e.target.closest('.tn-play')) {
      const vids = [...root.querySelectorAll('.tn-media video')];
      vids.forEach(v => { try { v.pause(); v.currentTime = 0; } catch { /* not loaded */ } });
      vids.forEach(play);
      return;
    }
    const box = e.target.closest('.tn-media');
    const v = box?.querySelector('video');
    if (!v) return;
    if (v.paused || v.ended) play(v); else v.pause();
  };
  root.addEventListener('click', onClick);
  return () => {
    alive = false;
    root.removeEventListener('click', onClick);
    // Detach the media first, then let go of the bytes a moment later (revoking a URL a <video>
    // is still reading makes WebKit log a load error).
    root.querySelectorAll('video').forEach(v => { try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* gone */ } });
    root.querySelectorAll('.tn-media img').forEach(i => i.removeAttribute('src'));
    setTimeout(() => urls.forEach(u => URL.revokeObjectURL(u)), 1500);
  };
}
