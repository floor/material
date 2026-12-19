import assert from "node:assert/strict";
import type { TooltipComponent, TooltipConfig } from "../src/components/tooltip/types";
import { createConformanceHarness, fixtureEngine } from "./conformance/measure";

type Fixture = { mtrl: { createTooltip(config: TooltipConfig): TooltipComponent } };

const engine = fixtureEngine();
const harness = await createConformanceHarness({ component: "tooltip", engine });
const { page } = harness;
const failures: string[] = [];
try {
  page.setDefaultTimeout(6500);
  for (const layer of ["inline", "top"] as const) {
    if (layer === "top") {
      await page.reload();
      await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
    }
    await page.evaluate(layer => {
      const { createTooltip } = (window as unknown as Fixture).mtrl;
      const host = document.querySelector("#mount")!;
      for (const [variant, left] of [["plain", "360px"], ["rich", "600px"]] as const) {
        const target = document.createElement("button");
        target.id = `${variant}-anchor`;
        target.style.cssText = `position:fixed;top:260px;left:${left}`;
        target.textContent = variant;
        host.append(target);
        const tooltip = createTooltip({
          target, variant, text: `${variant} help`, position: "top", layer: layer === "top" ? "top" : undefined,
        });
        tooltip.element.dataset.fixture = variant;
      }
    }, layer);
    const plainTip = '[data-fixture="plain"]';
    const richTip = '[data-fixture="rich"]';
    const settled = (selector: string) => page.waitForFunction(
      selector => getComputedStyle(document.querySelector(selector)!).opacity === "1",
      selector,
    );
    await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
    await settled(plainTip);
    await page.evaluate(() => {
      const plain = document.querySelector('[data-fixture="plain"]')!;
      const rich = document.querySelector<HTMLElement>('[data-fixture="rich"]')!;
      const observer = new MutationObserver(() => {
        if (!rich.classList.contains("mtrl-tooltip--visible")) return;
        rich.dataset.outgoingOpacity = getComputedStyle(plain).opacity;
        observer.disconnect();
      });
      observer.observe(rich, { attributes: true, attributeFilter: ["class"] });
    });
    await page.locator("#rich-anchor").hover();
    await settled(richTip);
    const outgoingOpacity = await page.locator(richTip).getAttribute("data-outgoing-opacity");
    const visible = await page.locator('.mtrl-tooltip--visible[aria-hidden="false"]').count();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "plain-anchor");
    console.log(`${engine} ${layer} visible ${visible}, outgoing opacity ${outgoingOpacity}`);
    if (visible !== 1) failures.push(`${layer} ${visible} visible tooltips, expected 1`);
    if (outgoingOpacity !== "0") failures.push(`${layer} outgoing opacity ${outgoingOpacity}, expected 0`);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".mtrl-tooltip--visible").count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "plain-anchor");
  }

  // Rich tooltip subhead (#1158) and action button (#1159) tokens and states.
  await page.reload();
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.evaluate(() => {
    const { createTooltip } = (window as unknown as Fixture).mtrl;
    const host = document.querySelector("#mount")!;
    const anchor = document.createElement("button");
    anchor.id = "rich-structured-anchor";
    anchor.style.cssText = "position:fixed;top:260px;left:360px";
    anchor.textContent = "Structured";
    host.append(anchor);
    (window as unknown as { actionClicks: number }).actionClicks = 0;
    const tip = createTooltip({
      target: anchor,
      variant: "rich",
      subhead: "Rich subhead",
      text: "Supporting copy",
      actions: [{ label: "Learn more", onClick: () => { (window as unknown as { actionClicks: number }).actionClicks += 1; } }],
      position: "bottom",
    });
    tip.element.dataset.fixture = "rich-structured";
    tip.show(true);
  });
  const richSel = '[data-fixture="rich-structured"]';
  await page.waitForFunction(sel => getComputedStyle(document.querySelector(sel)!).opacity === "1", richSel);
  const subheadSel = `${richSel} .mtrl-tooltip__subhead`;
  const actionSel = `${richSel} .mtrl-tooltip__action`;
  const readRich = async () => page.evaluate(({ s, a }) => {
    const root = getComputedStyle(document.documentElement);
    const sub = document.querySelector<HTMLElement>(s);
    const act = document.querySelector<HTMLElement>(a);
    const probe = document.createElement("span");
    probe.style.color = "var(--mtrl-sys-color-on-surface-variant)";
    probe.style.backgroundColor = "var(--mtrl-sys-color-primary)";
    document.body.append(probe);
    const expected = { onSurfaceVariant: getComputedStyle(probe).color, primary: getComputedStyle(probe).backgroundColor };
    probe.remove();
    void root;
    const subStyle = sub ? getComputedStyle(sub) : null;
    const actStyle = act ? getComputedStyle(act) : null;
    const layerStyle = act ? getComputedStyle(act, "::before") : null;
    return {
      expected,
      subhead: subStyle ? {
        role: sub!.getAttribute("role"),
        color: subStyle.color,
        fontSize: subStyle.fontSize,
        lineHeight: subStyle.lineHeight,
        fontWeight: subStyle.fontWeight,
        letterSpacing: subStyle.letterSpacing,
      } : null,
      action: actStyle ? {
        color: actStyle.color,
        fontSize: actStyle.fontSize,
        lineHeight: actStyle.lineHeight,
        fontWeight: actStyle.fontWeight,
        letterSpacing: actStyle.letterSpacing,
        layerContent: layerStyle?.content,
        layerColor: layerStyle?.backgroundColor,
        layerOpacity: Number.parseFloat(layerStyle?.opacity ?? "0"),
      } : null,
    };
  }, { s: subheadSel, a: actionSel });

  const restRich = await readRich();
  if (!restRich.subhead) failures.push("rich subhead element missing");
  else {
    if (restRich.subhead.role !== "heading") failures.push(`subhead role ${restRich.subhead.role}, expected heading`);
    if (restRich.subhead.color !== restRich.expected.onSurfaceVariant) failures.push(`subhead color ${restRich.subhead.color}, expected ${restRich.expected.onSurfaceVariant}`);
    if (restRich.subhead.fontSize !== "14px" || restRich.subhead.lineHeight !== "20px" || restRich.subhead.fontWeight !== "500") {
      failures.push(`subhead typography ${JSON.stringify(restRich.subhead)}, expected Title Small (14px/20px/500)`);
    }
  }
  if (!restRich.action) failures.push("rich action element missing");
  else {
    if (restRich.action.color !== restRich.expected.primary) failures.push(`action color ${restRich.action.color}, expected ${restRich.expected.primary}`);
    if (restRich.action.fontSize !== "14px" || restRich.action.lineHeight !== "20px" || restRich.action.fontWeight !== "500") {
      failures.push(`action typography ${JSON.stringify(restRich.action)}, expected Label Large (14px/20px/500)`);
    }
    // Hover state layer
    await page.locator(actionSel).hover();
    const hoveredRich = await readRich();
    if (hoveredRich.action?.layerColor !== restRich.expected.primary || hoveredRich.action?.layerOpacity !== 0.08) {
      failures.push(`action hover layer ${JSON.stringify(hoveredRich.action)}, expected primary @ 0.08`);
    }
    // Pressed state layer
    await page.mouse.down();
    const pressedRich = await readRich();
    await page.mouse.up();
    if (pressedRich.action?.layerColor !== restRich.expected.primary || pressedRich.action?.layerOpacity !== 0.1) {
      failures.push(`action pressed layer ${JSON.stringify(pressedRich.action)}, expected primary @ 0.10`);
    }
    const clicks = await page.evaluate(() => (window as unknown as { actionClicks: number }).actionClicks);
    if (clicks !== 1) failures.push(`action clicks ${clicks}, expected 1`);
    // Keyboard focus state layer
    await page.mouse.move(0, 0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
      const isFocused = await page.evaluate(sel => document.activeElement === document.querySelector(sel), actionSel);
      if (isFocused) break;
    }
    const focusedRich = await readRich();
    if (focusedRich.action?.layerColor !== restRich.expected.primary || focusedRich.action?.layerOpacity !== 0.1) {
      failures.push(`action focus layer ${JSON.stringify(focusedRich.action)}, expected primary @ 0.10`);
    }
    console.log(`${engine} rich subhead+action ok (hover=${hoveredRich.action?.layerOpacity}, focus=${focusedRich.action?.layerOpacity}, pressed=${pressedRich.action?.layerOpacity}, clicks=${clicks})`);
  }
} finally {
  await harness.close();
}
assert.equal(failures.length, 0, failures.join("\n"));
console.log(`Tooltip conformance passed in ${engine}.`);
