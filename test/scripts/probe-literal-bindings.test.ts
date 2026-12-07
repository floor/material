import { expect, test } from "bun:test";
import { readProbeLiterals } from "../../scripts/conformance/probe-literal-bindings";
import type { ProbeSnapshot } from "../../scripts/conformance/probe-snapshot-bindings";

const sha256 = "a".repeat(64);
const selector = ".mtrl-button--selected";
const property = "border-top-left-radius";
const node = {
  id: "button", parts: ["root"], selectors: [selector], ownText: "Save",
  paint: { visible: true, opacity: 1, width: 100, height: 40 },
  style: { [property]: "18px", "--mtrl-density": "-1" },
};
const fixture = { id: "selected", state: "rest", proof: { status: "verified" }, context: {}, nodes: [node] } as const;
const snapshot: ProbeSnapshot = {
  schema: 1, component: "button", engine: "chromium", theme: { kind: "probe", source: "s", css: [{ file: "styles.css", sha256 }] },
  caseCount: 1, complete: true, exit: 0, cases: [fixture],
};
const target = { token: "token", case: fixture.id, fixturePart: "root", grammarPart: "container", property, state: fixture.state };
const sidecar = {
  schema: 1 as const, sourceHash: "s",
  deliveries: {
    "styles.css": {
      sha256, sheets: {}, parts: { button: { [selector]: "container" } },
      literals: { button: { [selector]: { [property]: [
        { value: "20px", fallbackFor: "--mtrl-button-shape-selected", density: { minimum: 14, step: 2, fallback: 0 } },
      ] } } },
    },
  },
};

test("reads an authored literal only when its fallback is in use, the value agrees and its part is attested", () => {
  expect(readProbeLiterals(snapshot, sidecar, [target])[0]).toMatchObject({
    state: "read", reading: { element: "button", property, value: "18px", selectors: [selector], source: "authored-length" },
  });
  const overridden = { ...node, style: { ...node.style, "--mtrl-button-shape-selected": "18px" } };
  expect(readProbeLiterals({ ...snapshot, cases: [{ ...fixture, nodes: [overridden] }] }, sidecar, [target])[0]?.state).toBe("review");
  expect(readProbeLiterals(snapshot, sidecar, [{ ...target, grammarPart: "label" }])[0]?.state).toBe("review");
  expect(readProbeLiterals(snapshot, sidecar, [{ ...target, state: "pressed" }])[0]?.state).toBe("fixture-gap");
});

test("stock readings require an exact receipt and actual paint", () => {
  const withColour = { ...node, style: { "background-color": "rgb(11, 22, 33)" }, paint: { ...node.paint, background: true } };
  const stock: ProbeSnapshot = { ...snapshot, theme: { ...snapshot.theme, kind: "control" }, cases: [{ ...fixture, nodes: [withColour] }] };
  const colour = { ...target, property: "background-color" };
  expect(readProbeLiterals(stock, sidecar, [colour])[0]).toMatchObject({
    state: "read", reading: { value: "rgb(11, 22, 33)", source: "stock-control" },
  });
  const hidden = { ...withColour, paint: { ...withColour.paint, background: false } };
  expect(readProbeLiterals({ ...stock, cases: [{ ...fixture, nodes: [hidden] }] }, sidecar, [colour])[0]?.state).toBe("review");
  expect(() => readProbeLiterals({ ...stock, theme: { ...stock.theme, css: [] } }, sidecar, [colour])).toThrow("does not match");
});

test("uses a property-scoped part witness for the visible outline edge only", () => {
  const partNode = { ...node, paint: { ...node.paint, border: ["top"] },
    style: { "border-top-color": "rgb(11, 22, 33)", "background-color": "rgb(11, 22, 33)" } };
  const stock: ProbeSnapshot = { ...snapshot, theme: { ...snapshot.theme, kind: "control" },
    cases: [{ ...fixture, nodes: [partNode] }] };
  const delivery = {
    ...sidecar, deliveries: { "styles.css": {
      ...sidecar.deliveries["styles.css"],
      parts: { button: { [selector]: "outline-leading" } },
      propertyParts: { button: { [selector]: { "border-top-color": "container" } } },
    } },
  };
  expect(readProbeLiterals(stock, delivery, [{ ...target, property: "border-top-color" }])[0]).toMatchObject({
    state: "read", reading: { property: "border-top-color", source: "stock-control" },
  });
  expect(readProbeLiterals(stock, delivery, [{ ...target, property: "background-color" }])[0]).toMatchObject({
    state: "review", reason: "No delivered selector names the grammar part",
  });
});
