import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { recordCatalogueInputs, recordCatalogueSourceOutput, recordCatalogueSourceOutputs, type CatalogueInputGraph } from "./catalogue-input-graph";
import * as sass from "sass";
import {
  componentStyles, fullOnlyStyles, themeStyles, standaloneThemes, baseStyles, baseElementsStyles, baseLiteStyles, typographyStyles, typographyDependencies, utilityStyles, breakpointStyles,
  contrastStyle, resolveStyleDependencies, optionalStyleProfiles, standaloneStyles,
} from "./style-manifest";
import { compileBreakpointProfile } from "./generate-breakpoints";
import { BREAKPOINT_DEFAULTS } from "../src/core/layout/breakpoint-defaults.generated";
import { chunkGraph } from "./size";
import { preupgradeSheet } from "../src/elements/styles";
import { SCAFFOLD_HOST_STYLES, scaffoldPageRules } from "../src/components/scaffold/element";
import { filledSmallRoundCss } from "./button-style-profile";
import { profileStyleModule } from "./optional-style-profiles";
import { bottomAppBarToolbarCss, bottomAppBarToolbarStyle, bottomAppBarToolbarDependencies } from "./bottom-app-bar-toolbar-style";

/** Same string as `styleLayerOrder`. The pre-upgrade check and its test name this. */
export function cascadeLayerOrder(): string {
  return styleLayerOrder();
}

/** JS identifier for a style entry in `dist/elements/styles.js`. */
export function styleIdentifier(name: string): string {
  return `s_${name.replace(/-/g, "_")}`;
}

/** JS module for one element stylesheet. It registers shadow CSS and nothing else. */
export function elementStyleModule(name: string, _css: string, imports: string[], deferred: readonly string[] = []): string {
  const id = styleIdentifier(name);
  return imports.map(dependency => `import "./${dependency}.js";`).join("\n") +
    `\nimport { registerStyles${deferred.length ? ", registerDeferredStyle" : ""}, ${id} } from "../styles.js";\n` +
    `registerStyles({ ${JSON.stringify(name)}: ${id} });\n` +
    deferred.map(dependency => `registerDeferredStyle(${JSON.stringify(dependency)}, () => import("./${dependency}.js"));\n`).join("");
}

/**
 * JS module for a deferred element stylesheet: it holds its own CSS text so the
 * shared styles.js a page imports does not carry it, and keeps its dependencies.
 */
export function deferredElementStyleModule(name: string, css: string, imports: string[]): string {
  return imports.map(dependency => `import "./${dependency}.js";`).join("\n") +
    `\nimport { registerStyles } from "../styles.js";\n` +
    `registerStyles({ ${JSON.stringify(name)}: ${JSON.stringify(css)} });\n`;
}

/** The opt-in entries of a style manifest that ask for a shadow stylesheet module. */
export function shadowOptIns(styles: Readonly<Record<string, { optIn?: boolean; shadow?: boolean }>>): string[] {
  return Object.keys(styles).filter(name => styles[name]!.optIn === true && styles[name]!.shadow === true);
}

/**
 * JS module for an opt-in entry's shadow stylesheet. Unlike `elementStyleModule`
 * it holds the CSS text itself: `elements/styles.js` never carries it.
 */
export function optInElementStyleModule(name: string, css: string): string {
  return `import { registerStyles } from "../styles.js";\nregisterStyles({ ${JSON.stringify(name)}: ${JSON.stringify(css)} });\n`;
}

/**
 * The MD2 look's module: the sheet as a string, the shadow adoption runtime,
 * and the document sheet import. A page that imports `material/styles/md2`
 * gets the document rules with the import and, for the elements, the same
 * rules adopted into the shadow roots of hosts flagged `data-style="md2"`.
 * Nothing here runs unless the module is imported.
 */
