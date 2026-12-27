#!/usr/bin/env bun
/**
 * The framework adapters tree-shake: importing one component from
 * `material/react`, `material/vue`, `material/solid` or `material/svelte` ships that
 * component's element and CSS, and the adapter's runtime, not the library.
 *
 * Measured on the packed package, installed the way an app installs it, so
 * the published `sideEffects` list is what the bundler reads. The framework
 * is external. Budget: a component's adapter import is within ADAPTER_MARGIN
 * of its element's import (`define*` from `material/elements` and its CSS
 * modules), and two components ship only those two. Every component with Bun;
 * the switch and the pair with Vite (Rolldown) too.
 *
 * The element and the adapter sides come out of ONE minified split build
 * with the two entries, so the code they share is one chunk with one set of
 * shortened names on both sides: over = brotli(shared + adapter entry) -
 * brotli(shared + element entry), and a delta carries the adapter's own cost,
 * not the name noise of two independent minified builds.
 *
 * Measured with brotli (quality 11, what a CDN serves), not gzip: a gate on
 * deltas between bundles of very different sizes must not depend on gzip's
 * 32 KB window.
 *
 * Build first:
 *   bun run build && bun run adapters:size
 */
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import type { BunPlugin } from "bun";
import { compile } from "svelte/compiler";
import { build as viteBuild, type Plugin, type Rolldown } from "vite";

import { createPackageFixture } from "./package-fixture";
import { elementModules, pascal } from "./element-modules";

/**
 * The adapter's own runtime (create.ts or runtime.js) and wrapper, brotli
 * bytes, on top of the element. The limit stays 1,700.
 */
const ADAPTER_MARGIN = 1700;

const FRAMEWORKS = [
  { dir: "react", component: pascal },
  { dir: "vue", component: (name: string) => `M${pascal(name)}` },
  { dir: "solid", component: pascal },
  { dir: "svelte", component: pascal },
] as const;
const EXTERNAL = /^(react|react-dom|vue|solid-js|svelte)(\/|$)/;
const BUN_EXTERNAL = ["react", "react/*", "react-dom", "react-dom/*", "vue", "solid-js", "solid-js/*", "svelte", "svelte/*"];

const svelteForBun: BunPlugin = {
  name: "svelte",
  setup(build) {
    build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
      contents: compile(await Bun.file(path).text(), { filename: path, generate: "client" }).js.code,
      loader: "js",
    }));
  },
};
const svelteForVite: Plugin = {
  name: "svelte",
  transform(code, id) {
    if (id.endsWith(".svelte")) return compile(code, { filename: id, generate: "client" }).js.code;
  },
};

