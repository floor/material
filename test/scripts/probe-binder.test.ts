import { describe, expect, test } from "bun:test";
import {
  bindProbeTokens, permuteProbeRoles, removeProbePart, type BinderInput, type BindingTarget, type ProbeElement,
} from "../../scripts/conformance/probe-bindings";

import { proveProbeBindings } from "../../scripts/conformance/probe-proof-bindings";
import { snapshotCases } from "../../scripts/conformance/probe-snapshot-bindings";

const label: ProbeElement = {
  id: "label", partNames: ["label"], selectors: [".control__label"],
  styles: { color: "rgb(11, 22, 33)" }, ownText: true,
  box: { width: 20, height: 12 }, visible: true,
};
const icon: ProbeElement = {
  id: "icon", partNames: ["icon"], selectors: [".control__icon"],
  styles: { color: "rgb(22, 33, 44)" }, currentColourSvg: ["fill"],
  box: { width: 16, height: 16 }, visible: true,
};
const labelTarget: BindingTarget = {
  token: "md.comp.button.filled.label-text.color", component: "button", role: "on-primary",
  part: "label-text", property: "color", state: "rest", context: { variant: "filled" },
};
const iconTarget: BindingTarget = {
  token: "md.comp.button.filled.icon.color", component: "button", role: "on-secondary",
  part: "icon", property: "color", state: "rest", context: { variant: "filled" },
};
const input: BinderInput = {
  roles: [
    { id: "on-primary", kind: "colour", markers: [{ value: "#0B1621", channel: "rgb" }] },
    { id: "on-secondary", kind: "colour", markers: [{ value: "#16212C", channel: "rgb" }] },
  ],
  cases: [{ component: "button", id: "filled/rest", state: "rest", entered: true, context: { variant: "filled" }, elements: [label, icon] }],
  sidecar: [
    { selector: ".control__label", property: "color", role: "on-primary", part: "label-text" },
    { selector: ".control__icon", property: "color", role: "on-secondary", part: "icon" },
  ],
  targets: [labelTarget, iconTarget],
};

