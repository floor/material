import { createHash } from "node:crypto";
import { expect, test } from "bun:test";
import { sweepComponent } from "../../scripts/conformance/probe-sweep-bindings";

test("the sweep protects both cited tokens and existing reviewed paint addresses", () => {
  const sha256 = "a".repeat(64);
  const css = { file: "styles.css", sha256 };
  const marker = "#123456";
  const selector = ".mtrl-text-field";
  const target = "md.comp.filled-text-field.container.color";
  const snapshot = {
    schema: 1 as const, component: "text-field", engine: "chromium" as const, complete: true, exit: 0, caseCount: 1,
    theme: { kind: "probe" as const, source: "pin", css: [css] },
    cases: [{
      id: "filled/coverage/rest/baseline-3.16", state: "rest" as const, proof: { status: "verified" as const }, context: { config: { variant: "filled" } },
      nodes: [{ id: "input", parts: ["input"], selectors: [selector], ownText: "", style: { "background-color": marker },
        paint: { width: 10, height: 10, visible: true, opacity: 1 } }],
    }],
  };
  const manifest = { schema: 1 as const, sourceHash: "pin", css, colour: { "surface-container-highest": marker },
    shape: {}, state: {}, typography: {}, typographyCollisions: [] };
  const sidecar = {
    schema: 1 as const, sourceHash: "pin",
    deliveries: { "styles.css": { sha256, sheets: { "text-field": {
      [selector]: { "background-color": [{ role: "md.sys.color.surface-container-highest", channel: "rgb" as const, part: "container" }] },
    } } } },
  };
  const run = (rows: { id: string; m3Token?: string }[]) =>
    sweepComponent("text-field", rows, snapshot, manifest, sidecar, ["styles.css"]);
  expect(run([]).candidates.some(row => row.token === target)).toBe(true);
  const protectedRows = run([{ id: "text-field/container-colour/filled/rest" }]);
  expect(protectedRows.candidates.some(row => row.token === target)).toBe(false);
  expect(protectedRows.contradictions).toEqual([]);
});

test("the streaming reader accepts the dumper's trailing commas and complete footer", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { readSweepCapture } = await import("../../scripts/conformance/probe-sweep-capture-bindings");
  const dir = await mkdtemp(join(tmpdir(), "probe-sweep-test-"));
  const file = join(dir, "select.json");
  const fixture = { state: "rest", proof: { status: "verified" }, context: {}, nodes: [] };
  try {
    await Bun.write(file, [
      '{"schema":1,"component":"select","engine":"chromium","theme":{},"cases":[',
      JSON.stringify({ ...fixture, id: "first" }) + ",",
      JSON.stringify({ ...fixture, id: "second" }),
      '],"caseCount":2,"complete":true,"exit":0}',
    ].join("\n"));
    const snapshot = await readSweepCapture(file, new Set());
    expect(snapshot.cases.map(row => row.id)).toEqual(["first", "second"]);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test("a drifting row keeps the swap control for another row citing the same token", () => {
  const sha256 = "a".repeat(64);
  const css = { file: "styles.css", sha256 };
  const marker = "#123456";
  const other = "#654321";
  const selector = ".mtrl-text-field";
  const token = "md.comp.filled-text-field.container.color";
  const hexByRole = { "surface-container-highest": marker, "on-surface": other };
  const colour = { hexByRole, sha256: createHash("sha256").update(JSON.stringify(hexByRole)).digest("hex") };
  const shape = { valueByRole: {}, sha256: createHash("sha256").update(JSON.stringify({})).digest("hex") };
  const snapshot = {
    schema: 1 as const, component: "text-field", engine: "chromium" as const, complete: true, exit: 0, caseCount: 1,
    theme: { kind: "probe" as const, source: "pin", css: [css], colour, shape },
    cases: [{
      id: "filled/coverage/rest/baseline-3.16", state: "rest" as const, proof: { status: "verified" as const }, context: { config: {} },
      nodes: [{ id: "input", parts: ["input"], selectors: [selector], ownText: "", style: { "background-color": other },
        paint: { width: 10, height: 10, visible: true, opacity: 1 } }],
    }],
  };
  const sidecar = {
    schema: 1 as const, sourceHash: "pin",
    deliveries: { "styles.css": { sha256, sheets: { "text-field": {
      [selector]: { "background-color": [{ role: "md.sys.color.on-surface", channel: "rgb" as const, part: "container" }] },
    } } } },
  };
  // Two cited rows name the same token; only the drifting one may skip its swap.
  const published = [
    { id: "text-field/active-indicator-colour/filled/rest", m3Token: token, status: { spec: "drift" } },
    { id: "text-field/container-colour/filled/rest", m3Token: token },
  ];
  const run = sweepComponent("text-field", published, snapshot as never, undefined, sidecar as never, ["styles.css"]);
  expect(run.permutation.reviewedAttempts).toBe(1);
});
