import { DynStreamTypes, DynContext } from './types';
import { DynStream } from './DynStream';

/** Attribute that ties a rendered element to its plate's scope id. */
export const SCOPE_ATTR = 'data-dyn-scope';

/** Attribute on `<style>` / `<link>` that opts out of scoping. */
const GLOBAL_FLAG = 'global';

/** Marker attribute placed on injected `<style>` tags so we can locate them. */
const INJECTED_MARKER = 'data-dyn-scope-id';

/**
 * @-rules whose nested rules MUST NOT be scoped. Scoping a keyframes
 * percentage step (`0% { ... }`) or a `@font-face` rule would break it.
 */
const UNSCOPED_ATRULES = new Set([
  'keyframes',
  '-webkit-keyframes',
  '-moz-keyframes',
  'font-face',
  'page',
  'counter-style',
  'property',
  'font-feature-values',
]);

/** Cached promise for the css-tree module — only loaded when CSS is actually scoped. */
let cssTreePromise: Promise<typeof import('css-tree')> | null = null;
function loadCssTree(): Promise<typeof import('css-tree')> {
  if (!cssTreePromise) {
    cssTreePromise = import('css-tree');
  }
  return cssTreePromise;
}

/**
 * Handles CSS extraction and selector scoping for a single plate.
 *
 * Given a plate's root element and a scope id, this:
 *   1. Pulls `<style>` and `<link rel="stylesheet">` out of the plate's
 *      HTML so they never appear in the rendered template per-instance.
 *   2. Fetches external stylesheets through DynStream (cached for free).
 *   3. Rewrites each selector to require `[data-dyn-scope~="<id>"]`,
 *      leaving `@keyframes` / `@font-face` and `:global(...)` alone.
 *   4. Injects the rewritten CSS into `<head>` exactly once per scope id.
 *
 * Styles whose source text contains `{{token}}` placeholders are skipped
 * (left in the rendered template) so the existing token-binding path
 * keeps working — those remain per-instance and unscoped (legacy behaviour).
 */
export class DynStyle {
  private ctx: DynContext;

  constructor(ctx: DynContext) {
    this.ctx = ctx;
  }

  /** Process a plate root: extract, scope, and inject its stylesheets. */
  async extractAndScope(plateRoot: HTMLElement, scopeId: string): Promise<void> {
    const styleTags = Array.from(plateRoot.querySelectorAll('style'));
    const linkTags = Array.from(
      plateRoot.querySelectorAll('link[rel="stylesheet"]'),
    );

    // Collect source text + per-element metadata before mutating the DOM.
    const collected: Array<{ css: string; isGlobal: boolean }> = [];

    for (const styleEl of styleTags) {
      const css = styleEl.textContent ?? '';
      // Leave token-bearing styles alone — they need per-instance render.
      if (css.includes('{{')) continue;

      collected.push({
        css,
        isGlobal: styleEl.hasAttribute(GLOBAL_FLAG),
      });
      styleEl.remove();
    }

    for (const linkEl of linkTags) {
      const href = linkEl.getAttribute('href');
      if (!href) continue;
      let css = '';
      try {
        css = await new DynStream(
          href,
          DynStreamTypes.PLATE,
          this.ctx.streamCache,
        ).Get();
      } catch (err) {
        console.warn(`[Dyn] Failed to fetch stylesheet '${href}':`, err);
      }
      collected.push({
        css,
        isGlobal: linkEl.hasAttribute(GLOBAL_FLAG),
      });
      linkEl.remove();
    }

    if (collected.length === 0) return;

    // Dedupe: once per scope id, the rewritten + global CSS is injected once.
    if (this.ctx.injectedScopes.has(scopeId)) return;

    const scopedSources: string[] = [];
    const globalSources: string[] = [];
    for (const c of collected) {
      if (!c.css.trim()) continue;
      (c.isGlobal ? globalSources : scopedSources).push(c.css);
    }

    let scopedOutput = '';
    if (scopedSources.length > 0) {
      scopedOutput = await this.scopeCss(scopedSources.join('\n\n'), scopeId);
    }

    if (scopedOutput) this.injectStyle(scopedOutput, scopeId);
    if (globalSources.length > 0) {
      this.injectStyle(globalSources.join('\n\n'), `${scopeId}-global`);
    }

    this.ctx.injectedScopes.add(scopeId);
  }

  private injectStyle(css: string, markerValue: string): void {
    const styleEl = document.createElement('style');
    styleEl.setAttribute(INJECTED_MARKER, markerValue);
    styleEl.textContent = css;
    document.head.appendChild(styleEl);
  }

