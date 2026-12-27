// test/build/adapter-size.test.ts
//
// The adapter-size measurement's noise floor: both sides of the over come
// out of one split build, so a change to what the two entries share moves
// the over by at most a few bytes, and bytes only the adapter entry ships
// move it by nearly their own size.
import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { splitSizesBun, splitSizesVite } from "../../scripts/check-adapter-size";

const directory = await mkdtemp(join(tmpdir(), "adapter-size-test.XXXXXX"));
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

const write = async (name: string, code: string): Promise<string> => {
  const path = join(directory, name);
  await writeFile(path, code);
  return path;
};

const SHARED = `
export const shared = {
  host: "mtrl-example",
  answer: 42,
  list: ["alpha", "beta", "gamma", "delta"],
  place(a, b) { return a + b; },
};
`;
const ELEMENT = `import { shared } from "./shared.js";
const element = { ...shared, kind: "element" };
console.log(element);
`;
await writeFile(join(directory, "element-entry.js"), ELEMENT);
const ADAPTER = `import { shared } from "./shared.js";
const adapter = { ...shared, kind: "adapter" };
console.log(adapter);
`;
const PAD_200 = `/* ${"padding ".repeat(25)}*/\n`;

const over = async (
  builder: typeof splitSizesBun | typeof splitSizesVite,
  sharedCode: string,
  adapterCode: string,
): Promise<number> => {
  await write("shared.js", sharedCode);
  const [element, adapter] = await builder(
    join(directory, "element-entry.js"),
    await write("adapter-entry.js", adapterCode),
  );
  return adapter - element;
};

for (const [name, builder] of [["bun", splitSizesBun], ["vite", splitSizesVite]] as const) {
  test(`${name}: a change to the shared part moves the over by at most 5 B`, async () => {
    const before = await over(builder, SHARED, ADAPTER);
    const after = await over(builder, SHARED + PAD_200, ADAPTER);
    expect(Math.abs(after - before)).toBeLessThanOrEqual(5);
  });

  test(`${name}: 50 B of incompressible adapter code moves the over by at least 40 B`, async () => {
    // Fifty random bytes as base64: no structure for brotli to find, so the
    // literal costs its own entropy on the adapter side alone.
    const incompressible = randomBytes(50).toString("base64");
    const before = await over(builder, SHARED, ADAPTER);
    const after = await over(builder, SHARED, `${ADAPTER}console.log("${incompressible}");`);
    expect(after - before).toBeGreaterThanOrEqual(40);
  });
}
