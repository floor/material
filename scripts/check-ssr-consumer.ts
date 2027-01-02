#!/usr/bin/env bun
// scripts/check-ssr-consumer.ts
/** Build first. Exercise only the installed tarball, without runtime dependencies. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { build } from "vite";
import ts from "typescript";
import { createPackageFixture, run } from "./package-fixture";

const fixture = await createPackageFixture();
const { directory, installed, pack } = fixture;
const artifacts = resolve("analysis/ssr-consumer");
await mkdir(artifacts, { recursive: true });
try {
  const manifest = await Bun.file(join(installed, "package.json")).json();
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), [], "No runtime dependencies");
  // types, then workerd, then worker, then browser. Export-object order is the match order.
  // A consumer that sets worker gets the server entry even when browser is also set.
  const ssrExport = (file: string) => ({
    types: `./dist/ssr/${file}.d.ts`,
    workerd: `./dist/ssr/${file}.js`,
    worker: `./dist/ssr/${file}.js`,
    browser: "./dist/ssr/browser.js",
    node: `./dist/ssr/${file}.js`,
    default: `./dist/ssr/${file}.js`,
  });
  const ssrPaths: Record<string, string> = {
    "./ssr": "index",
    "./ssr/react": "react",
    "./ssr/svelte": "svelte",
    "./ssr/vue": "vue",
    "./ssr/solid": "solid",
  };
  for (const [key, file] of Object.entries(ssrPaths)) {
    assert.deepEqual(manifest.exports[key], ssrExport(file), key);
    assert.deepEqual(Object.keys(manifest.exports[key]), ["types", "workerd", "worker", "browser", "node", "default"], key);
  }
  assert.deepEqual(manifest.exports["./ssr/host"], {
    types: "./dist/ssr/host.d.ts",
    workerd: "./dist/ssr/host.js",
    worker: "./dist/ssr/host.js",
    browser: "./dist/ssr/host-browser.js",
    node: "./dist/ssr/host.js",
    default: "./dist/ssr/host.js",
  }, "./ssr/host");
  assert.deepEqual(Object.keys(manifest.exports["./ssr/host"]), ["types", "workerd", "worker", "browser", "node", "default"], "./ssr/host");
  const files = pack.files.filter((file: { path: string }) => file.path.startsWith("dist/ssr/"));
  assert.deepEqual(files.map((file: { path: string }) => file.path).sort(), [
    "dist/ssr/browser.js", "dist/ssr/host-browser.js", "dist/ssr/host.d.ts", "dist/ssr/host.js",
    "dist/ssr/index.d.ts", "dist/ssr/index.js", "dist/ssr/react.d.ts", "dist/ssr/react.js",
    "dist/ssr/solid.d.ts", "dist/ssr/solid.js", "dist/ssr/svelte.d.ts", "dist/ssr/svelte.js", "dist/ssr/vue.d.ts", "dist/ssr/vue.js",
  ]);
  console.log("Packed SSR files:");
  console.table(files);
  assert.match(await Bun.file(join(installed, "dist/ssr/index.js")).text(), /Bundled dependency notices\n[\s\S]*linkedom@/);

  const smoke = join(directory, "server.mjs");
  await writeFile(smoke, String.raw`
    import assert from 'node:assert/strict';
    import * as ssr from 'material/ssr';
    assert.deepEqual(Object.keys(ssr).sort(), ['renderElement', 'serverStylesheet']);
    const html = ssr.renderElement('m-button', { variant: 'filled' }, 'Save');
    assert.match(html, /<template shadowrootmode="open"/);
    assert.match(html, /<style>[^<]+<\/style>/);
    assert.match(html, /\.mtrl-button/);
    assert.match(html, /Save/);
    console.log(html.slice(0, 300));
  `);
  for (const runtime of ["node", "bun"]) {
    const version = (await run([runtime, "--version"])).trim();
    if (runtime === "node") assert.match(version, /^v22\./, "Run with Node 22, as in CI");
    console.log(`${runtime} ${version}: ${(await run([runtime, smoke], directory)).trim()}`);
  }
  const sizeProbe = join(directory, "observe-size.mjs");
  await writeFile(sizeProbe, `import assert from "node:assert/strict";
    import { observeSize } from "material/core/breakpoints";
    import * as root from "material";
    import * as core from "material/core";
    const size = observeSize();
    const unsubscribe = size.on("change", () => assert.fail("measured on the server"));
    await Promise.resolve();
    assert.equal(size.get(), null);
    unsubscribe();
    size.destroy();
    size.destroy();
    assert.equal("observeSize" in root || "observeSize" in core, false);
  `);
  for (const runtime of ["node", "bun"]) await run([runtime, sizeProbe], directory);
  console.log("The packed breakpoint observer is inert on Node and Bun.");

  // workerd or worker is listed before browser, so either one wins over browser.
  // Node still has its own node condition; the added conditions are what an edge bundler sets.
  for (const condition of ["workerd", "worker"]) {
    console.log(`${condition}+browser: ${(await run(["node", `--conditions=${condition}`, "--conditions=browser", smoke], directory)).trim()}`);
  }

  const resolveSmoke = join(directory, "resolve.mjs");
  await writeFile(resolveSmoke, String.raw`
    import assert from 'node:assert/strict';
    import { fileURLToPath } from 'node:url';
    const mode = process.argv[2];
    const specs = {
      'material/ssr': 'index.js',
      'material/ssr/react': 'react.js',
      'material/ssr/svelte': 'svelte.js',
      'material/ssr/vue': 'vue.js',
      'material/ssr/solid': 'solid.js',
    };
    for (const [spec, file] of Object.entries(specs)) {
      const resolved = fileURLToPath(import.meta.resolve(spec));
      const expected = mode === 'browser' ? 'browser.js' : file;
      assert.ok(resolved.endsWith('/dist/ssr/' + expected), spec + ' -> ' + resolved);
      if (mode === 'browser') {
        const module = await import(spec);
        assert.throws(() => module.renderElement('m-button'), { message: 'material/ssr is server-only' });
        assert.throws(() => module.serverStylesheet(), { message: 'material/ssr is server-only' });
      }
    }
    const hostResolved = fileURLToPath(import.meta.resolve('material/ssr/host'));
    const expectedHost = mode === 'browser' ? 'host-browser.js' : 'host.js';
    assert.ok(hostResolved.endsWith('/dist/ssr/' + expectedHost), 'material/ssr/host -> ' + hostResolved);
    console.log(mode);
  `);
  const resolverRows: Array<{ conditions: string[]; mode: string }> = [
    { conditions: [], mode: "server" },
    { conditions: ["browser", "node"], mode: "browser" },
    { conditions: ["workerd", "browser"], mode: "server" },
    { conditions: ["worker", "browser"], mode: "server" },
    { conditions: ["not-a-real-runtime"], mode: "server" },
  ];
  for (const runtime of ["node", "bun"]) for (const row of resolverRows) {
    await run([runtime, ...row.conditions.map(condition => `--conditions=${condition}`), resolveSmoke, row.mode], directory);
    console.log(`${runtime}: all five SSR paths resolve under [${row.conditions.join(", ") || "ordinary"}]`);
  }

  // The declaration is self-contained, with exactly the five public names.
  const declaration = join(installed, "dist/ssr/index.d.ts");
  const hostDeclaration = join(installed, "dist/ssr/host.d.ts");
  const program = ts.createProgram([declaration, hostDeclaration], {
    strict: true, noEmit: true, types: [], lib: ["lib.es2022.d.ts"],
    module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
  });
  const source = program.getSourceFile(declaration)!;
  const hostSource = program.getSourceFile(hostDeclaration)!;
  const checker = program.getTypeChecker();
  assert.deepEqual(checker.getExportsOfModule(checker.getSymbolAtLocation(source)!).map(s => s.name).sort(),
    ["RenderAttributes", "RenderOptions", "ServerElement", "renderElement", "serverStylesheet"]);
  assert.deepEqual(checker.getExportsOfModule(checker.getSymbolAtLocation(hostSource)!).map(s => s.name).sort(),
    ["ReactHostResult", "ServerHostInput", "SolidHostResult", "SvelteHostInput", "SvelteHostResult", "VueHostResult", "renderReactHost", "renderSolidHost", "renderSvelteHost", "renderVueHost"]);
  assert.equal(ts.getPreEmitDiagnostics(program).length, 0, "SSR declarations must work without DOM or linkedom types");
  const types = join(directory, "types.ts");
  await writeFile(types, `
    import { renderElement, serverStylesheet, type RenderAttributes, type RenderOptions, type ServerElement } from 'material/ssr';
    import { renderReactHost, renderSolidHost, renderSvelteHost, renderVueHost, type ReactHostResult, type ServerHostInput, type SolidHostResult, type SvelteHostInput, type SvelteHostResult, type VueHostResult } from 'material/ssr/host';
    const attributes: RenderAttributes = { variant: 'filled' };
    const spec = {
      name: 'skeleton',
      styles: ['skeleton'],
      create: () => ({ element: {}, destroy() {} }),
    };
    const css: string = serverStylesheet(spec, { skeleton: '.mtrl-skeleton{display:block}' });
    const foreign: ServerElement = { spec, cssBase: '/addons', css };
    const hostInput: ServerHostInput<string> = { element: foreign, attributes: { lines: 2 }, children: 'hi' };
    const hostResult: ReactHostResult<string> = renderReactHost(hostInput);
    const solidResult: SolidHostResult<string> = renderSolidHost(hostInput);
    const vueResult: VueHostResult<string> = renderVueHost(hostInput);
    const svelteInput: SvelteHostInput<() => void> = { element: foreign, attributes: { lines: 2 }, children: () => {}, slots: [['actions', () => {}]] };
    const svelteResult: SvelteHostResult<() => void> = renderSvelteHost(svelteInput);
    const options: RenderOptions = { styles: 'link', cssBase: '/css', elements: [foreign] };
    const inlineOptions: RenderOptions = { styles: 'inline', elements: [foreign] };
    const html: string = renderElement('m-button', attributes, 'Save', options);
    const inlineHtml: string = renderElement('m-button', attributes, 'Save', inlineOptions);
    void html;
    void inlineHtml;
    void hostResult;
    void solidResult;
    void vueResult;
    void svelteResult;
    // @ts-expect-error link mode requires cssBase
    renderElement('m-button', {}, '', { styles: 'link' });
  `);
  const dtsPaths: Record<string, string> = { ...ssrPaths, "./ssr/host": "host" };
  for (const mode of ["NodeNext", "Bundler"]) {
    console.log(await run(["node", resolve("node_modules/typescript/bin/tsc"), types, "--noEmit", "--strict",
      "--module", mode === "NodeNext" ? mode : "ESNext", "--moduleResolution", mode,
      "--target", "ES2022", "--lib", "ES2022", "--typeRoots", join(directory, "empty-types")]));
    for (const row of resolverRows) for (const [key, file] of Object.entries(dtsPaths)) {
      const resolution = ts.resolveModuleName("material" + key.slice(1), types, {
        module: mode === "NodeNext" ? ts.ModuleKind.NodeNext : ts.ModuleKind.ESNext,
        moduleResolution: mode === "NodeNext" ? ts.ModuleResolutionKind.NodeNext : ts.ModuleResolutionKind.Bundler,
        customConditions: row.conditions,
      }, ts.sys, undefined, undefined, ts.ModuleKind.ESNext).resolvedModule;
      assert.equal(resolution?.resolvedFileName, join(installed, "dist/ssr", file + ".d.ts"), `${mode} ${key} [${row.conditions}]`);
    }
    console.log(`${mode}: all six SSR declarations resolve under all five condition sets`);
  }

  const browserSmoke = join(directory, "browser.mjs");
  await writeFile(browserSmoke, `
    import assert from 'node:assert/strict';
    import { renderElement, serverStylesheet } from 'material/ssr';
    import { renderReactHost, renderSolidHost, renderSvelteHost, renderVueHost } from 'material/ssr/host';
    assert.throws(() => renderElement('m-button'), { message: 'material/ssr is server-only' });
    assert.throws(() => serverStylesheet(), { message: 'material/ssr is server-only' });
    const attrs = { lines: 2 };
    const element = { spec: { name: 'skeleton', styles: ['skeleton'], create: () => ({ element: {}, destroy() {} }) } };
    const host = renderReactHost({ element, attributes: attrs, children: 'hi' });
    assert.equal(host.rendered, false);
    assert.equal(host.tag, 'm-skeleton');
    assert.equal(host.attributes, attrs);
    assert.equal(host.children, 'hi');
    assert.equal(host.shadow, undefined);
    const solidHost = renderSolidHost({ element, attributes: attrs, children: 'hi' });
    assert.equal(solidHost.rendered, false);
    assert.equal(solidHost.tag, 'm-skeleton');
    assert.equal(solidHost.attributes, attrs);
    assert.equal(solidHost.children, 'hi');
    assert.equal('shadow' in solidHost, false);
    const vueHost = renderVueHost({ element, attributes: attrs, children: 'hi' });
    assert.equal(vueHost.rendered, false);
    assert.equal(vueHost.tag, 'm-skeleton');
    assert.equal(vueHost.attributes, attrs);
    assert.equal(vueHost.children, 'hi');
    assert.equal(vueHost.html, undefined);
    assert.equal(vueHost.pending, undefined);
    const slots = [['actions', () => {}]];
    const svelteHost = renderSvelteHost({ element, attributes: attrs, children: 'hi', slots });
    assert.equal(svelteHost.rendered, false);
    assert.equal(svelteHost.tag, 'm-skeleton');
    assert.equal(svelteHost.attributes, attrs);
    assert.equal(svelteHost.children, 'hi');
    assert.equal(svelteHost.slots, slots);
    assert.equal(svelteHost.shadow, undefined);
  `);
  // browser is listed before node, so browser wins when both are set.
  await run(["node", "--conditions=browser", "--conditions=node", browserSmoke], directory);

  for (const [name, code, specifier] of [
    ["side-effect", 'import "material/ssr"; console.log("browser import is safe");', "material/ssr"],
    ["react-side-effect", 'import "material/ssr/react"; console.log("browser import is safe");', "material/ssr/react"],
    ["solid-side-effect", 'import "material/ssr/solid"; console.log("browser import is safe");', "material/ssr/solid"],
    ["svelte-side-effect", 'import "material/ssr/svelte"; console.log("browser import is safe");', "material/ssr/svelte"],
    ["vue-side-effect", 'import "material/ssr/vue"; console.log("browser import is safe");', "material/ssr/vue"],
    ["call", 'import { renderElement } from "material/ssr"; export { renderElement };', "material/ssr"],
  ]) {
    const entry = join(directory, `${name}.js`);
    await writeFile(entry, code);
    const loaded = new Set<string>();
    let resolved = "";
    const result = await build({
      root: directory, configFile: false, envFile: false, logLevel: "error",
      plugins: [{
        name: "assert-ssr-boundary",
        enforce: "pre",
        async resolveId(id, importer) {
          if (id !== specifier) return;
          const resolution = await this.resolve(id, importer, { skipSelf: true });
          assert(resolution);
          resolved = resolution.id;
          assert.equal(resolved, join(installed, "dist/ssr/browser.js"));
          return resolution;
        },
        load(id) {
          loaded.add(id);
          assert(!/linkedom|\/ssr\/(?!browser\.js)/.test(id), `Server module reached Vite: ${id}`);
        },
      }],
      build: { write: false, minify: true, lib: { entry, formats: ["es"] } },
    });
    assert(!("on" in result));
    const chunks = (Array.isArray(result) ? result : [result]).flatMap(result => result.output)
      .filter(output => output.type === "chunk");
    const output = chunks.map(chunk => chunk.code).join("\n");
    assert(resolved, "Vite must actually resolve the stub");
    if (name === "call") assert(loaded.has(resolved), "Vite must load the called stub");
    assert.doesNotMatch(output, /linkedom|DOMParser|shadowrootdelegatesfocus|SSR element nesting/);
    const path = join(artifacts, `${name}.js`);
    await writeFile(path, output);
    if (name === "call") {
      assert.match(output, /material\/ssr is server-only/);
      const stub = await import(path + `?check=${Date.now()}`);
      assert.throws(() => stub.renderElement("m-button"), { message: "material/ssr is server-only" });
    }
    console.log(`Vite ${name}: ${specifier} -> ${resolved}; ${Buffer.byteLength(output)} bytes, no linkedom`);
  }

  {
    const hostEntry = join(directory, "host-browser.js");
    await writeFile(hostEntry, 'import { renderReactHost, renderSolidHost, renderSvelteHost, renderVueHost } from "material/ssr/host"; export { renderReactHost, renderSolidHost, renderSvelteHost, renderVueHost };');
    let hostResolved = "";
    const hostResult = await build({
      root: directory, configFile: false, envFile: false, logLevel: "error",
      plugins: [{
        name: "assert-host-browser",
        enforce: "pre",
        async resolveId(id, importer) {
          if (id !== "material/ssr/host") return;
          const resolution = await this.resolve(id, importer, { skipSelf: true });
          assert(resolution);
          hostResolved = resolution.id;
          assert.equal(hostResolved, join(installed, "dist/ssr/host-browser.js"));
          return resolution;
        },
        load(id) {
          assert(!/linkedom|\/ssr\/(?!host-browser\.js)/.test(id), `Server module reached Vite via host: ${id}`);
        },
      }],
      build: { write: false, minify: true, lib: { entry: hostEntry, formats: ["es"] } },
    });
    assert(!("on" in hostResult));
    const hostChunks = (Array.isArray(hostResult) ? hostResult : [hostResult]).flatMap(item => item.output)
      .filter(output => output.type === "chunk");
    const hostOutput = hostChunks.map(chunk => chunk.code).join("\n");
    assert(hostResolved, "Vite must resolve material/ssr/host to host-browser.js");
    assert.doesNotMatch(hostOutput, /linkedom|DOMParser|data-mtrl-ssr|mtrl\.ssr/);
    console.log(`Vite host: material/ssr/host -> ${hostResolved}; ${Buffer.byteLength(hostOutput)} bytes, inert pass-through`);
  }

  // Framework peers stay external. This check does not install them.
  const frameworkPeers = ["react", "react-dom", "vue", "svelte", "solid-js"];
  const externalFrameworkPeers = /^(?:react|react-dom|vue|svelte|solid-js)(?:\/.*)?$/;
  const bundleSsr = async (
    name: string,
    code: string,
    expected: Record<string, string>,
    conditions: string[] | undefined,
  ): Promise<string> => {
    const entry = join(directory, `${name}.mjs`);
    await writeFile(entry, code);
    const resolved = new Map<string, string>();
    const loaded = new Set<string>();
    const result = await build({
      root: directory, configFile: false, envFile: false, logLevel: "error",
      plugins: [{
        name: "assert-ssr-condition",
        enforce: "pre",
        async resolveId(id, importer, options: { ssr?: boolean }) {
          if (!(id in expected) || !options?.ssr) return;
          const resolution = await this.resolve(id, importer, { skipSelf: true });
          assert(resolution, `${name} ${id}`);
          resolved.set(id, resolution.id);
          assert.equal(resolution.id, join(installed, "dist/ssr", expected[id]), `${name} ${id}`);
          return resolution;
        },
        load(id) { loaded.add(id); },
      }],
      ssr: {
        target: "webworker",
        noExternal: ["material"],
        external: frameworkPeers,
        ...(conditions ? { resolve: { conditions } } : {}),
      },
      build: { ssr: entry, write: false, minify: false, rollupOptions: { external: externalFrameworkPeers } },
    });
    assert(!("on" in result));
    const chunks = (Array.isArray(result) ? result : [result]).flatMap(item => item.output)
      .filter(output => output.type === "chunk");
    assert.equal(resolved.size, Object.keys(expected).length, `${name} resolved ${resolved.size}`);
    for (const path of resolved.values()) assert(loaded.has(path), `${name}: actually loaded ${path}`);
    return chunks.map(chunk => chunk.code).join("\n");
  };

  const allEntries = Object.fromEntries(Object.entries(ssrPaths).map(([key, file]) => ["material" + key.slice(1), file + ".js"]));
  const allImports = Object.keys(allEntries).map(specifier => `import ${JSON.stringify(specifier)};`).join("\n");

  // Webworker defaults include browser and not workerd/worker, so the stub still wins
  // until the consumer sets those conditions on ssr.resolve.conditions.
  const stubBundle = await bundleSsr(
    "webworker-default",
    allImports + '\nexport { renderElement } from "material/ssr";',
    Object.fromEntries(Object.keys(allEntries).map(specifier => [specifier, "browser.js"])),
    undefined,
  );
  assert.match(stubBundle, /material\/ssr is server-only/);
  assert.doesNotMatch(stubBundle, /linkedom/);

  const renderEntry = String.raw`
    import { renderElement } from 'material/ssr';
    const html = renderElement('m-button', { variant: 'filled' }, 'Save');
    if (!html.includes('<template shadowrootmode="open"')) throw new Error('no declarative root');
    if (!html.includes('Save')) throw new Error('no label');
    console.log(html);
  `;
  const workerBundle = await bundleSsr(
    "workerd-worker",
    renderEntry,
    { "material/ssr": "index.js" },
    ["workerd", "worker", "browser"],
  );
  assert.doesNotMatch(workerBundle, /material\/ssr is server-only/);
  assert.match(workerBundle, /linkedom|shadowrootmode/);
  const workerOut = join(artifacts, "workerd-worker.mjs");
  await writeFile(workerOut, workerBundle);
  const rendered = (await run(["node", workerOut])).trim();
  assert.match(rendered, /<template shadowrootmode="open"/);
  assert.match(rendered, /Save/);
  console.log(`Vite workerd+worker resolver bundle: Node control rendered ${rendered.length} chars; ssr-worker:check owns real workerd execution`);

  const adapterBundle = await bundleSsr(
    "workerd-adapters",
    [
      'import "material/ssr/react";',
      'import "material/ssr/svelte";',
      'import "material/ssr/vue";',
      'import "material/ssr/solid";',
    ].join("\n"),
    {
      "material/ssr/react": "react.js",
      "material/ssr/svelte": "svelte.js",
      "material/ssr/vue": "vue.js",
      "material/ssr/solid": "solid.js",
    },
    ["workerd", "worker", "browser"],
  );
  assert.doesNotMatch(adapterBundle, /material\/ssr is server-only/);
  assert.doesNotMatch(adapterBundle, /__vite-optional-peer-dep:/);
  for (const peer of ["react-dom/server", "svelte/server", "vue/server-renderer", "solid-js/web"]) {
    assert.match(adapterBundle, new RegExp(peer), `adapterBundle retains external ${peer}`);
  }

  const hostStubBundle = await bundleSsr(
    "webworker-default-host",
    'export { renderReactHost, renderSolidHost, renderSvelteHost, renderVueHost } from "material/ssr/host";',
    { "material/ssr/host": "host-browser.js" },
    undefined,
  );
  assert.doesNotMatch(hostStubBundle, /linkedom|data-mtrl-ssr|mtrl\.ssr/);

  const hostWorkerBundle = await bundleSsr(
    "workerd-host",
    'export { renderReactHost, renderSolidHost, renderSvelteHost, renderVueHost } from "material/ssr/host";',
    { "material/ssr/host": "host.js" },
    ["workerd", "worker", "browser"],
  );
  assert.match(hostWorkerBundle, /data-mtrl-ssr/);
  assert.match(hostWorkerBundle, /mtrl\.ssr/);
  assert.doesNotMatch(hostWorkerBundle, /linkedom|material\/ssr is server-only/);

  // An unknown condition falls through to default, which is the server entry.
  const matrixEntries = { ...allEntries, "material/ssr/host": "host.js" };
  const matrixImports = `${allImports}\nexport { renderReactHost, renderSolidHost, renderSvelteHost, renderVueHost } from "material/ssr/host";`;
  for (const condition of ["workerd", "worker", "not-a-real-runtime"]) {
    const fallbackBundle = await bundleSsr(
      `matrix-${condition}`, matrixImports, matrixEntries,
      condition === "not-a-real-runtime" ? [condition] : [condition, "browser"],
    );
    assert.doesNotMatch(fallbackBundle, /material\/ssr is server-only/);
    assert.match(fallbackBundle, /linkedom|shadowrootmode/);
    assert.match(fallbackBundle, /data-mtrl-ssr/);
  }
  console.log("ssr-consumer: packed Node/Bun rendering, declarations, browser isolation and worker conditions passed");
} finally {
  await fixture.cleanup();
}
