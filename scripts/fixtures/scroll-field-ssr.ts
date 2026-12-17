// scripts/fixtures/scroll-field-ssr.ts
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";

export const SCROLL_FIELD_SSR_ATTRIBUTES = { values: "0,1,2", value: "1" } as const;

type TemplateElement = { innerHTML: string };
type HostElement = { querySelector(selector: string): TemplateElement | null };

const shadowOf = (html: string, tag: string, source: string): string => {
  const host = parseHTML(`<html><body>${html}</body></html>`).document.querySelector(tag) as unknown as HostElement | null;
  assert(host, `${source}: no <${tag}> in the server markup`);
  const template = host.querySelector("template[shadowrootmode='open']");
  assert(template, `${source}: <${tag}> has no declarative shadow root`);
  return template.innerHTML.replace(/(scroll-field-(?:label|input)-)\d+/g, "$1N");
};

/** The adapter server markup must carry the same shadow tree as renderElement for m-scroll-field. */
export function assertScrollFieldShadow(actual: string, reference: string, tag: string, source: string): void {
  assert.equal(
    shadowOf(actual, tag, source),
    shadowOf(reference, tag, "renderElement"),
    `${source}: m-scroll-field shadow markup differs from renderElement`,
  );
}
