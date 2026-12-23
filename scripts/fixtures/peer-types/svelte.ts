import { mount, type ComponentProps, type Snippet } from "svelte";
import { defineLayout, supportingPane, type ScaffoldLayout } from "material/components/scaffold";
import { Button } from "material/svelte";
import Scaffold from "material/svelte/scaffold";

const ok: ComponentProps<typeof Button> = { disabled: false, onchange: (event) => { const value: string = event.detail.value; void value; } };

// @ts-expect-error disabled is a boolean
const bad: ComponentProps<typeof Button> = { disabled: "no", onchange: (event) => { const value: string = event.detail.value; void value; } };

// @ts-expect-error value is a string, not a number: fails if the payload collapsed to any
const payload: ComponentProps<typeof Button> = { onchange: (event) => { const value: number = event.detail.value; void value; } };

const scaffoldPreset: ComponentProps<typeof Scaffold> = { layout: supportingPane, onpanechange: event => {
  event.detail.visible.includes("extra");
} };
const scaffoldString: ComponentProps<typeof Scaffold> = { layout: "list-detail" };
// @ts-expect-error layout takes a preset name or LayoutDefinition, not a number
const scaffoldBad: ComponentProps<typeof Scaffold> = { layout: 123 };

export { ok, bad, payload, scaffoldPreset, scaffoldString, scaffoldBad };

declare const target: HTMLElement;
const presetRef = mount(Scaffold, { target });
if (presetRef.element) {
  const layout: ScaffoldLayout = presetRef.element.layout;
  presetRef.element.layout = layout;
  presetRef.element.show("detail");
}

const inbox = defineLayout({ panes: [{ name: "inbox", width: 248 }, { name: "message", width: "flex" }] });
const InboxScaffold = Scaffold<typeof inbox.home>;
const customRef = mount(InboxScaffold, { target, props: { layout: inbox, onpanechange: event => {
  const pane: "inbox" | "message" = event.detail.pane;
  const visible: ("inbox" | "message")[] = event.detail.visible;
  void [pane, visible];
} } });
customRef.element?.show("message");
// @ts-expect-error a different layout's pane is not available on the ref
customRef.element?.show("detail");

export const extractedCustom: ComponentProps<typeof InboxScaffold> = {
  layout: inbox,
  onpanechange: event => {
    if (event.detail.pane === "inbox") event.preventDefault();
    const visible: ("inbox" | "message")[] = event.detail.visible;
    void visible;
  },
};
const extractedRef = mount(InboxScaffold, { target, props: extractedCustom });
extractedRef.element?.show("message");

const freshListDetail = defineLayout({
  panes: [{ name: "list", width: "fixed" }, { name: "detail", width: "flex" }],
  home: "list",
});
const bareCustom = mount(Scaffold, { target, props: {
  // @ts-expect-error bare Svelte props accept a preset, not a custom definition
  layout: freshListDetail,
} });
bareCustom.element?.layout.toUpperCase();

// svelte2tsx instantiates generic components via the constructor signature
// (__sveltets_2_ensureComponent preserves generics only on ConstructorOfATypedSvelteComponent).
declare const paneSnippet: Snippet;
const templateInstance = new Scaffold({
  target,
  props: {
    layout: inbox,
    inbox: paneSnippet,
    inboxTop: paneSnippet,
    inboxBottom: paneSnippet,
    message: paneSnippet,
    onpanechange: (event) => {
      const pane: "inbox" | "message" = event.detail.pane;
      const visible: ("inbox" | "message")[] = event.detail.visible;
      void [pane, visible];
    },
  },
});
templateInstance.element?.show("message");
// @ts-expect-error a different layout's pane is not available on the template instance
templateInstance.element?.show("detail");

const hyphenated = defineLayout({
  panes: [{ name: "mail-list", width: 248 }, { name: "detail-view", width: "flex" }],
});
const hyphenatedInstance = new Scaffold({
  target,
  props: {
    layout: hyphenated,
    mailList: paneSnippet,
    mailListTop: paneSnippet,
    mailListBottom: paneSnippet,
    detailView: paneSnippet,
  },
});
hyphenatedInstance.element?.show("detail-view");
// @ts-expect-error hyphenated pane names are camelCase snippet props
new Scaffold({ target, props: { layout: hyphenated, "mail-list": paneSnippet } });