describe("probe binder", () => {
  test("binds visible text and icon with exact part and role witnesses", () => {
    const results = bindProbeTokens(input);
    expect(results.map(row => row.state)).toEqual(["bound", "bound"]);
    expect(results.map(row => row.candidates[0]?.element)).toEqual(["label", "icon"]);
    expect(results[0]?.candidates[0]?.selectors).toEqual([".control__label"]);
  });

  test("does not bind an inherited role or a CSS selector for a different part", () => {
    const fixture = input.cases[0]!;
    const inherited = { ...label, ownText: false };
    const muted = bindProbeTokens({ ...input, cases: [{ ...fixture, elements: [inherited, icon] }] });
    expect(muted[0]?.state).toBe("literal");
    const wrongPart = bindProbeTokens({ ...input, sidecar: input.sidecar.map(row => ({ ...row, part: "container" })) });
    expect(wrongPart.map(row => row.state)).toEqual(["review", "review"]);
  });

  test("permutes unlike roles within the same component and kind without auto-bindings", () => {
    const targets = permuteProbeRoles(input);
    expect(targets.map(token => token.role)).toEqual(["on-secondary", "on-primary"]);
    expect(bindProbeTokens({ ...input, targets }).filter(row => row.state === "bound")).toEqual([]);
  });

  test("removing a part leaves a fixture gap even when another node paints its role", () => {
    const fixture = input.cases[0]!;
    const unrelated = { ...icon, ownText: true, styles: label.styles };
    const cases = [{ ...fixture, elements: [label, unrelated] }];
    const removed = removeProbePart({ ...input, cases }, "button", "label-text");
    const result = bindProbeTokens({ ...input, cases: removed, targets: [labelTarget] })[0];
    expect(result?.state).toBe("fixture-gap");
    expect(result?.candidates.map(candidate => candidate.element)).toEqual(["icon"]);
  });

  test("requires the requested case context and a held state witness", () => {
    const fixture = input.cases[0]!;
    const targets = [{ ...labelTarget, state: "hover" as const }];
    const cases = [{ ...fixture, state: "hover" as const, entered: false }];
    expect(bindProbeTokens({ ...input, targets, cases })[0]?.state).toBe("fixture-gap");
    expect(bindProbeTokens({ ...input, targets: [{ ...labelTarget, context: { variant: "tonal" } }] })[0]?.state).toBe("fixture-gap");
  });

  test("does not bind an outline default or a hidden edge", () => {
    const fixture = input.cases[0]!;
    const targets = [{ ...labelTarget, property: "outlineColor" }];
    const sidecar = [{ ...input.sidecar[0]!, property: "outline-color" }];
    for (const [width, style] of [["0px", "solid"], ["2px", "none"]]) {
      const bad = { ...label, styles: { outlineColor: "rgb(11, 22, 33)", outlineWidth: width!, outlineStyle: style! } };
      expect(bindProbeTokens({ ...input, targets, sidecar, cases: [{ ...fixture, elements: [bad] }] })[0]?.state).toBe("literal");
    }
  });

  test("a transparent colour cannot be a painted witness", () => {
    const fixture = input.cases[0]!;
    const element = { ...label, styles: { color: "rgba(11, 22, 33, 0)" } };
    expect(bindProbeTokens({ ...input, cases: [{ ...fixture, elements: [element] }] })[0]?.state).toBe("literal");
  });

  test("decodes state-layer colour and alpha independently and requires exact values", () => {
    const fixture = input.cases[0]!;
    const element = {
      ...label, id: "state-layer", partNames: ["state-layer"], selectors: [".control::before"],
      styles: { "background-color": "color(srgb 0.1 0.2 0.3 / 0.071)" },
    };
    const roles: BinderInput["roles"] = [
      { id: "primary", kind: "colour", markers: [{ value: "#1A334D", channel: "rgb" }] },
      { id: "hover", kind: "opacity", markers: [{ value: "0.071", channel: "alpha" }] },
      { id: "focus", kind: "opacity", markers: [{ value: "0.072", channel: "alpha" }] },
    ];
    const sidecar = roles.map(role => ({
      selector: ".control::before", part: "state-layer", property: "background-color", role: role.id,
    }));
    const targets = roles.map(role => ({ ...labelTarget, token: role.id, role: role.id, property: "background-color", part: "state-layer" }));
    expect(bindProbeTokens({ roles, sidecar, targets, cases: [{ ...fixture, elements: [element] }] }).map(row => row.state))
      .toEqual(["bound", "bound", "literal"]);
  });

  test("ranks ambiguous painted elements and leaves a default-free miss on the literal path", () => {
    const fixture = input.cases[0]!;
    const second = { ...label, id: "first", partNames: ["label-text"] };
    const cases = [{ ...fixture, elements: [second, label] }];
    const result = bindProbeTokens({ ...input, cases, targets: [labelTarget] })[0];
    expect(result?.state).toBe("review");
    expect(result?.candidates.map(candidate => candidate.element)).toEqual(["label", "first"]);
    expect(bindProbeTokens({ ...input, targets: [{ ...labelTarget, role: undefined }] })[0]?.state).toBe("literal");
  });

  test("rejects colliding and CSS-default probe markers", () => {
    const roles: BinderInput["roles"] = [
      { id: "surface", kind: "colour", markers: [{ value: "#000000", channel: "rgb" }] },
    ];
    expect(() => bindProbeTokens({ ...input, roles })).toThrow(/Default/);
    const first = input.roles[0]!;
    expect(() => bindProbeTokens({ ...input, roles: [first, { ...first, id: "duplicate" }] })).toThrow(/collision/);
  });
});

test("proof checks reviewed identities and refuses vacuous controls", () => {
  const reviewed = [
    { token: labelTarget.token, case: "filled/rest", element: "label", property: "color" },
    { token: iconTarget.token, case: "filled/rest", element: "icon", property: "color" },
  ];
  const removal = { component: "button", part: "label-text" };
  const report = proveProbeBindings(input, reviewed, removal);
  expect(report.passed).toBe(true);
  expect(report.permutation).toEqual({ attempted: 2, falseBindingRate: 0, falseBindings: [] });
  expect(report.removal).toEqual({ ...removal, affected: 1, removedElements: 1, failures: [] });
  expect(proveProbeBindings(input, [], removal).passed).toBe(false);
  expect(proveProbeBindings(input, reviewed, { component: "select", part: "label-text" }).passed).toBe(false);
  const wrong = [{ ...reviewed[0]!, property: "background-color" }];
  expect(proveProbeBindings(input, wrong, removal).reviewed.identical).toBe(0);
});

