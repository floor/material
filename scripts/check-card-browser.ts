#!/usr/bin/env bun
/**
 * Check the packed Card builders and the documented loading and expandable
 * card compositions (createCard + createProgress and createCard +
 * createIconButton) from the public entry points in Chromium.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Page } from "playwright";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";
import type * as Card from "../src/components/card";
import type createProgress from "../src/components/progress";
import type { renderElement as renderServerElement } from "../src/ssr";
import type createIconButton from "../src/components/icon-button";

type CardCompositions = {
  createCard: typeof Card.createCard;
  createCardHeader: typeof Card.createCardHeader;
  createCardContent: typeof Card.createCardContent;
  createCardActions: typeof Card.createCardActions;
  createCardMedia: typeof Card.createCardMedia;
  createProgress: typeof createProgress;
  createIconButton: typeof createIconButton;
};

type CardWindow = Window & {
  cardParts: typeof Card;
  cardCompositions: CardCompositions;
  cardElement?: {
    defineCard: () => string;
    registerStyles?: (styles: Record<string, string>) => void;
  };
  cards: ReturnType<typeof Card.default>[];
  finishLoadingCard: (text: string) => void;
};

let cachedBundle: string | undefined;
async function buildPublicEntryBundle(): Promise<string> {
  if (cachedBundle) return cachedBundle;
  const dir = await mkdtemp(join(tmpdir(), "mtrl-card-compositions-"));
  try {
    const built = existsSync(resolve("dist/index.js"));
    const root = built ? resolve("dist") : resolve("src");
    const ext = built ? "js" : "ts";
    await writeFile(join(dir, "tsconfig.json"), JSON.stringify({
      compilerOptions: {
        paths: {
          "material": [join(root, `index.${ext}`)],
          "material/components/*": [join(root, `components/*/index.${ext}`)],
          "material/elements": [join(root, `elements/index.${ext}`)],
          "material/elements/css/*": [join(root, `elements/css/*.js`)],
        },
      },
    }));
    const entry = join(dir, "entry.ts");
    await writeFile(entry, `
      import { createCard, createCardHeader, createCardContent, createCardActions, createCardMedia, createProgress, createIconButton } from "material";
      import * as cardParts from "material/components/card";
      import { defineCard, registerStyles } from "material/elements";
      ${built ? 'import "material/elements/css/card";' : ""}
      window.cardCompositions = { createCard, createCardHeader, createCardContent, createCardActions, createCardMedia, createProgress, createIconButton };
      if (!window.cardParts) window.cardParts = cardParts;
      window.cardElement = { defineCard, registerStyles };
    `);
    const result = await Bun.build({ entrypoints: [entry], target: "browser", format: "iife", minify: true });
    assert(result.success, String(result.logs));
    cachedBundle = await result.outputs[0].text();
    return cachedBundle;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function checkCard(page: Page, artifacts: string): Promise<void> {
  if (!(await page.evaluate(() => !!(window as unknown as CardWindow).cardCompositions))) {
    await page.addScriptTag({ content: await buildPublicEntryBundle() });
  }
  await page.setViewportSize({ width: 800, height: 1400 });
  await page.route("https://mtrl.test/card.svg", route => route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#9bb9d0"/></svg>',
  }));
  await page.evaluate(() => {
    const state = window as unknown as CardWindow;
    const { default: createCard, createCardHeader, createCardContent, createCardMedia, createCardActions } = state.cardParts;
    document.body.replaceChildren();
    document.body.style.cssText = "display:block;padding:24px;margin:0";
    document.documentElement.setAttribute("data-theme", "baseline");
    document.documentElement.setAttribute("data-theme-mode", "light");
    state.cards = [];
    for (const variant of ["elevated", "filled", "outlined"] as const) {
      const card = createCard({ variant });
      card.element.id = `card-${variant}`;
      card.element.style.cssText = "width:344px;margin-bottom:24px";
      card.addMedia(createCardMedia({ src: 'https://mtrl.test/card.svg', aspectRatio: "16:9", contain: true }));
      card.setHeader(createCardHeader({ title: "Old" }));
      const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12z"/></svg>';
      card.setHeader(createCardHeader({ title: "Trip", subtitle: "Paris", icon, avatar: "<img alt='' src='https://mtrl.test/card.svg'>", action: "<button>More</button>" }));
      card.addContent(createCardContent({ text: "A weekend away" }));
      card.setActions(createCardActions());
      const action = document.createElement("button"); action.textContent = "Share";
      card.setActions(createCardActions({ actions: [action], align: "end" }));
      state.cards.push(card);
      document.body.append(card.element);
    }
  });
  await page.waitForFunction(() => [...document.querySelectorAll(".mtrl-card img")].every(image => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0));
  const root = page.locator("#card-elevated");
  assert.equal(await root.locator(".mtrl-card__header").count(), 1);
  assert.equal(await root.locator(".mtrl-card__actions").count(), 1);
  const styles = await root.evaluate(element => {
    const style = (selector: string) => getComputedStyle(element.querySelector(selector)!);
    return {
      header: style(".mtrl-card__header").display,
      title: style(".mtrl-card__header-title").fontSize,
      subtitle: style(".mtrl-card__header-subtitle").fontSize,
      avatar: style(".mtrl-card__header-avatar img").width,
      padding: style(".mtrl-card__content").padding,
      actions: style(".mtrl-card__actions").display,
      alignment: style(".mtrl-card__actions").justifyContent,
      image: style(".mtrl-card__media-img").objectFit,
    };
  });
  // Chromium 161 reads `flex-end` back as `flow-end`. The row and its action
  // have the same boxes under both names, measured on Chromium 153 and 161.
  assert.deepEqual({ ...styles, alignment: styles.alignment === "flow-end" ? "flex-end" : styles.alignment }, { header: "flex", title: "22px", subtitle: "14px", avatar: "40px", padding: "16px", actions: "flex", alignment: "flex-end", image: "contain" });
  // The card-owned header icon: primary at 24dp in all three variants, after
  // the avatar and before the text.
  const icon = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--mtrl-sys-color-primary)";
    document.body.append(probe);
    const primary = getComputedStyle(probe).color;
    probe.remove();
    const header = document.querySelector("#card-elevated .mtrl-card__header")!;
    return {
      primary,
      children: [...header.children].map(child => child.classList[0]),
      variants: ["elevated", "filled", "outlined"].map(variant => {
        const part = document.querySelector(`#card-${variant} .mtrl-card__header-icon`) as HTMLElement | null;
        if (!part) return `${variant}: missing`;
        const style = getComputedStyle(part);
        return `${variant}: ${style.color} ${style.width} ${style.height}`;
      }),
    };
  });
  assert.equal(icon.primary, "rgb(103, 80, 164)");
  assert.deepEqual(icon.children, ["mtrl-card__header-avatar", "mtrl-card__header-icon", "mtrl-card__header-text", "mtrl-card__header-action"]);
  assert.deepEqual(icon.variants, [
    "elevated: rgb(103, 80, 164) 24px 24px",
    "filled: rgb(103, 80, 164) 24px 24px",
    "outlined: rgb(103, 80, 164) 24px 24px",
  ]);
  const media = await root.locator(".mtrl-card__media").boundingBox();
  assert(media && Math.abs(media.width / media.height - 16 / 9) < 0.01);
  // A header with content and actions after it keeps the interior bottom pad.
  assert.equal(await root.locator(".mtrl-card__header").evaluate(element => getComputedStyle(element).paddingBottom), "0px");
  await page.evaluate(() => {
    const state = window as unknown as CardWindow;
    const { default: createCard, createCardHeader, createCardMedia } = state.cardParts;
    const block = document.createElement("div");
    block.style.cssText = "width:100%;height:100%;background:#c4c7c5";
    const card = createCard({ variant: "outlined" });
    card.element.id = "card-header-only";
    card.element.style.width = "340px";
    card.addMedia(createCardMedia({ element: block, aspectRatio: "1:1" }));
    card.setHeader(createCardHeader({ title: "90th minute", subtitle: "4.31 MB" }));
    state.cards.push(card);
    document.body.append(card.element);
  });
  const only = page.locator("#card-header-only .mtrl-card__header");
  assert.equal(await only.locator(".mtrl-card__header-icon").count(), 0);
  assert.equal(await only.evaluate(element => getComputedStyle(element).paddingTop), "16px");
  const headerOnly = await only.evaluate(element => {
    const card = element.parentElement!;
    const subtitle = card.querySelector(".mtrl-card__header-subtitle")!;
    return {
      paddingBottom: getComputedStyle(element).paddingBottom,
      lastChild: element === card.lastElementChild,
      gap: card.getBoundingClientRect().bottom - subtitle.getBoundingClientRect().bottom,
    };
  });
  assert.equal(headerOnly.lastChild, true);
  assert.equal(headerOnly.paddingBottom, "16px", `header-only padding-bottom ${headerOnly.paddingBottom}, gap ${headerOnly.gap}px`);
  assert.ok(headerOnly.gap >= 12, `header-only subtitle is ${headerOnly.gap}px from the card edge`);
  const light = await root.evaluate(element => getComputedStyle(element).backgroundColor);
  await page.screenshot({ path: join(artifacts, "card-light.png"), animations: "disabled" });
  await page.evaluate(() => document.documentElement.setAttribute("data-theme-mode", "dark"));
  await settle(page);assert.notEqual(await root.evaluate(element => getComputedStyle(element).backgroundColor), light);
  await page.screenshot({ path: join(artifacts, "card-dark.png"), animations: "disabled" });
  await page.evaluate(() => {
    const state = window as unknown as CardWindow;
    state.cards[0].setActions(state.cardParts.createCardActions({ fullBleed: true, vertical: true }));
    state.cards[0].addContent(state.cardParts.createCardContent({ text: "No padding", padding: false }));
  });
  assert.equal(await root.locator(".mtrl-card__actions").evaluate(element => getComputedStyle(element).padding), "0px");
  assert.equal(await root.locator(".mtrl-card__actions").evaluate(element => getComputedStyle(element).flexDirection), "column");
  assert.equal(await root.locator(".mtrl-card__content--no-padding").evaluate(element => getComputedStyle(element).padding), "0px");

  // Recipe (a): Loading card composed from public entry points (createCard + createProgress)
  // Recipe (b): Expandable card composed from public entry points (createCard + plain createIconButton, APG disclosure)
  await page.evaluate(() => {
    const state = window as unknown as CardWindow;
    const { createCard, createCardHeader, createCardContent, createProgress, createIconButton } = state.cardCompositions;

    // (a) Loading card with aria-busy while loading
    const progress = createProgress({
      variant: "linear",
      indeterminate: true,
      ariaLabel: "Loading article",
    });
    progress.element.id = "card-loading-progress";
    const loadingBody = createCardContent({ children: [progress.element] });
    const loadingCard = createCard({
      variant: "outlined",
      header: { title: "Daily briefing", subtitle: "Fetching latest updates" },
      aria: { busy: "true" },
    });
    loadingCard.element.id = "card-loading";
    loadingCard.element.style.cssText = "width:340px;margin-top:24px";
    loadingCard.addContent(loadingBody);
    state.finishLoadingCard = (text: string) => {
      progress.destroy();
      loadingBody.replaceWith(createCardContent({ text }));
      loadingCard.element.removeAttribute("aria-busy");
    };
    state.cards.push(loadingCard);
    document.body.append(loadingCard.element);

    // (b) Expandable card with plain createIconButton (no toggle / no aria-pressed), aria-expanded, aria-controls, and hidden region
    const expandMore = '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>';
    const expandLess = '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" d="M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg>';
    const details = createCardContent({
      text: "Full itinerary, check-in instructions, and local transit passes.",
    });
    details.id = "trip-card-details";
    details.hidden = true;

    const expandButton = createIconButton({
      icon: expandMore,
      ariaLabel: "Trip details",
    });
    expandButton.element.id = "trip-expand-toggle";
    expandButton.element.setAttribute("aria-expanded", "false");
    expandButton.element.setAttribute("aria-controls", details.id);
    expandButton.on("click", () => {
      const expanded = details.hidden;
      details.hidden = !expanded;
      expandButton.element.setAttribute("aria-expanded", String(expanded));
      expandButton.setIcon(expanded ? expandLess : expandMore);
    });

    const expandableCard = createCard({
      variant: "elevated",
      content: { text: "Weekend in Lyon — 2 nights" },
    });
    expandableCard.element.id = "card-expandable";
    expandableCard.element.style.cssText = "width:340px;margin-top:24px";
    expandableCard.setHeader(createCardHeader({
      title: "Trip summary",
      subtitle: "May 15–17",
      action: expandButton.element,
    }));
    expandableCard.addContent(details);
    state.cards.push(expandableCard);
    document.body.append(expandableCard.element);
  });

  // Verify Recipe (a) loading state and completion transition
  const loadingCard = page.locator("#card-loading");
  const loadingBar = page.locator("#card-loading-progress");
  assert.equal(await loadingCard.getAttribute("role"), "article");
  assert.equal(await loadingCard.getAttribute("aria-busy"), "true");
  assert.equal(await loadingBar.getAttribute("role"), "progressbar");
  assert.equal(await loadingBar.getAttribute("aria-label"), "Loading article");
  assert.equal(await loadingBar.getAttribute("aria-valuenow"), null);
  assert.equal(await loadingBar.isVisible(), true);
  await page.evaluate(() => (window as unknown as CardWindow).finishLoadingCard("Markets closed higher across Europe."));
  assert.equal(await loadingCard.getAttribute("aria-busy"), null);
  assert.equal(await loadingCard.locator('[role="progressbar"]').count(), 0);
  assert.equal(await loadingCard.locator(".mtrl-card__content").textContent(), "Markets closed higher across Europe.");
  assert.equal(await loadingCard.locator(".mtrl-card__content").isVisible(), true);

  // Verify Recipe (b) initial collapsed ARIA (aria-pressed must be absent, accessible name constant) and hidden state
  const toggleBtn = page.locator("#trip-expand-toggle");
  const detailsRegion = page.locator("#trip-card-details");
  const initialName = await toggleBtn.getAttribute("aria-label");
  assert.equal(initialName, "Trip details");
  assert.equal(await toggleBtn.getAttribute("aria-expanded"), "false");
  assert.equal(await toggleBtn.getAttribute("aria-pressed"), null);
  assert.equal(await toggleBtn.getAttribute("aria-controls"), "trip-card-details");
  assert.equal(await toggleBtn.locator("path").getAttribute("d"), "M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z");
  assert.equal(await detailsRegion.isVisible(), false);
  assert.equal(await detailsRegion.evaluate(el => (el as HTMLElement).hidden && getComputedStyle(el).display === "none"), true);

  // Keyboard toggle with Enter: expands region, swaps glyph, updates aria-expanded (aria-pressed still absent, accessible name identical), and keeps focus on toggle
  await toggleBtn.focus();
  await page.keyboard.press("Enter");
  assert.equal(await toggleBtn.getAttribute("aria-expanded"), "true");
  assert.equal(await toggleBtn.getAttribute("aria-pressed"), null);
  assert.equal(await toggleBtn.getAttribute("aria-label"), initialName);
  assert.equal(await toggleBtn.locator("path").getAttribute("d"), "M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z");
  assert.equal(await detailsRegion.isVisible(), true);
  assert.equal(await detailsRegion.evaluate(el => !(el as HTMLElement).hidden && getComputedStyle(el).display === "block"), true);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "trip-expand-toggle");

  // Keyboard toggle with Space: collapses region, swaps glyph back, updates aria-expanded (aria-pressed still absent, accessible name identical), and keeps focus on toggle
  await page.keyboard.press("Space");
  assert.equal(await toggleBtn.getAttribute("aria-expanded"), "false");
  assert.equal(await toggleBtn.getAttribute("aria-pressed"), null);
  assert.equal(await toggleBtn.getAttribute("aria-label"), initialName);
  assert.equal(await toggleBtn.locator("path").getAttribute("d"), "M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z");
  assert.equal(await detailsRegion.isVisible(), false);
  assert.equal(await detailsRegion.evaluate(el => (el as HTMLElement).hidden && getComputedStyle(el).display === "none"), true);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "trip-expand-toggle");

  // Keyboard toggle with Space again: re-expands region (accessible name still identical) and keeps focus on toggle
  await page.keyboard.press("Space");
  assert.equal(await toggleBtn.getAttribute("aria-expanded"), "true");
  assert.equal(await toggleBtn.getAttribute("aria-pressed"), null);
  assert.equal(await toggleBtn.getAttribute("aria-label"), initialName);
  assert.equal(await toggleBtn.locator("path").getAttribute("d"), "M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z");
  assert.equal(await detailsRegion.isVisible(), true);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "trip-expand-toggle");

  assert.deepEqual(await page.locator(".mtrl-card").evaluateAll(elements => elements.flatMap(root => [root, ...root.querySelectorAll("*")].flatMap(element => [...element.classList].filter(name => /^mtrl-card-[^-]/.test(name))))), []);
  await page.evaluate(() => (window as unknown as CardWindow).cards.forEach(card => card.destroy()));
  assert.equal(await page.locator(".mtrl-card").count(), 0);
  await page.unroute("https://mtrl.test/card.svg");
  await checkCardIconSlot(page);
  console.log("Passed packed Card: BEM builders, replacement selectors, media geometry, themes, actions, and loading/expandable compositions.");
}

/** The m-card header-icon slot: a viewBox-only, 16 and 48 SVG fill the 24dp box in both directions. */
export async function checkCardIconSlot(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window as unknown as CardWindow;
    if (!state.cardElement) throw new Error("cardElement bundle missing");
    if (!customElements.get("m-card")) state.cardElement.defineCard();
    document.body.replaceChildren();
    document.documentElement.setAttribute("data-theme", "baseline");
    document.documentElement.setAttribute("data-theme-mode", "light");
    const icons = [
      ["viewBox", 'viewBox="0 0 24 24" fill="currentColor"'],
      ["16", 'width="16" height="16" viewBox="0 0 24 24" fill="currentColor"'],
      ["48", 'width="48" height="48" viewBox="0 0 24 24" fill="currentColor"'],
    ] as const;
    for (const dir of ["ltr", "rtl"] as const) {
      const stage = document.createElement("div");
      stage.dir = dir;
      for (const [name, attrs] of icons) {
        const host = document.createElement("m-card");
        host.setAttribute("headline", "Title");
        host.dataset.case = `${dir}-${name}`;
        host.innerHTML = `<svg slot="header-icon" ${attrs}><circle cx="12" cy="12" r="12"/></svg>`;
        stage.append(host);
      }
      document.body.append(stage);
    }
  });
  await settle(page);
  const rows = await page.evaluate(() => [...document.querySelectorAll("m-card")].map((host) => {
    const wrapper = host.shadowRoot?.querySelector(".mtrl-card__header-icon") as HTMLElement | null;
    const svg = host.querySelector('svg[slot="header-icon"]')!;
    const box = (element: Element | null) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return [Math.round(rect.width), Math.round(rect.height)];
    };
    return {
      name: host.dataset.case,
      wrapper: box(wrapper),
      svg: box(svg),
      color: wrapper ? getComputedStyle(wrapper).color : null,
    };
  }));
  assert.equal(rows.length, 6, "slotted icon cases mounted");
  for (const row of rows) {
    assert.deepEqual(row.wrapper, [24, 24], `${row.name}: header-icon wrapper`);
    assert.deepEqual(row.svg, [24, 24], `${row.name}: assigned SVG fills the 24dp header-icon box`);
    assert.equal(row.color, "rgb(103, 80, 164)", `${row.name}: wrapper colour is primary`);
  }
  await page.evaluate(() => document.body.replaceChildren());
}

