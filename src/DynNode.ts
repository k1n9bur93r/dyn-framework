import { DynOrchestrator } from './DynOrchestrator';
import { DynContext, DynRenderer, RenderUnit } from './types';
import { describeElement } from './dynUtils';
import { DynNodeError } from './DynError';

export class DynNode {
  private ParentNode: DynNode | undefined;
  private ChildNodes: DynNode[] = [];
  private Pair: DynOrchestrator;
  private HtmlNode: HTMLElement;

  constructor(htmlNode: HTMLElement, parentNode?: DynNode, ctx?: DynContext, renderer?: DynRenderer<RenderUnit, HTMLElement>) {
    this.Pair = new DynOrchestrator(ctx, renderer);
    if (parentNode) {
      parentNode.AddChild(this);
    }
    this.HtmlNode = htmlNode;
    if (!this.HtmlNode.getAttribute('record')) {
      try {
        const parentScopedRecord = this.SearchUpForNearestRecord();
        this.HtmlNode.setAttribute('record', parentScopedRecord[0]);
        if (parentScopedRecord[1]) {
          this.HtmlNode.setAttribute('shape', parentScopedRecord[1]);
        }
        if (parentScopedRecord[2]) {
          this.HtmlNode.setAttribute('filter', parentScopedRecord[2]);
        }
      } catch (err) {
        // A plate= with no record renders the plate once with no data bound.
        // Only bubble up the "no record found" error when there is no plate either.
        if (!this.HtmlNode.getAttribute('plate')) {
          throw err;
        }
      }
    }
  }

  async LoadNode(): Promise<void> {
    if (this.HtmlNode.getAttribute('dyn') !== null) {
      await this.Pair.CreatePair(this.HtmlNode);
    }
  }

  async Rerender(): Promise<void> {
    await this.Pair.Rerender();
  }

  GetLiveAlias(): string | null {
    return this.Pair.Record.LiveAlias;
  }

  GetHtmlNode(): HTMLElement {
    return this.HtmlNode;
  }

  async Rerender(): Promise<void> {
    await this.Pair.Rerender();
  }

  GetLiveAlias(): string | null {
    return this.Pair.Record.LiveAlias;
  }

  GetHtmlNode(): HTMLElement {
    return this.HtmlNode;
  }

  private addParent(parentDyn: DynNode): void {
    this.ParentNode = parentDyn;
  }

  AddChild(dynNodeChild: DynNode): void {
    dynNodeChild.addParent(this);
    this.ChildNodes.push(dynNodeChild);
  }

  SearchUpForNearestRecord(): [string, string | null, string | null] {
    const isBlank = (v: string | null): boolean => v === null || /^\s*$/.test(v);

    let node: DynNode | undefined = this.ParentNode;

    while (true) {
      if (!node) {
        throw new DynNodeError(
          `No record= found for ${describeElement(this.HtmlNode)} or any of its ancestors. ` +
          `Either add record="./path/to/data.json" to this element, or wrap it in a parent ` +
          `dyn element that has a record= attribute.`
        );
      }
      const record = node.HtmlNode.getAttribute('record');
      const shape = node.HtmlNode.getAttribute('shape');
      const filter = node.HtmlNode.getAttribute('filter');
      if (record && !isBlank(record)) {
        return [record, shape, filter];
      }
      node = node.ParentNode;
    }
  }
}
