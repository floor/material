// test/scripts/reference-resolver.test.ts
//
// Pinned values for the one reference resolver (conformance mechanism v2, section 1).
// Each value here was settled by hand during the 2026-12-07 hand checks; the
// snapshot-drift gate fails when the M3 snapshot moves without a re-read.
import { describe, expect, test } from "bun:test";
import pins from "../../conformance/reference-pins.json";
import compose from "../../conformance/compose-tokens-1.5.0.json";
import {
  catalogueEntry, composeTypescaleValue, librarySetFor, m3Snapshot,
  resolveCatalogue, resolveReference, resolveToken, supersededBy,
} from "../../scripts/conformance/reference-resolver";

describe("the reference resolver keeps M3 first and labels Compose falls back", () => {
  test("an M3 colour resolves from the dated snapshot", () => {
    const token = "md.comp.nav-rail.item.inactive.hovered.state-layer.color";
    const resolved = resolveToken(token);
    expect(resolved.value).toBe("OnSecondaryContainer");
    expect(resolved.reference).toBe("md.sys.color.on-secondary-container");
    expect(resolved.role).toBe("on-secondary-container");
    expect(resolved.source.kind).toBe("m3");
    expect(resolved.set).toBe("md.comp.nav-rail");
    expect(resolved.state).toBe("not-yet-measured");
    expect(resolveToken(token, { measured: new Set([token]) }).state).toBe("measured");
  });

  test("the expressive rail's inactive foreground is on-surface-variant", () => {
    expect(resolveToken("md.comp.nav-rail.item.inactive.icon.color").value).toBe("OnSurfaceVariant");
  });

  test("a pinned M3 value wins over Compose, including an explicit zero", () => {
    const small = resolveToken("md.comp.badge.large.label-text.tracking");
    expect(small.value).toBe("0.1pt");
    expect(small.source.kind).toBe("m3");
    expect(small.role).toBe("label-small");
    expect(small.property).toBe("tracking");
    const large = resolveToken("md.comp.suggestion-chip.label-text.tracking");
    expect(large.value).toBe("0pt");
    expect(large.source.kind).toBe("m3");
    expect(large.role).toBe("label-large");
  });

  test("a sparse M3 typescale leaf falls back to the labelled Compose pin", () => {
    const resolved = resolveReference("md.sys.typescale.headline-medium.tracking");
    expect(resolved.value).toBe("0.0sp");
    expect(resolved.source).toEqual({ kind: "compose", version: compose.compose.version, commit: compose.compose.commit });
    expect(resolveReference("md.sys.typescale.label-medium.weight.prominent")).toMatchObject({
      value: "700", role: "label-medium", property: "weight.prominent",
    });
  });

  test("the Compose weight values resolve through the typeface tokens", () => {
    expect(composeTypescaleValue("md.sys.typescale.label-medium.weight")).toBe("500");
    expect(composeTypescaleValue("md.sys.typescale.label-large.weight")).toBe("500");
  });

  test("a superseded baseline set is not applicable, with its replacement", () => {
    const baseline = resolveToken("md.comp.navigation-rail.inactive.hover.state-layer.color");
    expect(baseline.state).toBe("not-applicable");
    expect(baseline.inDenominator).toBe(false);
    expect(baseline.replacement).toBe("md.comp.nav-rail");
    expect(supersededBy("md.comp.navigation-bar.container.color")).toBe("md.comp.nav-bar");
    expect(supersededBy("md.comp.nav-rail.item.icon.size")).toBeUndefined();
  });

  test("the alias chain resolves shapes and elevations to their M3 roles", () => {
    expect(resolveToken("md.comp.badge.large.shape").value).toBe("CornerFull");
    expect(resolveToken("md.comp.app-bar.on-scroll.container.elevation").value).toBe("Level2");
    expect(resolveReference("md.sys.state.hover.state-layer-opacity")).toMatchObject({
      reference: "md.sys.state.hover.state-layer-opacity", role: "hover", property: "state-layer-opacity", value: "0.08",
    });
    expect(resolveReference("md.sys.typescale.unknown.size").value).toBeNull();
    expect(resolveReference("Font").value).toBeNull();
  });

  test("the library set map names the Expressive set for the rail and the short bar", () => {
    expect(librarySetFor("navigation-rail")).toBe("md.comp.nav-rail");
    expect(librarySetFor("navigation-bar")).toBe("md.comp.nav-bar");
    expect(librarySetFor("button")).toBeUndefined();
  });

  test("search bar and view elevation pin Level3 in both references, with no tonal or shadow flag", () => {
    for (const token of ["md.comp.search-bar.container.elevation", "md.comp.search-view.container.elevation"]) {
      expect(catalogueEntry(token)?.value).toBe("md.sys.elevation.level3");
      const resolved = resolveToken(token);
      expect(resolved.value).toBe("Level3");
      expect(resolved.source.kind).toBe("m3");
    }
    const tokens = compose.files["SearchBarTokens.kt"] as unknown as Record<string, { value?: string }>;
    const view = compose.files["SearchViewTokens.kt"] as unknown as Record<string, { value?: string }>;
    expect(tokens.ContainerElevation?.value).toBe("Level3");
    expect(view.ContainerElevation?.value).toBe("Level3");
    // SearchBarDefaults' TonalElevation/ShadowElevation are UI code, not tokens; the
    // pinned artifact carries no such symbol.
    const symbols = Object.keys(compose.files).flatMap(name =>
      (/SearchBarDefaults/.test(name) ? Object.keys((compose.files as Record<string, object>)[name]!) : []));
    expect(symbols.some(symbol => /TonalElevation|ShadowElevation/.test(symbol))).toBe(false);
  });

  test("the snapshot the resolver reads is the pinned one (snapshot-drift gate)", () => {
    const snapshot = m3Snapshot();
    expect(snapshot.file).toBe(pins.pins.m3AllComponents.file);
    expect(snapshot.sha256).toBe(pins.pins.m3AllComponents.sha256);
    expect(snapshot.carbon).toBe((pins.pins.m3AllComponents as { carbon?: string }).carbon);
    expect(snapshot.read).toBe(pins.pins.m3AllComponents.read);
    const resolved = resolveToken("md.comp.nav-rail.item.inactive.icon.color");
    expect(resolved.source.kind).toBe("m3");
    if (resolved.source.kind === "m3") {
      expect(resolved.source.snapshot).toBe(snapshot.file);
      expect(resolved.source.sha256).toBe(snapshot.sha256);
    }
  });

  test("the missing variants remain in the denominator and each shares one issue", () => {
    const rows = resolveCatalogue();
    const missing = rows.filter(row => row.state === "not-implemented");
    const counts = new Map<number | undefined, typeof missing>();
    for (const row of missing) {
      const group = counts.get(row.issue) ?? [];
      group.push(row);
      counts.set(row.issue, group);
    }
    expect(rows).toHaveLength(4883);
    expect(rows.filter(row => row.inDenominator)).toHaveLength(4570);
    expect(rows.filter(row => row.state === "not-applicable")).toHaveLength(242);
    expect(rows.filter(row => row.state === "no-value")).toHaveLength(71);
    // An unbound token whose committed M3 value is null yields no-value (outside denominator);
    // once measured (bound), it stays measured in the denominator.
    expect(resolveToken("md.comp.dialog.headline.type")).toMatchObject({
      state: "no-value", inDenominator: false, reasonCode: "no-value",
    });
    expect(resolveToken("md.comp.dialog.headline.type", { measured: new Set(["md.comp.dialog.headline.type"]) })).toMatchObject({
      state: "measured", inDenominator: true,
    });
    for (const token of [
      "md.comp.rich-tooltip.supporting-text.type",
      "md.comp.rich-tooltip.subhead.type",
      "md.comp.rich-tooltip.action.label-text.type",
    ]) {
      expect(resolveToken(token)).toMatchObject({
        state: "no-value", inDenominator: false, reasonCode: "no-value",
      });
    }
    // Non-null palette references stay in the denominator, not no-value.
    expect(resolveToken("md.comp.navigation-drawer.scrim.color")).toMatchObject({
      state: "not-yet-measured", inDenominator: true,
    });
    expect(missing).toHaveLength(424);
    expect(missing.every(row => row.inDenominator && row.reasonCode === "unimplemented-variant")).toBe(true);
    expect([...counts].map(([issue, tokens]) => [issue, tokens.length]).sort()).toEqual([
      [1125, 24], [1126, 33], [1134, 20], [1135, 21], [1136, 28],
      [1141, 13], [1142, 12], [1143, 15], [1144, 8],
      [1146, 6], [1147, 3], [1148, 7], [1150, 1],
      [1154, 65], [1155, 3], [1158, 6], [1159, 15], [1161, 1], [1162, 1], [1163, 1], [1164, 1], [1166, 5], [1167, 2], [1168, 18],
      [1236, 3], [1237, 1], [1238, 5], [1306, 34], [1312, 2], [1318, 25], [1334, 4], [1354, 2], [1378, 3], [1379, 1], [1380, 1], [1383, 2], [1393, 1], [1671, 15], [981, 16],
    ]);
    expect(resolveToken("md.comp.extended-fab.label-text")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1671, issueKey: "extended-fab/baseline", reasonCode: "unimplemented-variant",
    });
    expect(resolveToken("md.comp.extended-fab.surface.container.color")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1154, issueKey: "fab/surface", reasonCode: "unimplemented-variant",
    });
    expect(resolveToken("md.comp.extended-fab.surface.lowered.container.color")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1154, issueKey: "fab/surface", reasonCode: "unimplemented-variant",
    });
    // One issue per gap; #1238 tracks two distinct dialog gaps, each with its own key.
    for (const [issue, tokens] of counts) {
      expect(new Set(tokens.map(row => row.issueKey)).size).toBe(issue === 1238 ? 2 : 1);
    }
    const available = resolveToken("md.comp.fab.primary.container.color");
    expect(available.state).toBe("not-yet-measured");
    expect(available.issue).toBeUndefined();
  });

  test("the Card icon sizes and Carousel rest shadow stay in the denominator as API gaps", () => {
    for (const variant of ["filled", "outlined", "elevated"]) {
      expect(resolveToken(`md.comp.${variant}-card.icon.size`)).toMatchObject({
        state: "not-implemented", inDenominator: true,
        issue: 1378, issueKey: "card/owned-icon", reasonCode: "unimplemented-variant",
      });
      expect(resolveToken(`md.comp.${variant}-card.container.shadow-color`).issue).not.toBe(1378);
    }
    expect(resolveToken("md.comp.carousel-item.container.shadow-color")).toMatchObject({
      state: "not-implemented", inDenominator: true,
      issue: 1380, issueKey: "carousel/item-rest-shadow", reasonCode: "unimplemented-variant",
    });
  });

  test("a deprecated token leaves the denominator and names its replacement", () => {
    const row = resolveToken("md.comp.list.divider.color");
    expect(row.state).toBe("not-applicable");
    expect(row.inDenominator).toBe(false);
    expect(row.reasonCode).toBe("superseded");
    expect(row.replacement).toBe("md.comp.divider.color");
    expect(row.reason).toContain("https://m3.material.io/components/lists/specs");
    expect(row.reason).toContain("2026-11-19");
  });

  test("the app-bar subtitle, side-sheet detached and dialog rows share their issues", () => {
    for (const [token, issue, key] of [
      ["md.comp.app-bar.small.subtitle.font", 1236, "app-bar/subtitle"],
      ["md.comp.app-bar.medium.subtitle.font", 1236, "app-bar/subtitle"],
      ["md.comp.app-bar.large.subtitle.font", 1236, "app-bar/subtitle"],
      ["md.comp.sheet.side.detached.container.shape", 1237, "side-sheet/detached"],
      ["md.comp.dialog.with-icon.icon.color", 1238, "dialog/with-icon"],
      ["md.comp.dialog.with-icon.icon.size", 1238, "dialog/with-icon"],
      ["md.comp.full-screen-dialog.header.on-scroll.container.color", 1238, "full-screen-dialog/on-scroll"],
      ["md.comp.full-screen-dialog.header.on-scroll.container.elevation", 1238, "full-screen-dialog/on-scroll"],
      ["md.comp.full-screen-dialog.action-bar.on-scroll.container.elevation", 1238, "full-screen-dialog/on-scroll"],
      ["md.comp.date-picker.docked.menu-button.disabled.icon.color", 1312, "date-picker/disabled-menu-button-icon"],
      ["md.comp.date-picker.docked.menu-button.disabled.icon.opacity", 1312, "date-picker/disabled-menu-button-icon"],
      ["md.comp.filled-select.menu.list-item.with-trailing-icon.trailing-icon.color", 1334, "select/menu-trailing-icon"],
      ["md.comp.filled-select.menu.list-item.with-trailing-icon.trailing-icon.size", 1334, "select/menu-trailing-icon"],
      ["md.comp.outlined-select.menu.list-item.with-trailing-icon.trailing-icon.color", 1334, "select/menu-trailing-icon"],
      ["md.comp.outlined-select.menu.list-item.with-trailing-icon.trailing-icon.size", 1334, "select/menu-trailing-icon"],
    ] as const) {
      expect(resolveToken(token)).toMatchObject({
        state: "not-implemented", inDenominator: true, issue, issueKey: key, reasonCode: "unimplemented-variant",
      });
    }
  });

  test("an absent side-sheet paint remains a tracked implementation gap", () => {
    expect(resolveToken("md.comp.sheet.side.docked.divider.color")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1379,
      reason: "The docked side sheet does not paint a divider.",
    });
  });

  test("an absent switch paint remains a tracked implementation gap", () => {
    expect(resolveToken("md.comp.switch.handle.shadow-color")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1393,
      reason: "The switch handle does not paint a shadow.",
    });
  });

  test("the date-picker spec spelling typos leave the denominator and name their replacement", () => {
    for (const state of ["hover", "focus", "pressed"] as const) {
      const row = resolveToken(`md.comp.date-picker.modal.range-selection.date.in-range.${state}.state-layer.opcaity`);
      expect(row.state).toBe("not-applicable");
      expect(row.inDenominator).toBe(false);
      expect(row.reasonCode).toBe("not-applicable");
      expect(row.replacement).toBe(`md.comp.date-picker.modal.range-selection.date.in-range.${state}.state-layer.opacity`);
      expect(row.reason).toContain("https://m3.material.io/components/date-pickers/specs");
    }
  });

  test("the date-picker composite .type tokens resolve noValue outside the total", () => {
    for (const token of [
      "md.comp.date-picker.modal.header.headline.type",
      "md.comp.date-picker.docked.date.label-text.type",
      "md.comp.date-input.modal.header.supporting-text.type",
      "md.comp.date-picker.modal.range-selection.month.subhead.type",
    ] as const) {
      const row = resolveToken(token, { cataloguePage: "date-pickers" });
      expect(row.state).toBe("not-applicable");
      expect(row.inDenominator).toBe(false);
      expect(row.reasonCode).toBe("not-applicable");
      expect(row.reason).toContain("noValue");
    }
  });

  test("the accepted deviations stay in the denominator and never measure", () => {
    const rows = resolveCatalogue();
    const tints = rows.filter(row => /\.surface-tint-layer\.color$/.test(row.token));
    const deviations = rows.filter(row => row.state === "accepted-deviation");
    expect(tints).toHaveLength(31);
    expect(deviations).toHaveLength(32);
    expect(deviations.every(row => row.inDenominator && row.reasonCode === "accepted-deviation")).toBe(true);
    // The 30 live surface-tint rows, the modal height (#1069) and the range band (#1074).
    expect(new Set(deviations.map(row => row.issueKey))).toEqual(new Set(["surface-tint-layer", "datepicker/modal-height", "datepicker/range-band"]));
    expect(new Set(deviations.map(row => row.issue))).toEqual(new Set([1239, 1069, 1074]));
    const sample = deviations.find(row => row.issueKey === "surface-tint-layer")!;
    expect(sample.reason).toContain("surface-container roles");
    expect(resolveToken("md.comp.date-picker.modal.container.height")).toMatchObject({
      state: "accepted-deviation", inDenominator: true, issue: 1069, issueKey: "datepicker/modal-height",
    });
    expect(resolveToken("md.comp.date-picker.modal.range-selection.active-indicator.container.shape")).toMatchObject({
      state: "accepted-deviation", inDenominator: true, issue: 1074, issueKey: "datepicker/range-band",
    });
    // The superseded baseline set leaves the denominator under its own rule.
    const legacy = resolveToken("md.comp.navigation-bar.container.surface-tint-layer.color");
    expect(legacy).toMatchObject({ state: "not-applicable", inDenominator: false, reasonCode: "superseded" });
    expect(rows.filter(row => row.inDenominator)).toHaveLength(4570);
  });

  test("Menu API gaps, tint and grammar-review tokens keep their distinct dispositions", () => {
    const menu = (token: string) => resolveToken(token, { cataloguePage: "menus" });
    expect(menu("md.comp.menus.horizontal.container.shape")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1134,
    });
    expect(menu("md.comp.menus.standard.disabled.icon-button.icon.color")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1135,
    });
    expect(menu("md.comp.menu.list-item.with-trailing-icon.hover.icon.color")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1136,
    });
    for (const token of [
      "md.comp.menus.standard.section-label-text.color",
      "md.comp.menus.vibrant.section-label-text.color",
    ]) {
      expect(menu(token)).toMatchObject({
        state: "not-implemented", inDenominator: true, issue: 1383, issueKey: "menu/section-label",
        reason: "The menu has no section-label element.",
      });
    }
    expect(menu("md.comp.menu.container.surface-tint-layer.color")).toMatchObject({
      state: "accepted-deviation", inDenominator: true, reasonCode: "accepted-deviation",
    });
    for (const [token, issue] of [
      ["md.comp.menus.horizontal.icon-only.menu-item.selected.shape", 1134],
      ["md.comp.menus.standard.icon-button.container.color", 1135],
      ["md.comp.menu.list-item.with-trailing-icon.trailing-icon.size", 1136],
    ] as const) {
      expect(menu(token)).toMatchObject({ state: "not-implemented", inDenominator: true, issue });
    }
    const selectedMark = menu("md.comp.menu.list-item.selected.with-leading-icon.trailing-icon.color");
    expect(selectedMark).toMatchObject({ state: "not-yet-measured", inDenominator: true });
    expect(selectedMark.issue).toBeUndefined();
  });

  test("List behaviour gaps keep their own issues without masking available parts", () => {
    const list = (token: string) => resolveToken(`md.comp.list.${token}`, { cataloguePage: "lists" });
    for (const [token, issue] of [
      ["list-item.selected.dragged.container.expressive.shape", 1141],
      ["reorder.list-item.trailing-supporting-text.color", 1142],
      ["reveal.list-item.icon-button.focused.state-layer.color", 1143],
      ["expand.container.shape", 1144],
    ] as const) {
      expect(list(token)).toMatchObject({ state: "not-implemented", inDenominator: true, issue });
    }
    for (const token of ["list-item.overline.weight", "list-item.disabled.state-layer.color",
      "list-item.container.expressive.shape"]) {
      expect(list(token)).toMatchObject({ state: "not-yet-measured", inDenominator: true });
    }
  });

  test("measurement evidence stays with its page when Button and Split button share a token", () => {
    const token = "md.comp.button.filled.container.color";
    const rows = resolveCatalogue(new Map([["buttons", new Set([token])]])).filter(row => row.token === token);
    expect(rows.map(row => [row.cataloguePage, row.state])).toEqual([
      ["buttons", "measured"], ["split-button", "not-yet-measured"],
    ]);
    expect(resolveToken("md.comp.scroll-field.selection.transition").reasonCode).toBe("motion");
    expect(resolveToken("md.comp.unknown.example").inDenominator).toBe(false);
  });
});
