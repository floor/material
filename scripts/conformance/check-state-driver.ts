import assert from "node:assert/strict";
import { createConformanceHarness, type Case } from "./measure";
import type { StateProbe } from "./state-driver";

const target = { selector: "#state-fixture >>> button" };
const parts: Case["parts"] = [
  { name: "root", ...target },
  { name: "layer", ...target, pseudo: "::before" },
];
const probe: StateProbe = {
  target,
  layer: { part: "layer" },
  elevation: "root",
};

const mount: Case["mount"] = (_module, host, config) => {
  const { selected, disabled } = (config ?? {}) as { selected?: boolean; disabled?: boolean };
  const holder = document.createElement("div");
  holder.id = "state-fixture";
  const shadow = holder.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
    button { width: 96px; height: 48px; border: 0; touch-action: none; }
    button::before { content: ""; background: rgb(20, 40, 60); opacity: 0; }
    button:hover:enabled::before { opacity: 0.1; }
    button:focus-visible::before { opacity: 0.2; }
    button:active:enabled::before { background: rgba(100, 50, 25, 0.5); opacity: 0.4; }
    button:enabled[data-dragged]::before { opacity: 0.8; }
    button:disabled::before { opacity: 0.12; }
    button[aria-pressed=true] { box-shadow: 0 1px 3px #0005, 0 4px 8px 3px #0002; }
    button[data-dragged] { box-shadow: 0 2px 3px #0005, 0 6px 10px 4px #0002; }
  `;
  const button = document.createElement("button");
  button.textContent = "Measure";
  button.disabled = !!disabled;
  button.setAttribute("aria-pressed", String(!!selected));
  let startX = 0;
  button.addEventListener("pointerdown", event => {
    if (!event.isTrusted) return;
    startX = event.clientX;
    button.dataset.held = "true";
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener("pointermove", event => {
    if (event.isTrusted && event.buttons === 1 && Math.abs(event.clientX - startX) >= 20) {
      button.dataset.dragged = "true";
    }
  });
  button.addEventListener("pointerup", event => {
    if (!event.isTrusted) return;
    button.dataset.released = "true";
    delete button.dataset.held;
    delete button.dataset.dragged;
  });
  shadow.append(style, button);
  host.append(holder);
};

function stateCase(id: string, state: Case["state"], stateProbe: StateProbe = probe, config?: unknown): Case {
  // Deliberately omit the probe's paint and shadow properties. The harness must read them.
  return { id, state, mount, parts, properties: ["width"], stateProbe, config };
}

const cases = [
  stateCase("rest", "rest"),
  stateCase("hover", "hover"),
  stateCase("focus-visible", "focus-visible"),
  stateCase("pressed", "pressed", { ...probe, marker: { selector: "#state-fixture >>> button[data-held]" } }),
  stateCase("dragged", "dragged", {
    ...probe,
    marker: { selector: "#state-fixture >>> button[data-dragged]" },
    drag: { x: 28, y: 0 },
  }),
  stateCase("disabled", "disabled", probe, { disabled: true }),
  stateCase("selected/hover", "hover", { ...probe, selection: "selected" }, { selected: true }),
  stateCase("unselected/rest", "rest", { ...probe, selection: "unselected" }),
];

const expected = [
  ["#14283C", 0, "Level0"], ["#14283C", 0.1, "Level0"], ["#14283C", 0.2, "Level0"],
  ["#643219", 0.2, "Level0"], ["#643219", 0.4, "Level4"], ["#14283C", 0.12, "Level0"],
  ["#14283C", 0.1, "Level3"], ["#14283C", 0, "Level0"],
];

for (const engine of ["chromium", "webkit"] as const) {
  const harness = await createConformanceHarness({ component: "divider", engine });
  try {
    const rows = await harness.measure(cases);
    const readings = rows.map(row => row.stateReading);
    assert.deepEqual(readings.map(reading => [reading?.layer?.colour, reading?.layer?.opacity, reading?.elevation?.level]), expected,
      `${engine}: the driver should read actual paint and elevation for all eight cases`);
    console.log(`${engine}: eight real-input state readings match`);
    await assert.rejects(harness.measure([stateCase("wrong-selection", "rest", { ...probe, selection: "selected" })]), /selected/);
    const missingMarker = { selector: "#state-fixture >>> button[data-never]" };
    await assert.rejects(harness.measure([stateCase("missing-press", "pressed", { ...probe, marker: missingMarker })]), /missing-press/);
    assert.equal(await harness.page.locator("#state-fixture button[data-released=true]").count(), 1, `${engine}: the failed read sent a trusted release`);
    assert.equal(await harness.page.locator("#state-fixture button[data-held]").count(), 0, `${engine}: the failed read cleared the held marker`);
    console.log(`${engine}: rejected a wrong selection and cleaned up a failed held press`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await harness.close();
  }
}
if (!process.exitCode) console.log("Shared conformance state driver passed in Chromium and WebKit.");
