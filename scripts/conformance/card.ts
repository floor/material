import assert from "node:assert/strict";
import { CONFORMANCE_PROPERTIES, createConformanceHarness, fixtureEngine, selectFixtureCases, type Case, type Part } from "./measure";
import type { CardComponent, CardConfig } from "../../src/components/card/types";

type CardCase = { variant: CardConfig["variant"]; dragged?: boolean; disabled?: boolean; pressed?: boolean };

const mount: Case["mount"] = (mtrl, host, data) => {
  const { variant, dragged, disabled, pressed } = data as CardCase;
  const create = mtrl.createCard as unknown as (config: CardConfig) => CardComponent;
  const card = create({
    variant,
    clickable: !disabled,
    draggable: !!dragged,
    // The static press layer isolates the token from the animated ripple.
    ...(pressed && { ripple: false }),
    class: disabled ? "mtrl-card--state-disabled" : undefined,
  });
  const content = document.createElement("div");
  content.className = "mtrl-card__content";
  content.textContent = "Card content";
  card.addContent(content);
  host.append(card.element);
  if (!card.element.classList.contains(`mtrl-card--${variant}`)) throw new Error(`Wrong card variant: ${variant}`);
  if (dragged && card.element.getAttribute("draggable") !== "true") throw new Error("Card is not draggable");
};

const parts: Part[] = [
  { name: "card", selector: ".mtrl-card" },
  { name: "content", selector: ".mtrl-card__content" },
  { name: "layer", selector: ".mtrl-card", pseudo: "::before" },
  { name: "after", selector: ".mtrl-card", pseudo: "::after" },
  { name: "wave", selector: ".mtrl-ripple-wave" },
];

const states = ["rest", "hover", "focus", "pressed", "disabled", "dragged"] as const;
const verifiedStates: Partial<Record<typeof states[number], string>> = {
  hover: ".mtrl-card:hover",
  focus: ".mtrl-card:focus-visible",
  pressed: ".mtrl-card:active",
  disabled: ".mtrl-card--state-disabled",
  dragged: ".mtrl-card--dragging",
};
const variants = ["elevated", "filled", "outlined"] as const;
const cases: Case[] = variants.flatMap(variant =>
  (["light", "dark"] as const).flatMap(scheme => states.map(state => ({
    id: `${variant}/${scheme}/${state}`,
    mount, scheme, settleTransitions: true, properties: [...CONFORMANCE_PROPERTIES, "textAlign"],
    state,
    config: { variant, dragged: state === "dragged", disabled: state === "disabled", pressed: state === "pressed" },
    parts: [...parts, ...(verifiedStates[state] ? [{ name: "verifiedState", selector: verifiedStates[state] }] : [])],
  }))),
);

const engine = fixtureEngine();
const harness = await createConformanceHarness({ component: "card", engine });
try {
  const rows = await harness.measure(selectFixtureCases(cases));
  for (const row of rows) {
    assert.ok(row.parts.card && row.parts.content, row.id);
    if (row.state !== "rest") assert.ok(row.parts.verifiedState, row.id);
  }
  console.log(JSON.stringify({ source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
