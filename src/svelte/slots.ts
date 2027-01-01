import type { Snippet } from "svelte";
import { camel } from "../elements/adapter";

/** A single generated slot needs no lookup table or iteration over props. */
export const namedSlot = (key: string, slot: string) => ({
  isSnippet: (name: string, value: unknown) => name === key && typeof value === "function",
  snippets: (props: Record<string, unknown>): Array<[string, Snippet]> => {
    const snippet = props[key];
    return typeof snippet === "function" ? [[slot, snippet as Snippet]] : [];
  },
});

/** Only declared slot functions are snippets; a string with the same name stays an attribute. */
export const namedSlots = (names: readonly string[]) => {
  const slots = new Map(names.map(slot => [camel(slot), slot] as const));
  const isSnippet = (key: string, value: unknown): boolean => typeof value === "function" && slots.has(key);
  const snippets = (props: Record<string, unknown>): Array<[string, Snippet]> =>
    Object.entries(props)
      .filter(([key, value]) => isSnippet(key, value))
      .map(([key, value]) => [slots.get(key) as string, value as Snippet]);
  return { isSnippet, snippets };
};
