import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";

const root = resolve(import.meta.dir, "..");
const pagePath = "/test/pages/components/chips/";
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith("/test/pages/") && !path.startsWith("/dist/")) {
      return new Response(null, { status: 404 });
    }
    const file = Bun.file(resolve(root, "." + (path.endsWith("/") ? path + "index.html" : path)));
    return await file.exists() ? new Response(file) : new Response(null, { status: 404 });
  },
});

const title = ["Input chips · factory", "Input chips · element", "Selected filter chips · factory"];
const secondaryInward = 0;
const secondaryOverhang = 6;
const secondaryWidth = 34 + secondaryInward + secondaryOverhang;
const secondaryHeight = 48;
const failures: string[] = [];
const selectedShapeOnly = process.argv.includes("--selected-shape");

async function checkSelectedChipShape(page: Page, engine: string): Promise<void> {
  const shape = (chip: ReturnType<Page["locator"]>) => chip.evaluate(element => {
    const { width, height } = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const corners = [
      style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius,
    ].map(Number.parseFloat);
    const half = Math.min(width, height) / 2;
    return { corners, half, full: corners.every(radius => radius >= half), outlineWidth: style.outlineWidth };
  });
  await page.goto(new URL(pagePath, server.url).href);
  for (const api of ["factory", "element"]) {
    const demo = page.locator("article").filter({
      has: page.getByRole("heading", { name: `Selected chip shape · ${api}`, exact: true }),
    });
    for (const kind of ["filter", "input"]) {
      const chip = demo.locator('[data-chip-appearance="standard"]').locator(`.mtrl-chip--${kind}`);
      const action = chip.locator(".mtrl-chip__action");
      const label = `${engine} ${api} ${kind}`;
      const isSelected = () => chip.evaluate(element => element.classList.contains("mtrl-chip--selected"));
      const click = async () => {
        // Finish the scroll before pointer-down. WebKit can otherwise move the
        // chip between pointer-down and pointer-up on this smooth-scrolling page.
        await action.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
        await action.click();
      };
      assert.equal(await isSelected(), true, label);
      const selected = await shape(chip);
      if (!selected.full) failures.push(`${label}: selected corners ${selected.corners.join("/")}px, expected a full ${selected.half}px cap`);
      await click();
      assert.equal(await isSelected(), false, label);
      const rest = await shape(chip);
      if (rest.corners.some(radius => radius !== 12)) failures.push(`${label}: deselected corners ${rest.corners.join("/")}px, expected 12px`);
      await click();
      assert.equal(await isSelected(), true, label);
      const reselected = await shape(chip);
      if (!reselected.full) failures.push(`${label}: reselected corners ${reselected.corners.join("/")}px, expected a full ${reselected.half}px cap`);
      const outlines = [selected, rest, reselected].map(state => state.outlineWidth);
      if (outlines.join("/") !== "0px/1px/0px") {
        failures.push(`${label}: selected/deselected/reselected outlines ${outlines.join("/")}, expected 0px/1px/0px`);
      }
      console.log(`${label}: selected ${selected.corners.join("/")}px, deselected ${rest.corners.join("/")}px, reselected ${reselected.corners.join("/")}px, outline widths ${outlines.join("/")}`);
    }
  }
}

