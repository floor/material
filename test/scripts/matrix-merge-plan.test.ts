import { expect, test } from "bun:test";
import { sha256 } from "../../scripts/conformance/matrix-hash";
import { componentRecord } from "../../scripts/conformance/matrix-store";
import {
  materializeComparison, planComponentMerge, sealComparisonComponent, verifyComparisonComponent,
  type ComponentExpectation, type ParentComponent,
} from "../../scripts/conformance-plan/merge-plan";

const leftRevision = "1".repeat(40);
const rightRevision = "2".repeat(40);
const earlierRevision = "3".repeat(40);
const enginePins = [{ name: "chromium", version: "153" }, { name: "webkit", version: "26.6" }] as const;
type Row = { id: string; value: string };
const row = (key: string, value: string): Row => ({ id: `button/${key}`, value });
const input = (rows: readonly (readonly [string, string, string, string?])[]) => ({
  id: "button", name: "Button", inputHash: sha256(JSON.stringify(rows)), engines: enginePins,
  rows: rows.map(([key, source, id, pair]) => ({
    id: `button/${key}`, receipt: sha256(source),
    cases: [{ fixture: "button", id, modes: ["standard"] as const },
      ...(pair ? [{ fixture: "button", id: pair, modes: ["standard", "theme", "metric"] as const }] : [])],
  })),
});
const base = input([["a", "base-a", "compact"], ["b", "base-b", "compact"], ["c", "base-c", "regular"]]);

const parent = (
  revision: string, expected: typeof base, rows: Row[], parentRevisions: string[] = [],
): ParentComponent<Row> => ({ revision, expected, record: sealComparisonComponent(expected, rows), parentRevisions });

test("tampering with a sibling row disqualifies the complete parent proof", () => {
  const prior = parent(leftRevision, base, [row("a", "a"), row("b", "b"), row("c", "c")]);
  prior.record.component.properties[2]!.value = "tampered";
  // A fresh legacy digest is insufficient: the old row receipts still bind the prior readings.
  prior.record.provenance.measurementHash = componentRecord(prior.record.component, base.inputHash).provenance.measurementHash;
  const plan = planComponentMerge(base, [prior]);
  expect(plan.rejected).toEqual([{ revision: leftRevision, reason: expect.stringContaining("comparison proof") }]);
  expect(plan.decisions.map(decision => decision.kind)).toEqual(["live", "live", "live"]);
});

test("disagreement between verified candidates forces a live reading for the row", () => {
  const left = parent(leftRevision, base, [row("a", "left"), row("b", "same"), row("c", "same")]);
  const right = parent(rightRevision, base, [row("a", "right"), row("b", "same"), row("c", "same")]);
  const plan = planComponentMerge(base, [left, right]);
  expect(plan.decisions).toMatchObject([
    { id: "button/a", kind: "live", reason: "disagreeing-candidates" },
    { id: "button/b", kind: "reuse", revision: leftRevision },
    { id: "button/c", kind: "reuse", revision: leftRevision },
  ]);
  expect(plan.batches).toMatchObject(enginePins.map(({ name }) => ({ engine: name, fixture: "button", cases: ["compact"] })));
});

test("a removed row stays out of the plan and the surviving rows keep their requested order", () => {
  const prior = parent(leftRevision, base, [row("a", "a"), row("b", "b"), row("c", "c")]);
  const current = input([["c", "base-c", "regular"], ["a", "base-a", "compact"]]);
  const plan = planComponentMerge(current, [prior]);
  expect(plan.removed).toEqual(["button/b"]);
  expect(plan.decisions).toMatchObject([
    { id: "button/c", kind: "reuse", revision: leftRevision },
    { id: "button/a", kind: "reuse", revision: leftRevision },
  ]);
  expect(plan.batches).toEqual([]);
});

test("independent edits can reuse one exact row from each parent without a browser", () => {
  const leftInput = input([["a", "left-a", "compact"], ["b", "base-b", "compact"], ["c", "base-c", "regular"]]);
  const rightInput = input([["a", "base-a", "compact"], ["b", "right-b", "compact"], ["c", "base-c", "regular"]]);
  const merged = input([["a", "left-a", "compact"], ["b", "right-b", "compact"], ["c", "base-c", "regular"]]);
  const left = parent(leftRevision, leftInput, [row("a", "new-a"), row("b", "old-b"), row("c", "c")]);
  const right = parent(rightRevision, rightInput, [row("a", "old-a"), row("b", "new-b"), row("c", "c")]);
  const plan = planComponentMerge(merged, [left, right]);
  expect(plan.batches).toEqual([]);
  expect(plan.decisions).toMatchObject([
    { id: "button/a", kind: "reuse", revision: leftRevision, row: row("a", "new-a") },
    { id: "button/b", kind: "reuse", revision: rightRevision, row: row("b", "new-b") },
    { id: "button/c", kind: "reuse", revision: leftRevision, row: row("c", "c") },
  ]);
});

