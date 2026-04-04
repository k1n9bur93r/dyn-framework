import { DynBind } from './DynBind';
import { DynContext, FunctionRegistry } from './types';
import { describeElement } from './dynUtils';
import { DynValidationError, DynPlateError } from './DynError';

export class DynValidator {
  private bind: DynBind = new DynBind();
  private registry: FunctionRegistry;
  private serverPath: RegExp = /^(.+)\/([^\/]+)$/;
  private shuffle: RegExp = /^shuffle(?:\(.+\))?$/;
  private loop: RegExp = /^(?:\d+|n(?:-\d+)?)\.{3}(?:\d+|n(?:-\d+)?)$/;
  private index: RegExp = /^(?:\d+|n(?:-\d+)?)$/;
  private whiteSpace: RegExp = /^\s*$/;

  constructor(ctx?: DynContext) {
    this.registry = ctx?.registry ?? new Map();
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

  validateFunc(htmlElement: HTMLElement, attributeToCheck: string): boolean {
    if (!htmlElement.hasAttribute(attributeToCheck)) {
      return false;
    }
    const funcName = htmlElement.getAttribute(attributeToCheck);
    if (!funcName) {
      return false;
    }
    // Check registry first
    if (this.registry.has(funcName)) {
      return true;
    }
    // Fall back to window with deprecation warning
    if ((window as any)[funcName]) {
      console.warn(
        `[Dyn] '${funcName}' resolved from window.${funcName}. ` +
        `This is deprecated — use dyn.register('${funcName}', fn) instead.`
      );
      return true;
    }
    console.warn(
      `[Dyn] '${funcName}' referenced in ${attributeToCheck}= on ${describeElement(htmlElement)} ` +
      `was not found in the registry or on window. The attribute will be ignored. ` +
      `Register it with dyn.register('${funcName}', fn) or check for a typo.`
    );
    return false;
  }

  /** Resolve a function by name: registry first, then window fallback. */
  resolveFunc(name: string): Function | undefined {
    if (this.registry.has(name)) {
      return this.registry.get(name);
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
