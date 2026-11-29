import { PREFIX } from "../core/config";
import { SNACKBAR_CLASSES } from "../components/snackbar/constants";
import { registerAppearanceCompat } from "./hooks";

function uses316Appearance(element: Element, prefix: string): boolean {
  for (let node: Element | null = element; node;) {
    if (node.getAttribute("data-material-compat") === "3.16") {
      return element.ownerDocument.defaultView?.getComputedStyle?.(element)
        .getPropertyValue(`--${prefix}-compat-316`).trim() === "1";
    }
    node = node.assignedSlot ?? node.parentElement ?? (node.getRootNode() as ShadowRoot).host ?? null;
  }
  return false;
}

function carryAppearance(source: HTMLElement, surface: HTMLElement, prefix: string): (() => void) | undefined {
  const name = `--${prefix}-compat-316`;
  const mode = getComputedStyle(source).getPropertyValue(name).trim();
  if (!mode) return;
  const previous = surface.style.getPropertyValue(name);
  surface.style.setProperty(name, mode);
  return () => {
    if (previous) surface.style.setProperty(name, previous);
    else surface.style.removeProperty(name);
  };
}

const portals = new WeakMap<HTMLElement, () => void>();
const snackbarPrefixes = new WeakMap<HTMLElement, string>();
const dialAnchors = new WeakMap<HTMLElement, HTMLElement>();
const dialOptions = new WeakMap<HTMLElement, string | null>();

registerAppearanceCompat({
  caret(target, surface, arrow, config) {
    if (config.caret !== undefined) return arrow;
    const prefix = config.prefix || PREFIX;
    if (!uses316Appearance(target, prefix)) {
      arrow?.remove();
      return null;
    }
    if (arrow) return arrow;
    const marker = surface.ownerDocument.createElement("div");
    marker.className = `${prefix}-tooltip__arrow`;
    marker.setAttribute("aria-hidden", "true");
    surface.append(marker);
    return marker;
  },
  dialAnchor(dialog, anchor) {
    dialAnchors.set(dialog, anchor);
  },
  dial(dialog, spring, animate) {
    if (!animate) return;
    const explicit = dialOptions.has(dialog) ? dialOptions.get(dialog) : spring;
    if (explicit === "default-spatial" || explicit === "fast-spatial") return;
    dialog.toggleAttribute("data-default-dial-spring", uses316Appearance(dialAnchors.get(dialog) ?? dialog, "mtrl"));
  },
  dialOption(dialog, spring) {
    dialOptions.set(dialog, spring);
  },
  select(source, menu, config) {
    if (config.popupSurface === "baseline" || config.popupSurface === "expressive"
      || config.menu?.variant !== undefined || config.menu?.color !== undefined) return;
    const prefix = config.prefix || "mtrl";
    let restore: (() => void) | undefined;
    menu.on("open", () => menu.whenReady(() => {
      if (!menu.isOpen()) return;
      menu.element.classList.add(`${prefix}-select__menu--inherited-surface`);
      if (config.menu?.container) {
        restore?.();
        restore = carryAppearance(source, menu.element, prefix);
      }
    }));
  },
  list(root, tone, rowSpacing) {
    if (tone === "surface") root.classList.add(`${PREFIX}-list--tone-surface`);
    if (rowSpacing === "uniform") root.classList.add(`${PREFIX}-list--row-spacing-uniform`);
  },
  cardRipple(root, ripple, refuse) {
    let suspended = false;
    const beforePress = () => {
      const inZone = uses316Appearance(root, PREFIX);
      if (inZone === suspended) return;
      suspended = inZone;
      if (inZone) {
        ripple.unmount(root);
      } else {
        // Keep the card's child-action and disabled checks after the ripple.
        root.removeEventListener("pointerdown", refuse);
        ripple.mount(root);
        root.addEventListener("pointerdown", refuse);
      }
    };
    // Factory cards can be detached at creation and can move between zones.
    root.addEventListener("pointerdown", beforePress, true);
    return () => root.removeEventListener("pointerdown", beforePress, true);
  },
  snackbar(surface, button, config) {
    if (config.compactClose !== undefined) return;
    const prefix = config.prefix || PREFIX;
    snackbarPrefixes.set(surface, prefix);
    button.classList.add(`${prefix}-${SNACKBAR_CLASSES.CLOSE}--compat`);
  },
  carry(surface) {
    const prefix = snackbarPrefixes.get(surface);
    if (!prefix || portals.has(surface) || !surface.isConnected) return;
    const restore = carryAppearance(surface, surface, prefix);
    if (restore) portals.set(surface, restore);
  },
  clear(surface) {
    portals.get(surface)?.();
    portals.delete(surface);
  },
});
