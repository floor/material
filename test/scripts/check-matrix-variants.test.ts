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

test("the pending rail exception matches only the exact old token and row", () => {
  const pending = {
    ...rail, compose: { file: "NavigationRailBaselineItemTokens.kt", symbol: "ContainerHeight" },
  };
  const expected = { row: rail.id, coordinate: "compose", expected: "horizontal", cited: "baseline" };
  expect(checkMatrixVariants([pending], []).problems).toMatchObject([expected]);
  expect(checkMatrixVariants([pending]).allowed.map(entry => entry.row)).toEqual([rail.id]);
  expect(checkMatrixVariants([pending]).problems).toEqual([]);
  expect(checkMatrixVariants([
    { ...pending, compose: { ...pending.compose, symbol: "OtherHeight" } },
  ]).problems).toMatchObject([expected]);
  const [entry] = variantExceptions.filter(exception => exception.row === rail.id);
  expect(checkMatrixVariants([pending], [{ ...entry!, reason: " " }]).problems).toMatchObject([expected]);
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
