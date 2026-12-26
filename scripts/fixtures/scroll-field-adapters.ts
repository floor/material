import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createApp, h, shallowRef } from "vue";
import { createComponent, createSignal } from "solid-js";
import { render } from "solid-js/web";
import { mount } from "svelte";
import { ScrollField as ReactField } from "../../dist/react/scroll-field.js";
import { MScrollField as VueField } from "../../dist/vue/scroll-field.js";
import { ScrollField as SolidField } from "../../dist/solid/scroll-field.js";
import SvelteField from "./scroll-field-app.svelte";

type Props = { value: number | string; values: (number | string)[] };
type Adapter = "react" | "vue" | "solid" | "svelte";

function mountField(adapter: Adapter, initial: Props): (next: Props) => void {
  const target = document.querySelector("main")!;
  switch (adapter) {
    case "react": {
      const root = createRoot(target);
      const update = (props: Props) => flushSync(() => root.render(createElement(ReactField, props)));
      update(initial);
      return update;
    }
    case "vue": {
      const props = shallowRef(initial);
      createApp(() => h(VueField, props.value)).mount(target);
      return next => { props.value = next; };
    }
    case "solid": {
      const [props, update] = createSignal(initial);
      render(() => createComponent(SolidField, {
        get value() { return props().value; },
        get values() { return props().values; },
      }), target);
      return update;
    }
    case "svelte":
      return mount(SvelteField, { target, props: { initial } }).update;
  }
}

Object.assign(window, { mountField });
