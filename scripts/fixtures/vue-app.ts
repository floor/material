// The app scripts/check-vue.ts renders on the server and hydrates in the
// browser. Render functions, so no template compiler is needed. Built against
// dist/vue.
import { defineComponent, h, ref, onMounted, type Ref } from "vue";
import {
  MButton, MCheckbox, MList, MListItem, MNavigationRail, MNavigationRailItem, MProgress, MRadio, MRadios, MSlider, MSwitch,
  MScrollField, MTab, MTabs, MTextField, type Exposed,
} from "../../dist/vue/index.js";
import type { SwitchElement } from "../../dist/elements/index.js";
import { MChip, MChips } from "../../dist/vue/index.js";
import { MSelect, MSelectOption } from "../../dist/vue/index.js";
import { MDialog } from "../../dist/vue/index.js";
import { MDatepicker } from "../../dist/vue/index.js";
import { MSearch, MSearchSuggestion } from "../../dist/vue/index.js";

const ICON = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
// The suggestions a search offers, filtered by the query as the user types.
const FRUITS = ["Apple", "Apricot", "Banana"];

type Log = Array<{ id: string; detail: unknown }>;
export interface Api {
  log: Log;
  activationModels: Array<string | null | undefined>;
  releaseBindings: () => void;
  acceptDeferred: () => void;
  acceptSlider: () => void;
  deferredUpdates: string[];
  sliderUpdates: number[];
  activationUpdates: unknown[];
  detachedChecked: () => boolean | undefined;
  modelLog: Array<{ id: string; detail: unknown; host: unknown }>;
  submits: number;
  model: Ref<boolean>;
  extra: Ref<boolean>;
  order: Ref<string[]>;
  show: Ref<boolean>;
  progress: Ref<number>;
  setDialog: (v: boolean) => void;
  setRail: (v: boolean) => void;
  switchRef: Ref<Exposed<SwitchElement> | null>;
}

