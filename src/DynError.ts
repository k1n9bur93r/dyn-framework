export class DynError extends Error {
  element?: HTMLElement;

  constructor(message: string, element?: HTMLElement) {
    super(message);
    this.name = 'DynError';
    this.element = element;
  }
}

export class DynBindError extends DynError {
  constructor(message: string, element?: HTMLElement) {
    super(message, element);
    this.name = 'DynBindError';
  }
}

export class DynValidationError extends DynError {
  constructor(message: string, element?: HTMLElement) {
    super(message, element);
    this.name = 'DynValidationError';
  }
}

export class DynRecordError extends DynError {
  constructor(message: string, element?: HTMLElement) {
    super(message, element);
    this.name = 'DynRecordError';
  }
}

export class DynRenderError extends DynError {
  constructor(message: string, element?: HTMLElement) {
    super(message, element);
    this.name = 'DynRenderError';
  }
}

export class DynStreamError extends DynError {
  constructor(message: string) {
    super(message);
    this.name = 'DynStreamError';
  }
}

export class DynAliasError extends DynError {
  constructor(message: string) {
    super(message);
    this.name = 'DynAliasError';
  }
}

export class DynRegistryError extends DynError {
  constructor(message: string) {
    super(message);
    this.name = 'DynRegistryError';
  }
}

export class DynNodeError extends DynError {
  constructor(message: string, element?: HTMLElement) {
    super(message, element);
    this.name = 'DynNodeError';
  }
}

export class DynPlateError extends DynError {
  constructor(message: string, element?: HTMLElement) {
    super(message, element);
    this.name = 'DynPlateError';
  }
}
