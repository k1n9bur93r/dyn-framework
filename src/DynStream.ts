import { DynStreamTypes, Type } from './types';
import { DynStreamError } from './DynError';

export class DynStream {
  private cache: Map<string, any>;
  private Source: string;
  private CurrentType: Type;

  constructor(source: string, typeId: DynStreamTypes, cache: Map<string, any>) {
    this.cache = cache;
    this.CurrentType = this.getType(typeId);
    this.Source = source;
  }

  private makeType = (name: string, id: DynStreamTypes): Type => ({ Name: name, Id: id });

  private streamTypes: Type[] = [
    this.makeType('Record', DynStreamTypes.RECORD),
    this.makeType('Plate', DynStreamTypes.PLATE),
    this.makeType('Dyn', DynStreamTypes.DYN),
  ];

  private getType(typeId: DynStreamTypes): Type {
    const foundType = this.streamTypes.find((type) => type.Id === typeId);
    if (!foundType) {
      throw new DynStreamError('Invalid Dyn Stream. Unknown Type Id was supplied to Dyn stream.');
    }
    return foundType;
  }

  async Get(postFetchAction: (streamArg: string) => any = (streamArg: string) => streamArg): Promise<any> {
    if (this.cache.has(this.Source)) {
      return this.cache.get(this.Source);
    }

    const promise = fetch(this.Source)
      .then((response) => {
        if (!response.ok) {
          throw new DynStreamError(
            `Failed to fetch ${this.CurrentType.Name} from '${this.Source}': ` +
            `HTTP ${response.status} ${response.statusText}. ` +
            `Check that the path is correct and the file exists.`
          );
        }
        return response.text();
      })
      .then((stream) => postFetchAction(stream));

    this.cache.set(this.Source, promise);
    const result = await promise;
    this.cache.set(this.Source, result);
    return result;
  }
}
