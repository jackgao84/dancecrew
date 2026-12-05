// Before/After capture. "Record now" uses <input type="file" accept="video/*,image/*" capture>
// (the camera, dependable in an iPad home-screen app); "Pick a video or photo" is the same input
// without `capture`, so a clip that's already in Photos works too. The file is measured, checked
// against the caps in v3-config.js and kept in IndexedDB (media.js). Nothing is ever uploaded.
import * as Media from './media.js';
import { MEDIA } from './v3-config.js';
import { esc, icon } from './ui.js';

const ACCEPT = 'video/*,image/*';

/** Friendly words for a clip that can't be kept: what happened and what to do next. */
export function reasonText(r) {
  switch (r?.reason) {
    case 'long': return `That clip is ${r.seconds} seconds. Before and After clips can be up to ${MEDIA.maxClipSeconds} seconds. Want to record a shorter one?`;
    case 'big': return 'That file is too big for this iPad’s clip space. A shorter clip or a photo works great.';
    case 'full': return 'The clip space is full. A grown-up can make room in Parent mode → Settings → Clips & photos.';
    case 'unplayable': return 'This iPad can’t play that clip. Try recording a new one, or use a photo.';
    case 'kind': return 'That isn’t a video or a photo. Try another one.';
    case 'nodb': return 'This browser can’t keep clips. A grown-up can rate it instead.';
    default: return 'That one didn’t save. Try again, or use a photo instead.';
  }
}

/**
 * Two capture buttons + a status line in `host`.
 * opts: { owner: {trackId|cardId, slot}, saved({ id, kind, size, duration }) }. Returns cleanup.
 */
export function captureBlock(host, { owner = null, saved }) {
  host.innerHTML = `<div class="cap-row">
      <label class="btn pink cap-btn">${icon('camera')} <span>Record now</span>
        <input class="cap-input cap-record" type="file" accept="${ACCEPT}" capture aria-label="Record a clip or take a photo"></label>
      <label class="btn white cap-btn">${icon('photo')} <span>Pick a video or photo</span>
        <input class="cap-input cap-pick" type="file" accept="${ACCEPT}" aria-label="Pick a video or photo"></label>
    </div>
    <p class="cap-status" role="status" aria-live="polite"></p>`;
  const status = host.querySelector('.cap-status');
  let busy = false, alive = true;
  const say = (html, cls = '') => { if (alive) { status.className = 'cap-status ' + cls; status.innerHTML = html; } };

  async function take(input) {
    const file = input.files?.[0];
    input.value = '';
    if (!file || busy) return;
    if (!Media.supported()) { say(esc(reasonText({ reason: 'nodb' })), 'warn'); return; }
    busy = true;
    host.classList.add('busy');
    say(`${icon('clock')} Getting it ready…`);
    try {
      const m = await Media.measure(file);
      const used = (await Media.usage()).bytes;
      const verdict = m.ok ? Media.checkMedia({ kind: m.kind, size: file.size, duration: m.duration }, used) : { ok: false, reason: m.kind === 'video' ? 'unplayable' : 'kind' };
      if (!verdict.ok) { say(esc(reasonText(verdict)), 'warn'); return; }
      const rec = await Media.saveMedia(file, { kind: m.kind, duration: m.duration, width: m.width, height: m.height, owner });
      say(`${icon('check')} Saved on this iPad.`, 'ok');
      saved?.(rec);
    } catch (e) {
      console.warn('clip', e);
      say(esc(reasonText({ reason: 'other' })), 'warn');
    } finally {
      busy = false;
      if (alive) host.classList.remove('busy');
    }
  }
  const onChange = e => { if (e.target.matches('.cap-input')) take(e.target); };
  host.addEventListener('change', onChange);
  return () => { alive = false; host.removeEventListener('change', onChange); };
}
