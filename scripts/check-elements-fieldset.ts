import assert from "node:assert/strict";
import type { Page } from "playwright";
import { renderElement } from "../src/ssr/index";

const controls = [
  { tag: "m-button", attributes: { toggle: "" }, children: "Toggle", rebuild: "icon-position", change: "end", model: "selected", selector: "button", keys: ["Space"] },
  { tag: "m-text-field", attributes: { label: "Text" }, children: "", rebuild: "label", change: "Edited", model: "value", selector: "input", keys: ["x"] },
  { tag: "m-checkbox", attributes: {}, children: "Check", rebuild: "required", change: "", model: "checked", selector: "input", keys: ["Space"] },
  { tag: "m-switch", attributes: {}, children: "Switch", rebuild: "required", change: "", model: "checked", selector: "input", keys: ["Space"] },
  { tag: "m-slider", attributes: { value: "30", "aria-label": "Volume" }, children: "", rebuild: "orientation", change: "vertical", model: "value", selector: '[role="slider"]', keys: ["ArrowUp"] },
  {
    tag: "m-select", attributes: { label: "Choice", value: "a" },
    children: '<m-select-option value="a">Alpha</m-select-option><m-select-option value="b">Beta</m-select-option>',
    rebuild: "label", change: "Edited", model: "value", selector: 'input[role="combobox"]', keys: ["End", "Enter"],
  },
];

type Control = (typeof controls)[number];

async function exercise(page: Page, control: Control) {
  const before = await page.evaluate(({ selector, model }) => {
    const host = document.querySelector("fieldset > [data-probe]")!;
    const inner = host.shadowRoot!.querySelector<HTMLElement>(selector)!;
    const disabled = inner.matches(":disabled") || inner.getAttribute("aria-disabled") === "true";
    inner.focus();
    return { host: host.matches(":disabled"), inner: disabled, value: Reflect.get(host, model) };
  }, control);
  // If the disabled select accepted the first action, choose the other option on release.
  const keys = control.tag === "m-select" && before.value === "b" ? ["Home", "Enter"] : control.keys;
  for (const key of keys) await page.keyboard.press(key);
  const value = await page.evaluate(async model => {
    await new Promise(resolve => requestAnimationFrame(resolve));
    return Reflect.get(document.querySelector("fieldset > [data-probe]")!, model);
  }, control.model);
  return { ...before, changed: value !== before.value };
}

/** Exercise the real shadow control, including a rebuild without a new fieldset callback. */
export async function checkDisabledFieldsets(page: Page, check: (name: string) => void): Promise<void> {
  await import("./fixtures/ssr-css");
  const failures: string[] = [];
  for (const control of controls) {
    for (const way of ["html", "detached", "rebuild", "server"]) {
      const label = `${control.tag} fieldset ${way}`;
      const probe = way === "server" ? await page.context().newPage() : page;
      try {
        if (way === "server") {
          const html = renderElement(control.tag, { ...control.attributes, "data-probe": "" }, control.children);
          const url = new URL("/fieldset-probe", page.url()).href;
          await probe.route(url, route => route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><link rel="stylesheet" href="/styles.css"><form><fieldset disabled>${html}</fieldset></form>`,
          }));
          await probe.goto(url);
          await probe.addScriptTag({ url: "/elements.js", type: "module" });
          await probe.waitForFunction(() => customElements.get(document.querySelector("[data-probe]")!.localName));
        } else {
          await probe.evaluate(({ control, way }) => {
            const { tag, attributes, children, rebuild, change } = control;
            const mount = document.getElementById("host")!;
            const attrs = Object.entries(attributes).map(([name, value]) => `${name}="${value}"`).join(" ");
            const markup = `<${tag} data-probe ${attrs}>${children}</${tag}>`;
            if (way === "detached") {
              const form = document.createElement("form");
              const fieldset = form.appendChild(document.createElement("fieldset"));
              fieldset.disabled = true;
              const host = document.createElement(tag);
              host.setAttribute("data-probe", "");
              for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, String(value));
              host.innerHTML = children;
              fieldset.append(host);
              mount.replaceChildren(form);
            } else {
              mount.innerHTML = `<form><fieldset ${way === "html" ? "disabled" : ""}>${markup}</fieldset></form>`;
              if (way === "rebuild") {
                const fieldset = mount.querySelector("fieldset")!;
                const host = fieldset.firstElementChild!;
                fieldset.disabled = true;
                const previous = Reflect.get(host, "component");
                host.setAttribute(rebuild, change);
                if (Reflect.get(host, "component") === previous) throw new Error("No rebuild");
              }
            }
          }, { control, way });
        }
        const off = await exercise(probe, control);
        await probe.locator("fieldset").evaluate(fieldset => { (fieldset as HTMLFieldSetElement).disabled = false; });
        const on = await exercise(probe, control);
        const result = `${label}: disabled host=${off.host} inner=${off.inner} changed=${off.changed}, ` +
          `enabled host=${on.host} inner=${on.inner} changed=${on.changed}`;
        if (off.host && off.inner && !off.changed && !on.host && !on.inner && on.changed) check(result);
        else failures.push(result);
      } catch (error) {
        failures.push(`${label}: ${String(error).replace(/\s+/g, " ")}`);
      } finally {
        if (way === "server") await probe.close();
        else await probe.evaluate(() => document.getElementById("host")!.replaceChildren());
      }
    }
  }
  assert.equal(failures.length, 0, failures.join("\n"));
}
