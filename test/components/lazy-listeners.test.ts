import { expect, test } from 'bun:test';
import createButtonGroup from '../../src/components/button-group/button-group';
import createSegmentedButton from '../../src/components/segmented-button';
import createNavigationBar from '../../src/components/navigation-bar';
import createNavigationRail from '../../src/components/navigation-rail';
import { observeMaps } from '../utils/observe-maps';
import { callbacksFixture } from './callbacks.fixture';

const mount = callbacksFixture();
const choices = [{ text: 'Day', value: 'day' }, { text: 'Week', value: 'week' }];
const items = [
  { id: 'home', label: 'Home', icon: '<svg></svg>', active: true },
  { id: 'mail', label: 'Mail', icon: '<svg></svg>' },
];

function check<E extends string>(event: E, component: {
  on(event: E, listener: () => void): unknown;
  off(event: E, listener: () => void): unknown;
  destroy(): void;
}) {
  const listener = () => {};
  // Observe only the public event channel. Children have their own maps.
  expect(observeMaps(() => component.off(event, listener))).toHaveLength(0);
  const maps = observeMaps(() => {
    component.on(event, listener);
    component.on(event, listener);
  });
  expect(maps).toHaveLength(1);
  expect(maps[0].get(event)).toEqual([listener, listener]);
  component.destroy();
  expect(maps[0].size).toBe(0);
}

test('button group allocates its listener map on first subscription', () => {
  check('click', mount(createButtonGroup({ buttons: choices })));
});

test('segmented button allocates its listener map on first subscription', () => {
  check('change', mount(createSegmentedButton({ segments: choices })));
});

test('navigation bar allocates its listener map on first subscription', () => {
  check('select', mount(createNavigationBar({ items })));
});

test('navigation rail allocates its listener map on first subscription', () => {
  check('select', mount(createNavigationRail({ items })));
});