  /**
   * Parse `css`, append `[data-dyn-scope~="scopeId"]` to every compound
   * selector outside an unscoped @-rule, and stringify back.
   * Falls back to unmodified CSS on parser failure.
   */
  private async scopeCss(css: string, scopeId: string): Promise<string> {
    let csstree: typeof import('css-tree');
    try {
      csstree = await loadCssTree();
    } catch (err) {
      console.warn(
        `[Dyn] css-tree could not be loaded; CSS for scope "${scopeId}" ` +
          `will be injected unmodified.`,
        err,
      );
      return css;
    }

    let ast: any;
    try {
      ast = csstree.parse(css);
    } catch (err) {
      console.warn(
        `[Dyn] CSS parse failed for scope "${scopeId}". The stylesheet will ` +
          `be injected unmodified, which may cause style leakage.`,
        err,
      );
      return css;
    }

    const atRuleStack: string[] = [];

    csstree.walk(ast, {
      enter: (node: any) => {
        if (node.type === 'Atrule') {
          atRuleStack.push(String(node.name).toLowerCase());
          return;
        }
        if (node.type !== 'Rule') return;
        if (atRuleStack.some((n) => UNSCOPED_ATRULES.has(n))) return;
        if (!node.prelude || node.prelude.type !== 'SelectorList') return;

        node.prelude.children.forEach((sel: any) => {
          if (sel && sel.type === 'Selector') {
            this.scopeSelector(sel, scopeId, csstree);
          }
        });
      },
      leave: (node: any) => {
        if (node.type === 'Atrule') atRuleStack.pop();
      },
    });

    return csstree.generate(ast);
  }

  /**
   * Rewrite one selector. Splits on combinators into compounds, then:
   *   - If a compound contains `:global(...)`, expand the pseudo's contents
   *     in place and leave that compound unscoped (escape hatch).
   *   - Otherwise, append `[data-dyn-scope~="<id>"]` to the compound, just
   *     before any trailing `::pseudo-element` (which must stay rightmost).
   */
  private scopeSelector(
    selector: any,
    scopeId: string,
    csstree: typeof import('css-tree'),
  ): void {
    // Split children into [compound, combinator, compound, combinator, ...].
    const groups: any[][] = [[]];
    selector.children.forEach((node: any) => {
      if (node.type === 'Combinator') {
        groups.push([node]);
        groups.push([]);
      } else {
        groups[groups.length - 1].push(node);
      }
    });

    const newChildren: any[] = [];
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      if (i % 2 === 1) {
        // Combinator group — pass through.
        newChildren.push(...group);
        continue;
      }
      if (group.length === 0) continue;
      newChildren.push(...this.processCompound(group, scopeId, csstree));
    }

    selector.children.clear();
    for (const child of newChildren) {
      selector.children.appendData(child);
    }
  }

  private processCompound(
    compound: any[],
    scopeId: string,
    csstree: typeof import('css-tree'),
  ): any[] {
    // :global(...) escape hatch — inline the inner selector, drop the scope.
    const globalIdx = compound.findIndex(
      (n) => n.type === 'PseudoClassSelector' && n.name === 'global',
    );
    if (globalIdx !== -1) {
      const inner = this.extractGlobalInner(compound[globalIdx]);
      return [
        ...compound.slice(0, globalIdx),
        ...inner,
        ...compound.slice(globalIdx + 1),
      ];
    }

    const scopeNode = this.buildScopeNode(scopeId, csstree);

    // Pseudo-elements (`::before`, `::after`, etc.) must stay rightmost.
    let insertAt = compound.length;
    while (
      insertAt > 0 &&
      compound[insertAt - 1].type === 'PseudoElementSelector'
    ) {
      insertAt--;
    }
    return [
      ...compound.slice(0, insertAt),
      scopeNode,
      ...compound.slice(insertAt),
    ];
  }

  private extractGlobalInner(globalNode: any): any[] {
    const out: any[] = [];
    if (!globalNode.children) return out;
    globalNode.children.forEach((child: any) => {
      if (child && child.type === 'SelectorList' && child.children) {
        const firstSel = child.children.first;
        if (firstSel && firstSel.type === 'Selector' && firstSel.children) {
          firstSel.children.forEach((part: any) => out.push(part));
        }
      } else if (child && child.type === 'Selector' && child.children) {
        child.children.forEach((part: any) => out.push(part));
      } else if (child) {
        out.push(child);
      }
    });
    return out;
  }

  private buildScopeNode(
    scopeId: string,
    csstree: typeof import('css-tree'),
  ): any {
    // Cheap way to materialise an AttributeSelector AST node: parse a
    // one-shot selector and pull its only child out.
    const parsed: any = csstree.parse(`[${SCOPE_ATTR}~="${scopeId}"]`, {
      context: 'selector',
    });
    return parsed.children.first;
  }
}

/**
 * Add `scopeId` to an element's `data-dyn-scope` attribute, preserving any
 * existing scope ids (whitespace-separated, matched via `~=`). This is how
 * nested plates compose — the inner element ends up belonging to both
 * scopes simultaneously without one stomping the other.
 */
export function stampScope(el: HTMLElement, scopeId: string): void {
  const existing = el.getAttribute(SCOPE_ATTR);
  if (!existing) {
    el.setAttribute(SCOPE_ATTR, scopeId);
    return;
  }
  // Avoid duplicate ids on the same element.
  const tokens = existing.split(/\s+/).filter(Boolean);
  if (tokens.includes(scopeId)) return;
  tokens.push(scopeId);
  el.setAttribute(SCOPE_ATTR, tokens.join(' '));
}

/**
 * Compute a short, stable, DOM-safe scope id from the plate identifier
 * (URL, `#selector`, or a synthetic key for inline plates). djb2 hash.
 */
export function scopeIdForPlate(plateKey: string): string {
  let hash = 5381;
  for (let i = 0; i < plateKey.length; i++) {
    hash = ((hash << 5) + hash + plateKey.charCodeAt(i)) >>> 0;
  }
  return `dyn-${hash.toString(36)}`;
}