test("snapshot adaptation keeps pseudo paint, selectors and failed state proof separate", () => {
  const cases = snapshotCases({
    schema: 1, component: "select", engine: "chromium", complete: true, exit: 0, caseCount: 1, theme: { kind: "control", source: null, css: [] },
    cases: [{
      id: "outlined/light/focus", state: "focus", proof: { status: "unverified" }, context: { variant: "outlined" },
      nodes: [{
        id: "0", parts: ["field"], selectors: [".field"], style: { color: "red" }, ownText: " ",
        paint: { width: 30, height: 20, visible: true, opacity: 1 },
        pseudos: [{
          id: "0::before", parts: ["state-layer"], selectors: [".field::before"], ownText: "", style: { opacity: "0.12" },
          paint: { width: 30, height: 20, visible: true, opacity: 0 },
        }],
      }],
    }],
  }, fixture => ({ variant: String(fixture.context.variant) }));
  expect(cases[0]).toMatchObject({ state: "focus-visible", entered: false, context: { variant: "outlined" } });
  expect(cases[0]?.elements.map(node => [node.id, node.ownText, node.visible, node.selectors]))
    .toEqual([["0", false, true, [".field"]], ["0::before", false, false, [".field::before"]]]);
});

test("property-qualified role markers cannot bypass the token's paint property", () => {
  const role = { ...input.roles[0]!, markers: [{ ...input.roles[0]!.markers[0]!, property: "color" }] };
  const target = { ...labelTarget, property: "background-color" };
  expect(bindProbeTokens({ ...input, targets: [target], roles: [role] })[0]?.state).toBe("literal");
});

test("matches ordinary and unscoped tokens only to ordinary and unscoped cases", () => {
  const original = input.cases[0]!;
  const cases = [
    { ...original, id: "selected", context: { variant: "filled", toggle: "selected" } },
    { ...original, id: "error", context: { variant: "filled", scope: "error" } },
    original,
  ];
  expect(bindProbeTokens({ ...input, cases })[0]?.candidates.map(candidate => candidate.case)).toEqual(["filled/rest"]);
});

test("derives case coordinates from the serialized mount configuration", () => {
  const cases = snapshotCases({
    schema: 1, component: "select", engine: "chromium", complete: true, exit: 0, caseCount: 2, theme: { kind: "control", source: null, css: [] },
    cases: [
      { id: "error", state: "focus", proof: { status: "verified" }, context: { config: { variant: "outlined", error: true } }, nodes: [] },
      { id: "popup", state: "rest", proof: { status: "verified" }, context: { config: { variant: "filled", popup: true } }, nodes: [] },
    ],
  });
  expect(cases.map(fixture => fixture.context)).toEqual([
    { variant: "outlined", scope: "error" }, { variant: "filled", scope: "popup" },
  ]);
});

test("interaction colour needs a positive state selector and unambiguous declarations", () => {
  const ordinary = input.cases[0]!;
  const target = { ...labelTarget, state: "hover" as const };
  const exact = { ...input.sidecar[0]!, selector: ".control:hover .control__label" };
  const conflict = { ...exact, selector: ".select.control:hover .control__label", role: iconTarget.role! };
  const paint = { ...label, selectors: [...label.selectors, exact.selector, conflict.selector, ".control:not(:hover) .control__label"] };
  const fixture = { ...ordinary, state: "hover" as const, elements: [paint] };
  const checks = { ...input, targets: [target], cases: [fixture] };
  expect(bindProbeTokens({ ...checks, sidecar: [exact] })[0]?.state).toBe("bound");
  expect(bindProbeTokens({ ...checks, sidecar: [exact, conflict] })[0]?.state).toBe("review");
  expect(bindProbeTokens({ ...checks, sidecar: [input.sidecar[0]!] })[0]?.state).toBe("review");
  expect(bindProbeTokens({ ...checks, sidecar: [{ ...exact, selector: ".control:not(:hover) .control__label" }] })[0]?.state)
    .toBe("review");
});

