// test/components/scaffold/scaffold.test.ts
//
// The scaffold factory in a JSDOM document: its tree, the selected pane, and the
// request contract of show() and dismiss(). JSDOM has no layout and no container
// queries, so nothing here is about widths, the size class or which panes are on
// screen: scripts/check-scaffold.ts measures those in real browsers.
import { describe, test, expect, beforeEach } from 'bun:test';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/' });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.CustomEvent = dom.window.CustomEvent;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);

import { createScaffold } from '../../../src/components/scaffold';
import type { ScaffoldPaneRequest } from '../../../src/components/scaffold';

const el = (tag: string, text = ''): HTMLElement => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
const part = (root: HTMLElement, name: string): HTMLElement | null => root.querySelector(`.mtrl-scaffold__${name}`);
const pane = (root: HTMLElement, name: string): HTMLElement => root.querySelector(`.mtrl-scaffold__pane--${name}`) as HTMLElement;

const listDetail = (extra: Record<string, unknown> = {}) =>
  createScaffold({ layout: 'list-detail', panes: { list: el('ul', 'list'), detail: el('article', 'detail') }, ...extra });

// Everything a scaffold emits, in order.
const record = (scaffold: ReturnType<typeof createScaffold>): string[] => {
  const seen: string[] = [];
  scaffold.on('panerequest', (request: ScaffoldPaneRequest) => seen.push(`panerequest:${request.from}>${request.pane}`));
  scaffold.on('panechange', (change: { pane: string }) => seen.push(`panechange:${change.pane}`));
  return seen;
};

beforeEach(() => document.body.replaceChildren());

describe('the factory contract', () => {
  test('the API keeps its key order and fluent identity', () => {
    const scaffold = listDetail();
    expect(Object.keys(scaffold)).toEqual([
      'element', 'getClass', 'lifecycle', 'destroy', 'getPane', 'getVisible', 'getSize', 'getRulers',
      'show', 'dismiss', 'setPane', 'setExtraOpen', 'setRegion', 'setPaneBar', 'setSupportingPosition',
      'getPaneWidth', 'setPaneWidth', 'on', 'off',
    ]);
    const handler = () => {};
    for (const result of [
      scaffold.setPane('detail'), scaffold.setExtraOpen(true), scaffold.setRegion('top', el('header')),
      scaffold.setPaneBar('list', 'top', el('nav')), scaffold.setSupportingPosition('leading'),
      scaffold.setPaneWidth(240), scaffold.on('panechange', handler), scaffold.off('panechange', handler),
    ]) expect(result).toBe(scaffold);
    scaffold.destroy();
  });

  for (const path of ['api', 'lifecycle'] as const) {
    test(`destroy through ${path} during a request cancels the change exactly once`, () => {
      const scaffold = listDetail({ container: document.body });
      const seen = record(scaffold);
      expect(scaffold.lifecycle.destroy).toBe(scaffold.destroy);
      scaffold.on('panerequest', () => {
        if (path === 'api') scaffold.destroy();
        else scaffold.lifecycle.destroy();
      });
      expect(scaffold.show('detail')).toBe(false);
      expect(scaffold.getPane()).toBe('list');
      expect(scaffold.element.isConnected).toBe(false);
      scaffold.lifecycle.destroy();
      scaffold.destroy();
      expect(scaffold.show('detail')).toBe(false);
      expect(seen).toEqual(['panerequest:list>detail']);
    });
  }
});

