#!/usr/bin/env bun
/**
 * Native small, medium and large app bars with a subtitle, in Chromium and
 * WebKit, factory and element:
 * - the subtitle renders below the headline with the M3 token typography
 *   (small label-medium, medium label-large, large title-medium) and the
 *   common OnSurfaceVariant subtitle color;
 * - setSubtitle updates the text and hides it when empty, keeping bars
 *   without a subtitle at their native height;
 * - a scrolled compressible medium or large bar keeps the subtitle in the
 *   compressed 64dp bar.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, webkit, type Page } from "playwright";
import * as sass from "sass";
import type * as Material from "../src";

const root = resolve(import.meta.dir, "..");
const compile = (entry: string) => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const entry = `
import { createAppBar, createIconButton } from ${JSON.stringify(resolve(root, "src/index.ts"))};
import { defineAppBar, defineIconButton, registerStyles } from ${JSON.stringify(resolve(root, "src/elements/index.ts"))};
registerStyles({
  "top-app-bar": ${JSON.stringify(compile("components/top-app-bar"))},
  "icon-button": ${JSON.stringify(compile("components/icon-button"))},
});
defineAppBar();
defineIconButton();
window.appBarSubtitle = { createAppBar, createIconButton };
`;
const build = await Bun.build({
  entrypoints: ["app-bar-subtitle-entry.ts"], target: "browser", format: "iife",
  plugins: [{
    name: "app-bar-subtitle",
    setup(plugin) {
      plugin.onResolve({ filter: /^app-bar-subtitle-entry\.ts$/ }, () => ({ path: resolve(root, "app-bar-subtitle-entry.ts") }));
      plugin.onLoad({ filter: /app-bar-subtitle-entry\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
    },
  }],
});
assert(build.success, String(build.logs));
const script = await build.outputs[0]!.text();

const expected = {
  small: { size: 12, lineHeight: 16, tracking: 0.5, weight: 500, height: 64 },
  medium: { size: 14, lineHeight: 20, tracking: 0.1, weight: 500, height: 112 },
  large: { size: 16, lineHeight: 24, tracking: 0.15, weight: 500, height: 152 },
} as const;
const icon = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4z"/></svg>';

const failures: string[] = [];
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({ headless: true });
  try {
    const page: Page = await browser.newPage({ viewport: { width: 880, height: 700 }, reducedMotion: "reduce" });
    await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0"></body></html>');
    await page.addStyleTag({ content: compile("main") });
    await page.addScriptTag({ content: script });
    for (const type of ["small", "medium", "large"] as const) {
      for (const form of ["factory", "element"] as const) {
        for (const dir of ["ltr", "rtl"] as const) {
          const result = await page.evaluate(({ type, form, dir, icon }) => {
            const api = (window as unknown as {
              appBarSubtitle: Pick<typeof Material, "createAppBar" | "createIconButton">;
            }).appBarSubtitle;
            document.documentElement.dir = dir;
            document.body.replaceChildren();
            const probe = document.createElement("span");
            probe.style.color = "var(--mtrl-sys-color-on-surface-variant)";
            document.body.append(probe);
            const onSurfaceVariant = getComputedStyle(probe).color;
            probe.remove();
            const rect = (el: Element) => {
              const r = el.getBoundingClientRect();
              return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
            };
            let bar: ReturnType<typeof api.createAppBar>;
            let host: HTMLElement | undefined;
            if (form === "factory") {
              bar = api.createAppBar({ title: "Inbox", type, subtitle: "Latest", scrollable: false });
              bar.addLeadingElement(api.createIconButton({ ariaLabel: "Back", icon }).element);
              bar.addTrailingElement(api.createIconButton({ ariaLabel: "More", icon }).element);
              document.body.append(bar.element);
            } else {
              host = document.createElement("m-app-bar");
              host.setAttribute("type", type);
              host.setAttribute("headline", "Inbox");
              host.setAttribute("subtitle", "Latest");
              host.setAttribute("no-scroll", "");
              const leading = document.createElement("m-icon-button");
              leading.slot = "leading";
              leading.setAttribute("aria-label", "Back");
              leading.setAttribute("icon", icon);
              const trailing = document.createElement("m-icon-button");
              trailing.slot = "trailing";
              trailing.setAttribute("aria-label", "More");
              trailing.setAttribute("icon", icon);
              host.append(leading, trailing);
              document.body.append(host);
            }
            const frames = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
            return (async () => {
              await frames();
              const barElement = form === "factory" ? bar.element : host!.shadowRoot!.querySelector<HTMLElement>(".mtrl-top-app-bar")!;
              const headline = (form === "factory" ? bar.getHeadlineElement() : host!.shadowRoot!.querySelector<HTMLElement>(".mtrl-top-app-bar__headline"))!;
              const read = () => {
                const subtitle = (form === "factory" ? bar.element : host!.shadowRoot!).querySelector<HTMLElement>(".mtrl-top-app-bar__subtitle");
                const style = subtitle ? getComputedStyle(subtitle) : null;
                const box = subtitle ? rect(subtitle) : null;
                const parent = barElement.getBoundingClientRect();
                const rows = barElement.querySelectorAll<HTMLElement>(".mtrl-top-app-bar__row");
                const lastRow = rows[rows.length - 1];
                return {
                  debugRuleMatches: form === "element" && lastRow ? Array.from(host!.shadowRoot!.adoptedStyleSheets).flatMap(sheet => Array.from(sheet.cssRules)).filter(rule => rule.cssText.includes("flex-direction: column")).map(rule => ({ sel: (rule as CSSStyleRule).selectorText, matches: lastRow.matches((rule as CSSStyleRule).selectorText) })) : null,
                  debugMatches: barElement.matches(".mtrl-top-app-bar--medium:has(.mtrl-top-app-bar__subtitle:not([hidden]))"),
                  debugSheets: form === "element" ? host!.shadowRoot!.adoptedStyleSheets.length : null,
                  debugHasRule: form === "element" ? Array.from(host!.shadowRoot!.adoptedStyleSheets).some(sheet => Array.from(sheet.cssRules).some(rule => rule.cssText.includes("medium:has"))) : null,
                  debugRoot: barElement.className,
                  debugRowDir: rows.length ? getComputedStyle(rows[rows.length - 1]!).flexDirection : null,
                  debugParent: subtitle?.parentElement?.className ?? null,
                  debugHeight: getComputedStyle(barElement).height,
                  present: !!subtitle,
                  hidden: subtitle?.hidden ?? null,
                  text: subtitle?.textContent ?? null,
                  color: style?.color ?? null,
                  fontSize: style ? parseFloat(style.fontSize) : 0,
                  lineHeight: style ? parseFloat(style.lineHeight) : 0,
                  tracking: style ? parseFloat(style.letterSpacing) : 0,
                  weight: style ? Number(style.fontWeight) : 0,
                  box,
                  headline: rect(headline),
                  bar: { left: parent.left, right: parent.right, top: parent.top, bottom: parent.bottom, width: parent.width, height: parent.height },
                };
              };
              const open = read();
              if (form === "factory") bar.setSubtitle("Today");
              else host!.setAttribute("subtitle", "Today");
              const updated = read();
              if (form === "factory") bar.setSubtitle("");
              else host!.setAttribute("subtitle", "");
              const hidden = read();
              const plain = form === "factory"
                ? (() => {
                  const other = api.createAppBar({ title: "Inbox", type, scrollable: false });
                  document.body.append(other.element);
                  return other;
                })()
                : (() => {
                  const other = document.createElement("m-app-bar");
                  other.setAttribute("type", type);
                  other.setAttribute("headline", "Inbox");
                  other.setAttribute("no-scroll", "");
                  document.body.append(other);
                  return other;
                })();
              await frames();
              const plainRoot = form === "factory" ? plain.element : (plain as HTMLElement).shadowRoot!;
              const plainHeight = (form === "factory" ? plain.element : plainRoot.querySelector<HTMLElement>(".mtrl-top-app-bar")!).getBoundingClientRect().height;
              const plainSubtitle = plainRoot.querySelector<HTMLElement>(".mtrl-top-app-bar__subtitle");
              if (form === "factory") plain.destroy();
              else plain.remove();
              const scrolled = form === "factory"
                ? (() => {
                  const other = api.createAppBar({ title: "Inbox", type, subtitle: "Latest", scrollable: false });
                  document.body.append(other.element);
                  other.setScrollState(true);
                  return other;
                })()
                : null;
              const scrolledRead = scrolled
                ? (() => {
                  const el = scrolled.element;
                  const sub = el.querySelector<HTMLElement>(".mtrl-top-app-bar__subtitle");
                  const head = el.querySelector<HTMLElement>(".mtrl-top-app-bar__headline")!;
                  return { subtitle: sub ? rect(sub) : null, headline: rect(head), bar: rect(el), hidden: sub ? sub.hidden : true };
                })()
                : null;
              if (scrolled) scrolled.destroy();
              if (form === "factory") bar.destroy();
              else host!.remove();
              document.documentElement.dir = "ltr";
              return {
                onSurfaceVariant, open, updated, hidden,
                plainHeight, plainSubtitleVisible: !!plainSubtitle && !plainSubtitle.hidden && plainSubtitle.getClientRects().length > 0,
                scrolledRead,
              };
            })();
          }, { type, form, dir, icon }) as {
            onSurfaceVariant: string;
            open: { present: boolean; hidden: boolean | null; text: string | null; color: string | null; fontSize: number; lineHeight: number; tracking: number; weight: number; box: { left: number; right: number; top: number; bottom: number; width: number; height: number } | null; headline: { left: number; right: number; top: number; bottom: number }; bar: { left: number; right: number; top: number; bottom: number } };
            updated: { text: string | null; hidden: boolean | null };
            hidden: { text: string | null; hidden: boolean | null };
            plainHeight: number;
            plainSubtitleVisible: boolean;
            scrolledRead: { subtitle: { width: number; height: number; top: number; bottom: number } | null; headline: { bottom: number }; bar: { bottom: number }; hidden: boolean } | null;
          };
          const label = `${engine.name()} ${type} ${form} ${dir}`;
          const spec = expected[type];
          const near = (a: number, b: number, tolerance = 0.5) => Math.abs(a - b) <= tolerance;
          const sub = result.open;
          const upd = result.updated;
          const hid = result.hidden;
          const ok =
            sub.present && sub.text === "Latest" && !sub.hidden && sub.box && sub.box.width > 0 && sub.box.height > 0 &&
            sub.color === result.onSurfaceVariant &&
            near(sub.fontSize, spec.size) && near(sub.lineHeight, spec.lineHeight) && near(sub.tracking, spec.tracking, 0.05) &&
            sub.weight === spec.weight &&
            sub.box.top >= sub.headline.bottom - 0.5 &&
            sub.box.left >= sub.bar.left - 0.5 && sub.box.right <= sub.bar.right + 0.5 &&
            sub.box.top >= sub.bar.top - 0.5 && sub.box.bottom <= sub.bar.bottom + 0.5 &&
            sub.headline.left >= sub.bar.left - 0.5 && sub.headline.right <= sub.bar.right + 0.5 &&
            upd.text === "Today" && !upd.hidden && hid.text === "" && hid.hidden === true &&
            near(result.plainHeight, spec.height) &&
            !result.plainSubtitleVisible;
          const scroll = result.scrolledRead;
          const scrollOk = !scroll || (
            !scroll.hidden && !!scroll.subtitle && scroll.subtitle.width > 0 && scroll.subtitle.height > 0 &&
            scroll.subtitle.top >= scroll.headline.bottom - 0.5 &&
            scroll.subtitle.bottom <= scroll.bar.bottom + 0.5 &&
            scroll.headline.bottom <= scroll.bar.bottom + 0.5
          );
          if (!ok || !scrollOk) failures.push(`${label}: ${JSON.stringify(result)}`);
        }
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`${engine.name()}: app bar subtitle checks passed`);
}
assert.deepEqual(failures, [], `App bar subtitle failures:\n${failures.join("\n")}`);
console.log("All app bar subtitle checks passed across Chromium and WebKit.");
