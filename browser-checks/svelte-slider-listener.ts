import type { Page } from "./fixtures";

export async function sliderListenerRow(page: Page) {
  const slider = page.locator("#listener-range");
  await slider.evaluate(host => {
    host.addEventListener("input", () => {
      (window as unknown as { api: { raiseUpper(): void } }).api.raiseUpper();
    }, { once: true });
  });
  await slider.getByRole("slider").first().press("ArrowRight");
  return slider.evaluate(async host => {
    await (window as unknown as { api: { tick(): Promise<void> } }).api.tick();
    const range = host as HTMLElement & { value: number; secondValue: number };
    return [range.value, range.secondValue, document.getElementById("listener-range-value")!.textContent];
  });
}
