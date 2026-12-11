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

test("Snackbar pressed opacity requires a held wave inside the matching control", () => {
  const close = ".mtrl-snackbar .mtrl-icon-button.mtrl-snackbar__close";
  const active = ".mtrl-ripple-wave.active";
  const wave = { ...node, id: "0/1/1", parent: "0/1", selectors: [active], parts: ["icon.state-layer"],
    style: { opacity: "0.1" }, paint: { ...node.paint, background: true } };
  const button = { ...node, id: "0/1", selectors: [close], parts: ["close"] };
  const pressed = { ...fixture, state: "pressed" as const, nodes: [wave, button],
    proof: { status: "verified" as const, held: { state: "pressed" as const,
      nodes: [{ node: wave.id, classes: ["mtrl-ripple-wave", "active"], paintsLayer: true,
        matchedStateSelectors: [".mtrl-ripple-wave.active:not(.fade-out)"] }],
    } },
  };
  const stock: ProbeSnapshot = { ...snapshot, component: "snackbar",
    theme: { ...snapshot.theme, kind: "control" }, cases: [pressed] };
  const delivery = { ...sidecar, deliveries: { "styles.css": {
    ...sidecar.deliveries["styles.css"], parts: { snackbar: { [close]: "icon" }, ripple: { [active]: "state-layer" } },
  } } };
  const opacity = { ...target, fixturePart: "icon.state-layer", grammarPart: "icon.state-layer",
    property: "opacity", state: "pressed" as const };
  expect(readProbeLiterals(stock, delivery, [opacity])[0]).toMatchObject({
    state: "read", reading: { element: wave.id, value: "0.1", selectors: [close, active] },
  });
  const unrelated = { ...pressed, nodes: [{ ...wave, parent: "0/2" }, button] };
  expect(readProbeLiterals({ ...stock, cases: [unrelated] }, delivery, [opacity])[0]?.state).toBe("review");
  const released = { ...pressed, proof: { ...pressed.proof, held: undefined } };
  expect(readProbeLiterals({ ...stock, cases: [released] }, delivery, [opacity])[0]?.state).toBe("review");
});

test("a compound literal joins the exact leaf to an authored owning slot", () => {
  const slot = ".mtrl-toolbar__fab";
  const fab = ".mtrl-fab";
  const leaf = { ...node, id: "0/1/0", parent: "0/1", parts: ["fab"], selectors: [fab], style: { width: "56px" } };
  const host = { ...node, id: "0/1", selectors: [slot] };
  const stock: ProbeSnapshot = { ...snapshot, component: "toolbar", theme: { ...snapshot.theme, kind: "control" },
    cases: [{ ...fixture, nodes: [host, leaf] }] };
  const delivery = { ...sidecar, deliveries: { "styles.css": {
    ...sidecar.deliveries["styles.css"], parts: { toolbar: { [slot]: "fab" }, fab: { [fab]: "container" } },
  } } };
  const width = { ...target, fixturePart: "fab", grammarPart: "fab.container", property: "width" };
  expect(readProbeLiterals(stock, delivery, [width])[0]).toMatchObject({
    state: "read", reading: { element: leaf.id, selectors: [slot, fab], value: "56px" },
  });
  const unrelated = { ...stock, cases: [{ ...fixture, nodes: [{ ...host, id: "0/2" }, leaf] }] };
  expect(readProbeLiterals(unrelated, delivery, [width])[0]?.state).toBe("review");
  expect(readProbeLiterals(stock, delivery, [{ ...width, grammarPart: "fab.icon" }])[0]?.state).toBe("review");
});

test("the carousel firstLayer alias identifies only the item's before pseudo and still requires paint", () => {
  const itemSelector = ".mtrl-carousel__item";
  const layerSelector = `${itemSelector}:hover::before`;
  const item = { ...node, id: "0/1", parts: ["first"], selectors: [itemSelector] };
  const layer = { ...node, id: item.id + "::before", parts: ["firstLayer"], selectors: [layerSelector],
    paint: { ...node.paint, background: true }, style: { "background-color": "rgb(11, 22, 33)" } };
  const hovered = { ...fixture, state: "hover" as const, nodes: [{ ...item, pseudos: [layer] }] };
  const stock: ProbeSnapshot = { ...snapshot, component: "carousel", theme: { ...snapshot.theme, kind: "control" },
    cases: [hovered] };
  const delivery = { ...sidecar, deliveries: { "styles.css": {
    ...sidecar.deliveries["styles.css"], parts: { carousel: { [layerSelector]: "state-layer" } },
  } } };
  const colour = { ...target, fixturePart: "state-layer", grammarPart: "state-layer",
    property: "background-color", state: "hover" as const };
  expect(readProbeLiterals(stock, delivery, [colour])[0]).toMatchObject({
    state: "read", reading: { element: layer.id, value: "rgb(11, 22, 33)" },
  });
  const unpainted = { ...layer, paint: { ...layer.paint, visible: false, background: false } };
  expect(readProbeLiterals({ ...stock, cases: [{ ...hovered, nodes: [{ ...item, pseudos: [unpainted] }] }] },
    delivery, [colour])[0]).toMatchObject({ state: "review", reason: "The captured part did not paint" });
  for (const bad of [
    { ...item, selectors: [".mtrl-carousel__layer"], pseudos: [layer] },
    { ...item, pseudos: [{ ...layer, id: item.id + "::after" }] },
  ]) {
    expect(readProbeLiterals({ ...stock, cases: [{ ...hovered, nodes: [bad] }] }, delivery, [colour])[0]?.state).toBe("fixture-gap");
  }
  expect(readProbeLiterals({ ...stock, component: "button" }, delivery, [colour])[0]?.state).toBe("fixture-gap");
});
