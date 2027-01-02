// Case 49 of the scaffold's server entry, on the build: the default server
// entry rejects the opt-in tag and carries no scaffold implementation; its own
// entry carries its stylesheet itself and renders without any setup. Requires
// `bun run build`.
//
//   bun run scripts/check-scaffold-server-package.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { createPackageFixture, run } from "./package-fixture";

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

// The default server entry names the opt-in tag, registry key, import hint and
// stylesheet callback so it can route to the writer. Those strings carry none
// of the writer, stylesheet or scaffold classes. In every other default entry,
// even those references are forbidden.
const scaffoldRouting = [
  /Symbol\.for\("mtrl\.scaffold\.ssr"\)/,
  /`\$\{[A-Za-z_$][\w$]*\}-scaffold`/,
  '" (import material/components/scaffold/server)"',
  /\bscaffoldStylesheetUrl\b/g,
];
const WITHOUT = [
  "ssr/index.js", "ssr/react.js", "ssr/vue.js", "ssr/solid.js", "ssr/svelte.js",
  "react/index.js", "vue/index.js", "solid/index.js", "svelte/index.js",
  "react/shadow.js", "vue/shadow.js", "solid/shadow.js", "svelte/runtime.js",
];
for (const path of WITHOUT) {
  const built = read(path);
  const implementation = path === "ssr/index.js"
    ? scaffoldRouting.reduce<string>((source, routing) => source.replace(routing, ""), built)
    : built;
  assert(!implementation.toLowerCase().includes("scaffold"), `dist/${path} carries scaffold code or styles without the opt-in import`);
}

// The scaffold's own entry, built: it registers its stylesheet itself, so it
// renders without any consumer setup.
const module = read("components/scaffold/server.js");
assert(module.startsWith('import "../../elements/css/scaffold.js";\n'), "the server entry imports its CSS module first, as built");
const { renderScaffold, scaffoldRoot, scaffoldTemplate, scaffoldPageStyle } = await load<{
  renderScaffold: (attributes?: Record<string, unknown>, children?: string, options?: {
    prefix?: string; styles?: "link"; cssBase?: string; stylesheetUrl?: (css: string, scope: "page" | "shadow") => string;
  }) => string;
  scaffoldRoot: (attributes?: Record<string, unknown>, options?: { prefix?: string }) => string;
  scaffoldTemplate: (attributes?: Record<string, unknown>, options?: { prefix?: string }) => string;
  scaffoldPageStyle: (prefix?: string, paneBars?: string, options?: { prefix?: string }, auto?: boolean) => string;
}>("components/scaffold/server.js");
const served = renderScaffold({ layout: "list-detail", pane: "detail" }, '<div slot="list">List</div>');
assert(served.startsWith('<m-scaffold layout="list-detail" pane="detail">'), `the host carries what the app gave: ${served.slice(0, 80)}`);
assert(served.includes('<template shadowrootmode="open">'), "a declarative root, with no focus delegation");
assert(!served.includes("shadowrootdelegatesfocus"), "the root does not delegate focus");
assert(served.includes('<style>:where(m-scaffold>m-app-bar[slot=top])::part(top-app-bar)'), "the page rule is the host's first light child");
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
assert.equal(`<style>${read("elements/css/scaffold-page.css")}</style>`, scaffoldPageStyle(undefined, undefined, {}, true),
  "the linked page sheet matches the inline style with automatic navigation");
assert(!scaffoldPageStyle().includes("--mtrl-navigation-rail-pair"), "the plain inline style has no rail pair rule");
const linked = renderScaffold({ layout: "list-detail", "fixed-pane-width": 260 }, "", {
  styles: "link", cssBase: "/css", stylesheetUrl: () => "/custom-width.css",
});
assert(linked.includes('href="/css/scaffold-page.css"') && linked.includes('href="/custom-width.css"'));
assert(!linked.includes("<style"), "the opt-in writer keeps linked styles external");

