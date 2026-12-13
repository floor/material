# Material property measurements

Run `bun run conformance --list` to list the 38 fixtures. Each fixture returns JSON with measured values from a headless browser. Use an exact-head `dist/` artifact or build the checkout for package measurements. The harness can also bundle the local source and includes `source: "src"` in those results.

## Browser measurements

```sh
bun install --frozen-lockfile
bunx playwright install chromium webkit
bun run conformance tabs
bun run conformance radio --webkit --case=unselected/focus
mkdir -p analysis
bun run conformance all > analysis/conformance-chromium.jsonl
```

Chromium is the default. Add `--webkit` for a WebKit run. `--case` selects case IDs containing the supplied text. Some fixtures also run a separate behavior probe. `all` runs the fixtures sequentially in one engine and writes a JSON object per component, one per line. The command fails if a fixture fails.

The tooltip has a `--behavior` probe, progress has `--waves`, and the loading indicator has `--frames`. Use `--reduced-motion` with `loading-indicator --frames` to sample the reduced-motion envelope. `--viewport-width=<px>` and `--reduced-motion` also work with the shared field fixture.

## Shared state driver

A case that supplies `stateProbe` names the input target independently of the measured parts. Set `state` to `rest`, `hover`, `focus-visible`, `pressed`, `dragged`, or `disabled`. `focus` is also accepted for existing fixtures. Use a selector relative to the mount, `document: true` for a portal, or `>>>` to name a part inside an open shadow root.

```ts
state: "pressed",
stateProbe: {
  target: { selector: ".control" },
  marker: { selector: ".control .press-wave" },
  selection: "selected",
  layer: { part: "wave" },
  elevation: "container",
},
```

The fixture mounts disabled or selected controls through the component's own options. The driver checks native disabled or selected state and the matching ARIA attributes. Use `marker` for a component-specific interaction and `selectionMarker` for a component-specific selection. Selection can be verified alongside any interaction. Drag needs a marker and `drag: { x, y }` to move the held pointer by the given CSS pixel offset. Cases should only request supported states.

The driver verifies the state around the settled read, and releases a held pointer even when verification fails. `layer.part` can name an element, a pseudo-element, or a pressed ripple. The reading gives its colour and effective opacity, which multiplies the paint alpha by the part's computed opacity. `elevation` names the part whose shadow is decoded to `Level0` through `Level5`. A shadow without a recognised level returns `null` and keeps the raw value. A case may omit either paint probe.

Run `bun run scripts/conformance/check-state-driver.ts` for the shared driver check in Chromium and WebKit.

## Compose tokens