test("uses the authored WebKit text fill only when the element paints text", () => {
  const target = { ...labelTarget, property: "webkitTextFillColor" };
  const fills = { ...input.sidecar[0]!, property: "-webkit-text-fill-color" };
  const element = { ...label, styles: { color: "rgb(11, 22, 33)", "-webkit-text-fill-color": "rgb(22, 33, 44)" } };
  const fixture = input.cases[0]!;
  const withElement = (node: ProbeElement) => ({ ...input, cases: [{ ...fixture, elements: [node] }] });
  expect(bindProbeTokens({ ...withElement(element), targets: [labelTarget] })[0]?.state).toBe("literal");
  const text = { ...element, styles: { ...element.styles, "-webkit-text-fill-color": "rgb(11, 22, 33)" } };
  const bound = bindProbeTokens({ ...withElement(text), targets: [target], sidecar: [fills] })[0];
  expect(bound?.state).toBe("bound");
  expect(bound?.candidates[0]?.property).toBe("-webkit-text-fill-color");
  expect(bindProbeTokens({ ...withElement({ ...text, ownText: false }), targets: [target], sidecar: [fills] })[0]?.state)
    .toBe("literal");
});

test("binds inherited text colour through a witnessed ancestor and a separate part selector", () => {
  const parent = { ...label, id: "parent", partNames: ["container"], selectors: [".control:hover"], ownText: false };
  const middle = { ...parent, id: "middle", parent: parent.id, selectors: [] };
  const text = { ...label, id: "text", parent: middle.id, partNames: ["text"], selectors: [".control__text", ".control:hover .control__text"] };
  const sidecar = [{ ...input.sidecar[0]!, selector: ".control:hover", part: "container" }];
  const target = { ...labelTarget, state: "hover" as const };
  const fixture = { ...input.cases[0]!, state: "hover" as const };
  const run = (elements: ProbeElement[]) => bindProbeTokens({ ...input, sidecar, targets: [target], cases: [{ ...fixture, elements }] })[0];
  expect(run([parent, middle, text])?.candidates[0]).toMatchObject({
    element: "text", inheritance: { ancestor: "parent", paintedElement: "text", partSelector: ".control:hover .control__text" },
  });
  const exact = { ...input, sidecar, targets: [target], cases: [{ ...fixture, elements: [parent, middle, text] }] };
  const part = { selector: ".control:hover .control__text", part: "label-text" };
  expect(bindProbeTokens({ ...exact, parts: [part] })[0]?.state).toBe("bound");
  expect(bindProbeTokens({ ...exact, parts: [] })[0]?.state).toBe("fixture-gap");
  expect(bindProbeTokens({ ...exact, parts: [part, { ...part, part: "supporting-text" }] })[0]?.state)
    .toBe("fixture-gap");
  const unrelated = { ...middle, styles: { color: "rgb(11, 22, 33)" }, selectors: [".section"] };
  expect(run([parent, { ...unrelated, styles: icon.styles }, text])?.state).toBe("review");
  expect(run([parent, middle, { ...text, selectors: [".control__text"] }])?.state).toBe("review");
  expect(run([parent, middle, { ...text, selectors: [".unrelated__caption"] }])?.state).toBe("fixture-gap");
  expect(run([{ ...parent, selectors: [".control"] }, middle, text])?.state).toBe("review");
});

test("delegates inherited icon paint only to a visible currentColor SVG descendant", () => {
  const parent = { ...icon, id: "parent", selectors: [".control"], partNames: ["container"], currentColourSvg: undefined };
  const wrapper = { ...icon, parent: parent.id, currentColourSvg: undefined };
  const path = { ...icon, id: "path", parent: wrapper.id, partNames: [], selectors: [] };
  const sidecar = [{ ...input.sidecar[1]!, selector: ".control", part: "container" }];
  const fixture = { ...input.cases[0]!, elements: [parent, wrapper, path] };
  const run = (elements: ProbeElement[]) => bindProbeTokens({ ...input, sidecar, targets: [iconTarget], cases: [{ ...fixture, elements }] })[0];
  expect(run(fixture.elements)?.candidates[0]).toMatchObject({
    element: "icon", inheritance: { ancestor: "parent", paintedElement: "path", partSelector: ".control__icon" },
  });
  expect(run([parent, wrapper, { ...path, visible: false }])?.state).toBe("literal");
});

