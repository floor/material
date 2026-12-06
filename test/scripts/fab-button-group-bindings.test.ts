import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buttonGroupCandidates } from "../../scripts/conformance/button-group-m3-bindings";
import { fabCandidates } from "../../scripts/conformance/fab-m3-bindings";

const root = join(import.meta.dir, "../..");
const source = (name: string) => readFileSync(join(root, "scripts/conformance", name), "utf8");

describe("fab and button-group active-spine cases", () => {
  test("fab mounts rest colour and size rows and holds state until the driver lands", () => {
    const { rows, unmounted, refusals, skippedState } = fabCandidates();
    expect(rows.length).toBe(40);
    expect(unmounted.length).toBe(19);
    expect(skippedState.length).toBe(105);
    expect(refusals).toEqual([]);
    expect(rows.some(row => /\/(hover|focus|pressed)$/.test(row.case))).toBe(false);
    expect(source("fab.ts")).toContain("${variant}/default/${state}");
    expect(source("fab.ts")).toContain('["hover", "focus", "pressed"]');
    const secondary = rows.find(row => row.key === "fab/secondary-container-color");
    expect(secondary?.spec.section).toBe("Tokens & specs · FAB - Color - Secondary · FAB secondary container color");
    for (const row of rows) expect(row.case.length).toBeGreaterThan(0);
  });

  test("button-group mounts the rest rows and holds the state and shared-part rows", () => {
    const { rows, unmounted, refusals, skippedState } = buttonGroupCandidates();
    expect(skippedState.length).toBe(10);
    expect(rows.filter(row => row.case.endsWith("/rest")).length).toBe(15);
    expect(rows.some(row => row.case.includes("pressed") || row.case.includes("selected"))).toBe(false);
    expect(unmounted.length).toBe(15);
    expect(refusals.length).toBe(15);
    expect(source("button-group.ts")).toContain("connected/round/${size}/selected (middle)");
    const height = rows.find(row => row.key === "button-group/connected-medium-container-height");
    expect(height?.spec.section).toBe(
      "Tokens & specs · Button group connected - Size - Medium · Button group connected medium container height",
    );
  });
});
