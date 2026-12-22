import type { Component } from "svelte";
import type { ScaffoldAdapterSpec, ScaffoldElement, scaffoldSpec } from "../components/scaffold/element.js";
import type { LayoutDefinition } from "../components/scaffold/layouts.js";
import type { ScaffoldPane } from "../components/scaffold/types.js";
import type { Bindable, SvelteProps } from "./runtime.js";

type ScaffoldProps<Name extends string> = Omit<SvelteProps<ScaffoldAdapterSpec<NoInfer<Name>>>, "layout"> & { layout?: string | LayoutDefinition<Name> };
type ScaffoldView<Name extends string> = Component<ScaffoldProps<Name>, { readonly element: ScaffoldElement<Name> | null }, Bindable<typeof scaffoldSpec>>;

declare const Scaffold: {
  <Name extends string = ScaffoldPane>(internals: Parameters<Component>[0], props: ScaffoldProps<Name>): ReturnType<ScaffoldView<NoInfer<Name>>>;
} & ScaffoldView<ScaffoldPane>;
export default Scaffold;
