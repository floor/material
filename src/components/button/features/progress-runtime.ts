// src/components/button/features/progress-runtime.ts
import type { ProgressConfig, ProgressComponent, ProgressEvents } from "../../progress/types";
import { addClass, removeClass } from "../../../core/dom/classes";
import type { CleanupScope } from "../../../core/compose/cleanup";
import createProgress from "../../progress/progress";
import type { ButtonComponent, ButtonConfig } from "../types";

interface ProgressRuntimeComponent {
  element: HTMLElement;
  getClass: (name: string) => string;
  progressView?: Pick<ButtonComponent, "progress">;
}

interface ProgressState {
  /** Whether the indicator is wanted now: set by the last show or hide. */
  v: boolean;
}

/**
 * Progress behavior loaded on demand by the button's progress feature.
 */
export default (
  config: ButtonConfig,
  component: ProgressRuntimeComponent,
  state: ProgressState,
  resources: CleanupScope,
) => {
  // The button was destroyed while the chunk loaded: nothing will attach.
  if (resources.destroyed) return;

  const { on, ...restConfig } = (
    typeof config.progress === "object" ? config.progress : {}
  ) as ProgressConfig & { on?: Partial<ProgressEvents> };
  // Private drawing floor for the existing 20px icon slot. Standalone
  // progress retains its 24px floor; this is not a public progress option.
  const progressConfig: ProgressConfig & { minSize: number } = {
    variant: "circular", size: 20, thickness: 2, indeterminate: true,
    ...restConfig,
    minSize: 20,
  };

  let progress: ProgressComponent | null = null;
  let pending: Promise<ProgressComponent> | null = null;

  const getIconElement = () =>
    component.element.querySelector(`.${component.getClass("button__icon")}`);

  const ensureProgress = (): ProgressComponent | Promise<ProgressComponent> =>
    progress || (pending ??= Promise.resolve(createProgress(progressConfig)).then((p) => {
      // The button was destroyed while the module loaded: nothing will
      // ever dispose of this instance but this.
      if (resources.destroyed) {
        p.destroy();
        return p;
      }
      progress = p;

      // Add button-specific class to the progress element
      addClass(p.element, component.getClass("button__progress"));

      // Initially hide progress
      p.element.style.display = "none";

      // Attach event handlers if any were provided
      for (const [event, handler] of Object.entries(on ?? {}) as
        [keyof ProgressEvents, ProgressEvents[keyof ProgressEvents] | undefined][]) {
        if (handler) p.on(event, handler);
      }

      // The public API is attached synchronously before this import resolves.
      if (component.progressView) component.progressView.progress = p;

      return p;
    }));

  const showProgress = async () => {
    const p = await ensureProgress();
    // Hidden again, or destroyed, while the indicator loaded.
    if (!state.v || resources.destroyed) return component;
    const iconElement = getIconElement();

    // Ensure progress element is in the DOM
    if (!component.element.contains(p.element)) {
      // A null reference appends; otherwise keep the existing icon/text order.
      component.element.insertBefore(p.element, iconElement?.nextSibling ?? component.element.firstChild);
    }

    p.element.style.display = "";
    addClass(component.element, `${component.getClass("button")}--progress`);

    // Hide the icon if it exists
    if (iconElement instanceof HTMLElement) {
      iconElement.style.display = "none";
    }
    return component;
  };

  const hideProgress = async () => {
    // Nothing to hide before the indicator exists, and a destroyed
    // button's element is no longer this component's to change.
    if (!progress || resources.destroyed) return component;

    progress.element.style.display = "none";
    removeClass(component.element, `${component.getClass("button")}--progress`);

    // Show the icon again if it exists
    const iconElement = getIconElement();
    if (iconElement instanceof HTMLElement) {
      iconElement.style.display = "";
    }
    return component;
  };

  const set = async (apply: (p: ProgressComponent) => void) => {
    const p = await ensureProgress();
    if (!resources.destroyed) apply(p);
    return component;
  };

  // The indicator leaves with the button, whichever way it is destroyed,
  // and so does the class that made room for it. One that is still loading
  // is disposed of when it arrives.
  resources.add(() => {
    state.v = false;
    removeClass(component.element, `${component.getClass("button")}--progress`);
    if (progress) {
      progress.destroy();
      progress.element.remove();
    }
  });

  return {
    s: showProgress,
    h: hideProgress,
    p: (value: number) => set((p) => p.setValue(value)),
    i: (indeterminate: boolean) => set((p) => p.setIndeterminate(indeterminate)),
  };
};
