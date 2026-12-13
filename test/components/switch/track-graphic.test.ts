// test/components/switch/track-graphic.test.ts
//
// The default thumb graphic: built once per document and cloned per switch,
// so its markup must equal the parsed default, one instance's edits must not
// reach the next, a second document must get its own nodes, and a page's HTML
// policy must keep the markup path. The server half is in
// track-graphic-linkedom.test.ts.
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { JSDOM } from 'jsdom';
import { installGlobals } from '../../dom-globals';
import createSwitch from '../../../src/components/switch';
import { configureHTML } from '../../../src/core/dom/html';

const DEFAULT_ICON = `
<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <polyline points="20 6 9 17 4 12"></polyline>
</svg>`;

/** The default markup as a parser builds it, whitespace included. */
const parsedDefault = (doc: Document): string => {
  const span = doc.createElement('span');
  span.innerHTML = DEFAULT_ICON;
  return span.innerHTML;
};

const withDom = (dom: JSDOM): (() => void) =>
  installGlobals(
    {
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      HTMLInputElement: dom.window.HTMLInputElement,
      Element: dom.window.Element,
      Node: dom.window.Node,
      Event: dom.window.Event,
      MouseEvent: dom.window.MouseEvent,
      KeyboardEvent: dom.window.KeyboardEvent,
      CustomEvent: dom.window.CustomEvent,
      MutationObserver: dom.window.MutationObserver,
      getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
      requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
    },
    () => dom.window.close(),
  );

let dom: JSDOM;
let restoreDOM: (() => void) | undefined;

beforeEach(() => {
  dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
  restoreDOM = withDom(dom);
  configureHTML(null);
});

afterEach(() => {
  try {
    configureHTML(null);
  } finally {
    restoreDOM?.();
  }
});

const graphic = (root: ParentNode): Element => {
  const icon = root.querySelector('.mtrl-switch__thumb-icon') as Element;
  return icon.firstElementChild as Element;
};

describe('default thumb graphic', () => {
  test('the clone serializes exactly as the parsed default markup', () => {
    const element = createSwitch({ label: 'Dark' }).element;
    document.body.append(element);
    const icon = element.querySelector('.mtrl-switch__thumb-icon') as Element;
    expect(icon.innerHTML).toBe(parsedDefault(document));
  });

  test('editing one instance does not reach the next or the template', () => {
    const first = createSwitch({ label: 'One' });
    document.body.append(first.element);
    const svg = graphic(first.element);
    svg.setAttribute('width', '99');
    svg.setAttribute('data-edited', 'yes');

    const second = createSwitch({ label: 'Two' });
    document.body.append(second.element);
    expect((second.element.querySelector('.mtrl-switch__thumb-icon') as Element).innerHTML).toBe(parsedDefault(document));

    const third = createSwitch({ label: 'Three' });
    document.body.append(third.element);
    expect((third.element.querySelector('.mtrl-switch__thumb-icon') as Element).innerHTML).toBe(parsedDefault(document));
  });

  test('a second document gets its own nodes', () => {
    const first = createSwitch({ label: 'One' });
    document.body.append(first.element);
    const svgOne = graphic(first.element);

    const other = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/' });
    const restoreOuter = withDom(other);
    try {
      const component = createSwitch({ label: 'Two' });
      const icon = component.element.querySelector('.mtrl-switch__thumb-icon') as Element;
      const svgTwo = icon.firstElementChild as Element;
      expect(icon.innerHTML).toBe(parsedDefault(other.window.document));
      expect(svgTwo.ownerDocument).toBe(other.window.document);
      expect(svgTwo).not.toBe(svgOne);
      expect(svgTwo.ownerDocument).not.toBe(svgOne.ownerDocument);
    } finally {
      restoreOuter();
    }
  });

  test('a page policy receives the default markup', () => {
    const seen: string[] = [];
    configureHTML({ sanitize: (html) => { seen.push(html); return html; } });
    const element = createSwitch({ label: 'Dark' }).element;
    document.body.append(element);
    expect(seen).toContain(DEFAULT_ICON);
    const icon = element.querySelector('.mtrl-switch__thumb-icon') as Element;
    expect(icon.innerHTML).toBe(parsedDefault(document));
  });
});
