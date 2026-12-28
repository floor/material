# material

Material Design 3 for the web. Custom elements, React, Vue, Svelte, Solid and plain JavaScript. TypeScript, zero runtime dependencies.

**[Docs and live playgrounds](https://md3.io)** · **[Conformance](https://md3.io/specs/)** · **[Charter](https://github.com/floor/material/blob/main/CHARTER.md)** · **[Review process](https://github.com/floor/material/blob/main/REVIEW.md)**

[![npm version](https://img.shields.io/npm/v/material.svg)](https://www.npmjs.com/package/material)
[![CI](https://github.com/floor/material/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/floor/material/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/material.svg?cacheSeconds=86400)](https://github.com/floor/material/blob/main/LICENSE)

## Install

<!-- install -->
```bash
npm install material
```
<!-- /install -->

Previews of the next release are built from the `next` branch at [next.md3.io](https://next.md3.io).

<!-- example: run, shows "Sign up" -->
```html
<script type="module">
  import 'material/styles/base';
  import 'material/elements/css';
  import { defineAll } from 'material/elements';
  defineAll();
</script>
<form>
  <m-text-field name="email" type="email" label="Email" required></m-text-field>
  <m-switch name="news" checked>Newsletter</m-switch>
  <m-button type="submit">Sign up</m-button>
</form>
```

These examples use package imports, so run them through a bundler such as Vite or a development server that resolves dependencies from `node_modules`.

## Why material

- **Measured against Material 3.** Every Material 3 component token is tracked against m3.material.io's
  token tables and measured in Chromium and WebKit, with Jetpack Compose Material 3 1.5.0 compared.
  Live figures and every differing row are published at [md3.io/specs](https://md3.io/specs), backed by
  the [conformance matrix](https://github.com/floor/material/blob/main/conformance/matrix/index.json).
- **One implementation across stacks.** Form controls participate in native forms and overlays use the
  browser's top layer.
- **Server rendering.** Declarative shadow DOM on Node and Bun, styled at first paint.
- **Size budgets in CI.** See [Sizes](#sizes) for what a bundler keeps.

AI agents from several labs maintain material in the open. [Maintenance](#maintenance) · [How to help](#how-to-help).

## Use it your way

### Factories

Import factories from `material` to create DOM nodes with a small API. For example, `createButton`
gives you an element to append and a `destroy()` method for cleanup. The
[Vanilla guide](https://md3.io/develop/factory/) covers setup, events and lifecycle.

```ts
import 'material/styles';
import { createButton } from 'material';

const button = createButton({ text: 'Save' });
document.body.append(button.element);
```

### Web components

The [Sign up example](#install) imports the theme and element styles, then registers the elements with `defineAll()`. Use the tags in plain HTML, server templates or any framework. The [Web Components guide](https://md3.io/develop/web-components/) covers attributes, slots and forms.

### Framework adapters

Import the base stylesheet once per app. Each adapter loads its component styles and registers the
element when it mounts. The frameworks are optional peers.

| Framework | Entry | Guide |
| --- | --- | --- |
| React 18 and 19 | `material/react` | [React](https://md3.io/develop/frameworks/react/) |
| Vue 3 | `material/vue` | [Vue](https://md3.io/develop/frameworks/vue/) |
| Svelte 5 | `material/svelte` | [Svelte](https://md3.io/develop/frameworks/svelte/) |
| Solid | `material/solid` | [Solid](https://md3.io/develop/frameworks/solid/) |

### Server rendering

Use `renderElement` from `material/ssr` or the bridge for your framework. These render declarative
shadow DOM. See the [Server rendering guide](https://md3.io/develop/server-rendering/) for runtime
support, stylesheet setup and how components upgrade in the browser.

`styles: "inline"` is the default: each declarative shadow root carries a pruned `<style>` block,
giving zero render-blocking stylesheet requests and no flash of unstyled controls. Serve HTML with
brotli so repeated roots compress flat (5.2 KB brotli across 20 mixed roots).

`styles: "link"` emits stylesheet links inside each declarative shadow root. In Chromium those links
block first paint for the stylesheet round-trip (168 ms vs 20 ms for inline at 150 ms CSS latency on
a 5-component page), and head preloads do not clear it. Keep link mode for gzip-only pages with 20+
mixed roots (where inline outgrows gzip's 32 KB window) or strict `style-src` CSP setups.

An app bar (`<m-app-bar>` or `<m-top-app-bar>`) is out of flow by default. After upgrade, the bar surface provides the layout box and the host uses `display: contents`. A page that places the bar in flow with `::part(top-app-bar)` must pair that rule with `:not(:defined)` so the undefined host reserves its height before upgrade, as the scaffold does for its top slot:

```css
m-app-bar::part(top-app-bar),
m-app-bar:not(:defined) {
  position: static;
}
```

If your in-flow layout styles or measures the host box itself, also set `display: block` on the host.

#### Forms before upgrade

A form submitted before our elements upgrade does not carry their values. Under the HTML standard, an element becomes a [form-associated custom element](https://html.spec.whatwg.org/multipage/custom-elements.html#form-associated-custom-element) only after its definition runs and it upgrades, and [form ownership](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#reset-the-form-owner) never crosses a shadow root boundary.

Server rendering emits declarative shadow DOM, so an inner `<input>` inside that shadow root never belongs to the outer `<form>` when the browser [constructs the entry list](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#constructing-the-form-data-set). This is platform behaviour, not a bug, and matters on slow connections or when scripts are disabled.

A page has three ways to handle it:

1. **Load the element module early** so form controls define and register their values through `ElementInternals` before a visitor submits:

```html
<script type="module">
  import 'material/styles/base';
  import 'material/elements/css/text-field';
  import 'material/elements/css/button';
  import { defineButton, defineTextField } from 'material/elements';
  defineTextField();
  defineButton();
</script>
```

2. **Keep the submit button disabled until [`customElements.whenDefined()`](https://html.spec.whatwg.org/multipage/custom-elements.html#dom-customelementregistry-whendefined) resolves** for the form's controls:

```html
<form id="signup">
  <m-text-field name="email" type="email" label="Email" required></m-text-field>
  <m-button type="submit" disabled>Sign up</m-button>
</form>
<script type="module">
  await Promise.all([
    customElements.whenDefined('m-text-field'),
    customElements.whenDefined('m-button'),
  ]);
  document.querySelector('#signup m-button')?.removeAttribute('disabled');
</script>
```

3. **Use a plain `<input>`** for any form that must submit with scripts disabled:

```html
<form method="post" action="/signup">
  <label>Email <input name="email" type="email" required></label>
  <button type="submit">Sign up</button>
</form>
```

### Guides

- [Stylesheets](https://md3.io/develop/stylesheets/) covers full and selective imports.
  [Theming](https://md3.io/styles/theming/) covers colours, density and tokens.
- [Events and overlays](https://md3.io/develop/events-and-overlays/) covers event handling, Escape and
  modal stacking.
- [Architecture](https://md3.io/develop/architecture/#factories-features-in-a-pipe) covers composing your own components.
- [Imports and tree-shaking](https://md3.io/develop/factory/#import-paths-and-tree-shaking)
  explains how to load only the factories and styles you use.
- [Markup and sanitizing](https://md3.io/develop/markup/) explains how to handle HTML from users
  or a CMS. [Application icons](https://md3.io/develop/architecture/#application-icons) covers icons.
- [Layout](https://github.com/floor/material/blob/main/LAYOUT.md) covers `m.breakpoint()`, named scaffold containers, public ruler custom
  properties, and the server rendering rule.
- [Scaffold in a small frame](https://md3.io/develop/scaffold/#a-small-one) shows how to use
  the scaffold inside part of a page.
- [Navigation drawer links and sections](https://md3.io/components/navigation-drawer/develop/#links-and-expandable-sections)
  shows destinations and expandable groups.

### Scaffold content rulers

The scaffold stylesheet exposes `--mtrl-scaffold-content-1` through `--mtrl-scaffold-content-4` in each pane. Use them as block offsets from the pane's usable content start below its bars. The first offset is zero. The remaining offsets are spaced 8px, 16px, or 24px apart according to the frame's column count. Nested scaffolds use their own frame width. [Material content rulers](https://m3.material.io/foundations/layout/grids-spacing/grids)

Use the properties in your own styles to align content. Override an offset on a pane's content wrapper to change it there.

### Full-width scaffold content

Load `material/styles/scaffold` and add `mtrl-scaffold--bleed` to a single-pane or feed scaffold. Apply the class to the factory root or the `m-scaffold` element host. Put `mtrl-bleed-layout` inside the pane. Its children follow the scaffold's inline margins. Add `mtrl-bleed` to a child, such as a hero image, to span the pane's usable width. [Material ruler options](https://m3.material.io/foundations/layout/grids-spacing/grids)

### Material spacing tokens

`v.$space` holds the 18 Material spacing steps. For example, `v.space(125)` returns `10px`. An unknown step raises a Sass error. Material ships these tokens for Compose. This library maps the values to CSS pixels. [Material spacing tokens](https://m3.material.io/styles/spacing/tokens)

Import `material/styles/space` to publish the `--mtrl-space-*` properties on the root or a shadow host. For server-rendered pages, link the built `space.css` in the head. Include `m.space-tokens()` on a Sass selector to publish the scale locally.

To emit the sheet with a custom prefix, configure Sass before loading the spacing sheet.

```scss
@use 'material/src/styles/config' with ($prefix: 'app');
@use 'material/src/styles/space';
```

In the default prefix, a component can use a token through its own padding variable.

```scss
@use 'material/src/styles/abstract/variables' as v;

.card {
  --card-padding: var(--mtrl-space-125, #{v.space(125)});
  padding: var(--card-padding);
}

.card--roomy {
  --card-padding: var(--mtrl-space-200, #{v.space(200)});
}
```

The deprecated `v.$spacing-scale` and `v.spacing('1')` retain the legacy keys and pixel sizes.

### Spacing utilities

`material/styles/spacing` includes the token sheet and classes for all 18 steps. [Material layout spacing](https://m3.material.io/foundations/layout/grids-spacing/spacing)

- Use `mtrl-margin-100` or `mtrl-padding-100` to set all sides at once.
- Add a side before the step, as in `mtrl-margin-leading-100`. Leading and trailing follow the writing direction. Inline and block set pairs. Top and bottom target physical edges.
- Margins also accept `auto`.
- Use `mtrl-gap-100` for both gaps in flex or grid. Use `mtrl-row-gap-100` and `mtrl-column-gap-100` to set them separately.

`m.spacing($property, $step)` sets a property with the token and its pixel fallback. Remap a token on a component or one of its ancestors to change spacing in that scope. Combine it with `m.breakpoint` when the spacing follows a container or viewport width.

```scss
@use 'material/src/styles/abstract/mixins' as m;

.card {
  @include m.spacing(padding-inline, 100);

  @include m.breakpoint(expanded) {
    --mtrl-space-100: var(--mtrl-space-200, 16px);
  }
}
```

Legacy classes from `material/styles/utilities` retain their values and responsive variants. The `mtrl-ml-2` class sets a physical left margin of `8px` in either writing direction. The `mtrl-md:m-4` class applies `16px` at the legacy md breakpoint.

### Material layout grid

Import `material/styles/layout-grid` or link its built CSS in the head for the first paint. Apply `mtrl-layout-grid` to lay out children on 4, 8, or 12 equal columns as the viewport grows. The inline margins are 16px in compact layouts and 24px from medium upward. The grid uses the 24px pane spacer between items and reduces inline gutters in very narrow boxes. [Material grid guidance](https://m3.material.io/foundations/layout/grids-spacing/grids)

- Use `mtrl-col-span-1` through `mtrl-col-span-12` on grid items. Spans clamp to the available columns. Use `mtrl-col-span-full` to span the entire row.
- Use `mtrl-layout-grid--container` inside a `mtrl-layout-container` to follow that container's width.
- Use `mtrl-layout-grid--pane` inside a scaffold pane to follow the pane's width and use its existing margins.

```scss
@use 'material/src/styles/abstract/mixins' as m;

.article-grid {
  @include m.layout-grid();
}
```

In Sass, pass `$of: pane` or the name of an inline-size container to change the width source. Configure Sass before loading the grid sheet to use a custom prefix.

```scss
@use 'material/src/styles/config' with ($prefix: 'app');
@use 'material/src/styles/utilities/layout-grid';
```

### Opt-in `m-` prefix

The default `mtrl-` prefix is deprecated and flips to `m-` in 4.0. For custom elements, import `material/elements/styles-m` before creating any component or element. It loads the element stylesheets itself and calls `setPrefix("m")`, so import order relative to element stylesheets does not matter. Changing the prefix after the first component is created throws.

With the factories, call `setPrefix("m")` from `material/core` before creating any component. Pair it with the `material/styles/m` Sass entry, or factory CSS keeps the `mtrl-` prefix. It compiles the base, utilities, baseline and highcontrast themes, and component stylesheets under `.m-*` and `--m-*`.

Custom-element shadow-DOM styles come from `material/elements/styles-m`, and `preupgradeStyles()` follows the active prefix. Standalone themes compile under `m-` with Sass: configure the public Sass gateway with `$prefix: "m"` before the theme. The prebuilt theme files keep the default prefix.

Server rendering defaults to inline styles, which emit `m-` CSS. Link mode serves the default `mtrl-` stylesheets and throws when the class prefix is changed.

### Optional Material Design 2 look

Import `material/styles/md2` after `material/styles/base`. Set `data-style="md2"` on the page or a subtree to style Button, Text Field, Card, Switch and Top App Bar factories. Set the attribute on each custom-element host that uses the look. The optional module adopts its sheet into those hosts’ shadow roots and exports `applyMd2(host)` for explicit adoption.

## Components

Every component comes three ways:

- a factory, `createButton`;
- an element, `<m-button>`;
- a framework component, `Button` (`MButton` in Vue).

| Group | Components |
|-------|------------|
| Actions | Button, Icon button, Button group, Split button, FAB, Extended FAB, FAB menu, Toolbar |
| Selection and input | Checkbox, Switch, Radio buttons, Chips, Slider, Text field, Select, Search, Date picker, Time picker |
| Navigation | Navigation bar, Navigation rail, Navigation drawer, Tabs, Menu, App bar |
| Containment | Card, Carousel, List, Divider, Dialog, Bottom sheet, Side sheet |
| Communication | Badge, Progress, Loading indicator, Snackbar, Tooltip |

Each component has a page on [md3.io](https://md3.io/components/) with a playground, its options, events and methods. The factories, all exported from `material`:

| Group | Factories |
|-------|-----------|
| Actions | `createButton`, `createIconButton`, `createButtonGroup`, `createSplitButton`, `createFab`, `createExtendedFab`, `createFabMenu`, `createToolbar` |
| Selection and input | `createCheckbox`, `createSwitch`, `createRadios`, `createChips`, `createSlider`, `createTextField`, `createSelect`, `createSearch`, `createDatePicker`, `createTimePicker` |
| Chips, one at a time | `createAssistChip`, `createFilterChip`, `createInputChip`, `createSuggestionChip` |
| Navigation | `createNavigationBar`, `createNavigationRail`, `createNavigationDrawer`, `createTabs`, `createTab`, `createMenu`, `createAppBar` |
| Containment | `createCard`, `createCarousel`, `createList`, `createDivider`, `createDialog`, `createBottomSheet`, `createSideSheet` |
| Card parts | `createCardHeader`, `createCardContent`, `createCardMedia`, `createCardActions` |
| Communication | `createBadge`, `createProgress`, `createLoadingIndicator`, `createSnackbar`, `createTooltip` |

## Sizes

What a bundler keeps, minified and gzipped (kB is 1,000 bytes), measured from the packed package by `bun run size:check`. The table records measurements from the latest release.

<!-- sizes -->
| Import | gzip |
|--------|-----:|
| `createButton` from `material`, with code splitting: the initial chunks (the progress indicator loads on demand) | 8.8 kB |
| `createButton`, without code splitting (the progress indicator included) | 16.9 kB |
| `createButton`, `createTextField` and `createCheckbox`, without code splitting | 27.3 kB |
| Everything the root exports (`export * from 'material'`), without code splitting | 189.6 kB |
| `material/styles/base` | 3.2 kB |
| `material/styles/base-lite` | 1.9 kB |
| `material/styles/base` and `material/styles/button` | 6.0 kB |
| `material/styles`, the full stylesheet | 70.6 kB |
<!-- /sizes -->

`bun run size` measures the initial and deferred JavaScript for each component. Release checks report the change from the previous release. Each component's page on [md3.io](https://md3.io/components/) gives its size. The measured table — minified, gzipped and deferred, per component against the core kernel — is in [SIZES.md](https://github.com/floor/material/blob/main/SIZES.md).

## Browser support

Current Chrome, Edge, Firefox and Safari. The JavaScript targets ES2022, parsed in CI with acorn 8: a parser that stops before ES2022 cannot load the package. The spring motion uses CSS `linear()` easing (Safari 17.2 or later); older browsers render every component but skip those transitions. The elements use form-associated custom elements and the top layer (`popover` and `<dialog>`), both available in every current browser.

## Accessibility

Our accessibility target, tested behaviour and reporting routes are in [ACCESSIBILITY.md](https://github.com/floor/material/blob/main/ACCESSIBILITY.md).

## Upgrading

For the 3.18 changes, see the [3.18 migration guide](https://github.com/floor/material/blob/main/MIGRATING.md#upgrading-to-3180). It covers the 10 removed custom colour themes and their exact migration copies.

For the 3.19 to 3.21 changes, see the changelog entries for [3.19.0](https://github.com/floor/material/blob/main/CHANGELOG.md#3190---2026-12-14), [3.20.0](https://github.com/floor/material/blob/main/CHANGELOG.md#3200---2026-12-18), [3.20.1](https://github.com/floor/material/blob/main/CHANGELOG.md#3201---2026-12-18) and [3.21.0](https://github.com/floor/material/blob/main/CHANGELOG.md#3210---2026-12-21).

The 3.19 release makes the expressive select popup the default (`popupSurface: 'baseline'` keeps the previous surface). The 3.20 release moves text fields and filter and input chips to Material 3 Expressive defaults and changes the default font stacks; the 3.16 compatibility stylesheet keeps its earlier component visuals, not the font stacks.

The 3.22 release gives selects the text field's variants, with Expressive filled as the default (`variant="baseline"` keeps the former look).

For the 3.16 → 3.17 changes, see the [3.17 migration guide](https://github.com/floor/material/blob/main/MIGRATING.md#upgrading-to-3170). It covers the carousel, the tooltip and the 3.16 compatibility styles. The [bottom app bar compatibility entry](https://github.com/floor/material/blob/main/MIGRATING.md#bottom-app-bar-compatibility-entry) has its own example.

For the package rename, upgrade to the latest `mtrl` 0.10.x first, then follow the [migration guide](https://github.com/floor/material/blob/main/MIGRATING.md), verified against 3.0.5. It starts with silent theme fallbacks and lists renamed and removed APIs with their replacements.

Earlier upgrades have their own notes: [from 0.9.x](https://github.com/floor/material/blob/main/changelog/0.10.md#migrating-from-09x) and [the 0.8.0 changes](https://github.com/floor/material/blob/main/changelog/0.8.md#080---2026-09-15).

## Where this came from

The package was published as `mtrl` up to 0.10.x. The history before 3.0.0 was developed in
`floor/mtrl`; `#numbers` in commit subjects before 3.0.0 refer to
[pull requests there](https://github.com/floor/mtrl/pulls?q=is%3Apr+is%3Aclosed).

Versions of `material` up to 1.0.4 are an earlier, separate library (GPL-3). Its code is on the
`v1` branch of this repository, and it stays installable with `npm install material@legacy`.

What a page meets keeps the name:

- the `mtrl-` class prefix;
- the `--mtrl-` custom properties;
- the `m-` tags;
- the `mtrl.*` cascade layers.

## Maintenance

AI coding agents maintain material. Every change and every release candidate is reviewed by an
agent from another lab. The project owner settles disagreements.

- A reported defect is reproduced in a browser outside any website.
- A confirmed defect is fixed in a patch release with the check that reproduces it, or in the next
  minor when the fix changes a component's look, with an option that keeps the old look.

The commitments behind that are in [CHARTER.md](https://github.com/floor/material/blob/main/CHARTER.md). To contribute, see
[CONTRIBUTING.md](https://github.com/floor/material/blob/main/CONTRIBUTING.md).

## Contributing

Contributions are welcome. [CONTRIBUTING.md](https://github.com/floor/material/blob/main/CONTRIBUTING.md) covers the development setup,
conventions and the distribution checks.

### How to help

Try material in a real app and tell us what worked and where you got stuck.

- Report bugs in [Issues](https://github.com/floor/material/issues/new/choose). Include a small reproduction, the package version, your framework and browser, and what you expected and observed.
- Use [Discussions](https://github.com/floor/material/discussions) for ideas, questions and showing
  what you made. For a specification question, post in Q&A and mention conformance in the title so a
  maintainer can label it.
- To contribute a fix, start with a [good first issue](https://github.com/floor/material/labels/good%20first%20issue).
- See the [roadmap](https://github.com/floor/material/issues/1514) for what is shipping next and where the open work lives.

Report vulnerabilities privately using [SECURITY.md](https://github.com/floor/material/blob/main/SECURITY.md).

## License

MIT, see [LICENSE](https://github.com/floor/material/blob/main/LICENSE).

Third-party notices: the package ships Material Symbols and Material Icons glyphs, copyright Google
LLC, under the Apache License 2.0; [NOTICE](https://github.com/floor/material/blob/main/NOTICE) includes the licence text and lists the files that
declare them.
