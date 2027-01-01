import type * as React from "react";
import { Button, Card, IconButton } from "material/react";
import { createButton, type ButtonConfig } from "material/components/button";
import type { ButtonElement } from "material/elements";

type ButtonProps = React.ComponentProps<typeof Button>;
type Assert<T extends true> = T;
export type StringIcon = Assert<ButtonProps["icon"] extends string | undefined ? true : false>;
export type FactoryInput = Assert<Parameters<typeof createButton>[0] extends ButtonConfig | undefined ? true : false>;
export const wrapped = (icon: ButtonProps["icon"]) => <Button icon={icon} />;
export const stringIcon = <Button icon="search" />;
export const liveIcon = <Button icon={<svg />} ref={el => {
  const button: ButtonElement | null = el;
  void button;
}} onChange={event => {
  const value: string = event.detail.value;
  void value;
}}>Search</Button>;
declare const oldDouble: React.ForwardRefExoticComponent<ButtonProps>;
export const assigned: typeof Button = oldDouble;
// @ts-expect-error a number is neither markup nor an element
export const badIcon = <Button icon={42} />;
declare const numeric: React.ForwardRefExoticComponent<Omit<ButtonProps, "icon"> & { icon?: number }>;
// @ts-expect-error a number-only stand-in cannot accept Button icons
export const badDouble: typeof Button = numeric;

declare const flag: boolean;
const Choice = flag ? Button : IconButton;
export const buttonUnion = <Choice ariaLabel="x" />;
function Plain({ ariaLabel }: { ariaLabel?: string }) {
  return <button aria-label={ariaLabel} />;
}
const Mixed = flag ? Button : Plain;
export const mixedUnion = <Mixed ariaLabel="x" />;
export const table = [Button, Card].map((C, index) => <C key={index} />);
export const element: React.ElementType = Button;
export const typedElement: React.ElementType<ButtonProps> = Button;
export const component: React.ComponentType<ButtonProps> = Button;

export const ok = <Button disabled={false} onChange={(event) => { const value: string = event.detail.value; void value; }} />;

// @ts-expect-error disabled is a boolean
export const bad = <Button disabled={"no"} onChange={(event) => { const value: string = event.detail.value; void value; }} />;

// @ts-expect-error value is a string, not a number: fails if the payload collapsed to any
export const payload = <Button onChange={(event) => { const value: number = event.detail.value; void value; }} />;
