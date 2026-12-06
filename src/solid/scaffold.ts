import { createComponent as component, createSignal, mergeProps, onMount, splitProps } from "solid-js";
import { Dynamic, isServer, ssr } from "solid-js/web";
import "material/elements/css/scaffold";
import { defineScaffold, scaffoldPageRules, scaffoldSpec, type ScaffoldElement } from "../components/scaffold/element";
import type { scaffoldRoot } from "../components/scaffold/server";
import { describe, getPrefix, toAttribute } from "../elements/adapter";
import { createComponent, type MComponent } from "./create";

type Spec = typeof scaffoldSpec;
type Writer = {
  root: typeof scaffoldRoot;
  install(framework: "solid", tag: string): void;
};

const Base = createComponent<Spec, ScaffoldElement>(scaffoldSpec, defineScaffold, "Scaffold");
const described = isServer ? describe(scaffoldSpec) : undefined;

export const Scaffold: MComponent<Spec, ScaffoldElement> = input => {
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
      const value = values[key];
      snapshot[key] = value;
      if (attribute.shadowed) snapshot[attribute.name] = values[attribute.name];
      attributes[attribute.name] = toAttribute(attribute.type,
        attribute.shadowed && value === undefined ? snapshot[attribute.name] : value);
    }
    // A slot on a child is readable before it renders: nodes carry the
    // attribute, and a lazy child is resolved once here.
    const names = new Set<string>();
    const visit = (value: unknown): void => {
      if (value === null || value === undefined) return;
      if (typeof value === "function") {
        try { visit((value as () => unknown)()); } catch { /* a lazy child left for the client */ }
        return;
      }
      if (Array.isArray(value)) {
        for (const item of value) visit(item);
        return;
      }
      if (typeof value === "object" && "getAttribute" in (value as object)) {
        const slot = (value as Element).getAttribute("slot");
        if (slot) names.add(slot);
      }
    };
    visit(owned.children);
    root = ssr(`<template shadowrootmode="open">${writer.root(attributes, names)}</template>`);
  }
  const rules = scaffoldPageRules(prefix);
  const pageStyle = component(Dynamic, { component: "style", children: rules });
  const node = component(Base, mergeProps(rest, snapshot, {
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
