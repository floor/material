import { join } from "node:path";
import { entries } from "./entries";

const start = (entry: string, args: string[], stdout: "inherit" | "pipe") => Bun.spawn({
  cmd: [process.execPath, join(import.meta.dir, `${entry}.ts`), ...args],
  stdout,
  stderr: "inherit",
});

const [command, ...args] = process.argv.slice(2);
if (!command || command === "--help") {
  console.log(`Usage:
  bun run conformance --list
  bun run conformance --matrix [--check]
  bun run conformance <component> [--webkit] [--case=<substring>]
  bun run conformance all [--webkit]
  bun run conformance tokens <component> [--json | --files] [--only=TokenFile,...]

See scripts/conformance/README.md for setup and component-specific probes.`);
} else if (command === "--matrix") {
  if (args.some(arg => arg !== "--check")) throw new Error("The matrix command accepts only --check");
  const { generateMatrix } = await import("./matrix");
  await generateMatrix(entries, args.includes("--check"));
} else if (command === "--list") {
  console.log([...entries.keys()].join("\n"));
} else if (command === "tokens") {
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
  process.exitCode = await start(entry, args, "inherit").exited;
}
