import { Dyn } from 'dyn-framework';
import { highlight } from './highlight.js';
import { renderNarration } from './narration.js';
import { updateSourceLayer } from './sourceLayer.js';
import { Spotlight } from './spotlight.js';

const FADE_MS = 150;

function fadeSwap(el, val) {
  if (el.textContent === val) return;
  el.classList.add('fading');
  setTimeout(() => {
    el.textContent = val;
    el.classList.remove('fading');
  }, FADE_MS);
}

/**
 * Chapter 1 is scroll-driven rather than arrow-driven, so it doesn't share
 * the arrow-chapter shell. Stages activate when their .stage-anchor has
 * the highest intersection ratio — naturally follows scroll-snap detents.
 */
export async function initCh1(chapter) {
  const tagView       = document.getElementById('tag');
  const narrationView = document.getElementById('narration');
  const narration     = document.getElementById('ch1-narration');
  const lineDyn       = document.getElementById('line-dyn');
  const lineRecord    = document.getElementById('line-record');
  const linePlate     = document.getElementById('line-plate');
  const lineClose     = document.getElementById('line-close');
  const closeInline   = document.getElementById('close-inline');
  const dynValEl      = document.getElementById('dyn-val');
  const dynAssign     = document.getElementById('dyn-assign');
  const previewPanel  = document.getElementById('preview-panel');
  const sourceLayer   = document.getElementById('source-layer');
  const cardsLayer    = document.getElementById('cards-layer');
  const previewEmpty  = document.getElementById('preview-empty');

  let activeDyn = null;
  let version   = 0;
  let interactive = false;
  let flipped = false;

  function setInteractive(on) {
    interactive = on;
    previewPanel.style.cursor = on ? 'pointer' : 'default';
    if (!on && flipped) {
      flipped = false;
      previewPanel.classList.remove('flipped');
    }
  }

  function clearPreview() {
    if (activeDyn) { activeDyn.destroy(); activeDyn = null; }
    cardsLayer.querySelectorAll('[dyn], .source-pre').forEach((el) => el.remove());
    sourceLayer.innerHTML = '';
  }

  async function renderPreview(stage) {
    const v = ++version;
    clearPreview();

    if (!stage.record && !stage.plate) {
      previewEmpty.style.display = '';
      setInteractive(false);
      return;
    }

    previewEmpty.style.display = 'none';

    const dynEl = document.createElement('div');
    dynEl.setAttribute('dyn', stage.dyn);
    if (stage.record) dynEl.setAttribute('record', stage.record);
    if (stage.plate)  dynEl.setAttribute('plate', stage.plate);
    dynEl.style.display = 'contents';
    cardsLayer.appendChild(dynEl);

    const dyn = new Dyn(dynEl);
    activeDyn = dyn;

    try {
      await dyn.scan();
    } catch (err) {
      console.error('[ch1]', err);
      if (v === version) previewEmpty.style.display = '';
      return;
    }
    if (v !== version) return;

    dynEl.querySelectorAll('.dyn-default').forEach((pre) => {
      pre.innerHTML = highlight(pre.textContent, 'json');
    });

    dynEl.querySelectorAll('.post-card').forEach((card, i) => {
      setTimeout(() => card.classList.add('visible'), i * 75);
    });

    updateSourceLayer(sourceLayer, dynEl);
    setInteractive(stage.kind !== 'ingredient');
  }

  function setDynVal(val) {
    dynAssign.classList.toggle('hidden', val === '');
    fadeSwap(dynValEl, val);
  }

  function setExpanded(on) {
    closeInline.classList.toggle('hidden', on);
    lineClose.classList.toggle('visible', on);
  }

  function applyCodeState(stage) {
    const hasDyn    = stage.dyn !== null;
    const hasRecord = stage.record !== null;
    const hasPlate  = stage.plate !== null;
    setExpanded(hasDyn);
    lineDyn.classList.toggle('visible', hasDyn);
    lineRecord.classList.toggle('visible', hasRecord);
    linePlate.classList.toggle('visible', hasPlate);
    setDynVal(stage.dyn ?? '');
  }

  function setLeftView(which) {
    narrationView.classList.toggle('active', which === 'narration');
    tagView.classList.toggle('active', which === 'tag');
  }

  let lastStage = -1;
  function applyStage(idx) {
    if (idx === lastStage) return;
    lastStage = idx;
    const stage = chapter.stages[idx];

    if (stage.kind === 'ingredient') {
      setLeftView('narration');
      renderNarration(narration, { title: stage.title, caption: stage.sub });
    } else {
      setLeftView('tag');
      applyCodeState(stage);
    }
    renderPreview(stage);
  }

  applyStage(0);

  const spotlight = new Spotlight(previewPanel, cardsLayer, () => interactive && !flipped);

  previewPanel.addEventListener('click', () => {
    if (!interactive) return;
    flipped = !flipped;
    previewPanel.classList.toggle('flipped', flipped);
    spotlight.reset();
  });

  const anchors = document.querySelectorAll('.stage-anchor');
  const anchorRatios = new Map();
  anchors.forEach((a) => anchorRatios.set(a, 0));

  const anchorIO = new IntersectionObserver((entries) => {
    for (const e of entries) anchorRatios.set(e.target, e.intersectionRatio);
    let bestEl = null, bestRatio = 0;
    for (const [el, ratio] of anchorRatios) {
      if (ratio > bestRatio) { bestRatio = ratio; bestEl = el; }
    }
    if (bestEl) applyStage(+bestEl.dataset.stage);
  }, { threshold: [0, 0.25, 0.5, 0.75, 1] });

  anchors.forEach((a) => anchorIO.observe(a));
}
