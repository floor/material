import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buttonGroupCandidates } from "../../scripts/conformance/button-group-m3-bindings";
import { fabCandidates } from "../../scripts/conformance/fab-m3-bindings";

const root = join(import.meta.dir, "../..");
const source = (name: string) => readFileSync(join(root, "scripts/conformance", name), "utf8");

describe("fab and button-group active-spine cases", () => {
  test("fab mounts the six colour states and the size geometry", () => {
    const { rows, unmounted, refusals } = fabCandidates();
    const states = rows.filter(row => /\/(hover|focus|pressed)$/.test(row.case));
    expect(states.length).toBe(72);
    expect(rows.length).toBe(112);
    expect(unmounted.length).toBe(52);
    expect(refusals).toEqual([]);
    expect(source("fab.ts")).toContain("${variant}/default/${state}");
    for (const row of rows) expect(row.case.length).toBeGreaterThan(0);
  });

  test("button-group mounts the ten inner-corner states and holds the shared-part rows", () => {
    const { rows, unmounted, refusals } = buttonGroupCandidates();
    const states = rows.filter(row => row.case.includes("pressed") || row.case.includes("selected"));
    expect(states.map(row => row.case).sort()).toEqual([
      "connected/l/pressed (middle)",
      "connected/m/pressed (middle)",
      "connected/round/l/selected (middle)",
      "connected/round/m/selected (middle)",
      "connected/round/s/selected (middle)",
      "connected/round/xl/selected (middle)",
      "connected/round/xs/selected (middle)",
      "connected/s/pressed (middle)",
      "connected/xl/pressed (middle)",
      "connected/xs/pressed (middle)",
    ]);
    expect(rows.filter(row => row.case.endsWith("/rest")).length).toBe(15);
    expect(unmounted.length).toBe(15);
    expect(refusals.length).toBe(15);
    expect(source("button-group.ts")).toContain("connected/round/${size}/selected (middle)");
  });
});
