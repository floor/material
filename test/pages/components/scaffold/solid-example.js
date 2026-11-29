import { createComponent, createSignal } from "solid-js";
import { Dynamic, render } from "solid-js/web";
import { Scaffold } from "material/solid/scaffold";

const node = (component, props) => createComponent(Dynamic, { component, ...props });

export function mount(frame, record) {
  let scaffold;
  let changeDefault;
  render(() => {
    const [defaultPane, setDefaultPane] = createSignal("list");
    changeDefault = () => setDefaultPane(old => old === "list" ? "detail" : "list");
    return createComponent(Scaffold, {
      layout: "list-detail",
      get defaultPane() { return defaultPane(); },
      ref: element => { scaffold = element; },
      onPanerequest: record,
      onPanechange: record,
      get list() {
        return node("button", { type: "button", onClick: () => scaffold.show("detail"), children: "Open Detail" });
      },
      get detail() {
        return node("button", { type: "button", onClick: () => scaffold.show("list"), children: "Back to List" });
      },
    });
  }, frame);
  return { changeDefault, scaffold };
}
