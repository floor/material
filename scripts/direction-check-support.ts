import assert from "node:assert/strict";
import { resolve } from "node:path";

/** A classic script that can define elements before the parser sees a host. */
export const directionDefinitions = async (dist: string, definitions: Record<string, string>): Promise<string> => {
  const source = Object.entries(definitions).map(([element, define]) => `
import ${JSON.stringify(resolve(dist, `elements/css/${element}.js`))};
import { ${define} } from ${JSON.stringify(resolve(dist, `elements/${element}.js`))};
${define}();`).join("\n");
  const bundle = await Bun.build({
    entrypoints: ["direction-check-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "direction-check-entry",
      setup(build) {
        build.onResolve({ filter: /^direction-check-entry\.ts$/ }, () => ({ path: resolve("direction-check-entry.ts") }));
        build.onLoad({ filter: /direction-check-entry\.ts$/ }, () => ({ contents: source, loader: "ts" }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  return bundle.outputs[0].text();
};