describe('the tree', () => {
  test('the root names its layout and its selected pane', () => {
    const scaffold = listDetail();
    expect(scaffold.element.classList.contains('mtrl-scaffold')).toBe(true);
    expect(scaffold.element.getAttribute('data-layout')).toBe('list-detail');
    expect(scaffold.element.getAttribute('data-pane')).toBe('list');
    expect(scaffold.getPane()).toBe('list');
  });

  test('each pane sits in a container that can take focus and has a name', () => {
    const scaffold = listDetail();
    const list = pane(scaffold.element, 'list');
    const detail = pane(scaffold.element, 'detail');
    expect(list.getAttribute('tabindex')).toBe('-1');
    expect(list.getAttribute('role')).toBe('group');
    expect(list.getAttribute('aria-label')).toBe('List');
    expect(detail.getAttribute('aria-label')).toBe('Detail');
    expect(list.firstElementChild?.localName).toBe('ul');
    expect(detail.firstElementChild?.localName).toBe('article');
  });

  test('pane names can be translated', () => {
    const scaffold = listDetail({ labels: { list: 'Liste', detail: 'Détail' } });
    expect(pane(scaffold.element, 'list').getAttribute('aria-label')).toBe('Liste');
    expect(pane(scaffold.element, 'detail').getAttribute('aria-label')).toBe('Détail');
  });

  test('the panes are in the document in the order they are on screen', () => {
    const scaffold = listDetail();
    const order = Array.from(scaffold.element.querySelectorAll('.mtrl-scaffold__pane')).map((node) => node.className.match(/pane--([a-z]+)/)?.[1]);
    expect(order).toEqual(['list', 'detail']);
  });

  test('a supporting pane at the leading side comes first in the document', () => {
    const trailing = createScaffold({ layout: 'supporting-pane', panes: { main: el('main'), supporting: el('aside') } });
    const leading = createScaffold({ layout: 'supporting-pane', supportingPosition: 'leading', panes: { main: el('main'), supporting: el('aside') } });
    const order = (root: HTMLElement) => Array.from(root.querySelectorAll('.mtrl-scaffold__pane')).map((node) => node.className.match(/pane--([a-z]+)/)?.[1]);
    expect(order(trailing.element)).toEqual(['main', 'supporting']);
    expect(order(leading.element)).toEqual(['supporting', 'main']);
    expect(leading.getPane()).toBe('main');
  });

  test('a region that is not given has no box in the tree', () => {
    const scaffold = listDetail();
    for (const name of ['top', 'bottom', 'leading', 'trailing', 'top-rail', 'bottom-rail']) expect(part(scaffold.element, name)).toBeNull();
  });

  test('regions come in the order they are on screen: leading, top, top rail, panes, trailing, bottom rail, bottom', () => {
    const scaffold = listDetail({
      top: el('header'), bottom: el('footer'), leading: el('nav'), trailing: el('aside'),
      topRail: el('menu'), bottomRail: el('form'),
    });
    const names = Array.from(scaffold.element.children).map((node) => node.className.match(/mtrl-scaffold__([a-z-]+)/)?.[1]);
    expect(names).toEqual(['leading', 'top', 'top-rail', 'area', 'trailing', 'bottom-rail', 'bottom']);
    expect(part(scaffold.element, 'top')?.firstElementChild?.localName).toBe('header');
    expect(part(scaffold.element, 'top-rail')?.firstElementChild?.localName).toBe('menu');
    expect(part(scaffold.element, 'bottom-rail')?.firstElementChild?.localName).toBe('form');
  });

  test('a rail region set later appears in its place, and set to null it leaves the tree', () => {
    const scaffold = listDetail({ bottom: el('footer') });
    scaffold.setRegion('bottom-rail', el('form'));
    expect(Array.from(scaffold.element.children).map((node) => node.className.match(/mtrl-scaffold__([a-z-]+)/)?.[1])).toEqual(['area', 'bottom-rail', 'bottom']);
    scaffold.setRegion('bottom-rail', null);
    expect(part(scaffold.element, 'bottom-rail')).toBeNull();
  });

  test('feed has one pane', () => {
    const scaffold = createScaffold({ layout: 'feed', panes: { feed: el('div') } });
    expect(scaffold.element.querySelectorAll('.mtrl-scaffold__pane').length).toBe(1);
    expect(scaffold.getPane()).toBe('feed');
  });

  test('it is appended to the container it is given', () => {
    const host = el('div');
    document.body.append(host);
    const scaffold = listDetail({ container: host });
    expect(scaffold.element.parentElement).toBe(host);
  });
});

