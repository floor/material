import { describe, expect, test } from "bun:test";
import { renderElement } from "../../src/ssr/render-element";

const opts = { styles: "link" as const, cssBase: "/css" };

describe("SSR <m-datepicker open> (#2339)", () => {
  for (const variant of ["docked", "modal"] as const) {
    test(`variant="${variant}" open renders dialog[open] and aria-expanded="true"`, () => {
      const html = renderElement("m-datepicker", { variant, open: true }, "", opts);
      const dialogTag = html.match(/<dialog[^>]*>/)?.[0] ?? "";
      const triggerTag = html.match(/<button[^>]*data-action="open"[^>]*>/)?.[0] ?? "";
      expect(dialogTag).toContain('open=""');
      expect(triggerTag).toContain('aria-expanded="true"');
    });

    test(`variant="${variant}" without open renders closed dialog and aria-expanded="false"`, () => {
      const html = renderElement("m-datepicker", { variant }, "", opts);
      const dialogTag = html.match(/<dialog[^>]*>/)?.[0] ?? "";
      const triggerTag = html.match(/<button[^>]*data-action="open"[^>]*>/)?.[0] ?? "";
      expect(dialogTag).not.toContain("open=");
      expect(triggerTag).toContain('aria-expanded="false"');
    });
  }
});
