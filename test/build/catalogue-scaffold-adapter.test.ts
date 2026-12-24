import { expect, test } from "bun:test";
import { optInAdapterAdditions } from "../../scripts/identity-scaffold-adapters";

const key = "./react/scaffold";
const targets = { types: "./dist/react/scaffold.d.ts", import: "./dist/react/scaffold.js" };
const shipment = {
  baseExports: {},
  exports: { [key]: targets },
  scripts: { "scaffold-adapters:check": "bun run scripts/check-scaffold-adapters.ts" },
  members: new Set(["dist/react/scaffold.d.ts", "dist/react/scaffold.js", "dist/react/unrelated.js"]),
  optIn: new Set(["scaffold"]),
};

test("only the React scaffold export and its two packed members are admitted", () => {
  const additions = optInAdapterAdditions(shipment);
  expect([...additions.keys]).toEqual([key]);
  expect([...additions.members]).toEqual(["dist/react/scaffold.d.ts", "dist/react/scaffold.js"]);
  expect(additions.problems).toEqual([]);
  expect(optInAdapterAdditions({ ...shipment, exports: { "./react/unrelated": targets } }).keys.size).toBe(0);
  expect(optInAdapterAdditions({ ...shipment, baseExports: shipment.exports }).members.size).toBe(0);
});

test("the scaffold adapter targets, members and browser check are required", () => {
  for (const overrides of [
    { exports: { [key]: { ...targets, import: "./dist/react/index.js" } } },
    { members: new Set(["dist/react/scaffold.js"]) },
    { scripts: { "scaffold-adapters:check": "bun test" } },
    { optIn: new Set<string>() },
  ]) {
    const additions = optInAdapterAdditions({ ...shipment, ...overrides });
    expect(additions.keys.size).toBe(0);
    expect(additions.members.size).toBe(0);
    expect(additions.problems).toHaveLength(1);
  }
});

test("the Vue allowance names only the Vue scaffold implementation and declaration", () => {
  const vueKey = "./vue/scaffold";
  const vue = { ...shipment,
    exports: { [vueKey]: { types: "./dist/vue/scaffold.d.ts", import: "./dist/vue/scaffold.js" } },
    members: new Set(["dist/vue/scaffold.js", "dist/vue/scaffold.d.ts", "dist/react/scaffold.js"]),
  };
  const additions = optInAdapterAdditions(vue);
  expect([...additions.keys]).toEqual([vueKey]);
  expect([...additions.members]).toEqual(["dist/vue/scaffold.d.ts", "dist/vue/scaffold.js"]);
  expect(optInAdapterAdditions({ ...vue, members: new Set(["dist/vue/scaffold.js"]) }).problems).toHaveLength(1);
  expect(optInAdapterAdditions({ ...vue, exports: { [vueKey]: targets } }).problems).toHaveLength(1);
});

test("the Solid allowance admits its own entry pair and requires the browser check", () => {
  const solidKey = "./solid/scaffold";
  const solid = { ...shipment,
    exports: { [solidKey]: { types: "./dist/solid/scaffold.d.ts", import: "./dist/solid/scaffold.js" } },
    members: new Set(["dist/solid/scaffold.js", "dist/solid/scaffold.d.ts", "dist/solid/index.js"]),
  };
  const additions = optInAdapterAdditions(solid);
  expect([...additions.keys]).toEqual([solidKey]);
  expect([...additions.members]).toEqual(["dist/solid/scaffold.d.ts", "dist/solid/scaffold.js"]);
  expect(optInAdapterAdditions({ ...solid, scripts: {} }).problems).toHaveLength(1);
  expect(optInAdapterAdditions({ ...solid, exports: { [solidKey]: targets } }).problems).toHaveLength(1);
});

test("the Svelte allowance admits its two members and exact Svelte condition", () => {
  const svelteKey = "./svelte/scaffold";
  const file = "./dist/svelte/Scaffold.svelte";
  const svelteTargets = { types: file + ".d.ts", svelte: file, import: file };
  const svelte = {
    ...shipment,
    exports: { [svelteKey]: svelteTargets },
    members: new Set([file.slice(2), file.slice(2) + ".d.ts", "dist/svelte/index.js"]),
  };
  const additions = optInAdapterAdditions(svelte);
  expect([...additions.keys]).toEqual([svelteKey]);
  expect([...additions.members]).toEqual([file.slice(2) + ".d.ts", file.slice(2)]);
  expect(optInAdapterAdditions({ ...svelte, exports: { [svelteKey]: { ...svelteTargets, svelte: "./dist/svelte/index.js" } } }).problems).toHaveLength(1);
  expect(optInAdapterAdditions({ ...svelte, members: new Set([file.slice(2)]) }).problems).toHaveLength(1);
});

test("another declared opt-in entry takes the same exact shape, under its own check", () => {
  const name = "segmented-button";
  const react = { types: `./dist/react/${name}.d.ts`, import: `./dist/react/${name}.js` };
  const svelte = `./dist/svelte/SegmentedButton.svelte`;
  const entry = {
    baseExports: { [key]: targets },
    exports: { [key]: targets, [`./react/${name}`]: react, [`./svelte/${name}`]: { types: `${svelte}.d.ts`, svelte, import: svelte } },
    scripts: { [`${name}-adapters:check`]: `bunx --bun playwright test browser-checks/${name}-adapters.pw.ts` },
    members: new Set([`dist/react/${name}.d.ts`, `dist/react/${name}.js`, svelte.slice(2), `${svelte.slice(2)}.d.ts`]),
    optIn: new Set(["scaffold", name]),
  };
  const additions = optInAdapterAdditions(entry);
  expect([...additions.keys].sort()).toEqual([`./react/${name}`, `./svelte/${name}`]);
  expect([...additions.checks]).toEqual([`${name}-adapters:check`]);
  expect(additions.problems).toEqual([]);
  // The scaffold's check does not stand in for another entry's.
  expect(optInAdapterAdditions({ ...entry, scripts: { "scaffold-adapters:check": "bun run scripts/check-scaffold-adapters.ts" } }).problems).toHaveLength(2);
  expect(optInAdapterAdditions({ ...entry, optIn: new Set(["scaffold"]) }).keys.size).toBe(0);
});