describe('requests', () => {
  test('show() asks, commits, reports and returns true', () => {
    const scaffold = listDetail();
    const seen = record(scaffold);
    expect(scaffold.show('detail')).toBe(true);
    expect(scaffold.getPane()).toBe('detail');
    expect(scaffold.element.getAttribute('data-pane')).toBe('detail');
    expect(seen).toEqual(['panerequest:list>detail', 'panechange:detail']);
  });

  test('a prevented request changes nothing and returns false', () => {
    const scaffold = listDetail();
    const seen: string[] = [];
    scaffold.on('panerequest', (request: ScaffoldPaneRequest) => {
      seen.push('panerequest');
      request.preventDefault();
    });
    scaffold.on('panechange', () => seen.push('panechange'));
    expect(scaffold.show('detail')).toBe(false);
    expect(scaffold.getPane()).toBe('list');
    expect(scaffold.element.getAttribute('data-pane')).toBe('list');
    expect(seen).toEqual(['panerequest']);
  });

  test('the pane is still the old one while the request is being asked', () => {
    const scaffold = listDetail();
    let during = '';
    scaffold.on('panerequest', () => { during = scaffold.getPane(); });
    scaffold.show('detail');
    expect(during).toBe('list');
  });

  test('showing the selected pane fires nothing and returns false', () => {
    const scaffold = listDetail();
    const seen = record(scaffold);
    expect(scaffold.show('list')).toBe(false);
    scaffold.show('detail');
    seen.length = 0;
    expect(scaffold.show('detail')).toBe(false);
    expect(seen).toEqual([]);
  });

  test('dismiss() shows the first pane, from anywhere, and is false when it is already shown', () => {
    const scaffold = listDetail({ pane: 'detail' });
    const seen = record(scaffold);
    expect(scaffold.getPane()).toBe('detail');
    expect(scaffold.dismiss()).toBe(true);
    expect(scaffold.getPane()).toBe('list');
    expect(seen).toEqual(['panerequest:detail>list', 'panechange:list']);
    seen.length = 0;
    expect(scaffold.dismiss()).toBe(false);
    expect(seen).toEqual([]);
  });

  test('dismiss() can be refused like any request', () => {
    const scaffold = listDetail({ pane: 'detail' });
    scaffold.on('panerequest', (request: ScaffoldPaneRequest) => request.preventDefault());
    expect(scaffold.dismiss()).toBe(false);
    expect(scaffold.getPane()).toBe('detail');
  });

  test('in supporting-pane the first pane is main', () => {
    const scaffold = createScaffold({ layout: 'supporting-pane', supportingPosition: 'leading', pane: 'supporting', panes: { main: el('main'), supporting: el('aside') } });
    expect(scaffold.dismiss()).toBe(true);
    expect(scaffold.getPane()).toBe('main');
  });

  test('a pane the layout does not have is refused, with nothing fired', () => {
    const scaffold = listDetail();
    const seen = record(scaffold);
    expect(scaffold.show('supporting' as never)).toBe(false);
    expect(scaffold.getPane()).toBe('list');
    expect(seen).toEqual([]);
  });

  test('a pane with nothing in it is refused, with nothing fired', () => {
    const scaffold = createScaffold({ layout: 'list-detail', panes: { list: el('ul') } });
    const seen = record(scaffold);
    expect(scaffold.show('detail')).toBe(false);
    expect(scaffold.getPane()).toBe('list');
    expect(seen).toEqual([]);
  });
});

describe('a value the app writes', () => {
  test('setPane() applies it with no request and no change event', () => {
    const scaffold = listDetail();
    const seen = record(scaffold);
    scaffold.setPane('detail');
    expect(scaffold.getPane()).toBe('detail');
    expect(scaffold.element.getAttribute('data-pane')).toBe('detail');
    expect(seen).toEqual([]);
  });

  test('a name the layout does not have is ignored', () => {
    const scaffold = listDetail();
    scaffold.setPane('nowhere' as never);
    expect(scaffold.getPane()).toBe('list');
  });

  test('a request handler that writes the value itself changes the pane once, with no change event', () => {
    const scaffold = listDetail();
    const seen: string[] = [];
    scaffold.on('panerequest', (request: ScaffoldPaneRequest) => {
      request.preventDefault();
      scaffold.setPane(request.pane);
    });
    scaffold.on('panechange', () => seen.push('panechange'));
    expect(scaffold.show('detail')).toBe(false);
    expect(scaffold.getPane()).toBe('detail');
    expect(seen).toEqual([]);
  });
});

describe('a value that is not a word', () => {
  test('a Symbol is refused like any unknown name, and nothing throws', () => {
    const scaffold = createScaffold({ layout: 'supporting-pane', panes: { main: el('a'), supporting: el('b') } });
    const odd = Symbol('odd') as never;
    expect(scaffold.show(odd)).toBe(false);
    expect(scaffold.setPane(odd)).toBe(scaffold);
    expect(scaffold.setSupportingPosition(odd)).toBe(scaffold);
    expect(scaffold.getPane()).toBe('main');
    expect(scaffold.element.getAttribute('data-supporting')).toBe('trailing');
    expect(createScaffold({ layout: odd }).element.getAttribute('data-layout')).toBe('list-detail');
  });
});

