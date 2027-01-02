import { camelize, createStaticVNode, defineComponent, h, onMounted, shallowRef, type DefineSetupFnComponent } from "vue";
import "material/elements/css/scaffold";
import { defineScaffold, scaffoldPageRules, scaffoldSpec, type ScaffoldAdapterSpec, type ScaffoldElement, type ScaffoldLayoutExtra } from "../components/scaffold/element";
import { serializeLayout, type LayoutDefinition, type PresetLayoutDefinition } from "../core/layout/scaffold/layouts";
import type { scaffoldRoot } from "../components/scaffold/server";
import type { ScaffoldPane } from "../core/layout/scaffold/types";
import { describe, getPrefix, isBrowser, toAttribute } from "../elements/adapter";
import { createComponent, type Exposed, type VueEmits, type VueProps, type VueSlots } from "./create";

type Spec = typeof scaffoldSpec;
type ScaffoldProps<Name extends string, Layout> = Omit<VueProps<Spec>, "layout"> & { layout?: (string | LayoutDefinition<Name>) & Layout };
type ScaffoldView<Name extends string, Layout> = DefineSetupFnComponent<
  ScaffoldProps<Name, Layout>,
  VueEmits<ScaffoldAdapterSpec<NoInfer<Name>, ScaffoldLayoutExtra<NoInfer<Name>, NoInfer<Layout>>>>,
  VueSlots<Spec>
>;
type ScaffoldViewProps<Name extends string, Layout = unknown> = ScaffoldProps<Name, Layout>
  & Omit<ConstructorParameters<ScaffoldView<Name, Layout>>[0], "layout">;
type ScaffoldInstance<Name extends string, Layout = unknown> = InstanceType<ScaffoldView<Name, Layout>>
  & Exposed<ScaffoldElement<NoInfer<Name>, ScaffoldLayoutExtra<NoInfer<Name>, NoInfer<Layout>>>>;
type ScaffoldComponent = {
  new <Name extends string = ScaffoldPane, Layout = unknown>(props: ScaffoldViewProps<Name, Layout>): ScaffoldInstance<Name, Layout>;
  new (props: ScaffoldViewProps<ScaffoldPane, string | PresetLayoutDefinition<ScaffoldPane>>): ScaffoldInstance<ScaffoldPane, string | PresetLayoutDefinition<ScaffoldPane>>;
};
type Writer = {
  root: typeof scaffoldRoot;
  install(framework: "vue", tag: string): void;
};

const Base = createComponent<Spec, ScaffoldElement>(scaffoldSpec, defineScaffold, "MScaffold", true);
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
      if (props.layout !== undefined) props.layout = serializeLayout(props.layout as Parameters<typeof serializeLayout>[0]);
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
        root = `<template shadowrootmode="open">${writer.root(attributes)}</template>`;
      }
      const rules = scaffoldPageRules(prefix, toAttribute("tokens", props.paneBars ?? props["pane-bars"]), props.navigation === "auto");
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
}) as unknown as ScaffoldComponent;
