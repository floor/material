// Converted from scripts/check-tooltip-conformance.ts
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { TooltipComponent, TooltipConfig } from "../src/components/tooltip/types";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = { mtrl: { createTooltip(config: TooltipConfig): TooltipComponent } };

engines("chromium");

test("tooltip conformance", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "tooltip", engine }, await launchBrowser());
  const { page } = harness;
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
        showDelay: 50,
        actions: [{ label: "Learn more", onClick: () => { (window as unknown as { actionClicks: number }).actionClicks += 1; } }],
        position: "bottom",
      });
      tip.element.dataset.fixture = "rich-structured";
      (window as unknown as { richStructuredTip: typeof tip }).richStructuredTip = tip;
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
      // Keyboard-only path (M3 tooltips accessibility): Tab from the parent
      // anchor lands on the action button while keeping the rich tooltip open,
      // paints the 0.10 primary focus state layer, and Escape closes the tooltip
      // and returns focus to the parent anchor. Run before pointer hover/click so
      // WebKit stays in keyboard-focus mode for :focus-visible.
      await page.mouse.move(0, 0);
      await page.evaluate(() => (document.querySelector<HTMLElement>("#rich-structured-anchor"))?.focus());
      await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
      const tabTarget = await page.evaluate(sel => ({
        isAction: document.activeElement === document.querySelector(sel),
        stillVisible: document.querySelector('[data-fixture="rich-structured"]')?.classList.contains("mtrl-tooltip--visible") ?? false,
      }), actionSel);
      if (!tabTarget.isAction || !tabTarget.stillVisible) {
        failures.push(`Tab from parent did not land on rich tooltip action while open: ${JSON.stringify(tabTarget)}`);
      }
      await page.waitForFunction(
        sel => Number.parseFloat(getComputedStyle(document.querySelector(sel)!, "::before").opacity) === 0.1,
        actionSel,
      ).catch(() => {});
      const focusedRich = await readRich();
      if (focusedRich.action?.layerColor !== restRich.expected.primary || focusedRich.action?.layerOpacity !== 0.1) {
        failures.push(`action focus layer ${JSON.stringify(focusedRich.action)}, expected primary @ 0.10`);
      }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(150);
      const afterEscape = await page.evaluate(() => ({
        visibleCount: document.querySelectorAll(".mtrl-tooltip--visible").length,
        activeId: document.activeElement?.id ?? null,
      }));
      if (afterEscape.visibleCount !== 0 || afterEscape.activeId !== "rich-structured-anchor") {
        failures.push(`Escape from rich action did not close and return focus: ${JSON.stringify(afterEscape)}`);
      }
      // Re-show for pointer hover, pressed, and click assertions
      await page.evaluate(() => (window as unknown as { richStructuredTip: { show(immediate?: boolean): void } }).richStructuredTip.show(true));
      await page.waitForFunction(() => {
        const el = document.querySelector<HTMLElement>('[data-fixture="rich-structured"]');
        return el ? getComputedStyle(el).opacity === "1" : false;
      });
      // Hover state layer (Button transitions ::before opacity over duration-short2)
      await page.locator(actionSel).hover();
      await page.waitForFunction(
        sel => Number.parseFloat(getComputedStyle(document.querySelector(sel)!, "::before").opacity) === 0.08,
        actionSel,
      ).catch(() => {});
      const hoveredRich = await readRich();
      if (hoveredRich.action?.layerColor !== restRich.expected.primary || hoveredRich.action?.layerOpacity !== 0.08) {
        failures.push(`action hover layer ${JSON.stringify(hoveredRich.action)}, expected primary @ 0.08`);
      }
      // Pressed state layer is painted by the held ripple wave on a real Button
      // (Button clears ::before while .mtrl-ripple-wave.active is held so the
      // pressed opacity is not double-painted).
      await page.mouse.down();
      const pressedWave = await page.evaluate(sel => {
        const waves = document.querySelectorAll<HTMLElement>(`${sel} .mtrl-ripple-wave`);
        const wave = waves[0];
        const style = wave ? getComputedStyle(wave) : null;
        return {
          count: waves.length,
          color: style?.backgroundColor ?? null,
          opacity: style ? Number.parseFloat(style.opacity) : 0,
        };
      }, actionSel);
      await page.mouse.up();
      const btnWaves = pressedWave.count;
      if (btnWaves !== 1) {
        failures.push(`factory button action press produced ${btnWaves} .mtrl-ripple-wave, expected 1`);
      }
      if (pressedWave.color !== restRich.expected.primary || pressedWave.opacity !== 0.1) {
        failures.push(`action pressed ripple wave ${JSON.stringify(pressedWave)}, expected primary @ 0.10`);
      }
      const clicks = await page.evaluate(() => (window as unknown as { actionClicks: number }).actionClicks);
      if (clicks !== 1) failures.push(`action clicks ${clicks}, expected 1`);

      // Link action (href): stays an <a href> with Button text styling and produces one ripple wave on press.
      await page.evaluate(() => {
        const tip = (window as unknown as { richStructuredTip: { setActions(a: Array<{ label: string; href?: string; onClick?: (e: MouseEvent) => void }>): void; show(immediate?: boolean): void } }).richStructuredTip;
        tip.setActions([
          { label: "Learn more", onClick: () => { (window as unknown as { actionClicks: number }).actionClicks += 1; } },
          { label: "Docs", href: "#tooltip-docs", onClick: (e) => e.preventDefault() },
        ]);
        tip.show(true);
      });
      const linkSel = `${richSel} a.mtrl-tooltip__action`;
      const linkInfo = await page.evaluate(sel => {
        const a = document.querySelector<HTMLAnchorElement>(sel);
        return a ? { tag: a.tagName, href: a.getAttribute("href"), isButton: a.classList.contains("mtrl-button"), isText: a.classList.contains("mtrl-button--text") } : null;
      }, linkSel);
      if (!linkInfo || linkInfo.tag !== "A" || linkInfo.href !== "#tooltip-docs" || !linkInfo.isButton || !linkInfo.isText) {
        failures.push(`factory link action unexpected shape: ${JSON.stringify(linkInfo)}`);
      }
      await page.locator(linkSel).hover();
      await page.mouse.down();
      const linkWaves = await page.locator(`${linkSel} .mtrl-ripple-wave`).count();
      await page.mouse.up();
      if (linkWaves !== 1) {
        failures.push(`factory link action press produced ${linkWaves} .mtrl-ripple-wave, expected 1`);
      }
      console.log(`${engine} rich subhead+action ok (hover=${hoveredRich.action?.layerOpacity}, focus=${focusedRich.action?.layerOpacity}, pressed=${pressedWave.opacity}, clicks=${clicks}, btnWaves=${btnWaves}, linkWaves=${linkWaves}, tab+escape ok)`);
    }

    // <m-tooltip> custom element keyboard path: shadow-DOM blur retargets
    // relatedTarget to the <m-tooltip> host; Tab from parent must land on the
    // shadow action without dismissing, host must not be aria-hidden, and Escape
    // closes and returns focus to the parent.
    const elScratch = mkdtempSync(join(tmpdir(), "mtrl-tooltip-el-"));
    try {
      const entry = join(elScratch, "entry.js");
      writeFileSync(
        entry,
        `import ${JSON.stringify(resolve("dist/elements/css/tooltip.js"))};\n` +
        `import { defineTooltip } from ${JSON.stringify(resolve("dist/elements/tooltip.js"))};\n` +
        `defineTooltip();\n`,
      );
      const builtEl = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
      assert.ok(builtEl.success, String(builtEl.logs));
      const elJs = await builtEl.outputs[0]!.text();
      await page.reload();
      await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
      await page.addScriptTag({ content: elJs, type: "module" });
      await page.waitForFunction(() => customElements.get("m-tooltip") !== undefined);
      await page.evaluate(() => {
        const hostMount = document.querySelector("#mount")!;
        const anchor = document.createElement("button");
        anchor.id = "el-rich-anchor";
        anchor.style.cssText = "position:fixed;top:260px;left:360px";
        anchor.textContent = "Element Parent";
        const el = document.createElement("m-tooltip") as HTMLElement & {
          actions: ReadonlyArray<{ label: string; onClick?: () => void }>;
          show(immediate?: boolean): void;
        };
        el.setAttribute("for", "el-rich-anchor");
        el.setAttribute("variant", "rich");
        el.setAttribute("subhead", "Element subhead");
        el.setAttribute("text", "Element copy");
        el.setAttribute("show-delay", "50");
        const after = document.createElement("button");
        after.id = "el-after-anchor";
        after.style.cssText = "position:fixed;top:320px;left:360px";
        after.textContent = "After";
        hostMount.append(anchor, el, after);
        (window as unknown as { __elActionClicks: number }).__elActionClicks = 0;
        el.actions = [{ label: "Element action", onClick: () => { (window as unknown as { __elActionClicks: number }).__elActionClicks += 1; } }];
        anchor.focus();
        el.show(true);
      });
      await page.waitForFunction(() => {
        const el = document.querySelector("m-tooltip");
        const surf = el?.shadowRoot?.querySelector<HTMLElement>(".mtrl-tooltip");
        return surf ? getComputedStyle(surf).opacity === "1" : false;
      });
      await page.mouse.move(0, 0);
      await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
      await page.waitForFunction(() => {
        const act = document.querySelector("m-tooltip")?.shadowRoot?.querySelector<HTMLElement>(".mtrl-tooltip__action");
        return act ? Number.parseFloat(getComputedStyle(act, "::before").opacity) === 0.1 : false;
      }).catch(() => {});
      const elAfterTab = await page.evaluate(() => {
        const el = document.querySelector("m-tooltip");
        const surf = el?.shadowRoot?.querySelector<HTMLElement>(".mtrl-tooltip");
        const act = el?.shadowRoot?.querySelector<HTMLElement>(".mtrl-tooltip__action");
        const layer = act ? getComputedStyle(act, "::before") : null;
        const probe = document.createElement("span");
        probe.style.color = "var(--mtrl-sys-color-primary)";
        document.body.append(probe);
        const primary = getComputedStyle(probe).color;
        probe.remove();
        return {
          hostAriaHidden: el?.getAttribute("aria-hidden") ?? null,
          hostAriaLabel: el?.getAttribute("aria-label") ?? null,
          visible: surf?.classList.contains("mtrl-tooltip--visible") ?? false,
          shadowActiveIsAction: el?.shadowRoot?.activeElement === act,
          layerColor: layer?.backgroundColor ?? null,
          layerOpacity: Number.parseFloat(layer?.opacity ?? "0"),
          primary,
        };
      });
      if (elAfterTab.hostAriaHidden !== null) failures.push(`<m-tooltip> host kept aria-hidden=${elAfterTab.hostAriaHidden} with actions`);
      if (elAfterTab.hostAriaLabel !== "Element subhead. Element copy") failures.push(`<m-tooltip> host aria-label=${JSON.stringify(elAfterTab.hostAriaLabel)}, expected "Element subhead. Element copy"`);
      if (!elAfterTab.visible || !elAfterTab.shadowActiveIsAction) {
        failures.push(`<m-tooltip> Tab from parent failed: ${JSON.stringify(elAfterTab)}`);
      }
      if (elAfterTab.layerColor !== elAfterTab.primary || elAfterTab.layerOpacity !== 0.1) {
        failures.push(`<m-tooltip> action focus layer ${elAfterTab.layerColor}@${elAfterTab.layerOpacity}, expected ${elAfterTab.primary}@0.1`);
      }
      // Tab past last action must close tooltip and move focus to the next control (#el-after-anchor).
      await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
      const elAfterLeave = await page.evaluate(() => {
        const surf = document.querySelector("m-tooltip")?.shadowRoot?.querySelector<HTMLElement>(".mtrl-tooltip");
        return {
          visible: surf?.classList.contains("mtrl-tooltip--visible") ?? false,
          activeId: document.activeElement?.id ?? null,
        };
      });
      if (elAfterLeave.visible || elAfterLeave.activeId !== "el-after-anchor") {
        failures.push(`<m-tooltip> Tab past last action failed: ${JSON.stringify(elAfterLeave)}`);
      }
      // Re-open and verify Escape closes and returns focus to parent.
      await page.evaluate(() => {
        const anchor = document.getElementById("el-rich-anchor") as HTMLElement;
        const el = document.querySelector("m-tooltip") as HTMLElement & { show(immediate?: boolean): void };
        anchor.focus();
        el.show(true);
      });
      await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(150);
      const elAfterEsc = await page.evaluate(() => {
        const el = document.querySelector("m-tooltip");
        const surf = el?.shadowRoot?.querySelector<HTMLElement>(".mtrl-tooltip");
        return {
          visible: surf?.classList.contains("mtrl-tooltip--visible") ?? false,
          activeId: document.activeElement?.id ?? null,
        };
      });
      if (elAfterEsc.visible || elAfterEsc.activeId !== "el-rich-anchor") {
        failures.push(`<m-tooltip> Escape from action failed: ${JSON.stringify(elAfterEsc)}`);
      }
      // WebKit regression (#4): with target keyboard-focused, mouse click on action must fire.
      await page.evaluate(() => {
        const anchor = document.getElementById("el-rich-anchor") as HTMLElement;
        const el = document.querySelector("m-tooltip") as HTMLElement & { show(immediate?: boolean): void };
        anchor.focus();
        el.show(true);
      });
      await page.waitForFunction(() => {
        const surf = document.querySelector("m-tooltip")?.shadowRoot?.querySelector<HTMLElement>(".mtrl-tooltip");
        return surf ? getComputedStyle(surf).opacity === "1" : false;
      });
      const elActBox = await page.evaluate(() => {
        const act = document.querySelector("m-tooltip")?.shadowRoot?.querySelector<HTMLElement>(".mtrl-tooltip__action");
        const r = act?.getBoundingClientRect();
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
      });
      let elBtnWaves = 0;
      if (elActBox) {
        await page.mouse.move(elActBox.x, elActBox.y);
        await page.mouse.down();
        elBtnWaves = await page.evaluate(() =>
          document.querySelector("m-tooltip")?.shadowRoot?.querySelectorAll(".mtrl-tooltip__action .mtrl-ripple-wave").length ?? 0);
        await page.mouse.up();
      }
      if (elBtnWaves !== 1) {
        failures.push(`<m-tooltip> button action press produced ${elBtnWaves} .mtrl-ripple-wave, expected 1`);
      }
      const elClicks = await page.evaluate(() => (window as unknown as { __elActionClicks: number }).__elActionClicks);
      if (elClicks !== 1) failures.push(`<m-tooltip> mouse click on action while target keyboard-focused fired ${elClicks} clicks, expected 1`);

      // <m-tooltip> link action: real <a href> with Button text styling and one ripple wave on press.
      await page.evaluate(() => {
        const el = document.querySelector("m-tooltip") as HTMLElement & {
          actions: ReadonlyArray<{ label: string; href?: string; onClick?: (e: MouseEvent) => void }>;
          show(immediate?: boolean): void;
        };
        el.actions = [
          { label: "Element action", onClick: () => { (window as unknown as { __elActionClicks: number }).__elActionClicks += 1; } },
          { label: "Element docs", href: "#el-docs", onClick: (e) => e.preventDefault() },
        ];
        el.show(true);
      });
      const elLinkBox = await page.evaluate(() => {
        const a = document.querySelector("m-tooltip")?.shadowRoot?.querySelector<HTMLAnchorElement>("a.mtrl-tooltip__action");
        if (!a) return null;
        const r = a.getBoundingClientRect();
        return {
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
          href: a.getAttribute("href"),
          isButton: a.classList.contains("mtrl-button"),
          isText: a.classList.contains("mtrl-button--text"),
        };
      });
      let elLinkWaves = 0;
      if (!elLinkBox || elLinkBox.href !== "#el-docs" || !elLinkBox.isButton || !elLinkBox.isText) {
        failures.push(`<m-tooltip> link action unexpected shape: ${JSON.stringify(elLinkBox)}`);
      } else {
        await page.mouse.move(elLinkBox.x, elLinkBox.y);
        await page.mouse.down();
        elLinkWaves = await page.evaluate(() =>
          document.querySelector("m-tooltip")?.shadowRoot?.querySelectorAll("a.mtrl-tooltip__action .mtrl-ripple-wave").length ?? 0);
        await page.mouse.up();
      }
      if (elLinkWaves !== 1) {
        failures.push(`<m-tooltip> link action press produced ${elLinkWaves} .mtrl-ripple-wave, expected 1`);
      }
      console.log(`${engine} <m-tooltip> rich subhead+action keyboard ok (aria-hidden=${elAfterTab.hostAriaHidden}, clicks=${elClicks}, btnWaves=${elBtnWaves}, linkWaves=${elLinkWaves}, leave=${elAfterLeave.activeId}, focus=${elAfterTab.layerOpacity})`);
    } finally {
      rmSync(elScratch, { recursive: true, force: true });
    }
  } finally {
    await harness.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log(`Tooltip conformance passed in ${engine}.`);
});
