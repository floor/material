// test/types/scroll-field-elements.fixture.ts
//
// <m-scroll-field> types: live properties, events, methods and factory label
// options. Nothing here runs; the assertions are the test.
//
// Compiled by `bun run tooling:check` via test/types/tsconfig.json.
import type { ElementEvents, ElementProps, ScrollFieldElement, ScrollFieldSpec } from "../../src/elements";
import type { ScrollFieldConfig, ScrollFieldEvent, ScrollFieldItem } from "../../src/components/scroll-field";

/** true when A and B are the same type */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const assert = <T extends true>(): T => true as T;

assert<Equals<keyof ElementEvents<ScrollFieldSpec>, "change" | "input" | "mode">>();
assert<Equals<ElementEvents<ScrollFieldSpec>["change"], CustomEvent<ScrollFieldEvent>>>();
assert<Equals<ElementEvents<ScrollFieldSpec>["input"], CustomEvent<ScrollFieldEvent>>>();
assert<Equals<ElementEvents<ScrollFieldSpec>["mode"], CustomEvent<ScrollFieldEvent>>>();

type Props = ElementProps<ScrollFieldSpec>;
assert<Equals<Props["value"], string | number | undefined>>();
assert<Equals<Props["values"], readonly ScrollFieldItem[] | undefined>>();
assert<Equals<Props["mode"], "scroll" | "input" | undefined>>();
assert<Equals<Props["disabled"], boolean | undefined>>();
assert<Equals<Props["labelPosition"], "top" | "bottom" | undefined>>();
assert<Equals<Props["labelAlign"], "start" | "center" | "end" | undefined>>();
assert<Equals<Props["required"], boolean | undefined>>();
// allow-text-input is a boolean-value attribute with no live property of its own.
assert<Equals<Props["allowTextInput"], boolean | undefined>>();

declare const field: ScrollFieldElement;
field.setValue(2);
field.setValues([1, 2, 3]);
field.setMode("input");
field.toggleMode();
field.setDisabled(true);
field.setError("Required");
field.setLabelPosition("bottom");
field.setLabelAlign("center");
field.focus();
field.stop();
field.value = "a";
// @ts-expect-error -- the label position is top or bottom
field.setLabelPosition("left");
// @ts-expect-error -- the label align is start, center or end
field.setLabelAlign("middle");
// @ts-expect-error -- the mode is scroll or input
field.setMode("spin");
// @ts-expect-error -- the value is a number or string
field.value = true;

const config: ScrollFieldConfig = { values: [1, 2], labelPosition: "bottom", labelAlign: "end", label: "Hours" };
void config;
// @ts-expect-error -- the label position is top or bottom
const badPosition: ScrollFieldConfig = { values: [1], labelPosition: "start" };
// @ts-expect-error -- the label align is start, center or end
const badAlign: ScrollFieldConfig = { values: [1], labelAlign: "left" };
void badPosition;
void badAlign;
