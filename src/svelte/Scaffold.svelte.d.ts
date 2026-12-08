import type { Component } from "svelte";
import type { ScaffoldElement, scaffoldSpec } from "../components/scaffold/element.js";
import type { Bindable, SvelteProps } from "./runtime.js";

declare const Scaffold: Component<SvelteProps<typeof scaffoldSpec>, { readonly element: ScaffoldElement | null }, Bindable<typeof scaffoldSpec>>;
export default Scaffold;
