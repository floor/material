// src/components/tabs/tab.ts
import { processClassNames, type BaseComponentConfig } from "../../core/config/component";
import { registerTab, syncTabControls, tabIdFor } from "./utils";
import { pipe } from "../../core/compose/pipe";
import { createBase } from "../../core/compose/component";
import type { BaseComponent, ElementComponent } from "../../core/compose/component";
import { withEvents, type EventComponent } from "../../core/compose/features/events";
import { withLifecycle, type LifecycleComponent } from "../../core/compose/features/lifecycle";
import type { BadgeComponent } from "../badge";
import { isEmptyBadgeLabel } from "../badge/config";
import { TabConfig, TabComponent, TabEvents } from "./types";
import { TAB_LAYOUT } from "./constants";
import { createTabConfig } from "./config";
import { composeButton } from "../button/compose";
import createBadge from "../badge";

/**
 * Creates a new Tab component following MD3 guidelines
 * @param {TabConfig} config - Tab configuration object
 * @returns {TabComponent} Tab component instance
 */
/**
 * Point a tab at its panel, but only when that panel exists.
 *
 * The component creates no panels; a page supplies them. Writing
 * `aria-controls` regardless left every tab referencing an id that resolves to
 * nothing, which assistive technology reports as a broken relationship. When
 * the panel appears later, `updateTabPanels` links it then.
 */


