import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const command = "python3 -I scripts/conformance/md3io/export-families.py";

test("the next push exports the pushed checkout with read-only permissions", async () => {
  const { YAML } = Bun as unknown as { YAML: { parse(text: string): {
    on: unknown; permissions: unknown; jobs: { export: { steps: { uses?: string; run?: string; with?: unknown }[] } };
  } } };
  const workflow = YAML.parse(await Bun.file(".github/workflows/conformance-export.yml").text());
  expect(workflow.on).toEqual({ push: { branches: ["next"] }, workflow_dispatch: null });
  expect(workflow.permissions).toEqual({ contents: "read" });
  const steps = workflow.jobs.export.steps;
  expect(steps.find(s => s.uses?.startsWith("actions/checkout@"))?.with).toEqual({
    ref: "${{ github.sha }}", "persist-credentials": false,
  });
  const path = "${{ runner.temp }}/md3io-export";
  expect(steps.find(s => s.run === command)).toMatchObject({
    env: { M3_MATRIX_REF: "HEAD", M3_MATERIAL_BRANCH: "next", M3_EXPORT_OUT: path },
  });
  expect(steps.find(s => s.uses?.startsWith("actions/upload-artifact@"))?.with).toMatchObject({
    name: "md3io-export", path, "retention-days": 30, "if-no-files-found": "error",
  });
});

test("the site manifest binds every exported file and the unique-key counts to HEAD", async () => {
  const out = mkdtempSync(join(tmpdir(), "conformance-export-"));
  try {
    const proc = Bun.spawnSync(command.split(" "), {
      stderr: "pipe",
      stdout: "pipe",
      env: { ...process.env, M3_EXPORT_OUT: out, M3_MATRIX_REF: "HEAD", M3_MATERIAL_BRANCH: "next" },
    });
    expect(proc.exitCode, proc.stderr.toString()).toBe(0);
    const head = await Bun.file(join(out, "head.json")).json();
    const totals = await Bun.file(join(out, "totals.json")).json();
    expect(head.schema).toBe(2);
    expect(totals.schema).toBe(1);
    const commit = Bun.spawnSync(["git", "rev-parse", "HEAD"]).stdout.toString().trim();
    expect(head.material).toEqual({ branch: "next", commit });
    expect(totals.material).toEqual(head.material);
    expect(head.generatedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    expect(totals.generatedAt).toBe(head.generatedAt);
    const pins = await Bun.file("conformance/reference-pins.json").json();
    expect(head.m3Snapshot).toBe(pins.pins.m3AllComponents.file);
    const { excludedNotApplicable: notApplicable, excludedNoValue: noValue, ...counts } = totals.totals;
    expect(head.counts).toEqual({ ...counts, notApplicable, noValue, total: counts.denominator + notApplicable + noValue });
    expect(counts.measured).toBe(counts.match + counts.candidate + counts.differs);
    expect(counts.denominator).toBe(counts.measured + counts.notYetMeasured + counts.notMeasurable
      + counts.notImplemented + counts.acceptedDeviation);
    const families = Object.keys(totals.families);
    expect(families.length).toBeGreaterThan(0);
    const files = [...families.map(f => f + "-family.json"), "totals.json"].sort();
    expect(readdirSync(out).sort()).toEqual([...files, "head.json"].sort());
    expect(head.files).toEqual(await Promise.all(files.map(async name => {
      const file = Bun.file(join(out, name));
      if (name !== "totals.json") expect((await file.json()).schema).toBe(4);
      return { name, sha256: createHash("sha256").update(await file.bytes()).digest("hex") };
    })));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}, 30_000);
