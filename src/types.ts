declare global {
  interface Window {
    DynRun?: (id: string) => void;
  }
}

/** A map of named functions registered via dyn.registerShape / dyn.registerFilter. */
export type FunctionRegistry<Fn = Function> = Map<string, Fn>;

/** Instance-scoped state shared across all Dyn internals. */
export interface DynContext {
  shapeRegistry: FunctionRegistry<ShapeFunction>;
  filterRegistry: FunctionRegistry<FilterFunction>;
  recordAliases: Map<string, string>;
  plateAliases: Map<string, string>;
  streamCache: Map<string, any>;
  /** Plate identifier (URL / `#selector` / inline-key) → scope id. */
  plateScopes: Map<string, string>;
  /** Scope ids whose scoped <style> has already been injected into <head>. */
  injectedScopes: Set<string>;
}

export function createDynContext(): DynContext {
  return {
    shapeRegistry: new Map(),
    filterRegistry: new Map(),
    recordAliases: new Map(),
    plateAliases: new Map(),
    streamCache: new Map(),
    plateScopes: new Map(),
    injectedScopes: new Set(),
  };
}

export enum DynStreamTypes {
  RECORD = 'record',
  PLATE = 'plate',
  DYN = 'dyn',
}

export interface Type {
  Name: string;
  Id: DynStreamTypes;
}

export interface PlateObjItem {
  value: any;
  isArray: boolean;
  arrayValues: any[];
  recordIndexPath: string;
}

export interface PlateObj {
  Props: Record<string, PlateObjItem>;
  RecordDepth: string | undefined;
  Template: string;
  Render: string;
}

/** Shape function: raw text → parsed record array */
export type ShapeFunction = (raw: string) => any[];

/** Filter function: records → filtered records */
export type FilterFunction = (records: any) => any;

/** Result of parsing a template — immutable after creation */
export interface ParsedPlate {
  template: string;
  tokenMap: Record<string, PlateObjItem>;
  recordDepth: string | undefined;
  subDyns: HTMLElement[];
  plateKey: string;
  /** Plate-level CSS scope id (used by data-dyn-scope attribute selectors). */
  scopeId: string;
}

/** Result of binding a record to a parsed template */
export interface BoundPlate {
  template: string;
  props: Record<string, PlateObjItem>;
  recordDepth: string | undefined;
}

/** One unit of rendered output, target-agnostic */
export interface RenderUnit {
  output: string;
  guid: string;
  recordIndices: number[];
  scriptContent: string | null;
  plateKey: string;
}

/**
 * Generic renderer interface.
 * TUnit is the intermediate render unit type (e.g. RenderUnit for HTML).
 * THost is the output target (e.g. HTMLElement for DOM).
 */
export interface DynRenderer<TUnit, THost> {
  render(parsed: ParsedPlate, record: any, recordIndices: number[], index: number): TUnit;
  writeAll(host: THost, units: TUnit[], subDyns: HTMLElement[]): PendingScript[];
}

/** Script extracted from a rendered plate, to be fired after DOM insertion */
export interface PendingScript {
  content: string;
  id: string;
}

// Re-export all error types for single-import-surface convenience
export {
  DynError,
  DynBindError,
  DynValidationError,
  DynRecordError,
  DynRenderError,
  DynStreamError,
  DynAliasError,
  DynRegistryError,
  DynNodeError,
  DynPlateError,
} from './DynError';