export function md2StyleModule(css: string): string {
  return `import "./md2.css";

/** The MD2 sheet, as text: the same rules the document file carries. */
export const md2Css = ${JSON.stringify(css)};

const adopt = (root) => {
  if (root.adoptedStyleSheets.includes(sheet)) return;
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
};

const sheet = (() => {
  if (typeof CSSStyleSheet === "undefined" || !("replaceSync" in CSSStyleSheet.prototype)) return null;
  try {
    const next = new CSSStyleSheet();
    next.replaceSync(md2Css);
    return next;
  } catch {
    return null;
  }
})();

/**
 * Adopts the MD2 sheet into one element's shadow root, flagged or not: the
 * caller decides which hosts it wants. Idempotent, and a no-op on a host
 * without a shadow root yet.
 */
export function applyMd2(host) {
  const root = host.shadowRoot;
  if (!root) return;
  if (sheet) {
    adopt(root);
    return;
  }
  if (root.querySelector("style[data-md2]")) return;
  const style = host.ownerDocument.createElement("style");
  style.setAttribute("data-md2", "");
  style.textContent = md2Css;
  root.append(style);
}

const scan = () => {
  for (const host of document.querySelectorAll('[data-style="md2"]')) applyMd2(host);
};

const observe = () => {
  scan();
  // A host upgrades after it is in the page (its shadow root arrives in
  // connectedCallback), so the observer runs the scan again on every change.
  new MutationObserver(scan).observe(document.documentElement, {
    subtree: true, childList: true, attributes: true, attributeFilter: ["data-style"],
  });
};

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", observe, { once: true });
  else observe();
}
`;
}

/** One pre-upgrade file: the banner and the rules in `@layer mtrl.preupgrade`. */
export function preupgradeStylesheet(rules: string, banner: string): string {
  return `${banner}\n${preupgradeSheet(rules)}\n`;
}

/** Which part of `create-theme-contrast` a compilation emits. See `$contrast-emit`. */
export type ContrastEmit = "all" | "preference" | "explicit" | "none";

export function sassOptions(): sass.StringOptions<"sync"> {
  return { loadPaths: [resolve("src/styles")], style: "compressed", logger: sass.Logger.silent };
}

/**
 * The prelude that compiles a sheet in the direction-arms form: the physical
 * side plus a direction arm instead of the logical inline insets and corner
 * radii (abstract/_emit.scss, abstract/_direction.scss). Only the artefacts a
 * consumer's bundler takes through a CSS pipeline are compiled this way —
 * `dist/styles.css` and `dist/styles/<name>.css` — because those are the
 * sheets an older-target bundler lowers into `:lang()` arms that match a
 * language and never `dir="rtl"`. The elements' shadow sheets and the
 * pre-upgrade rules are adopted by the runtime as-is and keep the logical
 * properties, which mirror on the computed direction alone.
 */
export function directionArmsPrelude(): string {
  return `@use "abstract/emit" as arms-config with ($direction-arms: true);\n`;
}

/**
 * The cascade-layer prelude on every `material/styles/*` asset, including
 * `styles/contrast`. Pre-upgrade is first: a file that only opens
 * `@layer mtrl.preupgrade` and is parsed earlier stays first, because this
 * statement appends the names it does not yet know. The same string in
 * whichever asset loads first locks the order. A `themes/<name>-contrast`
 * file is unlayered and does not declare this order, so it cannot place
 * another layer ahead of pre-upgrade.
 */
export function styleLayerOrder(): string {
  // Opt-in entries (`material/styles/listbox`) are selective-only: they are not
  // in the full stylesheet, so their layer joins the order only when their own
  // sheet is loaded, and no default asset's declared order moves.
  const selective = Object.keys(componentStyles).filter(name => !componentStyles[name].optIn);
  const layers = ["preupgrade", "base", "utilities", ...resolveStyleDependencies(selective)];
  return `@layer ${layers.map(layer => `mtrl.${layer}`).join(",")};`;
}

/** Theme rules from the base live in `mtrl.base`. Contrast uses that same layer. */
export function inBaseLayer(css: string): string {
  return `${styleLayerOrder()}@layer mtrl.base{${css}}`;
}

/**
 * Compile selective sources. `preference` keeps standard roles and the
 * `prefers-contrast` block; `explicit` is not used here (that sheet is only
 * the contrast block: `compileExplicitContrast`).
 */
export function compileThemeSources(sources: string[], emit: ContrastEmit = "all"): string {
  return compileTheme(sources, emit).css;
}

function compileTheme(sources: string[], emit: ContrastEmit): sass.CompileResult {
  const config = directionArmsPrelude() + (emit === "all" ? ""
    : `@use "themes/base-theme" as contrast-config with ($contrast-emit: ${emit});\n`);
  const body = sources.map((source, i) => `@use "${source}" as entry${i};`).join("\n");
  return sass.compileString(config + body, sassOptions());
}

