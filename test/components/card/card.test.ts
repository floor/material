// test/components/card/card.test.ts
//
// The real component in a JSDOM document. The existing card suite builds a
// hand-written mock, which is why a debug class shipped on every card and a
// drag state was never updated: neither is visible to a test of a mock.
import { describe, test, expect, beforeEach } from 'bun:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.CustomEvent = dom.window.CustomEvent;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);

import createCard from '../../../src/components/card';
import { createCardContent } from '../../../src/components/card/content';

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('card', () => {
  test('it builds with the three M3 variants', () => {
    for (const variant of ['elevated', 'filled', 'outlined']) {
      const card = createCard({ variant });
      expect(card.element.classList.contains(`mtrl-card--${variant}`)).toBe(true);
    }
  });

  test('config is the resolved configuration object and stays the same object', () => {
    const card = createCard({ variant: 'outlined', interactive: true });
    expect(card.config.variant).toBe('outlined');
    expect(card.config.componentName).toBe('card');
    expect(card.config.prefix).toBe('mtrl');
    const config = card.config;
    document.body.appendChild(card.element);
    card.element.dispatchEvent(new MouseEvent('mouseenter'));
    card.focus();
    expect(card.config).toBe(config);
    expect(card.config === card.config).toBe(true);
  });

  test('addClass returns the card and puts every class on the element', () => {
    const card = createCard();
    expect(card.addClass('one')).toBe(card);
    expect(card.addClass('two', 'three')).toBe(card);
    for (const name of ['one', 'two', 'three']) {
      expect(card.element.classList.contains(name)).toBe(true);
    }
  });

  test('it takes no width of its own', () => {
    // the width belongs to the layout, not to the component
    const card = createCard();
    expect(card.element.style.width).toBe('');
  });

  test('card content carries no debug class', () => {
    // this shipped on every card, under a comment saying to remove it
    const content = createCardContent({ text: 'Body' });
    expect(content.classList.contains('debug-content')).toBe(false);
    expect(content.className).not.toContain('debug');
  });

  test('a draggable card reports being grabbed, with or without a callback', () => {
    // the listeners that maintain aria-grabbed used to sit inside the callback
    // branch, so a plain makeDraggable() left it reading false for the drag
    const plain = createCard();
    plain.makeDraggable();
    expect(plain.element.getAttribute('draggable')).toBe('true');
    expect(plain.element.getAttribute('aria-grabbed')).toBe('false');

    plain.element.dispatchEvent(new dom.window.Event('dragstart'));
    expect(plain.element.getAttribute('aria-grabbed')).toBe('true');

    plain.element.dispatchEvent(new dom.window.Event('dragend'));
    expect(plain.element.getAttribute('aria-grabbed')).toBe('false');
  });

  test('a drag callback still runs, and still reports the state', () => {
    let called = 0;
    const card = createCard();
    card.makeDraggable(() => { called += 1; });

    card.element.dispatchEvent(new dom.window.Event('dragstart'));
    expect(called).toBe(1);
    expect(card.element.getAttribute('aria-grabbed')).toBe('true');

    card.element.dispatchEvent(new dom.window.Event('dragend'));
    expect(card.element.getAttribute('aria-grabbed')).toBe('false');
  });

  // The states only; a clickable card is the one reachable by Tab
  test('an interactive card is marked but not a tab stop; a clickable one is', () => {
    const card = createCard({ interactive: true });
    expect(card.element.classList.contains('mtrl-card--interactive')).toBe(true);
    expect(card.element.getAttribute('tabindex')).toBeNull();
    expect(createCard({ clickable: true }).element.getAttribute('tabindex')).toBe('0');
  });
});

