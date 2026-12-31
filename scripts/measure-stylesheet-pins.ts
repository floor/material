import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { RenderAttributes } from "../src/ssr";

type Baseline = {
  buildInputs?: Record<string, string>;
  sources?: Record<string, string>;
  sourceOptions?: { loadPaths: string[] };
  ssr?: { rows: { tag: string; attributes: RenderAttributes; children: string }[] };
};

/** Only the inputs named by the fixture belong to this measurement. */
export async function measureBuildInputs(root: string, baseline: Baseline, stampTime?: number) {
  const inputs: Record<string, string> = {};
  for (const path of Object.keys(baseline.buildInputs ?? {})) {
    if (!/^(?:bun\.lock|scripts\/[\w./-]+\.ts)$/.test(path) || path.split("/").includes("..")) {
      throw new Error(`Invalid Sass build input ${path}`);
    }
    const file = resolve(root, path);
    if (stampTime !== undefined && (await stat(file)).mtimeMs > stampTime) {
      throw new Error(`${path} is newer than dist/source-hash. Run \`bun run build\` before \`release:prepare\` measures.`);
    }
    inputs[path] = createHash("sha256").update(await readFile(file)).digest("hex");
  }
  return inputs;
}

/** Expanded Sass entries. The combined pin measurement owns main. */
export async function measureSassSources(root: string, baseline: Baseline) {
  const sass = await import("sass");
  const loadPaths = (baseline.sourceOptions?.loadPaths ?? ["src/styles"]).map(path => resolve(root, path));
  const sources: Record<string, string> = {};
  for (const entry of Object.keys(baseline.sources ?? {})) {
    if (entry === "main") continue;
    const css = sass.compileString(`@use "${entry}";`, { loadPaths, style: "expanded", logger: sass.Logger.silent }).css;
    sources[entry] = createHash("sha256").update(css).digest("hex");
  }
  return sources;
}

/** Hash the same fixture rows from a fresh build or the installed tarball. */
export async function measureSsrModes(baseline: Baseline, modulePath: string) {
  if (!baseline.ssr?.rows.length) throw new Error("Missing SSR fixture rows");
  const { renderElement } = await import(pathToFileURL(modulePath).href) as typeof import("../src/ssr");
  const modes = { inline: "", link: "" };
  const random = Math.random;
  Math.random = () => 0.123456;
  try {
    for (const mode of ["inline", "link"] as const) {
      const hash = createHash("sha256");
      for (const row of baseline.ssr.rows) {
        const html = renderElement(row.tag, row.attributes, row.children,
          mode === "link" ? { styles: "link", cssBase: "/assets/css" } : {});
        hash.update(row.tag + "\0").update(html).update("\0");
      }
      modes[mode] = hash.digest("hex");
    }
  } finally {
    Math.random = random;
  }
  return modes;
}
