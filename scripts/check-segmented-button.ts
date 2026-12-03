// The segmented button's opt-in entry, as a page imports it from the package
// (run after a build): `material/components/segmented-button/element` with the
// element CSS modules its spec names, in Chromium.
//
//   - the entry defines its two tags and no other, and the default element
//     registry does not carry it;
//   - the declared segments upgrade to buttons in the shadow root, under the
//     public part names (segmented-button; button and segment on each segment;
//     checkmark; text), with the
//     element sheet applied (40px tall, a 1px outline drawn inside each segment, full outer and square inner corners);
//   - the host's `value` attribute picks the selection over `selected`; the
//     `value` property and `change` carry a string in single mode and an
//     array in multi mode; a press changes the selection and the host's value;
//   - `disabled` on the host disables every segment, and on a segment that
//     segment only;
//   - scripts/check-segmented-button-loadings.ts: the opt-in sheet beside the
//     all-in-one sheet and beside base gives every matrix row the same value.
//
//   bun run scripts/check-segmented-button.ts
import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(import.meta.dir, "..");
const dir = join(root, "analysis/segmented-button-check");
await rm(dir, { recursive: true, force: true });
await mkdir(dir, { recursive: true });

const registry = await Bun.file(join(root, "dist/elements/index.js")).text();
assert(!/segmented-button|defineSegmentedButton/.test(registry), "the default element registry does not carry the opt-in element");

await Bun.write(join(dir, "client.ts"), `
  import "material/elements/css/ripple";
  import "material/elements/css/segmented-button";
  import { defineSegmentedButton } from "material/components/segmented-button/element";
  const before = new Set(["m-segmented-button", "m-segment", "m-button", "m-button-group"].filter((tag) => customElements.get(tag)));
  defineSegmentedButton();
  window.defined = ["m-segmented-button", "m-segment", "m-button", "m-button-group"].filter((tag) => !before.has(tag) && customElements.get(tag));
`);
const built = await Bun.build({ entrypoints: [join(dir, "client.ts")], target: "browser", format: "esm" });
assert(built.success, built.logs.map((log) => log.message).join("\n"));
const client = await built.outputs[0]!.text();

const markup = `
  <m-segmented-button id="single" value="day">
    <m-segment value="day">Day</m-segment><m-segment value="week" selected>Week</m-segment><m-segment value="month">Month</m-segment>
  </m-segmented-button>
  <m-segmented-button id="multi" mode="multi" value="s,m">
    <m-segment value="s">S</m-segment><m-segment value="m">M</m-segment><m-segment value="l" disabled>L</m-segment>
  </m-segmented-button>`;
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    // The base styles carry the theme's colour roles the element sheet reads.
    if (new URL(request.url).pathname === "/base.css") return new Response(Bun.file(join(root, "dist/styles/base.css")));
    if (new URL(request.url).pathname === "/client.js") return new Response(client, { headers: { "Content-Type": "text/javascript" } });
    return new Response(`<!doctype html><html><head><link rel="stylesheet" href="/base.css"></head><body>${markup}<script type="module" src="/client.js"></script></body></html>`,
      { headers: { "Content-Type": "text/html" } });
  },
});

