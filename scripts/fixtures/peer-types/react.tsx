import type * as React from "react";
import { supportingPane } from "material/components/scaffold";
import { Button } from "material/react";
import { Scaffold } from "material/react/scaffold";

export const ok = <Button disabled={false} onChange={(event) => { const value: string = event.detail.value; void value; }} />;

// @ts-expect-error disabled is a boolean
export const bad = <Button disabled={"no"} onChange={(event) => { const value: string = event.detail.value; void value; }} />;

// @ts-expect-error value is a string, not a number: fails if the payload collapsed to any
export const payload = <Button onChange={(event) => { const value: number = event.detail.value; void value; }} />;

export const scaffoldPresetProps: React.ComponentProps<typeof Scaffold> = { layout: supportingPane };
export const scaffoldPreset = <Scaffold layout={supportingPane} />;
export const scaffoldString = <Scaffold layout="list-detail" />;
// @ts-expect-error layout takes a preset name or LayoutDefinition, not a number
export const scaffoldBad = <Scaffold layout={123} />;
