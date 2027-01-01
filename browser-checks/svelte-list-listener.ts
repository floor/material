import type { Page } from "./fixtures";

export async function listListenerRows(page: Page) {
  const rows = [];
  for (const kind of ["change", "activate", "parent"]) {
    for (const bound of [true, false]) {
      const id = `${bound ? "bound" : "unbound"}-${kind}`;
      const button = page.locator("#" + id).getByRole("button", { name: bound ? "Bound action" : "Unbound action" });
      await page.evaluate(({ id, kind }) => {
        const host = document.getElementById(id)! as HTMLElement & { value: string | null };
        const events: string[] = [];
        const values: (string | null)[] = [];
        for (const name of ["activate", "change"]) host.addEventListener(name, () => events.push(name));
        const target = kind === "parent" ? host.parentElement! : host;
        target.addEventListener(kind === "parent" ? "change" : kind, event => {
          if (event.target !== host) return;
          values.push(host.value);
          host.value = null;
        });
        Object.assign(host, { listenerEvents: events, listenerValues: values });
      }, { id, kind });
      await button.click();
      const result = await page.evaluate(async id => {
        await (window as unknown as { api: { tick(): Promise<void> } }).api.tick();
        const host = document.getElementById(id)! as HTMLElement & {
          value: string | null; listenerEvents: string[]; listenerValues: (string | null)[];
        };
        return {
          events: host.listenerEvents, beforeReset: host.listenerValues, calls: host.listenerValues.length,
          value: host.value, binding: document.getElementById(id + "-value")?.textContent,
        };
      }, id);
      rows.push({ id, bound, ...result, reset: null, active: await button.getAttribute("aria-pressed") === "true" });
    }
  }
  return rows;
}

export async function listBindingOverride(page: Page) {
  const list = page.locator("#bound-change");
  await list.evaluate(host => {
    host.addEventListener("change", () => {
      (window as unknown as { api: { chooseOther(): void } }).api.chooseOther();
    }, { once: true });
  });
  await list.getByRole("button", { name: "Bound action" }).click();
  await page.evaluate(() => (window as unknown as { api: { tick(): Promise<void> } }).api.tick());
  return [
    await list.evaluate(host => (host as HTMLElement & { value: string | null }).value),
    await page.locator("#bound-change-value").textContent(),
    await list.getByRole("button", { name: "Other action" }).getAttribute("aria-pressed"),
  ];
}

export async function listResetThenChoose(page: Page) {
  const ids = ["handler-reset", "listener-reset", "single-direction"];
  const read = async () => Promise.all(ids.map(async id => {
    const list = page.locator("#" + id);
    return [
      await list.evaluate(host => (host as HTMLElement & { value: string | null }).value),
      await page.locator("#" + id + "-value").textContent(),
      await list.getByRole("button").getAttribute("aria-pressed"),
    ];
  }));
  for (const id of ids) {
    const list = page.locator("#" + id);
    if (id !== "handler-reset") {
      await list.evaluate(host => {
        host.addEventListener("activate", () => { (host as HTMLElement & { value: string | null }).value = null; }, { once: true });
      });
    }
    await list.getByRole("button").click();
  }
  await page.evaluate(() => (window as unknown as { api: { tick(): Promise<void> } }).api.tick());
  const reset = await read();
  await page.evaluate(async () => {
    const { api } = window as unknown as { api: { chooseRow(): void; tick(): Promise<void> } };
    api.chooseRow();
    await api.tick();
  });
  return { reset, chosen: await read() };
}

export async function listBatchRows(page: Page) {
  const rows = [];
  for (const kind of ["choose", "flush", "twice"]) {
    const id = "batch-" + kind;
    const list = page.locator("#" + id);
    const result = await list.evaluate(async (node, kind) => {
      const host = node as HTMLElement & { value: string | null };
      const { api } = window as unknown as {
        api: { tick(): Promise<void>; flushSync(): void; chooseBatchRow(value: string): void };
      };
      const events: string[] = [];
      const reset = (event: Event) => { events.push(event.type); host.value = null; };
      if (kind === "flush") host.addEventListener("activate", () => api.flushSync());
      host.addEventListener("activate", reset);
      if (kind === "twice") host.addEventListener("change", reset);
      const [a, b] = host.shadowRoot!.querySelectorAll<HTMLButtonElement>("button[aria-pressed]");
      a!.click();
      if (kind === "twice") {
        // Resetting during activate suppresses the list's own change.
        host.value = "b";
        host.dispatchEvent(new CustomEvent("change", { bubbles: true, detail: { value: "b", values: ["b"] } }));
      }
      const read = () => [host.value, document.getElementById(host.id + "-value")!.textContent,
        a!.getAttribute("aria-pressed"), b!.getAttribute("aria-pressed")];
      await api.tick();
      const afterReset = read();
      if (kind === "choose") {
        api.chooseBatchRow("a");
        await api.tick();
        const first = read();
        api.chooseBatchRow("b");
        await api.tick();
        return { kind, events, afterReset, first, final: read() };
      }
      return { kind, events, afterReset };
    }, kind);
    rows.push(result);
  }
  return rows;
}

export async function listValuesOnly(page: Page) {
  const list = page.locator("#array-selection");
  return list.evaluate(async node => {
    const host = node as HTMLElement & { values: string[] };
    const { api } = window as unknown as { api: { tick(): Promise<void>; chooseRows(values: string[]): void } };
    const buttons = host.shadowRoot!.querySelectorAll<HTMLButtonElement>("button[aria-pressed]");
    host.addEventListener("activate", () => { host.values = []; }, { once: true });
    buttons[0]!.click();
    await api.tick();
    const rows = [];
    for (const value of ["a", "b"]) {
      api.chooseRows([value]);
      await api.tick();
      rows.push([host.values, document.getElementById("array-selection-value")!.textContent,
        ...[...buttons].map(button => button.getAttribute("aria-pressed"))]);
    }
    return rows;
  });
}

export async function listBothBindings(page: Page) {
  return page.locator("#multiple-selection").evaluate(async node => {
    const host = node as HTMLElement & { value: string | null; values: string[] };
    const { api } = window as unknown as {
      api: { tick(): Promise<void>; restoreRows(values: string[]): void; renderAgain(): void; resetOnActivate(): void };
    };
    const buttons = host.shadowRoot!.querySelectorAll<HTMLButtonElement>("button[aria-pressed]");
    const read = () => [
      host.value, host.values, document.getElementById("multiple-value")!.textContent,
      document.getElementById("multiple-values")!.textContent,
      ...[...buttons].map(button => button.getAttribute("aria-pressed")),
    ];
    api.restoreRows(["a", "b"]);
    await api.tick();
    const restored = read();
    api.restoreRows(["a"]);
    await api.tick();
    buttons[1]!.click();
    await api.tick();
    api.renderAgain();
    await api.tick();
    const rendered = read();
    api.resetOnActivate();
    buttons[2]!.click();
    await api.tick();
    return { restored, rendered, reset: read() };
  });
}