const failures: string[] = [];
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on("pageerror", (error) => failures.push(`page error: ${error.message}`));
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => (window as unknown as { defined?: string[] }).defined !== undefined);
  const check = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
      console.log(`ok   ${name}`);
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      console.log(`FAIL ${name}`);
    }
  };
  type Probe = HTMLElement & { value: unknown };
  const pressed = (id: string) => page.evaluate((id) => [...document.getElementById(id)!.shadowRoot!.querySelectorAll("button")]
    .map((button) => button.getAttribute("aria-pressed")), id);

  await check("the entry defines its own two tags only", async () => {
    assert.deepEqual(await page.evaluate(() => (window as unknown as { defined: string[] }).defined), ["m-segmented-button", "m-segment"]);
  });
  await check("segments upgrade with the element sheet applied", async () => {
    const box = await page.evaluate(() => {
      const host = document.getElementById("single")!;
      const buttons = [...host.shadowRoot!.querySelectorAll("button")];
      const group = buttons[0]!.parentElement!;
      return {
        labels: buttons.map((button) => button.textContent?.trim()),
        height: Math.round(group.getBoundingClientRect().height),
        outer: getComputedStyle(buttons[0]!).borderStartStartRadius,
        inner: getComputedStyle(buttons[1]!).borderStartStartRadius,
        border: getComputedStyle(buttons[0]!, "::before").borderTopWidth,
      };
    });
    assert.deepEqual(box.labels, ["Day", "Week", "Month"]);
    assert.equal(box.height, 40);
    assert.equal(box.border, "1px");
    assert.equal(box.outer, "20px", "full corners on the outer ends");
    assert.equal(box.inner, "0px", "square inner corners");
  });
  await check("the public CSS part names", async () => {
    // Each name a published page can address; a node may carry more.
    const parts = await page.evaluate(() => [...document.getElementById("single")!.shadowRoot!.querySelectorAll("[part]")]
      .map((node) => ({ tag: node.localName, names: node.getAttribute("part")!.split(" ") })));
    const named = (name: string) => parts.filter((part) => part.names.includes(name));
    assert.equal(named("segmented-button").length, 1, "the row");
    assert.deepEqual(named("button").map((part) => part.tag), ["button", "button", "button"], "each segment is the button part");
    assert.deepEqual(named("segment").map((part) => part.tag), ["button", "button", "button"], "each segment is the segment part");
    assert.equal(named("text").length, 3, "each label is the text part");
    assert(named("checkmark").length > 0, "the checkmark part");
  });
  await check("the host's value picks the selection over selected", async () => {
    assert.deepEqual(await pressed("single"), ["true", "false", "false"]);
    assert.equal(await page.evaluate(() => (document.getElementById("single") as Probe).value), "day");
  });
  await check("a press selects, updates value and dispatches change with a string", async () => {
    await page.evaluate(() => {
      const host = document.getElementById("single")!;
      host.addEventListener("change", (event) => { (window as unknown as { last: unknown }).last = (event as CustomEvent).detail; });
    });
    await page.locator("#single").getByRole("button", { name: "Month" }).click();
    assert.deepEqual(await pressed("single"), ["false", "false", "true"]);
    assert.equal(await page.evaluate(() => (document.getElementById("single") as Probe).value), "month");
    assert.deepEqual(await page.evaluate(() => (window as unknown as { last: unknown }).last), { value: "month" });
  });
  await check("the value property sets the selection", async () => {
    await page.evaluate(() => { (document.getElementById("single") as Probe).value = "week"; });
    assert.deepEqual(await pressed("single"), ["false", "true", "false"]);
  });
  await check("multi mode reads and reports an array", async () => {
    assert.deepEqual(await page.evaluate(() => (document.getElementById("multi") as Probe).value), ["s", "m"]);
    await page.evaluate(() => {
      document.getElementById("multi")!.addEventListener("change", (event) => {
        (window as unknown as { multi: unknown }).multi = (event as CustomEvent).detail;
      });
    });
    await page.locator("#multi").getByRole("button", { name: "S", exact: true }).click();
    assert.deepEqual(await page.evaluate(() => (window as unknown as { multi: unknown }).multi), { value: ["m"] });
  });
  await check("disabled applies to one segment, then to every segment", async () => {
    const disabled = () => page.evaluate(() => [...document.getElementById("multi")!.shadowRoot!.querySelectorAll("button")]
      .map((button) => button.disabled));
    assert.deepEqual(await disabled(), [false, false, true]);
    await page.evaluate(() => document.getElementById("multi")!.setAttribute("disabled", ""));
    await page.waitForFunction(() => [...document.getElementById("multi")!.shadowRoot!.querySelectorAll("button")].every((button) => button.disabled));
  });
} finally {
  await browser.close();
  server.stop(true);
  await rm(dir, { recursive: true, force: true });
}

// The opt-in sheet beside each loading (the all-in-one sheet and base): every
// matrix row reads the same. Its own script, run here so the entry keeps one
// check of its own.
const loadings = Bun.spawnSync(["bun", "run", join(root, "scripts/check-segmented-button-loadings.ts")], {
  cwd: root, stdio: ["ignore", "inherit", "inherit"],
});
if (loadings.exitCode !== 0) failures.push("the opt-in sheet reads differently over the all-in-one sheet and over base");

for (const failure of failures) console.error(failure);
if (failures.length) process.exit(1);
console.log("segmented button opt-in entry: ok");
