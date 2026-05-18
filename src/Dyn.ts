import { DynAlias } from './DynAlias';
import { DynNode } from './DynNode';
import { DynContext, createDynContext, DynRenderer, RenderUnit } from './types';
import { describeElement } from './dynUtils';
import { DynHtmlRenderer } from './DynHtmlRenderer';

/**
 * Public entry point for the Dyn templating system.
 * Accepts an optional root element to scope scanning.
 */
export class Dyn {
  private root: Element;
  private trees: DynNode[] = [];
  private ctx: DynContext;
  private renderer: DynRenderer<RenderUnit, HTMLElement>;

  constructor(root?: Element, renderer?: DynRenderer<RenderUnit, HTMLElement>) {
    this.root = root ?? document.documentElement;
    this.ctx = createDynContext();
    this.renderer = renderer ?? new DynHtmlRenderer();
  }

  /**
   * Register a named function (shape, filter, etc.) for use in dyn attributes.
   * Accepts either a name + function, or a map of name → function pairs.
   */
  register(name: string, fn: Function): this;
  register(fns: Record<string, Function>): this;
  register(nameOrFns: string | Record<string, Function>, fn?: Function): this {
    if (typeof nameOrFns === 'string') {
      this.ctx.registry.set(nameOrFns, fn!);
    } else {
      for (const [key, value] of Object.entries(nameOrFns)) {
        this.ctx.registry.set(key, value);
      }
    }
    return this;
  }

  /** Walk the DOM tree from the root, processing all `dyn` elements. */
  async scan(): Promise<void> {
    this.collectImports();
    await this.recurseForDyns(this.root);
  }

  /**
   * Scan for `<link dyn href="./path as aliasName">` elements
   * and register each as an alias before any dyn processing begins.
   */
  private collectImports(): void {
    const imports = this.root.querySelectorAll('link[dyn]');
    for (const el of imports) {
      const href = el.getAttribute('href');
      if (href && DynAlias.HasAliasInPath(href)) {
        const [path, alias] = DynAlias.ExtractStreamAlias(href);
        this.ctx.aliases.set(alias, path);
      }
    }
  }

  /** The DynNode trees built during the last scan. */
  getTrees(): ReadonlyArray<DynNode> {
    return this.trees;
  }

  /** Release all cached state (aliases, fetched streams, injected styles). */
  destroy(): void {
    this.ctx.aliases.clear();
    this.ctx.streamCache.clear();
    this.ctx.plateScopes.clear();
    // Remove injected <style data-dyn-scope-id="..."> tags so a re-scan
    // starts from a clean slate.
    for (const id of this.ctx.injectedScopes) {
      document
        .querySelectorAll(
          `style[data-dyn-scope-id="${id}"], style[data-dyn-scope-id="${id}-global"]`,
        )
        .forEach((el) => el.remove());
    }
    this.ctx.injectedScopes.clear();
    this.trees.length = 0;
  }

  private async recurseForDyns(htmlNode: Node, currentNode?: DynNode): Promise<void> {
    if (htmlNode.nodeType === Node.ELEMENT_NODE && htmlNode instanceof HTMLElement) {
      if (htmlNode.hasAttribute('dyn')) {
        const isRootNode = currentNode === undefined;

        if (isRootNode) {
          try {
            const newNode = new DynNode(htmlNode, currentNode, this.ctx, this.renderer);
            this.trees.push(newNode);
            await newNode.LoadNode();
            currentNode = newNode;
          } catch (err) {
            htmlNode.setAttribute('data-dyn-state', 'error');
            console.error(`[Dyn] Root node failed and was skipped: ${describeElement(htmlNode)}`, err);
            return;
          }
        } else {
          const newNode = new DynNode(htmlNode, currentNode, this.ctx, this.renderer);
          await newNode.LoadNode();
          currentNode = newNode;
        }
      }
    }
    for (let i = 0; i < htmlNode.childNodes.length; i++) {
      await this.recurseForDyns(htmlNode.childNodes[i], currentNode);
    }
  }
}
