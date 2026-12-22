<script lang="ts" generics="Name extends string = ScaffoldPane, Layout = unknown">
  import type { Action } from "svelte/action";
  import "material/elements/css/scaffold";
  import { defineScaffold, scaffoldPageRules, scaffoldSpec, type ScaffoldAdapterSpec, type ScaffoldElement, type ScaffoldLayoutExtra } from "../components/scaffold/element.js";
  import { serializeLayout, type LayoutDefinition } from "../components/scaffold/layouts.js";
  import type { scaffoldRoot } from "../components/scaffold/server.js";
  import type { ScaffoldPane } from "../components/scaffold/types.js";
  import { getPrefix, isBrowser } from "../elements/adapter.js";
  import { adapter, type Binding, type SvelteProps } from "./runtime.js";

  const runtime = adapter(scaffoldSpec, defineScaffold, true);
  const action: Action<HTMLElement, Binding> = (node, initial) => {
    const mounted = runtime.action(node, initial);
    return {
      update(next) {
        const { defaultPane: _, ...props } = next.props;
        mounted?.update?.({ ...next, props });
      },
      destroy() { mounted?.destroy?.(); },
    };
  };
  const template = (host: Record<string, unknown>): string => {
    if (isBrowser) return "";
    const globals = globalThis as unknown as Record<symbol, unknown>;
    const writer = globals[Symbol.for("mtrl.scaffold.ssr")] as { root: typeof scaffoldRoot } | undefined;
    if (!writer) {
      if ((globals[Symbol.for("mtrl.ssr")] as { svelte?: unknown } | undefined)?.svelte) {
        throw new Error("Import material/components/scaffold/server to render Scaffold.");
      }
      return "";
    }
    const attributes: Record<string, string | undefined> = {};
    for (const name of Object.keys(scaffoldSpec.attributes)) {
      const value = host[name];
      if (typeof value === "string") attributes[name] = value;
    }
    return `<template shadowrootmode="open">${writer.root(attributes)}</template>`;
  };

  type Extra = ScaffoldLayoutExtra<NoInfer<Name>, NoInfer<Layout>>;
  type ScaffoldProps = Omit<SvelteProps<ScaffoldAdapterSpec<NoInfer<Name>, Extra>>, "layout">
    & { layout?: (string | LayoutDefinition<Name>) & Layout };
  let { pane = $bindable(), children, ...props }: ScaffoldProps = $props();
  let node = $state<ScaffoldElement<Name, Extra> | null>(null);
  export { node as element };
  const normalizedProps = $derived(
    props.layout !== undefined ? { ...props, layout: serializeLayout(props.layout) } : props,
  );
  const attributes = $derived(runtime.attributes(normalizedProps, { pane }));
  const shadow = $derived(template(attributes));
  const rules = $derived(scaffoldPageRules(getPrefix(), props.paneBars));
</script>

<svelte:element
  this={runtime.tag}
  bind:this={node}
  {...attributes}
  use:action={{ props: normalizedProps, live: { pane }, set: { pane: next => { pane = next as typeof pane; } } }}
>{#if shadow}{@html shadow}{/if}<svelte:element this={"style"}>{rules}</svelte:element>{@render children?.()}{#each runtime.snippets(props) as [slot, snippet] (slot)}<span style="display: contents" {...{ slot }}>{@render snippet()}</span>{/each}</svelte:element>