function recordStyleInputs(
  graph: CatalogueInputGraph, output: string, compiled: sass.CompileResult,
): void {
  const inputs = compiled.loadedUrls.filter(url => url.protocol === "file:").map(url => fileURLToPath(url));
  recordCatalogueInputs(graph.members, `dist/${output}`, inputs);
  // Shared Sass partials (_variables, _functions, any @use) change the compiled
  // output of every sheet that loads them; fingerprint each loaded source
  // against this output, not only the entry partial, and record the source's
  // own member change.
  recordCatalogueSourceOutputs(graph, output, inputs, compiled.css);
  for (const input of inputs) {
    recordCatalogueInputs(graph.members, relative(process.cwd(), input).split(sep).join("/"), [input]);
  }
}

/**
 * Record the shipped `material/src/styles/elements` index entry
 * (src/styles/elements/_index.scss) against its own compiled output. Only the
 * index source is fingerprinted here, not every partial it imports: each
 * partial keeps its own per-element outputs, so an unrelated partial edit is
 * not explained by the combined sheet changing.
 */
export function recordPreupgradeIndexOutput(graph: CatalogueInputGraph, source: string, css: string): void {
  recordCatalogueInputs(graph.members, source, [source]);
  recordCatalogueSourceOutput(graph, "elements/preupgrade.css", source, css);
}

const CONTRAST_MARKER = "// contrast roles: generated, do not edit";

/** The explicit `data-theme-contrast` rules of one theme, and not its standard roles. */
export function compileExplicitContrast(name: string): string {
  const source = readFileSync(`src/styles/themes/_${name}.scss`, "utf8");
  const at = source.indexOf(CONTRAST_MARKER);
  if (at < 0) throw new Error(`${name} has no contrast block`);
  const scss = `@use "themes/base-theme" as * with ($contrast-emit: explicit);\n${source.slice(at)}`;
  return sass.compileString(scss, sassOptions()).css;
}

/** Verify CSS dependencies against all retained modules. An optional sheet may
 * be absent only when its modules are reached exclusively through import().
 */
