import { highlight } from './highlight.js';

const SKIP_ATTRS = new Set(['plateindex', 'key', 'recordindex', 'data-dyn-state']);

function serializePretty(node, depth = 0) {
  const pad = '  '.repeat(depth);
  if (node.nodeType === Node.TEXT_NODE) {
    const t = node.textContent.trim();
    return t ? pad + t : '';
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';

  const tag = node.tagName.toLowerCase();
  let attrs = '';
  for (const a of node.attributes) {
    if (SKIP_ATTRS.has(a.name.toLowerCase())) continue;
    attrs += ` ${a.name}="${a.value.replace(/"/g, '&quot;')}"`;
  }

  const kids = [...node.childNodes]
    .map((c) => serializePretty(c, depth + 1))
    .filter(Boolean);

  if (!kids.length) return `${pad}<${tag}${attrs}></${tag}>`;
  return `${pad}<${tag}${attrs}>\n${kids.join('\n')}\n${pad}</${tag}>`;
}

export function updateSourceLayer(target, dynEl) {
  const code = [...dynEl.children].map((c) => serializePretty(c, 0)).join('\n');
  target.innerHTML = highlight(code, 'html');
}
