// test/components/switch/track-graphic-linkedom.test.ts
//
// The server renderer's DOM: a linkedom document marked as a server document
// must write the default markup through the HTML sink, so renderElement's
// serialized bytes keep the source attribute order (linkedom puts a new
// attribute first, so built nodes would reverse it).
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { parseHTML } from 'linkedom';
import { markServerDocument } from '../../../src/core/dom/server-document';
import { withTrack } from '../../../src/core/compose/features/track';

const DEFAULT_ICON = `
<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <polyline points="20 6 9 17 4 12"></polyline>
</svg>`;

const { document: serverDocument } = parseHTML('<!DOCTYPE html><html><body></body></html>');
const g = globalThis as any;
/** The document this file's module scope replaced, restored after the suite. */
let previousDocument: unknown;

/** A switch-shaped component with no factory: what withTrack needs is the element. */
const track = () => {
  const component = { element: serverDocument.createElement('div') } as unknown as Parameters<ReturnType<typeof withTrack>>[0];
  return withTrack({ prefix: 'mtrl', componentName: 'switch' })(component);
};

const iconMarkup = (element: Element): string => {
  const icon = element.querySelector('.mtrl-switch__thumb-icon') as unknown as { innerHTML: string };
  return icon.innerHTML;
};

const parsedDefault = (): string => {
  const span = serverDocument.createElement('span');
  (span as unknown as { innerHTML: string }).innerHTML = DEFAULT_ICON;
  return (span as unknown as { innerHTML: string }).innerHTML;
};

describe('default thumb graphic on a server document', () => {
  beforeAll(() => {
    markServerDocument(serverDocument as unknown as Document);
    previousDocument = g.document;
    g.document = serverDocument;
  });

  afterAll(() => {
    g.document = previousDocument;
  });

  test('the serialized markup keeps the source attribute order', () => {
    const { element } = track();
    expect(iconMarkup(element as unknown as Element)).toBe(parsedDefault());
    expect(iconMarkup(element as unknown as Element)).toContain(
      'xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"'
    );
  });
});
