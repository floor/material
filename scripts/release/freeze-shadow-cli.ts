#!/usr/bin/env bun
import { auditGeneratedReplay, type GeneratedReplay } from "./generated-replay";
import { inspectFrozenRelease, sealRelease, type FrozenRelease, type ReleaseFreezeInput, type ReleaseObservation } from "./freeze-shadow";

async function readJson<T>(path: string): Promise<T> {
  const value: unknown = path === "-" ? JSON.parse(await Bun.stdin.text()) : await Bun.file(path).json();
  return value as T;
}

async function main(args: readonly string[]): Promise<void> {
  const [command, manifestPath, inputPath] = args;
  if (command === "seal" && manifestPath && args.length === 2) {
    console.log(JSON.stringify(sealRelease(await readJson<ReleaseFreezeInput>(manifestPath)), null, 2));
    return;
  }
  if ((command === "inspect" || command === "replay") && manifestPath && inputPath &&
      args.length === 3 && (manifestPath !== "-" || inputPath !== "-")) {
    const seal = await readJson<FrozenRelease>(manifestPath);
    const result = command === "inspect"
      ? inspectFrozenRelease(seal, await readJson<ReleaseObservation>(inputPath))
      : auditGeneratedReplay(process.cwd(), seal, await readJson<GeneratedReplay>(inputPath));
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  console.error("Usage: bun scripts/release/freeze-shadow-cli.ts seal <candidate.json | ->");
  console.error("       bun scripts/release/freeze-shadow-cli.ts inspect <seal.json> <observation.json>");
  console.error("       bun scripts/release/freeze-shadow-cli.ts replay <seal.json> <replay.json>");
  process.exitCode = 2;
}

if (import.meta.main) {
  try {
    await main(Bun.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
