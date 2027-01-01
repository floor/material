/** The semantic names a component renders through the icon registry. */
export type IconName = "menu" | "menu-open" | "close" | "expand-more";

/** Overrides by semantic name; `null` or `""` restores the built-in. */
export type IconOverrides = Partial<Record<IconName, string | null | undefined>>;

/** Markup or an element to copy at the time of the call. */
export type IconInput = string | Element;

/** Opt-in input for wrappers. Preserve required fields and index signatures. */
export type IconInputConfig<C> = { [K in keyof C]: K extends "icon" ? IconInput : C[K] };

type IconInputManager<M> = { setIcon(icon: IconInput): IconInputManager<M> } & M;

/** The fluent setters on a factory result, with the original reads last. */
export type IconInputResult<C> = { setIcon(icon: IconInput): IconInputResult<C> }
  & (C extends { icon: infer M } ? { icon: IconInputManager<M> } : unknown)
  & C;

/** Keep string-only test doubles assignable, and the previous call last for Parameters and ReturnType. */
export type IconFactory<C, R> = {
  create(config: IconInputConfig<C>): IconInputResult<R>;
}["create"] & ((config: C) => R);

export type OptionalIconFactory<C, R> = {
  create(config?: IconInputConfig<C>): IconInputResult<R>;
}["create"] & ((config?: C) => R);
