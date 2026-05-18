import { PlateObjItem, DynStreamTypes, DynContext, createDynContext, ParsedPlate } from './types';
import { DynAlias } from './DynAlias';
import { DynStream } from './DynStream';
import { DynStyle, stampScope, scopeIdForPlate } from './DynStyle';
import { generateGUID } from './dynUtils';

export class DynPlate {
  private ctx: DynContext;
  private alias: DynAlias;
  private style: DynStyle;

  constructor(ctx?: DynContext) {
    this.ctx = ctx ?? createDynContext();
    this.alias = new DynAlias(this.ctx.aliases);
    this.style = new DynStyle(this.ctx);
  }

  private createPlateObjItem(propValue: any, recordIndex: string): PlateObjItem {
    return { value: propValue, isArray: false, arrayValues: [], recordIndexPath: recordIndex };
  }

  /**
   * Resolve a stable scope id for this plate. URL- and selector-loaded
   * plates share a scope id across all elements that reference them, so
   * the rewritten stylesheet is injected once. Inline plates (no `plate=`)
   * get a fresh id per call so their CSS stays isolated to that one element.
   */
  private resolveScopeId(plateRef: string | null): string {
    if (!plateRef) {
      // Inline plate — never shared, so no caching key.
      return scopeIdForPlate(`inline:${generateGUID()}`);
    }
    const existing = this.ctx.plateScopes.get(plateRef);
    if (existing) return existing;
    const id = scopeIdForPlate(plateRef);
    this.ctx.plateScopes.set(plateRef, id);
    return id;
  }

  async parse(htmlElement: HTMLElement): Promise<ParsedPlate> {
    let plateAttributeValue = htmlElement.getAttribute('plate');
    if (plateAttributeValue) {
      plateAttributeValue = this.alias.FetchOrSetAliasIfApplicable(plateAttributeValue);
      if (plateAttributeValue[0] === '#') {
        const template = document.querySelector(plateAttributeValue) as HTMLElement | null;
        if (template) {
          template.style.display = 'none';
          htmlElement.innerHTML = template.innerHTML;
        }
      } else {
        htmlElement.innerHTML = await new DynStream(plateAttributeValue, DynStreamTypes.PLATE, this.ctx.streamCache).Get();
      }
    }

    const scopeId = this.resolveScopeId(plateAttributeValue);
    const plateKey = generateGUID();
    const tokenMap: Record<string, PlateObjItem> = {};
    const subDyns: HTMLElement[] = [];
    let recordDepth: string | undefined = undefined;

    const walkForProps = (parentElement: HTMLElement | string): boolean => {
      let hasDyn = false;
      if (typeof parentElement === 'string') {
        const container = document.createElement('div');
        container.innerHTML = parentElement;
        parentElement = container;
      }

      for (let i = 0; i < parentElement.childNodes.length; i++) {
        const childHtmlNode = parentElement.childNodes[i] as HTMLElement;
        if (childHtmlNode.nodeType === 1) {
          // Stamp the scope id on every element we touch. Sub-dyn roots
          // get the parent scope (so parent CSS can style the container);
          // we deliberately don't descend into them — their own children
          // will be stamped when the sub-dyn parses its own plate.
          stampScope(childHtmlNode, scopeId);

          if (childHtmlNode.hasAttribute('dyn')) {
            hasDyn = true;
            if ((childHtmlNode.textContent ?? '').match(/{{.*\..*}}/)) {
              childHtmlNode.setAttribute('recordIndex', '');
            }
            childHtmlNode.setAttribute('plateindex', `${subDyns.length}`);
            childHtmlNode.setAttribute('key', plateKey);
            subDyns.push(childHtmlNode.cloneNode(true) as HTMLElement);
            childHtmlNode.innerHTML = '';
          } else if (!walkForProps(childHtmlNode) && childHtmlNode.textContent) {
            const text = (childHtmlNode.textContent ?? '').match(/\{\{(.*?)\}\}/)?.[1].trim() || '';
            const hasExistingProp = tokenMap[text] !== undefined;
            tokenMap[text] = hasExistingProp ? tokenMap[text] : this.createPlateObjItem(text, childHtmlNode.getAttribute('recordIndex') || '');
            if (recordDepth === undefined) {
              recordDepth = text;
            }
          }
        }
      }
      return hasDyn;
    };

    walkForProps(htmlElement);

    // Extract <style> / <link rel="stylesheet">, rewrite, inject into <head>.
    // Runs after walkForProps so sub-dyn snapshots already hold the styles
    // they need (or have had their innerHTML cleared) — keeps each plate's
    // CSS handled by that plate's own parse, no cross-plate leakage.
    await this.style.extractAndScope(htmlElement, scopeId);

    const template = htmlElement.innerHTML;
    htmlElement.innerHTML = '';

    return { template, tokenMap, recordDepth, subDyns, plateKey, scopeId };
  }
}
