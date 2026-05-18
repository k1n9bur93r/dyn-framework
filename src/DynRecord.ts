import { DynValidator } from './DynValidator';
import { DynAlias } from './DynAlias';
import { DynStream } from './DynStream';
import { DynLive } from './DynLive';
import { DynStreamTypes, DynContext, createDynContext, ShapeFunction, FilterFunction } from './types';
import { describeElement } from './dynUtils';
import { DynRecordError } from './DynError';

export class DynRecord {
  Record: any = undefined;
  LiveAlias: string | null = null;
  private Validator: DynValidator;
  private ctx: DynContext;
  private alias: DynAlias;

  constructor(validator: DynValidator, ctx?: DynContext) {
    this.Validator = validator;
    this.ctx = ctx ?? createDynContext();
    this.alias = new DynAlias(this.ctx.recordAliases, 'Record alias');
  }

  async ParseRecord(htmlElement: HTMLElement): Promise<void> {
    let postLoadAction: ShapeFunction = (record: string): any[] => {
      let parsedRecord = JSON.parse(record);
      if (!Array.isArray(parsedRecord)) {
        parsedRecord = [parsedRecord];
      }
      return parsedRecord;
    };

    let postLoadFilter: FilterFunction = (record: any): any => record;
    let rawRecord: any;

    if (this.Validator.validateFunc(htmlElement, 'shape')) {
      const shapeAttr = htmlElement.getAttribute('shape');
      if (shapeAttr) {
        const resolved = this.Validator.resolveFunc(shapeAttr, 'shape');
        if (resolved) {
          postLoadAction = resolved;
        }
      }
    }

    if (this.Validator.validateFunc(htmlElement, 'filter')) {
      const filterAttr = htmlElement.getAttribute('filter');
      if (filterAttr) {
        const resolved = this.Validator.resolveFunc(filterAttr, 'filter');
        if (resolved) {
          postLoadFilter = resolved;
        }
      }
    }

    const recordAttr = htmlElement.getAttribute('record');
    if (!recordAttr) {
      throw new DynRecordError(
        `Missing record= attribute on ${describeElement(htmlElement)}. ` +
        `Add record="./path/to/data.json" or record="./data.json as myAlias", ` +
        `or ensure a parent dyn element has a record= to inherit from.`
      );
    }

    // Detect alias before FetchOrSetAliasIfApplicable mutates/resolves the value.
    const aliasName = DynAlias.HasAliasInPath(recordAttr)
      ? DynAlias.ExtractStreamAlias(recordAttr)[1]
      : ((this.ctx.recordAliases.has(recordAttr) || DynLive.isLive(recordAttr)) ? recordAttr : null);
    this.LiveAlias = aliasName && DynLive.isLive(aliasName) ? aliasName : null;

    // Short-circuit for in-memory live aliases: no URL to fetch, no window
    // key to look up — the shared array IS the storage. Also covers the
    // second-host case for URL-backed live (records already seeded).
    if (this.LiveAlias) {
      const resolvedPath = this.ctx.recordAliases.get(this.LiveAlias);
      const hasUrl = resolvedPath && this.Validator.isServerPath(resolvedPath);
      if (DynLive.hasRecords(this.LiveAlias) || !hasUrl) {
        this.Record = DynLive.getRecords(this.LiveAlias);
        return;
      }
    }

    let recordAttributeValue = this.alias.FetchOrSetAliasIfApplicable(recordAttr);

    if (this.Validator.isServerPath(recordAttributeValue)) {
      const rawText = await new DynStream(
        recordAttributeValue,
        DynStreamTypes.RECORD,
        this.ctx.streamCache,
      ).Get();
      rawRecord = postLoadAction(rawText);
    } else {
      rawRecord = (window as any)[recordAttributeValue];
      if (!rawRecord) {
        throw new DynRecordError(
          `Could not resolve record="${recordAttributeValue}" on ${describeElement(htmlElement)}: ` +
          `'${recordAttributeValue}' is not a URL path and window['${recordAttributeValue}'] is undefined. ` +
          `Use a server path (e.g. record="./data.json") or assign the data to window before DOMContentLoaded ` +
          `(e.g. window['${recordAttributeValue}'] = [...]).`
        );
      }
    }

    this.Record = postLoadFilter(rawRecord);

    if (this.LiveAlias) {
      // Swap to the shared live array so mutations via Dyn.<alias> flow
      // through to every host that re-reads records during a rerender.
      this.Record = DynLive.adoptRecords(this.LiveAlias, this.Record);
    }
  }

  /**
   * Walk from the root record down to the slice at `recordPath`, consuming
   * `recordIndices` in order whenever the current level is an array.
   * Pure — does not mutate `recordIndices`.
   */
  resolveRecordAtPath(recordPath: string, recordIndices: readonly number[]): any {
    if (recordIndices.length === 0) {
      return this.Record;
    }

    const properties = recordPath.split('.');
    let result: any = this.Record;
    let cursor = 0;
    let i = 0;

    // Walk until we land on an array with no indices left to consume — that
    // array is the slice a nested dyn will iterate. Arrays consume an index;
    // objects consume a property name. Either pointer can advance but not both.
    while (true) {
      if (Array.isArray(result)) {
        if (cursor >= recordIndices.length) break;
        result = result[recordIndices[cursor++]];
      } else {
        if (i >= properties.length) break;
        result = result[properties[i++]];
      }
      if (result === undefined || result === null) {
        throw new DynRecordError(
          `Record structure does not match with provided path '${recordPath}', indices '${recordIndices}'`
        );
      }
    }

    return result;
  }
}
