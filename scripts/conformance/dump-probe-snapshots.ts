import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { parseArgs } from "node:util";
import { entries } from "./entries";
import { colourProbeTheme } from "./colour-probe-theme";
import { SHAPE_PROBE_PX, ELEVATION_PROBE_SHADOW, shapeProbeMarkers } from "./probe-theme-manifest";

const { values } = parseArgs({
  options: {
    "styles-dir": { type: "string" },
    out: { type: "string" },
    components: { type: "string" },
    case: { type: "string" },
    cases: { type: "string" },
    control: { type: "boolean" },
    "colour-probe": { type: "boolean" },
    "shape-probe": { type: "boolean" },
  },
});
const styles = values["styles-dir"];
const out = values.out;
if (!styles || !out || !isAbsolute(styles) || !isAbsolute(out) || (values.case && values.cases) || (values.control && (values["colour-probe"] || values["shape-probe"]))) {
  throw new Error("Usage: bun run scripts/conformance/dump-probe-snapshots.ts --styles-dir=<absolute> --out=<absolute> [--components=button,select] [--case=<fragment> | --cases=<JSON>]");
}
const picked = values.components?.split(",") ?? [...entries.keys()];
if (picked.some(component => !entries.has(component)) || new Set(picked).size !== picked.length) {
  throw new Error("Pick unique canonical component names from conformance/entries.ts");
}
if (!await Bun.file(join(styles, "styles.css")).exists()) throw new Error("The probe build has no styles.css");
const cssFiles = (await readdir(styles, { recursive: true })).filter(file => file.endsWith(".css")).sort();
const css = await Promise.all(cssFiles.map(async file => ({
  file, sha256: createHash("sha256").update(await Bun.file(join(styles, file)).bytes()).digest("hex"),
})));
const source = await Bun.file(join(styles, "source-hash")).text().catch(() => null);
const digest = (map: Readonly<Record<string, string>>) =>
  createHash("sha256").update(JSON.stringify(map)).digest("hex");
const colour = values["colour-probe"] && {
  hexByRole: colourProbeTheme.hexByRole,
  sha256: digest(colourProbeTheme.hexByRole),
};
const shape = values["shape-probe"] && { valueByRole: SHAPE_PROBE_PX, sha256: digest(SHAPE_PROBE_PX) };
const variables = Object.fromEntries([
  ...(colour ? Object.entries(colour.hexByRole).map(([role, hex]) => [`--mtrl-sys-color-${role}`, hex]) : []),
  ...(shape ? shapeProbeMarkers().map(({ property, value }) => [property, value]) : []),
]);
const filter = values.case !== undefined ? [`--case=${values.case}`] : values.cases !== undefined ? [`--cases=${values.cases}`] : [];
await mkdir(out, { recursive: true });
const scratch = process.env.TMPDIR;
if (!scratch || !isAbsolute(scratch)) throw new Error("Set TMPDIR to the private absolute scratch directory");
const staging = await mkdtemp(join(scratch, "material-probe-snapshot."));
let failed = false;

try {
  for (const component of picked) {
    const raw = join(staging, `${component}.jsonl`);
    const captured = Bun.spawn([process.execPath, join(import.meta.dir, entries.get(component)! + ".ts"), ...filter], {
      env: {
        ...process.env,
        MATERIAL_CONFORMANCE_SNAPSHOT_FILE: raw,
        MATERIAL_CONFORMANCE_PROBE_STYLES: styles,
        MATERIAL_CONFORMANCE_PROBE_VARIABLES: JSON.stringify(variables),
      },
      stdout: "ignore", stderr: "inherit",
    });
    const timer = setTimeout(() => captured.kill("SIGTERM"), 900_000);
    const exit = await captured.exited.finally(() => clearTimeout(timer));
    let caseCount = 0;
    const destination = join(out, `${component}.json`);
    const temporary = join(staging, `${component}.json`);
    const stream = createWriteStream(temporary, { flags: "wx" });
    const write = async (text: string) => { if (!stream.write(text)) await once(stream, "drain"); };
    const header = JSON.stringify({
      schema: 1, component, fixture: entries.get(component), engine: "chromium",
      selection: { fragment: values.case ?? null, cases: values.cases ? JSON.parse(values.cases) : null },
      theme: { kind: values.control ? "control" : "probe", source: source?.trim() ?? null, css,
        ...(colour && { colour }), ...(shape && { shape }),
        ...(!values.control && { elevation: { valueByRole: ELEVATION_PROBE_SHADOW, scope: "stock", sha256: digest(ELEVATION_PROBE_SHADOW) } }),
      },
    });
    await write(header.slice(0, -1) + ',"cases":[\n');
    if (await Bun.file(raw).exists()) {
      const lines = createInterface({ input: createReadStream(raw), crlfDelay: Infinity });
      for await (const line of lines) {
        if (line) await write((caseCount++ ? ",\n" : "") + line);
      }
    }
    const complete = exit === 0 && caseCount > 0;
    await write(`\n],"caseCount":${caseCount},"complete":${complete},"exit":${exit}}\n`);
    stream.end();
    await once(stream, "finish");
    await rename(temporary, complete ? destination : join(out, `${component}.partial.json`));
    console.log(`${component}: ${caseCount} chromium cases (${complete ? "complete" : "partial"})`);
    failed ||= !complete;
  }
} finally {
  await rm(staging, { recursive: true, force: true });
}
if (failed) process.exitCode = 1;
