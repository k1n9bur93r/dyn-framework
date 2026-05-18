import { Dyn } from 'dyn-framework';
import { highlight } from './highlight.js';
import { renderNarration } from './narration.js';
import { updateSourceLayer } from './sourceLayer.js';
import { Spotlight } from './spotlight.js';

const SWIPE_MIN_DX   = 60;
const SWIPE_H_V_BIAS = 1.4;

/** Standard per-chapter DOM refs produced by the ChapterShell plate. */
export function chapterDom(num) {
  const prefix = `ch${num}`;
  return {
    num,
    root:      document.querySelector(`.chapter-${num}`),
    panel:     document.getElementById(`${prefix}-panel`),
    cards:     document.getElementById(`${prefix}-cards`),
    source:    document.getElementById(`${prefix}-source`),
    narration: document.getElementById(`${prefix}-narration`),
    prev:      document.getElementById(`${prefix}-prev`),
    next:      document.getElementById(`${prefix}-next`),
    chips:     document.getElementById(`${prefix}-chips`),
  };
}

/**
 * Wire up the interaction shell shared by every arrow-mode chapter (Ch2-Ch7):
 * chips via a live alias, arrow buttons, keyboard, swipe, and optional
 * spotlight/flip-to-source. Delegates per-stage rendering to `renderStage`.
 */
export async function setupArrowChapter({ chapter, dom, renderStage, noFlip = false }) {
  const { root, panel, cards, prev, next, chips } = dom;
  let idx = 0;
  let flipped = false;
  const state = { inView: false };

  const chipsKey = `ch${chapter.num}chips`;
  Dyn.declareLive(chipsKey, chapter.stages.map((s) => ({ label: s.label })));
  chips.setAttribute('dyn', '0...n');
  chips.setAttribute('record', chipsKey);
  chips.setAttribute('plate', './templates/ChipRow.html');
  await new Dyn(chips).scan();

  chips.addEventListener('click', (e) => {
    const btn = e.target.closest('.chapter-chip');
    if (!btn || !chips.contains(btn)) return;
    const buttons = [...chips.querySelectorAll('.chapter-chip')];
    const i = buttons.indexOf(btn);
    if (i >= 0) go(i);
  });

  function go(i) {
    idx = Math.max(0, Math.min(chapter.stages.length - 1, i));
    const stage = chapter.stages[idx];
    chips.querySelectorAll('.chapter-chip').forEach((b, j) => b.classList.toggle('active', j === idx));
    prev.classList.toggle('disabled', idx === 0);
    next.classList.toggle('disabled', idx === chapter.stages.length - 1);
    renderStage(stage, idx);
  }

  prev.addEventListener('click', () => go(idx - 1));
  next.addEventListener('click', () => go(idx + 1));

  const spotlight = noFlip ? null : new Spotlight(panel, cards, () => state.inView && !flipped);
  if (!noFlip) {
    panel.addEventListener('click', () => {
      if (!state.inView) return;
      flipped = !flipped;
      panel.classList.toggle('flipped', flipped);
      spotlight.reset();
    });
  }

  window.addEventListener('keydown', (e) => {
    if (!state.inView) return;
    if (e.key === 'ArrowRight') go(idx + 1);
    if (e.key === 'ArrowLeft')  go(idx - 1);
  });

  let swipeStart = null;
  root.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.chapter-arrow')) return;
    swipeStart = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });
  root.addEventListener('pointerup', (e) => {
    if (!swipeStart || swipeStart.id !== e.pointerId) return;
    const dx = e.clientX - swipeStart.x;
    const dy = e.clientY - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) < SWIPE_MIN_DX) return;
    if (Math.abs(dx) < Math.abs(dy) * SWIPE_H_V_BIAS) return;
    go(idx + (dx < 0 ? 1 : -1));
  });
  root.addEventListener('pointercancel', () => { swipeStart = null; });

  go(0);

  return {
    setInView(v) {
      state.inView = v;
      root.classList.toggle('in-view', v);
    },
  };
}

/**
 * Builds the shared stage-render pattern used by Ch2/Ch4/Ch5/Ch7:
 * destroy prior Dyn, clear layers, render narration, build a single dynEl
 * from stage attributes, scan, highlight any dyn-default JSON, stagger
 * the caller-specified selector, and update the source layer.
 *
 * Chapters with a different shape (Ch3 multi-mount, Ch6 live alias) write
 * their own renderer instead.
 */
export function createStageRenderer({ dom, shapes, filters, stagger, renderCode, prepare }) {
  let active = null;
  let version = 0;

  return async function render(stage) {
    const v = ++version;
    if (active) { active.destroy(); active = null; }
    dom.cards.innerHTML = '';
    dom.source.innerHTML = '';

    const code = renderCode
      ? renderCode(stage)
      : (stage.code ? highlight(stage.code, stage.codelang ?? 'html') : '');

    renderNarration(dom.narration, {
      code,
      js:      stage.js ? highlight(stage.js, 'javascript') : '',
      caption: stage.caption,
    });

    if (prepare) prepare(stage, dom);

    const dynEl = document.createElement('div');
    dynEl.setAttribute('dyn', stage.dyn ?? '');
    if (stage.record) dynEl.setAttribute('record', stage.record);
    if (stage.plate)  dynEl.setAttribute('plate', stage.plate);
    if (stage.shape)  dynEl.setAttribute('shape', stage.shape);
    if (stage.filter) dynEl.setAttribute('filter', stage.filter);
    dynEl.style.display = 'contents';
    dom.cards.appendChild(dynEl);

    const dyn = new Dyn(dynEl);
    if (shapes)  dyn.registerShapes(shapes);
    if (filters) dyn.registerFilters(filters);
    active = dyn;
    try { await dyn.scan(); } catch (err) { console.error(`[ch${dom.num}]`, err); return; }
    if (v !== version) return;

    dynEl.querySelectorAll('.dyn-default').forEach((pre) => {
      pre.innerHTML = highlight(pre.textContent, 'json');
    });

    if (stagger) {
      const { selector, step } = stagger;
      dynEl.querySelectorAll(selector).forEach((el, i) => {
        setTimeout(() => el.classList.add('visible'), i * step);
      });
    }

    updateSourceLayer(dom.source, dynEl);
  };
}
