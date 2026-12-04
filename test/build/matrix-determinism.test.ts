// test/build/matrix-determinism.test.ts
import { describe, expect, test } from "bun:test";
import { compareRuns } from "../../scripts/conformance/determinism";

const matrix = (height = "40px", includeLabel = true) => ({
  components: [{
    id: "button",
    properties: [
      { id: "button/height", material: { value: height, engines: null } },
      ...(includeLabel ? [{ id: "button/label", material: { value: "LabelLarge", engines: null } }] : []),
    ],
  }],
});

describe("matrix determinism", () => {
  test("identical row values agree regardless of row order", () => {
    const reordered = matrix();
    reordered.components[0].properties.reverse();
    expect(compareRuns(matrix(), reordered)).toEqual([]);
  });

  test("reports a changed value with its component, row and field", () => {
    expect(compareRuns(matrix(), matrix("41px"))).toEqual([{
      componentId: "button",
      rowId: "button/height",
      fields: [{ field: "material", run1: { value: "40px", engines: null }, run2: { value: "41px", engines: null } }],
    }]);
  });

  test("reports a row missing only from the second run", () => {
    expect(compareRuns(matrix(), matrix("40px", false))).toEqual([{
      componentId: "button",
      rowId: "button/label",
      fields: [{ field: "(row)", run1: "present", run2: "missing" }],
    }]);
  });
});