// The packed package, as an app receives it: the policy set through the app's
// own import reaches the server subpath (the same module, not a second state),
// and the children go through it while the template, the page rule and the
// host's attributes do not. Node ESM, then one bundler's server build.
const fixture = await createPackageFixture();
const { directory, installed } = fixture;
const POLICY = `
import assert from "node:assert/strict";
assert.equal(typeof document, "undefined", "the server entry imports with no DOM");
const { configureHTML } = await import("material");
const { renderScaffold } = await import("material/components/scaffold/server");
const calls = [];
const strip = (html) => html.replace(/<template[\\s\\S]*?<\\/template>/gi, "").replace(/<style[\\s\\S]*?<\\/style>/gi, "");
configureHTML({ sanitize: (html) => { calls.push(html); return strip(html).replaceAll("SEED", "SANITISED"); } });
const authored = '<div slot="list">SEED</div>';
const out = renderScaffold({ layout: "list-detail" }, authored, { trustedChildren: '<article slot="detail">SEED trusted</article>' });
assert.deepEqual(calls, [authored], "the sanitiser saw the children once");
assert.ok(out.includes("SANITISED") && !out.includes(">SEED<"), "the children are what the sanitiser returned");
assert.ok(out.includes('<article slot="detail">SEED trusted</article>'), "trustedChildren are byte for byte as given");
assert.ok(out.includes('<template shadowrootmode="open">'), "the template is not policy output");
assert.ok(out.includes("position:static"), "the page rule is not policy output");
// The stand-in sanitiser against the default renderer's sink, same policy:
const { renderElement } = await import("material/ssr");
const composed = '<div slot="list">A</div><template><style>s</style></template>';
const element = renderElement("m-button", {}, composed);
const scaffold = renderScaffold({}, composed);
assert.ok(element.includes('<div slot="list">A</div>') && !element.includes("<template><style>"), "renderElement strips through the policy");
assert.ok(scaffold.includes('<div slot="list">A</div>') && !scaffold.includes("<template><style>"), "renderScaffold strips through the policy");
assert.ok(out.includes('<article slot="detail">SEED trusted</article>'), "composed output in trustedChildren stays intact");
console.log("ok packed policy");
`;
const nodeScript = join(directory, "policy.mjs");
const bundleEntry = join(directory, "policy-bundle.ts");
const bundleOut = join(directory, "policy-bundle.mjs");
await writeFile(nodeScript, POLICY);
await writeFile(bundleEntry, POLICY.replace('assert.equal(typeof document, "undefined", "the server entry imports with no DOM");', ""));
await run(["node", nodeScript], directory);
const bundled = await Bun.build({ entrypoints: [bundleEntry], target: "node", format: "esm", outdir: directory, naming: "policy-bundle.mjs", packages: "bundle" });
assert(bundled.success, String(bundled.logs));
await run(["node", bundleOut], directory);
const writerEntry = join(directory, "writer.ts");
await writeFile(writerEntry, `
import "material/components/scaffold/server";
import assert from "node:assert/strict";
const writer = globalThis[Symbol.for("mtrl.scaffold.ssr")];
assert.equal(typeof writer?.root, "function", "a bare server import registers its root writer");
assert.equal(typeof globalThis[Symbol.for("mtrl.ssr")], "undefined", "the writer loads no default bridge");
assert(writer.root({ pane: "detail" }).includes('data-pane="detail"'));
`);
const writerBundle = await Bun.build({
  entrypoints: [writerEntry], target: "node", format: "esm", outdir: directory, naming: "writer.mjs",
});
assert(writerBundle.success, String(writerBundle.logs));
await run(["node", writerBundle.outputs[0]!.path], directory);

const { build: viteBuild } = await import("vite");
const viteWriter = async (name: string): Promise<string> => {
  const result = await viteBuild({
    root: directory, configFile: false, envFile: false, logLevel: "error",
    ssr: { noExternal: ["material"] },
    build: {
      ssr: writerEntry, write: false, minify: false,
      rolldownOptions: { cwd: directory, output: { codeSplitting: false } },
    },
  });
  assert(!("on" in result), "Unexpected Vite watcher");
  const chunks = (Array.isArray(result) ? result : [result]).flatMap(output =>
    output.output.filter(chunk => chunk.type === "chunk"));
  assert.equal(chunks.length, 1, "the writer test is one server chunk");
  const output = join(directory, name);
  await writeFile(output, chunks[0]!.code);
  return output;
};
await run(["node", await viteWriter("writer-vite.mjs")], directory);

// The installed manifest is a scratch copy. Removing the declaration must
// drop the import when a bundler honors sideEffects.
const manifestFile = join(installed, "package.json");
const manifestText = readFileSync(manifestFile, "utf8");
const manifest = JSON.parse(manifestText) as { sideEffects: string[] };
const effect = "**/components/scaffold/server.js";
assert(manifest.sideEffects.includes(effect));
try {
  manifest.sideEffects = manifest.sideEffects.filter(path => path !== effect);
  await writeFile(manifestFile, JSON.stringify(manifest));
  const withoutEffect = await viteWriter("writer-vite-without-effect.mjs");
  await assert.rejects(run(["node", withoutEffect], directory), /a bare server import registers its root writer/);
} finally {
  await writeFile(manifestFile, manifestText);
}
console.log("ok writer registration: Bun and Vite/Rolldown keep the bare import; Vite removes it without sideEffects");

const shipped = readFileSync(join(installed, "dist/components/scaffold/server.js"));
console.log(`ok packed policy: Node ESM and a bundled server build; dist/components/scaffold/server.js ${shipped.length} B raw / ${gzipSync(shipped, { level: 9 }).length} B gzip, its own policy read included`);
console.log(`ok scaffold server package: rejects the tag under two prefixes, implementation absent from ${WITHOUT.length} default files, its own entry renders`);