describe('the layout option', () => {
  const cellsOf = (root: HTMLElement): string[] =>
    [...root.querySelectorAll('.mtrl-scaffold__pane')].map((cell) => cell.className.match(/pane--(\w+)/)![1]!);

  test('undefined is the same as omitted: list-detail', () => {
    for (const config of [{}, { layout: undefined }]) {
      const scaffold = createScaffold({ ...config, panes: { list: el('a'), detail: el('b') } });
      expect(scaffold.element.getAttribute('data-layout')).toBe('list-detail');
      expect(cellsOf(scaffold.element)).toEqual(['list', 'detail']);
      expect(scaffold.getPane()).toBe('list');
    }
  });

  test('an undefined side is trailing', () => {
    const scaffold = createScaffold({ layout: 'supporting-pane', supportingPosition: undefined, panes: { main: el('a'), supporting: el('b') } });
    expect(scaffold.element.getAttribute('data-supporting')).toBe('trailing');
    expect(cellsOf(scaffold.element)).toEqual(['main', 'supporting']);
  });

  test('a layout that does not exist is taken as list-detail, whatever the word', () => {
    for (const word of ['grid', 'constructor', 'toString', '']) {
      const scaffold = createScaffold({ layout: word as never, panes: { list: el('a'), detail: el('b') } });
      expect(scaffold.element.getAttribute('data-layout')).toBe('list-detail');
      expect(cellsOf(scaffold.element)).toEqual(['list', 'detail']);
    }
  });
});

describe('the supporting side', () => {
  const supportingPane = (extra: Record<string, unknown> = {}) =>
    createScaffold({ layout: 'supporting-pane', panes: { main: el('main'), supporting: el('aside') }, container: document.body, ...extra });
  const order = (root: HTMLElement): string[] =>
    [...root.querySelectorAll('.mtrl-scaffold__pane')].map((cell) => cell.className.match(/pane--(\w+)/)![1]!);

  test('a change of side moves a cell of the scaffold, the same nodes in the new order', () => {
    const scaffold = supportingPane();
    const cells = [pane(scaffold.element, 'main'), pane(scaffold.element, 'supporting')];
    const content = cells.map((cell) => cell.firstElementChild);
    scaffold.setSupportingPosition('leading');
    expect(order(scaffold.element)).toEqual(['supporting', 'main']);
    expect(scaffold.element.getAttribute('data-supporting')).toBe('leading');
    scaffold.setSupportingPosition('trailing');
    expect(order(scaffold.element)).toEqual(['main', 'supporting']);
    expect(scaffold.element.getAttribute('data-supporting')).toBe('trailing');
    expect([pane(scaffold.element, 'main'), pane(scaffold.element, 'supporting')]).toEqual(cells);
    expect(cells.map((cell) => cell.firstElementChild)).toEqual(content);
  });

  test('the cell that holds focus is not the one that moves', () => {
    for (const held of ['main', 'supporting'] as const) {
      const scaffold = supportingPane();
      const field = document.createElement('input');
      pane(scaffold.element, held).firstElementChild!.append(field);
      field.focus();
      const cell = pane(scaffold.element, held);
      let moved = false;
      const observer = new dom.window.MutationObserver((records) => {
        moved ||= records.some((record) => [...record.removedNodes].includes(cell));
      });
      observer.observe(cell.parentNode as Node, { childList: true });
      scaffold.setSupportingPosition('leading');
      expect(observer.takeRecords().some((record) => [...record.removedNodes].includes(cell)) || moved).toBe(false);
      expect(document.activeElement).toBe(field);
      expect(order(scaffold.element)).toEqual(['supporting', 'main']);
      observer.disconnect();
      scaffold.destroy();
    }
  });

  test('the same side, another layout or another word changes nothing', () => {
    const scaffold = supportingPane({ supportingPosition: 'leading' });
    scaffold.setSupportingPosition('leading');
    scaffold.setSupportingPosition('middle' as never);
    expect(order(scaffold.element)).toEqual(['supporting', 'main']);
    expect(scaffold.element.getAttribute('data-supporting')).toBe('leading');
    const other = listDetail();
    other.setSupportingPosition('leading');
    expect(other.element.hasAttribute('data-supporting')).toBe(false);
    expect(order(other.element)).toEqual(['list', 'detail']);
  });
});

