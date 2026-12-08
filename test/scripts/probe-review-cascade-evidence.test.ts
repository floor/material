// test/scripts/probe-review-cascade-evidence.test.ts
//
// The extractor joins each review row's candidates to the capture by exact node
// ID — pseudos included, because the state layer paints on `::before` — and
// preserves the sweep's singular `publishedRow` address owner. Both were lost in
// the first cut (top-level IDs only, plural field read): five state-layer rows
// came out "not captured" and every owner came out null.
import { describe, test, expect } from "bun:test";
import { extractReviewEvidence } from "../../scripts/conformance/probe-review-cascade-evidence";

const declaration = (value: string) => ({
  property: "background-color", value, inherited: false,
  sourceNode: "0/1/0/0", selector: ".mtrl-icon-button::before", origin: "regular",
  stylesheet: { sourceURL: null, isInline: false, startLine: 12 },
  customProperties: [{ name: "--mtrl-sys-color-primary", value: "#536FDB", branch: "defined", sourceNode: "0", selector: ":root" }],
});

const capture = {
  schema: 1, engine: "chromium", complete: true, exit: 0, component: "icon-button", caseCount: 1,
  cases: [{
    id: "filled/m/hover", state: "hover",
    nodes: [{
      id: "0/1/0/0", parent: "0/1/0", parts: ["root"], selectors: [".mtrl-icon-button"],
      style: {}, cascade: { color: declaration("var(--a)") },
      pseudos: [{
        id: "0/1/0/0::before", parts: ["state layer"], selectors: [".mtrl-icon-button::before"],
        style: { "background-color": "rgb(83, 111, 219)" },
        cascade: { "background-color": declaration("var(--mtrl-sys-color-primary)") },
      }],
    }],
  }],
} as unknown as Parameters<typeof extractReviewEvidence>[1];

const report = {
  review: [{
    token: "md.comp.icon-button.hovered.state-layer.color",
    reason: "Binding address already belongs to a reviewed row",
    publishedRow: "icon-button/m3/icon-button/filled/hover/state-layer/color",
    candidates: [{
      case: "filled/m/hover", element: "0/1/0/0::before", part: "state layer", property: "background-color",
      selectors: [".mtrl-icon-button::before"],
    }],
  }],
};

describe("probe review cascade evidence", () => {
  test("a candidate naming a pseudo resolves the ::before winner and its var branch", () => {
    const evidence = extractReviewEvidence(report, capture, []);
    const candidate = (evidence.rows[0] as { candidates: Array<{ nodeFound: boolean; winningDeclaration: { value: string; selector: string; customProperties: Array<{ branch: string }> } | null }> }).candidates[0]!;
    expect(candidate.nodeFound).toBe(true);
    expect(candidate.winningDeclaration!.selector).toBe(".mtrl-icon-button::before");
    expect(candidate.winningDeclaration!.value).toBe("var(--mtrl-sys-color-primary)");
    expect(candidate.winningDeclaration!.customProperties[0]!.branch).toBe("defined");
  });

  test("the sweep's singular publishedRow owner is preserved on the row", () => {
    const evidence = extractReviewEvidence(report, capture, []);
    expect((evidence.rows[0] as { addressOwner: string | null }).addressOwner)
      .toBe("icon-button/m3/icon-button/filled/hover/state-layer/color");
  });

  test("a candidate whose exact node id is absent reports no declaration instead of borrowing one", () => {
    const evidence = extractReviewEvidence({
      review: [{
        ...report.review[0]!,
        candidates: [{ ...report.review[0]!.candidates[0]!, element: "0/1/0/9::before" }],
      }],
    }, capture, []);
    const candidate = (evidence.rows[0] as { candidates: Array<{ nodeFound: boolean; winningDeclaration: unknown }> }).candidates[0]!;
    expect(candidate.nodeFound).toBe(false);
    expect(candidate.winningDeclaration).toBeNull();
  });
});
