/**
 * The button's icon through its public API, in a browser: one owner for the
 * icon element, whichever call changes it. `button.setIcon("")` removes the
 * icon and the getters agree with the DOM; `button.icon.setIcon("")` does the
 * same; an icon set again after a removal is built with the configured size
 * and position classes, at the configured position. Two cases where the page
 * changed the button first: an icon element the page removed is restored by
 * the next `setIcon`, and a text node that holds a nested label with a
 * sibling takes an icon without throwing.
 */
import assert from "node:assert/strict";
import type { Page } from "playwright";
import type createButton from "../src/components/button";

type ButtonWindow = Window & { core: { createButton: typeof createButton } };

export async function checkButtonIcon(page: Page): Promise<void> {
  const result = await page.evaluate(() => {
    const { core } = window as unknown as ButtonWindow;
    const A = "<svg id='a' viewBox='0 0 24 24'><path d='M4 4h16v16H4z'/></svg>";
    const B = "<svg id='b' viewBox='0 0 24 24'><path d='M2 2h20v20H2z'/></svg>";
    const host = document.createElement("div");
    document.body.append(host);
    const icons = (element: HTMLElement): HTMLElement[] => [...element.querySelectorAll<HTMLElement>(".mtrl-button__icon")];
    const look = (button: ReturnType<typeof createButton>) => {
      const found = icons(button.element);
      const element = button.icon.getElement();
      return {
        count: found.length,
        has: button.hasIcon(),
        modifier: button.element.classList.contains("mtrl-button--icon"),
        getter: element === null ? "null" : found.includes(element) ? "in the button" : "detached",
        html: button.icon.getIcon().includes("id=\"b\"") || button.icon.getIcon().includes("id='b'") ? "b" : button.icon.getIcon() ? "a" : "",
        classes: found[0]?.className ?? "",
        first: button.element.firstElementChild === found[0],
        // After the text: the ripple's container, not the icon, is the button's last child.
        afterText: !!found[0] && !!(button.element.querySelector(".mtrl-button__text")!.compareDocumentPosition(found[0]) & Node.DOCUMENT_POSITION_FOLLOWING),
      };
    };
    const make = (config: Parameters<typeof createButton>[0]) => {
      const button = core.createButton(config);
      host.append(button.element);
      return button;
    };
    const out: Record<string, unknown> = {};

    // Removal through each call, then the icon set again.
    for (const [name, remove, add] of [
      ["button.setIcon", (b: ReturnType<typeof createButton>) => b.setIcon(""), (b: ReturnType<typeof createButton>) => b.setIcon(B)],
      ["button.icon.setIcon", (b: ReturnType<typeof createButton>) => b.icon.setIcon(""), (b: ReturnType<typeof createButton>) => b.icon.setIcon(B)],
    ] as const) {
      const button = make({ text: "Save", icon: A, iconSize: "lg", iconPosition: "end" } as Parameters<typeof createButton>[0]);
      const created = look(button);
      remove(button);
      const removed = look(button);
      add(button);
      out[name] = { created, removed, added: look(button) };
    }

    // The page removes the icon element; setIcon restores an icon.
    const taken = make({ text: "Save", icon: A });
    taken.icon.getElement()!.remove();
    taken.setIcon(B);
    out.restored = look(taken);

    // A text node holding a nested label with a sibling.
    const text = document.createElement("span");
    text.innerHTML = "<span class='mtrl-button__label'>Label</span><em>more</em>";
    const nested = make({ text });
    let thrown = "";
    try {
      nested.setIcon(A);
    } catch (error) {
      thrown = String(error);
    }
    out.nested = { thrown, ...look(nested) };
    host.remove();
    return out;
  });

  const end = "mtrl-icon mtrl-button__icon mtrl-button__icon--end mtrl-icon--lg";
  for (const name of ["button.setIcon", "button.icon.setIcon"]) {
    const { created, removed, added } = result[name] as Record<string, Record<string, unknown>>;
    assert.deepEqual(
      { count: created.count, classes: created.classes, afterText: created.afterText },
      { count: 1, classes: end, afterText: true },
      `${name}: the configured icon is not after the text with its size and position classes`,
    );
    assert.deepEqual(
      { count: removed.count, has: removed.has, modifier: removed.modifier, getter: removed.getter, html: removed.html },
      { count: 0, has: false, modifier: false, getter: "null", html: "" },
      `${name}(""): the icon is not removed, or the getters disagree with the DOM`,
    );
    assert.deepEqual(
      { count: added.count, has: added.has, modifier: added.modifier, getter: added.getter, html: added.html, classes: added.classes, afterText: added.afterText },
      { count: 1, has: true, modifier: true, getter: "in the button", html: "b", classes: end, afterText: true },
      `${name}: an icon set after a removal is not built as configured`,
    );
  }
  const restored = result.restored as Record<string, unknown>;
  assert.deepEqual(
    { count: restored.count, has: restored.has, modifier: restored.modifier, getter: restored.getter, html: restored.html },
    { count: 1, has: true, modifier: true, getter: "in the button", html: "b" },
    "setIcon did not restore an icon whose element the page had removed",
  );
  const nested = result.nested as Record<string, unknown>;
  assert.deepEqual(
    { thrown: nested.thrown, count: nested.count, modifier: nested.modifier, first: nested.first },
    { thrown: "", count: 1, modifier: true, first: true },
    "setIcon threw, or misplaced the icon, on a text node holding a nested label and a sibling",
  );
}
