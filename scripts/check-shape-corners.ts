import assert from "node:assert/strict";
import type { Page } from "playwright";

/**
 * The two corner fixes of the shape audit. Both are stylesheet-only, so a unit
 * test cannot see them. Segmented leading media uses the small corner token,
 * standard leading media is square, and time picker actions are fully round.
 */
export async function checkShapeCorners(page: Page, check: (name: string) => void): Promise<void> {
  const read = await page.evaluate(async () => {
    type Win = Window & { mtrl: { createList: (config: object) => { element: HTMLElement } } };
    const host = document.getElementById("host")!;
    const settled = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const corners = (element: Element): string => {
      const style = getComputedStyle(element);
      return [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].join(" ");
    };
    const token = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

    // Standard leading image and video are square. Segmented keeps the small
    // corner token on both.
    const mediaOf = async (variant: "standard" | "segmented"): Promise<Array<{ type: string; corners: string }>> => {
      const image = document.createElement("img");
      image.src = "/away";
      image.alt = "";
      const video = document.createElement("video");
      const list = (window as unknown as Win).mtrl.createList({
        ariaLabel: "media",
        variant,
        items: [
          { id: "image", headline: "Image", leading: { type: "image", content: image } },
          { id: "video", headline: "Video", leading: { type: "video", content: video } },
        ],
      });
      host.replaceChildren(list.element);
      await settled();
      const root = (list.element.classList.contains("mtrl-list")
        ? list.element
        : (list.element.shadowRoot?.querySelector(".mtrl-list") ?? list.element.querySelector(".mtrl-list"))) as HTMLElement | null;
      if (!root) throw new Error("the list rendered no .mtrl-list root");
      return ["image", "video"].map((type) => {
        const box = root.querySelector(`[class*="list__leading--${type}"]`) as HTMLElement | null;
        if (!box) throw new Error(`the list rendered no leading ${type}`);
        return { type, corners: corners(box) };
      });
    };
    const standard = await mediaOf("standard");
    const segmented = await mediaOf("segmented");

    // Time pickers: the dialog's actions are text buttons. M3's buttons spec
    // gives the round (default) shape Full at every size.
    host.innerHTML = `<m-timepicker value="09:30"></m-timepicker>`;
    const picker = (host.querySelector("m-timepicker") as HTMLElement & {
      component: { picker: { open: () => void; close: () => void; dialogElement: HTMLElement } };
    }).component.picker;
    picker.open();
    await settled();
    const action = (suffix: string) => {
      const button = picker.dialogElement.querySelector(`[class~="mtrl-time-picker__${suffix}"]`) as HTMLElement | null;
      if (!button) throw new Error(`the time picker dialog rendered no ${suffix} button`);
      return { corners: corners(button), fullRadius: Math.min(button.offsetWidth, button.offsetHeight) / 2 };
    };
    const pickerCorners = { cancel: action("cancel"), confirm: action("confirm") };
    picker.close();
    host.replaceChildren();

    return { small: token("--mtrl-sys-shape-corner-small"), standard, segmented, pickerCorners };
  });

  // A corner token is one value; the shorthand on the box is the same value
  // four times, so compare the token expanded to the four corners.
  const four = (value: string): string => Array(4).fill(value).join(" ");
  const failures: string[] = [];
  for (const row of read.standard) {
    if (row.corners !== four("0px")) failures.push(`standard list leading ${row.type}: computed radius ${row.corners}, expected 0px`);
  }
  for (const row of read.segmented) {
    if (row.corners !== four(read.small)) failures.push(`segmented list leading ${row.type}: computed radius ${row.corners}, the small corner token is ${read.small}`);
  }
  if (read.standard.length !== 2 || read.segmented.length !== 2) failures.push("list: expected the image and the video in both variants");
  for (const [name, value] of Object.entries(read.pickerCorners)) {
    const [radius] = value.corners.split(" ");
    // The shared text button uses a 20px radius on its 40px face.
    // Equal radii at least half the shorter side render a full pill.
    if (!radius || value.fullRadius <= 0 || value.corners !== four(radius) || !(Number.parseFloat(radius) >= value.fullRadius)) {
      failures.push(`time picker ${name}: computed radii ${value.corners}, expected equal radii of at least ${value.fullRadius}px`);
    }
  }
  for (const line of failures) console.log(`  FAIL ${line}`);
  assert.deepEqual(failures, []);
  check("list: a standard leading image and video are square; segmented keeps the small corner token");
  check("time picker: the dialog's cancel and confirm have fully round corners");
}
