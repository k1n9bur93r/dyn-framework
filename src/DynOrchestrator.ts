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
  private Record: DynRecord;
  private renderer: DynRenderer<RenderUnit, HTMLElement>;
  private scriptRunner: DynScriptRunner;

  constructor(ctx?: DynContext, renderer?: DynRenderer<RenderUnit, HTMLElement>) {
    const c = ctx ?? createDynContext();
    this.Validator = new DynValidator(c);
    this.Record = new DynRecord(this.Validator, c);
    this.Plate = new DynPlate(c);
    this.renderer = renderer!;
    this.scriptRunner = new DynScriptRunner();
  }

  async CreatePair(htmlNode: HTMLElement): Promise<void> {
    htmlNode.setAttribute('data-dyn-state', 'loading');
    try {
      await this.Record.ParseRecord(htmlNode);
      const parsed = await this.Plate.parse(htmlNode);
      await this.RenderPair(htmlNode, parsed);
      htmlNode.setAttribute('data-dyn-state', 'ready');
    } catch (err) {
      htmlNode.setAttribute('data-dyn-state', 'error');
      throw err;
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
    const recordLevel = this.Record.GetRecordLoopingLength(parsed.recordDepth || '', baseIndices);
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
