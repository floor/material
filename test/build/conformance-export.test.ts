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

test("text-fields parity rows are counted from select-field-parity with parity as the source", async () => {
  const out = mkdtempSync(join(tmpdir(), "conformance-export-parity-"));
  try {
    const proc = Bun.spawnSync(command.split(" "), {
      stderr: "pipe",
      stdout: "pipe",
      env: { ...process.env, M3_EXPORT_OUT: out, M3_MATRIX_REF: "HEAD", M3_MATERIAL_BRANCH: "next" },
    });
    expect(proc.exitCode, proc.stderr.toString()).toBe(0);
    const totals = await Bun.file(join(out, "totals.json")).json();
    const textFields = await Bun.file(join(out, "text-fields-family.json")).json();
    const tokens = new Map<string, { implementations: { material: Record<string, unknown> & { status: string; method?: string; reason?: string; value?: unknown } } }>(
      textFields.tokens.map((token: { key: string }) => [token.key, token]),
    );
    const material = (key: string) => {
      const token = tokens.get(key);
      expect(token, key).toBeDefined();
      return token!.implementations.material;
    };
    // 173 of the 203 pending text-fields rows are compared by the parity check or a direct
    // assertion against a green matrix row; 18 are not-implemented, 4 not-applicable, 2
    // measured differs (outlined error-hover state layer), and 6 stay notYetMeasured.
    expect(totals.totals.parity).toBe(173);
    expect(totals.families["text-fields"].parity).toBe(173);
    expect(totals.totals.match).toBe(4270);
    expect(totals.totals.measured).toBe(4297);
    expect(totals.totals.notYetMeasured).toBe(6);
    expect(totals.totals.differs).toBe(5);
    expect(textFields.counts).toMatchObject({ match: 556, measured: 574, notYetMeasured: 6, parity: 173, denominator: 621 });

    expect(material("md.comp.filled-select.text-field.input-text.color")).toMatchObject({
      status: "match", method: "parity", value: "OnSurface",
    });
    expect(material("md.comp.filled-select.text-field.input-text.color").reason).toContain("select-field-parity:check");
    expect(material("md.comp.filled-select.text-field.container.shape")).toMatchObject({
      status: "match", method: "parity", value: "CornerExtraSmallTop",
    });
    expect(material("md.comp.outlined-select.text-field.outline.width")).toMatchObject({
      status: "match", method: "parity",
    });
    expect(material("md.comp.filled-select.menu.list-item.selected.container.color")).toMatchObject({
      status: "match", method: "parity", value: "SurfaceContainerHighest",
    });
    expect(material("md.comp.outlined-select.menu.list-item.selected.container.color")).toMatchObject({
      status: "match", method: "parity", value: "SurfaceContainerHighest",
    });
    expect(material("md.comp.filled-select.text-field.focus.trailing-icon.color")).toMatchObject({
      status: "match", method: "parity", value: "Primary",
    });
    expect(material("md.comp.outlined-select.text-field.focus.trailing-icon.color")).toMatchObject({
      status: "match", method: "parity", value: "Primary",
    });
    expect(material("md.comp.filled-select.text-field.hover.label-text.color")).toMatchObject({
      status: "match", method: "parity", value: "OnSurface",
    });
    expect(material("md.comp.filled-select.menu.list-item.with-leading-icon.leading-icon.color")).toMatchObject({
      status: "match", method: "parity", value: "OnSurfaceVariant",
    });
    expect(material("md.comp.filled-select.text-field.error.hover.input-text.color")).toMatchObject({
      status: "match", method: "parity", value: "OnSurface",
    });
    expect(material("md.comp.filled-select.text-field.error.hover.state-layer.color")).toMatchObject({
      status: "match", method: "parity", value: "OnSurface",
    });
    expect(material("md.comp.outlined-select.text-field.error.hover.state-layer.color")).toMatchObject({
      status: "differs",
    });
    expect(String(material("md.comp.outlined-select.text-field.error.hover.state-layer.color").reason)).toContain("m3.material.io");
    expect(String(material("md.comp.outlined-select.text-field.error.hover.state-layer.color").reason)).toContain("background-image none");
    expect(String(material("md.comp.outlined-select.text-field.error.hover.state-layer.color").reason)).toContain("#2311");
    expect(material("md.comp.outlined-select.text-field.error.hover.state-layer.opacity")).toMatchObject({
      status: "differs",
    });
    expect(String(material("md.comp.outlined-select.text-field.error.hover.state-layer.opacity").reason)).toContain("0.08");
    expect(String(material("md.comp.outlined-select.text-field.error.hover.state-layer.opacity").reason)).toContain("#2311");
    expect(material("md.comp.outlined-select.text-field.hover.state-layer.color")).toMatchObject({
      status: "match", method: "parity", value: "OnSurface",
    });
    expect(material("md.comp.filled-select.text-field.label-text.populated.size")).toMatchObject({
      status: "match", method: "parity", value: "12px",
    });
    expect(material("md.comp.outlined-select.text-field.outline.color")).toMatchObject({
      status: "match", method: "parity", value: "Outline",
    });
    expect(material("md.comp.filled-select.text-field.trailing-icon.size")).toMatchObject({
      status: "match", method: "parity", value: "24px",
    });
    expect(material("md.comp.filled-select.text-field.active-indicator.color")).toMatchObject({
      status: "match", method: "parity", value: "OnSurfaceVariant",
    });
    expect(material("md.comp.filled-select.text-field.focus.active-indicator.height")).toMatchObject({
      status: "match", method: "parity", value: "2px",
    });

    expect(material("md.comp.filled-select.text-field.leading-icon.color")).toMatchObject({
      status: "not-implemented", method: "declared",
    });
    expect(String(material("md.comp.filled-select.text-field.leading-icon.color").reason)).toContain("leading icon");
    expect(material("md.comp.filled-select.text-field.caret.color")).toMatchObject({
      status: "not-applicable", method: "declared",
    });
    expect(String(material("md.comp.filled-select.text-field.caret.color").reason)).toContain("non-editable");

    const left = [
      ["md.comp.filled-select.menu.list-item.with-trailing-icon.trailing-icon.color", "trailing icon"],
      ["md.comp.outlined-select.text-field.container.color", "no analogous"],
      ["md.comp.text-fields.supporting-text.type", "supporting-text.type"],
    ] as const;
    for (const [key, needle] of left) {
      const entry = material(key);
      expect(entry.status, key).toBe("not-yet-measured");
      expect(String(entry.reason), key).toContain(needle);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}, 30_000);
