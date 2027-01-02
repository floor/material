#!/usr/bin/env bun
// scripts/check-scaffold-package.ts
//
// The scaffold is opt-in: an app that does not import it must not carry it.
// This reads the build and checks where the scaffold's rules are, and above all
// where they are not. Requires `bun run build`.
//
//   bun run scripts/check-scaffold-package.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { build as viteBuild } from "vite";
import { createPackageFixture, run } from "./package-fixture";
import { PREFIX } from "../src/core/config";
import { shadowOptIns } from "./build-styles";
import { componentStyles } from "./style-manifest";

const read = (path: string): string => readFileSync(`dist/${path}`, "utf8");
const block = `${PREFIX}-scaffold`;

// Where nothing of the scaffold may be: what an app gets without asking for it.
const WITHOUT = [
  "styles.css",               // the full stylesheet
  "elements/index.js",        // the element registry
  "elements/styles.js",       // the CSS text every element stylesheet module shares
  "elements/css/index.js",    // every element's stylesheet in one import
  "elements/preupgrade.css",  // the page-scope sheet of a server-rendered page
];
for (const path of WITHOUT) {
  assert(existsSync(`dist/${path}`), `dist/${path} is missing: run the build first`);
  assert(!read(path).includes("scaffold"), `dist/${path} names the scaffold: an app that never imports it would carry it`);
}