async function validateRuntimeDependencies(outdir: string) {
  const missing = new Set<string>();
  const scratch = await mkdtemp(join(tmpdir(), "mtrl-style-dependencies-"));
  try {
    for (const [name, entry] of Object.entries(componentStyles)) {
      const provided = new Set(resolveStyleDependencies([name]));
      if (entry.embedded?.length) {
        const { loadedUrls } = compileTheme([entry.source], "all");
        const loaded = new Set(loadedUrls.map(url => fileURLToPath(url)));
        for (const child of entry.embedded) {
          const sheet = componentStyles[child];
          assert(sheet?.optIn && !sheet.dependencies.length, `${child} must be a self-contained opt-in sheet`);
          const path = resolve("src/styles", sheet.source.replace(/\/([^/]+)$/, "/_$1.scss"));
          assert(loaded.has(path), `${name} must include the embedded ${child} partial`);
          provided.add(child);
        }
      }
      const optional = new Set(resolveStyleDependencies(
        [...provided].flatMap(style => componentStyles[style]!.optionalDependencies ?? []),
      ));
      const split = optional.size > 0;
      // A source map records retained modules, including deferred ones.
      const result = await Bun.build({
        entrypoints: [resolve(outdir, "components", name, "index.js")],
        target: "browser", format: "esm", minify: true, sourcemap: "external",
        ...(split ? { splitting: true, outdir: join(scratch, name) } : {}),
      });
      assert(result.success, `Cannot check ${name}: ${result.logs}`);
      const maps = result.outputs.filter(output => output.kind === "sourcemap");
      assert(maps.length, `Missing dependency information for ${name}`);
      const chunks = result.outputs.filter(output => output.path.endsWith(".js"));
      const graph = split ? await chunkGraph(chunks) : undefined;
      assert(typeof graph !== "string", `Cannot check the ${name} chunk graph: ${graph}`);
      const deferred = new Set(graph?.deferred);
      const sharedLeaves = new Set(entry.sharedLeaves ?? []);
      for (const map of maps) {
        const { sources } = await map.json() as { sources: string[] };
        const optionalChunk = deferred.has(map.path.replace(/\.map$/, ""));
        for (const source of sources) {
          const absolute = split ? resolve(dirname(map.path), source) : resolve(source);
          const parts = relative(resolve(outdir), absolute).split(sep);
          if (parts[0] !== "components" || parts[1] === name || provided.has(parts[1]!)) continue;
          if (sharedLeaves.has(parts.slice(1).join("/").replace(/\.[cm]?[jt]s$/, ""))) continue;
          if (optionalChunk && optional.has(parts[1]!)) continue;
          missing.add(`${name} uses ${parts[1]} at runtime but its CSS dependency is missing`);
        }
      }
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  assert.equal(missing.size, 0, [...missing].join("\n"));
}

export async function buildStyles(outdir: string, banner: string, graph?: CatalogueInputGraph) {
  resolveStyleDependencies(Object.keys(componentStyles));
  await validateRuntimeDependencies(outdir);
  const options = sassOptions();
  // The shipped numeric defaults are generated from the same Sass map that
  // compiles the CSS; drift stops the build rather than shipping two profiles.
  const breakpointProfile = compileBreakpointProfile();
  assert.deepEqual([...breakpointProfile.tuple], [...BREAKPOINT_DEFAULTS], "generated breakpoint defaults differ from the Sass breakpoint map; run scripts/generate-breakpoints.ts");
  const full = sass.compileString(directionArmsPrelude() + await readFile("src/styles/main.scss", "utf8"), options);

  // Use Sass's parsed dependency graph, not text matching, to detect manifest drift.
  const loaded = full.loadedUrls.map(url => relative(resolve("src/styles"), fileURLToPath(url)).split(sep).join("/"));
  const components = loaded.filter(path => path.startsWith("components/")).sort();
  const declared = [...new Set(Object.values(componentStyles).filter(entry => !entry.optIn)
    .flatMap(entry => [entry.source, ...(entry.embedded ?? []).map(name => componentStyles[name]!.source)])), ...fullOnlyStyles]
    .map(source => source.replace(/\/([^/]+)$/, "/_$1.scss")).sort();
  assert.deepEqual(components, declared, "Component CSS manifest differs from the full stylesheet");
  const themes = loaded.filter(path => path.startsWith("themes/") && !["themes/_index.scss", "themes/_base-theme.scss"].includes(path)).sort();
  assert.deepEqual(themes, themeStyles.map(name => `themes/_${name}.scss`).sort(), "Theme CSS manifest differs from the full stylesheet");

  async function emit(path: string, sources: string[], dependencies: string[] = [], contrast: ContrastEmit = "all") {
    const compiled = compileTheme(sources, contrast);
    const { css } = compiled;
    if (graph) recordStyleInputs(graph, `${path}.css`, compiled);
    if (path.startsWith("styles/")) {
      if (graph) {
        // Sass determines which stylesheet pair exists. Its content does not
        // drive changes to the generated module's manifest dependency imports.
        recordCatalogueInputs(graph.addedMembers, `dist/${path}.js`, graph.members.get(`dist/${path}.css`) ?? []);
      }
      const name = path.slice("styles/".length);
      // Vite can hoist shared CSS ahead of (or after) its consumer. Declare the
      // same cascade order in EVERY asset so the first loaded asset establishes
      // it, even when the base asset is loaded later. App CSS stays unlayered.
      const order = styleLayerOrder();
      // Typography used to be part of the base file, so its rules stay in
      // mtrl.base. A new layer would change the order every sheet declares.
      // Base-lite is the base's theme-only sheet: it declares the same layer
      // order and emits into mtrl.base, so it can load before or after the
      // base without moving either sheet's rules.
      // Contrast is emitted separately, in that same layer (`emitExplicit`).
      const layer = name === "typography" || name === "base-lite" ? "base" : name === "base-elements" ? "base" : name === "breakpoints" ? "utilities" : name;
      await writeFile(`${outdir}/${path}.css`, `${banner}\n${order}@layer mtrl.${layer}{${css}}\n`);
      // JS module edges are deduplicated across entries. Nested CSS @imports
      // can be independently inlined by Vite and duplicate shared styles.
      await writeFile(`${outdir}/${path}.js`, dependencies.map(dependency => `import "./${dependency}.js";`).join("\n") +
        `\nimport "./${name}.css";\n`);
    } else {
      await writeFile(`${outdir}/${path}.css`, `${banner}\n${css}\n`);
    }
  }
  // Explicit contrast sits in mtrl.base, the layer the base's theme rules use,
  // so load order against `styles/base` cannot put the two in different layers.
  // It does not import the base: within one layer, specificity decides.
  async function emitExplicit(path: string, theme: string, layered: boolean) {
    const css = compileExplicitContrast(theme);
    if (layered) {
      const name = path.slice("styles/".length);
      await writeFile(`${outdir}/${path}.css`, `${banner}\n${styleLayerOrder()}@layer mtrl.base{${css}}\n`);
      await writeFile(`${outdir}/${path}.js`, `\nimport "./${name}.css";\n`);
    } else {
      await writeFile(`${outdir}/${path}.css`, `${banner}\n${css}\n`);
    }
  }
  await mkdir(`${outdir}/styles`, { recursive: true });
  await mkdir(`${outdir}/themes`, { recursive: true });
  if (graph) {
    const fullInputs = full.loadedUrls.filter(url => url.protocol === "file:").map(url => fileURLToPath(url));
    recordCatalogueInputs(graph.members, "dist/styles.css", fullInputs);
    recordCatalogueSourceOutputs(graph, "styles.css", fullInputs, full.css);
    for (const input of fullInputs) {
      recordCatalogueInputs(graph.members, relative(process.cwd(), input).split(sep).join("/"), [input]);
    }
  }
  await writeFile(`${outdir}/styles.css`, `${banner}\n${full.css}\n`);
  // `import 'material/styles'` resolves through the types condition under NodeNext,
  // as the per-component entries do
  await writeFile(`${outdir}/styles.d.ts`, "export {};\n");
  await emit("styles/base", baseStyles, [], "preference");
  await emit("styles/base-elements", baseElementsStyles, [], "preference");
  // The opt-in theme-only base: no contrast modes, reset or ripple. It emits
  // the reduced-motion switch explicitly, because that part is not optional.
  await emit("styles/base-lite", baseLiteStyles, [], "none");
  await emit("styles/typography", typographyStyles, typographyDependencies);
  await emitExplicit(`styles/${contrastStyle}`, "baseline", true);
  await emit("styles/utilities", utilityStyles);
  await emit("styles/breakpoints", breakpointStyles);
  // The MD2 look: opt-in, unlayered, and its own asset. It is not part of the
  // full stylesheet or of any default entry, so a page that does not import it
  // ships no rule of it.
  const md2Css = sass.compileString(`@use "md2";`, options).css;
  await writeFile(`${outdir}/styles/md2.css`, `${banner}\n${md2Css}\n`);
  await writeFile(`${outdir}/styles/md2.js`, md2StyleModule(md2Css));
  await writeFile(`${outdir}/styles/md2.d.ts`, await readFile("src/styles/md2.ts", "utf8"));
  await writeFile(`${outdir}/styles/md2.css.d.ts`, "export {};\n");
  for (const [name, entry] of Object.entries(componentStyles)) {
    await emit(`styles/${name}`, [entry.source], entry.dependencies);
  }
  for (const [name, source] of Object.entries(standaloneStyles)) {
    await emit(`styles/${name}`, [source]);
  }
  for (const [name, entry] of Object.entries(optionalStyleProfiles)) {
    const general = await readFile(`${outdir}/styles/${entry.parent}.css`, "utf8");
    const projected = filledSmallRoundCss(general);
    await writeFile(`${outdir}/styles/${name}.css`, projected);
    await writeFile(`${outdir}/styles/${name}.js`, profileStyleModule(name, entry.dependencies));
    if (graph) {
      // A profile projects its parent sheet, so it carries every input and
      // compiler fingerprint of that parent.
      const inputs = graph.members.get(`dist/styles/${entry.parent}.css`) ?? [];
      recordCatalogueInputs(graph.members, `dist/styles/${name}.css`, inputs);
      recordCatalogueSourceOutputs(graph, `styles/${name}.css`, inputs, projected);
    }
  }
  const compatibilityCss = bottomAppBarToolbarCss(await readFile(`${outdir}/styles/bottom-app-bar.css`, "utf8"));
  await writeFile(`${outdir}/styles/${bottomAppBarToolbarStyle}.css`, compatibilityCss);
  await writeFile(`${outdir}/styles/${bottomAppBarToolbarStyle}.js`, profileStyleModule(bottomAppBarToolbarStyle, bottomAppBarToolbarDependencies));
  if (graph) {
    const inputs = graph.members.get("dist/styles/bottom-app-bar.css") ?? [];
    recordCatalogueInputs(graph.members, `dist/styles/${bottomAppBarToolbarStyle}.css`, inputs);
    recordCatalogueSourceOutputs(graph, `styles/${bottomAppBarToolbarStyle}.css`, inputs, compatibilityCss);
  }
  for (const name of [...themeStyles, ...standaloneThemes]) {
    await emit(`themes/${name}`, [`themes/${name}`], [], "preference");
    await emitExplicit(`themes/${name}-contrast`, name, false);
    // Theme stylesheets resolve through the package's types condition, as the
    // other stylesheet exports do.
    await writeFile(`${outdir}/themes/${name}.css.d.ts`, "export {};\n");
    await writeFile(`${outdir}/themes/${name}-contrast.css.d.ts`, "export {};\n");
  }
  await emitElementStyles(outdir, options, banner, graph);
}

/**
 * CSS for the elements' shadow roots, as modules that register it: importing
 * `material/elements/css/switch` registers the switch's CSS and its dependencies.
 * Emitted for the components that have an element; importing the module
 * also proves the elements import without a DOM.
 * The shadow base (`ripple`) is what the global base stylesheet gives a
 * component in light DOM and a shadow root does not inherit.
 *
 * For SSR, link in the browser's cascade order (`applyStyles` in
 * src/elements/define.ts adopts host, then ripple, then the spec's styles):
 * `hosts/<element>.css`, then `ripple.css`, then the dependencies in
 * `resolveStyleDependencies` order, then `<component>.css`. The resolver visits
 * dependencies before their component, matching the generated JS imports.
 *
 * Pre-upgrade rules (src/styles/elements) are not registered here. They ship
 * as `elements/preupgrade.css` and one `elements/preupgrade/<name>.css` per
 * spec name, each wrapped in `@layer mtrl.preupgrade`. `preupgradeStyles(prefix)`
 * in `elements/preupgrade.js` builds the whole sheet for another tag prefix.
 */
async function emitElementStyles(outdir: string, options: sass.StringOptions<"sync">, banner: string, graph?: CatalogueInputGraph) {
  const dir = `${outdir}/elements/css`;
  await mkdir(dir, { recursive: true });
  await mkdir(`${dir}/hosts`, { recursive: true });
  const { elements } = await import("../src/elements");
  const definition = await import("../src/elements/define");
  const { hostStyleText } = definition;
  const recordPreupgrade = graph && ((name: string, compiled: sass.CompileResult) => {
    const output = `elements/preupgrade/${name}.css`;
    recordStyleInputs(graph, output, compiled);
    const inputs = graph.members.get(`dist/${output}`) ?? [];
    recordCatalogueInputs(graph.members, "dist/elements/preupgrade.css", inputs);
    recordCatalogueInputs(graph.members, "dist/elements/styles.js", inputs);
  });
  const preupgrade = await preupgradeStyles(Object.values(elements).map(element => element.spec.name), options, recordPreupgrade);
  if (graph) {
    // The shipped `material/src/styles/elements` entry (elements/_index.scss)
    // gathers every pre-upgrade partial into the same rules as the combined
    // sheet. Record only that index source against its own compiled output, so
    // the identity gate sees it declared without fingerprinting every partial
    // it imports against the combined sheet.
    const index = sass.compileString('@use "elements";', options);
    recordPreupgradeIndexOutput(graph, "src/styles/elements/_index.scss", index.css);
  }
  const specs = Object.values(elements);
  const names = resolveStyleDependencies(specs.flatMap(element => [...element.spec.styles]));
  // A style an element can load later is its own leaf, not a literal in styles.js.
  const deferred = new Map<string, string[]>();
  for (const element of specs) {
    for (const name of element.spec.deferredStyles ?? []) {
      const owner = element.spec.styles.includes(element.spec.name) ? element.spec.name : element.spec.styles[element.spec.styles.length - 1]!;
      deferred.set(owner, [...(deferred.get(owner) ?? []), name]);
    }
  }
  const lazyStyles = new Set([...deferred.values()].flat());
  const styleExports: string[] = [];
  const write = async (name: string, source: string, imports: string[]) => {
    const compiled = sass.compileString(`@use "${source}";`, options);
    const { css } = compiled;
    const lazy = lazyStyles.has(name);
    if (graph) {
      const output = `elements/css/${name}`;
      recordStyleInputs(graph, `${output}.css`, compiled);
      const inputs = graph.members.get(`dist/${output}.css`) ?? [];
      recordCatalogueInputs(graph.members, `dist/${output}.js`, inputs);
      if (!lazy) recordCatalogueInputs(graph.members, "dist/elements/styles.js", inputs);
    }
    if (!lazy) styleExports.push(`export const ${styleIdentifier(name)} = ${JSON.stringify(css)};`);
    await writeFile(`${dir}/${name}.js`, lazy ? deferredElementStyleModule(name, css, imports) : elementStyleModule(name, css, imports, deferred.get(name)));
    await writeFile(`${dir}/${name}.css`, css);
  };
  await write("ripple", "utilities/ripple", []);
  // Only components that have an element, and what their CSS depends on.
  // A pre-upgrade partial belongs to a CSS module or to an element name.
  // The deprecated top app bar's and drawer's specs reuse their component
  // sheets under the new names, which have no sheet of their own.
  const elementNames = specs.map(element => element.spec.name);
  const missing = [...preupgrade.keys()].filter(name => !names.includes(name) && !elementNames.includes(name));
  assert.deepEqual(missing, [], "Pre-upgrade rules for an element without a CSS module");
  for (const name of names) await write(name, componentStyles[name].source, ["ripple", ...componentStyles[name].dependencies]);
  await writeFile(`${dir}/index.js`, names.map(name => `import "./${name}.js";`).join("\n") + "\n");
  await writeFile(`${dir}/index.d.ts`, "export {};\n");
  // An opt-in entry that asks for it gets a shadow stylesheet module too, for an
  // element outside the registry. The module holds its CSS text itself: the
  // text is not among the exports appended to elements/styles.js below, the
  // module is not imported by css/index.js (written above, from the registry's
  // names), and the entry has no pre-upgrade partial. Nothing carries it unless
  // an app imports `material/elements/css/<name>`.
  for (const name of shadowOptIns(componentStyles)) {
    const entry = componentStyles[name];
    const source = entry.shadowSource ?? entry.source;
    const compiled = sass.compileString(`@use "${source}";`, options);
    if (graph) {
      recordStyleInputs(graph, `elements/css/${name}.css`, compiled);
      recordCatalogueInputs(graph.addedMembers, `dist/elements/css/${name}.js`, graph.members.get(`dist/elements/css/${name}.css`) ?? []);
    }
    await writeFile(`${dir}/${name}.js`, optInElementStyleModule(name, compiled.css));
    await writeFile(`${dir}/${name}.css`, compiled.css);
  }
  if (graph) {
    const { elementModules } = await import("./element-modules");
    const registryInputs = graph.members.get("dist/elements/index.js") ?? [];
    recordCatalogueInputs(graph.members, "dist/elements/css/index.js", [
      ...registryInputs, ...elementModules.map(({ module }) => `src/elements/${module}.ts`),
    ]);
    for (const { name, module } of elementModules) {
      const spec = elements[name as keyof typeof elements].spec;
      recordCatalogueInputs(graph.members, `dist/elements/css/hosts/${spec.name}.css`, [
        `src/elements/${module}.ts`, ...graph.members.get("dist/elements/define.js") ?? [],
      ]);
    }
  }

  for (const element of Object.values(elements)) {
    const hostCss = hostStyleText(element.spec);
    await writeFile(`${dir}/hosts/${element.spec.name}.css`, hostCss);
  }
  if (graph) recordCatalogueInputs(graph.members, "dist/elements/css/hosts/scaffold.css", ["src/components/scaffold/element.ts"]);
  await writeFile(`${dir}/hosts/scaffold.css`, SCAFFOLD_HOST_STYLES);
  if (graph) recordCatalogueInputs(graph.members, "dist/elements/css/scaffold-page.css", ["src/components/scaffold/element.ts"]);
  await writeFile(`${dir}/scaffold-page.css`, scaffoldPageRules());

  // The standalone sheets stay scoped to one tag. The combined sheet can
  // share a single copy of the pre-upgrade rules for the two app bar names.
  const appBars = sass.compileString('@use "elements/app-bars";', options);
  if (graph) {
    const inputs = appBars.loadedUrls.filter(url => url.protocol === "file:").map(url => fileURLToPath(url));
    recordCatalogueInputs(graph.members, "dist/elements/preupgrade.css", inputs);
    recordCatalogueInputs(graph.members, "dist/elements/styles.js", inputs);
  }
  const all = [...preupgrade].map(([name, rules]) =>
    name === "app-bar" ? appBars.css : name === "top-app-bar" ? "" : rules).join("");
  styleExports.push(`export const preupgradeCss = ${JSON.stringify(all)};`);
  const stylesFile = `${outdir}/elements/styles.js`;
  await writeFile(stylesFile, `${await readFile(stylesFile, "utf8")}${styleExports.join("\n")}\n`);
  await mkdir(`${outdir}/elements/preupgrade`, { recursive: true });
  for (const [name, rules] of preupgrade) {
    await writeFile(`${outdir}/elements/preupgrade/${name}.css`, preupgradeStylesheet(rules, banner));
  }
  await writeFile(`${outdir}/elements/preupgrade.css`, preupgradeStylesheet(all, banner));
  // `import 'material/elements/preupgrade.css'` resolves through the types condition, as `material/styles` does
  await writeFile(`${outdir}/elements/preupgrade.css.d.ts`, "export {};\n");
  await writeFile(`${outdir}/elements/preupgrade.js`,
    `import { DEFAULT_PREFIX, preupgradeCss, preupgradeSheet } from "./styles.js";\n` +
    `/** The pre-upgrade stylesheet (elements/preupgrade.css) for a tag prefix, default "m". */\n` +
    `export const preupgradeStyles = (prefix = DEFAULT_PREFIX) => preupgradeSheet(preupgradeCss, [prefix]);\n`);
  // Shipped declarations carry signatures, not prose; the one handwritten
  // declaration follows the same rule as the compiler-emitted ones.
  await writeFile(`${outdir}/elements/preupgrade.d.ts`,
    `export declare const preupgradeStyles: (prefix?: string) => string;\n`);

  // Opt-in `m-` prefix shadow stylesheets (#1950): registers the default
  // element stylesheets and switches PREFIX to 'm'; `elements/styles.ts`
  // derives each `m-` shadow sheet on first use (0 extra CSS shipped).
  await writeFile(`${outdir}/elements/styles-m.js`,
    `import { setPrefix } from "../core/config.js";\n` +
    `import "./css/index.js";\n` +
    `setPrefix("m");\n`);
  await writeFile(`${outdir}/elements/styles-m.d.ts`, "export {};\n");
}

/** Partials in src/styles/elements that are shared, not an element's. */
const SHARED_PREUPGRADE = ["app-bars", "config", "field", "index", "shared-app-bar", "shared-drawer"];

/**
 * Each element's pre-upgrade rules (src/styles/elements/_<name>.scss), by
 * name. Every element has them, and every partial is an element's or shared.
 */
export async function preupgradeStyles(
  names: string[], options: sass.StringOptions<"sync">, recordInputs?: (name: string, compiled: sass.CompileResult) => void,
): Promise<Map<string, string>> {
  const partials = (await readdir("src/styles/elements"))
    .map(file => /^_(.+)\.scss$/.exec(file)?.[1])
    .filter((name): name is string => !!name && !SHARED_PREUPGRADE.includes(name));
  assert.deepEqual([...partials].sort(), [...names].sort(), "Pre-upgrade partials differ from the elements");
  const rules = new Map<string, string>();
  for (const name of names) {
    const compiled = sass.compileString(`@use "elements/${name}";`, options);
    recordInputs?.(name, compiled);
    const { css } = compiled;
    // Non-ASCII output would start with a byte order mark, which breaks the
    // first selector once the rules are concatenated.
    assert(/^[\x20-\x7e\n]*$/.test(css), `Pre-upgrade CSS for ${name} is not printable ASCII`);
    rules.set(name, css);
  }
  return rules;
}
