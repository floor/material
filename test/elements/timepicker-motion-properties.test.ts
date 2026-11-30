import { expect, test } from "bun:test";
import * as sass from "sass";
import { timepickerElement } from "../../src/elements/timepicker";

const connect = (view: object) => {
  const host = { ownerDocument: { defaultView: view }, hasAttribute: () => false };
  const component = { element: { addEventListener() {}, removeEventListener() {} }, on() {}, off() {} };
  type Setup = NonNullable<typeof timepickerElement.spec.setup>;
  return () => timepickerElement.spec.setup?.(
    host as unknown as Parameters<Setup>[0],
    component as unknown as Parameters<Setup>[1],
  );
};

test("dial property registration matches the factory Sass declarations", () => {
  const css = sass.compile("src/styles/components/_timepicker.scss", { logger: sass.Logger.silent }).css;
  const factory = Array.from(css.matchAll(/@property\s+(--[\w-]+-time-picker-(?:angle|radius))\s*\{([^}]*)\}/g),
    ([, name, rules]) => ({
      name,
      syntax: /syntax:\s*["']([^"']+)["']/.exec(rules!)?.[1],
      inherits: /inherits:\s*true;/.test(rules!),
      initialValue: /initial-value:\s*([^;]+);/.exec(rules!)?.[1]?.trim(),
    }));
  expect(factory).toHaveLength(2);

  const calls: PropertyDefinition[] = [];
  const view = { CSS: { registerProperty: (property: PropertyDefinition) => calls.push(property) }, DOMException };
  const connected = connect(view);
  connected();
  connected();
  expect(calls).toEqual(factory);

  connect(view)();
  expect(calls).toEqual([...factory, ...factory]);
});

test("a previous JavaScript registration leaves the other dial property eligible", () => {
  const calls: string[] = [];
  connect({ CSS: { registerProperty: ({ name }: PropertyDefinition) => {
    calls.push(name);
    if (name.endsWith("-angle")) throw new DOMException("Already registered", "InvalidModificationError");
  } }, DOMException })();
  expect(calls).toEqual(["--mtrl-time-picker-angle", "--mtrl-time-picker-radius"]);
});
