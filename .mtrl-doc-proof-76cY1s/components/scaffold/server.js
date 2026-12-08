import "../../elements/css/scaffold.js";
import { declaredPaneBars, PANE_BARS } from "./pane-bars.js";
import { getHTMLPolicy } from "../../core/dom/html.js";
import { DEFAULT_PREFIX, styleText } from "../../elements/styles.js";
import { SCAFFOLD_HOST_STYLES, scaffoldPageRules, scaffoldTree } from "./element.js";
import { parsePaneWidth } from "./drag-handle.js";
import { EXTRA_WIDTH, FIXED_PANE_WIDTH, paneWidth, paneWidthRules, paneWidths, TWO_PANE_MIN_WIDTH, warnPaneWidth, WIDTHS_ATTRIBUTE, widthKey } from "./pane-widths.js";
const TAG = "scaffold";
const PREFIX = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const NAME = /^[a-z][a-z0-9_.:-]*$/;
const escapeText = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#13;");
const escapeAttribute = (text) => escapeText(text).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const OPTIONS = new Set(["prefix", "trustedChildren"]);
const childrenOf = (value, what) => {
    if (typeof value !== "string")
        throw new TypeError(`${what} must be an HTML string`);
    return value;
};
const optionsOf = (options) => {
    if (!options || typeof options !== "object" || Array.isArray(options))
        throw new TypeError("Invalid render options");
    let prefix = DEFAULT_PREFIX;
    let trusted = "";
    for (const key of Reflect.ownKeys(options)) {
        if (typeof key !== "string" || !OPTIONS.has(key))
            throw new TypeError(`Invalid render option: ${String(key)}`);
        if (key === "prefix") {
            const value = options.prefix;
            if (value !== undefined)
                prefix = value;
        }
        else {
            const value = options.trustedChildren;
            if (value !== undefined)
                trusted = childrenOf(value, "trustedChildren");
        }
    }
    if (typeof prefix !== "string" || !PREFIX.test(prefix))
        throw new TypeError("Invalid tag prefix");
    return { prefix, trusted };
};
const snapshot = (attributes) => {
    if (!attributes || typeof attributes !== "object" || Array.isArray(attributes))
        throw new TypeError("Attributes must be a record");
    const values = new Map();
    const seen = new Set();
    let warnedWidth = false;
    for (const key of Reflect.ownKeys(attributes)) {
        if (typeof key !== "string")
            throw new TypeError("Attribute names must be strings");
        const name = key.toLowerCase();
        if (!NAME.test(name) || /^on/.test(name) || name === "srcdoc" || seen.has(name))
            throw new TypeError(`Invalid host attribute: ${key}`);
        seen.add(name);
        const value = attributes[key];
        if (value === false || value === null || value === undefined)
            continue;
        if (name === TWO_PANE_MIN_WIDTH || name === FIXED_PANE_WIDTH || name === EXTRA_WIDTH) {
            const width = paneWidth(value);
            if (width !== undefined)
                values.set(name, String(width));
            else if (!warnedWidth) {
                warnedWidth = true;
                warnPaneWidth();
            }
            continue;
        }
        if (!["string", "number", "boolean"].includes(typeof value) || (typeof value === "number" && !Number.isFinite(value))) {
            throw new TypeError(`Invalid value for attribute: ${key}`);
        }
        const text = value === true ? "" : String(value);
        if (text.includes("\0"))
            throw new TypeError(`NUL in attribute: ${key}`);
        values.set(name, text);
    }
    return values;
};
const attributeText = (values) => Array.from(values, ([name, value]) => ` ${name}="${escapeAttribute(value)}"`).join("");
const treeOptions = (values) => {
    const labels = {};
    for (const pane of ["list", "detail", "main", "supporting", "feed", "primary", "secondary", "extra"]) {
        const label = values.get(`${pane}-label`);
        if (label !== undefined)
            labels[pane] = label;
    }
    const layout = values.get("layout");
    const min = values.get(TWO_PANE_MIN_WIDTH);
    const fixed = values.get(FIXED_PANE_WIDTH);
    const widths = layout === "feed" || layout === "single-pane" || (min === undefined && fixed === undefined)
        ? undefined : paneWidths(min, fixed);
    const resizable = values.has("resizable");
    const initialPaneWidth = resizable ? parsePaneWidth(values.get("pane-width")) : undefined;
    return {
        layout,
        pane: values.get("pane"),
        supportingPosition: values.get("supporting-position"),
        labels,
        widths,
        resizable,
        paneWidth: initialPaneWidth,
        handleLabel: values.get("handle-label"),
        margins: values.get("margins"),
        safeAreas: values.has("safe-areas"),
        alignPaneBars: values.has("align-pane-bars"),
        paneBars: declaredPaneBars(values.get(PANE_BARS)),
        extraOpen: values.has("extra-open"),
        extraWidth: paneWidth(values.get(EXTRA_WIDTH)),
        navigation: values.get("navigation"),
    };
};
const throughPolicy = (html) => {
    const policy = getHTMLPolicy();
    if (!policy || html === "")
        return html;
    const result = policy.sanitize(html);
    if (typeof result === "string")
        return result;
    if (result === null || result === undefined)
        throw new TypeError("The HTML policy returned no markup");
    return String(result);
};
const sheetText = () => {
    const text = styleText("scaffold");
    if (text === undefined)
        throw new TypeError("Missing scaffold CSS module: import material/elements/css/scaffold");
    if (text.includes("\0") || /<\/style/i.test(text))
        throw new TypeError("Unsafe raw text in <style>");
    return text;
};
const writeRoot = (values) => {
    const options = treeOptions(values);
    const { widths } = options;
    const navigation = options.navigation === "auto";
    const navMarker = navigation ? " data-scaffold-nav-widths" : "";
    const marker = widths ? ` ${WIDTHS_ATTRIBUTE}="${widthKey(widths)}"${navMarker}` : "";
    const rules = widths ? paneWidthRules(widths, navigation) : "";
    return `<style${marker}>${SCAFFOLD_HOST_STYLES}\n${sheetText()}${rules}</style>${scaffoldTree(options)}`;
};
const writeTemplate = (values) => `<template shadowrootmode="open">${writeRoot(values)}</template>`;
export function scaffoldRoot(attributes = {}) {
    return writeRoot(snapshot(attributes));
}
export function scaffoldTemplate(attributes = {}, options = {}) {
    optionsOf(options);
    return writeTemplate(snapshot(attributes));
}
export function scaffoldPageStyle(prefix = DEFAULT_PREFIX, paneBars) {
    if (typeof prefix !== "string" || !PREFIX.test(prefix))
        throw new TypeError("Invalid tag prefix");
    return `<style>${scaffoldPageRules(prefix, paneBars)}</style>`;
}
export function renderScaffold(attributes = {}, children = "", options = {}) {
    const { prefix, trusted } = optionsOf(options);
    const body = childrenOf(children, "Children");
    const values = snapshot(attributes);
    const light = throughPolicy(body);
    const tag = `${prefix}-${TAG}`;
    return `<${tag}${attributeText(values)}>${writeTemplate(values)}${scaffoldPageStyle(prefix, values.get(PANE_BARS))}${light}${trusted}</${tag}>`;
}
const globals = globalThis;
const installed = new Map();
function installAnswer(framework, tag) {
    const bridge = globals[Symbol.for("mtrl.ssr")];
    const base = bridge?.[framework];
    if (!bridge || !base)
        return;
    let answers = installed.get(framework);
    if (!answers) {
        answers = new WeakMap();
        installed.set(framework, answers);
    }
    let answer = answers.get(base);
    if (!answer) {
        const tags = new Set();
        const render = (name, ...args) => {
            if (!tags.has(name))
                return base(name, ...args);
            if (framework === "vue")
                return "";
            return framework === "solid" ? args[1] : undefined;
        };
        answer = { tags, render };
        answers.set(base, answer);
        answers.set(render, answer);
    }
    answer.tags.add(tag);
    bridge[framework] = answer.render;
}
globals[Symbol.for("mtrl.scaffold.ssr")] = {
    root: scaffoldRoot,
    pageStyle: scaffoldPageStyle,
    install: installAnswer,
};
