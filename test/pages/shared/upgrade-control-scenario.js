import { stampDeclaredFocus } from "../../../dist/elements/keep-declarations.js";
import { section, scenario } from "./harness.js";
import { lateUpgrade } from "./late-upgrade.js";

const controls = {
  tabs: {
    definition: "defineTabs",
    styles: ["badge", "progress", "button", "tabs"],
    attributes: 'value="flights"',
    children: (prefix) => `<${prefix}-tab value="flights">Flights</${prefix}-tab><${prefix}-tab value="trips">Trips</${prefix}-tab>`,
  },
  list: {
    definition: "defineList",
    styles: ["list"],
    attributes: 'aria-label="Fruit"',
    children: (prefix) => `<${prefix}-list-item value="apple">Apple</${prefix}-list-item><${prefix}-list-item value="pear">Pear</${prefix}-list-item>`,
  },
  slider: {
    definition: "defineSlider",
    styles: ["slider"],
    attributes: 'aria-label="Volume" range value="25" second-value="75"',
  },
  select: {
    definition: "defineSelect",
    styles: ["text-field", "menu", "select"],
    attributes: 'label="Fruit" value="apple"',
    children: (prefix) => `<${prefix}-select-option value="apple">Apple</${prefix}-select-option>`,
  },
  button: { definition: "defineButton", styles: ["progress", "button"], children: () => "Save" },
  card: { definition: "defineCard", styles: ["card"], attributes: 'clickable headline="Trip details"' },
};

export async function upgradeControlScenario(main, name) {
  const control = controls[name];
  await import(`../../../dist/elements/css/${name}.js`);
  const module = await import(`../../../dist/elements/${name}.js`);
  let trial;
  scenario(section(main, "Edge cases"), {
    title: "Focus before the element is defined",
    lookFor: "Start the countdown, then Tab into the example. Leave focus there until the definition loads.",
    expected: "The same control keeps focus and its keyboard indicator after upgrade.",
    measure: () => trial?.reading() ?? "",
    mount(body) {
      trial = lateUpgrade(body, {
        name,
        define: module[control.definition],
        styles: control.styles,
        attributes: control.attributes ?? "",
        children: control.children ?? (() => ""),
        prepare: (host) => stampDeclaredFocus(host, name),
        focusLabel: (node) => {
          const identity = node.dataset.value ?? node.parentElement?.dataset.id ?? node.getAttribute("aria-label") ??
            (node.textContent.trim() || node.getAttribute("role") || node.localName);
          return `${identity} · ${node.matches(":focus-visible") ? "keyboard indicator visible" : "indicator hidden"}`;
        },
      });
    },
  });
}
