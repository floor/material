import type { Component } from "svelte";
import type { ScaffoldElement, scaffoldSpec } from "../components/scaffold/element.js";
import type { LayoutDefinition } from "../components/scaffold/layouts.js";
import type { Bindable, SvelteProps } from "./runtime.js";

type ScaffoldProps = Omit<SvelteProps<typeof scaffoldSpec>, "layout"> & { layout?: string | LayoutDefinition };

declare const Scaffold: Component<ScaffoldProps, { readonly element: ScaffoldElement | null }, Bindable<typeof scaffoldSpec>>;
export default Scaffold;