test("an audit revision outside the recorded parent's ancestry disqualifies reuse", () => {
  const prior = parent(leftRevision, base, [row("a", "a"), row("b", "b"), row("c", "c")], [earlierRevision]);
  prior.record = sealComparisonComponent(base, prior.record.component.properties, { "button/a": rightRevision });
  const plan = planComponentMerge(base, [prior]);
  expect(plan.rejected).toEqual([{ revision: leftRevision, reason: expect.stringContaining("parent revision") }]);
  expect(plan.decisions.map(decision => decision.kind)).toEqual(["live", "live", "live"]);
});

test("unmatched receipts batch both paired cases once per engine", () => {
  const prior = parent(leftRevision, base, [row("a", "a"), row("b", "b"), row("c", "c")]);
  const current = input([["a", "new-a", "compact", "expanded"], ["b", "new-b", "compact", "expanded"], ["c", "base-c", "regular"]]);
  const plan = planComponentMerge(current, [prior]);
  expect(plan.decisions).toMatchObject([
    { id: "button/a", kind: "live", reason: "no-matching-candidate" },
    { id: "button/b", kind: "live", reason: "no-matching-candidate" },
    { id: "button/c", kind: "reuse", revision: leftRevision },
  ]);
  expect(plan.batches).toEqual(enginePins.map(({ name }) => ({
    engine: name, fixture: "button", cases: ["compact", "expanded"], themeCases: ["expanded"], metricCases: ["expanded"],
    behavior: false,
  })));
});

test("complete reuse materializes a proof in current order without invoking the reader", async () => {
  const current = input([["c", "base-c", "regular"], ["a", "base-a", "compact"], ["b", "base-b", "compact"]]);
  const prior = parent(leftRevision, base, [row("a", "a"), row("b", "b"), row("c", "c")]);
  const plan = planComponentMerge(current, [prior]);
  const merged = await materializeComparison(plan,
    async () => { throw new Error("unexpected browser"); },
    () => { throw new Error("unexpected row assembly"); },
  );
  expect(merged.component.properties).toEqual([row("c", "c"), row("a", "a"), row("b", "b")]);
  expect(merged.provenance.rowReceipts.reusedFrom).toEqual({
    "button/c": leftRevision, "button/a": leftRevision, "button/b": leftRevision,
  });
  const reloaded = JSON.parse(JSON.stringify(merged)) as typeof merged;
  verifyComparisonComponent(reloaded, current, [leftRevision, rightRevision]);
  reloaded.provenance.rowReceipts.reusedFrom["button/a"] = rightRevision;
  expect(() => verifyComparisonComponent(reloaded, current, [leftRevision, rightRevision])).toThrow("does not bind");
});

test("a missing or altered stored row receipt rejects the whole parent", () => {
  const prior = parent(leftRevision, base, [row("a", "a"), row("b", "b"), row("c", "c")]);
  verifyComparisonComponent(prior.record, base, []);
  delete prior.record.provenance.rowReceipts.rowInputs["button/b"];
  const plan = planComponentMerge(base, [prior]);
  expect(plan.rejected[0]?.reason).toContain("does not bind");
  expect(plan.decisions.every(decision => decision.kind === "live")).toBe(true);
});

test("a different pinned engine makes every otherwise matching candidate ineligible", () => {
  const prior = parent(leftRevision, base, [row("a", "a"), row("b", "b"), row("c", "c")]);
  const current = { ...base, engines: [{ name: "chromium", version: "154" }, enginePins[1]] as const };
  expect(planComponentMerge(current, [prior]).decisions.every(decision => decision.kind === "live")).toBe(true);
});

test("live batches read paired and behavior cases once per engine and restore row order", async () => {
  const prior = parent(leftRevision, base, [row("a", "a"), row("b", "b"), row("c", "c")]);
  const bound = input([["a", "new-a", "compact", "expanded"], ["c", "base-c", "regular"], ["d", "new", "behavior"]]);
  const desired: ComponentExpectation = {
    ...bound, rows: bound.rows.map(item => item.id === "button/d" ? {
      ...item, cases: [{ fixture: "button", id: "behavior", modes: ["behavior"] }],
    } : item),
  };
  const plan = planComponentMerge(desired, [prior]);
  const visited: string[] = [];
  const result = await materializeComparison(plan, async batch => {
    visited.push(`${batch.engine}:${batch.cases.join(",")}`);
    return new Map(batch.cases.map(id => [id, `${batch.engine}/${id}`]));
  }, (id, cases) => ({
    id, value: cases.flatMap(item => [...item.byEngine.values()]).join(", "),
  }));
  expect(visited).toEqual(["chromium:compact,expanded", "chromium:behavior", "webkit:compact,expanded", "webkit:behavior"]);
  expect(result.component.properties).toEqual([
    row("a", "chromium/compact, webkit/compact, chromium/expanded, webkit/expanded"),
    row("c", "c"),
    row("d", "chromium/behavior, webkit/behavior"),
  ]);
  expect(result.provenance.rowReceipts.reusedFrom).toEqual({ "button/c": leftRevision });
  await expect(materializeComparison(plan, async () => new Map(), id => ({ id, value: "" })))
    .rejects.toThrow("different case roster");
});
