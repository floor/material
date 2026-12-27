import { afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { adapter } from "../../src/svelte/runtime";
import type { ComponentSpec } from "../../src/elements/adapter";

const flushMicrotasks = () => new Promise<void>((resolve) => queueMicrotask(() => resolve()));

describe("svelte adapter hydration focus", () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevHTMLElement = globalThis.HTMLElement;

  afterEach(async () => {
    await flushMicrotasks();
    Object.defineProperty(globalThis, "window", { value: prevWindow, configurable: true, writable: true });
    Object.defineProperty(globalThis, "document", { value: prevDocument, configurable: true, writable: true });
    Object.defineProperty(globalThis, "HTMLElement", { value: prevHTMLElement, configurable: true, writable: true });
  });

  const setupDom = (html: string) => {
    const dom = new JSDOM(`<!doctype html><body>${html}</body>`);
    Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true, writable: true });
    Object.defineProperty(globalThis, "document", { value: dom.window.document, configurable: true, writable: true });
    Object.defineProperty(globalThis, "HTMLElement", { value: dom.window.HTMLElement, configurable: true, writable: true });
    return dom.window.document;
  };

  const spec: ComponentSpec = { name: "button" };
  const cardSpec: ComponentSpec = { name: "card" };
  const emptyBinding = { props: {}, live: {}, set: {} };

  test("restores focus lost when host is moved before action runs", async () => {
    const doc = setupDom(`<m-button id="btn" tabindex="0">Save</m-button>`);
    const host = doc.getElementById("btn") as HTMLElement;
    host.focus();
    expect(doc.activeElement).toBe(host);

    const runtime = adapter(spec, () => "m-button");
    // Simulate Svelte `<svelte:element>`'s `anchor.before(element)` blurring the host.
    host.blur();
    expect(doc.activeElement).toBe(doc.body);

    const handle = runtime.action(host, emptyBinding);
    expect(doc.activeElement).toBe(host);
    if (handle) handle.destroy?.();
    await flushMicrotasks();
  });

  test("restores focus on a slotted descendant inside the hydrated host", async () => {
    const doc = setupDom(`<m-card id="card"><input id="slotted" /></m-card>`);
    const card = doc.getElementById("card") as HTMLElement;
    const input = doc.getElementById("slotted") as HTMLInputElement;
    input.focus();
    expect(doc.activeElement).toBe(input);

    const runtime = adapter(cardSpec, () => "m-card");
    input.blur();
    expect(doc.activeElement).toBe(doc.body);

    const handle = runtime.action(card, emptyBinding);
    expect(doc.activeElement).toBe(input);
    if (handle) handle.destroy?.();
    await flushMicrotasks();
  });

  test("restores a focused sibling of the same tag before define upgrades it", async () => {
    const doc = setupDom(`<m-button id="b1" tabindex="0">One</m-button><m-button id="b2" tabindex="0">Two</m-button>`);
    const b1 = doc.getElementById("b1") as HTMLElement;
    const b2 = doc.getElementById("b2") as HTMLElement;
    b2.focus();

    let activeAtDefine: Element | null = null;
    const r1 = adapter(spec, () => { activeAtDefine = doc.activeElement; return "m-button"; });
    const r2 = adapter(spec, () => "m-button");
    b2.blur();
    expect(doc.activeElement).toBe(doc.body);

    const h1 = r1.action(b1, emptyBinding);
    const h2 = r2.action(b2, emptyBinding);
    expect(activeAtDefine).toBe(b2);
    expect(doc.activeElement).toBe(b2);
    if (h1) h1.destroy?.();
    if (h2) h2.destroy?.();
    await flushMicrotasks();
  });

  test("the last focused component wins when focus moves after an earlier capture", async () => {
    const doc = setupDom(`<m-button id="a" tabindex="0">One</m-button><m-switch id="b" tabindex="0">Two</m-switch>`);
    const a = doc.getElementById("a") as HTMLElement;
    const b = doc.getElementById("b") as HTMLElement;
    a.focus();
    expect(doc.activeElement).toBe(a);

    const runtimeA = adapter(spec, () => "m-button");
    b.focus();
    expect(doc.activeElement).toBe(b);
    const runtimeB = adapter({ name: "switch" }, () => "m-switch");

    // Both hosts are moved before their actions run: focus was lost from B.
    b.blur();
    expect(doc.activeElement).toBe(doc.body);

    const handleA = runtimeA.action(a, emptyBinding);
    const handleB = runtimeB.action(b, emptyBinding);
    expect(doc.activeElement).toBe(b);
    if (handleA) handleA.destroy?.();
    if (handleB) handleB.destroy?.();
    await flushMicrotasks();
  });

  test("does not restore a connected target that became aria-disabled after capture", async () => {
    const doc = setupDom(`<m-card id="card"><button id="inner" aria-disabled="false">Go</button></m-card>`);
    const card = doc.getElementById("card") as HTMLElement;
    const inner = doc.getElementById("inner") as HTMLButtonElement;
    inner.focus();
    expect(doc.activeElement).toBe(inner);

    const runtime = adapter(cardSpec, () => "m-card");
    inner.setAttribute("aria-disabled", "true");
    inner.blur();
    expect(doc.activeElement).toBe(doc.body);

    const handle = runtime.action(card, emptyBinding);
    expect(doc.activeElement).toBe(doc.body);
    if (handle) handle.destroy?.();
    await flushMicrotasks();
  });

  test("does not give focus to an unfocused page", async () => {
    const doc = setupDom(`<m-button id="btn" tabindex="0">Save</m-button>`);
    const host = doc.getElementById("btn") as HTMLElement;
    expect(doc.activeElement).toBe(doc.body);

    const runtime = adapter(spec, () => "m-button");
    const handle = runtime.action(host, emptyBinding);
    expect(doc.activeElement).toBe(doc.body);
    if (handle) handle.destroy?.();
    await flushMicrotasks();
  });

  test("does not steal focus from an unrelated outside element", async () => {
    const doc = setupDom(`<m-button id="btn" tabindex="0">Save</m-button><input id="outside" />`);
    const host = doc.getElementById("btn") as HTMLElement;
    const outside = doc.getElementById("outside") as HTMLInputElement;
    outside.focus();

    const runtime = adapter(spec, () => "m-button");
    const handle = runtime.action(host, emptyBinding);
    expect(doc.activeElement).toBe(outside);
    if (handle) handle.destroy?.();
    await flushMicrotasks();
  });
});
