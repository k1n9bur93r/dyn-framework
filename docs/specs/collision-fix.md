# Cache and namespace collisions: audit and proposed fix

## Status

Proposal. Not yet implemented.

## Scope

Four related collision classes in the current code:

1. **`DynStream` cache** — single URL key, but stores post-transform values.
2. **`DynAlias` namespace** — record and plate aliases share one map.
3. **Function registry** — shape and filter functions share one map; a name
   registered as a shape can be accidentally resolved as a filter and vice
   versa.
4. **Within-kind name reuse** — even after the above splits, two
   registrations of the same kind under the same name silently overwrite.

This spec proposes a coordinated fix for all four.

---

## Part 1 — `DynStream` cache

### Current behaviour

`DynStream` is the single fetch path for records, plates, and stylesheets.
It deduplicates fetches via a shared `streamCache: Map<string, any>` on the
`DynContext`. The cache is keyed by `Source` alone (the URL string passed to
the constructor) — but the *value* stored under that key is the result of
`postFetchAction(rawText)`, which is supplied per-call.

```ts
// src/DynStream.ts
async Get(postFetchAction = (s: string) => s): Promise<any> {
  if (this.cache.has(this.Source)) return this.cache.get(this.Source);
  const promise = fetch(this.Source).then(r => r.text()).then(postFetchAction);
  this.cache.set(this.Source, promise);
  const result = await promise;
  this.cache.set(this.Source, result);
  return result;
}
```

Three pieces of context are *not* in the key: the `typeId` (RECORD / PLATE /
DYN), the `postFetchAction` callback, and the user-level `shape=` function
applied inside `postFetchAction`. Because the cache stores the post-transform
result, the *first* caller wins.

### Concrete collisions

**Same URL, different `shape=` functions.** Hit live during the multi-token
verification — two elements on `./posts.json` with different shapes both
ended up with whichever shape resolved first.

```html
<div dyn="0" record="./posts.json"></div>                    <!-- no shape -->
<div dyn="0" record="./posts.json" shape="WrapPosts"></div>  <!-- different shape -->
```

**Same URL, different stream types.** A URL used as both a record and a
plate would share an entry. Unlikely in practice (file extensions differ),
but the key doesn't guard against it.

**In-flight promise sharing.** The cache stores the in-flight promise first
and the result second. Concurrent callers for the same URL share the
promise — good for fetch deduplication, but propagates the first caller's
`postFetchAction` to everyone awaiting it.

### Root cause

`DynStream` is doing two jobs:

- **Fetch deduplication** — "don't hit the network twice for the same URL."
- **Result memoization** — "remember the value we computed last time."

These have different correct keys. Fetch dedup is keyed by URL. Result
memoization is keyed by URL *plus the transform identity*. Conflating them
under a URL-only key forces every caller through whatever transform arrived
first.

### Proposed fix

Split the responsibilities. `DynStream` caches **raw response text only**.
Transforms run at the call site.

```ts
// src/DynStream.ts (sketch)
async Get(): Promise<string> {
  const key = `${this.CurrentType.Id}:${this.Source}`;
  if (this.cache.has(key)) return this.cache.get(key);
  const promise = fetch(this.Source).then((res) => {
    if (!res.ok) throw new DynStreamError(/* … */);
    return res.text();
  });
  this.cache.set(key, promise);
  const text = await promise;
  this.cache.set(key, text);
  return text;
}
```

Key by `${typeId}:${source}` to defend against same-URL/different-type
collision. Drop the `postFetchAction` parameter — the return type becomes
`Promise<string>`.

**Call-site changes:**

`src/DynRecord.ts` — apply the transform locally after fetching raw text:

```ts
const rawText = await new DynStream(
  recordAttributeValue,
  DynStreamTypes.RECORD,
  this.ctx.streamCache,
).Get();
rawRecord = postLoadAction(rawText);
```

`src/DynPlate.ts` and `src/DynStyle.ts` — no change needed; they already
pass no `postFetchAction`.

---

## Part 2 — `DynAlias` namespace split

### Current behaviour

`DynAlias` stores both record aliases and plate aliases in the same
`Map<string, string>` on `DynContext`.

```ts
// src/types.ts
export interface DynContext {
  …
  aliases: Map<string, string>;   // shared by records and plates
}
```

### Collision

```html
<link dyn href="./posts.json as shared">
<link dyn href="./templates/Card.html as shared">
```

Last write wins silently. The README documents this as a limitation
("Aliases share one namespace"), but the right fix is structural, not
documentary.

### Proposed fix

Split into two maps on `DynContext`:

```ts
// src/types.ts
export interface DynContext {
  …
  recordAliases: Map<string, string>;
  plateAliases: Map<string, string>;
}
```

`DynAlias` becomes parameterised by which map to read/write — pass the map
into the constructor at the call site. Record-side callers
(`DynRecord.ParseRecord`, `DynImport` for record imports) use
`recordAliases`. Plate-side callers (`DynPlate.parse`, `DynImport` for plate
imports) use `plateAliases`. Cross-kind names with the same string
(`record="./x as foo"` and `plate="./y as foo"`) become valid and
unambiguous.

### Note on `DynImport`

`DynImport` resolves `<link dyn href="./x as name">` declarations and needs
to decide *which* map to write to. The current code can't tell from the URL
alone whether `./x` is a record or a plate. Two options:

1. **Disambiguate by file extension** — `.json`, `.txt`, `.csv` → record;
   `.html`, `.htm` → plate. Brittle, especially for content-typed routes.
2. **Disambiguate by attribute** — require `<link dyn type="record" href="…
   as name">` or `<link dyn type="plate" href="… as name">`. Explicit;
   slightly more verbose.

Recommend option 2 with option 1 as a fallback when `type=` is omitted (use
the extension; warn if ambiguous). This preserves existing markup that uses
extensions in a clear way and gives an escape hatch for the rest.

---

## Part 3 — Function registry split

### Current behaviour

Shape functions and filter functions are both registered into a single
`ctx.registry: Map<string, Function>` via `Dyn.register(name, fn)`.

```ts
// src/types.ts
export type FunctionRegistry = Map<string, Function>;

export interface DynContext {
  registry: FunctionRegistry;   // shared by shape and filter
  …
}
```

`DynValidator.resolveFunc(name)` looks the name up in the shared registry
with no kind discrimination. The attribute context (`shape=` vs `filter=`)
decides how the resolved function is *called*, not what's looked up.

### Collisions

**Cross-kind name overlap.** A function registered as a shape is reachable
from `filter=` (and vice versa) under the same name. Their type signatures
differ (`ShapeFunction: (raw: string) => any[]` vs `FilterFunction:
(records: any) => any`), so misuse manifests as a runtime type error rather
than a clear collision error.

**Silent re-registration.** `dyn.register('Normalize', shapeFn)` followed
by `dyn.register('Normalize', filterFn)` silently overwrites the shape.

### Proposed fix

Split into two maps on `DynContext`:

```ts
// src/types.ts
export interface DynContext {
  …
  shapeRegistry: Map<string, ShapeFunction>;
  filterRegistry: Map<string, FilterFunction>;
}
```

Replace `Dyn.register(name, fn)` with explicit, kind-tagged methods:

```ts
dyn.registerShape('Normalize', (raw) => …);
dyn.registerFilter('OnlyPublished', (records) => …);

// Map form for batch registration:
dyn.registerShapes({ Normalize: fn1, Wrap: fn2 });
dyn.registerFilters({ OnlyPublished: fn1, ByAuthor: fn2 });
```

`DynValidator.resolveFunc` takes a kind:

```ts
resolveFunc(name: string, kind: 'shape'): ShapeFunction | undefined;
resolveFunc(name: string, kind: 'filter'): FilterFunction | undefined;
```

Call sites in `DynRecord.ParseRecord` already know which kind they need.

### Compatibility

`Dyn.register` is exported and documented. Removing it outright is a public
break. Options:

- **Hard break.** Remove `register`; require `registerShape`/`registerFilter`.
  Cleanest, but breaks every existing host.
- **Soft deprecate.** Keep `register(name, fn)` with a runtime warning
  ("Use registerShape/registerFilter") that stores into a fallback `legacy`
  map; `resolveFunc` checks the kind-specific map first, then `legacy`.
  Gives users a migration window.

Recommend hard break — the framework is pre-1.0 and not yet published to
npm. The fewer compatibility shims that accumulate before the first release,
the better.

---

## Part 4 — Within-kind name collisions

Once Parts 2 and 3 are in place, cross-kind collisions disappear. What
remains is **within-kind collisions** across all four registries:

- `recordAliases` — two `record="./x as foo"` declarations.
- `plateAliases` — two `plate="./y as foo"` declarations.
- `shapeRegistry` — two `dyn.registerShape('Normalize', …)` calls.
- `filterRegistry` — two `dyn.registerFilter('OnlyPublished', …)` calls.

### Considered: auto-suffix on collision

The shape of the idea: on a collision, the new registration gets a
generated suffix like `foo-u1`, `foo-u2`, etc. Late arrivals don't
overwrite; the framework keeps both.