test("state-layer alpha reads either a CSS opacity or a painted background alpha", () => {
  const role = { id: "hover", kind: "opacity" as const, markers: [{ value: "0.081", channel: "alpha" as const }] };
  const target = { ...labelTarget, role: role.id, state: "hover" as const,
    part: "state-layer", property: "background-color", alternateProperty: "opacity" };
  const selector = ".control:hover::before";
  const layer = { ...label, selectors: [selector], partNames: ["state-layer"], ownText: false };
  const fixture = { ...input.cases[0]!, state: "hover" as const };
  for (const [property, value, channel] of [
    ["opacity", "0.081", "css"], ["background-color", "color(srgb 0.1 0.2 0.3 / 0.081)", "alpha"],
  ] as const) {
    const styles = { "background-color": "rgb(11, 22, 33)", [property]: value };
    const sidecar = [{ selector, property, role: role.id, part: "state-layer", channel }];
    const cases = [{ ...fixture, elements: [{ ...layer, styles }] }];
    expect(bindProbeTokens({ roles: [role], targets: [target], sidecar, cases })[0]?.candidates[0]?.property).toBe(property);
  }
});

test("colliding typography tuples need independent citations for all of their metrics", () => {
  const values = { "font-size": "14.01px", "font-weight": "501" };
  const roles: BinderInput["roles"] = ["label-large", "title-small"].map(id => ({
    id, kind: "typography", markers: Object.entries(values).map(([property, value]) => ({
      property, value, witnessRole: id + "." + property,
    })),
  }));
  const cases = [{ ...input.cases[0]!, elements: [{ ...label, styles: values }] }];
  const witness = (role: BinderInput["roles"][number]) => role.markers.map(marker => ({
    selector: label.selectors[0]!, part: labelTarget.part, role: marker.witnessRole!, property: marker.property!,
  }));
  const target = { ...labelTarget, property: "font-size", role: roles[0]!.id };
  const allowedRoleCollisions = [roles.map(role => role.id)];
  const check = { roles, cases, targets: [target], sidecar: witness(roles[0]!) };
  expect(() => bindProbeTokens(check)).toThrow("Probe value collision");
  expect(bindProbeTokens({ ...check, allowedRoleCollisions })[0]?.state).toBe("bound");
  expect(bindProbeTokens({ ...check, allowedRoleCollisions, targets: [{ ...target, role: roles[1]!.id }] })[0]?.state)
    .toBe("review");
  expect(bindProbeTokens({ ...check, allowedRoleCollisions, sidecar: roles.flatMap(witness) })[0]?.state).toBe("review");
  const withoutPart = removeProbePart(check, "button", "label-text");
  expect(bindProbeTokens({ ...check, allowedRoleCollisions, cases: withoutPart })[0]?.state).toBe("fixture-gap");
});

test("uses a verified interaction on the same DOM path for invariant paint", () => {
  const parent = { ...icon, id: "button", partNames: ["container"], selectors: [".control"] };
  const child = { ...label, parent: parent.id };
  const witnesses = [
    { kind: "fixture", node: label.id, selector: ".control__label:hover" },
    { kind: "native", node: label.id, selector: ".control__label" },
  ];
  const fixture = { ...input.cases[0]!, state: "hover" as const, stateWitnesses: witnesses, elements: [parent, child] };
  const target = { ...labelTarget, state: "hover" as const };
  const probe = { ...input, cases: [fixture], targets: [target] };
  expect(bindProbeTokens(probe)[0]).toMatchObject({
    state: "bound",
    candidates: [{ element: child.id, selectors: [".control__label"], interaction: { node: label.id, selector: ".control__label:hover" } }],
  });
  const ancestorOnly = { ...fixture, stateWitnesses: witnesses.map(row => ({ ...row, node: parent.id })) };
  expect(bindProbeTokens({ ...probe, cases: [ancestorOnly] })[0]?.state).toBe("review");
  const noNative = { ...fixture, stateWitnesses: witnesses.slice(0, 1) };
  expect(bindProbeTokens({ ...probe, cases: [noNative] })[0]?.state).toBe("review");
  const conflicting = [...probe.sidecar, { ...probe.sidecar[0]!, role: "other-colour" }];
  expect(bindProbeTokens({ ...probe, sidecar: conflicting })[0]?.state).toBe("review");
  const removed = removeProbePart(probe, "button", "label-text");
  expect(bindProbeTokens({ ...probe, cases: removed })[0]?.state).toBe("fixture-gap");
});

