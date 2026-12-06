import { camelize, createStaticVNode, defineComponent, h, onMounted, shallowRef } from "vue";
import "material/elements/css/scaffold";
import { defineScaffold, scaffoldPageRules, scaffoldSpec, type ScaffoldElement } from "../components/scaffold/element";
import type { scaffoldRoot } from "../components/scaffold/server";
import { describe, getPrefix, isBrowser, toAttribute } from "../elements/adapter";
import { createComponent, type Exposed, type MComponent } from "./create";

type Spec = typeof scaffoldSpec;
type Writer = {
  root: typeof scaffoldRoot;
  install(framework: "vue", tag: string): void;
};

const Base = createComponent<Spec, ScaffoldElement>(scaffoldSpec, defineScaffold, "MScaffold");
const described = !isBrowser ? describe(scaffoldSpec) : undefined;

export const MScaffold = defineComponent({
  name: "MScaffold",
  inheritAttrs: false,
  setup(_, { attrs, slots, expose }) {
    const instance = shallowRef<Exposed<ScaffoldElement> | null>(null);
    const mounted = shallowRef(false);
    onMounted(() => { mounted.value = true; });
    expose({ get element() { return instance.value?.element ?? null; } });
    return () => {
      const prefix = getPrefix();
      const globals = globalThis as unknown as Record<symbol, unknown>;
      const writer = !isBrowser ? globals[Symbol.for("mtrl.scaffold.ssr")] as Writer | undefined : undefined;
      if (!isBrowser && !writer && (globals[Symbol.for("mtrl.ssr")] as { vue?: unknown } | undefined)?.vue) {
        throw new Error("Import material/components/scaffold/server to render Scaffold.");
      }
      const props: Record<string, unknown> = { ...attrs, ref: instance };
      if (mounted.value) {
        delete props.defaultPane;
        delete props["default-pane"];
      }
      let root: string | undefined;
      if (writer && described) {
        writer.install("vue", `${prefix}-scaffold`);
        const values = Object.fromEntries(Object.entries(props).map(([key, value]) => [camelize(key), value]));
        const attributes: Record<string, string | undefined> = {};
        for (const [key, { type, name, shadowed }] of described.attributes) {
          const value = toAttribute(type, values[key]);
          attributes[name] = value ?? (shadowed ? toAttribute(type,
            values.modelValue !== undefined ? values.modelValue : values[name]) : undefined);
        }
        // A slot declared on a default-slot child is readable here, before it renders.
        const names = new Set<string>();
        for (const vnode of slots.default?.() ?? []) {
          const slot = (vnode.props as { slot?: unknown } | null)?.slot;
          if (typeof slot === "string") names.add(slot);
        }
        root = `<template shadowrootmode="open">${writer.root(attributes, names)}</template>`;
      }
      const rules = scaffoldPageRules(prefix);
      const pageStyle = isBrowser ? h("style", rules) : h("style", { innerHTML: rules });
      return h(Base, props, {
        ...slots,
        default: () => [
          ...(root ? [createStaticVNode(root, 1)] : []),
          pageStyle,
          ...(slots.default?.() ?? []),
        ],
      });
    };
  },
}) as unknown as MComponent<Spec, ScaffoldElement>;
