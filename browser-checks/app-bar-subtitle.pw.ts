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
 *
 * Converted from scripts/check-app-bar-subtitle.ts: its loop over Chromium and
 * WebKit is gone, and each project runs the body once.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import type * as Material from "../src";
import { engines, test } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const compile = (entry: string) => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
let script: string;

test.beforeAll(async () => {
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
  script = await build.outputs[0]!.text();
});

const expected = {
  small: { size: 12, lineHeight: 16, tracking: 0.5, weight: 500, height: 64 },
  medium: { size: 14, lineHeight: 20, tracking: 0.1, weight: 500, height: 112 },
  large: { size: 16, lineHeight: 24, tracking: 0.15, weight: 500, height: 152 },
} as const;
const icon = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4z"/></svg>';

engines("chromium", "firefox", "webkit");

test.use({ plainChromium: true });

test.use({ contextOptions: { viewport: { width: 880, height: 700 }, reducedMotion: "reduce" } });

test("app bar subtitle", async ({ page, browserName }) => {
  const failures: string[] = [];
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
          let factoryBar: ReturnType<typeof api.createAppBar> | null = null;
          let host: HTMLElement | null = null;
          if (form === "factory") {
            factoryBar = api.createAppBar({ title: "Inbox", type, subtitle: "Latest", scrollable: false });
            factoryBar.addLeadingElement(api.createIconButton({ ariaLabel: "Back", icon }).element);
            factoryBar.addTrailingElement(api.createIconButton({ ariaLabel: "More", icon }).element);
            document.body.append(factoryBar.element);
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
            const barElement = factoryBar ? factoryBar.element : host!.shadowRoot!.querySelector<HTMLElement>(".mtrl-top-app-bar")!;
            const headline = factoryBar ? factoryBar.getHeadlineElement()! : host!.shadowRoot!.querySelector<HTMLElement>(".mtrl-top-app-bar__headline")!;
            const read = () => {
              const scope: ParentNode = factoryBar ? factoryBar.element : host!.shadowRoot!;
              const subtitle = scope.querySelector<HTMLElement>(".mtrl-top-app-bar__subtitle");
              const style = subtitle ? getComputedStyle(subtitle) : null;
              const box = subtitle ? rect(subtitle) : null;
              const parent = barElement.getBoundingClientRect();
              return {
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
            if (factoryBar) factoryBar.setSubtitle("Today");
            else host!.setAttribute("subtitle", "Today");
            const updated = read();
            if (factoryBar) factoryBar.setSubtitle("");
            else host!.setAttribute("subtitle", "");
            const hidden = read();
            let plainRoot: ParentNode;
            let plainHeight: number;
            let plainDestroy: () => void;
            if (factoryBar) {
              const other = api.createAppBar({ title: "Inbox", type, scrollable: false });
              document.body.append(other.element);
              await frames();
              plainRoot = other.element;
              plainHeight = other.element.getBoundingClientRect().height;
              plainDestroy = () => other.destroy();
            } else {
              const other = document.createElement("m-app-bar");
              other.setAttribute("type", type);
              other.setAttribute("headline", "Inbox");
              other.setAttribute("no-scroll", "");
              document.body.append(other);
              await frames();
              plainRoot = other.shadowRoot!;
              plainHeight = plainRoot.querySelector<HTMLElement>(".mtrl-top-app-bar")!.getBoundingClientRect().height;
              plainDestroy = () => other.remove();
            }
            const plainSubtitle = plainRoot.querySelector<HTMLElement>(".mtrl-top-app-bar__subtitle");
            const plainSubtitleVisible = !!plainSubtitle && !plainSubtitle.hidden && plainSubtitle.getClientRects().length > 0;
            plainDestroy();
            let scrolledRead: { subtitle: ReturnType<typeof rect> | null; headline: ReturnType<typeof rect>; bar: ReturnType<typeof rect>; hidden: boolean } | null = null;
            if (factoryBar) {
              const other = api.createAppBar({ title: "Inbox", type, subtitle: "Latest", scrollable: false });
              document.body.append(other.element);
              other.setScrollState(true);
              const el = other.element;
              const sub = el.querySelector<HTMLElement>(".mtrl-top-app-bar__subtitle");
              const head = el.querySelector<HTMLElement>(".mtrl-top-app-bar__headline")!;
              scrolledRead = { subtitle: sub ? rect(sub) : null, headline: rect(head), bar: rect(el), hidden: sub ? sub.hidden : true };
              other.destroy();
            }
            if (factoryBar) factoryBar.destroy();
            else host!.remove();
            document.documentElement.dir = "ltr";
            return { onSurfaceVariant, open, updated, hidden, plainHeight, plainSubtitleVisible, scrolledRead };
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
        const label = `${browserName} ${type} ${form} ${dir}`;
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
  await page.setViewportSize({ width: 320, height: 700 });
  const phoneFailures = await page.evaluate(async () => {
    type Sheet = ReturnType<typeof api.createAppBar>;
    const api = (window as unknown as {
      appBarSubtitle: Pick<typeof Material, "createAppBar" | "createIconButton">;
    }).appBarSubtitle;
    const frames = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const rect = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width };
    };
    const out: string[] = [];
    const longSubtitle = "A long subtitle ".repeat(9);
    const longTitle = "A very long headline ".repeat(9);
    for (const dir of ["ltr", "rtl"] as const) {
      document.documentElement.dir = dir;
      for (const type of ["medium", "large"] as const) {
        for (const form of ["factory", "element"] as const) {
          for (const scenario of ["long-subtitle", "set-subtitle", "long-headline"] as const) {
            document.body.replaceChildren();
            const title = scenario === "long-headline" ? longTitle : "Home";
            const initialSubtitle = scenario === "long-subtitle" ? longSubtitle : scenario === "set-subtitle" ? "Latest" : "Latest";
            let factoryBar: Sheet | null = null;
            let host: HTMLElement | null = null;
            if (form === "factory") {
              factoryBar = api.createAppBar({ title, type, subtitle: initialSubtitle, scrollable: false });
              document.body.append(factoryBar.element);
            } else {
              host = document.createElement("m-app-bar");
              host.setAttribute("type", type);
              host.setAttribute("headline", title);
              host.setAttribute("subtitle", initialSubtitle);
              host.setAttribute("no-scroll", "");
              document.body.append(host);
            }
            await frames();
            if (scenario === "set-subtitle") {
              if (factoryBar) factoryBar.setSubtitle(longSubtitle);
              else host!.setAttribute("subtitle", longSubtitle);
              await frames();
            }
            const scope: ParentNode = factoryBar ? factoryBar.element : host!.shadowRoot!;
            const barElement = factoryBar ? factoryBar.element : scope.querySelector<HTMLElement>(".mtrl-top-app-bar")!;
            const headline = scope.querySelector<HTMLElement>(".mtrl-top-app-bar__headline")!;
            const subtitle = scope.querySelector<HTMLElement>(".mtrl-top-app-bar__subtitle")!;
            const label = `${dir} ${type} ${form} ${scenario}`;
            const pageWidth = document.documentElement.scrollWidth;
            if (pageWidth > 320.5) out.push(`${label}: page scrollWidth ${pageWidth} > 320`);
            const barBox = rect(barElement);
            if (barBox.left < -0.5 || barBox.right > 320.5) out.push(`${label}: bar ${barBox.left}..${barBox.right}`);
            for (const [name, el] of [["headline", headline], ["subtitle", subtitle]] as const) {
              const box = rect(el);
              if (box.width <= 0) out.push(`${label}: ${name} width ${box.width}`);
              if (box.left < -0.5 || box.right > 320.5) out.push(`${label}: ${name} ${box.left}..${box.right} escapes 0..320`);
              const style = getComputedStyle(el);
              if (style.textOverflow !== "ellipsis" || style.whiteSpace !== "nowrap") out.push(`${label}: ${name} overflow style ${style.textOverflow}/${style.whiteSpace}`);
            }
            if (scenario !== "long-headline" && subtitle.scrollWidth <= subtitle.clientWidth) out.push(`${label}: long subtitle not truncated (${subtitle.scrollWidth} <= ${subtitle.clientWidth})`);
            if (scenario === "long-headline" && headline.scrollWidth <= headline.clientWidth) out.push(`${label}: long headline not truncated (${headline.scrollWidth} <= ${headline.clientWidth})`);
            if (factoryBar) factoryBar.destroy();
            else host!.remove();
          }
        }
      }
    }
    document.documentElement.dir = "ltr";
    document.body.replaceChildren();
    return out;
  });
  for (const failure of phoneFailures) failures.push(`${browserName} ${failure}`);
  console.log(`${browserName}: app bar subtitle checks passed`);
  assert.deepEqual(failures, [], `App bar subtitle failures:\n${failures.join("\n")}`);
});

// A small bar centres its title and subtitle, asked for by `type: "center"` or by
// the alignment: both lines on the bar's centre where they fit, and clear of the
// controls on either side where they do not.
test("app bar centred subtitle", async ({ launch, browserName }) => {
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 420, height: 400 }, reducedMotion: "reduce" });
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0"></body></html>');
  await page.addStyleTag({ content: compile("main") });
  await page.addScriptTag({ content: script });
  const failures: string[] = [];
  let measured = 0;
  for (const width of [320, 420]) {
    await page.setViewportSize({ width, height: 400 });
    const result = await page.evaluate(({ icon, width }) => {
      const api = (window as unknown as { appBarSubtitle: Pick<typeof Material, "createAppBar" | "createIconButton"> }).appBarSubtitle;
      const out: string[] = [];
      let measured = 0;
      const long = "A very long line of text ".repeat(6);
      for (const dir of ["ltr", "rtl"]) for (const form of ["factory", "element"]) for (const by of ["type", "alignment"]) for (const [leads, trails] of [[0, 0], [1, 1], [1, 3], [0, 2]] as const) {
        document.documentElement.dir = dir;
        document.body.replaceChildren();
        const button = (slot: string): HTMLElement => {
          if (form === "factory") return api.createIconButton({ ariaLabel: slot, icon }).element;
          const host = document.createElement("m-icon-button");
          host.slot = slot;
          host.setAttribute("aria-label", slot);
          host.setAttribute("icon", icon);
          return host;
        };
        const leading = Array.from({ length: leads }, () => button("leading"));
        const trailing = Array.from({ length: trails }, () => button("trailing"));
        const bar = form === "factory"
          ? api.createAppBar({ title: "Inbox", subtitle: "Unread", scrollable: false, ...(by === "type" ? { type: "center" } : { titleAlign: "center" }) })
          : null;
        const host = document.createElement("m-app-bar");
        if (bar) {
          for (const el of leading) bar.addLeadingElement(el);
          for (const el of trailing) bar.addTrailingElement(el);
          document.body.append(bar.element);
        } else {
          for (const [name, value] of [["headline", "Inbox"], ["subtitle", "Unread"], ["no-scroll", ""], by === "type" ? ["type", "center"] : ["headline-align", "center"]] as const) host.setAttribute(name, value);
          host.append(...leading, ...trailing);
          document.body.append(host);
        }
        const scope: ParentNode = bar ? bar.element : host.shadowRoot!;
        const root = bar ? bar.element : scope.querySelector<HTMLElement>(".mtrl-top-app-bar")!;
        const set = (title: string, subtitle: string): void => {
          if (bar) bar.setTitle(title).setSubtitle(subtitle);
          else { host.setAttribute("headline", title); host.setAttribute("subtitle", subtitle); }
        };
        const check = (state: string, centred: boolean, lines: number): void => {
          measured++;
          const label = `${width}px ${dir} ${form} by ${by} ${leads}/${trails} ${state}`;
          const box = root.getBoundingClientRect();
          const texts = [".mtrl-top-app-bar__headline", ".mtrl-top-app-bar__subtitle"]
            .map(selector => scope.querySelector<HTMLElement>(selector)).filter(el => !!el && el.getClientRects().length > 0).map(el => el!.getBoundingClientRect());
          if (texts.length !== lines) return void out.push(`${label}: ${texts.length} lines, expected ${lines}`);
          if (Math.abs(box.height - 64) > 0.5) out.push(`${label}: ${box.height}px tall`);
          const middle = (texts[0]!.top + texts[lines - 1]!.bottom) / 2;
          if (Math.abs(middle - 32) > 0.6) out.push(`${label}: vertical centre ${middle}`);
          if (lines === 2 && texts[1]!.top < texts[0]!.bottom - 0.5) out.push(`${label}: lines overlap`);
          // Three 48px actions reach within 12px of a 320px bar's centre: the
          // lines then stay together, beside them.
          const side = 4 + Math.max(leads * 48 + (leads ? 16 : 0), trails * 48);
          const fits = side + Math.max(...texts.map(text => text.width)) / 2 <= width / 2;
          const shared = (texts[0]!.left + texts[0]!.right) / 2;
          for (const [i, text] of texts.entries()) {
            const centre = (text.left + text.right) / 2;
            if (Math.abs(centre - shared) > 0.6) out.push(`${label}: lines centred on ${shared.toFixed(1)} and ${centre.toFixed(1)}`);
            if (centred && fits && Math.abs(centre - width / 2) > 0.6) out.push(`${label}: line ${i + 1} centred on ${centre.toFixed(1)}`);
            if (text.left < 3.5 || text.right > width - 3.5 || text.width < 20) out.push(`${label}: line ${i + 1} at ${text.left.toFixed(1)}-${text.right.toFixed(1)}`);
            for (const control of [...leading, ...trailing]) {
              const c = control.getBoundingClientRect();
              if (c.width !== 48) out.push(`${label}: ${c.width}px control`);
              if (c.left < text.right - 0.5 && c.right > text.left + 0.5) out.push(`${label}: line ${i + 1} at ${text.left.toFixed(1)}-${text.right.toFixed(1)} runs over the control at ${c.left}-${c.right}`);
            }
          }
          for (const [controls, start] of [[leading, true], [trailing, false]] as const) {
            if (!controls.length) continue;
            const c = controls[start ? 0 : controls.length - 1]!.getBoundingClientRect();
            const inset = start === (dir === "ltr") ? c.left : width - c.right;
            if (Math.abs(inset - 4) > 0.5) out.push(`${label}: ${start ? "leading" : "trailing"} control ${inset}px from the edge`);
          }
        };
        check("short", true, 2);
        set("Inbox", "");
        check("no subtitle", true, 1);
        set(long, long);
        check("long", false, 2);
        set(long, "");
        check("long headline alone", false, 1);
        set("Inbox", "Today");
        check("short again", true, 2);
        // A change of type, there and back.
        const type = by === "type" ? "center" : "small";
        for (const next of ["large", type] as const) {
          if (bar) bar.setType(next); else host.setAttribute("type", next);
        }
        check("after another type", true, 2);
        // Back to the start edge: small bars only, `center` is always centred.
        if (bar) bar.setTitleAlign("start"); else host.removeAttribute("headline-align");
        if (by === "type") check("alignment removed", true, 2);
        else {
          const start = (el: string): number => {
            const text = scope.querySelector(el)!.getBoundingClientRect();
            return dir === "ltr" ? text.left : width - text.right;
          };
          const edge = leads ? 4 + 48 + 16 : 16;
          for (const el of [".mtrl-top-app-bar__headline", ".mtrl-top-app-bar__subtitle"]) {
            if (Math.abs(start(el) - edge) > 0.5) out.push(`${width}px ${dir} ${form} ${leads}/${trails} back to start: ${el} at ${start(el)}, expected ${edge}`);
          }
        }
        bar?.destroy();
      }
      document.documentElement.dir = "ltr";
      return { out, measured };
    }, { icon, width });
    failures.push(...result.out);
    measured += result.measured;
  }
  assert.deepEqual(failures, [], `${failures.length} centred app bar failures:\n${failures.slice(0, 40).join("\n")}`);
  console.log(`Centred app bars passed: ${measured} layouts in ${browserName}.`);
});