test("qualifies inherited paint with a verified hold on its originating control", () => {
  const parent = { ...label, id: "button", selectors: [".control"], partNames: ["container"], ownText: false };
  const child = { ...label, parent: parent.id };
  const witnesses = [
    { kind: "fixture", node: parent.id, selector: ".control:active" },
    { kind: "native", node: parent.id, selector: ".control" },
  ];
  const fixture = { ...input.cases[0]!, state: "pressed" as const, stateWitnesses: witnesses, elements: [parent, child] };
  const target = { ...labelTarget, state: "pressed" as const };
  const sidecar = [{ ...input.sidecar[0]!, selector: ".control", part: "container" }];
  const probe = { ...input, cases: [fixture], targets: [target], sidecar };
  expect(bindProbeTokens(probe)[0]).toMatchObject({
    state: "bound",
    candidates: [{ element: child.id, inheritance: { ancestor: parent.id, paintedElement: child.id },
      interaction: { node: parent.id, selector: ".control:active" } }],
  });
  const release = { ...fixture, stateWitnesses: [{ ...witnesses[0]!, selector: ".control.active" }, witnesses[1]!] };
  expect(bindProbeTokens({ ...probe, cases: [release] })[0]?.state).toBe("review");
});

test("qualifies an inherited disabled colour with a held receipt on its control", () => {
  const control = { ...label, id: "button", partNames: ["container"], selectors: [".control"], ownText: false, styles: icon.styles };
  const glyph = { ...icon, id: "glyph", parent: control.id, selectors: [".control__icon"] };
  const held = { state: "disabled" as const, nodes: [
    { node: control.id, classes: [], matchedStateSelectors: [":disabled"], paintsLayer: false },
  ] };
  const sidecar = [{ selector: ".control", property: "color", role: iconTarget.role!, part: "container" }];
  const target = { ...iconTarget, state: "disabled" as const };
  const fixture = { ...input.cases[0]!, state: "disabled" as const, elements: [control, glyph], heldProof: held };
  const probe = { ...input, sidecar, targets: [target], cases: [fixture] };
  expect(bindProbeTokens(probe)[0]).toMatchObject({
    state: "bound",
    candidates: [{ element: glyph.id, interaction: { node: control.id, selector: ":disabled" } }],
  });
  const unheld = { ...fixture, heldProof: undefined };
  expect(bindProbeTokens({ ...probe, cases: [unheld] })[0]?.state).toBe("review");
  const wrongAncestor = { ...fixture, heldProof: { state: "disabled" as const, nodes: [
    { node: glyph.id, classes: [], matchedStateSelectors: [":disabled"], paintsLayer: false },
  ] } };
  expect(bindProbeTokens({ ...probe, cases: [wrongAncestor] })[0]?.state).toBe("review");
});

test("the snapshot keeps scrolled app bar paint outside the baseline context", () => {
  const cases = snapshotCases({
    schema: 1, component: "top-app-bar", engine: "chromium", complete: true, exit: 0, caseCount: 1,
    theme: { kind: "control", source: null, css: [] },
    cases: [{ id: "medium/scrolled", state: "rest", proof: { status: "verified" }, context: { config: { scrolled: true } }, nodes: [] }],
  });
  expect(cases[0]?.context).toEqual({ scope: "on-scroll" });
});
