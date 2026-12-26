import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createApp, h, shallowRef } from "vue";
import { createComponent, createSignal } from "solid-js";
import { render } from "solid-js/web";
import { mount } from "svelte";
import { Slider as ReactSlider } from "../../dist/react/slider.js";
import { MSlider as VueSlider } from "../../dist/vue/slider.js";
import { Slider as SolidSlider } from "../../dist/solid/slider.js";
import SvelteSlider from "./slider-range-app.svelte";

type Props = { range: true; min?: number; max?: number; step?: number; value?: number; secondValue?: number };
type Adapter = "react" | "vue" | "solid" | "svelte";

function mountSlider(adapter: Adapter, initial: Props): (next: Props) => void {
  const target = document.querySelector("main")!;
  switch (adapter) {
    case "react": {
      const root = createRoot(target);
      const update = (props: Props) => flushSync(() => root.render(createElement(ReactSlider, props)));
      update(initial);
      return update;
    }
    case "vue": {
      const props = shallowRef(initial);
      createApp(() => h(VueSlider, props.value)).mount(target);
      return next => { props.value = next; };
    }
    case "solid": {
      const [props, update] = createSignal(initial);
      render(() => createComponent(SolidSlider, {
        get value() { return props().value; },
        get secondValue() { return props().secondValue; },
        get min() { return props().min; },
        get max() { return props().max; },
        get step() { return props().step; },
        range: true,
      }), target);
      return update;
    }
    case "svelte":
      return mount(SvelteSlider, { target, props: { initial } }).update;
  }
}

Object.assign(window, { mountSlider });
