import { DynAlias } from './DynAlias';
import { DynNode } from './DynNode';
import { DynLive } from './DynLive';
import { DynContext, createDynContext, DynRenderer, RenderUnit } from './types';
import { describeElement } from './dynUtils';
import { DynHtmlRenderer } from './DynHtmlRenderer';

/**
 * Public entry point for the Dyn templating system.
 * Accepts an optional root element to scope scanning.
 */
export class DynClass {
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
   * Declare an in-memory live alias and optionally seed it with initial
   * records. Equivalent to `<link dyn href="... as alias" live />` but for
   * data that doesn't live behind a URL. Once declared, `record="alias"`
   * resolves to the shared array and mutations propagate to every host.
   */
  static declareLive(alias: string, initialRecords: any[] = []): void {
    DynLive.declare(alias);
    if (initialRecords.length > 0) {
      DynLive.seed(alias, initialRecords);
    }
  }

  /**
   * Replace the records bound to a live alias and re-render every host
   * element that uses it. Alias must have been declared via
   * `<link dyn href="... as alias" live />` or `Dyn.declareLive(...)`.
   */
  static setRecord(alias: string, newRecords: any[]): Promise<void> {
    return DynLive.setRecord(alias, newRecords);
  }

  /**
   * Replace a single record by index within a live alias and re-render
   * every host element that uses it.
   */
  static setRecordAt(alias: string, index: number, value: any): Promise<void> {
    return DynLive.setRecordAt(alias, index, value);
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
   * Also registers aliases marked with a `live` attribute so mutations
   * to them propagate through the DynLive registry.
   */
  private collectImports(): void {
    const imports = this.root.querySelectorAll('link[dyn]');
    for (const el of imports) {
      const href = el.getAttribute('href');
      if (href && DynAlias.HasAliasInPath(href)) {
        const [path, alias] = DynAlias.ExtractStreamAlias(href);
        this.ctx.aliases.set(alias, path);
        if (el.hasAttribute('live')) {
          DynLive.declare(alias);
        }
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
        const state = htmlNode.getAttribute('data-dyn-state');
        if (state === 'ready' || state === 'loading') {
          // Idempotent scan: skip elements already processed in a prior pass.
          return;
        }
        const isRootNode = currentNode === undefined;

        if (isRootNode) {
          try {
            const newNode = new DynNode(htmlNode, currentNode, this.ctx, this.renderer);
            this.trees.push(newNode);
            await newNode.LoadNode();
            this.registerIfLive(newNode);
            currentNode = newNode;
          } catch (err) {
            htmlNode.setAttribute('data-dyn-state', 'error');
            console.error(`[Dyn] Root node failed and was skipped: ${describeElement(htmlNode)}`, err);
            return;
          }
        } else {
          const newNode = new DynNode(htmlNode, currentNode, this.ctx, this.renderer);
          await newNode.LoadNode();
          this.registerIfLive(newNode);
          currentNode = newNode;
        }
      }
    }
    for (let i = 0; i < htmlNode.childNodes.length; i++) {
      await this.recurseForDyns(htmlNode.childNodes[i], currentNode);
    }
  }

  private registerIfLive(node: DynNode): void {
    const alias = node.GetLiveAlias();
    if (!alias) return;
    const element = node.GetHtmlNode();
    DynLive.registerHost({
      alias,
      element,
      rerender: async () => {
        DynLive.unregisterDescendantsOf(element);
        await node.Rerender();
        // Re-walk children so nested dyns in the re-rendered plate are
        // processed and re-registered if they too bind to live aliases.
        for (let i = 0; i < element.childNodes.length; i++) {
          await this.recurseForDyns(element.childNodes[i], node);
        }
      },
    });
  }
}

/**
 * Proxy-wrapped public export: behaves as the DynClass constructor for
 * `new Dyn(...)` and static-method calls (`Dyn.setRecord`, `Dyn.register`),
 * and exposes live aliases as properties (`Dyn.blogs[n].field = x`).
 *
 * Accessing an undeclared alias returns undefined; attempting to assign
 * to an undeclared alias throws, to catch typos early.
 */
export const Dyn = new Proxy(DynClass, {
  get(target, prop, receiver) {
    if (typeof prop === 'symbol' || prop in target) {
      return Reflect.get(target, prop, receiver);
    }
    if (DynLive.isLive(prop)) {
      return DynLive.getProxy(prop);
    }
    return undefined;
  },
  set(target, prop, value, receiver) {
    if (typeof prop !== 'symbol' && DynLive.isLive(prop)) {
      void DynLive.setRecord(prop, value);
      return true;
    }
    return Reflect.set(target, prop, value, receiver);
  },
}) as typeof DynClass & Record<string, any>;

export type Dyn = DynClass;