export async function checkLinkCard(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { createCard, createCardMedia } = (window as unknown as CardWindow).cardCompositions;
    const factory = createCard({
      href: "#factory", target: "_self", rel: "nofollow",
      header: { title: "Factory card" },
      content: { text: "Factory body" },
    });
    factory.element.id = "factory-card";
    const media = document.createElement("button");
    media.textContent = "Factory media";
    factory.addMedia(createCardMedia({ element: media }));
    document.body.replaceChildren(factory.element);
    document.body.insertAdjacentHTML("beforeend", `
      <m-card id="element-card" href="#element" target="_self" rel="nofollow">
        <h3 slot="headline">Element card</h3>
        <p>Element body</p>
        <div slot="media"><button>Live demo</button></div>
        <a slot="actions" href="#action">Child link</a>
      </m-card>
      <button id="after-cards">After cards</button>`);
    (window as unknown as CardWindow).cardElement!.defineCard();
    (window as unknown as CardWindow).cards = [factory];
    document.addEventListener("click", event => {
      if (!event.composedPath().includes(document.getElementById("element-card")!)) return;
      const link = event.composedPath().find(node => node instanceof HTMLAnchorElement);
      if (link instanceof HTMLAnchorElement) document.body.dataset.linkPath = link.getAttribute("href") ?? "";
    });
    const counts = { media: 0 };
    for (const button of document.querySelectorAll("button")) {
      button.addEventListener("click", () => { counts.media++; });
    }
    document.body.dataset.mediaClicks = "0";
    document.body.addEventListener("click", () => {
      document.body.dataset.mediaClicks = String(counts.media);
    });
  });
  const factory = page.locator("#factory-card");
  const element = page.locator("#element-card");
  for (const [card, name, hash] of [[factory, "Factory card", "#factory"], [element, "Element card", "#element"]] as const) {
    const link = card.getByRole("link", { name, exact: true });
    assert.equal(await link.count(), 1, `${name}: one native link`);
    assert.deepEqual(await link.evaluate(node => [
      node.localName, node.getAttribute("href"), node.getAttribute("target"), node.getAttribute("rel"),
    ]), ["a", hash, "_self", "nofollow"]);
  }
  const elementLink = element.getByRole("link", { name: "Element card", exact: true });
  const factoryLink = factory.getByRole("link", { name: "Factory card", exact: true });
  const focused = () => page.evaluate(() => {
    const node = document.activeElement;
    return (node?.shadowRoot?.activeElement ?? node)?.getAttribute("href");
  });
  assert.equal(await element.getByRole("heading", { name: "Element card", level: 3 }).count(), 1);
  assert.equal(await element.evaluate(host => host.shadowRoot?.mode), "open");
  await page.evaluate(() => (window as unknown as CardWindow).cards[0].focus());
  assert.equal(await focused(), "#factory");
  await page.locator("#after-cards").focus();
  await page.keyboard.press("Shift+Tab");
  assert.equal(await focused(), "#action");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Live demo");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await focused(), "#element");
  assert.deepEqual(await elementLink.evaluate(node => {
    const css = getComputedStyle(node);
    return [css.outlineStyle, css.outlineWidth, css.outlineOffset];
  }), ["solid", "3px", "-3px"]);
  await page.keyboard.press("Enter");
  await page.waitForURL(/#element$/);
  assert.equal(await page.locator("body").getAttribute("data-link-path"), "#element");

  for (const [card, control] of [[factory, "Factory media"], [element, "Live demo"]] as const) {
    const button = card.getByRole("button", { name: control });
    await button.hover();
    assert.equal(await card.locator(".mtrl-card").or(card.and(page.locator(".mtrl-card")))
      .evaluate(node => getComputedStyle(node, "::before").content), "none", `${control}: no card hover`);
    await page.mouse.down();
    assert.equal(await card.locator(".mtrl-ripple-wave").count(), 0, control);
    await page.mouse.up();
    assert.match(page.url(), /#element$/, control);
  }
  assert.equal(await page.locator("body").getAttribute("data-media-clicks"), "2");
  await element.getByRole("link", { name: "Child link" }).hover();
  await page.mouse.down();
  assert.equal(await element.locator(".mtrl-ripple-wave").count(), 0, "child link owns its press");
  await page.mouse.up();
  await page.waitForURL(/#action$/);
  for (const [card, link, text, hash] of [[factory, factoryLink, "Factory body", "#factory"], [element, elementLink, "Element body", "#element"]] as const) {
    const point = await card.getByRole("paragraph").filter({ hasText: text }).boundingBox();
    assert(point);
    await page.mouse.move(point.x + 5, point.y + 5);
    await page.mouse.down();
    const wave = card.locator(".mtrl-ripple-wave.active");
    assert.equal(await wave.count(), 1, `${text}: card body press ripples`);
    const center = await wave.evaluate(node => {
      const bounds = node.getBoundingClientRect();
      return [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2];
    });
    assert(Math.abs(center[0] - point.x - 5) <= 1 && Math.abs(center[1] - point.y - 5) <= 1, `${text}: wave starts at pointer`);
    await page.mouse.up();
    await page.waitForURL(new RegExp(hash + "$"));
    assert.equal(await link.evaluate(node => node.matches(":hover")), true);
  }

  await element.evaluate(host => host.setAttribute("disabled", ""));
  assert.equal(await element.locator(".mtrl-card__link").getAttribute("href"), null);
  await element.evaluate(host => {
    host.removeAttribute("disabled");
    host.setAttribute("target", "_blank");
  });
  assert.equal(await elementLink.getAttribute("href"), "#element");
  assert.equal(await elementLink.getAttribute("target"), "_blank");
  await element.evaluate(host => host.setAttribute("href", "/card-destination"));
  assert.equal(await elementLink.getAttribute("href"), "/card-destination");
  const point = await element.getByRole("paragraph").filter({ hasText: "Element body" }).boundingBox();
  assert(point);
  await page.context().route("https://mtrl.test/card-destination", route =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Link destination</title>" }));
  const popupPromise = page.context().waitForEvent("page", { timeout: 5000 });
  await page.keyboard.down("Control");
  try {
    await page.mouse.click(point.x + 5, point.y + 5);
  } finally {
    await page.keyboard.up("Control");
  }
  const popup = await popupPromise;
  await popup.waitForURL(/card-destination$/, { timeout: 5000 });
  await popup.close();
}

async function checkServerLink(page: Page, bundle: string): Promise<void> {
  const { renderElement } = await import(resolve("dist/ssr/index.js")) as { renderElement: typeof renderServerElement };
  const path = "https://mtrl.test/card-server";
  const card = renderElement("m-card", { href: "#server", rel: "nofollow" },
    '<h3 slot="headline">Server card</h3><p>Server body</p><button slot="actions">Share</button>');
  await page.route(path, route => route.fulfill({ contentType: "text/html", body: `<!doctype html>${card}` }));
  await page.goto(path);
  const link = page.getByRole("link", { name: "Server card" });
  assert.equal(await link.count(), 1);
  assert.equal(await link.getAttribute("rel"), "nofollow");
  assert.equal(await page.evaluate(() => customElements.get("m-card")), undefined);
  await link.press("Enter");
  await page.waitForURL(/#server$/);
  const measure = () => Promise.all([
    page.locator("m-card"), link, page.getByRole("heading", { name: "Server card", level: 3 }),
    page.getByRole("paragraph").filter({ hasText: "Server body" }), page.getByRole("button", { name: "Share" }),
  ].map(node => node.boundingBox()));
  const before = await measure();
  assert(before.every(rect => rect && rect.width > 0 && rect.height > 0), "SSR link and regions have boxes");
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as CardWindow).cardElement!.defineCard());
  assert.deepEqual(await measure(), before, "SSR link and card regions keep their boxes on upgrade");
}

if (import.meta.main) {
  const artifacts = resolve("analysis/core");
  await mkdir(artifacts, { recursive: true });
  const sass = await import("sass");
  let css: string;
  if (existsSync(resolve("dist/styles.css"))) {
    css = await readFile(resolve("dist/styles.css"), "utf8");
  } else {
    css = sass.compile(resolve("src/styles/main.scss"), { loadPaths: [resolve("src/styles")], logger: sass.Logger.silent }).css;
  }
  const cardCss = sass.compileString(`@use "components/card";`, { loadPaths: [resolve("src/styles")], style: "expanded", logger: sass.Logger.silent }).css;
  const bundle = await buildPublicEntryBundle();
  const { webkit } = await import("playwright");
  const linkOnly = process.argv.includes("--link-only");
  const failures: unknown[] = [];
  const webkitBrowser = await webkit.launch({ headless: true });
  try {
    const page = await webkitBrowser.newPage();
    await page.route("https://mtrl.test/card-check", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><html><body></body></html>" }));
    await page.goto("https://mtrl.test/card-check");
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: bundle });
    await page.evaluate((text) => (window as unknown as CardWindow).cardElement!.registerStyles!({ card: text }), cardCss);
    if (!linkOnly) await checkCardIconSlot(page);
    await checkLinkCard(page);
    if (existsSync(resolve("dist/ssr/index.js"))) await checkServerLink(page, bundle);
    console.log("Passed link card in WebKit.");
  } catch (error) {
    failures.push(new Error("WebKit card checks", { cause: error }));
  } finally {
    await webkitBrowser.close();
  }
  const browser = await launchChromium({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route("https://mtrl.test/card-check", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><html><body></body></html>" }));
    await page.goto("https://mtrl.test/card-check");
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: bundle });
    await page.evaluate((text) => (window as unknown as CardWindow).cardElement!.registerStyles!({ card: text }), cardCss);
    if (!linkOnly) await checkCard(page, artifacts);
    await checkLinkCard(page);
    if (existsSync(resolve("dist/ssr/index.js"))) await checkServerLink(page, bundle);
    console.log("Passed link card in Chromium.");
  } catch (error) {
    failures.push(new Error("Chromium card checks", { cause: error }));
  } finally {
    await browser.close();
  }
  if (failures.length) throw new AggregateError(failures, "Card browser checks failed.");
}
