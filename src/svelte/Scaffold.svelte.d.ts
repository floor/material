import type { Component } from "svelte";
import type { ScaffoldAdapterSpec, ScaffoldElement, ScaffoldLayoutExtra, scaffoldSpec } from "../components/scaffold/element.js";
import type { LayoutDefinition, PresetLayoutDefinition } from "../components/scaffold/layouts.js";
import type { ScaffoldPane } from "../components/scaffold/types.js";
import type { Bindable, SvelteProps } from "./runtime.js";

type ScaffoldProps<Name extends string, Layout> = Omit<
  SvelteProps<ScaffoldAdapterSpec<NoInfer<Name>, ScaffoldLayoutExtra<NoInfer<Name>, NoInfer<Layout>>>>,
  "layout"
> & { layout?: (string | LayoutDefinition<Name>) & Layout };
type ScaffoldView<Name extends string, Layout = unknown> = Component<
  ScaffoldProps<Name, Layout>,
  { readonly element: ScaffoldElement<Name, ScaffoldLayoutExtra<Name, Layout>> | null },
  Bindable<typeof scaffoldSpec>
>;

declare const Scaffold: {
  <Name extends string = ScaffoldPane, Layout = unknown>(
    internals: Parameters<Component>[0], props: ScaffoldProps<Name, Layout>,
  ): ReturnType<ScaffoldView<NoInfer<Name>, NoInfer<Layout>>>;
} & ScaffoldView<ScaffoldPane, string | PresetLayoutDefinition<ScaffoldPane>>;
export default Scaffold;