describe('motion', () => {
  test('nothing marks the scaffold as moved at creation, a first change does', () => {
    const untouched = listDetail({ pane: 'detail' });
    expect(untouched.element.hasAttribute('data-moved')).toBe(false);
    const requested = listDetail();
    requested.show('detail');
    expect(requested.element.hasAttribute('data-moved')).toBe(true);
    const written = listDetail();
    written.setPane('detail');
    expect(written.element.hasAttribute('data-moved')).toBe(true);
  });

  test('a refused request does not mark it', () => {
    const scaffold = listDetail();
    scaffold.on('panerequest', (request: ScaffoldPaneRequest) => request.preventDefault());
    scaffold.show('detail');
    expect(scaffold.element.hasAttribute('data-moved')).toBe(false);
  });
});

describe('focus', () => {
  test('focus in the pane that hides moves to the container of the pane now selected', () => {
    const field = document.createElement('input');
    const list = el('div');
    list.append(field);
    const scaffold = createScaffold({ layout: 'list-detail', panes: { list, detail: el('article') }, container: document.body });
    field.focus();
    expect(document.activeElement).toBe(field);
    scaffold.show('detail');
    expect(document.activeElement).toBe(pane(scaffold.element, 'detail'));
  });

  test('a refused request leaves focus where it was', () => {
    const field = document.createElement('input');
    const list = el('div');
    list.append(field);
    const scaffold = createScaffold({ layout: 'list-detail', panes: { list, detail: el('article') }, container: document.body });
    scaffold.on('panerequest', (request: ScaffoldPaneRequest) => request.preventDefault());
    field.focus();
    scaffold.show('detail');
    expect(document.activeElement).toBe(field);
  });

  test('focus outside the scaffold is never touched', () => {
    const outside = document.createElement('input');
    document.body.append(outside);
    const scaffold = listDetail({ container: document.body });
    outside.focus();
    scaffold.show('detail');
    expect(document.activeElement).toBe(outside);
  });
});

describe('destroy', () => {
  test('it leaves the document and fires nothing afterwards', () => {
    const scaffold = listDetail({ container: document.body });
    const seen = record(scaffold);
    scaffold.destroy();
    expect(scaffold.element.isConnected).toBe(false);
    expect(seen).toEqual([]);
  });
});

describe('landmarks', () => {
  test('a replacement bar that moves to the top region during demotion regains its banner role', () => {
    const scaffold = listDetail({ container: document.body });
    const registry = dom.window.customElements;
    registry.define('replacement-bar', class extends dom.window.HTMLElement {
      static observedAttributes = ['role'];
      attributeChangedCallback() {
        if (this.getAttribute('role') === 'group') scaffold.setRegion('top', this);
      }
    });
    const replacement = el('replacement-bar');
    replacement.setAttribute('role', 'banner');
    registry.define('initial-bar', class extends dom.window.HTMLElement {
      connectedCallback() {
        scaffold.setPaneBar('list', 'top', replacement);
      }
    });

    try {
      scaffold.setPaneBar('list', 'top', el('initial-bar'));
      expect(part(scaffold.element, 'top')?.firstElementChild).toBe(replacement);
      expect(part(scaffold.element, 'pane-bar')).toBeNull();
      expect(replacement.getAttribute('role')).toBe('banner');
    } finally {
      scaffold.destroy();
    }
  });

  test('the scaffold writes no main or navigation role across any layout or region', () => {
    for (const layout of ['list-detail', 'supporting-pane', 'split-pane', 'feed', 'single-pane'] as const) {
      const scaffold = createScaffold({
        layout,
        top: el('div'),
        bottom: el('div'),
        leading: el('div'),
        trailing: el('div'),
        topRail: el('div'),
        bottomRail: el('div'),
        panes: {
          list: el('div'),
          detail: el('div'),
          main: el('div'),
          supporting: el('div'),
          feed: el('div'),
          primary: el('div'),
          secondary: el('div'),
          extra: el('div'),
        },
      });
      expect(scaffold.element.getAttribute('role')).not.toBe('main');
      expect(scaffold.element.getAttribute('role')).not.toBe('navigation');
      expect(scaffold.element.querySelector('[role="main"], [role="navigation"]')).toBeNull();
      scaffold.destroy();
    }
  });
});
