// test/types/scaffold-events.fixture.ts
//
// The scaffold element's three events are fired by the element itself:
// `panerequest` asks with the pane pair, `panechange` reports the selected
// pane and the visible ones, `sizechange` the scaffold's size. Each adapter's
// on* handler must see them typed, not unknown — and `preventDefault` lives
// on the event, never the detail.
//
// Compiled by `bun run tooling:check` via test/types/tsconfig.json.
import type { ComponentProps as ReactProps } from "react";
import type { Scaffold as ReactScaffold } from "../../src/react/scaffold";
import type { scaffoldSpec, ScaffoldElement, ScaffoldPaneChangeEvent } from "../../src/components/scaffold/element";
import type { ScaffoldEvents, ScaffoldLayout, ScaffoldPane, ScaffoldPaneRequest, ScaffoldSize } from "../../src/core/layout/scaffold/types";
import type { ElementEvents } from "../../src/elements";
import type { VueEmits } from "../../src/vue/create";
import type { SvelteProps } from "../../src/svelte/runtime";
import type { SolidProps } from "../../src/solid/create";
import type { ComponentProps as SolidComponentProps } from "solid-js";
import type { Scaffold as SolidScaffold } from "../../src/solid/scaffold";
import { createScaffold, defineLayout, listDetail, supportingPane } from "../../src/components/scaffold";

/** true when A and B are the same type */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const assert = <T extends true>(): T => true as T;

type Spec = typeof scaffoldSpec;
type PaneRequest = Pick<ScaffoldPaneRequest, "pane" | "from">;

// The element's events are the payloads it fires itself.
assert<Equals<ElementEvents<Spec>["panerequest"]["detail"], PaneRequest>>();
assert<Equals<ElementEvents<Spec>["panechange"]["detail"], ScaffoldEvents["panechange"]>>();
assert<Equals<ElementEvents<Spec>["sizechange"]["detail"], { size: ScaffoldSize }>>();

// preventDefault is on the event, not the detail: it must not compile
// anywhere.
declare const elementEvent: ElementEvents<Spec>["panerequest"];
elementEvent.preventDefault();
// @ts-expect-error the detail carries the pane pair only
elementEvent.detail.preventDefault();

// React: the md3.io shape reads the detail off the handler's event.
type ReactScaffoldProps = ReactProps<typeof ReactScaffold>;
assert<Equals<ReactScaffoldProps["onPanerequest"], ((event: CustomEvent<PaneRequest>) => void) | undefined>>();
const reactHandler: NonNullable<ReactScaffoldProps["onPanerequest"]> = (event) => {
  const pane: ScaffoldPane = event.detail.pane;
  void pane;
  // @ts-expect-error the detail carries the pane pair only
  void event.detail.preventDefault;
};
void reactHandler;

// Vue: the emit handler's payload.
assert<Equals<VueEmits<Spec>["panerequest"], (event: CustomEvent<PaneRequest>) => true>>();
const vueHandler: VueEmits<Spec>["panerequest"] = (event) => {
  // @ts-expect-error the detail carries the pane pair only
  void event.detail.preventDefault;
  return true;
};
void vueHandler;

// Svelte: the on* prop.
assert<Equals<SvelteProps<Spec>["onpanerequest"], ((event: CustomEvent<PaneRequest>) => void) | undefined>>();
const svelteHandler: NonNullable<SvelteProps<Spec>["onpanerequest"]> = (event) => {
  // @ts-expect-error the detail carries the pane pair only
  void event.detail.preventDefault;
};
void svelteHandler;

// Solid: the Pascal-cased on* prop.
type SolidScaffoldProps = SolidProps<Spec, ScaffoldElement>;
assert<Equals<SolidScaffoldProps["onPanerequest"], ((event: CustomEvent<PaneRequest>) => void) | undefined>>();
const solidHandler: NonNullable<SolidScaffoldProps["onPanerequest"]> = (event) => {
  // @ts-expect-error the detail carries the pane pair only
  void event.detail.preventDefault;
};
void solidHandler;

