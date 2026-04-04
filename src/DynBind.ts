import { DynBindError } from './DynError';

export class DynBind {
  private performNCalculation(value: number, nMath: string): number {
    const match = nMath.match(/^n([+-]\d+)?$/);
    if (!match) throw new DynBindError(
      `Invalid dyn index expression: '${nMath}'. ` +
      `Expected 'n', 'n+<number>', or 'n-<number>' (e.g. 'n', 'n-1', 'n+2').`
    );
    const offset = match[1] ? parseInt(match[1], 10) : 0;
    return value + offset;
  }

  BindLoop(dynAtrValue: string, record: any[]): number[] {
    const splitArray = dynAtrValue.split('...');
    const startIndex = this.getNValue(splitArray[0], record);
    const endIndex = this.getNValue(splitArray[1], record);
    const indices: number[] = [];

    if (startIndex > record.length || endIndex > record.length) {
      throw new DynBindError(
        `Index range out of bounds in dyn="${dynAtrValue}": ` +
        `resolved to [${startIndex}...${endIndex}] but record only has ${record.length} item(s). ` +
        `Valid indices are 0 to ${record.length - 1} (or use 'n' for the last item).`
      );
    }

    if (startIndex <= endIndex) {
      for (let i = startIndex; i <= endIndex; i++) indices.push(i);
    } else {
      for (let i = startIndex; i >= endIndex; i--) indices.push(i);
    }

    return indices;
  }

  BindIndex(dynAtrValue: string, dynRecord: any[]): number[] {
    const value = this.getNValue(dynAtrValue, dynRecord);
    if (isNaN(value) || value < 0 || value > dynRecord.length) {
      throw new DynBindError(
        `Invalid index dyn="${dynAtrValue}" (resolved to ${value}). ` +
        `Record has ${dynRecord.length} item(s); valid indices are 0 to ${dynRecord.length - 1} ` +
        `(or 'n' for the last item).`
      );
    }
    return [value];
  }

  BindShuffle(dynAtrValue: string, record: any[]): number[] {
    const match = dynAtrValue.match(/^shuffle(?:\((.+)\))?$/);
    if (!match) throw new DynBindError(
      `Invalid shuffle expression: '${dynAtrValue}'. ` +
      `Expected 'shuffle', 'shuffle(n)', 'shuffle(3)', or 'shuffle(1...5)'.`
    );

    const inner = match[1];
    const allIndices = Array.from({ length: record.length }, (_, i) => i);
    this.fisherYatesShuffle(allIndices);

    if (!inner) {
      return allIndices;
    }

    let count: number;
    if (inner.includes('...')) {
      const parts = inner.split('...');
      const a = this.getNValue(parts[0], record);
      const b = this.getNValue(parts[1], record);
      const min = Math.min(a, b);
      const max = Math.max(a, b);
      count = min + Math.floor(Math.random() * (max - min + 1));
    } else {
      count = this.getNValue(inner, record) + 1;
    }

    count = Math.max(0, Math.min(count, record.length));
    return allIndices.slice(0, count);
  }

  private fisherYatesShuffle(array: number[]): void {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
  }

  private getNValue(value: string, dynRecord: any[]): number {
    if (value === 'n') return dynRecord.length - 1;
    if (value.length === 1) return Number(value);
    return this.performNCalculation(dynRecord.length - 1, value);
  }
}
