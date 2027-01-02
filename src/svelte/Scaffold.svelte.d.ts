import type { Component, Snippet } from "svelte";
import type { ScaffoldAdapterSpec, ScaffoldElement, ScaffoldLayoutExtra, scaffoldSpec } from "../components/scaffold/element.js";
import type { LayoutDefinition, PresetLayoutDefinition } from "../core/layout/scaffold/layouts.js";
import type { ScaffoldPane } from "../core/layout/scaffold/types.js";
import type { Bindable, SvelteProps } from "./runtime.js";

type Camel<S extends string> = S extends `${infer Head}-${infer Tail}` ? `${Head}${Capitalize<Camel<Tail>>}` : S;
type CustomSlotSnippets<Name extends string> = string extends Name ? Record<never, never> : {
  [K in Camel<Name | `${Name}-top` | `${Name}-bottom`>]?: Snippet;
};
type ScaffoldProps<Name extends string, Layout> = Omit<
  SvelteProps<ScaffoldAdapterSpec<NoInfer<Name>, ScaffoldLayoutExtra<NoInfer<Name>, NoInfer<Layout>>>>,
  "layout"
> & { layout?: (string | LayoutDefinition<Name>) & Layout };
type ScaffoldExports<Name extends string, Layout> = {
  readonly element: ScaffoldElement<Name, ScaffoldLayoutExtra<Name, Layout>> | null;
};
type ScaffoldTemplateInstance<Name extends string, Layout> = ScaffoldExports<Name, Layout> & {
  $$prop_def: unknown;
  $$events_def: Record<string, never>;
  $$slot_def: Record<string, never>;
  $$bindings?: Bindable<typeof scaffoldSpec>;
  $on(event: string, handler: (...args: never[]) => void): () => void;
};
type ScaffoldView<Name extends string, Layout = unknown> = Component<
  ScaffoldProps<Name, Layout>,
  ScaffoldExports<Name, Layout>,
  Bindable<typeof scaffoldSpec>
>;

declare const Scaffold: {
  <Name extends string = ScaffoldPane, Layout = unknown>(
    internals: Parameters<Component>[0], props: ScaffoldProps<Name, Layout>,
  ): ReturnType<ScaffoldView<NoInfer<Name>, NoInfer<Layout>>>;
  new <Name extends string = ScaffoldPane, Layout = unknown>(
    options: { target: Element | Document | ShadowRoot; props?: ScaffoldProps<Name, Layout> & CustomSlotSnippets<NoInfer<Name>> },
  ): ScaffoldTemplateInstance<NoInfer<Name>, NoInfer<Layout>>;
  new (
    options: { target: Element | Document | ShadowRoot; props?: ScaffoldProps<ScaffoldPane, string | PresetLayoutDefinition<ScaffoldPane>> },
  ): ScaffoldTemplateInstance<ScaffoldPane, string | PresetLayoutDefinition<ScaffoldPane>>;
} & ScaffoldView<ScaffoldPane, string | PresetLayoutDefinition<ScaffoldPane>>;
export default Scaffold;
