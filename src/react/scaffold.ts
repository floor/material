"use client";

import * as React from "react";
import "material/elements/css/scaffold";
import { defineScaffold, scaffoldPageRules, scaffoldSpec, type ScaffoldElement } from "../components/scaffold/element";
import type { scaffoldRoot } from "../components/scaffold/server";
import { describe, getPrefix, isBrowser, serverDefaults, toAttribute } from "../elements/adapter";
import { createComponent, type ComponentProps, type MComponent } from "./create";

type Spec = typeof scaffoldSpec;
type Writer = {
  root: typeof scaffoldRoot;
  install(framework: "react", tag: string): void;
};

const Base = createComponent<Spec, ScaffoldElement>(scaffoldSpec, defineScaffold, "Scaffold");
const described = !isBrowser ? describe(scaffoldSpec) : undefined;
const useMountEffect = isBrowser ? React.useLayoutEffect : React.useEffect;

export const Scaffold: MComponent<Spec, ScaffoldElement> = React.forwardRef<ScaffoldElement, ComponentProps<Spec>>(
  (input, ref) => {
    const prefix = getPrefix();
    const [mounted, setMounted] = React.useState(false);
    useMountEffect(() => setMounted(true), []);
    const props = { ...input };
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
      for (const [name, value] of serverDefaults(described, key => values[key])) attributes[name] ??= value;
      // A pane-bar slot declared on a child is visible here, before the child
      // renders, so the server root carries the wrapper it will be assigned to.
      const slots = new Set<string>();
      React.Children.forEach(props.children, (child) => {
        if (React.isValidElement(child)) {
          const slot = (child.props as { slot?: unknown }).slot;
          if (typeof slot === "string") slots.add(slot);
        }
      });
      template = React.createElement("template", {
        shadowrootmode: "open",
        dangerouslySetInnerHTML: { __html: writer.root(attributes, slots) },
      });
    }
    const rules = scaffoldPageRules(prefix);
    const pageStyle = isBrowser ? React.createElement("style", null, rules)
      : React.createElement("style", { dangerouslySetInnerHTML: { __html: rules } });
    return React.createElement(Base, { ...props, ref }, template, pageStyle, props.children);
  },
);