const inboxLayout = defineLayout({ panes: [{ name: "inbox", width: 248 }, { name: "message", width: "flex" }] });
declare const presetElement: ScaffoldElement;
const presetLayout: ScaffoldLayout = presetElement.layout;
presetElement.layout = presetLayout;
presetElement.layout = supportingPane;
presetElement.layout.toUpperCase();
// @ts-expect-error a custom definition can change the getter to an object
presetElement.layout = inboxLayout;
presetElement.show("detail");
assert<Equals<typeof presetElement.visible, ScaffoldPane[]>>();
assert<Equals<keyof typeof presetElement.rulers.panes, ScaffoldPane>>();

declare const customElement: ScaffoldElement<typeof inboxLayout.home>;
customElement.layout = inboxLayout;
customElement.show("message");
assert<Equals<typeof customElement.pane, "inbox" | "message">>();
assert<Equals<typeof customElement.visible, ("inbox" | "message")[]>>();
assert<Equals<keyof typeof customElement.rulers.panes, "inbox" | "message">>();
assert<Equals<ScaffoldPaneChangeEvent<typeof inboxLayout.home>["detail"]["visible"], ("inbox" | "message")[]>>();
// @ts-expect-error a preset's pane name is outside this definition
customElement.show("list");

const inbox = createScaffold({ layout: inboxLayout, pane: "inbox", labels: { message: "Message" } });
assert<Equals<ReturnType<typeof inbox.getPane>, "inbox" | "message">>();
assert<Equals<ReturnType<typeof inbox.getVisible>, ("inbox" | "message")[]>>();
assert<Equals<keyof ReturnType<typeof inbox.getRulers>["panes"], "inbox" | "message">>();
inbox.show("message");
inbox.on("panerequest", event => {
  assert<Equals<typeof event.pane, "inbox" | "message">>();
});
// @ts-expect-error a preset's pane name is outside this definition
inbox.setPane("list");
// @ts-expect-error the initial pane cannot widen the definition's names
createScaffold({ layout: inboxLayout, pane: "list" });
// @ts-expect-error neither can an unrelated label key
createScaffold({ layout: inboxLayout, labels: { list: "List" } });
// @ts-expect-error custom layouts have no optional third pane
createScaffold({ layout: inboxLayout, panes: { extra: document.createElement("div") } });

const preset = createScaffold({ layout: defineLayout(supportingPane), panes: { extra: document.createElement("div") } });
assert<Equals<ReturnType<typeof preset.getVisible>, ("main" | "supporting" | "extra")[]>>();

const namedLikePreset = defineLayout({
  panes: [{ name: "list", width: "fixed" }, { name: "detail", width: "flex" }],
});
// @ts-expect-error matching a preset's pane names does not make it a preset definition
presetElement.layout = namedLikePreset;
const customWithStockNames = createScaffold({ layout: namedLikePreset });
assert<Equals<ReturnType<typeof customWithStockNames.getVisible>, ("list" | "detail")[]>>();

// Spreading a preset drops its brand: the spread is a custom definition and
// cannot be assigned to a bare element's layout setter.
const spreadPreset = defineLayout({ ...listDetail, home: "detail" });
// @ts-expect-error the spread lost the preset brand, so it is a custom definition
presetElement.layout = spreadPreset;
presetElement.layout = defineLayout(listDetail);
presetElement.layout = defineLayout(supportingPane);

const freshListDetail = defineLayout({
  panes: [{ name: "list", width: "fixed" }, { name: "detail", width: "flex" }],
  home: "list",
});
const bareReactProps: ReactProps<typeof ReactScaffold> = {
  // @ts-expect-error bare adapter props accept a preset, not a custom definition
  layout: freshListDetail,
  ref: r => { if (r) r.layout.toUpperCase(); },
};
void bareReactProps;
const bareSolidProps: SolidComponentProps<typeof SolidScaffold> = {
  // @ts-expect-error bare adapter props accept a preset, not a custom definition
  layout: freshListDetail,
  ref: el => { if (el) el.layout.toUpperCase(); },
};
void bareSolidProps;
