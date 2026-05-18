import { DynPlate } from './DynPlate';
import { DynRecord } from './DynRecord';
import { DynValidator } from './DynValidator';
import { DynScriptRunner } from './DynScriptRunner';
import { DynContext, createDynContext, DynRenderer, RenderUnit, ParsedPlate } from './types';
import { describeElement } from './dynUtils';
import { DynRenderError } from './DynError';

export class DynOrchestrator {
  private Validator: DynValidator;
  private Plate: DynPlate;
  Record: DynRecord;
  private renderer: DynRenderer<RenderUnit, HTMLElement>;
  private scriptRunner: DynScriptRunner;
  private lastParsed: ParsedPlate | null = null;
  private lastHost: HTMLElement | null = null;

  constructor(ctx?: DynContext, renderer?: DynRenderer<RenderUnit, HTMLElement>) {
    const c = ctx ?? createDynContext();
    this.Validator = new DynValidator(c);
    this.Record = new DynRecord(this.Validator, c);
    this.Plate = new DynPlate(c);
    this.renderer = renderer!;
    this.scriptRunner = new DynScriptRunner();
  }

  async CreatePair(htmlNode: HTMLElement): Promise<void> {
    this.lastHost = htmlNode;
    htmlNode.setAttribute('data-dyn-state', 'loading');
    try {
      const hasRecord     = !!htmlNode.getAttribute('record');
      const hasPlate      = !!htmlNode.getAttribute('plate');
      const hasInlineHtml = htmlNode.innerHTML.trim() !== '';

      if (!hasRecord && hasPlate) {
        // Static plate include: render the plate once with no data bound.
        await this.Plate.loadOnly(htmlNode);
        htmlNode.setAttribute('data-dyn-state', 'ready');
        return;
      }

      await this.Record.ParseRecord(htmlNode);

      if (hasRecord && !hasPlate && !hasInlineHtml) {
        // Default render: no plate and no inline markup — pretty-print the
        // selected records as JSON so the user sees their data immediately.
        this.RenderDefaultJson(htmlNode);
        htmlNode.setAttribute('data-dyn-state', 'ready');
        return;
      }

      // Normal path: either plate= is set, or inline HTML with {{tokens}} is provided.
      // Catch the conflict (both) or empty (neither) shapes with a clear error.
      this.Validator.validatePlateBinding(htmlNode, htmlNode.innerHTML);
      const parsed = await this.Plate.parse(htmlNode);
      this.lastParsed = parsed;
      await this.RenderPair(htmlNode, parsed);
      htmlNode.setAttribute('data-dyn-state', 'ready');
    } catch (err) {
      htmlNode.setAttribute('data-dyn-state', 'error');
      throw err;
    }
  }

  /**
   * Re-run the render pipeline against the cached parsed plate. Clears the
   * host's children first so the new render replaces them in place. The
   * caller is responsible for re-walking sub-dyns if the plate contained any.
   */
  async Rerender(): Promise<void> {
    if (!this.lastParsed || !this.lastHost) {
      throw new DynRenderError(
        'Rerender called before CreatePair completed a plate render.',
        this.lastHost || document.documentElement,
      );
    }
    const host = this.lastHost;
    host.setAttribute('data-dyn-state', 'loading');
    try {
      // Re-render from a clean slate. The record attribute still points at the
      // same alias, so DynRecord.Record — which was already swapped to the
      // shared live array — carries the latest mutations.
      host.innerHTML = '';
      await this.RenderPair(host, this.lastParsed);
      host.setAttribute('data-dyn-state', 'ready');
    } catch (err) {
      host.setAttribute('data-dyn-state', 'error');
      throw err;
    }
  }

  private RenderDefaultJson(htmlElement: HTMLElement): void {
    const dynAttr = htmlElement.getAttribute('dyn') || '0';
    const getIndex = this.Validator.resolveIndexStrategy(dynAttr, htmlElement);
    if (!getIndex) {
      throw new DynRenderError(
        `dyn="${dynAttr}" on ${describeElement(htmlElement)} matched a server-path pattern, ` +
        `which is not yet supported. Use a relative URL in the record= attribute instead.`,
        htmlElement
      );
    }

    const records = this.Record.Record as any[];
    const indices = getIndex(dynAttr, records);

    htmlElement.innerHTML = '';
    for (const i of indices) {
      const pre = document.createElement('pre');
      pre.className = 'dyn-default';
      pre.textContent = JSON.stringify(records[i], null, 2);
      htmlElement.appendChild(pre);
    }
  }

  private async RenderPair(htmlElement: HTMLElement, parsed: ParsedPlate): Promise<void> {
    const dynAttrRaw = htmlElement.getAttribute('dyn');
    if (dynAttrRaw === null) {
      throw new DynRenderError(
        `dyn attribute is missing on ${describeElement(htmlElement)}. ` +
        `This should not happen — only elements with dyn= are passed to CreatePair.`,
        htmlElement
      );
    }
    const dynAttr = dynAttrRaw || '0';

    const getIndex = this.Validator.resolveIndexStrategy(dynAttr, htmlElement);
    if (!getIndex) {
      throw new DynRenderError(
        `dyn="${dynAttr}" on ${describeElement(htmlElement)} matched a server-path pattern, ` +
        `which is not yet supported. Use a relative URL in the record= attribute instead.`,
        htmlElement
      );
    }

    const recordIndexAttr = htmlElement.getAttribute('recordIndex');
    const baseIndices = recordIndexAttr ? recordIndexAttr.split(',').map(Number) : [];
    const recordLevel = this.Record.resolveRecordAtPath(parsed.recordDepth || '', baseIndices);
    const indices = getIndex(dynAttr, recordLevel);

    // Build render units
    const units: RenderUnit[] = [];
    for (let i = 0; i < indices.length; i++) {
      const recordIndices = recordIndexAttr ? recordIndexAttr.split(',').map(Number) : [];
      recordIndices.push(indices[i]);
      const unit = this.renderer.render(parsed, this.Record.Record, recordIndices, indices[i]);
      units.push(unit);
    }

    // Write all units to DOM, get pending scripts
    const pendingScripts = this.renderer.writeAll(htmlElement, units, parsed.subDyns);

    // Fire scripts after all DOM work is done
    pendingScripts.forEach((s) => this.scriptRunner.fire(s.content, s.id));
  }
}