Use the public AndroidX pin [`08ec699d5ada44a374a61c892f3701e941916a0f`](https://github.com/androidx/androidx/tree/08ec699d5ada44a374a61c892f3701e941916a0f/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens), whose `ShapeTokens.kt` is stamped `41.1.19`.

```sh
androidx_tokens=compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens
androidx_pin=08ec699d5ada44a374a61c892f3701e941916a0f
androidx_checkout=analysis/conformance-androidx
git clone --filter=blob:none --no-checkout --depth=1 --branch androidx-main \
  https://github.com/androidx/androidx.git "$androidx_checkout"
git -C "$androidx_checkout" sparse-checkout set "$androidx_tokens"
git -C "$androidx_checkout" fetch --depth=1 origin "$androidx_pin"
git -C "$androidx_checkout" checkout --detach FETCH_HEAD
export COMPOSE_TOKENS_DIR="$androidx_checkout/$androidx_tokens"
bun run conformance tokens slider --json
bun run conformance tokens --only=LinearProgressIndicatorTokens,CircularProgressIndicatorTokens --json
```

An existing copy of the pinned Kotlin directory works as `COMPOSE_TOKENS_DIR`. The extractor returns the raw token, resolved value and source line. Use `--files` to find matching token files or `--only` when the AndroidX component name differs. Keep measurement output, upstream checkouts, and the audit tables outside tracked files.

The [public conformance matrix](../../conformance/README.md) reuses selected fixture cases in Chromium and WebKit. Generate it with `bun run conformance --matrix`.

## Generated M3 token bindings

Add a default export of type `ComponentTables` to
`scripts/conformance/token-tables/<componentId>.ts`. The table's `parts`
maps token parts to the names in `Case.parts`. A key can qualify a part by
group and state, for example `trailing-button.icon` or
`trailing-button.pressed.state-layer`. Held-press paint requires a
pressed-specific key that names the fixture's live ripple part.

Each `cases` entry contains a `match` and an exact `fixtureCase` ID.
Match dimensions are `group`, `variant`, `size`, `state`, `toggle`,
`orientation`, `partGroup`, `scope` and `emphasis`.
Sizes use `xs/s/m/l/xl` and keyboard focus uses `focus-visible`. Omit
`state` for rest and `toggle` for an ordinary case. Use `selected` or
`unselected` when the fixture mounts a toggle. A unique most-specific
case must match. The generator reports missing and ambiguous cases and
parts for manual review, and lists non-measurable tokens separately.
Rail tokens use `collapsed` or `expanded` as the variant, `item` or
`menu` as the group, and `active` and `inactive` as aliases for the
selected and unselected toggles. Orientation and scope require exact
case matches. For example, an expanded modal rail uses
`{ variant: "expanded", scope: "modal" }`. Qualify parts in group,
orientation, scope, state order, as in `item.horizontal.full-width.leading-space`.
Branded lowered FAB tokens use `{ variant: "branded", emphasis: "lowered" }`.
Use `branded.lowered.container` to qualify the part by variant and emphasis.
The `tonal primary`, `tonal secondary` and `tonal tertiary` FAB sets
use their corresponding colour-container variants. Tabs require explicit
`primary` and `secondary` cases for their navigation sets.
App Bar tables use the `on-scroll` scope for scrolled cases. Subtitle
tokens and container heights with subtitles use the `with-subtitle`
scope. Flexible variants require their own case.
Bottom and side sheet names share the `md.comp.sheet` namespace. Their
family segment selects the catalogue family, and docked cases use the
ordinary table entries. Detached tokens require a `detached` scope.
Sheet tokens that specify a standard or modal variant require that variant
in the case.
Navigation bar, drawer and tab tokens use the same selected and unselected
aliases as the rail. Use `partGroup` to distinguish active-indicator and
badge cases within an item. Tooltip variants are `plain` and `rich`,
and menus and toolbars can use `vibrant`. Toolbar layout is a `floating`
or `docked` scope, with `group: "fab"` for its FAB subpart.
Gap probes use explicit reference parts. Map `trigger` for tooltip gap
rows and `external-edge` for toolbar external spacing. Bind tint and
state-layer paints to their own parts.
Use the optional `approved` map from a full M3 token ID to an existing public
row ID for a reviewed legacy alias. The matrix also recognizes explicit M3
IDs in existing spec entries and equivalent Compose case/probe bindings.

The generator reads the checksum-pinned M3 catalogues listed in
`conformance/reference-pins.json`. The curated Button-family spine takes
precedence when the same component and token appear in both files.
`bun scripts/conformance/token-generator.ts --list` lists the generator IDs.
The loader maps export page names to matrix IDs. The text-field page's
select tokens use the `select` ID, and bottom app bar tokens on the
toolbar page use `bottom-app-bar`. `scroll-field` is available for inventory.
The system-value pin resolves referenced opacities, focus dimensions,
type properties and measurements from the default entries of the same
M3 snapshot. Unresolved reference values stay in the manual list.

`generateComponentRows(componentId, tables?)` returns the proposed rows
and both review lists. Get the same report as JSON with
`bun scripts/conformance/token-generator.ts <component> --json`.
The matrix appends candidates with stable M3 token
IDs and pinned references while preserving approved bindings. The
disposable Chromium preview uses the same matrix reader and fixture cases:

```sh
proof=$(mktemp -d "$TMPDIR/m3-token-proof.XXXXXX")
bun run conformance --matrix --components=split-button \
  --preview="$proof/split-button.json" --chromium
```

Run browser commands inside the team's browser lock. Preview files carry
their actual engine roster. The regular matrix writer and verifier retain
their configured engine roster.

## Probe snapshots

Build the fixture package and supply the separate probe stylesheet directory. Run this command
under the shared browser lock on the server:

```sh
bun run scripts/conformance/dump-probe-snapshots.ts \
  --styles-dir="$probe_styles" --out="$snapshot_dir" --components=button,select
```

A full probe build supplies both the package entries and stylesheets. A stylesheet-only probe
uses the checkout's built package entries. Omitting `--components` selects all fixture pages. Use `--case` or `--cases` for a bounded
receipt. `--control` labels a normal-theme replay so the binder can distinguish it from a probe.
Use `--colour-probe` for the runtime colour palette and `--shape-probe` for corner roles. The
receipt includes the exact active role maps and their digests. The elevation map describes stock
shadows. State-layer opacity and typography literals stay on the grammar path.

Use `--plan` to enumerate the declared case IDs and states without opening a browser. Save the
result and pass it to the capture with `--expect-plan=<path>` to check the complete roster. The
capture excludes auxiliary measurements used only by fixture behaviour assertions.

Each Chromium page produces one JSON file with a stylesheet hash roster and a `cases` array.
An exit after a partial capture writes `<component>.partial.json` and leaves any complete snapshot
at its original path. Case context includes the fixture config, scheme, density, zoom and keyboard
inputs. The harness captures inside the held state, and records the explicit driver or fixture
witness when available. Legacy cases without a witness remain `unverified`.

Each case contains document elements, portalled elements and author open shadow trees. Node IDs are
case-local DOM paths. Computed keys are CSS property names. Chromium's matched author selectors are
kept separate from named fixture parts. The same record includes generated or requested
pseudo-elements, box and paint evidence, painted direct text, and explicit SVG current-colour
evidence. The snapshot does not assign tokens or write published matrix records.

### Measure probe bindings on the stock theme

Run the measurement stage after the binder writes its sweep reports. Pass more
than one `--reports` directory to include scoped replays. A later report supplies
the binding address when both reports identify the same token.

```sh
bun scripts/conformance/measure-probe-bindings.ts --reports "$sweep_reports" --out "$evidence"
```

The runner remounts each addressed case with the stock build in Chromium and
WebKit. It checks the captured DOM path and interaction before reading the CSS
property, including pseudo-elements and SVG paint. It uses the matrix recorder
to compare those readings with the pinned resolver value. Missing reads are
listed in the summary and stay out of the preview.

The evidence directory contains the normal matrix rows, the row-to-token
crosswalk and the proposed binding registry. The normal matrix runner reads
landed entries in `conformance/probe-measurement-bindings.json` on future runs.

### Scoped literal receipts

Run the literal reader on archived stock captures and the Sass sidecar from the
same build. The command writes the report to stdout.

```sh
bun run scripts/conformance/read-probe-literals.ts --components=tabs \
  --targets=/absolute/path/targets.json --captures=/absolute/path/stock \
  --sidecar=/absolute/path/sidecar.json > /absolute/path/tabs-receipts.json
```

The `targets.json` manifest lists explicitly selected coordinates by fixture page.
For example, the outline width and case ID below refer to the primary Tabs focus
fixture. `sheet` defaults to `styles.css`.

```json
{
  "schema": 1,
  "components": {
    "tabs": {
      "rows": [{
        "token": "md.comp.primary-navigation-tab.focus.indicator.thickness",
        "cataloguePage": "tabs",
        "coordinates": [{
          "case": "primary-stacked/light/ltr/unselected/focus/0",
          "fixturePart": "focusVisible",
          "grammarPart": "container",
          "property": "outline-width",
          "state": "focus-visible"
        }]
      }]
    }
  }
}
```

A row can have multiple coordinates, for example four corner radii. Every
coordinate must read before the row reports `read`. Give a row a `reason` in
place of `coordinates` to leave it in review, such as a typography or motion
measurement awaiting a fixture. The command uses the resolver's issue link for
`not-implemented` variants. It reports review and fixture gaps alongside reads,
with the digest of each capture, target manifest and Sass sidecar. Keep the
source captures with the report for independent verification.
