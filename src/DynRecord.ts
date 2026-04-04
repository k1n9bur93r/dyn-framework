import { DynValidator } from './DynValidator';
import { DynAlias } from './DynAlias';
import { DynStream } from './DynStream';
import { DynStreamTypes, DynContext, createDynContext } from './types';
import { describeElement } from './dynUtils';
import { DynRecordError } from './DynError';

export class DynRecord {
  Record: any = undefined;
  private Validator: DynValidator;
  private ctx: DynContext;
  private alias: DynAlias;

  constructor(validator: DynValidator, ctx?: DynContext) {
    this.Validator = validator;
    this.ctx = ctx ?? createDynContext();
    this.alias = new DynAlias(this.ctx.aliases);
  }

  async ParseRecord(htmlElement: HTMLElement): Promise<void> {
    let postLoadAction = (record: string): any[] => {
      let parsedRecord = JSON.parse(record);
      if (!Array.isArray(parsedRecord)) {
        parsedRecord = [parsedRecord];
      }
      return parsedRecord;
    };

    let postLoadFilter = (record: any): any => record;
    let rawRecord: any;

    if (this.Validator.validateFunc(htmlElement, 'shape')) {
      const shapeAttr = htmlElement.getAttribute('shape');
      if (shapeAttr) {
        const resolved = this.Validator.resolveFunc(shapeAttr);
        if (resolved) {
          postLoadAction = resolved as (record: string) => any[];
        }
      }
    }

    if (this.Validator.validateFunc(htmlElement, 'filter')) {
      const filterAttr = htmlElement.getAttribute('filter');
      if (filterAttr) {
        const resolved = this.Validator.resolveFunc(filterAttr);
        if (resolved) {
          postLoadFilter = resolved as (record: any) => any;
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

    let recordAttributeValue = this.alias.FetchOrSetAliasIfApplicable(recordAttr);

    if (this.Validator.isServerPath(recordAttributeValue)) {
      rawRecord = await new DynStream(recordAttributeValue, DynStreamTypes.RECORD, this.ctx.streamCache).Get(postLoadAction);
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
  }

  GetRecordLoopingLength(recordPath: string, recordIndices: number[]): any {
    if (recordIndices.length === 0) {
      return this.Record;
    }

    const properties = recordPath.split('.');
    let result: any = this.Record;

    properties.forEach((property) => {
      if (Array.isArray(result)) {
        const index = recordIndices.shift();
        if (index !== undefined) {
          result = result[index];
        }
      } else {
        result = result[property];
      }
      if (result === undefined || result === null) {
        throw new DynRecordError(`Record structure does not match with provided path '${recordPath}', indices '${recordIndices}'`);
      }
    });

    return result;
  }
}
