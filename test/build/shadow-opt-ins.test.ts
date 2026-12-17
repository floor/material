// test/build/shadow-opt-ins.test.ts
//
// An opt-in entry of the style manifest gets a shadow stylesheet module
// (`material/elements/css/<name>`) only when it asks for one. The module holds
// its own CSS text, so nothing an app does not import carries it.
import { describe, test, expect } from "bun:test";
import { optInElementStyleModule, shadowOptIns } from "../../scripts/build-styles";
import { componentStyles } from "../../scripts/style-manifest";

describe("opt-in shadow stylesheets", () => {
  test("only an entry that is opt-in and asks for one gets a module", () => {
    const styles = { asks: { optIn: true, shadow: true }, plain: { optIn: true }, notOptIn: { shadow: true }, neither: {} };
    expect(shadowOptIns(styles)).toEqual(["asks"]);
  });

  test("a name outside the manifest writes nothing: the names come from its keys", () => {
    const names = shadowOptIns(componentStyles);
    expect(names.filter((name) => !(name in componentStyles))).toEqual([]);
    expect(shadowOptIns({})).toEqual([]);
  });

  test("the manifest includes the scaffold and segmented button (the scroll field is in the registry)", () => {
    expect(shadowOptIns(componentStyles)).toEqual(["scaffold", "segmented-button"]);
  });

  test("the module registers its own text and takes nothing from the shared exports", () => {
    expect(optInElementStyleModule("scaffold", ".x{color:red}"))
      .toBe('import { registerStyles } from "../styles.js";\nregisterStyles({ "scaffold": ".x{color:red}" });\n');
  });
});
