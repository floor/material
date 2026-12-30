// Date picker and time picker keyboard handling while an IME composes.
// Chromium drives a real composition through CDP; while composing, Enter,
// Escape, and the arrows must be left to the IME, and the picker's committed
// value, open state, events, draft, and focus must not change. Once the
// composition ends, the next normal key still does its work.
import assert from "node:assert/strict";
import type { DatePickerComponent, DatePickerConfig } from "../src/components/datepicker/types";
import type { TimePickerComponent, TimePickerConfig } from "../src/components/timepicker/types";
import { createSpecHarness } from "./harness";
import { engines, test, type Engine, type Page } from "./fixtures";

type Mtrl = {
  createDatePicker: (config: DatePickerConfig) => DatePickerComponent;
  createTimePicker: (config: TimePickerConfig) => TimePickerComponent;
};
type KeyTrace = { type: string; key?: string; keyCode?: number; isComposing?: boolean; trusted: boolean; target: string };
type Fixture = Window & {
  mtrl: Mtrl;
  __date?: DatePickerComponent;
  __time?: TimePickerComponent;
  __events?: string[];
  __trace?: KeyTrace[];
  __submits?: number;
};
type DateConfig = DatePickerConfig & { variant: "docked" | "modal" | "modal-input" | "fullscreen"; selectionMode?: "single" | "range" };
type DateSnapshot = {
  open: boolean;
  dialogOpen: boolean;
  value: string;
  entries: { endpoint: string | null; value: string }[];
  events: string[];
  active: string | null;
};
type TimeSnapshot = {
  open: boolean;
  value: string;
  hours: string;
  ariaNow: string | null;
  active: string | null;
  events: string[];
};

const waitFrames = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => {
  setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), 25);
}));

async function installTrace(page: Page) {
  await page.evaluate(() => {
    const name = (target: EventTarget | null): string => {
      if (!(target instanceof HTMLElement)) return String(target);
      const entry = target.getAttribute("data-entry");
      if (entry) return `entry:${entry}`;
      if (target.dataset.date) return `day:${target.dataset.date}`;
      if (target.classList.contains("mtrl-datepicker__input")) return "date-input";
      const type = target.getAttribute("data-type");
      if (type) return `time:${type}`;
      return target.localName;
    };
    const w = window as unknown as Fixture;
    w.__trace = [];
    for (const type of ["keydown", "keyup"]) {
      document.addEventListener(type, (event) => {
        const e = event as KeyboardEvent;
        if (!["Enter", "Escape"].includes(e.key) && !e.key.startsWith("Arrow")) return;
        w.__trace!.push({
          type: e.type, key: e.key, keyCode: e.keyCode, isComposing: e.isComposing,
          trusted: e.isTrusted, target: name(e.target),
        });
      }, true);
    }
    document.addEventListener("compositionend", (event) => {
      w.__trace!.push({ type: "compositionend", trusted: event.isTrusted, target: name(event.target) });
    }, true);
  });
}

async function mountDate(page: Page, config: DateConfig, open: boolean, inputMode = false) {
  await page.evaluate(({ config, open, inputMode }) => {
    const w = window as unknown as Fixture;
    w.__date?.destroy();
    w.__time?.destroy();
    const mount = document.querySelector<HTMLElement>("#mount")!;
    mount.replaceChildren();
    w.__events = [];
    w.__trace = [];
    const picker = w.mtrl.createDatePicker(config);
    picker.on("open", () => w.__events!.push("open"));
    picker.on("change", () => w.__events!.push("change"));
    picker.on("close", () => w.__events!.push("close"));
    w.__date = picker;
    mount.append(picker.element);
    if (open) picker.open();
    if (inputMode) {
      const dialog = picker.element.querySelector("dialog")!;
      if (!dialog.querySelector("[data-entry]")) dialog.querySelector<HTMLElement>('[data-action="toggle-mode"]')?.click();
    }
    const focus = inputMode
      ? picker.element.querySelector<HTMLInputElement>('[data-entry="start"]')!
      : picker.input;
    focus.focus();
  }, { config, open, inputMode });
  await waitFrames(page);
}

