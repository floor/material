import { isAbsolute, join, resolve } from "node:path";
import { entries } from "./entries";
import { resolveFixtureConcurrency } from "./concurrency";

const start = (entry: string, args: string[], stdout: "inherit" | "pipe") => Bun.spawn({
  cmd: [process.execPath, join(import.meta.dir, `${entry}.ts`), ...args],
  stdout,
  stderr: "inherit",
});

const root = resolve(import.meta.dir, "../..");

// What a component fixture reads: everything else on its command line is
// ignored, so an unknown flag must stop the run before a wrong-engine proof
// looks green (#1632).
const KNOWN_COMPONENT_FLAGS = new Set([
  "--webkit", "--firefox", "--reduced-motion", "--behavior", "--matrix-behavior", "--frames", "--waves",
]);
const KNOWN_COMPONENT_OPTIONS = "--case=<substring> --cases=<json array of ids> --viewport-width=<px>";
const [command, ...args] = process.argv.slice(2);
if (!command || command === "--help") {
  console.log(`Usage:
  bun run conformance --list
  bun run conformance --matrix [--check] [--components=id,id] [--jobs=n]
  bun run conformance --matrix --components=id,id --preview=/absolute/path.json [--chromium]
  bun run conformance --matrix --export
  bun run conformance --matrix --migrate
  bun run conformance --matrix --verify-cutover BASE_SHA
  bun run conformance <component> [--webkit] [--case=<substring>]
  bun run conformance all [--webkit]
  bun run conformance tokens <component> [--json | --files] [--only=TokenFile,...]

See scripts/conformance/README.md for setup and component-specific probes.`);
} else if (command === "--matrix") {
  if (args.length === 1 && args[0] === "--migrate") {
    const { migrateMatrix } = await import("./matrix-migrate");
    await migrateMatrix(root);
  } else if (args.length === 2 && args[0] === "--verify-cutover") {
    const { verifyMatrixCutover } = await import("./matrix-migrate");
    await verifyMatrixCutover(root, args[1]);
  } else if (args.length === 1 && args[0] === "--export") {
    const { checkMatrixProvenance, provenanceFailure } = await import("../check-matrix-provenance");
    const { matrixJson, readMatrix } = await import("./matrix-store");
    const provenance = await checkMatrixProvenance(root);
    if (provenance.ok === false) throw new Error(provenanceFailure(provenance.reason));
    await Bun.write(Bun.stdout, matrixJson(await readMatrix(root)));
  } else {
    const selections = args.filter(arg => arg.startsWith("--components="));
    const previews = args.filter(arg => arg.startsWith("--preview="));
    const jobs = args.filter(arg => arg.startsWith("--jobs="));
    const chromium = args.includes("--chromium");
    const check = args.includes("--check");
    const out = previews[0]?.slice("--preview=".length);
    if (selections.length > 1 || previews.length > 1 || jobs.length > 1 ||
        (previews.length && (!out || !isAbsolute(out) || check)) ||
        (chromium && !out) || args.some(arg => arg !== "--check" && arg !== "--chromium" && !selections.includes(arg) && !previews.includes(arg) && !jobs.includes(arg))) {
      throw new Error("The matrix accepts --check and --components=id,id, or --preview=/absolute/path.json with optional --chromium, plus --jobs=n");
    }
    const components = selections[0]?.slice("--components=".length).split(",");
    const { generateMatrix } = await import("./matrix");
    const concurrency = resolveFixtureConcurrency(process.env, args);
    await generateMatrix(entries, check, { components, out, concurrency, ...(chromium && { engines: ["chromium"] }) });
  }
} else if (command === "--list") {
  console.log([...entries.keys()].join("\n"));
} else if (command === "tokens") {
  const unknownTokens = args.filter(arg =>
    arg.startsWith("--") && arg !== "--json" && arg !== "--files" && !arg.startsWith("--only=") && arg !== "--webkit");
  if (unknownTokens.length) {
    throw new Error(
      `Unknown option ${JSON.stringify(unknownTokens[0])} for 'bun run conformance tokens'. ` +
      `Valid: --json --files --only=<TokenFile,...> --webkit, plus one component name.`,
    );
  }
  process.exitCode = await start("compose-tokens", args, "inherit").exited;
} else if (command === "all") {
  if (args.some(arg => arg !== "--webkit")) throw new Error("The all command accepts only --webkit; use a component for other options.");
  for (const [component, entry] of entries) {
    const child = start(entry, args, "pipe");
    const output = await new Response(child.stdout).text();
    if (await child.exited !== 0) throw new Error(`${component} measurement failed`);
    try {
      console.log(JSON.stringify({ component, measurement: JSON.parse(output) }));
    } catch (error) {
      throw new Error(`${component} returned invalid measurement JSON`, { cause: error });
    }
  }
} else {
  const entry = entries.get(command) ?? [...entries.values()].find(name => name === command);
  if (!entry) throw new Error(`Unknown component ${JSON.stringify(command)}. Run bun run conformance --list.`);
  // A flag the fixture never reads is silently ignored today, so a proof can
  // name the wrong engine (--engine=webkit ran Chromium: #1632). Refuse it.
  const known = [...KNOWN_COMPONENT_FLAGS, ...KNOWN_COMPONENT_OPTIONS.split(" ")].join(" ");
  const isCaseValue = (arg: string): boolean => arg.startsWith("--case=") || arg.startsWith("--cases=");
  const isViewport = (arg: string): boolean => arg.startsWith("--viewport-width=");
  const bare = args.filter(arg => !arg.startsWith("--"));
  const unknown = args.filter(arg =>
    arg.startsWith("--") && !KNOWN_COMPONENT_FLAGS.has(arg) && !isCaseValue(arg) && !isViewport(arg));
  if (unknown.length || bare.length > 1) {
    throw new Error(
      `Unknown option ${JSON.stringify(unknown[0] ?? bare[1])} for 'bun run conformance ${command}'. ` +
      `Valid: ${known}. The engine flags are --webkit and --firefox; --engine does not exist. ` +
      `One bare argument may name a case substring.`,
    );
  }
  process.exitCode = await start(entry, args, "inherit").exited;
}
