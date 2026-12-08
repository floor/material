// test/pages/shared/late-upgrade.js — an element that is server markup until the page defines it.
//
// The server renderer needs a server DOM, so the page makes the same markup
// itself: the element builds its tree once under another tag, and that tree
// goes into a declarative shadow root with the stylesheets linked (the
// renderer's link mode), under a tag nothing defines yet. Start counts down
// and then defines it, so the person's hands are free to put focus where they
// want it first.
import { SHADOW_BASE_STYLES } from "../../../dist/elements/index.js";

const CSS = new URL("../../../dist/elements/css/", import.meta.url).href;

/**
 * @param {HTMLElement} body The scenario's body.
 * @param {object} spec
 * @param {string} spec.name The element's name after the prefix ("navigation-bar").
 * @param {(options: {prefix: string}) => string} spec.define Its define function.
 * @param {string[]} spec.styles Its stylesheets, as its spec lists them.
 * @param {string} spec.attributes The host's attributes, as markup.
 * @param {(prefix: string) => string} spec.children Its light children for a tag prefix.
 * @param {(host: HTMLElement) => void} [spec.prepare] Annotates the example server tree before copying it.
 * @param {(node: Element) => string} [spec.focusLabel] Describes the focused control.
 * @param {string} [spec.scroller] A selector in the shadow root whose scroll offset is read.
 * @returns {{reading: () => string}}
 */
export function lateUpgrade(body, spec) {
  let status = "server markup";
  const start = document.createElement("button");
  start.type = "button";
  start.textContent = "Start: define the element in 4 s";
  const holder = document.createElement("div");
  body.append(start, holder);

  // The element's own tree, built once under the "made" prefix and read back.
  spec.define({ prefix: "made" });
  const made = document.createElement("div");
  made.hidden = true;
  made.innerHTML = `<made-${spec.name} ${spec.attributes}>${spec.children("made")}</made-${spec.name}>`;
  document.body.append(made);
  spec.prepare?.(made.firstElementChild);
  const tree = made.firstElementChild.shadowRoot.innerHTML;
  made.remove();

  const links = [`hosts/${spec.name}`, ...SHADOW_BASE_STYLES, ...spec.styles]
    .map((name) => `<link rel="stylesheet" href="${CSS}${name}.css">`).join("");
  const markup = `<late-${spec.name} ${spec.attributes} data-mtrl-ssr=""><template shadowrootmode="open" shadowrootdelegatesfocus="">` +
    `${links}${tree}</template>${spec.children("late")}</late-${spec.name}>`;
  if (typeof holder.setHTMLUnsafe === "function") holder.setHTMLUnsafe(markup);
  const host = holder.firstElementChild;
  if (!host?.shadowRoot) status = "this browser cannot parse a declarative shadow root from script";

  start.addEventListener("click", () => {
    if (status !== "server markup") return;
    let left = 4;
    status = `defining in ${left} s`;
    const timer = setInterval(() => {
      left -= 1;
      status = `defining in ${left} s`;
      if (left > 0) return;
      clearInterval(timer);
      spec.define({ prefix: "late" });
      status = "defined (reload the page to run it again)";
    }, 1000);
  });

  return {
    reading: () => {
      const root = host?.shadowRoot;
      const focused = root?.activeElement;
      const scroller = spec.scroller ? root?.querySelector(spec.scroller) : null;
      const focus = focused ? (spec.focusLabel?.(focused) ?? focused.dataset.id) : null;
      return `${status} · focus on ${focus ?? "nothing in it"}` +
        (scroller ? ` · scrolled ${Math.round(scroller.scrollTop)} px` : "");
    },
  };
}