test("long app bar headlines paint an ellipsis", async ({ page, browserName }) => {
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0"></body></html>');
  await page.addStyleTag({ content: compile("main") });
  await page.addScriptTag({ content: script });
  const failures: string[] = [];

  for (const type of ["small", "medium", "large"] as const) {
    for (const dir of ["ltr", "rtl"] as const) {
      for (const subtitle of ["", "Supporting text"]) {
        for (const form of ["factory", "element attribute", "element text"] as const) {
          const label = `${type}/${dir}/${subtitle ? "subtitle" : "no subtitle"}/${form}`;
          await page.evaluate(async ({ type, dir, subtitle, form, icon }) => {
            const api = (window as unknown as {
              appBarSubtitle: Pick<typeof Material, "createAppBar" | "createIconButton">;
            }).appBarSubtitle;
            document.documentElement.dir = dir;
            const title = (dir === "ltr" ? "A long heading with text continuing past the edge " : "عنوان طويل يستمر بعد حافة شريط التطبيق ").repeat(12).trim();
            document.body.replaceChildren();
            if (form === "factory") {
              const bar = api.createAppBar({ type, title, subtitle, scrollable: false });
              bar.addLeadingElement(api.createIconButton({ ariaLabel: "Back", icon }).element);
              bar.addTrailingElement(api.createIconButton({ ariaLabel: "More", icon }).element);
              document.body.append(bar.element);
            } else {
              const bar = document.createElement("m-app-bar");
              bar.setAttribute("type", type);
              if (form === "element attribute") bar.setAttribute("headline", title);
              else bar.append(document.createTextNode(title));
              bar.setAttribute("subtitle", subtitle);
              bar.setAttribute("no-scroll", "");
              for (const slot of ["leading", "trailing"]) {
                const button = document.createElement("m-icon-button");
                button.slot = slot;
                button.setAttribute("aria-label", slot === "leading" ? "Back" : "More");
                button.setAttribute("icon", icon);
                bar.append(button);
              }
              document.body.append(bar);
            }
            await document.fonts.ready;
          }, { type, dir, subtitle, form, icon });

          const headline = page.locator(".mtrl-top-app-bar__headline");
          const overflows = await headline.evaluate(el => el.scrollWidth > el.clientWidth);
          if (!overflows) {
            failures.push(`${label}: fixture title did not overflow`);
            continue;
          }

          // Compare the paint with same-engine references. Flex can report
          // text-overflow: ellipsis while painting the anonymously wrapped text as a clip.
          const actual = await headline.screenshot({ animations: "disabled" });
          await headline.evaluate(el => { el.style.display = "block"; });
          const ellipsis = await headline.screenshot({ animations: "disabled" });
          await headline.evaluate(el => { el.style.textOverflow = "clip"; });
          const clip = await headline.screenshot({ animations: "disabled" });
          if (ellipsis.equals(clip)) failures.push(`${label}: reference ellipsis and clip are indistinguishable`);
          else if (!actual.equals(ellipsis)) failures.push(`${label}: ${actual.equals(clip) ? "clipped text" : "paint differs from the ellipsis reference"}`);
        }
      }
    }
  }

  console.log(`${browserName}: ${36 - failures.length}/36 headline cases passed`);
  assert.deepEqual(failures, [], failures.join("\n"));
});

