import { DynBind } from './DynBind';
import { DynContext, ShapeFunction, FilterFunction } from './types';
import { describeElement } from './dynUtils';
import { DynValidationError, DynPlateError } from './DynError';

export type FuncKind = 'shape' | 'filter';

export class DynValidator {
  private bind: DynBind = new DynBind();
  private shapeRegistry: Map<string, ShapeFunction>;
  private filterRegistry: Map<string, FilterFunction>;
  private serverPath: RegExp = /^(.+)\/([^\/]+)$/;
  private shuffle: RegExp = /^shuffle(?:\(.+\))?$/;
  private loop: RegExp = /^(?:\d+|n(?:-\d+)?)\.{3}(?:\d+|n(?:-\d+)?)$/;
  private index: RegExp = /^(?:\d+|n(?:-\d+)?)$/;
  private whiteSpace: RegExp = /^\s*$/;

  constructor(ctx?: DynContext) {
    this.shapeRegistry = ctx?.shapeRegistry ?? new Map();
    this.filterRegistry = ctx?.filterRegistry ?? new Map();
  }

  private isWhitespace(str: string): boolean {
    return this.whiteSpace.test(str);
  }

  resolveIndexStrategy(dynAttributeValue: string, htmlElement?: HTMLElement): ((value: any, record: any[]) => number[]) | undefined {
    switch (true) {
      case dynAttributeValue === '':
        return (_value: any, _record: any[]) => [0];
      case this.serverPath.test(dynAttributeValue):
        return undefined;
      case this.shuffle.test(dynAttributeValue):
        return this.bind.BindShuffle.bind(this.bind);
      case this.loop.test(dynAttributeValue):
        return this.bind.BindLoop.bind(this.bind);
      case this.index.test(dynAttributeValue):
        return this.bind.BindIndex.bind(this.bind);
      default: {
        const ctx = htmlElement ? ` on ${describeElement(htmlElement)}` : '';
        throw new DynValidationError(
          `Invalid dyn attribute value '${dynAttributeValue}'${ctx}. ` +
          `Valid patterns: '' (empty = scope container), a number (e.g. '2'), ` +
          `'n' (last), 'n-1' (offset), a range like 'n...0' or '0...n', ` +
          `or 'shuffle', 'shuffle(3)', 'shuffle(n)', 'shuffle(1...5)'.`
        );
      }
    }
  }

  isServerPath(recordAttributeValue: string): boolean {
    return this.serverPath.test(recordAttributeValue);
  }

  /** The attributes whose values name a registered function, paired with their kinds. */
  private static ATTR_KINDS: Record<string, FuncKind> = {
    shape: 'shape',
    filter: 'filter',
  };

  validateFunc(htmlElement: HTMLElement, attributeToCheck: string): boolean {
    if (!htmlElement.hasAttribute(attributeToCheck)) {
      return false;
    }
    const funcName = htmlElement.getAttribute(attributeToCheck);
    if (!funcName) {
      return false;
    }
    const kind = DynValidator.ATTR_KINDS[attributeToCheck];
    const registerHint = kind === 'shape'
      ? `dyn.registerShape('${funcName}', fn)`
      : `dyn.registerFilter('${funcName}', fn)`;
    const registry: Map<string, ShapeFunction | FilterFunction> | null = kind
      ? (kind === 'shape' ? this.shapeRegistry : this.filterRegistry)
      : null;
    if (registry && registry.has(funcName)) {
      return true;
    }
    // Fall back to window with deprecation warning
    if ((window as any)[funcName]) {
      console.warn(
        `[Dyn] '${funcName}' resolved from window.${funcName}. ` +
        `This is deprecated — use ${registerHint} instead.`
      );
      return true;
    }
    console.warn(
      `[Dyn] '${funcName}' referenced in ${attributeToCheck}= on ${describeElement(htmlElement)} ` +
      `was not found in the ${kind ?? 'function'} registry or on window. The attribute will be ignored. ` +
      `Register it with ${registerHint} or check for a typo.`
    );
    return false;
  }

  /** Resolve a shape function by name: shape registry first, then window fallback. */
  resolveFunc(name: string, kind: 'shape'): ShapeFunction | undefined;
  /** Resolve a filter function by name: filter registry first, then window fallback. */
  resolveFunc(name: string, kind: 'filter'): FilterFunction | undefined;
  resolveFunc(name: string, kind: FuncKind): ShapeFunction | FilterFunction | undefined {
    const registry: Map<string, ShapeFunction | FilterFunction> =
      kind === 'shape' ? this.shapeRegistry : this.filterRegistry;
    if (registry.has(name)) {
      return registry.get(name);
    }
    if ((window as any)[name]) {
      return (window as any)[name];
    }
    return undefined;
  }

  validatePlateBinding(htmlElement: HTMLElement, localPlate: string): void {
    if (htmlElement.hasAttribute('plate') && !this.isWhitespace(localPlate)) {
      throw new DynPlateError(
        `Plate binding conflict on ${describeElement(htmlElement)}: ` +
        `element has both a plate= attribute and non-empty inner HTML. ` +
        `Remove either the plate= attribute or clear the inner HTML. ` +
        `Conflicting inner content: '${localPlate.trim().slice(0, 80)}'.`
      );
    }
    if (!htmlElement.hasAttribute('plate') && this.isWhitespace(localPlate)) {
      throw new DynPlateError(
        `Empty plate binding on ${describeElement(htmlElement)}: ` +
        `element has neither a plate= attribute nor any inner HTML with {{token}} patterns. ` +
        `Add plate="./plates/MyPlate.html" or put {{FieldName}} markup directly inside the element.`
      );
    }
  }
}
