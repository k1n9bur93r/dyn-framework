import { Dyn } from 'dyn-framework';

const FADE_MS = 150;
const state = new WeakMap();

/**
 * Swap the narration record in place — first call declares + scans a live
 * alias keyed off the mount's id; later calls mutate the record so the
 * Narration plate re-patches with a single .fading class on the whole mount.
 */
export async function renderNarration(mountEl, data) {
  const key = mountEl.id.replace(/^ch(\d+)-narration$/, 'ch$1narr');
  const record = {
    title:   data.title   ?? '',
    code:    data.code    ?? '',
    js:      data.js      ?? '',
    caption: data.caption ?? '',
  };

  let s = state.get(mountEl);
  if (!s) { s = { version: 0, ready: false }; state.set(mountEl, s); }
  const v = ++s.version;

  if (!s.ready) {
    Dyn.declareLive(key, [record]);
    mountEl.setAttribute('dyn', '0');
    mountEl.setAttribute('record', key);
    mountEl.setAttribute('plate', './templates/Narration.html');
    try { await new Dyn(mountEl).scan(); } catch (err) { console.error('[narration]', err); return; }
    s.ready = true;
    return;
  }

  mountEl.classList.add('fading');
  await new Promise((r) => setTimeout(r, FADE_MS));
  if (v !== s.version) return;
  await Dyn.setRecordAt(key, 0, record);
  if (v !== s.version) return;
  mountEl.classList.remove('fading');
}
