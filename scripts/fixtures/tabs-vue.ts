// The Vue adapter over the tabs element: the `scrollable` prop, false then
// true then false again. Boolean values only: unsetting the prop to undefined
// is a known adapter fault, filed apart, and this fixture never does it.
import { createApp, defineComponent, h, onMounted, ref } from "vue";
import { MTab, MTabs } from "../../dist/vue/index.js";

const App = defineComponent(() => {
  const scrollable = ref(false);
  onMounted(() => {
    (window as unknown as { api?: unknown }).api = {
      setScrollable: (value: boolean) => {
        scrollable.value = value;
      },
    };
  });
  return () =>
    h(MTabs, { id: "vue-tabs", value: "f", scrollable: scrollable.value }, () => [
      h(MTab, { value: "f" }, () => "Flights"),
      h(MTab, { value: "t" }, () => "Trips"),
      h(MTab, { value: "h" }, () => "Hotels"),
    ]);
});

createApp(App).mount("#root");
