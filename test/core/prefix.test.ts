import { afterEach, describe, expect, test } from "bun:test";
import { getComponentClass, getPrefix, PREFIX, setPrefix } from "../../src/core/config";

describe("prefix configuration (#1950)", () => {
  afterEach(() => {
    setPrefix("mtrl");
  });

  test("defaults to mtrl and updates live via setPrefix", () => {
    expect(PREFIX).toBe("mtrl");
    expect(getPrefix()).toBe("mtrl");
    expect(getComponentClass("button")).toBe("mtrl-button");

    setPrefix("m");
    expect(PREFIX).toBe("m");
    expect(getPrefix()).toBe("m");
    expect(getComponentClass("button")).toBe("m-button");
  });

  test("rejects invalid CSS identifier prefixes", () => {
    expect(() => setPrefix("")).toThrow(RangeError);
    expect(() => setPrefix("123")).toThrow(RangeError);
    expect(() => setPrefix("m bad")).toThrow(RangeError);
    expect(PREFIX).toBe("mtrl");
  });
});
