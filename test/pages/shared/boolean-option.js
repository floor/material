import { scenario } from "./harness.js";

export function booleanOption(parent, { tag, attribute, property, defaultValue, attributes, feature }) {
  const host = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);

  scenario(parent, {
    title: `Clear ${attribute}`,
    lookFor: "set an explicit value, then clear it and watch the property and component",
    expected: `With the attribute absent, the property is the boolean ${defaultValue}.`,
    mount(body) {
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.textContent = `Set ${attribute} to ${!defaultValue}`;
      toggle.addEventListener("click", () => {
        if (host.hasAttribute(attribute)) {
          host[property] = undefined;
          toggle.textContent = `Set ${attribute} to ${!defaultValue}`;
        } else {
          host[property] = !defaultValue;
          toggle.textContent = `Clear ${attribute}`;
        }
      });
      body.append(toggle, host);
    },
    measure() {
      const value = host[property];
      return `attribute: ${JSON.stringify(host.getAttribute(attribute))} · property: ${value} (${typeof value}) · feature: ${host.shadowRoot?.querySelector(feature) ? "on" : "off"}`;
    },
  });
}
