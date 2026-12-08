/** The host's attributes. */
export interface ScaffoldRenderAttributes {
    readonly [name: string]: string | number | boolean | null | undefined;
}
/** `prefix` is the tag prefix, `m` by default — the same option `renderElement` takes. */
export interface ScaffoldRenderOptions {
    readonly prefix?: string;
    readonly trustedChildren?: string;
}
/** The declarative root's inner markup: the host's rule, the stylesheet and the tree, in that order. */
export declare function scaffoldRoot(attributes?: ScaffoldRenderAttributes): string;
/** The declarative root, `<template shadowrootmode="open">` and nothing more: no focus delegation, so a press in the frame's margin focuses nothing. */
export declare function scaffoldTemplate(attributes?: ScaffoldRenderAttributes, options?: ScaffoldRenderOptions): string;
/** The page rule as a `<style>` element: the host's first light child, so a bar in `top` is in the flow at first paint, in the document or in the app's own shadow root. */
export declare function scaffoldPageStyle(prefix?: string, paneBars?: string): string;
/** A whole `<m-scaffold>`, ready to be put in a page: the host with what the app gave, its declarative root, the page rule and the app's children. */
export declare function renderScaffold(attributes?: ScaffoldRenderAttributes, children?: string, options?: ScaffoldRenderOptions): string;
