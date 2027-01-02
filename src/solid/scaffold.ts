import { createComponent as component, createSignal, mergeProps, onMount, splitProps, type Component } from "solid-js";
import { Dynamic, isServer, ssr } from "solid-js/web";
import "material/elements/css/scaffold";
import { defineScaffold, scaffoldPageRules, scaffoldSpec, type ScaffoldAdapterSpec, type ScaffoldElement, type ScaffoldLayoutExtra } from "../components/scaffold/element";
import { serializeLayout, type LayoutDefinition, type PresetLayoutDefinition } from "../core/layout/scaffold/layouts";
import type { scaffoldRoot } from "../components/scaffold/server";
import type { ScaffoldPane } from "../core/layout/scaffold/types";
import { describe, getPrefix, toAttribute } from "../elements/adapter";
import { createComponent, type SolidProps } from "./create";

type Spec = typeof scaffoldSpec;
type ScaffoldProps<Name extends string, Layout = unknown> = Omit<SolidProps<
  ScaffoldAdapterSpec<NoInfer<Name>, ScaffoldLayoutExtra<NoInfer<Name>, NoInfer<Layout>>>,
  ScaffoldElement<NoInfer<Name>, ScaffoldLayoutExtra<NoInfer<Name>, NoInfer<Layout>>>
>, "layout" | "pane" | "defaultPane"> & {
  layout?: (string | LayoutDefinition<Name>) & Layout;
  pane?: NoInfer<Name>;
  defaultPane?: NoInfer<Name>;
};
type ScaffoldComponent = {
  <Name extends string = ScaffoldPane, Layout = unknown>(props: ScaffoldProps<Name, Layout>): ReturnType<Component>;
} & Component<ScaffoldProps<ScaffoldPane, string | PresetLayoutDefinition<ScaffoldPane>>>;
type Writer = {
  root: typeof scaffoldRoot;
  install(framework: "solid", tag: string): void;
};

const Base = createComponent<Spec, ScaffoldElement>(scaffoldSpec, defineScaffold, "Scaffold", true);
const described = isServer ? describe(scaffoldSpec) : undefined;

export const Scaffold: ScaffoldComponent = <Name extends string = ScaffoldPane, Layout = unknown>(input: ScaffoldProps<Name, Layout>) => {
  const prefix = getPrefix();
  const [mounted, setMounted] = createSignal(false);
  const globals = globalThis as unknown as Record<symbol, unknown>;
  const writer = isServer ? globals[Symbol.for("mtrl.scaffold.ssr")] as Writer | undefined : undefined;
  if (isServer && !writer && (globals[Symbol.for("mtrl.ssr")] as { solid?: unknown } | undefined)?.solid) {
    throw new Error("Import material/components/scaffold/server to render Scaffold.");
  }
  const keys = writer && described ? [...described.attributes.keys(), ...described.properties] : [];
  const [owned, , rest] = splitProps(input as Record<string, unknown>, ["defaultPane", "children"], keys);
  const snapshot: Record<string, unknown> = {};
  let root: ReturnType<typeof ssr> | undefined;
  if (writer && described) {
    writer.install("solid", `${prefix}-scaffold`);
    const values = input as Record<string, unknown>;
    const attributes: Record<string, string | undefined> = {};
    for (const [key, attribute] of described.attributes) {
      const rawValue = values[key];
      const value = key === "layout" && rawValue !== undefined
        ? serializeLayout(rawValue as Parameters<typeof serializeLayout>[0])
        : rawValue;
      snapshot[key] = value;
      if (attribute.shadowed) snapshot[attribute.name] = values[attribute.name];
      attributes[attribute.name] = toAttribute(attribute.type,
        attribute.shadowed && value === undefined ? snapshot[attribute.name] : value);
    }
    root = ssr(`<template shadowrootmode="open">${writer.root(attributes)}</template>`);
  }
  const rules = scaffoldPageRules(prefix, input.paneBars, input.navigation === "auto");
  const pageStyle = component(Dynamic, { component: "style", children: rules });
  const node = component(Base, mergeProps(rest, snapshot, {
    get layout() {
      const value = writer ? snapshot.layout : (input as Record<string, unknown>).layout;
      return value !== undefined ? serializeLayout(value as Parameters<typeof serializeLayout>[0]) : undefined;
    },
    get defaultPane() {
      return mounted() ? undefined : (writer ? snapshot.defaultPane : owned.defaultPane) as string | undefined;
    },
    get children() {
      return [root, pageStyle, owned.children];
    },
  }) as Parameters<typeof Base>[0]);
  onMount(() => setMounted(true));
  return node;
};
