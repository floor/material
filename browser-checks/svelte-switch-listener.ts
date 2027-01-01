import type { Page } from "./fixtures";

export async function switchListenerRows(page: Page) {
  const rows = [];
  for (const bound of [true, false]) {
    const id = bound ? "bound-switch" : "unbound-switch";
    const control = page.locator("#" + id).getByRole("switch");
    await page.evaluate(id => {
      const host = document.getElementById(id)! as HTMLElement & { checked: boolean };
      const values: boolean[] = [];
      host.addEventListener("change", () => {
        values.push(host.checked);
        host.checked = false;
      });
      Object.assign(host, { listenerValues: values });
    }, id);
    await control.click();
    const result = await page.evaluate(async id => {
      await (window as unknown as { api: { tick(): Promise<void> } }).api.tick();
      const host = document.getElementById(id)! as HTMLElement & { checked: boolean; listenerValues: boolean[] };
      return {
        beforeReset: host.listenerValues, calls: host.listenerValues.length,
        value: host.checked, binding: document.getElementById(id + "-value")?.textContent,
      };
    }, id);
    rows.push({ id, bound, ...result, reset: false, active: await control.isChecked() });
  }
  return rows;
}
