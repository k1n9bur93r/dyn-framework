# `<dyn>` Element + Component References

**Status:** Draft / RFC
**Author:** —
**Related:** Scoped CSS (`data-dyn-scope`), aliases (`<link dyn>`), live aliases (`<link dyn live>` / `DynLive`), `record=` / `plate=` attributes

---

## Summary

Add a `<dyn>` element form alongside the existing `dyn=` attribute form. The element is a plain unknown HTML tag (not a registered Custom Element), and exists primarily so users can reference a self-contained "component" file in one shot, without separately declaring `record=` / `plate=` aliases for every use.

```html
<!-- New: single-line component reference -->
<dyn src="./components/RecentPosts.html"></dyn>

<!-- Existing: attribute form, unchanged -->
<div dyn="n...0" record="./posts.json" plate="./plates/PostCard.html"></div>
```

Both forms coexist. Neither replaces the other.

---

## Motivation

Today, rendering a self-contained component requires the author to import or repeat three pieces every place it's used:

```html
<head>
    <link dyn href="./data/posts.json as posts">
    <link dyn href="./plates/PostCard.html as postCard">
</head>
<body>
    <div dyn="n...0" record="posts" plate="postCard"></div>
</body>
```

The `<link dyn>` aliases reduce repetition for individual files, but they don't bundle the *combination* of `dyn=` + `record=` + `plate=` into a single reusable thing. A user who wants to use "recent posts" on five different pages has to repeat the wiring (or alias each file) on every page.

A component reference inverts the relationship: the component file is the source of truth for its own wiring, and the caller just points at it.

```html
<!-- ./components/RecentPosts.html -->
<div dyn="n...0" record="./posts.json" plate="./plates/PostCard.html"></div>
```

```html
<!-- Anywhere it's used -->
<dyn src="./components/RecentPosts.html"></dyn>
```

---

## Design Principles

1. **Complement, don't replace.** Attribute form stays great for "enhance this existing semantic element." Element form is for "I just want a component slot here." Same split as `<input type="text">` vs `<input type="checkbox">` — same wrapper, different intent.
2. **No Custom Elements registration.** `<dyn>` is a plain unknown HTML tag. No `connectedCallback`, no `attributeChangedCallback`, no shadow DOM, no lifecycle. Dyn remains one-shot, non-reactive. Custom Elements would import a whole mental model the library doesn't need.
3. **Resolve once, scan as usual.** When the scanner encounters `<dyn src="…">`, it fetches the referenced file (via `DynStream` — cached), replaces the element's `innerHTML` with the file's contents, and continues its existing top-down walk. The inner `<div dyn="n...0" …>` is processed by the same code that already handles every other `dyn` element.
4. **Standard HTML inside, standard HTML outside.** A component file is just an HTML fragment. You can open it in a browser standalone. No proprietary format, no front-matter, no compile step.

---

## Syntax

### Component reference (new)

```html
<dyn src="./path/to/Component.html"></dyn>
```

- `src` — fetchable URL, `#selector`, or registered alias. Resolved through the same path that `plate=` uses today (with `DynAlias.FetchOrSetAliasIfApplicable`).
- The element MUST have a closing `</dyn>`. Browsers parse unknown void-style tags inconsistently.

### Attribute form (unchanged)

```html
<div dyn="n...0" record="./posts.json" plate="./plates/PostCard.html"></div>
```

Behaves exactly as today. Existing pages keep working.

### Combining forms inside a component file

A component file is just an HTML fragment. It can use either form internally:

```html
<!-- ./components/Dashboard.html -->
<section>
    <h1>Dashboard</h1>
    <dyn src="./RecentPosts.html"></dyn>
    <div dyn="n" record="./stats.json" plate="./plates/Stat.html"></div>
</section>
```

---

## Component File Format

Just HTML. The file is loaded as-is and its contents become the host `<dyn>` element's `innerHTML`. There is no manifest, no special root element, no metadata.

**Recommended shape** — a single root with the dyn wiring on it:

```html
<!-- ./components/RecentPosts.html -->
<article dyn="n...0" record="./posts.json" plate="./plates/PostCard.html"></article>
```

**Also valid** — multiple roots, surrounding markup, sub-dyns:

```html
<!-- ./components/PostsSection.html -->
<header>
    <h2>Recent Posts</h2>
</header>
<article dyn="n...0" record="./posts.json" plate="./plates/PostCard.html"></article>
<footer>
    <a href="/archive">View archive</a>
</footer>
```

The author chooses the semantic root (`<article>`, `<section>`, `<aside>`, etc.) — see [Tradeoffs](#tradeoffs).

---

## Behavior

### 1. Scanner discovery

`Dyn.recurseForDyns` already walks the DOM and processes any element with `[dyn]`. Extend the check to ALSO match elements whose tag name is `dyn`. Conceptually, `<dyn ...>` is treated as if it had a `dyn` attribute.

```ts
const isDynElement =
  htmlNode.tagName.toLowerCase() === 'dyn' || htmlNode.hasAttribute('dyn');
```

### 2. Resolution (when `src=` is present)

If a `<dyn>` element has a `src=` attribute, before the usual `CreatePair` flow:

1. Resolve `src` through the alias map (same as `plate=` does).
2. Fetch the file via `DynStream` (gets caching for free).
3. Set the element's `innerHTML` to the fetched content.
4. Run a local `collectImports` pass on the inserted content to register any `<link dyn>` aliases the component declares.
5. Continue the recursive walk into the element's children — the now-inserted dyn elements get processed naturally.

A `<dyn>` element without `src=` behaves like `<div dyn>` — it's a scope container (loads record, makes it available to children, renders nothing of its own). This keeps the element form usable without forcing a `src` reference.

### 3. Imports inside component files

Component files may declare their own `<link dyn>` aliases:

```html
<!-- ./components/RecentPosts.html -->
<link dyn href="./data/posts.json as posts">
<link dyn href="./plates/PostCard.html as postCard">
<div dyn="n...0" record="posts" plate="postCard"></div>
```

These aliases are registered into the same `DynContext.aliases` map as page-level imports. Naming collisions follow last-write-wins (same as today's import vs inline alias rule documented in the README).

A `<link dyn>` inside a component file may also carry the `live` attribute — the local import pass MUST honor it the same way `Dyn.collectImports` does at page scope:

```html
<!-- ./components/LivePosts.html -->
<link dyn href="./posts.json as posts" live>
<div dyn="0...n" record="posts" plate="postCard"></div>
```

The `DynLive` registry is module-global and keyed by alias name, so the same `live` alias declared in two component files refers to the same shared records array. This is intentional — multiple `<dyn>` references to the same component end up bound to one mutation source, and `Dyn.posts[0].title = 'x'` re-renders every host across every page that uses it.

### 4. CSS scoping

The component file's plates participate in scoped CSS exactly like any other plate. Each `plate=` URL resolves to its own scope id via `ctx.plateScopes`. The same component referenced from five pages produces ONE injected `<style>` in `<head>` — `plateScopes` and `injectedScopes` ensure dedup.

The `<dyn>` host element itself is not stamped with any scope (it doesn't belong to a plate). Its rendered children inherit scoping from whatever plate produces them.

### 5. Caching

Component files go through `DynStream` like everything else, so fetching ten different pages that all reference `./components/RecentPosts.html` triggers one network request. Cached for the lifetime of the `Dyn` instance; `dyn.destroy()` clears it.

The `DynLive` registry is a separate concern — it stores the *current* records array and host list for live aliases, and is module-global (not per-`Dyn`-instance). `DynStream` caches what was *fetched*; `DynLive` holds what was *mutated since fetch*. `dyn.destroy()` clears the fetch cache but not the live registry; `DynLive.reset()` clears the live registry explicitly.

### 6. Live aliases binding through `<dyn>`

A `<dyn>` element whose referenced component binds to a `live` alias becomes a live host transparently. After `loadOnly` injects the component HTML and the scanner recurses into it, the inner `record="..." plate="..."` element registers itself with `DynLive` via the existing `Dyn.registerIfLive` path. The `<dyn>` wrapper itself is not a host — it's a one-shot resolution step that hands off to the inner element.

```html
<!-- ./components/LivePosts.html -->
<link dyn href="./posts.json as posts" live>
<div dyn="0...n" record="posts" plate="./plates/PostCard.html"></div>
```

```html
<!-- page.html -->
<dyn src="./components/LivePosts.html"></dyn>

<script>
  // Mutates the shared array; the <div> inside the resolved <dyn> rerenders.
  Dyn.posts[0].title = 'edited';
</script>
```

Two pages both using `<dyn src="./components/LivePosts.html">` will share *one* records array and rerender together on mutation. If you want isolated state per page, declare the alias name distinctly in each component file, or use page-level `Dyn.declareLive(...)` instead of a `live` `<link>` import.

---

## Examples

### One-line component drop-in

```html
<body>
    <h1>My Blog</h1>
    <dyn src="./components/RecentPosts.html"></dyn>
    <dyn src="./components/CommentForm.html"></dyn>
</body>
```

### Component file with self-contained imports

```html
<!-- ./components/UserCard.html -->
<link dyn href="./users.json as users">
<link dyn href="./plates/User.html as userPlate">
<div dyn="0...n" record="users" plate="userPlate"></div>
```

### Mixed forms

```html
<body>
    <!-- Element form for a component reference -->
    <dyn src="./components/Header.html"></dyn>

    <!-- Attribute form to enhance a real <main> -->
    <main dyn="n...0" record="./articles.json" plate="./plates/Article.html"></main>

    <!-- Element form, scope container only -->
    <dyn record="./settings.json as settings">
        <p>Theme: <span dyn>{{settings.theme}}</span></p>
    </dyn>
</body>
```

---

## Tradeoffs

### Accessibility / semantics

`<dyn>` is semantically null. Screen readers, search engines, and `:nth-of-type` selectors do not know what it represents.

- **Attribute form preserves host semantics:** `<article dyn="n">` is still an `<article>` to the accessibility tree.
- **Element form pushes semantics into the plate:** the rendered content inside `<dyn>` should start with the appropriate semantic tag (`<article>`, `<section>`, `<aside>`, etc.).

This is a doc-and-convention thing rather than something the framework enforces. The recommended pattern is for component files to begin with the right semantic root.

### Wrapper nesting

The host `<dyn>` element remains in the DOM after resolution. Result:

```html
<dyn src="./components/RecentPosts.html">
    <article dyn="n...0" record="..." plate="...">
        <!-- rendered cards -->
    </article>
</dyn>
```

Possible alternatives, all rejected for v1:

- **Hoist attributes** — copy the fetched root's attributes onto `<dyn>` and discard the root. Breaks if the component has multiple roots or surrounding markup.
- **Replace in place** — splice the fetched content into the parent in place of `<dyn>`. Hardest to reason about for users; complicates CSS selectors that target the host.
- **Document and accept the wrapper** — chosen. The extra layer is rarely visible in styling, and the rule "the host is a transparent container" is easy to teach.

### Confusion with the `dyn=` attribute

`<dyn>` and `[dyn]` look similar in tutorials and search results. The element form's first paragraph should always introduce it explicitly: "`<dyn>` is an element; `dyn=` is an attribute; they are different surfaces for the same underlying system."

---

## Non-Goals

- **Not a Custom Element.** No `customElements.define` call. No `connectedCallback`, `attributeChangedCallback`, or shadow DOM. Dyn remains one-shot and non-reactive.
- **Not a replacement for attribute form.** Pages can freely mix both styles. Documentation should make the choice explicit: attributes for enhancement, element for component drop-in.
- **No special compile or build step.** Component files are plain HTML loaded at runtime.
- **No props passing through `<dyn>` attributes.** Inheritance still flows the existing way (child `dyn` elements inherit `record` / `shape` / `filter` from ancestor scope). Adding a `<dyn record="..." src="...">` to override the component's record is allowed via the existing inheritance rules, but a richer "props" API is out of scope.

---

## Implementation Sketch

Concrete changes by file:

### `src/Dyn.ts`

- In `recurseForDyns`, change the discovery check from `htmlNode.hasAttribute('dyn')` to also match `htmlNode.tagName.toLowerCase() === 'dyn'`.

### `src/DynOrchestrator.ts` (or new step before `CreatePair`)

- Before `Record.ParseRecord`, check for `src=` on the host. If present:
  - Resolve through `DynAlias`.
  - Fetch via `DynStream` (type `PLATE` is fine, or introduce a new `COMPONENT` type for telemetry).
  - Set `htmlNode.innerHTML` to the fetched content.
  - Run a localized `collectImports` over the new subtree (lift the implementation out of `Dyn.collectImports` into a helper that takes any root). The helper MUST preserve the existing `if (el.hasAttribute('live')) DynLive.declare(alias)` branch so live aliases declared inside component files participate in `DynLive` exactly like page-level imports.

### `src/DynValidator.ts`

- No changes — `<dyn>` with no `dyn=` attribute already takes the "bare attribute" path (scope container). With a `dyn=` attribute, existing index-expression logic applies.

### `src/types.ts`

- Optional: add a `componentScopes` field if components need a different scoping policy. v1: not needed — plates inside the component handle scoping themselves.

### `README.md`

- New section "Component Files" between "Plates" and "Filters".
- Update "Quick Reference" with the `<dyn src="...">` form.

Estimated diff: ~80–120 lines across `Dyn.ts`, `DynOrchestrator.ts`, and the README, plus a refactor of `collectImports` to take a root parameter.

---

## Open Questions

1. **Attribute name.** `src=` (HTML-idiomatic, matches `<script src>`, `<img src>`), `href=` (matches `<a href>`, `<link href>`), or `use=` (verb-y, less precedent). Recommend `src=`.
2. **What if `src=` and `plate=` are both present on the same `<dyn>`?** Either disallow (validation error) or define priority (component wins, plate ignored). Recommend: validation error with a clear message.
3. **Should `<dyn>` work with the bare-attribute scope container pattern?** Probably yes — `<dyn record="..." shape="...">…</dyn>` reads naturally as "this region is bound to a record" without needing a wrapper `<div>`. No extra work required if the discovery check is the only change.
4. **Telemetry — do components count as a different stream type from plates?** `DynStreamTypes.PLATE` works for v1. A `COMPONENT` type can be added later if useful for error messages.
5. **Self-referential / circular components.** `A.html` references `B.html` which references `A.html`. The current scanner would recurse infinitely. Need a per-scan "in-flight URL" guard, like the import cycle detector in module bundlers.
6. **Live alias scope: global by name vs per-component.** A `live` alias declared inside a component file is registered in the module-global `DynLive` registry by alias name. Two `<dyn src="A.html">` references therefore share state. This is usually what you want for "live blog posts everywhere on the site" — but is occasionally surprising for "this component instance should have its own counter." If demand emerges, an opt-in `live="local"` mode could give each component instance its own alias suffix, but defer the decision until there's a real use case.

---

## Migration

None required. Existing pages continue to work unchanged. The element form is additive.

---

## Future Work (Out of Scope Here)

- **Component props.** A typed mechanism for passing values down into a component without relying on ambient `record` inheritance. Possible shape: `<dyn src="..." :title="..." :limit="5">`. Big design space; deferred.
- **Slots / children.** Letting a component declare placeholder regions filled by the caller's children. Maps naturally onto the existing sub-dyn mechanism but needs a syntax decision.
- **SSR / pre-render.** Resolving `<dyn src="...">` at build time so the served HTML already contains the expanded markup. Separate effort.