try {
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await engine.launch();
    const before = failures.length;
    try {
      const shapePage = await browser.newPage();
      try {
        await checkSelectedChipShape(shapePage, engine.name());
      } finally {
        await shapePage.close();
      }
      for (const touch of selectedShapeOnly ? [] : [false, true]) {
        const page = await browser.newPage({ hasTouch: touch, viewport: { width: 900, height: 1100 } });
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(new URL(pagePath, server.url).href);
        const press = async ({ x, y }: { x: number; y: number }) => {
          if (touch) await page.touchscreen.tap(x, y);
          else await page.mouse.click(x, y);
        };
        for (const dir of ["ltr", "rtl"] as const) {
          for (const density of [0, -5]) {
            await page.evaluate(({ dir, density }) => {
              document.documentElement.dir = dir;
              document.documentElement.style.setProperty("--mtrl-density", String(density));
            }, { dir, density });
            for (const name of title) {
              const demo = page.locator("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
              await demo.scrollIntoViewIfNeeded();
              const reset = () => demo.getByRole("button", { name: "Reset chips" }).click();
              const chips = demo.locator(".mtrl-chip");
              const label = `${engine.name()} ${touch ? "touch" : "mouse"} ${dir} density ${density} ${name}`;
              for (const index of [0, 1]) {
                await reset();
                const text = chips.nth(index).locator(".mtrl-chip__label");
                const box = await text.boundingBox();
                assert(box, `${label}: visible label`);
                const action = chips.nth(index).locator(".mtrl-chip__action");
                const selected = await action.getAttribute("aria-checked");
                await press({ x: dir === "rtl" ? box.x + 2 : box.x + box.width - 2, y: box.y + box.height / 2 });
                if (await chips.count() !== 6) failures.push(`${label}: label ${index + 1} removed a chip`);
                else if (await action.getAttribute("aria-checked") === selected) failures.push(`${label}: label ${index + 1} did not change selection`);
              }

              await reset();
              const lane = await chips.first().evaluate((chip, target) => {
                const root = chip.getRootNode() as Document | ShadowRoot;
                const remove = chip.querySelector(".mtrl-chip__remove, .mtrl-chip__trailing-action")!;
                const style = getComputedStyle(remove, "::before");
                const r = remove.getBoundingClientRect();
                const width = parseFloat(style.width);
                const height = parseFloat(style.height);
                const rtl = getComputedStyle(remove).direction === "rtl";
                const dir = rtl ? -1 : 1;
                const targetLeft = r.left + (parseFloat(style.left) || 0);
                const targetRight = targetLeft + width;
                const inlineStart = rtl ? r.right : r.left;
                const inlineEnd = rtl ? r.left : r.right;
                const targetInlineStart = rtl ? targetRight : targetLeft;
                const targetInlineEnd = rtl ? targetLeft : targetRight;
                const midY = r.top + (r.height - height) / 2 + height / 2;
                const hitsAt = (x: number) => remove.contains(root.elementFromPoint(x, midY));
                const at = (fromInlineStart: number) => hitsAt(inlineStart + dir * fromInlineStart);
                return {
                  targetWidth: width,
                  targetHeight: height,
                  inward: (inlineStart - targetInlineStart) * dir,
                  overhang: (targetInlineEnd - inlineEnd) * dir,
                  beforeTarget: at(-target.inward - 2),
                  atTargetStart: at(-target.inward + 2),
                  atStart: at(2),
                  atButtonEnd: at(r.width - 2),
                  overhangHit: target.overhang > 1 ? at(r.width + 1) : null,
                  afterTarget: at(r.width + target.overhang + 1.5),
                };
              }, { inward: secondaryInward, overhang: secondaryOverhang });
              if (!lane || Math.abs(lane.targetWidth - secondaryWidth) > 0.01 || lane.targetHeight < secondaryHeight
                || Math.abs(lane.inward - secondaryInward) > 0.01 || Math.abs(lane.overhang - secondaryOverhang) > 0.01
                || lane.beforeTarget || !lane.atTargetStart || !lane.atStart || !lane.atButtonEnd || lane.afterTarget
                || (secondaryOverhang > 1 && lane.overhangHit !== true)) {
                failures.push(`${label}: the ${secondaryWidth}x${secondaryHeight} remove target reaches ${secondaryInward} px inward and ${secondaryOverhang} px past the chip end: ${JSON.stringify(lane)}`);
              }

              const neighbours = await demo.evaluate(article => {
                const inner = article.querySelector("m-chips")?.shadowRoot;
                const root = inner ?? article;
                const hitRoot = (inner ?? article.ownerDocument) as ShadowRoot | Document;
                const chips = Array.from(root.querySelectorAll(".mtrl-chip")) as HTMLElement[];
                const issues: string[] = [];
                for (let a = 0; a < chips.length; a++) {
                  for (let b = a + 1; b < chips.length; b++) {
                    const first = chips[a]!.getBoundingClientRect();
                    const second = chips[b]!.getBoundingClientRect();
                    const paintedH = Math.min(first.right, second.right) - Math.max(first.left, second.left);
                    const paintedV = Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top);
                    if (paintedH > 0.5 && paintedV > 0.5) {
                      issues.push(`painted chips ${a}/${b} overlap by ${paintedH.toFixed(2)}x${paintedV.toFixed(2)}px`);
                    }
                    const midY = second.top + second.height / 2;
                    for (const [where, x] of [["start", second.left + 2], ["middle", second.left + second.width / 2], ["end", second.right - 2]] as const) {
                      const el = hitRoot.elementFromPoint(x, midY);
                      if (!el || (el !== chips[b] && !chips[b]!.contains(el))) {
                        issues.push(`a point at chip ${b}'s ${where} answers ${el?.localName ?? "nothing"}, not chip ${b}`);
                      }
                    }
                  }
                }
                return issues;
              });
              if (neighbours.length) failures.push(`${label}: neighbouring chips overlap: ${neighbours.join("; ")}`);

              if (name === title[0] && density === 0 && !touch) {
                const scroll = await demo.evaluate(article => {
                  const inner = article.querySelector("m-chips")?.shadowRoot;
                  const root = inner ?? article;
                  const surface = root.querySelector(".mtrl-chip") as HTMLElement | null;
                  if (!surface) return { error: "no chip to measure" };
                  const style = document.createElement("style");
                  const resetClass = "mtrl-chip-target-before";
                  const baseCss = `.${resetClass} .mtrl-chip__remove::before, .${resetClass} .mtrl-chip__trailing-action::before { left: 0 !important; right: 0 !important; }`;
                  style.textContent = baseCss;
                  document.head.append(style);
                  const row = document.createElement("div");
                  row.style.cssText = "position:absolute;left:0;top:0;visibility:hidden;overflow-x:auto;display:flex;gap:8px;width:220px";
                  for (let i = 0; i < 4; i++) {
                    const clone = surface.cloneNode(true) as HTMLElement;
                    clone.style.flexShrink = "0";
                    row.append(clone);
                  }
                  const tight = document.createElement("div");
                  tight.style.cssText = "position:absolute;left:0;top:0;visibility:hidden;overflow-x:auto";
                  tight.append(surface.cloneNode(true));
                  document.body.append(row, tight);
                  const chipWidth = surface.getBoundingClientRect().width;
                  tight.style.width = `${chipWidth}px`;
                  const measure = () => ({
                    rowScroll: row.scrollWidth,
                    rowClient: row.clientWidth,
                    tightScroll: tight.scrollWidth,
                    tightClient: tight.clientWidth,
                  });
                  row.getBoundingClientRect();
                  tight.getBoundingClientRect();
                  const after = measure();
                  row.classList.add(resetClass);
                  tight.classList.add(resetClass);
                  const before = measure();
                  row.remove();
                  tight.remove();
                  style.remove();

                  const realWrap = document.createElement("div");
                  realWrap.style.cssText = "position:absolute;left:0;top:0;visibility:hidden;width:220px";
                  const host = document.createElement("m-chips");
                  host.setAttribute("scrollable", "");
                  host.setAttribute("aria-label", "Scrollable set");
                  for (let i = 0; i < 4; i++) {
                    const chip = document.createElement("m-chip");
                    chip.setAttribute("variant", "input");
                    chip.setAttribute("value", `v${i}`);
                    chip.textContent = i === 0 ? "Alex" : `Item ${i + 1}`;
                    host.append(chip);
                  }
                  realWrap.append(host);
                  document.body.append(realWrap);
                  const shadow = host.shadowRoot;
                  const container = shadow?.querySelector(".mtrl-chips__container") as HTMLElement | null;
                  const realStyle = document.createElement("style");
                  shadow?.append(realStyle);
                  container?.getBoundingClientRect();
                  const realAfter = { client: container?.clientWidth ?? null, scroll: container?.scrollWidth ?? null };
                  realStyle.textContent = baseCss;
                  const realBefore = { client: container?.clientWidth ?? null, scroll: container?.scrollWidth ?? null };
                  realWrap.remove();

                  const smallRow = document.createElement("div");
                  smallRow.style.cssText = "position:fixed;left:0;top:0;opacity:0;display:flex;gap:4px";
                  for (let i = 0; i < 2; i++) {
                    const clone = surface.cloneNode(true) as HTMLElement;
                    clone.style.flexShrink = "0";
                    smallRow.append(clone);
                  }
                  document.body.append(smallRow);
                  const smallChips = [...smallRow.querySelectorAll(".mtrl-chip")] as HTMLElement[];
                  const first = smallChips[0]!.getBoundingClientRect();
                  const second = smallChips[1]!.getBoundingClientRect();
                  const y = first.top + first.height / 2;
                  const rtl = getComputedStyle(smallRow).direction === "rtl";
                  const hitRoot = (inner ?? article.ownerDocument) as ShadowRoot | Document;
                  const prevRemove = smallChips[0]!.querySelector(".mtrl-chip__remove, .mtrl-chip__trailing-action")!;
                  const gap = rtl ? first.left - second.right : second.left - first.right;
                  const gapMid = hitRoot.elementFromPoint(rtl ? first.left - gap / 2 : first.right + gap / 2, y);
                  const nextEdge = hitRoot.elementFromPoint(rtl ? second.right - 0.5 : second.left + 0.5, y);
                  const smallGap = {
                    gap,
                    gapMidHitsRemove: !!gapMid && prevRemove.contains(gapMid),
                    nextEdgeHitsNext: !!nextEdge && (smallChips[1] === nextEdge || smallChips[1]!.contains(nextEdge)),
                  };
                  smallRow.remove();
                  return { before, after, chipWidth, realBefore, realAfter, smallGap };
                });
                if ("error" in scroll || !scroll.before || !scroll.after || !scroll.realBefore || !scroll.realAfter) {
                  failures.push(`${label}: scrollWidth fixture: ${JSON.stringify(scroll)}`);
                } else {
                  const rowDelta = scroll.after.rowScroll - scroll.before.rowScroll;
                  const tightDelta = scroll.after.tightScroll - scroll.before.tightScroll;
                  const rawAccepted = (rowDelta === 0 || rowDelta === secondaryOverhang)
                    && (tightDelta === 0 || tightDelta === secondaryOverhang);
                  const rowScrolls = scroll.before.rowScroll > scroll.before.rowClient;
                  const realSame = scroll.realAfter.scroll === scroll.realBefore.scroll
                    && scroll.realAfter.client === scroll.realBefore.client;
                  const smallGapOk = Math.abs(scroll.smallGap.gap - 4) < 0.01
                    && scroll.smallGap.gapMidHitsRemove && scroll.smallGap.nextEdgeHitsNext;
                  if (!rawAccepted || !rowScrolls || !realSame || !smallGapOk) {
                    failures.push(`${label}: scrollWidth/small-gap: ${JSON.stringify(scroll)}`);
                  }
                  console.log(`${label}: scrollWidth before ${JSON.stringify(scroll.before)} after ${JSON.stringify(scroll.after)} real ${JSON.stringify(scroll.realBefore)}/${JSON.stringify(scroll.realAfter)} smallGap ${JSON.stringify(scroll.smallGap)}`);
                }

              }
              const rows = await demo.evaluate(article => {
                const inner = article.querySelector("m-chips")?.shadowRoot;
                const root = inner ?? article;
                const chips = Array.from(root.querySelectorAll(".mtrl-chip"));
                const upper = chips[0].getBoundingClientRect();
                const lowerIndex = chips.findIndex(chip => chip.getBoundingClientRect().top >= upper.bottom);
                if (lowerIndex < 0) return null;
                const remove = chips[lowerIndex].querySelector(".mtrl-chip__remove, .mtrl-chip__trailing-action")!.getBoundingClientRect();
                const gapPress = { x: remove.left + remove.width / 2, y: upper.bottom + 3 };
                // Abutting targets share an edge; only a positive overlap fails.
                const targetClock = (chip: Element) => {
                  const el = chip.querySelector(".mtrl-chip__remove, .mtrl-chip__trailing-action") as HTMLElement | null;
                  if (!el) return null;
                  const s = getComputedStyle(el, "::before");
                  const r = el.getBoundingClientRect();
                  const height = parseFloat(s.height);
                  const top = r.top + (r.height - height) / 2;
                  return { top, bottom: top + height };
                };
                const upperTarget = targetClock(chips[0]);
                const lowerTarget = targetClock(chips[lowerIndex]);
                const overlapPx = upperTarget && lowerTarget
                  ? Math.min(upperTarget.bottom, lowerTarget.bottom) - Math.max(upperTarget.top, lowerTarget.top)
                  : 0;
                // Sub-pixel rounding at a shared edge is not an overlap.
                const overlap = overlapPx > 0.5;
                return { lowerIndex, gapPress, overlap };
              });
              assert(rows, `${label}: fixture must wrap`);
              if (rows.overlap) failures.push(`${label}: neighbouring row targets overlap`);

              if (name.startsWith("Selected filter")) {
                const trailing = await chips.first().evaluate(chip => {
                  const el = chip.querySelector(".mtrl-chip__trailing-action") as HTMLElement | null;
                  const style = el ? getComputedStyle(el, "::before") : null;
                  return style ? { height: parseFloat(style.height), width: parseFloat(style.width) } : null;
                });
                if (!trailing || trailing.height < 48 || trailing.width < secondaryWidth) failures.push(`${label}: filter menu target ${trailing ? `${trailing.width}x${trailing.height}` : "missing"}, want >= ${secondaryWidth}x48`);
              }
              const lower = await chips.nth(rows.lowerIndex).elementHandle();
              assert(lower, `${label}: lower chip exists`);
              await press(rows.gapPress);
              if (!await lower.evaluate(chip => chip.isConnected)) failures.push(`${label}: a press in the upper half of the gap removed the lower chip`);

              // Only the input chips carry a remove button; a filter chip's trailing
              // affordance is its options menu, not a remove control.
              if (name.startsWith("Input")) {
                await reset();
                const remove = chips.first().getByRole("button", { name: "Remove Alex", exact: true });
                const target = await remove.boundingBox();
                assert(target, `${label}: explicit remove control exists`);
                await press({ x: target.x + target.width / 2, y: target.y + target.height / 2 });
                if (await chips.count() !== 5) failures.push(`${label}: explicit removal does not remove exactly one`);
              }

              if (!touch && name.startsWith("Input")) {
                await reset();
                await chips.first().getByRole("button", { name: "Remove Alex", exact: true }).focus();
                await page.keyboard.press("Enter");
                if (await chips.count() !== 5) failures.push(`${label}: Enter changed removal behaviour`);
              }
            }
          }
        }
        // A removable chip's close target is 48 px tall on a 32 px row: 8 px of
        // overhang above and below. Rows that carry one keep a 16 px gap, so two
        // rows' remove targets abut without overlapping; containers without a
        // remove keep the 8 px default. Horizontally the target reaches 8 px
        // inward over the action target, the strip the action loses, and 6 px
        // past the chip, short of the 8 px gap before the next chip (#1343).
        const standalone = page.locator("article").filter({ has: page.getByRole("heading", { name: "Standalone input chips in a wrapping row" }) });
        await standalone.scrollIntoViewIfNeeded();
        for (const standaloneDir of ["ltr", "rtl"] as const) {
          await page.evaluate(dir => {
            document.documentElement.dir = dir;
            document.documentElement.style.setProperty("--mtrl-density", "0");
          }, standaloneDir);
          const geometry = await standalone.evaluate(article => {
            const container = article.querySelector(".mtrl-chips__container") as HTMLElement | null;
            const chips = [...(container?.querySelectorAll(".mtrl-chip") ?? [])] as HTMLElement[];
            const [first, second] = chips;
            const [firstBox, secondBox] = [first, second].map(chip => chip.getBoundingClientRect());
            const beforeBox = (el: Element | null) => {
              if (!el) return null;
              const style = getComputedStyle(el, "::before");
              const rect = el.getBoundingClientRect();
              const left = rect.left + (parseFloat(style.left) || 0);
              const width = parseFloat(style.width);
              const height = parseFloat(style.height);
              const top = rect.top + (rect.height - height) / 2;
              return { left, top, right: left + width, bottom: top + height, width, height };
            };
            const target = (chip: HTMLElement, part: string) => beforeBox(chip?.querySelector(part) ?? null);
            const actionTarget = target(first, ".mtrl-chip__action");
            const removeTarget = target(first, ".mtrl-chip__remove");
            const secondRemoveTarget = target(second, ".mtrl-chip__remove");
            const plain = [...document.querySelectorAll("m-chips")]
              .map(element => (element as HTMLElement).shadowRoot?.querySelector(".mtrl-chips__container") as HTMLElement | null)
              .find(candidate => candidate && !candidate.querySelector(".mtrl-chip__remove")) ?? null;
            const horizontalOverlap = actionTarget && removeTarget
              ? Math.min(actionTarget.right, removeTarget.right) - Math.max(actionTarget.left, removeTarget.left)
              : null;
            return {
              containerGap: container ? parseFloat(getComputedStyle(container).rowGap) : null,
              plainGap: plain ? parseFloat(getComputedStyle(plain).rowGap) : null,
              pitch: secondBox.top - firstBox.bottom,
              rowPitch: secondBox.top - firstBox.top,
              removeHeight: removeTarget?.height ?? null,
              removeWidth: removeTarget?.width ?? null,
              actionHeight: actionTarget?.height ?? null,
              firstBottom: removeTarget?.bottom ?? null,
              secondTop: secondRemoveTarget?.top ?? null,
              actionLeft: actionTarget?.left ?? null,
              actionRight: actionTarget?.right ?? null,
              removeLeft: removeTarget?.left ?? null,
              removeRight: removeTarget?.right ?? null,
              horizontalOverlap,
            };
          });
          const bad: string[] = [];
          if (geometry.containerGap !== 16) bad.push(`removable container row gap ${geometry.containerGap}, want 16`);
          if (geometry.pitch < 16) bad.push(`row gap ${geometry.pitch}, want >= 16`);
          if (geometry.rowPitch < 48) bad.push(`row pitch ${geometry.rowPitch}, want >= 48`);
          if (geometry.removeHeight !== null && geometry.removeHeight < 48) bad.push(`remove target height ${geometry.removeHeight}, want >= 48`);
          // The 40x48px target reaches 6 px past the chip, keeping the layout and 8dp gap (#1343).
          if (geometry.removeWidth === null || Math.abs(geometry.removeWidth - secondaryWidth) > 0.5) bad.push(`remove target width ${geometry.removeWidth}, want ${secondaryWidth}`);
          if (geometry.actionHeight !== null && geometry.actionHeight < 48) bad.push(`action target ${geometry.actionHeight}, want >= 48`);
          if (geometry.firstBottom !== null && geometry.secondTop !== null && geometry.firstBottom - geometry.secondTop > 0.5) {
            bad.push(`remove targets overlap across rows: ${geometry.firstBottom} > ${geometry.secondTop}`);
          }
          if (geometry.horizontalOverlap === null || Math.abs(geometry.horizontalOverlap - secondaryInward) > 0.5) {
            bad.push(`remove target overlaps the action target by ${geometry.horizontalOverlap}px, want ${secondaryInward}px inward`);
          }
          if (geometry.plainGap !== null && geometry.plainGap !== 8) bad.push(`container without a remove keeps ${geometry.plainGap}, want 8`);
          if (bad.length) failures.push(`${engine.name()} ${standaloneDir}: ${bad.join("; ")} ${JSON.stringify(geometry)}`);
        }
        assert.deepEqual(errors, [], `${engine.name()}: owner page errors`);
        await page.close();
      }
    } finally {
      await browser.close();
    }
    console.log(`${engine.name()}: ${failures.length - before} failures`);
  }
} finally {
  server.stop(true);
}

assert.deepEqual(failures, [], `chip shapes, label hits, wrapped rows and explicit removal\n${failures.join("\n")}`);
console.log(selectedShapeOnly ? "Selected chip shapes passed." : "Chip selection shapes and hit targets passed.");
