// src/components/button/features/progress.ts
import type { ProgressConfig, ProgressEvents } from "../../progress/types";
import { getCleanup } from "../../../core/compose/cleanup";
import { ButtonComponent, ButtonConfig, IconAPI } from "../types";

/**
 * Component with progress capabilities
 */
interface ProgressEnhancedComponent {
  element: HTMLElement;
  icon?: IconAPI;
  getClass: (name: string) => string;
  progressView?: Pick<ButtonComponent, "progress">;
  disabled?: {
    enable: () => void;
    disable: () => void;
  };
  lifecycle?: {
    destroy: () => void;
  };
  setText?: (text: string) => unknown;
  getText?: () => string;
  /** The label manager withText installs; the setText/getText above only exist after withAPI. */
  text?: {
    setText: (text: string) => unknown;
    getText: () => string;
  };
  showProgress?: () => Promise<ProgressEnhancedComponent>;
  hideProgress?: () => Promise<ProgressEnhancedComponent>;
  setProgress?: (value: number) => Promise<ProgressEnhancedComponent>;
  setIndeterminate?: (
    indeterminate: boolean
  ) => Promise<ProgressEnhancedComponent>;
  setLoading?: (
    loading: boolean,
    text?: string
  ) => Promise<ProgressEnhancedComponent>;
}

interface ProgressRuntime {
  s: () => Promise<ProgressEnhancedComponent>;
  h: () => Promise<ProgressEnhancedComponent>;
  p: (value: number) => Promise<ProgressEnhancedComponent>;
  i: (indeterminate: boolean) => Promise<ProgressEnhancedComponent>;
}

/**
 * Adds progress functionality to a button component
 *
 * @param config - Button configuration with progress options
 * @returns Component enhancer function
 */
export const withProgress =
  (config: ButtonConfig) =>
  <C extends ProgressEnhancedComponent>(component: C): C => {
    // Keep the feature absent unless progress or an initial loading state needs it.
    if (!config.progress && !config.loading) {
      return component;
    }

    // Progress behavior lives in a deferred chunk beside the indicator.
    // Everything synchronous stays here: the state, the label and the
    // disabled flag change when the call is made, in the order the calls are
    // made, so the last call decides them. Only the indicator waits.
    const resources = getCleanup(component);
    const element = component.element as HTMLButtonElement;
    const disabled = component.disabled;
    const text = component.text;
    // Copy the options at creation; later mutations of the caller's object do
    // not reach the deferred runtime.
    const progress = { ...(config.progress as ProgressConfig) } as ProgressConfig & {
      on?: Partial<ProgressEvents>;
    };
    const state = { v: false };
    let runtime: ProgressRuntime | undefined;
    let importing: Promise<ProgressRuntime | undefined> | undefined;
    let loading = !!config.loading;
    let wasDisabled: boolean | undefined;
    // An initial busy shell has not captured a loading label yet.
    let originalText: string | undefined;

    const load = () =>
      (importing ??= import("./progress-runtime").then(
        (module) => (runtime = module.default(progress, component, state, resources)),
      ));

    const call = async (
      name: keyof ProgressRuntime,
      ...args: (number | boolean)[]
    ): Promise<ProgressEnhancedComponent> => {
      const r = runtime ?? await load();
      return r
        ? (r[name] as (...values: (number | boolean)[]) => Promise<ProgressEnhancedComponent>)(...args)
        : component;
    };

    const pass = (name: "p" | "i") => (value: number | boolean) =>
      call(name, value);

    const markLoading = (): void => {
      wasDisabled ??= element.disabled;
      element.setAttribute("aria-busy", "true");
      disabled?.disable();
    };
    // Initial semantics do not start lazy work during synchronous SSR rendering.
    // showProgress remains the explicit initial-indicator option below.
    if (loading) {
      markLoading();
    }

    // This feature runs before withAPI adds setText/getText on a separate
    // object. Prefer withText's manager, with a fallback for other compositions.
    const setText = (value: string): void => {
      (text ?? component).setText?.(value);
    };

    const showProgress = (): Promise<ProgressEnhancedComponent> => {
      state.v = true;
      return call("s");
    };

    const hideProgress = async (): Promise<ProgressEnhancedComponent> => {
      state.v = false;
      // Nothing to hide before the indicator exists; this never starts the load.
      return runtime ? runtime.h() : component;
    };

    // The state, the label and the disabled flag change when the call is
    // made, in the order the calls are made, so the last call decides them.
    // Only the indicator waits, and it answers to `state.v`.
    const setLoading = async (
      next: boolean,
      label?: string,
    ): Promise<ProgressEnhancedComponent> => {
      // After destroy() the element may be kept by the application: no
      // state, label or attribute is written to it.
      if (resources.destroyed) return component;
      if (next !== loading || (next && originalText === undefined)) {
        loading = next;
        if (next) {
          originalText = (text ?? component).getText?.() ?? "";
          markLoading();
          if (label) setText(label);
          return showProgress();
        }
        element.removeAttribute("aria-busy");
        if (!wasDisabled) disabled?.enable();
        wasDisabled = undefined;
        const restored = label || originalText;
        // The next loading takes the label it finds as the original.
        originalText = undefined;
        if (restored) setText(restored);
        return hideProgress();
      }
      return component;
    };

    Object.assign(component, {
      showProgress,
      hideProgress,
      setProgress: pass("p"),
      setIndeterminate: pass("i"),
      setLoading,
    });

    // If showProgress is true, initialize immediately
    if (config.showProgress) {
      void showProgress();
    }

    return component;
  };
