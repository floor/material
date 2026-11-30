// test/types/scaffold-events.fixture.ts
//
// The scaffold element's three events carry the factory's payloads to the
// host: `panerequest` the pane asked for, `panechange` the selected pane and
// the visible ones, `sizechange` the scaffold's size. Each adapter's on*
// handler must see them typed, not unknown.
//
// Compiled by `bun run tooling:check` via test/types/tsconfig.json.
import type { ComponentProps as ReactProps } from "react";
import type { Scaffold as ReactScaffold } from "../../src/react/scaffold";
import type { scaffoldSpec, ScaffoldElement } from "../../src/components/scaffold/element";
import type { ScaffoldEvents, ScaffoldPane, ScaffoldPaneRequest, ScaffoldSize } from "../../src/components/scaffold/types";
import type { ElementEvents } from "../../src/elements";
import type { VueEmits } from "../../src/vue/create";
import type { SvelteProps } from "../../src/svelte/runtime";
import type { SolidProps } from "../../src/solid/create";

/** true when A and B are the same type */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const assert = <T extends true>(): T => true as T;

type Spec = typeof scaffoldSpec;

// The element's events are the factory's payloads.
assert<Equals<ElementEvents<Spec>["panerequest"]["detail"], ScaffoldPaneRequest>>();
assert<Equals<ElementEvents<Spec>["panechange"]["detail"], ScaffoldEvents["panechange"]>>();
assert<Equals<ElementEvents<Spec>["sizechange"]["detail"], { size: ScaffoldSize }>>();

// React: the md3.io shape reads the detail off the handler's event.
type ReactScaffoldProps = ReactProps<typeof ReactScaffold>;
assert<Equals<ReactScaffoldProps["onPanerequest"], ((event: CustomEvent<ScaffoldPaneRequest>) => void) | undefined>>();
export const reactReadsThePane = (event: CustomEvent<ScaffoldPaneRequest>): ScaffoldPane => event.detail.pane;
const reactHandler: NonNullable<ReactScaffoldProps["onPanerequest"]> = (event) => {
  const pane: ScaffoldPane = event.detail.pane;
  void pane;
};
void reactHandler;

// Vue: the emit handler's payload.
assert<Equals<VueEmits<Spec>["panerequest"], (event: CustomEvent<ScaffoldPaneRequest>) => true>>();

// Svelte: the on* prop.
assert<Equals<SvelteProps<Spec>["onpanechange"], ((event: CustomEvent<{ pane: ScaffoldPane; visible: ScaffoldPane[] }>) => void) | undefined>>();

// Solid: the Pascal-cased on* prop.
type SolidScaffoldProps = SolidProps<Spec, ScaffoldElement>;
assert<Equals<SolidScaffoldProps["onSizechange"], ((event: CustomEvent<{ size: ScaffoldSize }>) => void) | undefined>>();
