import { expect, test } from "bun:test";
import { createBase, withElement } from "../../../../src/core/compose/component";
import { withEvents } from "../../../../src/core/compose/features/events";
import "../../../setup";

function touch(element: HTMLElement, type: "touchstart" | "touchend", x: number, y: number) {
  const point: Touch = {
    identifier: 1, target: element, clientX: x, clientY: y,
    pageX: x, pageY: y, screenX: x, screenY: y,
    radiusX: 1, radiusY: 1, rotationAngle: 0, force: 1,
  };
  element.dispatchEvent(new TouchEvent(type, {
    bubbles: true,
    touches: type === "touchstart" ? [point] : [],
    changedTouches: [point],
  }));
}

test("the returned composition and a captured state see the same live touch", () => {
  const stage = withEvents()(createBase());
  const component = { ...withElement({ interactive: true })(stage) };
  const state = component.touchState;
  const { element } = component;
  try {
    touch(element, "touchstart", 81, 23);
    expect(component.touchState).toBe(stage.touchState);
    expect(component.touchState).toBe(state);
    expect(state).toMatchObject({
      isTouching: true,
      activeTarget: element,
      startPosition: { x: 81, y: 23 },
    });
    expect(state.startTime).toBeGreaterThan(0);

    touch(element, "touchend", 81, 23);
    expect(state).toMatchObject({ isTouching: false, activeTarget: null });

    touch(element, "touchstart", 14, 7);
    expect(component.touchState).toBe(state);
    expect(state).toMatchObject({ isTouching: true, startPosition: { x: 14, y: 7 } });
    component.destroy();
    expect(state).toMatchObject({ isTouching: false, activeTarget: null });
  } finally {
    component.destroy();
  }
});

test("clearing one interactive component leaves another touch active", () => {
  const root = withElement({ interactive: true });
  const first = root(createBase());
  const second = root(createBase());
  try {
    touch(first.element, "touchstart", 10, 4);
    touch(second.element, "touchstart", 38, 17);
    expect(first.touchState).not.toBe(second.touchState);
    expect(first.touchState.startPosition).toEqual({ x: 10, y: 4 });
    first.destroy();
    expect(first.touchState).toMatchObject({ isTouching: false, activeTarget: null });
    expect(second.touchState).toMatchObject({
      isTouching: true, activeTarget: second.element, startPosition: { x: 38, y: 17 },
    });
  } finally {
    first.destroy();
    second.destroy();
  }
});
