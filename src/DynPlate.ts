import { PlateObjItem, DynStreamTypes, DynContext, createDynContext, ParsedPlate } from './types';
import { DynAlias } from './DynAlias';
import { DynStream } from './DynStream';
import { generateGUID } from './dynUtils';

export class DynPlate {
  private ctx: DynContext;
  private alias: DynAlias;

  constructor(ctx?: DynContext) {
    this.ctx = ctx ?? createDynContext();
    this.alias = new DynAlias(this.ctx.aliases);
  }

  private createPlateObjItem(propValue: any, recordIndex: string): PlateObjItem {
    return { value: propValue, isArray: false, arrayValues: [], recordIndexPath: recordIndex };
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
    const template = htmlElement.innerHTML;
    htmlElement.innerHTML = '';

    return { template, tokenMap, recordDepth, subDyns, plateKey };
  }
}