export const createTab = (config: TabConfig = {}): TabComponent => {
  const baseConfig = createTabConfig(config);

  try {
    // Create base component with events and lifecycle; it takes the button's element below
    const baseComponent: BaseComponent &
      EventComponent &
      LifecycleComponent &
      Partial<Pick<ElementComponent, "element">> = pipe(
      createBase,
      withEvents(),
      withLifecycle()
    )(baseConfig);

    // Create a button for the tab
    const button = composeButton({
      text: baseConfig.text,
      icon: baseConfig.icon,
      iconDirectional: baseConfig.iconDirectional,
      iconSize: baseConfig.iconSize,
      disabled: baseConfig.disabled,
      ariaLabel: baseConfig.ariaLabel,
      ripple: baseConfig.ripple !== false, // Enable ripple by default
      rippleConfig: {
        duration: 400,
        ...(baseConfig.rippleConfig || {}),
      },
      value: baseConfig.value,
      prefix: baseConfig.prefix,
      variant: "text", // MD3 tabs use text button style
      class: [
        `${baseConfig.prefix}-tab`,
        processClassNames((baseConfig as BaseComponentConfig).className || ""),
      ].filter(Boolean).join(" "),
    });

    // Use the button element as our element
    baseComponent.element = button.element;

    // Set up tab accessibility attributes
    baseComponent.element.setAttribute("role", "tab");
    baseComponent.element.setAttribute(
      "aria-selected",
      baseConfig.state === "active" ? "true" : "false"
    );

    // For better accessibility
    if (baseConfig.value) {
      // The group id makes this unique across tablists. Without it two
      // groups sharing a value produced duplicate ids.
      baseComponent.element.setAttribute(
        "id",
        tabIdFor(baseConfig.groupId ?? "", baseConfig.value)
      );
      registerTab(baseComponent.element, baseConfig.groupId ?? "", baseConfig.value);
      // `aria-controls` is linked by `updateTabPanels` once a panel with that
      // id is actually in the document. It used to be written here
      // unconditionally, so every tab pointed at a panel the component never
      // creates — a dangling reference unless the page happened to supply one,
      // which is an ARIA conformance break rather than a cosmetic detail.
      syncTabControls(baseComponent.element);
    }

    // Add active state if specified in config
    if (baseConfig.state === "active") {
      baseComponent.element.classList.add(
        `${baseComponent.getClass("tab")}--active`
      );
    }

    // Forward button events to our component
    button.on("click", (event: unknown) => {
      if (baseComponent.emit) {
        baseComponent.emit("click", event);
      }
    });
    // TAB_EVENTS declares focus and blur; nothing emitted them.
    for (const type of ["focus", "blur"] as const) {
      button.element.addEventListener(type, (event) => baseComponent.emit?.(type, event));
    }

    // The badge's anchor: the icon, else the label (the icon comes first in the
    // button), both inside it, so the anchor has a parent before the tab is listed.
    const badgeAnchor = (): HTMLElement =>
      button.element.querySelector<HTMLElement>(
        `.${baseComponent.getClass("button__icon")},.${baseComponent.getClass("button__text")}`
      ) ?? button.element;

    // Whether the badge carries something to show. The badge component's own
    // rule (creation and setLabel both): a large badge exists to carry a
    // label, so an empty or zero one is not shown — a count of nothing is not
    // news — while the small dot is shape only (m3.material.io/components/
    // badges/specs has no empty large badge), so it always has its dot.
    const hasBadgeToShow = (badge: BadgeComponent): boolean =>
      badge.element.classList.contains(`${badge.getClass("badge")}--small`) ||
      !isEmptyBadgeLabel(badge.getContent());

    // Create the tab component with enhanced API
    const tab: TabComponent = {
      ...baseComponent,
      button,
      element: button.element,

      // Event methods: `this` is the tab the method is called on
      on<K extends keyof TabEvents>(event: K, handler: TabEvents[K]) {
        baseComponent.on(event, handler);
        return this;
      },

      off<K extends keyof TabEvents>(event: K, handler: TabEvents[K]) {
        baseComponent.off(event, handler);
        return this;
      },

      // Badge support. Undefined rather than null: `badge?: BadgeComponent`
      // is what the type says, and every read here is a truthiness check.
      badge: undefined as BadgeComponent | undefined,

      // Tab state methods
      getValue() {
        return button.getValue();
      },

      setValue(value) {
        const safeValue = value || "";
        button.setValue(safeValue);

        // Update accessibility attributes
        this.element.setAttribute(
          "id",
          tabIdFor(baseConfig.groupId ?? "", safeValue)
        );
        registerTab(this.element, baseConfig.groupId ?? "", safeValue);
        syncTabControls(this.element);
        announceBadge();

        return this;
      },

      activate() {
        this.element.classList.add(`${this.getClass("tab")}--active`);
        this.element.setAttribute("aria-selected", "true");

        // Dispatch event for screen readers
        const event = new CustomEvent("tab:activated", {
          bubbles: true,
          detail: { value: this.getValue() },
        });
        this.element.dispatchEvent(event);

        return this;
      },

      deactivate() {
        this.element.classList.remove(`${this.getClass("tab")}--active`);
        this.element.setAttribute("aria-selected", "false");
        return this;
      },

      isActive() {
        return this.element.classList.contains(
          `${this.getClass("tab")}--active`
        );
      },

      enable() {
        button.enable();
        this.element.removeAttribute("aria-disabled");
        return this;
      },

      disable() {
        button.disable();
        this.element.setAttribute("aria-disabled", "true");
        return this;
      },

      isDisabled() {
        return button.isDisabled();
      },

      setText(content) {
        button.setText(content);
        this.updateLayoutStyle();
        announceBadge();
        return this;
      },

      getText() {
        return button.getText();
      },

      setAriaLabel(label) {
        baseConfig.ariaLabel = label;
        announceBadge();
        return this;
      },

      setIcon(icon) {
        button.setIcon(icon);
        this.updateLayoutStyle();
        return this;
      },

      getIcon() {
        return button.getIcon();
      },

      // Badge methods
      setBadge(content) {
        if (!this.badge) {
          const badgeConfig = {
            label: content,
            standalone: false,
            target: badgeAnchor(),
            prefix: baseConfig.prefix,
            ...(baseConfig.badgeConfig || {}),
          };

          this.badge = createBadge(badgeConfig);
          // Its information is included in the tab's name, like a navigation
          // destination badge; it is not a second live status inside the tab.
          this.badge.element.setAttribute("aria-hidden", "true");
        } else {
          this.badge.setContent(content);
          // setContent settles a large badge's visibility from its label; the
          // unconditional show that stood here brought back the empty capsule
          // setBadge("") and setBadge(0) had just cleared. Only the dot badge,
          // whose content is not its label, still needs the show.
          if (hasBadgeToShow(this.badge)) {
            this.badge.show();
          }
        }

        // The presence attribute tells what shows: a cleared badge is no
        // badge on the tab, the same state hideBadge records.
        this.element.setAttribute(
          "data-has-badge",
          this.badge && hasBadgeToShow(this.badge) ? "true" : "false"
        );

        announceBadge();

        return this;
      },

      getBadge() {
        return this.badge ? this.badge.getContent() : "";
      },

      showBadge() {
        // What the badge itself would not show — an empty or zero label —
        // cannot be shown on the tab either: `<m-tab badge="">`, or the same
        // empty value declared again, takes this path through the element's
        // in-place update.
        if (this.badge && hasBadgeToShow(this.badge)) {
          this.badge.show();
          this.element.setAttribute("data-has-badge", "true");
        }
        announceBadge();
        return this;
      },

      hideBadge() {
        if (this.badge) {
          this.badge.hide();
          this.element.setAttribute("data-has-badge", "false");
        }
        announceBadge();
        return this;
      },

      getBadgeComponent() {
        return this.badge;
      },

      destroy() {
        if (this.badge) {
          this.badge.destroy();
        }

        if (button.destroy) {
          button.destroy();
        }

        baseComponent.lifecycle.destroy();
      },

      updateLayoutStyle() {
        const hasText = !!this.getText();
        const hasIcon = !!this.getIcon();
        let layoutClass = "";

        if (hasText && hasIcon) {
          layoutClass = TAB_LAYOUT.ICON_AND_TEXT;
        } else if (hasIcon) {
          layoutClass = TAB_LAYOUT.ICON_ONLY;
        } else {
          layoutClass = TAB_LAYOUT.TEXT_ONLY;
        }

        // Remove all existing layout classes
        Object.values(TAB_LAYOUT).forEach((layout) => {
          this.element.classList.remove(`${this.getClass("tab")}--${layout}`);
        });

        // Add the appropriate layout class
        this.element.classList.add(`${this.getClass("tab")}--${layoutClass}`);
        // An icon-only tab is named by `ariaLabel`; a visually hidden label names
        // the rest. What stood here could never set a name (icon-only means no
        // text) and removed the one `ariaLabel` gave.

        // The tab can lose or gain its icon: wrap what it holds now.
        const wrapper = this.badge?.wrapper;
        const anchor = badgeAnchor();
        if (wrapper && anchor !== this.element && wrapper.firstElementChild !== anchor) {
          wrapper.replaceWith(...wrapper.childNodes);
          this.badge?.attachTo(anchor);
        }
      },
    };

    // A badge is part of its tab's name, read after the label: m3's badge
    // accessibility page says "The accessibility label for a badge item will
    // be read after its navigation destination. Any numerical badges will
    // have their number read." The badge element is a role="status" live
    // region, and Chromium leaves live-region text out of an ancestor's
    // computed name — a badged tab measured as "Trips" alone — so the tab
    // names itself from the parts that make it and hides the nested status from
    // the accessibility tree. A dot contributes its accessible
    // label rather than rendered text. A hidden or empty counting badge adds
    // nothing: without one, an `ariaLabel` config keeps its attribute and a
    // plain tab keeps its content-derived name.
    const announceBadge = (): void => {
      const count = tab.badge?.isVisible()
        ? tab.badge.element.getAttribute("aria-label") || tab.badge.getContent() : "";
      const text = button.getText();
      const label = baseConfig.ariaLabel || text || button.getValue();
      const name = [label, count].filter(Boolean).join(", ");
      if (name !== text || baseConfig.ariaLabel) {
        tab.element.setAttribute("aria-label", name);
      } else {
        tab.element.removeAttribute("aria-label");
      }
    };

    // Add badge if specified in config
    if (baseConfig.badge !== undefined) {
      tab.setBadge(baseConfig.badge);
    }

    // Initialize layout style based on content
    tab.updateLayoutStyle();
    announceBadge();

    return tab;
  } catch (error) {
    console.error("Tab creation error:", error);
    throw new Error(`Failed to create tab: ${(error as Error).message}`);
  }
};
