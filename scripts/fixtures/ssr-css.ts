// scripts/fixtures/ssr-css.ts
// Register real source CSS in the same registry filled by build-generated modules.
import { registerStyles } from "../../src/elements/styles";
import { compileShadow, sassOptions } from "../build-styles";
import { componentStyles, resolveStyleDependencies } from "../style-manifest";
const entries = [["ripple", "utilities/ripple"], ...resolveStyleDependencies(Object.keys(componentStyles))
  .map(name => [name, componentStyles[name].source])];
const options = sassOptions();
registerStyles(Object.fromEntries(entries.map(([name, source]) => [name, compileShadow(source, options).css])));
