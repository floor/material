import { createSignal, onMount } from "solid-js";
import {
  Button, Checkbox, Datepicker, ExtendedFab, Fab, IconButton, Radio, Radios, ScrollField,
  Search, Select, SelectOption, Slider, Switch, TextField, Timepicker,
} from "../../dist/solid/index.js";

type Association = { id: string; name?: string; form?: string };

const fields = {
  button: (props: Association) => <Button {...props}>Save</Button>,
  checkbox: (props: Association) => <Checkbox {...props} checked value="yes" ariaLabel="Include details" />,
  datepicker: (props: Association) => <Datepicker {...props} value="2026-11-29" label="Date" />,
  "extended-fab": (props: Association) => <ExtendedFab {...props} label="Create" />,
  fab: (props: Association) => <Fab {...props} ariaLabel="Create" />,
  "icon-button": (props: Association) => <IconButton {...props} ariaLabel="Save" />,
  radios: (props: Association) => (
    <Radios {...props} value="b" ariaLabel="Choice"><Radio value="a">Alpha</Radio><Radio value="b">Beta</Radio></Radios>
  ),
  "scroll-field": (props: Association) => <ScrollField {...props} values={["Seed", "Other"]} value="Seed" label="Field" />,
  search: (props: Association) => <Search {...props} value="Seed" ariaLabel="Search" />,
  select: (props: Association) => (
    <Select {...props} value="b" label="Choice"><SelectOption value="a">Alpha</SelectOption><SelectOption value="b">Beta</SelectOption></Select>
  ),
  slider: (props: Association) => <Slider {...props} value={30} ariaLabel="Level" />,
  switch: (props: Association) => <Switch {...props} checked value="yes" ariaLabel="Include details" />,
  "text-field": (props: Association) => <TextField {...props} value="Seed" label="Name" />,
  timepicker: (props: Association) => <Timepicker {...props} value="09:30" label="Time" />,
};

export const SolidForms = () => {
  const [stage, setStage] = createSignal(0);
  onMount(() => { window.setFormStage = setStage; });

  const controls = (placement: "inside" | "outside") => Object.entries(fields).map(([kind, Control]) => {
    const id = `${placement}-${kind}`;
    return <Control id={id}
      name={stage() === 0 ? id : stage() === 1 ? `moved-${id}` : undefined}
      form={stage() === 1 ? "secondary" : stage() === 0 && placement === "outside" ? "primary" : undefined} />;
  });
  return <main><form id="primary">{controls("inside")}</form><form id="secondary" />{controls("outside")}</main>;
};

declare global {
  interface Window {
    setFormStage: (stage: number) => void;
  }
}
