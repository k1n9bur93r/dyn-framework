import { DynAlias } from './DynAlias';
import { DynNode } from './DynNode';
import { DynLive } from './DynLive';
import { DynContext, createDynContext, DynRenderer, RenderUnit, ShapeFunction, FilterFunction } from './types';
import { describeElement } from './dynUtils';
import { DynHtmlRenderer } from './DynHtmlRenderer';
import { DynAliasError, DynRegistryError } from './DynError';

const RECORD_EXTENSIONS = new Set(['json', 'txt', 'csv', 'tsv', 'xml', 'yaml', 'yml', 'md']);
const PLATE_EXTENSIONS  = new Set(['html', 'htm']);

type LinkKind = 'record' | 'plate';

export interface RegisterOptions {
  /** When true, replace an existing registration under the same name. */
  force?: boolean;
}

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
   * Register a shape function for use in `shape=` attributes.
   * Throws if a different function is already registered under the same
   * name, unless `{ force: true }` is passed.
   */
  registerShape(name: string, fn: ShapeFunction, options: RegisterOptions = {}): this {
    setRegistryEntry(this.ctx.shapeRegistry, 'shape', name, fn, options.force ?? false);
    return this;
  }

  /** Batch form of `registerShape`. Applies `force` to every entry. */
  registerShapes(fns: Record<string, ShapeFunction>, options: RegisterOptions = {}): this {
    for (const [key, value] of Object.entries(fns)) {
      setRegistryEntry(this.ctx.shapeRegistry, 'shape', key, value, options.force ?? false);
    }
    return this;
  }

  /**
   * Register a filter function for use in `filter=` attributes.
   * Throws if a different function is already registered under the same
   * name, unless `{ force: true }` is passed.
   */
  registerFilter(name: string, fn: FilterFunction, options: RegisterOptions = {}): this {
    setRegistryEntry(this.ctx.filterRegistry, 'filter', name, fn, options.force ?? false);
    return this;
  }

  /** Batch form of `registerFilter`. Applies `force` to every entry. */
  registerFilters(fns: Record<string, FilterFunction>, options: RegisterOptions = {}): this {
    for (const [key, value] of Object.entries(fns)) {
      setRegistryEntry(this.ctx.filterRegistry, 'filter', key, value, options.force ?? false);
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
   *
   * The `type` attribute on `<link dyn>` selects record vs plate; when
   * omitted, the file extension picks for you and a warning is logged
   * if the extension is unfamiliar.
   */
  private collectImports(): void {
    const imports = this.root.querySelectorAll('link[dyn]');
    for (const el of imports) {
      const href = el.getAttribute('href');
      if (!href || !DynAlias.HasAliasInPath(href)) continue;
      const [path, alias] = DynAlias.ExtractStreamAlias(href);
      const kind = resolveLinkKind(el as HTMLElement, path);
      const targetMap = kind === 'plate' ? this.ctx.plateAliases : this.ctx.recordAliases;
      const kindLabel = kind === 'plate' ? 'Plate alias' : 'Record alias';
      const existing = targetMap.get(alias);
      if (existing !== undefined && existing !== path) {
        throw new DynAliasError(
          `${kindLabel} '${alias}' is already registered to '${existing}'. ` +
          `Refusing to overwrite with '${path}'. ` +
          `Rename one of them (e.g. prefix with your component name: ` +
          `'myComponent.${alias}').`
        );
      }
      targetMap.set(alias, path);
      if (el.hasAttribute('live')) {
        DynLive.declare(alias);
      }
    }
  }

  /** The DynNode trees built during the last scan. */
  getTrees(): ReadonlyArray<DynNode> {
    return this.trees;
  }

  /** Release all cached state (aliases, fetched streams, injected styles). */
  destroy(): void {
    this.ctx.recordAliases.clear();
    this.ctx.plateAliases.clear();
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
      // `<link dyn>` is import-only; collectImports has already handled it.
      // Treating it as a dyn root would always fail (no record= to inherit).
      if (htmlNode.tagName === 'LINK' && htmlNode.hasAttribute('dyn')) {
        return;
      }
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
 * Decide which alias map a `<link dyn>` should populate. Explicit `type=`
 * wins; otherwise sniff the file extension; otherwise warn and default to
 * record (the historic, more common case).
 */
function resolveLinkKind(el: HTMLElement, path: string): LinkKind {
  const explicit = (el.getAttribute('type') || '').toLowerCase().trim();
  if (explicit === 'record' || explicit === 'plate') {
    return explicit;
  }
  if (explicit) {
    console.warn(
      `[Dyn] <link dyn type="${explicit}"> is not recognised. ` +
      `Expected 'record' or 'plate'. Falling back to extension sniffing.`
    );
  }
  const ext = (path.split('?')[0].split('#')[0].split('.').pop() || '').toLowerCase();
  if (PLATE_EXTENSIONS.has(ext)) return 'plate';
  if (RECORD_EXTENSIONS.has(ext)) return 'record';
  console.warn(
    `[Dyn] Could not infer kind for <link dyn href="${path}">. ` +
    `Add type="record" or type="plate" to disambiguate. Defaulting to record.`
  );
  return 'record';
}

function setRegistryEntry<Fn extends Function>(
  registry: Map<string, Fn>,
  kind: 'shape' | 'filter',
  name: string,
  fn: Fn,
  force: boolean,
): void {
  const existing = registry.get(name);
  if (existing && existing !== fn && !force) {
    throw new DynRegistryError(
      `${kind === 'shape' ? 'Shape' : 'Filter'} '${name}' is already registered. ` +
      `Refusing to overwrite. Pass { force: true } to replace it, or rename ` +
      `one of them (e.g. prefix with your component name: 'myComponent.${name}').`
    );
  }
  registry.set(name, fn);
}

/**
 * Proxy-wrapped public export: behaves as the DynClass constructor for
 * `new Dyn(...)` and static-method calls (`Dyn.setRecord`, `Dyn.declareLive`),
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
