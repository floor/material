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
  const ids = ["handler-reset", "listener-reset", "one-way"];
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
