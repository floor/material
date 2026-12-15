// test/components/side-sheet/side-sheet-divider.test.ts
//
// The docked divider surface against the M3 side sheet specs:
// md.comp.sheet.side.docked.divider.color = md.sys.color.outline
// (https://m3.material.io/components/side-sheets/specs, read 2026-12-15;
// values from the pinned catalogue, read 2026-12-06).
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.HTMLButtonElement = dom.window.HTMLButtonElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.CustomEvent = dom.window.CustomEvent;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);

import createSideSheet from '../../../src/components/side-sheet';

let sheets: Array<{ destroy: () => void }> = [];
const make = (config = {}) => {
  const sheet = createSideSheet(config);
  sheets.push(sheet);
  return sheet;
};

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  for (const sheet of sheets) sheet.destroy();
  sheets = [];
});

describe('side sheet docked divider', () => {
  test('a standard sheet mounts an aria-hidden divider inside its container', () => {
    const sheet = make({ variant: 'standard', position: 'end', title: 'Filters' });
    const container = sheet.element.querySelector<HTMLElement>('.mtrl-side-sheet__container')!;
    const divider = sheet.element.querySelector('.mtrl-side-sheet__divider');
    expect(divider).not.toBeNull();
    expect(divider?.getAttribute('aria-hidden')).toBe('true');
    expect(divider?.parentElement).toBe(container);
  });

  test('modal sheets do not mount the docked divider', () => {
    const sheet = make({ variant: 'modal', title: 'Filters' });
    expect(sheet.element.querySelector('.mtrl-side-sheet__divider')).toBeNull();
  });
});