export const App = defineComponent(() => {
  const model = ref(false);
  const named = ref(false);
  const agreed = ref(false);
  const level = ref(50);
  const text = ref("");
  const size = ref<string | null>("m");
  const diet = ref<string | string[] | null>(["veg"]);
  const tab = ref<string | null>("t2");
  const destination = ref<string | null>("inbox");
  const extra = ref(false);
  const order = ref(["a", "b"]);
  const show = ref(true);
  const progress = ref(30);
  let releaseBindings = false;
  const action = ref<string | null | undefined>(null);
  const namedAction = ref<string | null>(null);
  const deferred = ref("old");
  let deferredValue = deferred.value;
  const deferredStatus = ref("idle");
  const deferredSearch = ref("init");
  const deferredSearchStatus = ref("idle");
  const deferredSlider = ref(40);
  const deferredSliderStatus = ref("idle");
  const resetSlider = ref(40);
  const resetCount = ref(0);
  const saving = ref(false);
  const clicked = ref(false);
  const switchChanges = ref(0);
  const selected = ref(["a"]);
  const row = ref(1);
  const rowChoice = ref(0);
  const showTransient = ref(true);
  const transientChecked = ref(false);
  let detached: (HTMLElement & { checked: boolean }) | undefined;
  const releasedChecked = ref<boolean>();
  const releasedText = ref<string>();
  const directAction = ref<string | null>(null);
  const fruit = ref<string | null>("b");
  const pet = ref<string | null>("cat");
  const dialog = ref(false);
  const rail = ref(false);
  const due = ref("2026-09-10");
  const query = ref("ap");
  const switchRef = ref<Exposed<SwitchElement> | null>(null);
  const api: Api = {
    log: [], activationModels: [], modelLog: [], releaseBindings: () => { releaseBindings = true; }, submits: 0, model, extra, order, show, progress, switchRef,
    activationUpdates: [],
    deferredUpdates: [],
    sliderUpdates: [],
    acceptDeferred: () => { deferred.value = deferredValue; },
    acceptSlider: () => { deferredSlider.value = api.sliderUpdates.at(-1)!; },
    detachedChecked: () => detached?.checked,
    setDialog: (v: boolean) => void (dialog.value = v),
    setRail: (v: boolean) => void (rail.value = v),
  };
  onMounted(() => {
    (window as unknown as { api: Api }).api = api;
  });
  const log = (id: string) => (event: CustomEvent<unknown>): void => {
    api.log.push({ id, detail: event.detail });
  };
  const recordModel = (id: string, event: CustomEvent<{ value: unknown }>, field: "value" | "checked" = "value"): void => {
    const host = event.target as HTMLElement & { value: unknown; checked: boolean };
    api.modelLog.push({ id, detail: structuredClone(event.detail.value), host: structuredClone(host[field]) });
  };

  return () =>
    h("main", null, [
      h(
        "form",
        {
          id: "f",
          onSubmit: (e: Event) => {
            e.preventDefault();
            api.submits++;
          },
        },
        [
          h(MSwitch, { id: "u", name: "u", defaultChecked: true, onChange: (e: CustomEvent<{ value: boolean }>) => { log("u")(e); recordModel("boolean", e, "checked"); }, ref: switchRef }, () => "Uncontrolled"),
          h(MSwitch, { id: "m", modelValue: model.value, "onUpdate:modelValue": (v: boolean) => (model.value = v) }, () => "Model"),
          h(MSwitch, { id: "n", checked: named.value, "onUpdate:checked": (v: boolean) => (named.value = v) }, () => "Named"),
          h(MSwitch, { id: "d", disabled: true, supportingText: "Unavailable" }, () => "Disabled"),
          h(MButton, { id: "b", type: "submit", variant: "filled", class: "save", "data-test": "1" }, () => "Save"),
        ]
      ),
      h(MTabs, { id: "t", modelValue: tab.value, "onUpdate:modelValue": (v: string) => (tab.value = v) }, () => [
        h(MTab, { value: "t1" }, () => "Flights"),
        h(MTab, { value: "t2" }, () => "Trips"),
        extra.value ? h(MTab, { value: "t3" }, () => "Hotels") : null,
      ]),
      h("output", { id: "tab" }, String(tab.value)),
      h("output", { id: "model" }, String(model.value)),
      h("output", { id: "named" }, String(named.value)),
      h(MProgress, { id: "pg", value: progress.value, ariaLabel: "Uploading" }),
      h(MCheckbox, { id: "cb", modelValue: agreed.value, "onUpdate:modelValue": (v: boolean) => (agreed.value = v) }, () => "Agree"),
      h("output", { id: "agreed" }, String(agreed.value)),
      h(MSlider, { id: "sl", ariaLabel: "Level", modelValue: level.value, "onUpdate:modelValue": (v: number) => (level.value = v) }),
      h("output", { id: "level" }, String(level.value)),
      h(MTextField, { id: "tf", label: "Name", modelValue: text.value, onInput: (e: CustomEvent<{ value: string }>) => recordModel("string", e), "onUpdate:modelValue": (v: string) => (text.value = v) }),
      h("output", { id: "text" }, text.value),
      h(MRadios, { id: "rd", ariaLabel: "Size", modelValue: size.value, "onUpdate:modelValue": (v: string) => (size.value = v) }, () => [
        h(MRadio, { value: "s" }, () => "Small"),
        h(MRadio, { value: "m" }, () => "Medium"),
        h(MRadio, { value: "l" }, () => "Large"),
      ]),
      h("output", { id: "size" }, String(size.value)),
      h(
        MNavigationRail,
        { id: "nr", ariaLabel: "Main", modelValue: destination.value, "onUpdate:modelValue": (v: string) => (destination.value = v) },
        () => [
          h(MNavigationRailItem, { value: "inbox", icon: ICON }, () => "Inbox"),
          h(MNavigationRailItem, { value: "sent", icon: ICON }, () => "Sent"),
          h(MNavigationRailItem, { value: "starred", icon: ICON }, () => "Starred"),
        ]
      ),
      h("output", { id: "destination" }, String(destination.value)),
      h(MChips, { id: "ck", ariaLabel: "Diet", modelValue: diet.value, onChange: (e: CustomEvent<{ value: string | string[] | null }>) => recordModel("array", e), "onUpdate:modelValue": (v: string | string[]) => (diet.value = v) }, () => [
        h(MChip, { value: "veg" }, () => "Vegetarian"),
        h(MChip, { value: "gf" }, () => "Gluten free"),
      ]),
      h("output", { id: "diet" }, String(diet.value)),
      h(MChips, {
        ariaLabel: selected.value.length === 1 ? "Choices" : "Both choices",
        modelValue: selected.value,
      }, () => [
        h(MChip, { value: "a" }, () => "First choice"),
        h(MChip, { value: "b" }, () => "Second choice"),
      ]),
      h("button", { id: "add-choice", onClick: () => { selected.value.push("b"); } }, "Add choice"),
      h(MList, { id: "li", ariaLabel: "Fruits", modelValue: fruit.value, "onUpdate:modelValue": (v: string) => (fruit.value = v) }, () => [
        h(MListItem, { value: "a" }, () => "Apple"),
        h(MListItem, { value: "b" }, () => "Banana"),
        h(MListItem, { value: "c" }, () => "Cherry"),
      ]),
      h("output", { id: "fruit" }, String(fruit.value)),
      h(MList, {
        ariaLabel: "Actions",
        modelValue: action.value,
        "onUpdate:modelValue": (value: string | null) => { api.activationUpdates.push(value); action.value = value; },
        onActivate: () => { api.activationModels.push(action.value); action.value = releaseBindings ? undefined : null; },
      }, () => h(MListItem, { value: "action" }, () => "Run action")),
      h("output", { id: "action-value" }, String(action.value)),
      h(MList, {
        ariaLabel: "Named actions",
        value: namedAction.value,
        "onUpdate:value": (value: string | null) => { namedAction.value = value; },
        onActivate: () => { namedAction.value = null; },
      }, () => h(MListItem, { value: "named" }, () => "Run named action")),
      h("output", { id: "named-action-value" }, String(namedAction.value)),
      h(MTextField, {
        label: "Deferred input",
        ariaLabel: deferredStatus.value === "idle" ? "Deferred input" : `Editing input ${api.deferredUpdates.length}`,
        modelValue: deferred.value,
        "onUpdate:modelValue": (value: string) => {
          api.deferredUpdates.push(value);
          deferredValue = value;
          deferredStatus.value = api.deferredUpdates.length === 1 ? "loading" : "typing";
        },
      }),
      h("output", { id: "deferred-model" }, deferred.value),
      h("output", { id: "deferred-status" }, deferredStatus.value),
      h(MSearch, {
        id: "deferred-search",
        ariaLabel: "Deferred search",
        modelValue: deferredSearch.value,
        "onUpdate:modelValue": () => {},
        onInput: () => { deferredSearchStatus.value = "loading"; },
      }),
      h("output", { id: "deferred-search-model" }, deferredSearch.value),
      h("output", { id: "deferred-search-status" }, deferredSearchStatus.value),
      h(MSlider, {
        id: "deferred-slider",
        min: 0,
        max: 100,
        step: 10,
        ariaLabel: deferredSliderStatus.value === "idle" ? "Deferred slider" : `Editing slider ${api.sliderUpdates.at(-1)}`,
        modelValue: deferredSlider.value,
        "onUpdate:modelValue": (value: number) => { api.sliderUpdates.push(value); },
        onInput: () => { deferredSliderStatus.value = api.sliderUpdates.length === 1 ? "loading" : "moving"; },
      }),
      h("output", { id: "deferred-slider-model" }, String(deferredSlider.value)),
      h("output", { id: "deferred-slider-status" }, deferredSliderStatus.value),
      h(MSlider, {
        id: "reset-slider",
        min: 0,
        max: 100,
        step: 10,
        ariaLabel: "Reset slider",
        modelValue: resetSlider.value,
        "onUpdate:modelValue": (value: number) => { resetSlider.value = value; },
        onChange: () => { resetSlider.value = 40; resetCount.value++; },
      }),
      h("output", { id: "reset-slider-model" }, String(resetSlider.value)),
      h("output", { id: "reset-count" }, String(resetCount.value)),
      h(MSwitch, {
        ariaLabel: "Handler reset",
        modelValue: false,
        "onUpdate:modelValue": () => {},
        onChange: () => { switchChanges.value++; },
      }),
      h("output", { id: "switch-changes" }, String(switchChanges.value)),
      h(MScrollField, {
        id: "reset-row",
        defaultValues: "1,2,3",
        modelValue: row.value,
        "onUpdate:modelValue": (value: string | number) => { row.value = Number(value); },
        onChange: () => { rowChoice.value = row.value; row.value = 1; },
      }),
      h("output", { id: "row-choice" }, String(rowChoice.value)),
      h(MCheckbox, {
        modelValue: false,
        disabled: saving.value,
        "onUpdate:modelValue": () => { saving.value = true; },
      }, () => "Refused checkbox"),
      h(MCheckbox, {
        modelValue: false,
        error: clicked.value,
        onChange: () => { clicked.value = true; },
      }, () => "One-way checkbox"),
      showTransient.value ? h(MCheckbox, {
        modelValue: transientChecked.value,
        "onUpdate:modelValue": (value: boolean) => { transientChecked.value = value; },
        onChange: (event: Event) => {
          detached = event.currentTarget as HTMLElement & { checked: boolean };
          transientChecked.value = false;
          showTransient.value = false;
        },
      }, () => "Unmounting checkbox") : null,
      h(MCheckbox, {
        modelValue: releasedChecked.value,
        "onUpdate:modelValue": (value: boolean) => { releasedChecked.value = value; },
        onChange: () => { releasedChecked.value = undefined; },
      }, () => "Release checkbox"),
      h("output", { id: "released-checked" }, String(releasedChecked.value)),
      h(MTextField, {
        label: "Release input",
        modelValue: releasedText.value,
        "onUpdate:modelValue": (value: string) => { releasedText.value = value; },
        onInput: () => { if (releasedText.value === "b") releasedText.value = undefined; },
      }),
      h("output", { id: "released-text" }, String(releasedText.value)),
      h(MList, {
        ariaLabel: "Direct actions",
        modelValue: directAction.value,
        "onUpdate:modelValue": (value: string | null) => { directAction.value = value; },
        onActivate: (event: Event) => {
          api.activationModels.push(directAction.value);
          (event.currentTarget as HTMLElement & { value: string | null }).value = null;
        },
      }, () => h(MListItem, { value: "direct" }, () => "Run direct action")),
      h("output", { id: "direct-action-value" }, String(directAction.value)),
      h(MSelect, { id: "se", label: "Pet", modelValue: pet.value, "onUpdate:modelValue": (v: string) => (pet.value = v) }, () => [
        h(MSelectOption, { value: "cat" }, () => "Cat"),
        h(MSelectOption, { value: "dog" }, () => "Dog"),
      ]),
      h("output", { id: "pet" }, String(pet.value)),
      // Controlled: Escape closes the dialog, and onClose puts the state in step
      // Named slots: a text headline, a component in actions
      h(MDialog, { id: "dg", open: dialog.value, onClose: () => (dialog.value = false) }, {
        default: () => "Your changes will be lost.",
        headline: () => "Discard draft?",
        actions: () => [h(MButton, { id: "dga" }, () => "Discard")],
      }),
      h("output", { id: "dialog" }, String(dialog.value)),
      // Controlled: expanded is state; Escape collapses the modal rail, and
      // onCollapse puts the state in step
      h(
        MNavigationRail,
        {
          id: "mr", layout: "modal", ariaLabel: "Modal rail", expanded: rail.value,
          onExpand: () => (rail.value = true), onCollapse: () => (rail.value = false),
        },
        () => [
          h(MNavigationRailItem, { value: "inbox", icon: ICON }, () => "Inbox"),
          h(MNavigationRailItem, { value: "sent", icon: ICON }, () => "Sent"),
        ]
      ),
      h("output", { id: "rail" }, String(rail.value)),
      h(MDatepicker, { id: "dt", variant: "modal", label: "Due", modelValue: due.value, "onUpdate:modelValue": (v: string) => (due.value = v) }),
      h("output", { id: "due" }, due.value),
      // v-model, its suggestions replaced as the query changes
      h(MSearch, { id: "sq", ariaLabel: "Query", modelValue: query.value, "onUpdate:modelValue": (v: string) => (query.value = v) }, () =>
        FRUITS.filter((f) => f.toLowerCase().includes(query.value.toLowerCase())).map((f) =>
          h(MSearchSuggestion, { key: f, value: f.toLowerCase() }, () => f)
        )
      ),
      h("output", { id: "query" }, query.value),
      ...order.value.map((key) => h(MSwitch, { key, id: `o${key}` }, () => `Order ${key}`)),
      show.value ? h(MSwitch, { id: "gone" }, () => "Gone") : null,
      // Mounted in the browser after the element is defined: Vue writes a key
      // the element has as a property.
      extra.value ? h(MSwitch, { id: "late", defaultChecked: true, disabled: true }, () => "Late") : null,
    ]);
});
