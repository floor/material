import { expect, test } from "bun:test";
import { checkMatrixVariants, variantExceptions, variantMismatches, type VariantRow } from "../../scripts/check-matrix-variants";

const rail: VariantRow = {
  id: "navigation-rail/item-height/expanded",
  variant: "expanded",
  compose: { file: "NavigationRailHorizontalItemTokens.kt", symbol: "ActiveIndicatorHeight" },
  spec: { url: "https://m3.material.io/components/navigation-rail/specs", section: "Nav rail - Expanded" },
};

test("rejects a collapsed citation on an expanded row for either source", () => {
  const wrong = {
    ...rail,
    compose: { file: "NavigationRailCollapsedTokens.kt", symbol: "ContainerHeight" },
    spec: { ...rail.spec, section: "Tokens & specs · Nav rail - Collapsed · Container height" },
  };
  expect(variantMismatches(wrong)).toMatchObject([
    { row: rail.id, coordinate: "compose", expected: "expanded", cited: "collapsed" },
    { row: rail.id, coordinate: "spec", expected: "expanded", cited: "collapsed" },
  ]);
});

test("accepts horizontal and short rail citations for the horizontal fixture", () => {
  expect(variantMismatches(rail)).toEqual([]);
  expect(variantMismatches({
    ...rail, compose: { ...rail.compose, file: "NavigationRailShortItemTokens.kt" },
  })).toEqual([]);
});

test("the common rail icon exception applies only to its exact citation", () => {
  const icon = {
    ...rail, id: "navigation-rail/icon-size/expanded",
    compose: { file: "NavigationRailBaselineItemTokens.kt", symbol: "IconSize" },
  };
  const expected = { row: icon.id, coordinate: "compose", expected: "horizontal", cited: "baseline" };
  expect(checkMatrixVariants([icon], []).problems).toMatchObject([expected]);
  expect(checkMatrixVariants([icon]).allowed.map(entry => entry.row)).toEqual([icon.id]);
  expect(checkMatrixVariants([icon]).problems).toEqual([]);
  expect(checkMatrixVariants([
    { ...icon, compose: { ...icon.compose, symbol: "OtherSize" } },
  ]).problems).toMatchObject([expected]);
  const [entry] = variantExceptions.filter(exception => exception.row === icon.id);
  expect(checkMatrixVariants([icon], [{ ...entry!, reason: " " }]).problems).toMatchObject([expected]);
});

test("rejects the retired baseline height and accepts the corrected short reference", () => {
  expect(checkMatrixVariants([{
    ...rail, compose: { file: "NavigationRailBaselineItemTokens.kt", symbol: "ContainerHeight" },
  }]).problems).toMatchObject([
    { row: rail.id, coordinate: "compose", expected: "horizontal", cited: "baseline" },
  ]);
  expect(checkMatrixVariants([{
    ...rail,
    compose: { file: "NavigationItem.kt", symbol: "heightStartIcon" },
    spec: { ...rail.spec, section: "Tokens & specs · Nav rail item - Common · Nav rail item short container height" },
  }]).problems).toEqual([]);
});

test("gets a missing published qualifier from the fixture", () => {
  const toolbar: VariantRow = {
    id: "toolbar/docked/height",
    compose: { file: "FloatingToolbarTokens.kt", symbol: "ContainerHeight" },
    spec: { url: "https://m3.material.io/components/toolbars/specs", section: "Toolbar - Docked" },
  };
  expect(variantMismatches(toolbar)).toMatchObject([
    { coordinate: "compose", expected: "docked", cited: "floating" },
  ]);
});

test("enforces a size independently of button treatment", () => {
  const button: VariantRow = {
    id: "button/container-height/outlined/xl", variant: "outlined, size xl",
    compose: { file: "ButtonXSmallTokens.kt", symbol: "ContainerHeight" },
    spec: { url: "https://m3.material.io/components/buttons/specs", section: "Tokens & specs · Button - Size - Xlarge · Container height" },
  };
  expect(variantMismatches(button)).toMatchObject([
    { coordinate: "compose", expected: "xlarge", cited: "xsmall" },
  ]);
});

test("allows a common token and reads menu palette and layout independently", () => {
  const groupedMenu: VariantRow = {
    id: "menu/group-container-colour/segmented/rest", variant: "segmented",
    compose: { file: "MenuTokens.kt", symbol: "ContainerColor" },
    spec: { url: "https://m3.material.io/components/menus/specs", section: "Standard colors · Container surface in the grouped configuration" },
  };
  expect(variantMismatches(groupedMenu)).toEqual([]);
  const wrongLayout = { ...groupedMenu, spec: { ...groupedMenu.spec, section: "Tokens & specs · Standard menu · Container color" } };
  expect(variantMismatches(wrongLayout)).toMatchObject([
    { coordinate: "spec", expected: "segmented", cited: "standard" },
  ]);
});

test("does not mistake text-fields component or property names for text treatment", () => {
  const row: VariantRow = {
    id: "text-field/m3/text-fields/input-text/color",
    compose: { file: null, symbol: null },
    spec: {
      url: "https://m3.material.io/components/text-fields/specs",
      section: "Tokens & specs · md.comp.text-fields.input-text.color",
    },
  };
  expect(variantMismatches(row, "filled/coverage/rest")).toEqual([]);
});
