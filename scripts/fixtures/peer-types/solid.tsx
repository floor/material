import { defineLayout, supportingPane, type ScaffoldLayout } from "material/components/scaffold";
import { Button } from "material/solid";
import { Scaffold } from "material/solid/scaffold";

export const ok = <Button name="save" form="settings" disabled={false} onChange={(event) => { const value: string = event.detail.value; void value; }} />;

// @ts-expect-error disabled is a boolean
export const bad = <Button disabled={"no"} onChange={(event) => { const value: string = event.detail.value; void value; }} />;

// @ts-expect-error value is a string, not a number: fails if the payload collapsed to any
export const payload = <Button onChange={(event) => { const value: number = event.detail.value; void value; }} />;

export const scaffoldPreset = <Scaffold layout={supportingPane} />;
export const scaffoldString = <Scaffold layout="list-detail" />;
// @ts-expect-error layout takes a preset name or LayoutDefinition, not a number
export const scaffoldBad = <Scaffold layout={123} />;

export const presetRef = <Scaffold ref={el => {
  const layout: ScaffoldLayout = el.layout;
  el.layout = layout;
  el.show("detail");
}} />;

const inbox = defineLayout({ panes: [{ name: "inbox", width: 248 }, { name: "message", width: "flex" }] });
export const custom = <Scaffold layout={inbox} onPanechange={event => {
  const pane: "inbox" | "message" = event.detail.pane;
  const visible: ("inbox" | "message" | "extra")[] = event.detail.visible;
  void [pane, visible];
}} ref={el => {
  el.show("message");
  // @ts-expect-error a different layout's pane is not available on the ref
  el.show("detail");
}} />;
