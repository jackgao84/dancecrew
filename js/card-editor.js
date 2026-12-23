// Then → Now card editor (grown-ups). A card is about what someone can DO now that they couldn't
// before, and the practice behind it. The event (a show, a competition) goes on its own small
// "Moment" line, so a result is never the thing the card credits to practice.
import * as State from './state.js';
import * as Sound from './sound.js';
import * as R from './rules.js';
import * as Media from './media.js';
import { WALL } from './v3-config.js';
import { avatarSVG } from './avatar.js';
import { esc, icon, modal, confirmBox, toast } from './ui.js';
import { captureBlock } from './capture.js';
import { thenNowHTML, mountThenNow } from './thennow-view.js';
import { ratePicker } from './train-ui.js';
import { t } from './i18n.js';

/**
 * Open the editor. opts: { card (to edit) | null, pid (fixed player) | null }.
 * Resolves with the saved card, 'removed', or null.
 */
export function editCard({ card = null, pid = null } = {}) {
  return new Promise(resolve => {
    const crew = State.crewInOrder();
    const draft = card ? JSON.parse(JSON.stringify(card)) : {
      pid: pid || crew.find(p => p.role === 'hero')?.id || crew[0].id, date: R.dayKey(), moment: '', couldnt: '', canNow: '', practised: '', before: null, after: null,
    };
    const fresh = new Set(); // clips captured in this editor (deleted again if it's cancelled)
    const m = modal(`<div class="card-editor">
      <h2>${icon('thennow')} ${card ? 'Edit card' : 'New Then → Now card'}</h2>
      ${pid || card ? '' : `<div class="lbl">Whose card?<div class="who-row ce-who">${crew.map(p => `<button class="who ${p.id === draft.pid ? 'on' : ''}" data-pid="${p.id}" aria-pressed="${p.id === draft.pid}">
        <span class="who-av">${avatarSVG(p.avatar, { crop: 'head' })}</span><b>${esc(p.name)}</b></button>`).join('')}</div></div>`}
      <label class="lbl">When<input class="field" type="date" data-k="date" value="${esc(draft.date)}" max="${R.dayKey()}"></label>
      <label class="lbl">Couldn’t yet<input class="field" data-k="couldnt" maxlength="${WALL.textMax}" value="${esc(draft.couldnt)}" placeholder="e.g. Keep in time for the whole song" autocomplete="off"></label>
      <label class="lbl">Now I can<input class="field" data-k="canNow" maxlength="${WALL.textMax}" value="${esc(draft.canNow)}" placeholder="A skill, not a prize: what can they do now?" autocomplete="off"></label>
      <p class="nudge ce-nudge" hidden>${icon('sparkle')} That sounds like a result. Results are up to judges and luck, so put it in Moment below, and here write the skill they can do now.</p>
      <label class="lbl">Practised (what they practised to get there)<input class="field" data-k="practised" maxlength="${WALL.textMax}" value="${esc(draft.practised)}" placeholder="e.g. The routine every evening for three weeks" autocomplete="off"></label>
      <label class="lbl">Moment (optional)<input class="field" data-k="moment" maxlength="${WALL.momentMax}" value="${esc(draft.moment)}" placeholder="e.g. a show or a competition" autocomplete="off"></label>
      <div class="ce-media">
        <div class="ce-slot" data-slot="before"><h3>Then <small>(optional)</small></h3><div class="ce-prev"></div><div class="ce-cap"></div></div>
        <div class="ce-slot" data-slot="after"><h3>Now <small>(optional)</small></h3><div class="ce-prev"></div><div class="ce-cap"></div></div>
      </div>
      <div class="row between">
        ${card ? `<button class="btn small white" data-a="remove">${icon('trash')} Remove</button>` : '<span></span>'}
        <div class="row"><button class="btn white" data-a="cancel">Cancel</button><button class="btn mint" data-a="save">${icon('check')} Save card</button></div>
      </div>
    </div>`, { cls: 'card-overlay', onClose: () => finish(null) });

    let done = false;
    const slotOff = { before: null, after: null };
    function finish(v) {
      if (done) return;
      done = true;
      slotOff.before?.(); slotOff.after?.();
      // Clips captured here but not kept on a card go again.
      if (v === null || v === 'removed') for (const id of fresh) if (!State.mediaInUse(id)) Media.deleteMedia(id).catch(() => {});
      resolve(v);
    }

    const field = k => m.el.querySelector(`[data-k=${k}]`);
    const nudge = m.el.querySelector('.ce-nudge');
    const check = () => { nudge.hidden = !R.goalNudge(field('canNow').value); };
    field('canNow').addEventListener('input', check);
    check();

    const paintSlot = slot => {
      slotOff[slot]?.();
      const box = m.el.querySelector(`.ce-slot[data-slot=${slot}]`);
      const prev = box.querySelector('.ce-prev');
      const cur = draft[slot];
      prev.innerHTML = (cur?.media || cur?.rating ? thenNowHTML({ [slot]: cur, compact: true }) : '')
        + (cur?.media ? `<button class="linkish" data-a="clear" data-slot="${slot}">Remove this clip</button>` : '');
      const unmount = mountThenNow(prev);
      const offCap = captureBlock(box.querySelector('.ce-cap'), {
        owner: { cardId: card?.id || null, slot },
        saved: rec => {
          const old = draft[slot]?.media;
          if (old && fresh.has(old)) { Media.deleteMedia(old).catch(() => {}); fresh.delete(old); }
          fresh.add(rec.id);
          draft[slot] = { ...(draft[slot] || {}), media: rec.id, kind: rec.kind };
          Sound.chime();
          paintSlot(slot);
        },
      });
      slotOff[slot] = () => { unmount?.(); offCap(); };
    };
    paintSlot('before');
    paintSlot('after');

    m.el.addEventListener('click', async e => {
      const who = e.target.closest('[data-pid]');
      if (who) {
        draft.pid = who.dataset.pid;
        m.el.querySelectorAll('.ce-who .who').forEach(b => { const on = b.dataset.pid === draft.pid; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
        Sound.tap();
        return;
      }
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      Sound.tap();
      if (a === 'clear') {
        const slot = e.target.closest('[data-slot]').dataset.slot;
        const id = draft[slot]?.media;
        let rating = draft[slot]?.rating || null;
        // A finished track's card keeps a Now: removing its only clip asks for a 1–5 rating instead
        // (no second PIN: this editor is already behind it).
        if (slot === 'after' && draft.trackId && !rating) {
          rating = await ratePicker({ title: t('rateInstead'), who: draft.couldnt });
          if (!rating) { toast('Nothing was removed.'); return; }
        }
        if (id && fresh.has(id)) { Media.deleteMedia(id).catch(() => {}); fresh.delete(id); }
        draft[slot] = rating ? { ...draft[slot], media: null, kind: null, rating } : null;
        paintSlot(slot);
      }
      if (a === 'cancel') m.close();
      if (a === 'remove') {
        if (await confirmBox({ title: 'Remove this card?', text: 'The card goes from the wall. Any Training Track stays finished.', yes: 'Remove', no: 'Keep it', yesCls: 'pink' })) {
          State.removeCard(card.id);
          for (const slot of ['before', 'after']) { const id = card[slot]?.media; if (id && !State.mediaInUse(id)) Media.deleteMedia(id).catch(() => {}); }
          finish('removed');
          m.close();
        }
      }
      if (a === 'save') {
        for (const k of ['date', 'couldnt', 'canNow', 'practised', 'moment']) draft[k] = field(k).value;
        if (!draft.couldnt.trim() && !draft.canNow.trim()) {
          field('canNow').classList.remove('shake'); void field('canNow').offsetWidth; field('canNow').classList.add('shake');
          toast('Add what they couldn’t do yet, or what they can do now.', { ms: 2200 });
          return;
        }
        const saved = State.saveCard({ ...draft, id: card?.id });
        // A clip replaced while editing goes, unless something else still shows it.
        for (const slot of ['before', 'after']) { const id = card?.[slot]?.media; if (id && id !== saved[slot]?.media && !State.mediaInUse(id)) Media.deleteMedia(id).catch(() => {}); }
        fresh.clear();
        Sound.chime();
        finish(saved);
        m.close();
      }
    });
  });
}
