import type { Page } from "./fixtures";

export async function listListenerRows(page: Page) {
  const rows = [];
  for (const kind of ["change", "activate", "parent"]) {
    for (const bound of [true, false]) {
      const id = `${bound ? "bound" : "unbound"}-${kind}`;
      const button = page.locator("#" + id).getByRole("button");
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