const brotli = (code: string): number =>
  brotliCompressSync(code, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;

/**
 * One minified Bun split build of the two entries. A side is the brotli of
 * its entry output plus every chunk reachable from it, so what the two
 * entries share is one chunk with one set of names on both sides and the
 * difference carries only the side's own code.
 */
export const splitSizesBun = async (elementPath: string, adapterPath: string): Promise<[number, number]> => {
  const result = await Bun.build({
    entrypoints: [elementPath, adapterPath], splitting: true, minify: true, target: "browser",
    plugins: [svelteForBun], external: BUN_EXTERNAL,
  });
  assert(result.success, result.logs.map(String).join("\n"));
  const outputs = await Promise.all(result.outputs.map(async (output) => ({
    name: output.path.replace(/^.*(\/+)/, ""),
    text: await output.text(),
  })));
  const known = new Set(outputs.map((output) => output.name));
  // The artifact carries no import list; a split output keeps its chunk
  // specifiers as string literals, which name the graph's edges.
  const edgesOf = (output: { name: string; text: string }): string[] =>
    [...output.text.matchAll(/["'](\.[^"']*\.js)["']/g)]
      .map((match) => match[1]!.replace(/^(?:\.\/)+/, ""))
      .filter((name) => known.has(name));
  const side = (entryFile: string): number => {
    const entryName = entryFile.replace(/^(?:.*\/)+/, "");
    const start = outputs.find((output) => output.name === entryName);
    assert(start, `no Bun output for ${entryFile}`);
    const seen = new Set<string>();
    const stack = [entryName];
    while (stack.length) {
      const name = stack.pop()!;
      if (seen.has(name)) continue;
      seen.add(name);
      const output = outputs.find((candidate) => candidate.name === name)!;
      for (const imported of edgesOf(output)) stack.push(imported);
    }
    return brotli([...seen].map((name) => outputs.find((candidate) => candidate.name === name)!.text).join(""));
  };
  return [side(elementPath), side(adapterPath)];
};

/** The same split measurement through Vite (Rolldown): a side is its entry
 * chunk plus every chunk reachable through the imports the bundler names. */
export const splitSizesVite = async (elementPath: string, adapterPath: string): Promise<[number, number]> => {
  const output = (await viteBuild({
    root: process.cwd(), logLevel: "silent", configFile: false, plugins: [svelteForVite],
    build: {
      write: false, minify: true,
      rollupOptions: { input: [elementPath, adapterPath], external: (id: string) => EXTERNAL.test(id) },
    },
  })) as Rolldown.RolldownOutput | Rolldown.RolldownOutput[];
  const chunks = (Array.isArray(output) ? output : [output]).flatMap((o) => o.output).filter((o): o is Rolldown.OutputChunk => o.type === "chunk");
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const side = (entryFile: string): number => {
    const entry = chunks.find((chunk) => chunk.isEntry && (chunk.facadeModuleId?.endsWith(entryFile.split("/").pop()!) || chunk.name === entryFile.split("/").pop()!.replace(/\.[^.]*$/, "")));
    assert(entry, `no entry chunk for ${entryFile}`);
    const seen = new Set<string>();
    const stack = [entry.fileName];
    while (stack.length) {
      const fileName = stack.pop()!;
      if (seen.has(fileName)) continue;
      seen.add(fileName);
      const chunk = byName.get(fileName);
      if (chunk) for (const imported of chunk.imports) if (byName.has(imported)) stack.push(imported);
    }
    return brotli([...seen].map((fileName) => byName.get(fileName)!.code).join(""));
  };
  return [side(elementPath), side(adapterPath)];
};

const elementImport = (names: string[]): string => {
  const picked = elementModules.filter((element) => names.includes(element.name));
  const styles = [...new Set(picked.flatMap((element) => element.styles))];
  const defines = picked.map((element) => `define${pascal(element.name)}`);
  return `${styles.map((style) => `import "material/elements/css/${style}";`).join("\n")}
import { ${defines.join(", ")} } from "material/elements";
console.log(${defines.join(", ")});`;
};

const adapterImport = (framework: (typeof FRAMEWORKS)[number], names: string[]): string => {
  const components = names.map(framework.component);
  return `import { ${components.join(", ")} } from "material/${framework.dir}";
console.log(${components.join(", ")});`;
};

if (import.meta.main) {
  const fixture = await createPackageFixture();
  const { directory } = fixture;
  let entries = 0;
  const entry = async (code: string): Promise<string> => {
    const path = join(directory, `entry-${entries++}.js`);
    await writeFile(path, code);
    return path;
  };

  const failures: string[] = [];
  const verify = (label: string, adapter: number, element: number): string => {
    const over = adapter - element;
    if (over > ADAPTER_MARGIN) failures.push(`${label}: ${adapter} B brotli, ${over} B over the element's ${element} B (margin ${ADAPTER_MARGIN})`);
    return `${String(adapter).padStart(8)} ${`${over >= 0 ? "+" : ""}${over}`.padStart(7)}`;
  };

  try {
    console.log(`\n${"component".padEnd(20)}${"element".padStart(9)}${FRAMEWORKS.map((f) => f.dir.padStart(16)).join("")}   (brotli B, and over the element; one split build per column)`);
    for (const { name } of elementModules) {
      const cells: string[] = [];
      let elementBase = 0;
      for (const framework of FRAMEWORKS) {
        const [element, adapter] = await splitSizesBun(await entry(elementImport([name])), await entry(adapterImport(framework, [name])));
        elementBase ||= element;
        cells.push(verify(`${framework.dir} ${name} (Bun)`, adapter, element));
      }
      console.log(`${name.padEnd(20)}${String(elementBase).padStart(9)}${cells.join("")}`);
    }

    const pair = ["switch", "button"];
    const pairCells = [];
    let pairBase = 0;
    for (const framework of FRAMEWORKS) {
      const [element, adapter] = await splitSizesBun(await entry(elementImport(pair)), await entry(adapterImport(framework, pair)));
      pairBase ||= element;
      pairCells.push(verify(`${framework.dir} ${pair.join(" + ")} (Bun)`, adapter, element));
    }
    console.log(`${pair.join(" + ").padEnd(20)}${String(pairBase).padStart(9)}${pairCells.join("")}`);

    for (const names of [["switch"], pair]) {
      const cells = [];
      let base = 0;
      for (const framework of FRAMEWORKS) {
        const [element, adapter] = await splitSizesVite(await entry(elementImport(names)), await entry(adapterImport(framework, names)));
        base ||= element;
        cells.push(verify(`${framework.dir} ${names.join(" + ")} (Vite)`, adapter, element));
      }
      console.log(`${`${names.join(" + ")} (Vite)`.padEnd(20)}${String(base).padStart(9)}${cells.join("")}`);
    }
  } finally {
    await fixture.cleanup();
  }

  if (failures.length) {
    console.error(`\n${failures.length} adapter import(s) over budget:\n  ${failures.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`\nadapters: every component's import is within ${ADAPTER_MARGIN} B brotli of its element's`);
}
