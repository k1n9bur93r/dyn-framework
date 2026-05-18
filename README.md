# Dyn — Syntax Reference

Dyn is a declarative HTML-attribute-driven templating system. You describe *what* to render and *where* to get the data entirely in HTML attributes. The system handles fetching, parsing, filtering, and DOM insertion for you.

---

## Table of Contents

- [Core Concept](#core-concept)
- [Attributes](#attributes)
- [Index Expressions (`dyn`)](#index-expressions)
- [Imports (`<link dyn>`)](#imports)
- [Records](#records)
- [Plates](#plates)
- [Filters](#filters)
- [Scope & Inheritance](#scope--inheritance)
- [Aliases](#aliases)
- [Scripts in Plates](#scripts-in-plates)
- [Styles in Plates](#styles-in-plates)
- [The JavaScript API](#the-javascript-api)
- [Lifecycle & State](#lifecycle--state)
- [Caching](#caching)
- [Limitations](#limitations)
- [Quick Reference](#quick-reference)

---

## Core Concept

A Dyn component is any HTML element with a `dyn` attribute. It declares a data source, optionally a template to clone per record, and optionally a filter. Everything else is inferred.

```html
<div dyn="n...0" record="./posts.json" plate="./plates/PostCard.html"></div>
```

That single element fetches `posts.json`, parses it as JSON, renders a `PostCard.html` clone for every record in reverse order, and inserts the results into the div.

---

## Attributes

| Attribute | Purpose |
|---|---|
| `dyn` | Marks the element as a Dyn component. Its value controls which record(s) to render. |
| `record` | Data source — a fetchable file path, a window global name, or a registered alias. |
| `shape` | Name of a function that transforms raw file text into a record array. |
| `filter` | Name of a function that filters the record array before rendering. |
| `plate` | Path to an external HTML template file, a `#css-selector` pointing to an in-page template, or a registered alias. |

All attributes except `dyn` are optional — `record`, `shape`, and `filter` can be inherited from an ancestor (see [Scope & Inheritance](#scope--inheritance)), and omitting `plate` enables [inline templates](#inline-templates).

### Internal Attributes (auto-managed)

These are set by the system during processing. You should not set them yourself.

| Attribute | Purpose |
|---|---|
| `data-dyn-state` | Processing status: `"loading"`, `"ready"`, or `"error"`. |
| `recordIndex` | Comma-separated indices for nested array traversal. |
| `plateindex` | Index into the sub-dyn snapshot array. |
| `key` | Unique identifier linking a rendered element to its parsed plate. |

---

## Index Expressions

The value of the `dyn` attribute controls which records from the dataset are rendered. `n` always refers to the index of the last item in the (optionally filtered) record array.

### Single Record

| Value | Meaning |
|---|---|
| `""` *(empty)* | First record (index 0). Also acts as a scope container when no plate is given. |
| `"0"` | First record. |
| `"n"` | Last record. |
| `"n-1"` | Second-to-last. |
| `"n-2"` | Third-to-last. |
| `"3"` | Literal zero-based index. |

`n` supports `+` and `-` offsets: `n-1`, `n+2`, etc. Literal integers work as-is.

### Range (Loop)

Ranges render one clone per record in the specified direction.

| Value | Meaning |
|---|---|
| `"0...n"` | All records, forward (oldest first). |
| `"n...0"` | All records, reverse (newest first). |
| `"n-1...0"` | All except the latest, newest first. |
| `"2...5"` | Records at indices 2, 3, 4, and 5. |
| `"5...2"` | Records at indices 5, 4, 3, and 2. |

When `start > end` the loop runs in descending order; when `start <= end` it runs ascending. Both sides accept `n`-expressions or literal integers.

### Shuffle (Random)

| Value | Meaning |
|---|---|
| `"shuffle"` | All records in random order. |
| `"shuffle(3)"` | Exactly 3 random records. |
| `"shuffle(n)"` | Up to `n` random records. |
| `"shuffle(1...5)"` | A random count between 1 and 5 records. |

Shuffle uses a Fisher-Yates algorithm for unbiased randomisation.

### Bare Attribute (Scope Container)

An element with `dyn` but no value — written as just `dyn`, not `dyn=""` — acts as a scope container. It loads the record and makes it available to children but renders nothing of its own.

```html
<div dyn record="./posts.json as posts" shape="ParsePosts">
    <!-- children inherit the record -->
</div>
```

### Examples

```html
<!-- Latest post -->
<div dyn="n" record="./posts.json" plate="./plates/PostCard.html"></div>

<!-- All posts, newest first -->
<div dyn="n...0" record="./posts.json" plate="./plates/PostCard.html"></div>

<!-- All except the latest, newest first -->
<div dyn="n-1...0" record="./posts.json" plate="./plates/PostCard.html"></div>

<!-- 3 random posts -->
<div dyn="shuffle(3)" record="./posts.json" plate="./plates/PostCard.html"></div>
```

---

## Imports

Use `<link dyn>` elements to register aliases for file paths before any `dyn` elements are processed. This lets you centralise all resource paths in one place — typically in `<head>`.

```html
<head>
    <link dyn href="./data/posts.json as posts">
    <link dyn href="./plates/PostCard.html as postCard">
</head>
```

### Syntax

```html
<link dyn type="record" href="<path> as <aliasName>">
<link dyn type="plate"  href="<path> as <aliasName>">
```

- `type` — `"record"` or `"plate"`. If omitted, the file extension picks
  for you (`.json`, `.txt`, `.csv`, … → record; `.html`, `.htm` → plate).
  Unknown extensions log a warning and default to `"record"`.
- `path` — any fetchable URL (relative or absolute).
- `aliasName` — the name you'll use in `record=` or `plate=` attributes later.

The `dyn` attribute is a boolean flag (no value needed). The `href` uses the
same `" as "` syntax used in inline `record=` aliases.

Record aliases and plate aliases live in separate namespaces, so the same
name can be reused across kinds without collision. Re-registering the same
alias under the same kind with a different path throws a `DynAliasError`.

### Using Imported Aliases

Once registered, use the alias name anywhere you'd use a path:

```html
<body>
    <div dyn="n...0" record="posts" plate="postCard"></div>
</body>
```

### Import Aliases vs. Inline Aliases

Both write into the per-kind alias map (record or plate). The difference is
timing:

| Method | When Registered | Syntax |
|---|---|---|
| `<link dyn>` | Before any `dyn` element is processed | `<link dyn type="record" href="./path as name">` |
| Inline `record=` / `plate=` | When the element is first processed | `record="./path as name"` or `plate="./path as name"` |

Re-registering the same name under the same kind with a different path
throws a `DynAliasError`. Re-registering with the exact same path is a no-op.

---

## Records

The `record` attribute points to a data source.

### Server Path (Fetched)

Any path containing a `/` is treated as a fetchable URL. The response text is parsed by the shape function (default: `JSON.parse`).

```html
<div dyn="n...0" record="./data/articles.json" plate="./plates/Article.html"></div>
```

### Window Global

A value without `/` that isn't a registered alias is looked up on `window`. This lets you assign data in a script and reference it by name.

```html
<script>
    window.myData = [{ name: "Alice" }, { name: "Bob" }];
</script>
<div dyn="0...n" record="myData" plate="./plates/Name.html"></div>
```

Window globals are used as-is — they are **not** passed through the `shape` function.

### Default JSON Parsing

When no `shape` function is provided, fetched text is parsed with `JSON.parse`. A single object is auto-wrapped in an array:

```json
[
  { "title": "First Post", "date": "2025-01-01", "body": "..." },
  { "title": "Second Post", "date": "2025-02-01", "body": "..." }
]
```

### Custom Parsing with `shape`

When your data isn't JSON — or needs transformation before binding — provide a shape function.

```html
<div dyn="n...0" record="./posts.txt" shape="ParsePosts" plate="./plates/Post.html"></div>
```

```js
function ParsePosts(rawText) {
    return rawText
        .split('---')
        .filter(s => s.trim())
        .map(block => {
            const lines = block.trim().split('\n');
            return { date: lines[0], title: lines[1], body: lines[2] };
        });
}
```

The shape function receives raw text and must return an array of plain objects.

Shape functions are also the right place to normalise types — the template system binds values directly, so convert anything that shouldn't render as `[object Object]`:

```js
function ShapeArticles(data) {
    return JSON.parse(data).map(r => ({
        ...r,
        published: r.published ? 'Yes' : 'No',
        score:     String(r.score),
        tags:      r.tags.join(', '),
    }));
}
```

### Function Resolution

Shape and filter functions are resolved in this order:

1. **Kind-tagged registry** — `shape=` reads from `dyn.registerShape()` only,
   `filter=` reads from `dyn.registerFilter()` only (see
   [JavaScript API](#the-javascript-api)).
2. **Window global** — `window[functionName]`. This works but logs a
   deprecation warning. Prefer `registerShape` / `registerFilter`.

---

## Plates

A plate is an HTML fragment cloned once per record. Field values are substituted using `{{FieldName}}` tokens.

### External Plate (File)

```html
<!-- plates/PostCard.html -->
<div class="card">
    <h2>{{title}}</h2>
    <p class="date">{{date}}</p>
    <p>{{body}}</p>
</div>
```

```html
<div dyn="n...0" record="./posts.json" plate="./plates/PostCard.html"></div>
```

### Inline Template

Omit the `plate` attribute entirely. The element's existing innerHTML becomes the template.

```html
<div dyn="0" record="./posts.json">
    <div class="card">
        <h2>{{title}}</h2>
        <p>{{body}}</p>
    </div>
</div>
```

An empty `dyn=""` binds to the first record (index 0), making it convenient for inline single-record renders:

```html
<div dyn="" record="./profile.json">
    <h1>{{name}}</h1>
    <p>{{bio}}</p>
</div>
```

**Do not combine** an external `plate` attribute with innerHTML content. The plate overwrites innerHTML on load.

### Inline Selector Plate

Reference an element already in the page by CSS selector with a `#` prefix:

```html
<template id="card-tpl">
    <div class="card">
        <h2>{{title}}</h2>
        <p>{{body}}</p>
    </div>
</template>

<div dyn="n...0" record="./posts.json" plate="#card-tpl"></div>
```

The referenced element is hidden automatically when used as a plate source.

### Plate Aliases

Plates support the same alias syntax as records — via imports or inline:

```html
<!-- Via import -->
<link dyn href="./plates/PostCard.html as postCard">

<!-- Via inline alias -->
<div dyn="n" plate="./plates/PostCard.html as postCard"></div>

<!-- Later reuse -->
<div dyn="n...0" plate="postCard"></div>
```

### Token Syntax

Tokens are `{{fieldName}}` patterns inside the plate HTML. The system discovers tokens by scanning element text content.

Any number of tokens may appear in the same element — each `{{...}}` is registered and substituted independently:

```html
<p>{{title}} — {{date}} ({{label}})</p>
```

### Nested Object Access

Use dot notation to reach into nested objects:

```json
{
    "title": "My Post",
    "author": { "name": "Nick", "email": "nick@example.com" }
}
```

```html
<p>{{author.name}} — {{author.email}}</p>
```

This works to arbitrary depth: `{{deployment.cluster.node.id}}`.

### Array Index Access

A path segment that is a non-negative integer indexes into an array directly:

```html
<!-- record = [{ title: 'A' }, { title: 'B' }, { title: 'C' }] -->
<p>{{0.title}}</p>   <!-- A -->
<p>{{2.title}}</p>   <!-- C -->
```

For nested arrays:

```html
<!-- record.posts = [{ title: 'A' }, { title: 'B' }] -->
<p>{{posts.0.title}}</p>   <!-- A -->
```

When an array is dereferenced **without** a numeric segment, Dyn falls back to the ambient loop index from the enclosing `dyn` — this is the legacy behaviour that powers paths like `{{posts.title}}` inside an iterating parent.

### The `x` Variable

`x` is a reserved token that always resolves to the **current loop iteration index**.

```html
<!-- Print the index alongside each record -->
<div dyn="0...n" record="./data/posts.json">
    <p>[{{x}}] {{title}}</p>   <!-- [0] First, [1] Second, [2] Third -->
</div>
```

Inside a path, `x` substitutes the current index into an array dereference — useful for reaching into a parallel array without nesting another `dyn`:

```html
<!-- record[i].title and record[i].tags both come from the same record;
     {{x.title}} is equivalent to {{title}} here, but {{tags.x}} would
     reach into a separately-indexed array. -->
<div dyn="0...n" record="./data/posts.json">
    <p>{{x.title}}</p>
</div>
```

Because `x` is reserved, a record field literally named `x` is not directly reachable in a token; rename it in your `shape=` function.

---

## Filters

A filter function receives the full (already shaped) record array and returns a subset. Reference it by name with the `filter` attribute.

```html
<div dyn="n...0" record="./posts.json" filter="OnlyPublished" plate="./plates/Post.html"></div>
```

```js
function OnlyPublished(records) {
    return records.filter(r => r.status === 'published');
}
```

The filter runs **after** `shape`, so you always work with normalised data. The `dyn` index expression then operates on the filtered result — `n` means the last record *after* filtering.

```js
function FeaturedPosts(records) {
    return records.filter(r => r.featured && r.status === 'published');
}

function TopFive(records) {
    return [...records]
        .sort((a, b) => parseFloat(b.score) - parseFloat(a.score))
        .slice(0, 5);
}
```

---

## Scope & Inheritance

Dyn elements form a tree. A child `dyn` element with no `record` attribute inherits the nearest ancestor's `record`, `shape`, and `filter`.

```html
<!-- Load data once -->
<div dyn record="./posts.json as posts" shape="ShapePosts">

    <!-- Latest post, full layout -->
    <div dyn="n" plate="./plates/FeaturedPost.html"></div>

    <!-- Remaining posts, compact layout, filtered -->
    <div dyn="n-1...0" filter="OnlyRegular" plate="./plates/PostRow.html"></div>

</div>
```

The bare `dyn` parent (no value) is a scope container — it loads and caches the record but renders nothing itself. Children inherit the record, shape, and filter. A child can override `filter` while still inheriting `record` and `shape`.

### Nested Records

When a plate itself contains `dyn` elements, those become sub-dyns. The parent renders first, then each sub-dyn processes within the context of its parent record item.

```html
<!-- Parent plate renders a company per record -->
<div dyn="0...n" record="./companies.json" plate="./plates/Company.html"></div>
```

```html
<!-- plates/Company.html -->
<div class="company">
    <h2>{{name}}</h2>
    <!-- Sub-dyn: iterates employees within this company -->
    <div dyn="0...n">
        <p>{{employees.name}}</p>
    </div>
</div>
```

The system tracks array depth via the `recordIndex` attribute and walks nested arrays using the dot-separated token path.

---

## Aliases

Aliases map a short name to a file path. Once registered, use the name anywhere you'd use the full path.

### Three Ways to Register

**1. Import (recommended for shared resources):**
```html
<link dyn href="./data/posts.json as posts">
```

**2. Inline with `record`:**
```html
<div dyn record="./data/posts.json as posts">...</div>
```

**3. Inline with `plate`:**
```html
<div dyn="n" plate="./plates/Card.html as card"></div>
```

### Using an Alias

```html
<div dyn="n...0" record="posts" plate="card"></div>
```

Record and plate aliases live in separate namespaces — `record="foo"` and
`plate="foo"` are unrelated entries. Within a single kind, names must be
unique (a clash throws `DynAliasError`).

---

## Scripts in Plates

A plate can contain a `<script>` tag. The script is extracted during rendering, has its `import` paths resolved to absolute URLs, and is executed after all DOM insertion is complete.

```html
<!-- plates/Chart.html -->
<div class="chart-container" id="chart-{{id}}">
    <canvas></canvas>
</div>
<script>
    import { renderChart } from '../js/charts.js';

    window.DynRun = function(elementId) {
        const el = document.getElementById(elementId);
        renderChart(el.querySelector('canvas'));
    };
</script>
```

### `window.DynRun`

After the script's imports are loaded, the system calls `window.DynRun(elementId)` where `elementId` is the unique ID assigned to the rendered plate instance. This is your hook to run initialisation code that targets the specific DOM element.

If `window.DynRun` is not defined, a warning is logged but execution continues.

### Import Resolution

Relative `import` paths inside plate scripts are resolved against the page origin. For example, `import { x } from '../js/utils.js'` becomes an absolute URL like `http://localhost:3000/js/utils.js` before execution.

---

## Styles in Plates

A plate can contain `<style>` tags or `<link rel="stylesheet">` references. By default, these styles are **scoped to the plate** — selectors are rewritten so they only match elements belonging to that plate, eliminating collisions with other plates and the host page.

```html
<!-- plates/Card.html -->
<div class="card">
    <h2 class="title">{{title}}</h2>
    <p class="body">{{body}}</p>
</div>
<style>
    .card  { border: 1px solid #ddd; padding: 1rem; border-radius: 6px; }
    .title { font-size: 1.25rem; margin: 0 0 .5rem; }
    .body  { color: #555; }
    .card:hover { border-color: #888; }
</style>
```

A second plate can use the same class names without interfering — each plate gets its own scope id, and selectors are matched only within that scope.

### How Scoping Works

During plate parsing:

1. Every element rendered by the plate is stamped with a `data-dyn-scope="<id>"` attribute.
2. The plate's CSS is extracted, its selectors are rewritten with `[data-dyn-scope~="<id>"]`, and the rewritten stylesheet is injected into `<head>` **once** per plate — even if 1,000 cards are rendered.
3. The original `<style>` / `<link>` tags are removed from the rendered output (no duplicate `<style>` per record).

So `.card:hover` becomes `.card[data-dyn-scope~="dyn-1q8s4r"]:hover` and only matches `.card` elements that this plate rendered.

Plates loaded by the same `plate=` URL or `#selector` share a scope id (one stylesheet, many instances). Inline plates each get a fresh scope id.

### External Stylesheets

`<link rel="stylesheet">` inside a plate is fetched, scoped, and injected the same way:

```html
<!-- plates/Card.html -->
<link rel="stylesheet" href="./css/card.css">
<div class="card">
    <h2 class="title">{{title}}</h2>
</div>
```

The fetched CSS file goes through the same cache as records and plates — request it from ten different plates and the network sees it once.

### Escape Hatches

**Global stylesheet** — add the `global` attribute to opt out of scoping entirely:

```html
<style global>
    /* Applies everywhere, like a regular page-level stylesheet. */
    :root { --brand: #4f46e5; }
</style>

<link rel="stylesheet" href="./css/reset.css" global>
```

**Per-selector `:global(...)`** — selectively pierce the scope for a single selector:

```html
<style>
    /* Scoped: only this plate's .card. */
    .card { padding: 1rem; }

    /* Unscoped: any .dark-mode anywhere, then this plate's .card. */
    :global(.dark-mode) .card { background: #222; }
</style>
```

**Token-bearing styles** — a `<style>` that contains `{{tokens}}` is left in place and rendered per instance (legacy behaviour). This keeps record-driven dynamic CSS working:

```html
<div class="bar" style="width:{{percent}}%"></div>
<style>
    /* This won't be scoped — it contains {{...}} and renders per record. */
    .bar { background: {{color}}; }
</style>
```

### What's Left Alone

`@keyframes`, `@font-face`, `@page`, `@property`, `@counter-style`, and `@font-feature-values` are not scoped — their bodies aren't selectors, and rewriting them would break the rules. `@media`, `@supports`, and `@container` ARE recursed into, so rules inside them get scoped normally.

### Cleanup

`dyn.destroy()` removes every injected `<style data-dyn-scope-id="...">` tag from `<head>` along with clearing the fetch cache and scope registry, so a re-scan starts clean.

### Limitations

- **CSS Nesting** (`.a { &:hover { ... } }`) is parsed but not specially handled — the inner rule will be scoped as if it were a top-level rule. If you depend on nested syntax, flatten it for now.
- **`:global(...)` with comma-separated selectors** is not expanded — pass a single selector inside the parens.
- The CSS parser (`css-tree`, ~63 kB gzipped) is lazy-loaded the first time a plate has CSS to scope. Plates with no styles pay nothing.

---

## The JavaScript API

The `Dyn` class is the programmatic entry point. For most pages, `DynPages.init()` handles everything, but the class is available for explicit control.

### Constructor

```js
const dyn = new Dyn(rootElement);
```

- `rootElement` *(optional)* — DOM element to scope scanning. Defaults to `document.documentElement` (the entire page).

### `registerShape(name, fn)` / `registerFilter(name, fn)`

Register a shape (raw text → record array) or a filter (records → records) for
use in `shape=` and `filter=` attributes. Shapes and filters live in separate
registries — a name registered as a shape is not reachable from `filter=` and
vice versa.

```js
dyn.registerShape('ParsePosts', (raw) => { /* ... */ });
dyn.registerFilter('ActiveOnly', (records) => records.filter(r => r.active));
```

Batch forms:

```js
dyn.registerShapes({
    ParsePosts: (raw) => { /* ... */ },
    ParseMarkdown: (raw) => { /* ... */ },
});
dyn.registerFilters({
    ActiveOnly: (records) => records.filter(r => r.active),
    Top5: (records) => records.slice(0, 5),
});
```

Chainable:

```js
const dyn = new Dyn();
dyn.registerShape('ShapeA', fnA)
   .registerFilter('FilterB', fnB)
   .scan();
```

Re-registering the same name with a different function throws a
`DynRegistryError`. Pass `{ force: true }` to replace an existing registration:

```js
dyn.registerShape('Normalize', newFn, { force: true });
```

Functions registered this way take priority over `window` globals of the same
name.

### `scan()`

```js
await dyn.scan();
```

Processes all `dyn` elements within the root:

1. Collects `<link dyn>` imports and registers aliases.
2. Recursively walks the DOM, building a tree of `DynNode`s.
3. Fetches records, parses plates, binds data, and inserts rendered HTML.

### `getTrees()`

```js
const trees = dyn.getTrees();
```

Returns the `DynNode` tree(s) built during the last `scan()`. Read-only.

### `destroy()`

```js
dyn.destroy();
```

Clears all aliases, cached fetches, and node trees. Call before re-scanning if you need a clean slate.

---

## Lifecycle & State

Every `dyn` element gets a `data-dyn-state` attribute during processing:

| State | Meaning |
|---|---|
| `"loading"` | Element is being processed (fetch in progress, rendering). |
| `"ready"` | Rendering complete, content is in the DOM. |
| `"error"` | An error occurred. The element's content may be empty. |

You can use this in CSS for loading states:

```css
[data-dyn-state="loading"] { opacity: 0.5; }
[data-dyn-state="error"]   { border: 2px solid red; }
```

### Processing Order

```
1. scan()
   ├─ collectImports()         — register <link dyn> aliases
   └─ recurseForDyns()         — walk the DOM top-down
      └─ per dyn element:
         ├─ inherit record/shape/filter from parent (if needed)
         ├─ fetch & parse record (with shape, then filter)
         ├─ load plate (fetch, selector, or innerHTML)
         ├─ resolve index expression → list of indices
         ├─ render: bind record fields to template tokens
         ├─ insert rendered HTML into DOM
         ├─ restore sub-dyn innerHTML
         └─ fire plate scripts (if any)
```

---

## Caching

Fetched resources — records, plates, and external stylesheets referenced by `<link rel="stylesheet">` inside plates — are cached for the lifetime of the `Dyn` instance. If multiple elements reference the same URL, only one network request is made; subsequent requests return the cached result.

Scoped stylesheets are also cached:

- A given `plate=` URL or `#selector` resolves to one **scope id**, shared across every element using that plate.
- The rewritten stylesheet for a scope id is injected into `<head>` **exactly once**. Rendering 1,000 cards from the same plate creates one `<style>` tag, not 1,000.

Calling `dyn.destroy()` clears the fetch cache, the scope registry, and removes every `<style data-dyn-scope-id="...">` tag injected during the previous scan.

---

## Limitations

**No reactivity.** The system runs once during `scan()`. Changes after that require a page reload or manual DOM manipulation.

**Aliases use per-kind namespaces.** Record aliases and plate aliases are
stored in separate maps, so the same name can mean different things across
kinds. A within-kind collision throws — pick distinct names per kind.

**`x` is reserved.** The token `x` (and any path segment `x`) always resolves to the current loop index, so a record field literally named `x` is not directly reachable — rename it in your `shape=` function.

---

## Quick Reference

```
All records, newest first:
  dyn="n...0"  record="./data.json"  plate="./plates/Card.html"

All records, oldest first:
  dyn="0...n"  record="./data.json"  plate="./plates/Card.html"

Latest record only:
  dyn="n"  record="./data.json"  plate="./plates/Card.html"

First record, inline template:
  dyn=""  record="./data.json"
  [template as children of this element]

Filtered:
  dyn="n...0"  record="./data.json"  filter="MyFilter"  plate="./plates/Card.html"

Shuffled subset:
  dyn="shuffle(3)"  record="./data.json"  plate="./plates/Card.html"

Scope container (children inherit record):
  dyn  record="./data.json as alias"  shape="MyShape"

Import aliases in <head>:
  <link dyn href="./data.json as myData">
  <link dyn href="./plates/Card.html as card">

Use aliases:
  dyn="n...0"  record="myData"  plate="card"

Custom text format:
  dyn="n...0"  record="./posts.txt"  shape="ParsePosts"  plate="./plates/Post.html"
```
