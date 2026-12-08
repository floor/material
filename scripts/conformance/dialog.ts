import assert from "node:assert/strict";
import { CONFORMANCE_PROPERTIES, createConformanceHarness, fixtureEngine, selectFixtureCases, type Case, type Part } from "./measure";
import type { DialogComponent, DialogConfig } from "../../src/components/dialog/types";

type Fixture = { size: "small" | "medium" | "large" | "fullscreen"; wrap: boolean; closeButton?: boolean; divider?: boolean; subhead?: boolean; icon?: boolean; scrolled?: boolean; blurOnRest?: boolean };

const ICON = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';

const mount: Case["mount"] = (mtrl, host, data) => {
  const { size, wrap, closeButton, divider = true, subhead, icon, scrolled, blurOnRest } = data as Fixture;
  const win = window as Window & { conformanceDialog?: DialogComponent };
  win.conformanceDialog?.destroy();
  Object.assign(host.style, { display: "block", width: "100vw", height: "100vh" });
  document.body.style.padding = "0";
  const create = mtrl.createDialog as unknown as (config: DialogConfig) => DialogComponent;
  const dialog = create({
    size, title: "Discard changes?",
    content: wrap || scrolled ? "The changes on this page will be discarded. ".repeat(18) : "The changes on this page will be discarded.",
    divider,
    ...(subhead ? { subtitle: "This action cannot be undone" } : {}),
    ...(icon ? { icon: ICON } : {}),
    ...(closeButton ? { closeButton: true } : {}),
    buttons: [{ text: "Cancel", variant: "text" }, { text: "Discard", variant: "text" }],
  });
  win.conformanceDialog = dialog;
  const opener = document.createElement("button");
  opener.dataset.conformanceOpener = "";
  opener.textContent = "Open dialog";
  host.append(opener);
  opener.focus();
  dialog.open();
  if (!dialog.isOpen() || !dialog.element.isConnected || dialog.element.inert) throw new Error("Dialog fixture did not open in the document");
  if (blurOnRest) {
    delete dialog.element.dataset.restFocusSettled;
    const deepActive = (): Element | null => {
      let el: Element | null = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return el;
    };
    const deadline = performance.now() + 2000;
    let blurred = false;
    let previous: Element | null | undefined;
    let equalFrames = 0;
    const fail = (message: string) => {
      setTimeout(() => { throw new Error(message); }, 0);
    };
    const poll = () => {
      if (!dialog.isOpen()) {
        fail("Dialog closed before rest focus settled");
        return;
      }
      const active = deepActive();
      if (!blurred) {
        if (active instanceof HTMLElement && dialog.element.contains(active)) {
          active.blur();
          blurred = true;
          previous = undefined;
          equalFrames = 0;
        } else if (performance.now() >= deadline) {
          fail("Dialog rest focus never landed inside dialog before deadline");
          return;
        }
        requestAnimationFrame(poll);
        return;
      }
      if (active instanceof Node && dialog.element.contains(active)) {
        if (active instanceof HTMLElement) active.blur();
        previous = undefined;
        equalFrames = 0;
      } else if (previous !== undefined && active === previous) {
        equalFrames += 1;
        if (equalFrames >= 2) {
          dialog.element.dataset.restFocusSettled = "true";
          return;
        }
      } else {
        previous = active;
        equalFrames = 1;
      }
      if (performance.now() >= deadline) {
        fail("Dialog post-blur activeElement did not stabilize across two consecutive frames before deadline");
        return;
      }
      requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  }
};

const parts = [
  { name: "action", selector: ".mtrl-dialog__footer button" },
  { name: "action2", selector: ".mtrl-dialog__footer button:nth-of-type(2)" },
  { name: "dialog", selector: ".mtrl-dialog" },
  { name: "header", selector: ".mtrl-dialog__header" },
  { name: "title", selector: ".mtrl-dialog__header-title" },
  { name: "subhead", selector: ".mtrl-dialog__header-subtitle" },
  { name: "body", selector: ".mtrl-dialog__content" },
  { name: "footer", selector: ".mtrl-dialog__footer" },
  { name: "divider", selector: ".mtrl-dialog__footer-divider" },
  { name: "close", selector: ".mtrl-dialog__header button" },
  { name: "closeIcon", selector: ".mtrl-dialog__header button svg" },
  { name: "overlay", selector: ".mtrl-dialog__overlay" },
].map(part => ({ ...part, document: true })) satisfies Part[];

const action = parts[0]!.selector;
const widths = [900, 360];
const properties = [...CONFORMANCE_PROPERTIES, "maxHeight", "minWidth", "textAlign", "overflowY", "transitionDuration"];
const restSettledPart: Part = { name: "verifiedState", document: true, selector: ".mtrl-dialog[data-rest-focus-settled='true']" };
const basicGeometry = [900, 320].map(width => ({
  width,
  id: `${width}/medium/light/basic-geometry`,
  mount,
  scheme: "light" as const,
  state: "rest" as const,
  before: 600,
  config: { size: "medium", wrap: false, divider: false, blurOnRest: true },
  properties,
  parts: [...parts, restSettledPart],
}));
const closeFocus = {
  width: 900,
  id: "900/medium/light/close-focus",
  mount, scheme: "light" as const, state: "focus" as const, before: 600,
  config: { size: "medium", wrap: false, closeButton: true },
  focusTarget: ".mtrl-dialog__header button",
  properties,
  parts: [
    ...parts,
    { name: "verifiedClose", document: true, selector: ".mtrl-dialog__header button:focus-visible" },
    { name: "verifiedState", document: true, selector: ".mtrl-dialog__header button:focus-visible" },
  ],
};
// The M3 subhead and full-screen header cases: a subheaded basic dialog,
// and a full-screen dialog whose close-led header and action footer carry
// the full-screen set's header and action-bar tokens. The with-icon icon
// and the on-scroll elevation have no counterpart to mount (api gaps).
const subheadCase = {
  width: 900,
  id: "900/medium/light/subhead",
  mount, scheme: "light" as const, state: "rest" as const, before: 600,
  config: { size: "medium" as const, wrap: false, subhead: true, blurOnRest: true },
  properties, parts: [...parts, restSettledPart],
};
const fullscreenHeaderCase = {
  width: 360,
  id: "360/fullscreen/light/header",
  mount, scheme: "light" as const, state: "rest" as const, before: 600,
  config: { size: "fullscreen" as const, wrap: true, closeButton: true, subhead: true, blurOnRest: true },
  properties, parts: [...parts, restSettledPart],
};
const subheadCases = new Set([subheadCase.id, fullscreenHeaderCase.id]);

const cases = selectFixtureCases([closeFocus, subheadCase, fullscreenHeaderCase, ...basicGeometry, ...widths.flatMap(width => {
  const sizes = width === 360
    ? (["small", "large", "fullscreen", "medium"] as const)
    : (["small", "medium", "large", "fullscreen"] as const);
  return sizes.flatMap(size =>
    (["light", "dark"] as const).flatMap(scheme =>
      (width === 900 && size === "medium" ? ["rest", "hover", "focus", "pressed"] as const : ["rest"] as const)
        .map(state => ({
          width,
          id: `${width}/${size}/${scheme}/${state}`,
          mount, scheme, state, before: 600, config: { size, wrap: width === 360, ...(state === "rest" ? { blurOnRest: true } : {}) },
          focusTarget: state === "rest" ? undefined : action,
          properties,
          parts: [...parts, ...(state !== "rest"
            ? [
                { name: "verifiedAction", document: true, selector: `${action}:${state === "pressed" ? "active" : state === "focus" ? "focus-visible" : "hover"}` },
                { name: "verifiedState", document: true, selector: `${action}:${state === "pressed" ? "active" : state === "focus" ? "focus-visible" : "hover"}` },
              ]
            : [restSettledPart])],
        })),
    ),
  );
})]);

const engine = fixtureEngine();
const harness = await createConformanceHarness({ component: "dialog", engine });
try {
  const rows = [];
  for (const width of [...widths, 320]) {
    const measured = cases.filter(testCase => testCase.width === width);
    if (measured.length === 0) continue;
    await harness.page.setViewportSize({ width, height: 600 });
    rows.push(...await harness.measure(measured));
  }
  for (const row of rows) {
    assert.ok(row.parts.dialog && row.parts.title && row.parts.body && row.parts.action, `${row.id}: ${Object.entries(row.parts).filter(([, part]) => !part).map(([name]) => name).join(", ")}`);
    if (subheadCases.has(row.id)) {
      const { subhead, title, body } = row.parts;
      assert.ok(subhead && subhead.rect.y > title.rect.y && subhead.rect.y < body.rect.y,
        `${row.id}: expected a separate header subtitle between the title and supporting text`);
    }
    if (row.state !== "rest") assert.ok(row.parts.verifiedAction || row.parts.verifiedClose, row.id);
  }
  await harness.page.setViewportSize({ width: 360, height: 600 });
  await harness.measure([{ id: "overflow", mount, config: { size: "medium", wrap: true }, parts }]);
  const overflow = await harness.page.evaluate(() => {
    const overlay = document.querySelector<HTMLElement>(".mtrl-dialog__overlay")!;
    const title = document.querySelector<HTMLElement>(".mtrl-dialog__header-title")!;
    const footer = document.querySelector<HTMLElement>(".mtrl-dialog__footer")!;
    overlay.scrollTop = 0;
    const titleTop = title.getBoundingClientRect().top;
    overlay.scrollTop = overlay.scrollHeight;
    return {
      scrollHeight: overlay.scrollHeight, clientHeight: overlay.clientHeight,
      titleTop, footerBottom: footer.getBoundingClientRect().bottom,
    };
  });
  await harness.page.setViewportSize({ width: 320, height: 600 });
  const minimum = await harness.page.locator(".mtrl-dialog").evaluate(element => ({
    width: element.getBoundingClientRect().width,
    minWidth: getComputedStyle(element).minWidth,
  }));
  await harness.page.keyboard.press("Escape");
  const closed = await harness.page.evaluate(() => ({
    closed: !(window as Window & { conformanceDialog?: DialogComponent }).conformanceDialog?.isOpen(),
    focusRestored: document.activeElement?.hasAttribute("data-conformance-opener"),
  }));
  assert.ok(closed.closed, "Escape did not close the dialog fixture");
  console.log(JSON.stringify({ source: harness.source, engine, rows, overflow, minimum, closed }, null, 2));
} finally {
  await harness.close();
}