**Why this is rejected:** the late arrival's HTML still references the
original name. If author Y registered `foo` second and we renamed it to
`foo-u1`, Y's elements that say `record="foo"` resolve to author X's value,
silently. The rename moves the problem rather than fixing it. Making this
work would require tracking *which HTML elements belong to which
registration site* and rewriting their references — a notion of "component
ownership" that doesn't exist in the framework today.

### Proposed fix: throw on within-kind collision

```ts
// example for DynAlias
SetStreamAlias(streamPath: string, userAlias: string): void {
  const existing = this.aliases.get(userAlias);
  if (existing !== undefined && existing !== streamPath) {
    throw new DynAliasError(
      `Alias '${userAlias}' is already registered to '${existing}'. ` +
      `Refusing to overwrite with '${streamPath}'. ` +
      `Rename one of them (e.g. prefix with your component name: ` +
      `'myComponent.${userAlias}').`
    );
  }
  this.aliases.set(userAlias, streamPath);
}
```

Same pattern for `registerShape`, `registerFilter`, and the plate-alias
setter. Re-registering the *same* value to the same name is a no-op (no
error). Re-registering a *different* value throws.

This gives multi-author plugins a way to coexist (different *kinds* of
registration don't collide, per Parts 2 and 3) and forces explicit
resolution when two registrations within the same kind truly clash. The
remediation — prefix your name — is one line of HTML and the error message
tells you exactly what to do.

### What about intentional re-registration?

If a host intentionally wants to swap a function (e.g. to replace a shape
during testing), the throw is annoying. Two options:

1. Add a `force: true` flag: `dyn.registerShape('Normalize', fn, { force: true })`.
2. Provide a separate `dyn.replaceShape(name, fn)` method.

Option 1 is less surface area. Recommend it.

---

## Migration

1. **DynStream cache** (Part 1):
   - Drop `postFetchAction` from `DynStream.Get`; always return `Promise<string>`.
   - Key cache by `` `${typeId}:${source}` ``.
   - In `DynRecord.ParseRecord`, await raw text, then apply `postLoadAction`
     locally.

2. **DynAlias split** (Part 2):
   - Add `recordAliases` and `plateAliases` to `DynContext`; remove the
     unified `aliases` map.
   - Pass the appropriate map into each `DynAlias` instantiation site.
   - Add a `type` attribute to `<link dyn>` for record/plate disambiguation
     in `DynImport`; fall back to extension sniffing with a warning.

3. **Registry split** (Part 3):
   - Add `shapeRegistry` and `filterRegistry` to `DynContext`; remove the
     unified `registry`.
   - Replace `Dyn.register` with `registerShape`, `registerFilter`,
     `registerShapes`, `registerFilters`.
   - Update `DynValidator.resolveFunc` to take a `kind` argument and read
     from the appropriate map.

4. **Within-kind throw** (Part 4):
   - In each setter (`SetStreamAlias` on both alias kinds, both `register*`
     methods), throw on collision with a different value.
   - Add an optional `{ force: true }` flag to each `register*` method.

5. **Tests** (new fixtures in `website/`):
   - `test-shape-isolation.html` — two elements, same URL, different
     `shape=`; both resolve to their own shape.
   - `test-cross-kind-aliases.html` — `record="./x as foo"` and `plate="./y
     as foo"` coexist.
   - `test-cross-kind-functions.html` — `shape="Normalize"` and
     `filter="Normalize"` resolve independently.
   - `test-within-kind-collision.html` — two `record="… as foo"`
     declarations produce a clear error.

---

## Out of scope

- **Per-component automatic namespacing.** Real "plugin isolation" would
  give each component its own scope and resolve names relative to that
  scope. Larger design; not addressed here. The proposed manual-prefix
  convention (`acme.foo`) gives users a way forward in the meantime.
- **Live-alias storage.** `DynLive` holds its own records map keyed by
  alias name; that lookup is independent of `streamCache` and the alias
  maps. The within-kind throw could apply to `Dyn.declareLive` too, but
  threading it through is left as a follow-up.

## Compatibility notes

- `DynStream` is exported but is not part of the documented public API.
  Dropping `postFetchAction` from `Get` is an internal-only break.
- `DynAlias` is internal. Splitting the map and routing the calls is
  source-compatible from a public-API perspective.
- `Dyn.register` is public. Replacing it with kind-tagged methods is a hard
  break, mitigated by the framework's pre-1.0, pre-npm-release state.
- Behaviour visibly changes for: two elements on the same URL with
  different `shape=` (now isolated), cross-kind name reuse between shapes
  and filters (now a compile-time error via the kind-tagged API), and any
  code that today re-registers an alias or function under a name already
  in use (now throws unless `force`). Each of these was arguably a bug.
