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
import { PREFIX } from "../src/core/config";
import { MOTION_TOKENS } from "../src/core/motion/tokens.generated";
import { shadowOptIns } from "./build-styles";
import { componentStyles } from "./style-manifest";

const read = (path: string): string => readFileSync(`dist/${path}`, "utf8");
const block = `${PREFIX}-scaffold`;

// Where nothing of the scaffold may be: what an app gets without asking for it.
const WITHOUT = [
  "styles.css",               // the full stylesheet
  "index.js",                 // the root entry
  "elements/index.js",        // the element registry
  "elements/styles.js",       // the CSS text every element stylesheet module shares
  "elements/css/index.js",    // every element's stylesheet in one import
  "elements/preupgrade.css",  // the page-scope sheet of a server-rendered page
];
for (const path of WITHOUT) {
  assert(existsSync(`dist/${path}`), `dist/${path} is missing: run the build first`);
  assert(!read(path).includes("scaffold"), `dist/${path} names the scaffold: an app that never imports it would carry it`);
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
const property = `--${PREFIX}-internal-default-spring-default-spatial-easing`;
const easing = MOTION_TOKENS.springs.expressive["default-spatial"].easing;
const hostFallback = `:host{${property}: ${easing}}`;
const pageTail = `:root{${property}: ${easing}}}`;
assert.equal(shadowSheet.trimEnd().slice(-hostFallback.length), hostFallback, "the shadow host carries the exact standalone curve");
assert.equal(pageSheet.trimEnd().slice(-pageTail.length), pageTail, "the page root carries the exact standalone curve");
assert.equal(shadowSheet.split(`${property}:`).length - 1, 1, "the shadow sheet declares the curve once");
assert.equal(pageSheet.split(`${property}:`).length - 1, 1, "the page sheet declares the curve once");
const layer = `@layer ${PREFIX}.scaffold{`;
const start = pageSheet.indexOf(layer);
assert.notEqual(start, -1, "the page defines a scaffold layer");
const shared = shadowSheet.trimEnd().slice(0, -hostFallback.length);
assert.equal(pageSheet.slice(start, start + layer.length + shared.length), layer + shared, "the shared layout rules are byte-identical");
assert(pageSheet.includes(previewSelector), "the page styles the scaffold before upgrade");
assert(!shadowSheet.includes(previewSelector), "the shadow stylesheet omits the page preview");
assert(module.includes(JSON.stringify(shadowSheet)), "the module registers the text of elements/css/scaffold.css");

// An opt-in entry that does not ask for a shadow stylesheet gets none.
for (const name of Object.keys(componentStyles).filter((name) => componentStyles[name]!.optIn && !shadowOptIns(componentStyles).includes(name))) {
  assert(!existsSync(`dist/elements/css/${name}.js`) || read("elements/css/index.js").includes(`"./${name}.js"`), `elements/css/${name}.js was written for an opt-in entry that did not ask for it`);
}

console.log(`ok scaffold package: absent from ${WITHOUT.length} default files, present in its own entries`);
