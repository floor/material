import assert from "node:assert/strict";
import { CONFORMANCE_PROPERTIES, createConformanceHarness, fixtureEngine, selectFixtureCases, type Case, type Part } from "./measure";
import type { CardComponent, CardConfig } from "../../src/components/card/types";

type CardCase = { variant: CardConfig["variant"]; dragged?: boolean; disabled?: boolean; icon?: boolean };

const mount: Case["mount"] = (mtrl, host, data) => {
  const { variant, dragged, disabled, icon } = data as CardCase;
  const create = mtrl.createCard as unknown as (config: CardConfig) => CardComponent;
  const iconHtml = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12z"/></svg>';
  const card = create({
    variant,
    clickable: !disabled,
    draggable: !!dragged,
    class: disabled ? "mtrl-card--state-disabled" : undefined,
    ...(icon ? { header: { title: "Card title", icon: iconHtml } } : {}),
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
const variants = ["elevated", "filled", "outlined"] as const;
// Run states as the outer loop with `dragged` last: in WebKit, a native HTML5
// drag leaves pointerdown wedged for subsequent `pressed` ripple waves on the
// same page, so all `pressed` cases must run before any `dragged` case.
const cases: Case[] = states.flatMap(state =>
  variants.flatMap(variant =>
    (["light", "dark"] as const).map(scheme => ({
      id: `${variant}/${scheme}/${state}`,
      mount, scheme, settleTransitions: true, properties: [...CONFORMANCE_PROPERTIES, "textAlign"],
      state,
      config: { variant, dragged: state === "dragged", disabled: state === "disabled" },
      parts: [...parts, ...(state === "hover" || state === "pressed" || state === "focus"
        ? [{ name: "activeState", selector: `.mtrl-card:${state === "pressed" ? "active" : state === "focus" ? "focus-visible" : "hover"}` }]
        : [])],
      ...(state === "disabled"
        ? { stateProbe: { target: { selector: ".mtrl-card" }, marker: { selector: ".mtrl-card.mtrl-card--state-disabled" } } }
        : state === "dragged"
          ? { stateProbe: { target: { selector: ".mtrl-card" }, marker: { selector: ".mtrl-card.mtrl-card--dragging" }, drag: { x: 40, y: 40 } } }
          : state === "pressed"
            ? { stateProbe: { target: { selector: ".mtrl-card" }, marker: { selector: ".mtrl-card .mtrl-ripple-wave" }, layer: { part: "wave" } } }
            : {}),
      // The card paints its container fill directly.
      ...(state === "rest"
        ? { declaredGaps: [{ part: "surface-tint-layer", reason: "The card paints its container fill directly and has no separately painted surface tint layer.", disposition: "literal" as const }] }
        : {}),
    })),
  ),
);

const iconCases: Case[] = variants.flatMap(variant =>
  (["light", "dark"] as const).map(scheme => ({
    id: `${variant}/${scheme}/icon`,
    mount, scheme, settleTransitions: true, properties: [...CONFORMANCE_PROPERTIES],
    state: "rest" as const,
    config: { variant, icon: true },
    parts: [...parts, { name: "icon", selector: ".mtrl-card__header-icon" }],
  })),
);

const chosen = selectFixtureCases([...cases, ...iconCases]);
const engine = fixtureEngine();
const harness = await createConformanceHarness({ component: "card", engine });
try {
  const rows = await harness.measure(chosen);
  for (const row of rows) {
    assert.ok(row.parts.card && row.parts.content, row.id);
    if (["hover", "pressed", "focus"].includes(row.state)) assert.ok(row.parts.activeState, row.id);
  }
  console.log(JSON.stringify({ source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
