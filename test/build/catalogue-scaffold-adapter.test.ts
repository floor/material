import { expect, test } from "bun:test";
import { scaffoldAdapterAdditions } from "../../scripts/identity-scaffold-adapters";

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
  const additions = scaffoldAdapterAdditions(shipment);
  expect([...additions.keys]).toEqual([key]);
  expect([...additions.members]).toEqual(["dist/react/scaffold.d.ts", "dist/react/scaffold.js"]);
  expect(additions.problems).toEqual([]);
  expect(scaffoldAdapterAdditions({ ...shipment, exports: { "./react/unrelated": targets } }).keys.size).toBe(0);
  expect(scaffoldAdapterAdditions({ ...shipment, baseExports: shipment.exports }).members.size).toBe(0);
});

test("the scaffold adapter targets, members and browser check are required", () => {
  for (const overrides of [
    { exports: { [key]: { ...targets, import: "./dist/react/index.js" } } },
    { members: new Set(["dist/react/scaffold.js"]) },
    { scripts: { "scaffold-adapters:check": "bun test" } },
    { optIn: new Set<string>() },
  ]) {
    const additions = scaffoldAdapterAdditions({ ...shipment, ...overrides });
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
  const additions = scaffoldAdapterAdditions(vue);
  expect([...additions.keys]).toEqual([vueKey]);
  expect([...additions.members]).toEqual(["dist/vue/scaffold.d.ts", "dist/vue/scaffold.js"]);
  expect(scaffoldAdapterAdditions({ ...vue, members: new Set(["dist/vue/scaffold.js"]) }).problems).toHaveLength(1);
  expect(scaffoldAdapterAdditions({ ...vue, exports: { [vueKey]: targets } }).problems).toHaveLength(1);
});

test("the Solid allowance admits its own entry pair and requires the browser check", () => {
  const solidKey = "./solid/scaffold";
  const solid = { ...shipment,
    exports: { [solidKey]: { types: "./dist/solid/scaffold.d.ts", import: "./dist/solid/scaffold.js" } },
    members: new Set(["dist/solid/scaffold.js", "dist/solid/scaffold.d.ts", "dist/solid/index.js"]),
  };
  const additions = scaffoldAdapterAdditions(solid);
  expect([...additions.keys]).toEqual([solidKey]);
  expect([...additions.members]).toEqual(["dist/solid/scaffold.d.ts", "dist/solid/scaffold.js"]);
  expect(scaffoldAdapterAdditions({ ...solid, scripts: {} }).problems).toHaveLength(1);
  expect(scaffoldAdapterAdditions({ ...solid, exports: { [solidKey]: targets } }).problems).toHaveLength(1);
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
  const additions = scaffoldAdapterAdditions(svelte);
  expect([...additions.keys]).toEqual([svelteKey]);
  expect([...additions.members]).toEqual([file.slice(2) + ".d.ts", file.slice(2)]);
  expect(scaffoldAdapterAdditions({ ...svelte, exports: { [svelteKey]: { ...svelteTargets, svelte: "./dist/svelte/index.js" } } }).problems).toHaveLength(1);
  expect(scaffoldAdapterAdditions({ ...svelte, members: new Set([file.slice(2)]) }).problems).toHaveLength(1);
});
