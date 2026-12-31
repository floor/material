// scripts/check-form-button-browser.ts
import assert from "node:assert/strict";
import type { Page } from "playwright";

/** A configured disabled button must not submit or reset through either click path. */
export async function checkDisabledFormButtons(page: Page, check: (name: string) => void): Promise<void> {
  const failures: string[] = [];
  for (const { name, fieldset } of [
    { name: "button", fieldset: false },
    { name: "icon-button", fieldset: false },
    { name: "button", fieldset: true },
  ]) {
    for (const type of ["submit", "reset"]) {
      const form = page.locator("#disabled-form-button");
      try {
        const state = await page.evaluate(({ name, type, fieldset }) => {
          const { setComponentDefaults } = (window as unknown as {
            mtrl: { setComponentDefaults: (name: string, config: object) => void };
          }).mtrl;
          const form = document.createElement("form");
          form.id = "disabled-form-button";
          form.style.cssText = "position:fixed;top:20px;left:20px;z-index:10000";
          const host = document.createElement(`m-${name}`);
          host.setAttribute("type", type);
          host.setAttribute("aria-label", "Action");
          host.textContent = "Action";
          const input = document.createElement("input");
          input.defaultValue = "initial";
          input.value = "edited";
          if (fieldset) {
            const group = document.createElement("fieldset");
            group.disabled = true;
            group.append(host);
            form.append(group);
          } else {
            form.append(host);
          }
          form.append(input);
          form.addEventListener(type, event => {
            event.preventDefault();
            form.dataset.actions = String(Number(form.dataset.actions ?? 0) + 1);
          });
          if (!fieldset) setComponentDefaults(name, { disabled: true });
          document.body.append(form);
          const button = host.shadowRoot?.querySelector("button");
          const { left, top, width, height } = (button ?? host).getBoundingClientRect();
          const x = left + width / 2;
          const y = top + height / 2;
          const shadowHit = host.shadowRoot?.elementFromPoint(x, y);
          const documentHit = document.elementFromPoint(x, y);
          return {
            x, y, shadow: shadowHit?.localName ?? "none", document: documentHit?.localName ?? "none",
            hitHost: documentHit === host, disabled: button?.disabled,
            property: Reflect.get(host, "disabled"), attribute: host.hasAttribute("disabled"),
            nativeDisabled: host.matches(":disabled"),
          };
        }, { name, type, fieldset });
        await page.mouse.click(state.x, state.y);
        const pointer = Number(await form.getAttribute("data-actions"));
        await form.locator(`m-${name}`).evaluate(host => (host as HTMLElement).click());
        const direct = Number(await form.getAttribute("data-actions")) - pointer;
        const result = `m-${name} ${type} (${fieldset ? "disabled fieldset" : "app default"}): ` +
          `shadow=${state.shadow}, document=${state.document}, hitHost=${state.hitHost}, disabled=${state.disabled}, ` +
          `property=${state.property}, attribute=${state.attribute}, :disabled=${state.nativeDisabled}, pointer=${pointer}, host.click()=${direct}`;
        const disabled = fieldset ? state.nativeDisabled : state.disabled && state.property && !state.attribute;
        if (!state.hitHost || !disabled || pointer || direct) {
          failures.push(result);
          console.log(`  FAIL ${result}`);
        } else check(result);
      } finally {
        await page.evaluate(name => {
          const { setComponentDefaults } = (window as unknown as {
            mtrl: { setComponentDefaults: (name: string, config: object) => void };
          }).mtrl;
          document.getElementById("disabled-form-button")?.remove();
          setComponentDefaults(name, {});
        }, name);
      }
    }
  }
  assert.equal(failures.length, 0, "Disabled form button checks failed");
}

/** Form controls can hide their own form's named methods after association. */
export async function checkFormButtonNames(page: Page, check: (name: string) => void): Promise<void> {
  const rows = await page.evaluate(() => {
    const iframe = document.body.appendChild(document.createElement("iframe"));
    const measurements = [];
    try {
      for (const doc of [document, iframe.contentDocument!]) {
        const foreignForm = doc !== document;
        for (const tag of ["button", "m-button", "m-icon-button", "m-fab", "m-extended-fab"]) {
          for (const type of ["reset", "submit"] as const) {
            for (const attribute of ["name", "id"]) {
              const method = type === "reset" ? "reset" : "requestSubmit";
              const form = doc.createElement("form");
              const input = document.createElement("input");
              input.name = "sample";
              input.defaultValue = "initial";
              input.value = "edited";

              const button = document.createElement(tag);
              button.setAttribute("type", type);
              button.setAttribute(attribute, method);
              button.setAttribute("aria-label", "Action");
              button.textContent = "Action";
              // Keep the form's original prototype while the controls render in this document.
              form.append(input, button);
              document.body.append(form);

              const errors: string[] = [];
              const recordError = (event: ErrorEvent) => {
                errors.push(event.message);
                event.preventDefault();
              };
              window.addEventListener("error", recordError);
              let events = 0;
              let submitted: FormDataEntryValue | null = null;
              form.addEventListener(type, event => {
                events++;
                if (type === "submit") {
                  event.preventDefault();
                  submitted = new FormData(form).get("sample");
                }
              });

              const realmMatches = (form instanceof HTMLFormElement) === !foreignForm;
              const shadowed = (Reflect.get(form, method) as unknown) === button;
              try {
                const activation = tag === "button" ? button : button.shadowRoot?.querySelector("button");
                if (!activation) throw new Error(`Missing inner button for ${tag}`);
                activation.click();
                measurements.push({
                  where: `${tag} ${type} ${attribute}=${method} (${foreignForm ? "iframe form prototype" : "same realm"})`,
                  type, realmMatches, shadowed, events, value: input.value, submitted, errors,
                });
              } finally {
                window.removeEventListener("error", recordError);
                form.remove();
              }
            }
          }
        }
      }
    } finally {
      iframe.remove();
    }
    return measurements;
  });

  const failures = [];
  for (const { where, type, realmMatches, shadowed, ...actual } of rows) {
    const expected = type === "reset"
      ? { events: 1, value: "initial", submitted: null }
      : { events: 1, value: "edited", submitted: "edited" };
    if (!realmMatches || !shadowed || actual.events !== expected.events || actual.value !== expected.value
      || actual.submitted !== expected.submitted || actual.errors.length) {
      failures.push(`${where}: ${JSON.stringify({ realmMatches, shadowed, ...actual })}`);
    } else {
      check(`form button: ${where} performs the form action once`);
    }
  }
  assert.equal(failures.length, 0, `Form button naming collisions: ${failures.length} of ${rows.length} failed\n${failures.join("\n")}`);
}
