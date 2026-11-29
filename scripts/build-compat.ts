import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import * as sass from "sass";
import { sassOptions } from "./build-styles";
import { recordCatalogueInputs, recordCatalogueSourceOutput, type CatalogueInputGraph } from "./catalogue-input-graph";

export const compatRuntimeFile = "compat/3.16.js";
export const compatCssFile = "elements/css/compat-3.16.css";
export const compatElementFile = "elements/css/compat-3.16.js";
export const compatFiles = [compatCssFile, compatElementFile, compatRuntimeFile] as const;

export async function buildCompat(outdir: string, banner: string, graph?: CatalogueInputGraph): Promise<void> {
  const source = "src/styles/compat/_3.16.scss";
  const result = sass.compileString('@use "compat/3.16" as migration;', sassOptions());
  const css = `${banner}\n${result.css}\n`;
  const js = `import "../../${compatRuntimeFile}";\n` +
    'import { registerStyles } from "../styles.js";\n' +
    `registerStyles({ "compat-3.16": ${JSON.stringify(result.css)} });\n`;
  const outputs = {
    [compatCssFile]: css,
    [compatElementFile]: js,
    [`${compatCssFile}.d.ts`]: "export {};\n",
    [compatElementFile.replace(/\.js$/, ".d.ts")]: "export {};\n",
  };
  const inputs = result.loadedUrls.filter(url => url.protocol === "file:").map(url => fileURLToPath(url));
  for (const [file, text] of Object.entries(outputs)) {
    await writeFile(`${outdir}/${file}`, text);
    if (graph) {
      recordCatalogueInputs(graph.addedMembers, `dist/${file}`, inputs);
      recordCatalogueSourceOutput(graph, `dist/${file}`, source, text);
    }
  }
}
