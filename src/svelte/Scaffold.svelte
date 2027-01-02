<script lang="ts" generics="Name extends string = ScaffoldPane, Layout = unknown">
  import type { Snippet } from "svelte";
  import type { Action } from "svelte/action";
  import "material/elements/css/scaffold";
  import { defineScaffold, scaffoldPageRules, scaffoldSpec, type ScaffoldAdapterSpec, type ScaffoldElement, type ScaffoldLayoutExtra } from "../components/scaffold/element.js";
  import { isLayoutDefinition, serializeLayout, type LayoutDefinition } from "../core/layout/scaffold/layouts.js";
  import type { scaffoldRoot } from "../components/scaffold/server.js";
  import type { ScaffoldPane } from "../core/layout/scaffold/types.js";
  import { camel, getPrefix, isBrowser } from "../elements/adapter.js";
  import { adapter, type Binding, type SvelteProps } from "./runtime.js";

  const runtime = adapter(scaffoldSpec, defineScaffold, true);
  const presetSlots = new Set<string>(scaffoldSpec.slots ?? []);
  const action: Action<HTMLElement, Binding> = (node, initial) => {
    const mounted = runtime.action(node, initial);
    return {
      update(next) {
        const { defaultPane: _, ...props } = next.props;
        mounted?.update?.({ props, get live() { return next.live; }, set: next.set });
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
  const customSlotMap = $derived.by(() => {
    const map = new Map<string, string>();
    const layout = props.layout;
    let panes: readonly { name: string }[] | undefined;
    if (isLayoutDefinition(layout)) {
      panes = layout.panes;
    } else if (typeof layout === "string" && layout.startsWith("{")) {
      try {
        const parsed = JSON.parse(layout) as { panes?: readonly { name?: unknown }[] };
        if (Array.isArray(parsed.panes)) {
          panes = parsed.panes.filter((p): p is { name: string } => typeof p?.name === "string");
        }
      } catch {
        // Invalid JSON is validated by the element.
      }
    }
    if (!panes) return map;
    for (const { name } of panes) {
      for (const slot of [name, `${name}-top`, `${name}-bottom`]) {
        if (presetSlots.has(slot)) continue;
        map.set(slot, slot);
        map.set(camel(slot), slot);
      }
    }
    return map;
  });
  const customSnippets = $derived.by((): Array<[string, Snippet]> => {
    const list: Array<[string, Snippet]> = [];
    for (const [key, value] of Object.entries(props)) {
      if (typeof value === "function" && customSlotMap.has(key)) {
        list.push([customSlotMap.get(key)!, value as Snippet]);
      }
    }
    return list;
  });
  const normalizedProps = $derived.by(() => {
    const next: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
      if (typeof value === "function" && customSlotMap.has(key)) continue;
      next[key] = value;
    }
    for (const symbol of Object.getOwnPropertySymbols(props)) {
      next[symbol as unknown as string] = (props as Record<symbol, unknown>)[symbol];
    }
    if (next.layout !== undefined) {
      next.layout = serializeLayout(next.layout as Parameters<typeof serializeLayout>[0]);
    }
    return next;
  });
  const attributes = $derived(runtime.attributes(normalizedProps, { pane }));
  const shadow = $derived(template(attributes));
  const rules = $derived(scaffoldPageRules(getPrefix(), props.paneBars, props.navigation === "auto"));
  const allSnippets = $derived([...runtime.snippets(normalizedProps), ...customSnippets]);
</script>

<svelte:element
  this={runtime.tag}
  bind:this={node}
  {...attributes}
  use:action={{ props: normalizedProps, get live() { return { pane }; }, set: { pane: next => { pane = next as typeof pane; } } }}
>{#if shadow}{@html shadow}{/if}<svelte:element this={"style"}>{rules}</svelte:element>{@render children?.()}{#each allSnippets as [slot, snippet] (slot)}<span style="display: contents" {...{ slot }}>{@render snippet()}</span>{/each}</svelte:element>
