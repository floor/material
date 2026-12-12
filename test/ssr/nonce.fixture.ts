// test/ssr/nonce.fixture.ts
import { expect, test } from "bun:test";
import "./css.fixture";
const { renderElement } = await import("../../src/ssr");

test("nonce absent produces byte-identical output to explicit undefined", () => {
  const withoutKey = renderElement("m-button", { variant: "filled" }, "Save");
  const withUndefined = renderElement("m-button", { variant: "filled" }, "Save", { nonce: undefined });
  expect(withUndefined).toBe(withoutKey);
  expect(withoutKey).not.toContain("nonce=");
});

test("nonce in inline mode is stamped on every emitted <style> including nested elements", () => {
  const nonce = "abc123XYZ==";
  const html = renderElement(
    "m-drawer",
    { open: true },
    '<m-button variant="filled">Save</m-button>',
    { nonce },
  );
  const styleTags = [...html.matchAll(/<style\b[^>]*>/g)].map(m => m[0]);
  expect(styleTags.length).toBeGreaterThanOrEqual(2);
  for (const tag of styleTags) {
    expect(tag).toContain(`nonce="${nonce}"`);
  }
});

test("nonce is stamped on open menu shadow and light-DOM anchor <style> tags", () => {
  const nonce = "menu-nonce-42";
  const html = renderElement(
    "m-menu",
    { open: true, anchor: "trigger-btn" },
    '<m-menu-item value="a">Alpha</m-menu-item>',
    { nonce },
  );
  const styleTags = [...html.matchAll(/<style\b[^>]*>/g)].map(m => m[0]);
  expect(styleTags.length).toBeGreaterThanOrEqual(3);
  for (const tag of styleTags) {
    expect(tag).toContain(`nonce="${nonce}"`);
  }
  expect(html).toContain(`<style data-mtrl-ssr-menu nonce="${nonce}">`);
});

test("nonce with styles: link is applied to every emitted <link rel=stylesheet>", () => {
  const nonce = "link-nonce-99";
  const html = renderElement("m-button", { variant: "filled" }, "Save", {
    styles: "link",
    cssBase: "/css",
    nonce,
  });
  const linkTags = [...html.matchAll(/<link\b[^>]*>/g)].map(m => m[0]);
  expect(linkTags.length).toBeGreaterThanOrEqual(2);
  for (const tag of linkTags) {
    expect(tag).toContain(`nonce="${nonce}"`);
  }
});

test("nonce is HTML-attribute-escaped", () => {
  const html = renderElement("m-button", { variant: "filled" }, "Save", {
    nonce: 'a"b&<c>',
  });
  expect(html).toContain('<style nonce="a&quot;b&amp;&lt;c&gt;">');
});

test("invalid nonce values are rejected", () => {
  for (const bad of ["", "\0abc", "abc\ndef", "abc\rdef", "abc\x7fdef", 123 as unknown as string]) {
    expect(() => renderElement("m-button", {}, "Save", { nonce: bad })).toThrow(/nonce/);
  }
});