const readDate = (page: Page): Promise<DateSnapshot> => page.evaluate(() => {
  const w = window as unknown as Fixture;
  const picker = w.__date!;
  const dialog = picker.element.querySelector("dialog")!;
  const root = picker.element.getRootNode() as Document | ShadowRoot;
  const active = root.activeElement as HTMLElement | null;
  const entry = active?.getAttribute("data-entry");
  const activeName = active === picker.input ? "date-input"
    : entry ? `entry:${entry}`
      : active?.dataset.date ? `day:${active.dataset.date}`
        : active?.localName ?? null;
  return {
    open: picker.isOpen(),
    dialogOpen: dialog.hasAttribute("open"),
    value: picker.getFormattedValue(),
    entries: Array.from(dialog.querySelectorAll<HTMLInputElement>("[data-entry]")).map(input => ({
      endpoint: input.getAttribute("data-entry"), value: input.value,
    })),
    events: [...w.__events!],
    active: activeName,
  };
});

async function mountTime(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as Fixture;
    w.__date?.destroy();
    w.__time?.destroy();
    const mount = document.querySelector<HTMLElement>("#mount")!;
    mount.replaceChildren();
    w.__events = [];
    w.__trace = [];
    w.__submits = 0;
    const form = document.createElement("form");
    form.addEventListener("submit", (event) => { event.preventDefault(); w.__submits = (w.__submits ?? 0) + 1; });
    const submit = document.createElement("button"); submit.type = "submit"; submit.tabIndex = -1; submit.textContent = "Submit";
    const host = document.createElement("div");
    form.append(submit, host);
    mount.append(form);
    const picker = w.mtrl.createTimePicker({ type: "input", value: "09:30" } as TimePickerConfig);
    picker.on("input", () => w.__events!.push("input"));
    picker.on("change", () => w.__events!.push("change"));
    picker.on("open", () => w.__events!.push("open"));
    picker.on("close", () => w.__events!.push("close"));
    w.__time = picker;
    host.append(picker.element);
    picker.open();
    picker.dialogElement.querySelector<HTMLInputElement>(".mtrl-time-picker__hours")!.focus();
  });
  await waitFrames(page);
}

const readTime = (page: Page): Promise<TimeSnapshot> => page.evaluate(() => {
  const w = window as unknown as Fixture;
  const picker = w.__time!;
  const hours = picker.dialogElement.querySelector<HTMLInputElement>(".mtrl-time-picker__hours")!;
  const root = picker.element.getRootNode() as Document | ShadowRoot;
  const active = root.activeElement as HTMLElement | null;
  const activeName = active === picker.dialogElement ? "dialog"
    : active?.getAttribute("data-type") ? `time:${active.getAttribute("data-type")}`
      : active?.localName ?? null;
  return {
    open: picker.isOpen(),
    value: picker.getValue(),
    hours: hours.value,
    ariaNow: hours.getAttribute("aria-valuenow"),
    active: activeName,
    events: [...w.__events!],
  };
});

const blockedDateDiff = (before: DateSnapshot, after: DateSnapshot): string[] => {
  const diffs: string[] = [];
  for (const key of ["open", "dialogOpen", "value", "entries", "events", "active"] as const) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      diffs.push(`${key}:${JSON.stringify(before[key])}->${JSON.stringify(after[key])}`);
    }
  }
  return diffs;
};

const blockedTimeDiff = (before: TimeSnapshot, after: TimeSnapshot): string[] => {
  const diffs: string[] = [];
  for (const key of ["open", "value", "hours", "ariaNow", "active", "events"] as const) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      diffs.push(`${key}:${JSON.stringify(before[key])}->${JSON.stringify(after[key])}`);
    }
  }
  return diffs;
};

function traceDiff(trace: readonly KeyTrace[], key: string): string[] {
  const keydown = trace.find(entry => entry.type === "keydown" && entry.key === key);
  if (!keydown) return [`no ${key} keydown delivered`];
  if (!keydown.trusted || !keydown.isComposing) return [`keydown not trusted composing: ${JSON.stringify(keydown)}`];
  return [];
}

engines("chromium");

