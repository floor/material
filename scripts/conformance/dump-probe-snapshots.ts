import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { parseArgs } from "node:util";
import { entries as matrixFixtures } from "./entries";
import { colourProbeTheme } from "./colour-probe-theme";
import { SHAPE_PROBE_PX, ELEVATION_PROBE_SHADOW, shapeProbeMarkers } from "./probe-theme-manifest";

// The scroll field is a fixture of the TimePicker package. Its standalone
// evidence is available to the probe binder without adding a published row.
const entries = new Map([...matrixFixtures, ["scroll-field", "scroll-field"]]);

const { values } = parseArgs({
  options: {
    plan: { type: "boolean" },
    "expect-plan": { type: "string" },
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
const picked = values.components?.split(",") ?? [...entries.keys()];
if (picked.some(component => !entries.has(component)) || new Set(picked).size !== picked.length) {
  throw new Error("Pick unique canonical component names from conformance/entries.ts");
}
if (values.case !== undefined && values.cases !== undefined) throw new Error("Use one fixture-case filter");
const filter = values.case !== undefined ? [`--case=${values.case}`] : values.cases !== undefined ? [`--cases=${values.cases}`] : [];
const fixtureCommand = (component: string) => [process.execPath, join(import.meta.dir, entries.get(component)! + ".ts"), ...filter];

type PlanPage = { component: string; fixture: string; count: number; cases: Array<{ id: string; state: string }> };
if (values.plan) {
  const pages: PlanPage[] = [];
  for (const component of picked) {
    const child = Bun.spawn(fixtureCommand(component), {
      env: { ...process.env, MATERIAL_CONFORMANCE_SNAPSHOT_PLAN: "1" },
      stdout: "pipe", stderr: "inherit",
    });
    const timer = setTimeout(() => child.kill("SIGTERM"), 30_000);
    const [exit, output] = await Promise.all([child.exited, new Response(child.stdout).text()]).finally(() => clearTimeout(timer));
    if (exit !== 0) throw new Error(`Could not enumerate fixture cases for ${component}`);
    const cases = JSON.parse(output) as PlanPage["cases"];
    pages.push({ component, fixture: entries.get(component)!, count: cases.length, cases });
  }
  console.log(JSON.stringify({ pages, pageCount: pages.length, caseCount: pages.reduce((total, page) => total + page.count, 0) }, null, 2));
  process.exit(0);
}

const styles = values["styles-dir"];
const out = values.out;
if (!styles || !out || !isAbsolute(styles) || !isAbsolute(out) ||
  (values.control && (values["colour-probe"] || values["shape-probe"]))) {
  throw new Error("Use --plan to enumerate cases or supply absolute --styles-dir and --out for a capture");
}
const expected = values["expect-plan"]
  ? (await Bun.file(values["expect-plan"]).json() as { pages: PlanPage[] }).pages : undefined;
if (expected) {
  if (expected.length !== picked.length || picked.some(component => !expected.some(page => page.component === component))) {
    throw new Error("The requested pages differ from the capture plan");
  }
  for (const page of expected) {
    if (page.fixture !== entries.get(page.component) || !page.count || new Set(page.cases.map(row => row.id)).size !== page.count ||
      page.cases.length !== page.count) throw new Error(`Invalid capture plan for ${page.component}`);
  }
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
await mkdir(out, { recursive: true });
const scratch = process.env.TMPDIR;
if (!scratch || !isAbsolute(scratch)) throw new Error("Set TMPDIR to the private absolute scratch directory");
const staging = await mkdtemp(join(scratch, "material-probe-snapshot."));
let failed = false;

try {
  for (const component of picked) {
    const raw = join(staging, `${component}.jsonl`);
    const captured = Bun.spawn(fixtureCommand(component), {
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
    const planned = expected?.find(page => page.component === component);
    const pending = new Map(planned?.cases.map(({ id, state }) => [id, state]));
    let planMatches = true;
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
        if (!line) continue;
        if (planned) {
          const { id, state } = JSON.parse(line) as { id: string; state: string };
          if (pending.get(id) !== state) {
            console.error(`${component}: unexpected or repeated snapshot case ${id} (${state})`);
            planMatches = false;
          }
          pending.delete(id);
        }
        await write((caseCount++ ? ",\n" : "") + line);
      }
    }
    if (pending.size) console.error(`${component}: missing snapshot cases ${JSON.stringify([...pending.keys()])}`);
    const complete = exit === 0 && caseCount > 0 && planMatches && pending.size === 0;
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
