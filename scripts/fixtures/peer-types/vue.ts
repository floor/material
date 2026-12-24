import { h, shallowRef } from "vue";
import { defineLayout, supportingPane, type ScaffoldLayout } from "material/components/scaffold";
import { MButton } from "material/vue";
import { MScaffold } from "material/vue/scaffold";

export const ok = h(MButton, { disabled: false, onChange: (event) => { const value: string = event.detail.value; void value; } });

// @ts-expect-error disabled is a boolean
export const bad = h(MButton, { disabled: "no", onChange: (event) => { const value: string = event.detail.value; void value; } });

// @ts-expect-error value is a string, not a number: fails if the payload collapsed to any
export const payload = h(MButton, { onChange: (event) => { const value: number = event.detail.value; void value; } });

export const scaffoldPreset = h(MScaffold, { layout: supportingPane, onPanechange: event => {
  event.detail.visible.includes("extra");
} });
export const scaffoldString = h(MScaffold, { layout: "list-detail" });
// @ts-expect-error layout takes a preset name or LayoutDefinition, not a number
export const scaffoldBad = h(MScaffold, { layout: 123 });

declare const presetRef: InstanceType<typeof MScaffold>;
if (presetRef.element) {
  const layout: ScaffoldLayout = presetRef.element.layout;
  presetRef.element.layout = layout;
  presetRef.element.show("detail");
}

const inbox = defineLayout({ panes: [{ name: "inbox", width: 248 }, { name: "message", width: "flex" }] });
const InboxScaffold = MScaffold<typeof inbox.home>;
export const custom = h(InboxScaffold, { layout: inbox, onPanechange: event => {
  const pane: "inbox" | "message" = event.detail.pane;
  const visible: ("inbox" | "message")[] = event.detail.visible;
  void [pane, visible];
} });
declare const customRef: InstanceType<typeof InboxScaffold>;
customRef.element?.show("message");
// @ts-expect-error a different layout's pane is not available on the ref
customRef.element?.show("detail");

export const extractedCustom: InstanceType<typeof InboxScaffold>["$props"] = {
  layout: inbox,
  onPanechange: event => {
    if (event.detail.pane === "inbox") event.preventDefault();
    const visible: ("inbox" | "message")[] = event.detail.visible;
    void visible;
  },
};

const freshListDetail = defineLayout({
  panes: [{ name: "list", width: "fixed" }, { name: "detail", width: "flex" }],
  home: "list",
});
const bareRef = shallowRef<InstanceType<typeof MScaffold>>();
// @ts-expect-error bare Vue props accept a preset, not a custom definition
h(MScaffold, { layout: freshListDetail, ref: bareRef });
bareRef.value?.element?.layout.toUpperCase();
