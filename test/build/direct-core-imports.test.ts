import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const root = join(import.meta.dir, "../..");

function restrictedLines(file: string, lines: string[]): number[] {
  const result = spawnSync("node", [
    join(root, "node_modules/eslint/bin/eslint.js"),
    "--format", "json", "--stdin", "--stdin-filename", file,
  ], { cwd: root, input: lines.join("\n"), encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status === null || result.status > 1) throw new Error(result.stderr);
  const [{ messages }] = JSON.parse(result.stdout) as {
    messages: { fatal?: boolean; ruleId: string; line: number; message: string }[];
  }[];
  const fatal = messages.find(message => message.fatal);
  if (fatal) throw new Error(fatal.message);
  return messages.filter(message => message.ruleId === "no-restricted-syntax").map(message => message.line);
}

describe("direct imports from core", () => {
  // Each case starts a fresh linter process. The first one loads it, and a
  // loaded runner exceeds the 5 second default before the process returns.
  test("component imports must name the defining module", () => {
    expect(restrictedLines("src/components/button/probe.ts", [
      'import { addClass } from "../../core";',
      'import { withTrack as withTrackCore } from "../../core/compose/features";',
      'import type { ForwardedEventPayload } from "../../core/dom";',
    ])).toEqual([1, 2, 3]);
  }, 30_000);

  test("elements cannot reach a core barrel through another import spelling", () => {
    expect(restrictedLines("src/elements/probe.tsx", [
      'import { pipe as chain } from "../core/compose/index.js";',
      'import "../core/state";',
      'export { getIcon } from "material/core/icons";',
      'export * from "../core/theme/index";',
      'void import("../core/shapes");',
      'type EventPayload = import("../core/dom").ForwardedEventPayload;',
    ])).toEqual([1, 2, 3, 4, 5, 6]);
  }, 30_000);

  test("leaves, component-local modules and consumer imports pass", () => {
    expect(restrictedLines("src/components/carousel/engine/probe.ts", [
      'import type { Core } from "./core";',
      'import { PREFIX } from "../../../core/config";',
      'import { createBase } from "../../../core/compose/component";',
      'import { withEvents } from "../../../core/compose/features/events";',
      'type Scope = import("../../../core/compose/cleanup").CleanupScope;',
      'export { createBadge } from "../../badge";',
    ])).toEqual([]);
    expect(restrictedLines("scripts/fixtures/consumer-probe.ts", [
      'import type { ForwardedEventPayload } from "material/core/dom";',
    ])).toEqual([]);
  }, 30_000);
});
