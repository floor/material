import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { checkShadowHosts } from "../../fixtures/shadow-host";

test("reads hosts in multiple DOM realms", () => {
  const { window } = new JSDOM();
  try {
    expect(checkShadowHosts(window as unknown as Window & typeof globalThis)).toBe(15);
  } finally {
    window.close();
  }
});
