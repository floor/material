"use client";

import * as React from "react";
import "material/elements/css/scaffold";
import { defineScaffold, scaffoldPageRules, scaffoldSpec, type ScaffoldAdapterSpec, type ScaffoldElement, type ScaffoldLayoutExtra } from "../components/scaffold/element";
import { serializeLayout, type LayoutDefinition, type PresetLayoutDefinition } from "../core/layout/scaffold/layouts";
import type { scaffoldRoot } from "../components/scaffold/server";
import type { ScaffoldPane } from "../core/layout/scaffold/types";
import { describe, getPrefix, isBrowser, serverDefaults, toAttribute } from "../elements/adapter";
import { createComponent, type ComponentProps } from "./create";

type Spec = typeof scaffoldSpec;
type ScaffoldProps<Name extends string, Layout = unknown> = Omit<
  ComponentProps<ScaffoldAdapterSpec<NoInfer<Name>, ScaffoldLayoutExtra<NoInfer<Name>, NoInfer<Layout>>>>,
  "layout" | "pane" | "defaultPane"
> & {
  layout?: (string | LayoutDefinition<Name>) & Layout;
  pane?: NoInfer<Name>;
  defaultPane?: NoInfer<Name>;
};
type ScaffoldRefProps<Name extends string, Layout = unknown> = React.PropsWithoutRef<ScaffoldProps<Name, Layout>>
  & React.RefAttributes<ScaffoldElement<NoInfer<Name>, ScaffoldLayoutExtra<NoInfer<Name>, NoInfer<Layout>>>>;
type Original = React.ForwardRefExoticComponent<ScaffoldRefProps<ScaffoldPane, string | PresetLayoutDefinition<ScaffoldPane>>>;
// Older React types require a JSX element or null, before JSX.ElementType.
type ScaffoldComponent = {
  <Name extends string = ScaffoldPane, Layout = unknown>(props: ScaffoldRefProps<Name, Layout>): ReturnType<Original>;
} & Original;
type Writer = {
  root: typeof scaffoldRoot;
  install(framework: "react", tag: string): void;
};

const Base = createComponent<Spec, ScaffoldElement>(scaffoldSpec, defineScaffold, "Scaffold", true);
const described = !isBrowser ? describe(scaffoldSpec) : undefined;
const useMountEffect = isBrowser ? React.useLayoutEffect : React.useEffect;

export const Scaffold = React.forwardRef<ScaffoldElement, ScaffoldProps<ScaffoldPane>>(
  (input, ref) => {
    const prefix = getPrefix();
    const [mounted, setMounted] = React.useState(false);
    useMountEffect(() => setMounted(true), []);
    const props = { ...input };
    if (props.layout !== undefined) (props as Record<string, unknown>).layout = serializeLayout(props.layout);
    if (mounted) delete props.defaultPane;
    const globals = globalThis as unknown as Record<symbol, unknown>;
    const writer = !isBrowser ? globals[Symbol.for("mtrl.scaffold.ssr")] as Writer | undefined : undefined;
    if (!isBrowser && !writer && (globals[Symbol.for("mtrl.ssr")] as { react?: unknown } | undefined)?.react) {
      throw new Error("Import material/components/scaffold/server to render Scaffold.");
    }
    let template: React.ReactNode = null;
    if (writer && described) {
      writer.install("react", `${prefix}-scaffold`);
      const values = props as Record<string, unknown>;
      const attributes: Record<string, string | undefined> = {};
      for (const [key, attribute] of described.attributes) {
        attributes[attribute.name] = toAttribute(attribute.type, values[key]);
      }
      serverDefaults(described, values, attributes);
      template = React.createElement("template", {
        shadowrootmode: "open",
        dangerouslySetInnerHTML: { __html: writer.root(attributes) },
      });
    }
    const rules = scaffoldPageRules(prefix, props.paneBars, props.navigation === "auto");
    const pageStyle = isBrowser ? React.createElement("style", null, rules)
      : React.createElement("style", { dangerouslySetInnerHTML: { __html: rules } });
    return React.createElement(Base, { ...(props as ComponentProps<Spec>), ref }, template, pageStyle, props.children);
  },
) as ScaffoldComponent;
