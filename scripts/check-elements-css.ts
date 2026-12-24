#!/usr/bin/env bun
// scripts/check-elements-css.ts
/** Build first. Verify the CSS assets used by server-rendered element links. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "vite";
import { elements } from "../src/elements";
import { hostStyleText } from "../src/elements/define";
import { cascadeLayerOrder, optInElementStyleModule, preupgradeCssModule, shadowOptIns, styleIdentifier, styleTextModule, styleTextModulePath } from "./build-styles";
import { assertRollbackBeats, repeatedAttributeBytes, specificityText, type Specificity } from "./preupgrade-specificity";
import { preupgradeRollback } from "../src/elements/styles";
import { componentStyles, resolveStyleDependencies, typographyDependencies } from "./style-manifest";

const dir = "dist/elements/css";
const names = ["ripple", ...resolveStyleDependencies(Object.values(elements).flatMap(element => [...element.spec.styles]))];
// The manifest's opt-in entries that ask for a shadow stylesheet module: written
// by the build for an element outside the registry.
const optIns = shadowOptIns(componentStyles);
const files = await readdir(dir);
assert.deepEqual(
  files.filter(file => file.endsWith(".js") && file !== "index.js").sort(),
  [...names, ...optIns].map(name => `${name}.js`).sort(),
  "Every element style and dependency must have a JS module, and the only others are the manifest's shadow opt-ins",
);

const stylesJs = await readFile("dist/elements/styles.js", "utf8");
assert(!stylesJs.includes("export const s_"), "styles.js must not carry element CSS text");
assert(!stylesJs.includes("export const preupgradeCss"), "styles.js must not carry pre-upgrade CSS text");
assert(stylesJs.includes("export const registerStyles"), "styles.js must keep registerStyles");
for (const name of names) {
  const js = await readFile(join(dir, `${name}.js`), "utf8");
  const css = await readFile(join(dir, `${name}.css`), "utf8");
  const id = styleIdentifier(name);
  const styleModule = await readFile(`dist/${styleTextModulePath(name)}`, "utf8");
  assert(css.length > 0, `${name}.css is empty`);
  assert(
    js.includes(`registerStyles({ ${JSON.stringify(name)}: ${id} });`),
    `${name}.js does not register ${id}`,
  );
  assert(
    js.includes(`import { ${id} } from "../styles/${name}.js";`),
    `${name}.js does not import its own CSS text module`,
  );
  assert.equal(
    styleModule,
    styleTextModule(name, css),
    `${name}.css differs from its CSS text module`,
  );
  assert(!js.includes("registerPreupgrade"), `${name} still registers pre-upgrade rules`);
  assert.equal(
    import.meta.resolve(`material/elements/css/${name}.css`),
    pathToFileURL(resolve(dir, `${name}.css`)).href,
    `${name}.css export must resolve to the CSS file`,
  );
  assert.equal(
    import.meta.resolve(`material/elements/css/${name}`),
    pathToFileURL(resolve(dir, `${name}.js`)).href,
    `${name} must keep resolving to the JS registration module`,
  );
}
const preupgradeJs = await readFile("dist/elements/preupgrade.js", "utf8");
assert(
  preupgradeJs.includes('import { preupgradeCss } from "./styles/preupgrade.js";'),
  "preupgrade.js must import preupgradeCss from its own module",
);
const preupgradeModule = await readFile("dist/elements/styles/preupgrade.js", "utf8");
assert(preupgradeModule.startsWith("export const preupgradeCss = "), "preupgrade CSS text module must export preupgradeCss");
assert.equal(preupgradeModule, preupgradeCssModule(JSON.parse(preupgradeModule.slice("export const preupgradeCss = ".length).trim().replace(/;$/, ""))), "preupgrade CSS text module differs from its emitted text");

// An opt-in module is the opposite of the others: it holds its own CSS text,
// so nothing an app does not import carries it.
const indexJs = await readFile(join(dir, "index.js"), "utf8");
for (const name of optIns) {
  const js = await readFile(join(dir, `${name}.js`), "utf8");
  const css = await readFile(join(dir, `${name}.css`), "utf8");
  assert(css.length > 0, `${name}.css is empty`);
  assert.equal(js, optInElementStyleModule(name, css), `${name}.js must register the text of ${name}.css, and do nothing else`);
  assert(!stylesJs.includes(`export const ${styleIdentifier(name)} `), `styles.js exports the CSS of the opt-in ${name}`);
  assert(!existsSync(`dist/${styleTextModulePath(name)}`), `an opt-in module must not get a shared CSS text module: ${name}`);
  assert(!indexJs.includes(`"./${name}.js"`), `elements/css/index.js imports the opt-in ${name}`);
  assert.equal(
    import.meta.resolve(`material/elements/css/${name}.css`),
    pathToFileURL(resolve(dir, `${name}.css`)).href,
    `${name}.css export must resolve to the CSS file`,
  );
  assert.equal(
    import.meta.resolve(`material/elements/css/${name}`),
    pathToFileURL(resolve(dir, `${name}.js`)).href,
    `${name} must resolve to the JS registration module`,
  );
}

for (const name of names) {
  const bundle = await Bun.build({
    entrypoints: [resolve(dir, `${name}.js`)],
    target: "browser",
    format: "esm",
    minify: false,
  });
  assert(bundle.success, `Failed to bundle ${name}.js: ${bundle.logs}`);
  const output = await bundle.outputs[0]!.text();
  const expected = new Set(name === "ripple" ? ["ripple"] : ["ripple", ...resolveStyleDependencies([name])]);
  for (const candidate of names) {
    const marker = `var ${styleIdentifier(candidate)} = `;
    if (expected.has(candidate)) {
      assert(output.includes(marker), `${name}.js bundle is missing dependency CSS for ${candidate}`);
    } else {
      assert(!output.includes(marker), `${name}.js bundle failed to tree-shake unrelated CSS for ${candidate}`);
    }
  }
  assert(!output.includes(":not(:defined)"), `${name}.js bundle failed to tree-shake preupgradeCss from styles.js`);
}

for (const { spec } of Object.values(elements)) {
  const file = join(dir, "hosts", `${spec.name}.css`);
  assert.equal(
    await readFile(file, "utf8"),
    hostStyleText(spec),
    `${spec.name} host CSS differs from the browser's registered string`,
  );
  assert.equal(
    import.meta.resolve(`material/elements/css/hosts/${spec.name}.css`),
    pathToFileURL(resolve(file)).href,
    `${spec.name} host export must resolve to the CSS file`,
  );
}

const specs = Object.values(elements).map(element => element.spec.name);
const inner = (sheet: string): string => {
  const marker = "@layer mtrl.preupgrade{";
  const start = sheet.indexOf(marker);
  assert(start > -1 && sheet.endsWith("}\n"), "A pre-upgrade file is not one mtrl.preupgrade layer");
  return sheet.slice(start + marker.length, -2);
};
const pieces: string[] = [];
const rollback = preupgradeRollback();
let highest: { selector: string; specificity: Specificity } = { selector: "", specificity: [0, 0, 0] };
for (const name of specs) {
  const file = join("dist/elements/preupgrade", `${name}.css`);
  const sheet = await readFile(file, "utf8");
  assert(sheet.includes("@layer mtrl.preupgrade{"), `${name} is not wrapped in the pre-upgrade layer`);
  assert(!sheet.includes("registerPreupgrade"), `${name} file is a script`);
  const body = inner(sheet);
  assert(body.endsWith(rollback), `${name} does not end with the rollback rule`);
  const rules = body.slice(0, -rollback.length);
  const max = assertRollbackBeats(rules);
  const rank = max.specificity;
  const current = highest.specificity;
  if (rank[0] > current[0] || (rank[0] === current[0] && (rank[1] > current[1] || (rank[1] === current[1] && rank[2] > current[2])))) highest = max;
  pieces.push(rules);
  assert.equal(
    import.meta.resolve(`material/elements/preupgrade/${name}.css`),
    pathToFileURL(resolve(file)).href,
    `${name} pre-upgrade export must resolve to its CSS file`,
  );
}
const whole = await readFile("dist/elements/preupgrade.css", "utf8");
const wholeInner = inner(whole);
assert(wholeInner.endsWith(rollback), "preupgrade.css does not end with the rollback rule");
// The two standalone app bar files keep their own selectors. The combined
// sheet shares their rules only if the two bodies are otherwise identical.
const paired = ":is(m-app-bar,m-top-app-bar):not(:defined)";
const appBar = pieces[specs.indexOf("app-bar")]!.replaceAll("m-app-bar:not(:defined)", paired);
const topAppBar = pieces[specs.indexOf("top-app-bar")]!.replaceAll("m-top-app-bar:not(:defined)", paired);
assert.equal(appBar, topAppBar, "The paired app bar rules must match each standalone stylesheet");
const combined = specs.map((name, index) => name === "app-bar" ? appBar : name === "top-app-bar" ? "" : pieces[index]).join("");
assert.equal(combined + rollback, wholeInner, "Per-element rules differ from preupgrade.css");
assertRollbackBeats(combined);
assert(rollback.length < repeatedAttributeBytes(highest.specificity[1]), "the repeated-attribute form is smaller");
console.log(`pre-upgrade rollback: ${rollback.length} B; highest selector (${specificityText(highest.specificity)}) ${highest.selector}; repeated-attribute form ${repeatedAttributeBytes(highest.specificity[1])} B`);
const order = cascadeLayerOrder();
const base = await readFile("dist/styles/base.css", "utf8");
assert(base.includes(order), "base.css does not declare the shared layer order");
assert(order.startsWith("@layer mtrl.preupgrade,mtrl.base,"), "pre-upgrade is not first in the layer order");
const typography = await readFile("dist/styles/typography.css", "utf8");
assert(typography.includes(order), "typography.css does not declare the shared layer order");
assert(typography.includes("@layer mtrl.base{"), "typography rules left mtrl.base");
assert(!typography.includes("@layer mtrl.typography"), "typography opened its own layer");
const contrast = await readFile("dist/styles/contrast.css", "utf8");
assert(contrast.includes(order), "contrast.css does not declare the shared layer order");
assert(contrast.includes("@layer mtrl.base{"), "contrast rules left mtrl.base");
const themeContrast = await readFile("dist/themes/baseline-contrast.css", "utf8");
assert(!themeContrast.includes("@layer"), "a -contrast theme file declares a layer order");
const button = await readFile("dist/elements/preupgrade/button.css", "utf8");
assert(!button.includes("@layer mtrl.preupgrade,mtrl.base"), "a per-element file redeclares the layer order");
assert.equal(
  import.meta.resolve("material/elements/preupgrade.css"),
  pathToFileURL(resolve("dist/elements/preupgrade.css")).href,
);
assert.equal(
  import.meta.resolve("material/elements/preupgrade"),
  pathToFileURL(resolve("dist/elements/preupgrade.js")).href,
);

// The consumer check bundles with Vite. A dev-server resolve of the JS entry
// rewrites it through the dependency optimizer, so this uses the SSR resolver,
// which reads the export map the production build reads.
const consumer = mkdtempSync(join(tmpdir(), "mtrl-preupgrade-"));
mkdirSync(join(consumer, "node_modules"));
symlinkSync(resolve("."), join(consumer, "node_modules/material"));
writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "app", private: true }));
writeFileSync(join(consumer, "app.js"), "");
const server = await createServer({
  root: consumer, configFile: false, server: { middlewareMode: true }, appType: "custom", logLevel: "silent",
});
try {
  const importer = join(consumer, "app.js");
  const specifiers = [
    ["material/elements/preupgrade/button.css", "dist/elements/preupgrade/button.css"],
    ["material/elements/preupgrade.css", "dist/elements/preupgrade.css"],
    ["material/elements/preupgrade", "dist/elements/preupgrade.js"],
  ] as const;
  for (const [specifier, target] of specifiers) {
    const resolved = await server.pluginContainer.resolveId(specifier, importer, { ssr: true });
    assert.equal(realpathSync(resolved?.id ?? ""), realpathSync(resolve(target)), specifier);
  }
} finally {
  await server.close();
  rmSync(consumer, { recursive: true, force: true });
}

// The selective style modules import their dependencies before their own CSS.
// For typography it is the fix itself: its sheet shares the mtrl.base layer
// with the reset, at the same specificity, so the base has to load first
// (test/styles/typography-order.test.ts measures both orders).
const styleModules: Array<[string, string[]]> = [
  ["typography", typographyDependencies],
  ...Object.entries(componentStyles).map(([name, entry]): [string, string[]] => [name, entry.dependencies]),
];
for (const [name, dependencies] of styleModules) {
  assert.equal(
    await readFile(`dist/styles/${name}.js`, "utf8"),
    dependencies.map(dependency => `import "./${dependency}.js";`).join("\n") + `\nimport "./${name}.css";\n`,
    `dist/styles/${name}.js must import its dependencies, then its own CSS`,
  );
}

console.log(`elements-css:check: ${names.length} CSS modules, ${specs.length} host files and ${specs.length} pre-upgrade files; Node and Vite exports resolve; ${styleModules.length} style modules import their dependencies first`);
