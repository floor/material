import { createElement, type ReactElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createApp, h, shallowRef, type VNode } from "vue";
import { createComponent, createSignal, type Accessor, type JSX } from "solid-js";
import { render } from "solid-js/web";
import { mount, type Component } from "svelte";
import { ScrollField as ReactField } from "../../dist/react/scroll-field.js";
import { MScrollField as VueField } from "../../dist/vue/scroll-field.js";
import { ScrollField as SolidField } from "../../dist/solid/scroll-field.js";
import { Slider as ReactSlider } from "../../dist/react/slider.js";
import { MSlider as VueSlider } from "../../dist/vue/slider.js";
import { Slider as SolidSlider } from "../../dist/solid/slider.js";
import SvelteField from "../../dist/svelte/ScrollField.svelte";
import SvelteSlider from "../../dist/svelte/Slider.svelte";
import SvelteApp from "./wrapper-values.svelte";

type Adapter = "react" | "vue" | "solid" | "svelte";
type FieldProps = { value: number | string; values: (number | string)[] };
type SliderProps = { range?: boolean; min?: number; max?: number; step?: number; value?: number; secondValue?: number };

function mountControl<T extends object>(adapter: Adapter, initial: T, control: {
  react: (props: T) => ReactElement;
  vue: (props: T) => VNode;
  solid: (props: Accessor<T>) => JSX.Element;
  svelte: Component;
}): (next: T) => void {
  const target = document.querySelector("main")!;
  switch (adapter) {
    case "react": {
      const root = createRoot(target);
      const update = (props: T) => flushSync(() => root.render(control.react(props)));
      update(initial);
      return update;
    }
    case "vue": {
      const props = shallowRef(initial);
      createApp(() => control.vue(props.value)).mount(target);
      return next => { props.value = next; };
    }
    case "solid": {
      const [props, update] = createSignal(initial);
      render(() => control.solid(props), target);
      return next => update(() => next);
    }
    case "svelte":
      return mount(SvelteApp, { target, props: { Control: control.svelte, initial } }).update;
  }
}

Object.assign(window, {
  mountField: (adapter: Adapter, initial: FieldProps) => mountControl(adapter, initial, {
    react: props => createElement(ReactField, props),
    vue: props => h(VueField, props),
    solid: props => createComponent(SolidField, {
      get value() { return props().value; },
      get values() { return props().values; },
    }),
    svelte: SvelteField,
  }),
  mountSlider: (adapter: Adapter, initial: SliderProps) => mountControl(adapter, initial, {
    react: props => createElement(ReactSlider, props),
    vue: props => h(VueSlider, props),
    solid: props => createComponent(SolidSlider, {
      get value() { return props().value; },
      get secondValue() { return props().secondValue; },
      get min() { return props().min; },
      get max() { return props().max; },
      get step() { return props().step; },
      get range() { return props().range; },
    }),
    svelte: SvelteSlider,
  }),
});
