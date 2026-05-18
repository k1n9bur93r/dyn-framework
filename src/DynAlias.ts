import { DynAliasError } from './DynError';

export class DynAlias {
  private aliases: Map<string, string>;
  private kindLabel: string;

  constructor(aliases: Map<string, string>, kindLabel: string = 'alias') {
    this.aliases = aliases;
    this.kindLabel = kindLabel;
  }

  FetchOrSetAliasIfApplicable(streamPath: string): string {
    if (DynAlias.HasAliasInPath(streamPath)) {
      let alias = '';
      [streamPath, alias] = DynAlias.ExtractStreamAlias(streamPath);
      this.SetStreamAlias(streamPath, alias);
    }
    if (this.HasAlias(streamPath)) {
      streamPath = this.GetStreamFromAlias(streamPath);
    }
    return streamPath;
  }

  static HasAliasInPath(streamPath: string): boolean {
    return streamPath.includes(' as ');
  }

  HasAlias(alias: string): boolean {
    return this.aliases.has(alias);
  }

  static ExtractStreamAlias(streamPath: string): [string, string] {
    return streamPath.split(' as ') as [string, string];
  }

  SetStreamAlias(streamPath: string, userAlias: string): void {
    const existing = this.aliases.get(userAlias);
    if (existing !== undefined && existing !== streamPath) {
      throw new DynAliasError(
        `${this.kindLabel} '${userAlias}' is already registered to '${existing}'. ` +
        `Refusing to overwrite with '${streamPath}'. ` +
        `Rename one of them (e.g. prefix with your component name: ` +
        `'myComponent.${userAlias}').`
      );
    }
    this.aliases.set(userAlias, streamPath);
  }

  GetStreamFromAlias(userAlias: string): string {
    const result = this.aliases.get(userAlias);
    if (!result) {
      throw new DynAliasError(`${this.kindLabel} '${userAlias}' not found`);
    }
    return result;
  }
}
