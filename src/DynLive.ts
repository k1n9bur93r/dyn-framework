/**
 * DynLive — reactive record mutation registry.
 *
 * A live alias is declared with `<link dyn href="./data.json as foo" live />`.
 * Once registered, callers can mutate the records via `Dyn.foo[n].field = x`,
 * `Dyn.setRecordAt('foo', n, value)`, or `Dyn.setRecord('foo', newArray)`,
 * and every host element that renders the alias patches itself in place.
 *
 * The proxies are path-aware but shallow — only top-level array items are
 * re-wrapped on read. Plate tokens resolve one level deep in practice, so
 * this avoids the overhead of materialising nested proxies for fields the
 * renderer never addresses reactively.
 */

export interface LiveHost {
  alias: string;
  element: HTMLElement;
  rerender: (changedIndex?: number) => Promise<void>;
}

interface LiveEntry {
  records: any[];
  proxy: any;
  hosts: LiveHost[];
  itemProxies: WeakMap<object, any>;
}

const registry = new Map<string, LiveEntry>();

function makeItemProxy(entry: LiveEntry, index: number, obj: any): any {
  return new Proxy(obj, {
    set(target, prop, value) {
      (target as any)[prop] = value;
      void dispatchMutation(entry, index);
      return true;
    },
    deleteProperty(target, prop) {
      delete (target as any)[prop];
      void dispatchMutation(entry, index);
      return true;
    },
  });
}

function makeArrayProxy(entry: LiveEntry): any {
  return new Proxy(entry.records, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        const idx = Number(prop);
        const item = target[idx];
        if (item !== null && typeof item === 'object') {
          let proxy = entry.itemProxies.get(item);
          if (!proxy) {
            proxy = makeItemProxy(entry, idx, item);
            entry.itemProxies.set(item, proxy);
          }
          return proxy;
        }
      }
      return value;
    },
    set(target, prop, value, receiver) {
      const ok = Reflect.set(target, prop, value, receiver);
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        void dispatchMutation(entry, Number(prop));
      } else if (prop === 'length') {
        void dispatchMutation(entry);
      }
      return ok;
    },
    deleteProperty(target, prop) {
      const ok = Reflect.deleteProperty(target, prop);
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        void dispatchMutation(entry, Number(prop));
      }
      return ok;
    },
  });
}

async function dispatchMutation(entry: LiveEntry, index?: number): Promise<void> {
  // Only rerender top-level hosts. A host nested inside another host of the
  // same alias will be rebuilt as part of the outer host's rerender — if we
  // ran it independently its element would already be detached from the DOM.
  const roots = entry.hosts.filter(
    (h) => !entry.hosts.some((other) => other !== h && other.element.contains(h.element)),
  );
  await Promise.all(roots.map((h) => h.rerender(index)));
}

export class DynLive {
  /** Declare a new live alias. Idempotent. */
  static declare(alias: string): void {
    if (registry.has(alias)) return;
    const entry: LiveEntry = {
      records: [],
      proxy: null,
      hosts: [],
      itemProxies: new WeakMap(),
    };
    entry.proxy = makeArrayProxy(entry);
    registry.set(alias, entry);
  }

  static isLive(alias: string): boolean {
    return registry.has(alias);
  }

  static getProxy(alias: string): any {
    return registry.get(alias)?.proxy;
  }

  /**
   * Adopt an initial records array for a live alias. If the alias already
   * has records seeded, returns the existing array so every host shares
   * the same reference — mutations then propagate naturally.
   */
  static adoptRecords(alias: string, records: any[]): any[] {
    const entry = registry.get(alias);
    if (!entry) {
      throw new Error(`DynLive: alias '${alias}' is not declared as live.`);
    }
    if (entry.records.length === 0) {
      for (const item of records) entry.records.push(item);
    }
    return entry.records;
  }

  /** Whether the alias has any records seeded yet. */
  static hasRecords(alias: string): boolean {
    const entry = registry.get(alias);
    return !!entry && entry.records.length > 0;
  }

  /** The shared records array for a live alias. Throws if undeclared. */
  static getRecords(alias: string): any[] {
    const entry = registry.get(alias);
    if (!entry) {
      throw new Error(`DynLive: alias '${alias}' is not declared as live.`);
    }
    return entry.records;
  }

  /**
   * Replace the records in place without dispatching a rerender. Used for
   * initial seeding by Dyn.declareLive — no hosts can be registered yet.
   */
  static seed(alias: string, records: any[]): void {
    const entry = registry.get(alias);
    if (!entry) {
      throw new Error(`DynLive: alias '${alias}' is not declared as live.`);
    }
    entry.records.length = 0;
    for (const item of records) entry.records.push(item);
    entry.itemProxies = new WeakMap();
  }

  static registerHost(host: LiveHost): void {
    const entry = registry.get(host.alias);
    if (!entry) {
      throw new Error(`DynLive: alias '${host.alias}' is not declared as live.`);
    }
    entry.hosts.push(host);
  }

  /**
   * Drop every host registration nested *inside* the given element.
   * The host whose element *is* the given element is preserved so the
   * caller keeps its own registration across rerenders.
   */
  static unregisterDescendantsOf(element: HTMLElement): void {
    for (const entry of registry.values()) {
      entry.hosts = entry.hosts.filter(
        (h) => h.element === element || !element.contains(h.element),
      );
    }
  }

  static async setRecordAt(alias: string, index: number, value: any): Promise<void> {
    const entry = registry.get(alias);
    if (!entry) {
      throw new Error(`DynLive: alias '${alias}' is not declared as live.`);
    }
    entry.records[index] = value;
    await dispatchMutation(entry, index);
  }

  static async setRecord(alias: string, newRecords: any[]): Promise<void> {
    const entry = registry.get(alias);
    if (!entry) {
      throw new Error(`DynLive: alias '${alias}' is not declared as live.`);
    }
    entry.records.length = 0;
    for (const item of newRecords) entry.records.push(item);
    entry.itemProxies = new WeakMap();
    await dispatchMutation(entry);
  }

  static reset(): void {
    registry.clear();
  }
}
