// The same controls appear on the component pages and in the pixel check.
export async function mountControlStates(container, kind, surface) {
  const dist = new URL("../../../dist/", import.meta.url);
  const factory = surface === "factory";
  const name = kind === "radios" ? "Radios" : kind === "checkbox" ? "Checkbox" : "Switch";
  const build = factory
    ? (await import(new URL(`components/${kind}/index.js`, dist)))[`create${name}`]
    : null;
  if (!factory) {
    await import(new URL(`elements/css/${kind}.js`, dist));
    (await import(new URL(`elements/${kind}.js`, dist)))[`define${name}`]();
  }
  for (const disabled of [false, true]) {
    const states = kind === "checkbox" ? ["off", "on", "mixed"] : ["off", "on"];
    for (const state of states) {
      const row = document.createElement("div");
      row.dataset.paint = [kind, surface, state, disabled ? "disabled" : "enabled"].join("-");
      const checked = state === "on";
      const indeterminate = state === "mixed";
      const label = `${surface} ${state}${disabled ? " disabled" : ""}`;
      if (factory) {
        const control = kind === "radios"
          ? build({ options: [{ value: "choice", label }], value: checked ? "choice" : null, disabled })
          : build({ label, checked, indeterminate, disabled });
        row.append(control.element);
      } else {
        const host = document.createElement(`m-${kind}`);
        host.toggleAttribute("disabled", disabled);
        if (kind === "radios") {
          const option = document.createElement("m-radio");
          option.setAttribute("value", "choice");
          option.textContent = label;
          if (checked) host.setAttribute("value", "choice");
          host.append(option);
        } else {
          host.setAttribute("label", label);
          host.toggleAttribute("checked", checked);
          if (indeterminate) host.indeterminate = true;
        }
        row.append(host);
      }
      container.append(row);
    }
  }
}