test("Date picker and time picker leave composing Enter, Escape, and arrows to the IME", async ({ launchBrowser, browserName }) => {
  const engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "datepicker", packageEntry: true, engine }, await launchBrowser());
  const failures: string[] = [];
  let total = 0;
  const run = async (label: string, fn: () => Promise<string[]>) => {
    total += 1;
    const diffs = await fn();
    console.log(`PICKER_IME ${label} ${diffs.length ? `FAIL ${diffs.join(", ")}` : "PASS"}`);
    if (diffs.length) failures.push(`${label}: ${diffs.join(", ")}`);
  };
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await installTrace(page);
    const session = await page.context().newCDPSession(page);
    try {
      const dateCases: { label: string; config: DateConfig; key: string; open: boolean; inputMode: boolean; composed: string }[] = [
        { label: "date docked single Enter", config: { variant: "docked", locale: "en-US", value: "2026-09-15", animate: false }, key: "Enter", open: true, inputMode: false, composed: "09/20/2026" },
        { label: "date docked single Escape", config: { variant: "docked", locale: "en-US", value: "2026-09-15", animate: false }, key: "Escape", open: true, inputMode: false, composed: "09/20/2026" },
        { label: "date docked range Enter", config: { variant: "docked", locale: "en-US", selectionMode: "range", value: ["2026-09-10", "2026-09-15"], animate: false }, key: "Enter", open: true, inputMode: false, composed: "09/20/2026 - 09/25/2026" },
        { label: "date docked range Escape", config: { variant: "docked", locale: "en-US", selectionMode: "range", value: ["2026-09-10", "2026-09-15"], animate: false }, key: "Escape", open: true, inputMode: false, composed: "09/20/2026 - 09/25/2026" },
        { label: "date modal-input single Enter", config: { variant: "modal-input", locale: "en-US", value: "2026-09-15", animate: false }, key: "Enter", open: true, inputMode: true, composed: "09/20/2026" },
        { label: "date modal-input single Escape", config: { variant: "modal-input", locale: "en-US", value: "2026-09-15", animate: false }, key: "Escape", open: true, inputMode: true, composed: "09/20/2026" },
        { label: "date modal-input range Enter", config: { variant: "modal-input", locale: "en-US", selectionMode: "range", value: ["2026-09-10", "2026-09-15"], animate: false }, key: "Enter", open: true, inputMode: true, composed: "09/20/2026 - 09/25/2026" },
        { label: "date modal-input range Escape", config: { variant: "modal-input", locale: "en-US", selectionMode: "range", value: ["2026-09-10", "2026-09-15"], animate: false }, key: "Escape", open: true, inputMode: true, composed: "09/20/2026 - 09/25/2026" },
        { label: "date fullscreen Escape", config: { variant: "fullscreen", locale: "en-US", value: "2026-09-15", animate: false }, key: "Escape", open: true, inputMode: true, composed: "09/20/2026" },
        { label: "date modal Escape", config: { variant: "modal", locale: "en-US", value: "2026-09-15", animate: false }, key: "Escape", open: true, inputMode: true, composed: "09/20/2026" },
        { label: "date docked closed ArrowDown", config: { variant: "docked", locale: "en-US", value: "2026-09-15", animate: false }, key: "ArrowDown", open: false, inputMode: false, composed: "09/20/2026" },
      ];
      for (const item of dateCases) {
        await run(item.label, async () => {
          await mountDate(page, item.config, item.open, item.inputMode);
          await session.send("Input.imeSetComposition", { text: item.composed, selectionStart: item.composed.length, selectionEnd: item.composed.length });
          await page.waitForTimeout(30);
          const before = await readDate(page);
          await page.keyboard.press(item.key);
          await page.waitForTimeout(60);
          const after = await readDate(page);
          const trace = await page.evaluate(() => (window as unknown as Fixture).__trace!.splice(0));
          const diffs = blockedDateDiff(before, after);
          diffs.push(...traceDiff(trace, item.key));
          return diffs;
        });
      }
      await run("date normal docked Enter", async () => {
        await mountDate(page, { variant: "docked", locale: "en-US", value: "2026-09-15", animate: false }, true, false);
        await page.evaluate(() => {
          const picker = (window as unknown as Fixture).__date!;
          picker.input.focus();
          picker.input.value = "09/20/2026";
        });
        await page.keyboard.press("Enter");
        await page.waitForTimeout(80);
        const after = await readDate(page);
        const diffs: string[] = [];
        if (!after.open || !after.dialogOpen) diffs.push("closed the docked picker");
        if (after.value !== "09/20/2026") diffs.push(`value:${JSON.stringify(after.value)}`);
        if (!after.events.includes("change")) diffs.push("did not commit");
        return diffs;
      });
      await run("date normal modal-input Enter", async () => {
        await mountDate(page, { variant: "modal-input", locale: "en-US", value: "2026-09-15", animate: false }, true, true);
        await page.evaluate(() => {
          const picker = (window as unknown as Fixture).__date!;
          const field = picker.element.querySelector<HTMLInputElement>('[data-entry="start"]')!;
          field.focus();
          field.value = "09/20/2026";
        });
        await page.keyboard.press("Enter");
        await page.waitForTimeout(80);
        const after = await readDate(page);
        const diffs: string[] = [];
        if (after.open || after.dialogOpen) diffs.push("did not close the modal picker");
        if (after.value !== "09/20/2026") diffs.push(`value:${JSON.stringify(after.value)}`);
        if (!after.events.includes("change") || !after.events.includes("close")) diffs.push("did not commit and close");
        return diffs;
      });

      const timeCases = [
        { label: "time ArrowUp", key: "ArrowUp" },
        { label: "time ArrowDown", key: "ArrowDown" },
        { label: "time Enter", key: "Enter" },
        { label: "time Escape", key: "Escape" },
        { label: "time ArrowRight", key: "ArrowRight" },
      ];
      for (const item of timeCases) {
        await run(item.label, async () => {
          await mountTime(page);
          await session.send("Input.imeSetComposition", { text: "12", selectionStart: 2, selectionEnd: 2 });
          await page.waitForTimeout(30);
          const before = await readTime(page);
          if (item.key === "Enter") {
            // Real composition order: composing keydown, compositionend, plain keyup.
            await page.keyboard.down("Enter");
            await page.waitForTimeout(20);
            await session.send("Input.insertText", { text: "12" });
            await page.waitForTimeout(20);
            await page.keyboard.up("Enter");
          } else {
            await page.keyboard.press(item.key);
          }
          await page.waitForTimeout(60);
          const after = await readTime(page);
          const trace = await page.evaluate(() => (window as unknown as Fixture).__trace!.splice(0));
          const diffs = blockedTimeDiff(before, after);
          if (item.key === "Enter") {
            const select = trace.filter(entry =>
              (entry.type === "keydown" || entry.type === "keyup") && entry.key === "Enter"
              || entry.type === "compositionend");
            const order = select.map(entry => entry.type === "compositionend"
              ? `compositionend:${entry.target}`
              : `${entry.type}:${entry.isComposing ? "composing" : "plain"}:${entry.trusted ? "trusted" : "untrusted"}:${entry.target}`);
            if (JSON.stringify(order) !== JSON.stringify([
              "keydown:composing:trusted:time:hour",
              "compositionend:time:hour",
              "keyup:plain:trusted:time:hour",
            ])) diffs.push(`event order:${JSON.stringify(order)}`);
            const submits = await page.evaluate(() => (window as unknown as Fixture).__submits ?? 0);
            if (submits !== 0) diffs.push(`form submits after composing Enter:${submits}`);
            await page.keyboard.press("Enter");
            await page.waitForTimeout(60);
            const afterNormal = await readTime(page);
            if (afterNormal.active !== "time:minute") diffs.push(`next normal Enter focus:${afterNormal.active}`);
            const submitsAfter = await page.evaluate(() => (window as unknown as Fixture).__submits ?? 0);
            if (submitsAfter !== 0) diffs.push(`form submits after normal Enter:${submitsAfter}`);
          } else {
            diffs.push(...traceDiff(trace, item.key));
          }
          return diffs;
        });
      }
      await run("time normal ArrowUp", async () => {
        await mountTime(page);
        await page.keyboard.press("ArrowUp");
        await page.waitForTimeout(60);
        const after = await readTime(page);
        const diffs: string[] = [];
        if (after.hours === "09" || after.hours !== "10") diffs.push(`hours:${after.hours}`);
        if (after.ariaNow !== "10") diffs.push(`ariaNow:${after.ariaNow}`);
        if (!after.events.includes("input")) diffs.push("did not emit input");
        return diffs;
      });
      await run("time normal Enter", async () => {
        await mountTime(page);
        await page.keyboard.press("Enter");
        await page.waitForTimeout(60);
        const after = await readTime(page);
        return after.active === "time:minute" ? [] : [`active:${after.active}`];
      });
    } finally {
      await session.detach();
    }
  } finally {
    await harness.close();
  }
  console.log(`PICKER_IME_TOTAL total=${total} pass=${total - failures.length} fail=${failures.length}`);
  const submits = await harness.page.evaluate(() => (window as unknown as Fixture).__submits ?? 0);
  console.log(`PICKER_IME_SUBMITS ${submits}`);
  assert.equal(submits, 0, "Enter in the picker form must not submit the form");
  assert.equal(failures.length, 0, failures.join("\n"));
});