// The root exports the factory. A consumer importing only Button must shake it out.
const fixture = await createPackageFixture({ forSize: true });
try {
  const { directory } = fixture;
  const dist = join(fixture.installed, "dist");
  const root = readFileSync(join(dist, "index.js"), "utf8");
  const before = root.replace(/^export .*scaffold.*$/m, "");
  assert.notEqual(before, root, "the root exports the scaffold");
  await Bun.write(join(dist, "before.js"), before);
  const bundle = async (name: string, source: string) => {
    const entry = join(directory, name + ".js");
    await Bun.write(entry, source);
    const result = await Bun.build({ entrypoints: [entry], minify: true, target: "browser" });
    const code = await result.outputs[0]!.text();
    console.log(`Bun ${name}: ${Buffer.byteLength(code)} B minified, ${gzipSync(code).length} B gzip`);
    return code;
  };
  const baseline = await bundle("button-before", 'export { createButton } from "./node_modules/material/dist/before.js";');
  const button = await bundle("button", 'export { createButton } from "material";');
  assert(!button.includes("scaffold"), "the Button bundle retains scaffold code");
  assert(Buffer.byteLength(button) <= Buffer.byteLength(baseline), "the Button bundle grew");
  const viteButton = async (name: string) => {
    const output = await viteBuild({
      root: directory, configFile: false, logLevel: "silent",
      build: { write: false, minify: true, lib: { entry: join(directory, name + ".js"), formats: ["es"] } },
    });
    const builds = Array.isArray(output) ? output : [output];
    const code = builds.flatMap(build => {
      assert("output" in build, "expected a Vite build");
      return build.output.flatMap(chunk => chunk.type === "chunk" ? [chunk.code] : []);
    }).join("");
    assert(code.length > 0, "Vite produced no JavaScript");
    console.log(`Vite ${name}: ${Buffer.byteLength(code)} B minified, ${gzipSync(code).length} B gzip`);
    return code;
  };
  const oldButton = await viteButton("button-before");
  const newButton = await viteButton("button");
  assert(!newButton.includes("scaffold"), "Vite retains scaffold code in Button");
  assert(Buffer.byteLength(newButton) <= Buffer.byteLength(oldButton), "the Vite Button bundle grew");
  await bundle("root", 'export * from "material";');
  const frame = await bundle("frame", 'export { createScaffold } from "material";');
  const mixed = await bundle("mixed", 'export { createScaffold } from "material"; export { default as legacy } from "material/components/scaffold";');
  assert.equal(mixed.split("mtrl-scaffold-frame").length, frame.split("mtrl-scaffold-frame").length);
  assert(!frame.includes("mtrl.scaffold.ssr") && !frame.includes("navigation-rail"), "the frame excludes SSR and navigation");
  const consumer = join(directory, "consumer.mts");
  await Bun.write(consumer, `
    import { createScaffold, type ScaffoldConfig } from "material";
    import { defineLayout, supportingPane } from "material/scaffold";
    import { createScaffold as legacy } from "material/components/scaffold";
    import type { ScaffoldElement } from "material/scaffold/element";
    import { renderScaffold } from "material/components/scaffold/server";
    import { createAdaptiveNavigation } from "material/scaffold/navigation";
    const config: ScaffoldConfig = { layout: supportingPane };
    const extra = document.createElement("div");
    createScaffold({ layout: supportingPane, panes: { extra } });
    const layout = defineLayout({ panes: [{ name: "list", width: "fixed" }, { name: "detail", width: "flex" }] });
    legacy({ layout });
    // @ts-expect-error a custom definition has no extra pane
    createScaffold({ layout, panes: { extra } });
    declare const element: ScaffoldElement;
    element.layout = supportingPane;
    // @ts-expect-error matching names do not make a custom layout a preset
    element.layout = layout;
  `);
  for (const [module, resolution] of [["NodeNext", "NodeNext"], ["ESNext", "Bundler"]]) {
    await run(["node", join(process.cwd(), "node_modules/typescript/bin/tsc"), "--noEmit", "--strict",
      "--skipLibCheck", "--target", "ES2022", "--module", module!, "--moduleResolution", resolution!, consumer], directory);
  }
  console.log("Packed scaffold imports type-check under NodeNext and Bundler");
  await Bun.write(join(directory, "dependency.mjs"), 'export * from "material/components/scaffold";');
  const imports = [
    'import * as old from "./dependency.mjs";',
    'import * as current from "material/scaffold";',
    'import { createScaffold } from "material";',
  ];
  for (const order of [imports, [...imports].reverse()]) {
    const source = `
      import assert from "node:assert/strict";
      import { JSDOM } from "${import.meta.resolve("jsdom")}";
      ${order.join("\n")}
      assert.equal(createScaffold, old.createScaffold);
      assert.equal(createScaffold, current.default);
      for (const key of ["feed", "listDetail", "singlePane", "splitPane", "supportingPane"]) {
        assert.equal(old[key], current[key]);
      }
      for (const suffix of ["", "/element", "/navigation", "/server"]) {
        assert.equal(await import("material/scaffold" + suffix), await import("material/components/scaffold" + suffix));
      }
      const { window } = new JSDOM("<body></body>", { pretendToBeVisual: true });
      for (const key of ["window", "document", "customElements", "HTMLElement", "Element", "Node", "MutationObserver", "CustomEvent", "getComputedStyle"]) {
        globalThis[key] = window[key];
      }
      const panes = [{ name: "folders", width: 240 }, { name: "detail", width: "flex" }];
      const make = (factory, define) => factory({ container: document.body, layout: define({ panes, home: "folders" }) });
      const first = make(createScaffold, old.defineLayout);
      const second = make(old.createScaffold, current.defineLayout);
      const sheets = () => document.head.querySelectorAll("style").length;
      assert.equal(sheets(), 1);
      first.destroy();
      assert.equal(sheets(), 1);
      second.destroy();
      assert.equal(sheets(), 0);
      const writer = globalThis[Symbol.for("mtrl.scaffold.ssr")];
      assert.equal(typeof writer.root, "function");
      assert.equal((await import("material/scaffold/server")).renderScaffold,
        (await import("material/components/scaffold/server")).renderScaffold);
      document.body.innerHTML = '<m-scaffold navigation="auto"><m-navigation-rail slot="leading" style="--mtrl-navigation-rail-open:inline-size"></m-navigation-rail><div slot="bottom"></div></m-scaffold>';
      const rail = document.querySelector("m-navigation-rail");
      const { defineNavigationRail } = await import("material/elements");
      defineNavigationRail();
      assert(rail.hasAttribute("expanded"), "the rail starts open before scaffold registration");
      const { defineScaffold } = await import("material/scaffold/element");
      defineScaffold();
      assert(rail.hasAttribute("expanded"), "the scaffold keeps the preview rail open");
      window.close();
    `;
    await Bun.write(join(directory, "identity.mjs"), source);
    await run(["node", "identity.mjs"], directory);
  }
  console.log("Packed scaffold identity and stylesheet teardown passed in both import orders");
} finally {
  await fixture.cleanup();
}

