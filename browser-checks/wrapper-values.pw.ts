// Controlled updates through the published framework wrappers. Each case
// gets a fresh page so a previous definition cannot hide a first-mount bug.
import assert from "node:assert/strict";
import { compile } from "svelte/compiler";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const adapters = ["react", "vue", "solid", "svelte"] as const;
let content: string;
test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: ["scripts/fixtures/wrapper-values.ts"], target: "browser", format: "iife",
    plugins: [{ name: "wrapper-values", setup(build) {
      build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
        contents: compile(await Bun.file(path).text(), { filename: path, generate: "client" }).js.code,
        loader: "js",
      }));
    } }],
  });
  assert.ok(bundle.success, String(bundle.logs));
  content = await bundle.outputs[0]!.text();
});

// #2305. Numeric and text values in both prop orders.
test("scroll field adapters apply the list and value in one render", async ({ context }) => {
  const observations = [];
  for (const adapter of adapters) {
    for (const numeric of [true, false]) {
      const page = await context.newPage();
      await page.setContent("<main></main>");
      await page.addScriptTag({ content });
      const observed = await page.evaluate(async ({ adapter, numeric }) => {
        const events: string[] = [];
        for (const type of ["input", "change"]) document.addEventListener(type, () => events.push(type), true);
        const first = numeric ? { value: 21, values: [16, 17, 18, 19, 20, 21, 22] } : { values: ["°C", "°F"], value: "°F" };
        const next = numeric ? { values: [30, 31, 32], value: 32 } : { value: "cm", values: ["in", "cm"] };
        const { mountField } = window as unknown as {
          mountField: (adapter: string, initial: typeof first) => (props: { value: number | string; values?: (number | string)[] | null }) => void;
        };
        const update = mountField(adapter, first);
        const read = async () => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return document.querySelector<HTMLElement & { value?: string | number }>("m-scroll-field")!.value;
        };
        const initial = await read();
        const field = document.querySelector("m-scroll-field");
        update(next);
        const updated = await read();
        update({ values: ["first", "second"], value: "missing" });
        const fallback = await read();
        update({ values: undefined, value: "second" });
        const absent = await read();
        update({ values: null, value: "first" });
        const ignored = await read();
        update({ values: [], value: "first" });
        const empty = await read();
        return {
          adapter, numeric, initial, updated, fallback, absent, ignored, empty,
          same: field === document.querySelector("m-scroll-field"), events,
        };
      }, { adapter, numeric });
      observations.push(observed);
      await page.close();
    }
  }
  console.table(observations);
  assert.deepEqual(observations, observations.map(({ adapter, numeric }) => ({
    adapter, numeric, initial: numeric ? 21 : "°F", updated: numeric ? 32 : "cm", fallback: "first",
    absent: "second", ignored: "first", empty: undefined, same: true, events: [],
  })));
});

// #2306. Moving the lower end past the old upper end must not leave the
// handles clamped to the old range. Each sequence uses a single mounted host.
test("range slider adapters update both ends together", async ({ context }) => {
  const failures: string[] = [];
  for (const adapter of adapters) {
    for (const dir of ["ltr", "rtl"]) {
      const page = await context.newPage();
      await page.setContent(`<html dir="${dir}"><body><main></main></body></html>`);
      await page.addScriptTag({ content });
      const result = await page.evaluate(async (adapter) => {
        type Props = { range?: boolean; value?: number; secondValue?: number; min?: number; max?: number; step?: number };
        const { mountSlider } = window as unknown as {
          mountSlider: (adapter: string, initial: Props) => (next: Props) => void;
        };
        const events: string[] = [];
        for (const type of ["input", "change"]) document.addEventListener(type, () => events.push(type), true);
        const defaults = { range: true, min: 0, max: 100, step: 1 };
        const update = mountSlider(adapter, { ...defaults, value: 10, secondValue: 20 });
        const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await frame();
        const slider = document.querySelector<HTMLElement & { value: number; secondValue: number | null }>("m-slider")!;
        const errors: string[] = [];
        const check = (name: string, low: number, high: number | null) => {
          if (slider !== document.querySelector("m-slider")) errors.push(name + ": host replaced");
          if (slider.hasAttribute("range") !== (high !== null)) errors.push(name + ": wrong range attribute");
          if (slider.value !== low || slider.secondValue !== high) {
            errors.push(`${name}: got [${slider.value}, ${slider.secondValue}], expected [${low}, ${high}]`);
          }
        };
        const move = async (name: string, props: Props, low = props.value!, high = props.secondValue!) => {
          update({ ...defaults, ...props });
          await frame();
          check(name, low, high);
        };
        check("initial", 10, 20);
        await move("up", { value: 30, secondValue: 40 });
        await move("down", { value: 10, secondValue: 20 });
        await move("reverse prop order", { secondValue: 40, value: 30 });
        await move("overlap", { value: 35, secondValue: 45 });
        await move("equal", { value: 60, secondValue: 60 });
        await move("higher max", { value: 110, secondValue: 130, max: 150 });
        await move("lower min", { value: -30, secondValue: -10, min: -50 });
        await move("narrow", { value: 10, secondValue: 20, min: 10, max: 20, step: 5 });
        await move("remove bounds", { value: 3, secondValue: 42, min: undefined, max: undefined });
        await move("reset", { value: 10, secondValue: 20 });
        await move("lower only", { value: 30 }, 20, 20);
        await move("upper only", { secondValue: 5 }, 20, 20);
        update({ value: 10 });
        await frame();
        check("single", 10, null);
        for (const drop of [false, true]) {
          update({ range: true, value: 30, secondValue: 40 });
          await frame();
          check("single to range", 30, 40);
          await move("reset range", { value: 10, secondValue: 40 });
          update(drop ? { value: 80 } : { range: false, value: 80 });
          await frame();
          check(drop ? "omit range" : "range to single", 80, null);
        }
        if (events.length) errors.push("unexpected events " + events.join(", "));
        return errors;
      }, adapter);
      failures.push(...result.map(error => `${adapter} ${dir} ${error}`));
      await page.close();
    }
  }
  assert.deepEqual(failures, []);
});