// A clickable card is "a button … with the ripple" (CardConfig.clickable).
// The card composed the ripple and never switched it on, so no clickable card
// carried one. The ripple is the press: where an element carries one, the
// stylesheet leaves the pressed state layer to the wave.
describe('a clickable card and its ripple', () => {
  const ripple = (card: { element: HTMLElement }) => card.element.querySelector(':scope > .mtrl-ripple');
  const waves = (card: { element: HTMLElement }) => card.element.querySelectorAll('.mtrl-ripple-wave').length;
  const press = (element: HTMLElement) => element.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));

  test('a clickable card carries a ripple, and a press starts a wave', () => {
    const card = createCard({ clickable: true });
    document.body.append(card.element);
    expect(ripple(card)).not.toBeNull();
    press(card.element);
    expect(waves(card)).toBe(1);
  });

  test('every variant of a clickable card carries one', () => {
    for (const variant of ['elevated', 'filled', 'outlined']) {
      expect(ripple(createCard({ variant, clickable: true }))).not.toBeNull();
    }
  });

  test('ripple: false keeps a clickable card without one, and still a button', () => {
    const card = createCard({ clickable: true, ripple: false });
    document.body.append(card.element);
    expect(ripple(card)).toBeNull();
    expect(card.element.getAttribute('role')).toBe('button');
    expect(card.element.getAttribute('tabindex')).toBe('0');
    press(card.element);
    expect(waves(card)).toBe(0);
  });

  test('ripple: true on a card that is not clickable mounts none', () => {
    expect(ripple(createCard({ ripple: true }))).toBeNull();
    expect(ripple(createCard({ interactive: true, ripple: true }))).toBeNull();
  });

  // The wave is the card's own press. A press the card does not take as its
  // click, or cannot take, starts none.
  const withChild = (config: Parameters<typeof createCard>[0]) => {
    const card = createCard(config);
    const child = document.createElement('button');
    child.textContent = 'Share';
    const text = document.createElement('p');
    text.textContent = 'Body';
    card.element.append(text, child);
    document.body.append(card.element);
    return { card, child, text };
  };

  test('with promoteChildActions, a press on a child action starts no card wave; a press on the body does', () => {
    const { card, child, text } = withChild({ clickable: true, promoteChildActions: true });
    let clicks = 0;
    card.on('click', () => { clicks++; });
    press(child);
    child.click();
    expect(waves(card)).toBe(0);
    expect(clicks).toBe(0);

    // A span inside the action is still the action.
    const label = document.createElement('span');
    child.append(label);
    press(label);
    expect(waves(card)).toBe(0);

    press(text);
    expect(waves(card)).toBe(1);
    press(card.element);
    expect(waves(card)).toBe(2);
  });

  test('without promoteChildActions, a press on a child action is the card\'s click too, and its wave', () => {
    const { card, child } = withChild({ clickable: true });
    let clicks = 0;
    card.on('click', () => { clicks++; });
    press(child);
    child.click();
    expect(clicks).toBe(1);
    expect(waves(card)).toBe(1);
  });

  test('a disabled card starts no wave, even from a descendant that takes the pointer', () => {
    for (const disable of [
      (element: HTMLElement) => element.setAttribute('aria-disabled', 'true'),
      (element: HTMLElement) => element.classList.add('mtrl-card--state-disabled'),
    ]) {
      const { card, child, text } = withChild({ clickable: true });
      disable(card.element);
      press(child);
      press(text);
      press(card.element);
      expect(waves(card)).toBe(0);

      // Enabled again, it ripples again.
      card.element.removeAttribute('aria-disabled');
      card.element.classList.remove('mtrl-card--state-disabled');
      press(text);
      expect(waves(card)).toBe(1);
      card.destroy();
    }
  });

  test('a press the card refuses leaves nothing behind for the release', () => {
    const { card, child } = withChild({ clickable: true, promoteChildActions: true });
    press(child);
    document.dispatchEvent(new dom.window.Event('pointerup', { bubbles: true }));
    expect(waves(card)).toBe(0);
    card.destroy();
  });

  test('Enter and Space still click a clickable card that carries a ripple, and leave no wave', () => {
    const card = createCard({ clickable: true });
    document.body.append(card.element);
    let clicks = 0;
    card.element.addEventListener('click', () => { clicks++; });
    for (const key of ['Enter', ' ']) {
      card.element.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true }));
      card.element.dispatchEvent(new dom.window.KeyboardEvent('keyup', { key, bubbles: true }));
    }
    expect(clicks).toBe(2);
    expect(waves(card)).toBe(0);
  });

  test('a card that is not clickable carries none: plain, and interactive only', () => {
    expect(ripple(createCard({}))).toBeNull();
    expect(ripple(createCard({ interactive: true }))).toBeNull();
    const card = createCard({ interactive: true });
    document.body.append(card.element);
    press(card.element);
    expect(waves(card)).toBe(0);
  });

  test('a clickable card given content carries one ripple container, and its content', () => {
    const card = createCard({ clickable: true, content: { text: 'Body' } });
    const order = [...card.element.children].map((child) => child.className.split(' ')[0]);
    expect(order.filter((name) => name === 'mtrl-ripple').length).toBe(1);
    expect(card.element.querySelector('.mtrl-card-content, .mtrl-card__content')).not.toBeNull();
  });

  test('destroy removes the ripple and its press listener', () => {
    const card = createCard({ clickable: true });
    const element = card.element;
    document.body.append(element);
    card.destroy();
    document.body.append(element);
    expect(element.querySelector('.mtrl-ripple')).toBeNull();
    press(element);
    expect(element.querySelectorAll('.mtrl-ripple-wave').length).toBe(0);
  });
});
