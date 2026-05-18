import { Dyn } from 'dyn-framework';
import { highlight } from './js/highlight.js';
import { setupArrowChapter, chapterDom, createStageRenderer } from './js/arrowChapter.js';
import { initCh1 } from './js/ch1.js';
import { setupCh3 } from './js/ch3.js';
import { setupCh6 } from './js/ch6.js';

// ── In-memory data + callbacks that can't fit in chapters.json ──

// Chapter 2's 5-item dataset — small enough that chip examples like 1...4
// and shuffle(3) land visibly.
Dyn.declareLive('ch2posts', [
  { label: 'Chapter', title: 'Intro',      date: 'Part 1', excerpt: 'Why the HTML is the framework.' },
  { label: 'Chapter', title: 'Setup',      date: 'Part 2', excerpt: 'One script tag. No build.' },
  { label: 'Chapter', title: 'Deep dive',  date: 'Part 3', excerpt: 'Records, plates, selectors.' },
  { label: 'Chapter', title: 'Gotchas',    date: 'Part 4', excerpt: 'Edge cases and sharp corners.' },
  { label: 'Chapter', title: 'Wrap-up',    date: 'Part 5', excerpt: 'Where to go from here.' },
]);

// Shape/filter callbacks for Chapter 4.
const ch4Shapes = {
  normalize: (raw) => {
    const parsed = JSON.parse(raw);
    return parsed.data.items.map((item) => ({
      title:   item.post_title,
      date:    new Date(item.posted_on).toLocaleDateString('en-US', {
                 month: 'short', day: 'numeric', year: 'numeric',
               }),
      label:   item.category.label,
      excerpt: item.summary_raw,
      state:   item.state,
    }));
  },
};
const ch4Filters = {
  published: (items) => items.filter((i) => i.state === 'published'),
  drafts:    (items) => items.filter((i) => i.state === 'draft'),
};

const CHAPTERS = await fetch('./data/chapters.json').then((r) => r.json());

// Generate per-chapter <section>s from the ChapterShell plate before any
// querySelector('.chapter-N') call below runs.
await new Dyn(document.getElementById('chapters-root'))
  .registerFilter('arrowChapters', (list) => list.filter((c) => c.mode === 'arrows'))
  .scan();

// ── Chapters ──
await initCh1(CHAPTERS[0]);

const ch2Dom = chapterDom(2);
const ch2Api = await setupArrowChapter({
  chapter: CHAPTERS[1],
  dom: ch2Dom,
  renderStage: createStageRenderer({
    dom: ch2Dom,
    stagger: { selector: '.post-card', step: 60 },
    // Ch2 shows the same tag with a different selector each stage — synth the
    // snippet from the stage attributes so the narration code matches exactly.
    renderCode: (s) => highlight(
      `<div dyn="${s.dyn}"\n  record="${s.record}"\n  plate="${s.plate}"\n/>`,
      'html',
    ),
  }),
});

const ch3Api = await setupCh3(CHAPTERS[2]);

const ch4Dom = chapterDom(4);
const ch4Api = await setupArrowChapter({
  chapter: CHAPTERS[3],
  dom: ch4Dom,
  renderStage: createStageRenderer({
    dom: ch4Dom,
    shapes: ch4Shapes,
    filters: ch4Filters,
    stagger: { selector: '.post-card', step: 50 },
  }),
});

const ch5Dom = chapterDom(5);
const ch5Api = await setupArrowChapter({
  chapter: CHAPTERS[4],
  dom: ch5Dom,
  renderStage: createStageRenderer({
    dom: ch5Dom,
    stagger: { selector: '.author-card', step: 70 },
    prepare: (stage, dom) => { dom.cards.dataset.depth = String(stage.depth); },
  }),
});

const ch6Api = await setupCh6(CHAPTERS[5]);

const ch7Dom = chapterDom(7);
const ch7Api = await setupArrowChapter({
  chapter: CHAPTERS[6],
  dom: ch7Dom,
  renderStage: createStageRenderer({
    dom: ch7Dom,
    stagger: { selector: '.dyn-default', step: 60 },
  }),
});

// ── Per-chapter theme switching ──
// Pick whichever chapter's midpoint is closest to the viewport center;
// IntersectionObserver ratios don't work on the 800vh Ch1 track.
function applyTheme(theme) {
  if (!theme) return;
  for (const [k, v] of Object.entries(theme)) {
    document.body.style.setProperty(k, v);
  }
}

const sections = [
  { el: document.querySelector('.chapter-1'), chapter: CHAPTERS[0], api: null   },
  { el: document.querySelector('.chapter-2'), chapter: CHAPTERS[1], api: ch2Api },
  { el: document.querySelector('.chapter-3'), chapter: CHAPTERS[2], api: ch3Api },
  { el: document.querySelector('.chapter-4'), chapter: CHAPTERS[3], api: ch4Api },
  { el: document.querySelector('.chapter-5'), chapter: CHAPTERS[4], api: ch5Api },
  { el: document.querySelector('.chapter-6'), chapter: CHAPTERS[5], api: ch6Api },
  { el: document.querySelector('.chapter-7'), chapter: CHAPTERS[6], api: ch7Api },
];

let activeChapterId = null;

function updateActiveChapter() {
  const centerY = window.scrollY + window.innerHeight / 2;
  let best = null;
  let bestScore = Infinity;
  for (const s of sections) {
    if (!s.el) continue;
    const top = s.el.offsetTop;
    const mid = top + s.el.offsetHeight / 2;
    const inside = centerY >= top && centerY <= top + s.el.offsetHeight;
    const score = inside ? -1 : Math.abs(centerY - mid);
    if (score < bestScore) { bestScore = score; best = s; }
  }
  if (!best || best.chapter.id === activeChapterId) return;
  activeChapterId = best.chapter.id;

  applyTheme(best.chapter.theme);
  for (const s of sections) if (s.api) s.api.setInView(s === best);
}

window.addEventListener('scroll', updateActiveChapter, { passive: true });
window.addEventListener('resize', updateActiveChapter);
updateActiveChapter();
