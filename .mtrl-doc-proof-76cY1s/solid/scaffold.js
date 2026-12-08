import { createComponent as component, createSignal, mergeProps, onMount, splitProps } from "solid-js";
import { Dynamic, isServer, ssr } from "solid-js/web";
import "material/elements/css/scaffold";
import { defineScaffold, scaffoldPageRules, scaffoldSpec } from "../components/scaffold/element.js";
import { describe, getPrefix, toAttribute } from "../elements/adapter.js";
import { createComponent } from "./create.js";
const Base = createComponent(scaffoldSpec, defineScaffold, "Scaffold");
const described = isServer ? describe(scaffoldSpec) : undefined;
export const Scaffold = input => {
    const prefix = getPrefix();
    const [mounted, setMounted] = createSignal(false);
    const globals = globalThis;
    const writer = isServer ? globals[Symbol.for("mtrl.scaffold.ssr")] : undefined;
    if (isServer && !writer && globals[Symbol.for("mtrl.ssr")]?.solid) {
        throw new Error("Import material/components/scaffold/server to render Scaffold.");
    }
    const keys = writer && described ? [...described.attributes.keys(), ...described.properties] : [];
    const [owned, , rest] = splitProps(input, ["defaultPane", "children"], keys);
    const snapshot = {};
    let root;
    if (writer && described) {
        writer.install("solid", `${prefix}-scaffold`);
        const values = input;
        const attributes = {};
        for (const [key, attribute] of described.attributes) {
            const value = values[key];
            snapshot[key] = value;
            if (attribute.shadowed)
                snapshot[attribute.name] = values[attribute.name];
            attributes[attribute.name] = toAttribute(attribute.type, attribute.shadowed && value === undefined ? snapshot[attribute.name] : value);
        }
        root = ssr(`<template shadowrootmode="open">${writer.root(attributes)}</template>`);
    }
    const rules = scaffoldPageRules(prefix, input.paneBars);
    const pageStyle = component(Dynamic, { component: "style", children: rules });
    const node = component(Base, mergeProps(rest, snapshot, {
        get defaultPane() {
            return mounted() ? undefined : (writer ? snapshot.defaultPane : owned.defaultPane);
        },
        get children() {
            return [root, pageStyle, owned.children];
        },
    }));
    onMount(() => setMounted(true));
    return node;
};
