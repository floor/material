import { expect, test } from "bun:test";
import { createBase, withElement } from "../../../../src/core/compose/component";
import { withEvents } from "../../../../src/core/compose/features/events";
import type { SwipePayload, TouchEvents } from "../../../../src/core/utils/mobile";
import "../../../setup";

function touch(element: HTMLElement, type: string, x: number) {
  const point: Touch = {
    identifier: 1, target: element, clientX: x, clientY: 0,
    pageX: x, pageY: 0, screenX: x, screenY: 0,
    radiusX: 1, radiusY: 1, rotationAngle: 0, force: 1,
  };
  element.dispatchEvent(new TouchEvent(type, {
    bubbles: true,
    touches: type === "touchend" ? [] : [point],
    changedTouches: [point],
  }));
}

test("the first move past the threshold emits one swipe per touch", () => {
  const component = withElement({ interactive: true, forwardEvents: { touchmove: true } })(
    withEvents<TouchEvents & { touchmove: (payload: unknown) => void }>()(createBase()),
  );
  const { element } = component;
  const swipes: SwipePayload[] = [];
  const moves: unknown[] = [];
  component.on("swipe", swipe => swipes.push(swipe));
  component.on("touchmove", move => moves.push(move));
  try {
    touch(element, "touchstart", 100);
    touch(element, "touchmove", 80);
    expect(swipes).toEqual([]);

    touch(element, "touchmove", 40);
    touch(element, "touchmove", 20);
    touch(element, "touchend", 20);
    const left: SwipePayload = { direction: "left", deltaX: -60, deltaY: 0 };
    expect(swipes).toEqual([left]);
    expect(moves).toHaveLength(6);
    expect(moves[4]).toMatchObject({ event: expect.any(TouchEvent) });
    expect(moves[5]).toMatchObject({ clientX: 20, deltaX: -80 });

    touch(element, "touchstart", 0);
    touch(element, "touchmove", 60);
    touch(element, "touchmove", 80);
    touch(element, "touchend", 80);
    expect(swipes).toEqual([left, { direction: "right", deltaX: 60, deltaY: 0 }]);
  } finally {
    component.destroy();
  }
});

test("a swipe callback that dispatches another move does not trigger a second swipe", () => {
  const component = withElement({ interactive: true })(withEvents<TouchEvents>()(createBase()));
  const { element } = component;
  let swipes = 0;
  component.on("swipe", () => {
    swipes++;
    if (swipes === 1) touch(element, "touchmove", 80);
  });
  try {
    touch(element, "touchstart", 0);
    touch(element, "touchmove", 60);
    expect(swipes).toBe(1);
  } finally {
    component.destroy();
  }
});
