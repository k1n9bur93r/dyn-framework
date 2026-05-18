import { Dyn } from 'dyn-framework';
import { highlight } from './highlight.js';
import { renderNarration } from './narration.js';
import { updateSourceLayer } from './sourceLayer.js';
import { setupArrowChapter, chapterDom } from './arrowChapter.js';

/**
 * Chapter 3 renders a grid of N mounts per stage with optional <link dyn>
 * aliases, so it needs a single Dyn.scan() on the container rather than
 * the one-dynEl-per-stage pattern of the simple chapters.
 */
export async function setupCh3(chapter) {
  const dom = chapterDom(3);
  let active = null;
  let version = 0;

  async function render(stage) {
    const v = ++version;
    if (active) { active.destroy(); active = null; }
    dom.cards.innerHTML = '';
    dom.source.innerHTML = '';

    renderNarration(dom.narration, {
      code: highlight(stage.code, 'html'),
      caption: stage.caption,
    });

    const grid = document.createElement('div');
    grid.className = 'ch3-grid';
    grid.style.gridTemplateColumns = `repeat(${stage.mounts.length}, minmax(0, 1fr))`;
    dom.cards.appendChild(grid);

    if (stage.aliases) {
      for (const [alias, path] of Object.entries(stage.aliases)) {
        const link = document.createElement('link');
        link.setAttribute('dyn', '');
        link.setAttribute('href', `${path} as ${alias}`);
        dom.cards.appendChild(link);
      }
    }

    for (const mount of stage.mounts) {
      const col = document.createElement('div');
      col.className = 'ch3-col';
      const dynEl = document.createElement('div');
      dynEl.setAttribute('dyn', mount.dyn);
      dynEl.setAttribute('record', mount.record);
      dynEl.setAttribute('plate', mount.plate);
      col.appendChild(dynEl);
      grid.appendChild(col);
    }

    const dyn = new Dyn(dom.cards);
    active = dyn;
    try { await dyn.scan(); } catch (err) { console.error('[ch3]', err); return; }
    if (v !== version) return;

    dom.cards.querySelectorAll('.post-card').forEach((card, i) => {
      setTimeout(() => card.classList.add('visible'), i * 40);
    });
    updateSourceLayer(dom.source, dom.cards);
  }

  return setupArrowChapter({ chapter, dom, renderStage: render });
}
