import { Dyn } from 'dyn-framework';
import { highlight } from './highlight.js';
import { renderNarration } from './narration.js';
import { setupArrowChapter, chapterDom } from './arrowChapter.js';

const DEMO_POSTS = [
  { label: 'Live', title: 'The first record',  date: 'Now', excerpt: 'Assign a field and the card patches itself.' },
  { label: 'Live', title: 'The second record', date: 'Now', excerpt: 'Every host bound to this alias rerenders.' },
  { label: 'Live', title: 'The third record',  date: 'Now', excerpt: 'No re-fetch. No full rebuild. Just a patch.' },
];
Dyn.declareLive('demoposts', DEMO_POSTS);

/**
 * Chapter 6 demonstrates live record mutation, so it keeps one persistent
 * dyn root across stages and only resets the records — no re-scan per stage.
 * The edit bar (try-it stage) writes via Dyn.setRecordAt and the bound
 * plate re-patches in place.
 */
export async function setupCh6(chapter) {
  const dom = chapterDom(6);

  let ready = false;
  let dynEl = null;
  let editBar = null;
  let editInput = null;
  let editLabel = null;
  let interactive = false;
  let editIdx = null;

  async function init() {
    if (ready) return;
    ready = true;

    dynEl = document.createElement('div');
    dynEl.setAttribute('dyn', '0...n');
    dynEl.setAttribute('record', 'demoposts');
    dynEl.setAttribute('plate', './templates/PostCard.html');
    dynEl.style.display = 'contents';
    dom.cards.appendChild(dynEl);

    editBar = document.createElement('div');
    editBar.className = 'ch6-edit-bar';
    editBar.innerHTML = `
      <span class="ch6-edit-label">Dyn.demoposts[0].title =</span>
      <input class="ch6-edit-input" type="text" placeholder="type to edit…" />
    `;
    dom.cards.appendChild(editBar);
    editLabel = editBar.querySelector('.ch6-edit-label');
    editInput = editBar.querySelector('.ch6-edit-input');

    await new Dyn(dynEl).scan();

    dynEl.addEventListener('click', (e) => {
      if (!interactive) return;
      const card = e.target.closest('.post-card');
      if (!card) return;
      const cards = [...dom.cards.querySelectorAll('.post-card')];
      const idx = cards.indexOf(card);
      if (idx < 0) return;
      selectCard(idx);
    });

    editInput.addEventListener('input', async () => {
      if (editIdx === null) return;
      const rec = { ...DEMO_POSTS[editIdx], title: editInput.value };
      await Dyn.setRecordAt('demoposts', editIdx, rec);
      const cards = [...dom.cards.querySelectorAll('.post-card')];
      if (cards[editIdx]) cards[editIdx].classList.add('selected');
    });
  }

  function selectCard(idx) {
    editIdx = idx;
    const cards = [...dom.cards.querySelectorAll('.post-card')];
    cards.forEach((c, i) => c.classList.toggle('selected', i === idx));
    const rec = Dyn.demoposts[idx];
    editInput.value = rec.title;
    editLabel.textContent = `Dyn.demoposts[${idx}].title =`;
    editInput.focus();
  }

  async function render(stage) {
    await init();

    interactive = false;
    editIdx     = null;
    editBar.classList.remove('visible');
    [...dom.cards.querySelectorAll('.post-card')].forEach((c) => c.classList.remove('selected'));
    await Dyn.setRecord('demoposts', DEMO_POSTS.map((p) => ({ ...p })));

    dom.source.innerHTML = '';
    renderNarration(dom.narration, {
      code: stage.code ? highlight(stage.code, stage.codelang ?? 'html') : '',
      caption: stage.caption,
    });

    if (stage.label === 'mutate') {
      await new Promise((r) => setTimeout(r, 500));
      await Dyn.setRecordAt('demoposts', 0, { ...DEMO_POSTS[0], title: 'Hello, live world!' });
    } else if (stage.label === 'try it') {
      interactive = true;
      editBar.classList.add('visible');
      selectCard(0);
    }
  }

  return setupArrowChapter({
    chapter,
    dom,
    renderStage: render,
    noFlip: true,
  });
}