// Where it is: its own entries.
assert(read("styles/scaffold.css").includes(`.${block}`), "styles/scaffold.css carries the scaffold's rules");
assert(shadowOptIns(componentStyles).includes("scaffold"), "the scaffold is an opt-in entry with a shadow stylesheet");
const module = read("elements/css/scaffold.js");
assert(module.startsWith('import { registerStyles } from "../styles.js";\n'), "the shadow stylesheet module imports the registry function and nothing else");
assert.equal(module.split("\n").filter((line) => line.startsWith("import ")).length, 1, "one import");
assert(module.includes(`.${block}`), "and carries its own CSS text");
// The page adds the hand-written preview after the common layout rules.
const pageSheet = read("styles/scaffold.css");
const shadowSheet = read("elements/css/scaffold.css");
const previewSelector = "m-scaffold:not(:defined)";
assert(pageSheet.includes(`@layer ${PREFIX}.scaffold{${shadowSheet.trim()}`), "the page starts with the shared layout rules inside the scaffold layer");
assert(pageSheet.includes(previewSelector), "the page styles the scaffold before upgrade");
assert(!shadowSheet.includes(previewSelector), "the shadow stylesheet omits the page preview");
assert(module.includes(JSON.stringify(shadowSheet)), "the module registers the text of elements/css/scaffold.css");

// The opt-in breakpoint-values sheet is its own entry: present on :root/:host,
// absent from the full stylesheet, utilities, and default JS entries. The
// scaffold carries the same values locally on the frame.
const breakpointSheet = read("styles/breakpoints.css");
for (const [name, value] of [["compact", "0"], ["medium", "600px"], ["expanded", "840px"], ["large", "1200px"], ["extra-large", "1600px"]]) {
  assert(breakpointSheet.includes(`--${PREFIX}-breakpoint-${name}:${value}`) || breakpointSheet.includes(`--${PREFIX}-breakpoint-${name}: ${value}`),
    `styles/breakpoints.css emits --${PREFIX}-breakpoint-${name}: ${value}`);
  assert(shadowSheet.includes(`--${PREFIX}-breakpoint-${name}:${value}`) || shadowSheet.includes(`--${PREFIX}-breakpoint-${name}: ${value}`),
    `elements/css/scaffold.css carries --${PREFIX}-breakpoint-${name} locally`);
}
assert(breakpointSheet.includes(":root,:host") || breakpointSheet.includes(":root, :host"), "styles/breakpoints.css scopes :root, :host");
assert(breakpointSheet.includes(`@layer mtrl.utilities{`), "styles/breakpoints.css joins the utilities layer");
assert(read("styles/breakpoints.js").includes('import "./breakpoints.css";'), "styles/breakpoints.js imports only its sheet");
for (const path of ["styles.css", "styles/utilities.css", "styles/base.css", "styles/base-elements.css", "elements/styles.js", "elements/css/index.js", "index.js"]) {
  assert(!read(path).includes(`--${PREFIX}-breakpoint-`), `dist/${path} carries no breakpoint values sheet`);
}

// An opt-in entry that does not ask for a shadow stylesheet gets none.
for (const name of Object.keys(componentStyles).filter((name) => componentStyles[name]!.optIn && !shadowOptIns(componentStyles).includes(name))) {
  assert(!existsSync(`dist/elements/css/${name}.js`) || read("elements/css/index.js").includes(`"./${name}.js"`), `elements/css/${name}.js was written for an opt-in entry that did not ask for it`);
}

console.log(`ok scaffold package: absent from ${WITHOUT.length} default files, present in its own entries`);
