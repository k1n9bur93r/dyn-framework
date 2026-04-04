import { DynAliasError } from './DynError';

export class DynAlias {
  private aliases: Map<string, string>;

  constructor(aliases: Map<string, string>) {
    this.aliases = aliases;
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
    this.aliases.set(userAlias, streamPath);
  }

  GetStreamFromAlias(userAlias: string): string {
    const result = this.aliases.get(userAlias);
    if (!result) {
      throw new DynAliasError(`Alias '${userAlias}' not found`);
    }
    return result;
  }
}
