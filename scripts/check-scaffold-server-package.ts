// Case 49 of the scaffold's server entry, on the build: the default server
// entry rejects the scaffold's tag and carries none of it; the scaffold's own
// entry carries its stylesheet itself and renders without any setup. Requires
// `bun run build`.
//
//   bun run scripts/check-scaffold-server-package.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");
const read = (path: string): string => {
  assert(existsSync(`${dist}/${path}`), `dist/${path} is missing: run the build first`);
  return readFileSync(`${dist}/${path}`, "utf8");
};
const load = async <T>(path: string): Promise<T> => import(pathToFileURL(`${dist}/${path}`).href) as Promise<T>;

// The default server entry: it does not know the tag, under any prefix.
const { renderElement } = await load<{ renderElement: (tag: string, attributes?: Record<string, unknown>, children?: string) => string }>("ssr/index.js");
for (const tag of ["m-scaffold", "x-scaffold"]) {
  assert.throws(() => renderElement(tag, {}), /Unknown renderable tag/, `the default server entry still rejects ${tag}`);
}
// And it renders the elements it did before, so the control is not a broken entry.
const button = renderElement("m-button", {}, "Save");
assert(button.startsWith("<m-button") && button.includes("<template shadowrootmode=\"open\""), "the default server entry renders an element as before");

// Where none of the scaffold may be: the default server entry, the four
// framework bridges and their server entries, the adapter roots.
const WITHOUT = [
  "ssr/index.js", "ssr/react.js", "ssr/vue.js", "ssr/solid.js", "ssr/svelte.js",
  "react/index.js", "vue/index.js", "solid/index.js", "svelte/index.js",
  "react/shadow.js", "vue/shadow.js", "solid/shadow.js", "svelte/runtime.js",
];
for (const path of WITHOUT) {
  assert(!read(path).includes("scaffold"), `dist/${path} names the scaffold: an app that never imports it would carry it`);
}

// The scaffold's own entry, built: it registers its stylesheet itself, so it
// renders without any consumer setup.
const module = read("components/scaffold/server.js");
assert(module.startsWith('import "../../elements/css/scaffold.js";\n'), "the server entry imports its CSS module first, as built");
const { renderScaffold, scaffoldRoot, scaffoldTemplate, scaffoldPageStyle } = await load<{
  renderScaffold: (attributes?: Record<string, unknown>, children?: string, options?: { prefix?: string }) => string;
  scaffoldRoot: (attributes?: Record<string, unknown>, options?: { prefix?: string }) => string;
  scaffoldTemplate: (attributes?: Record<string, unknown>, options?: { prefix?: string }) => string;
  scaffoldPageStyle: (prefix?: string) => string;
}>("components/scaffold/server.js");
const served = renderScaffold({ layout: "list-detail", pane: "detail" }, '<div slot="list">List</div>');
assert(served.startsWith('<m-scaffold layout="list-detail" pane="detail">'), `the host carries what the app gave: ${served.slice(0, 80)}`);
assert(served.includes('<template shadowrootmode="open">'), "a declarative root, with no focus delegation");
assert(!served.includes("shadowrootdelegatesfocus"), "the root does not delegate focus");
assert(served.includes('<style>m-scaffold>m-app-bar[slot=top]::part(top-app-bar)'), "the page rule is the host's first light child");
assert(served.includes('data-pane="detail"'), "the tree is written with the pane the app gave");
assert(served.includes(":host{display:block"), "the host's own rule is inline with the stylesheet");
assert(served.includes('<div slot="list">List</div>'), "children are the app's markup, unchanged");
assert(renderScaffold({}, "", { prefix: "x" }).startsWith("<x-scaffold"), "another prefix");
assert(scaffoldTemplate({}).startsWith('<template shadowrootmode="open">'), "the template alone");
assert(scaffoldRoot({}).includes("mtrl-scaffold"), "the root's inner markup alone");
assert(scaffoldPageStyle("x").includes("x-scaffold>x-app-bar"), "the page rule alone, another prefix");
// Inputs that cannot be rendered are refused, as the default renderer refuses them.
for (const [what, run] of [
  ["an unknown event attribute", () => renderScaffold({ onclick: "go()" })],
  ["a name that is not an attribute name", () => renderScaffold({ "Bad Name": "x" })],
  ["a value that is not text", () => renderScaffold({ id: {} as unknown as string })],
  ["NUL in a value", () => renderScaffold({ id: "a\0b" })],
  ["a prefix that is not a tag prefix", () => renderScaffold({}, "", { prefix: "M" })],
] as Array<[string, () => string]>) {
  assert.throws(run, TypeError, `refused: ${what}`);
}
assert.equal(scaffoldPageStyle(), scaffoldPageStyle("m"), "the default prefix is the library's");
console.log(`ok scaffold server package: rejects the tag under two prefixes, absent from ${WITHOUT.length} default files, its own entry renders`);
