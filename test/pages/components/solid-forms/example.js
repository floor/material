import { createComponent } from "solid-js";
import { render } from "solid-js/web";
import { Select, SelectOption, Switch, TextField } from "../../../../dist/solid/index.js";
import { initPage, scenario, section } from "../../shared/harness.js";

const page = await initPage({ name: "Solid forms" });
const form = document.createElement("form");
form.id = "preferences";

scenario(section(page, "Interaction"), {
  title: "Named Solid controls in FormData",
  lookFor: "Toggle Notifications, edit Name, or choose a different delivery method.",
  expected: "The readout includes Name and Delivery. Notifications appears while the switch is on. Delivery belongs to the form even though it sits outside it.",
  mount(body) {
    const outside = document.createElement("div");
    body.append(form, outside);
    render(() => [
      createComponent(Switch, { name: "notifications", label: "Notifications", defaultChecked: true }),
      createComponent(TextField, { name: "name", label: "Name", defaultValue: "Ada" }),
    ], form);
    render(() => createComponent(Select, {
      name: "delivery", form: form.id, label: "Delivery", defaultValue: "pickup",
      get children() {
        return [
          createComponent(SelectOption, { value: "pickup", children: "Pickup" }),
          createComponent(SelectOption, { value: "courier", children: "Courier" }),
        ];
      },
    }), outside);
  },
  measure: () => JSON.stringify(Object.fromEntries(new FormData(form))),
});
