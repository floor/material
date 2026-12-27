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
              const lane = await chips.first().evaluate(chip => {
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
                  startsAtButton: Math.abs(targetInlineStart - inlineStart) < 0.01,
                  overhang: (targetInlineEnd - inlineEnd) * dir,
                  beforeStart: at(-2),
                  atStart: at(2),
                  atButtonEnd: at(r.width - 2),
                  pastButtonEnd: at(r.width + 2),
                  pastTarget: at(width + 2),
                };
              });
              if (!lane.startsAtButton || Math.abs(lane.overhang - 14) > 0.01 || lane.targetWidth < 48 || lane.targetHeight < 48 || lane.beforeStart || !lane.atStart || !lane.atButtonEnd || !lane.pastButtonEnd || lane.pastTarget) {
                failures.push(`${label}: the 48x48 remove target starts at its button and reaches 14 px past the chip end: ${JSON.stringify(lane)}`);
              }

              const neighbours = await demo.evaluate(article => {
                const inner = article.querySelector("m-chips")?.shadowRoot;
                const root = inner ?? article;
                const hitRoot = (inner ?? article.ownerDocument) as ShadowRoot | Document;
                const chips = Array.from(root.querySelectorAll(".mtrl-chip")) as HTMLElement[];
                const issues: string[] = [];
                for (let i = 0; i < chips.length; i++) {
                  for (let j = i + 1; j < chips.length; j++) {
                    const a = chips[i]!.getBoundingClientRect();
                    const b = chips[j]!.getBoundingClientRect();
                    const paintedH = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                    const paintedV = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                    if (paintedH > 0.5 && paintedV > 0.5) {
                      issues.push(`painted chips ${i}/${j} overlap by ${paintedH.toFixed(2)}x${paintedV.toFixed(2)}px`);
                    }
                    const midY = b.top + b.height / 2;
                    for (const [where, x] of [["start", b.left + 2], ["middle", b.left + b.width / 2], ["end", b.right - 2]] as const) {
                      const el = hitRoot.elementFromPoint(x, midY);
                      if (!el || (el !== chips[j] && !chips[j]!.contains(el))) {
                        issues.push(`a point at chip ${j}'s ${where} answers ${el?.localName ?? "nothing"}, not chip ${j}`);
                      }
                    }
                  }
                }
                return issues;
              });
              if (neighbours.length) failures.push(`${label}: neighbouring chips overlap: ${neighbours.join("; ")}`);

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
                if (!trailing || trailing.height < 48 || trailing.width < 48) failures.push(`${label}: filter menu target ${trailing ? `${trailing.width}x${trailing.height}` : "missing"}, want >= 48x48`);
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
        // remove keep the 8 px default. The remove target also abuts the action
        // target horizontally instead of reaching over it.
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
          // The 48px target extends 14px past the chip while the layout and 8dp gap stay as Material shows them (#1343).
          if (geometry.removeWidth !== null && geometry.removeWidth < 48) bad.push(`remove target width ${geometry.removeWidth}, want >= 48`);
          if (geometry.actionHeight !== null && geometry.actionHeight < 48) bad.push(`action target ${geometry.actionHeight}, want >= 48`);
          if (geometry.firstBottom !== null && geometry.secondTop !== null && geometry.firstBottom - geometry.secondTop > 0.5) {
            bad.push(`remove targets overlap across rows: ${geometry.firstBottom} > ${geometry.secondTop}`);
          }
          if (geometry.horizontalOverlap !== null && geometry.horizontalOverlap > 0.5) {
            bad.push(`remove target overlaps the action target by ${geometry.horizontalOverlap}px`);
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
