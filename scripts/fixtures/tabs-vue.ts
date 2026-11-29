// The Vue adapter over the tabs element: the `scrollable` prop, false then
// true, false again, and finally undefined to restore the default.
import { createApp, defineComponent, h, onMounted, ref } from "vue";
import { MTab, MTabs } from "../../dist/vue/index.js";

const App = defineComponent(() => {
  const scrollable = ref<boolean | undefined>(false);
  onMounted(() => {
    (window as unknown as { api?: unknown }).api = {
      setScrollable: (value: boolean | undefined) => {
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
