export function describeElement(el: HTMLElement): string {
  const parts: string[] = [el.tagName.toLowerCase()];
  if (el.id) parts.push(`#${el.id}`);
  if (el.hasAttribute('dyn'))    parts.push(`dyn="${el.getAttribute('dyn')}"`);
  if (el.hasAttribute('record')) parts.push(`record="${el.getAttribute('record')}"`);
  if (el.hasAttribute('plate'))  parts.push(`plate="${el.getAttribute('plate')}"`);
  const snippet = el.outerHTML.slice(0, 120).replace(/\n/g, ' ');
  return `<${parts.join(' ')}> (${snippet}${el.outerHTML.length > 120 ? '…' : ''})`;
}

export function generateGUID(): string {
  return 'xxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
