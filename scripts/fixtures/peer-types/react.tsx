import type * as React from "react";
import { defineLayout, supportingPane, type ScaffoldLayout } from "material/components/scaffold";
import { Button } from "material/react";
import { Scaffold } from "material/react/scaffold";

export const ok = <Button disabled={false} onChange={(event) => { const value: string = event.detail.value; void value; }} />;

// @ts-expect-error disabled is a boolean
export const bad = <Button disabled={"no"} onChange={(event) => { const value: string = event.detail.value; void value; }} />;

// @ts-expect-error value is a string, not a number: fails if the payload collapsed to any
export const payload = <Button onChange={(event) => { const value: number = event.detail.value; void value; }} />;

export const scaffoldPresetProps: React.ComponentProps<typeof Scaffold> = { layout: supportingPane };
export const scaffoldPreset = <Scaffold layout={supportingPane} onPanechange={event => {
  event.detail.visible.includes("extra");
}} ref={el => { void el?.rulers.panes.extra; }} />;
export const scaffoldString = <Scaffold layout="list-detail" />;
// @ts-expect-error layout takes a preset name or LayoutDefinition, not a number
export const scaffoldBad = <Scaffold layout={123} />;

export const presetRef = <Scaffold ref={el => {
  if (!el) return;
  const layout: ScaffoldLayout = el.layout;
  el.layout = layout;
  el.show("detail");
}} />;

const inbox = defineLayout({ panes: [{ name: "inbox", width: 248 }, { name: "message", width: "flex" }] });
export const custom = <Scaffold layout={inbox} onPanerequest={event => {
  const pane: "inbox" | "message" = event.detail.pane;
  const from: "inbox" | "message" = event.detail.from;
  void [pane, from];
}} onPanechange={event => {
  const visible: ("inbox" | "message")[] = event.detail.visible;
  void visible;
}} ref={el => {
  el?.show("message");
  // @ts-expect-error a different layout's pane is not available on the ref
  el?.show("detail");
}} />;

export const extractedCustom: React.ComponentProps<typeof Scaffold<typeof inbox.home>> = {
  layout: inbox,
  pane: "inbox",
  defaultPane: "message",
  onPanechange: event => {
    if (event.detail.pane === "inbox") event.preventDefault();
    const visible: ("inbox" | "message")[] = event.detail.visible;
    void visible;
  },
  ref: el => { el?.show("message"); },
};

export const badCustomPane: React.ComponentProps<typeof Scaffold<typeof inbox.home>> = {
  layout: inbox,
  // @ts-expect-error pane narrows to the custom layout's pane names
  pane: "bogus",
};
export const badCustomDefaultPane: React.ComponentProps<typeof Scaffold<typeof inbox.home>> = {
  layout: inbox,
  // @ts-expect-error defaultPane narrows to the custom layout's pane names
  defaultPane: "detail",
};

const freshListDetail = defineLayout({
  panes: [{ name: "list", width: "fixed" }, { name: "detail", width: "flex" }],
  home: "list",
});
export const bareCustomProps: React.ComponentProps<typeof Scaffold> = {
  // @ts-expect-error bare props accept a preset, not a custom definition
  layout: freshListDetail,
  ref: el => { if (el) el.layout.toUpperCase(); },
};
// @ts-expect-error the custom layout makes the ref's layout a definition
export const bareCustomRef = <Scaffold layout={freshListDetail} ref={el => { if (el) el.layout.toUpperCase(); }} />;