test("custom headline content stays in a row and flexible headlines wrap", async ({ page }) => {
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0"></body></html>');
  await page.addStyleTag({ content: compile("main") });
  await page.addScriptTag({ content: script });

  for (const type of ["small", "medium", "large"] as const) {
    for (const dir of ["ltr", "rtl"] as const) {
      for (const form of ["factory", "element"] as const) {
        const reading = await page.evaluate(async ({ type, dir, form, icon }) => {
          const { createAppBar } = (window as unknown as {
            appBarSubtitle: Pick<typeof Material, "createAppBar">;
          }).appBarSubtitle;
          document.documentElement.dir = dir;
          const content = document.createElement("template");
          content.innerHTML = `${icon}<a href="#inbox">Inbox</a><input type="search" aria-label="Search">`;
          const children = [...content.content.children];
          let heading: HTMLElement;
          if (form === "factory") {
            const bar = createAppBar({ type, scrollable: false });
            heading = bar.getHeadlineElement()!;
            heading.append(...children);
            document.body.replaceChildren(bar.element);
          } else {
            const bar = document.createElement("m-app-bar");
            bar.setAttribute("type", type);
            bar.setAttribute("no-scroll", "");
            document.body.replaceChildren(bar);
            bar.append(...children);
            heading = bar.shadowRoot!.querySelector<HTMLElement>(".mtrl-top-app-bar__headline")!;
          }
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
          const boxes = children.map(child => child.getBoundingClientRect());
          const centers = boxes.map(box => box.top + box.height / 2);
          return {
            display: getComputedStyle(heading).display,
            aligned: Math.max(...centers) - Math.min(...centers) < 1,
            ordered: boxes.slice(1).every((box, i) => dir === "ltr"
              ? boxes[i]!.right - box.left < 1
              : box.right - boxes[i]!.left < 1),
          };
        }, { type, dir, form, icon });
        assert.deepEqual(reading, { display: "flex", aligned: true, ordered: true }, `${type}/${dir}/${form}`);
      }
    }
  }

  for (const type of ["medium-flexible", "large-flexible"] as const) {
    const reading = await page.evaluate(type => {
      const { createAppBar } = (window as unknown as {
        appBarSubtitle: Pick<typeof Material, "createAppBar">;
      }).appBarSubtitle;
      document.documentElement.dir = "ltr";
      const bar = createAppBar({ type, title: "More space for a headline ".repeat(20).trim(), scrollable: false });
      document.body.replaceChildren(bar.element);
      const heading = bar.getHeadlineElement()!;
      const style = getComputedStyle(heading);
      return {
        clamp: style.webkitLineClamp,
        lines: Math.round(heading.clientHeight / parseFloat(style.lineHeight)),
      };
    }, type);
    assert.deepEqual(reading, { clamp: "2", lines: 2 }, type);
  }
});
