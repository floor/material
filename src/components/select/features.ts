// src/components/select/features.ts
import { compat } from "../../compat/hooks";
import { processClassNames, type BaseComponentConfig } from "../../core/config/component";
import { composeTextField, type TextFieldFeature } from "../text-field/compose";
import { withCounter } from "../text-field/features/counter";
import { withLeadingIcon } from "../text-field/features/leading-icon";
import { withPrefixText } from "../text-field/features/prefix-text";
import { withSuffixText } from "../text-field/features/suffix-text";
import type { TextFieldConfig } from "../text-field/types";
import { createOnDemandMenu, type OnDemandMenu } from "../menu/on-demand";
import { MenuItem, MenuContent, MenuDivider, MenuPosition, MenuVariant } from "../menu/types";
import { MENU } from "../menu/inner";
import { SelectOption, SelectOptionInput, SelectDivider, SelectConfig, SelectComponent, BaseComponent } from "./types";
import { warnUnknownValue } from "../../core/utils/warn";
import { activeElementOf } from "../../core/dom/focus";
import { createPendingMenuKeys } from "../../core/dom/pending-keys";
import { getIcon } from "../../core/icons/registry";
import { PREFIX as DEFAULT_PREFIX } from "../../core/config";

const documentModality = new WeakMap<Document, { keyboard: boolean }>();

/**
 * Shared per-document input modality tracker (one capture listener pair per
 * Document, SSR-safe): distinguishes keyboard-driven focus (Tab, Enter/Space
 * activating a button that focuses the select) from pointer-driven focus.
 */
const modalityFor = (node: Node): { keyboard: boolean } => {
  const doc = node.ownerDocument;
  if (!doc) return { keyboard: false };
  let state = documentModality.get(doc);
  if (!state) {
    state = { keyboard: false };
    documentModality.set(doc, state);
    doc.addEventListener("keydown", () => { state!.keyboard = true; }, true);
    doc.addEventListener("pointerdown", () => { state!.keyboard = false; }, true);
  }
  return state;
};

/**
 * A density step the menu can apply. Anything else is ignored.
 * This stays in the select: importing it from the menu would pull the menu
 * into the select's initial script.
 */
const menuDensityStep = (value: unknown): 0 | -1 | -2 | -3 | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  const step = Number(value);
  return step === 0 || step === -1 || step === -2 || step === -3 ? step : undefined;
};

type WideConfig = SelectConfig<SelectOptionInput>;
type SelectableInput = Exclude<SelectOptionInput, SelectDivider>;

/**
 * The menu's density: the explicit step if one is given, on the option or the
 * select; else a compact field's dense step. The field's density does not move
 * the menu otherwise.
 */
export const menuDensityFor = (config: WideConfig, fieldDensity: string): 0 | -1 | -2 | -3 | undefined =>
  menuDensityStep(config.menu?.density ?? config.menuDensity) ?? (fieldDensity === "compact" ? -3 : undefined);

/** What a select carries for its API's setDensity, after the menu exists. */
export interface SelectMenuDensityOwner {
  selectMenuDensity?: (fieldDensity: string) => void;
}

/** What a select carries so a field-variant update can move the popup default. */
export interface SelectMenuVariantOwner {
  selectMenuVariant?: (fieldVariant: string) => void;
}

/**
 * Finds a selectable option by id anywhere in the option tree (top-level or
 * inside a `submenu`), skipping dividers and submenu-opener items.
 */
const findOption = (
  options: readonly SelectOptionInput[],
  id: string,
): SelectOption | undefined => {
  for (const opt of options) {
    if (!opt || isDivider(opt)) continue;
    if (!opt.hasSubmenu && opt.id === id) return plainOption(opt);
    if (Array.isArray(opt.submenu)) {
      const nested = findOption(opt.submenu, id);
      if (nested) return nested;
    }
  }
  return undefined;
};

/**
 * Clones the selectable option tree (excluding divider entries, cloning every
 * option object and nested `submenu` array) so callers inspecting
 * `getOptions()` cannot mutate internal state.
 */
const cloneOptions = (options: readonly SelectOptionInput[]): SelectOption[] =>
  options
    .filter((opt): opt is SelectableInput => !isDivider(opt))
    .map((opt): SelectOption => {
      if (!opt || typeof opt !== "object") return opt as SelectOption;
      return plainOption(opt, true);
    });

// A selected leaf normally has no submenu. If input supplied one anyway,
// expose a divider-free copy without changing the identity of ordinary leaves.
const plainOption = (option: SelectableInput, clone = false): SelectOption =>
  Array.isArray(option.submenu)
    ? { ...option, submenu: cloneOptions(option.submenu) }
    : (clone ? { ...option } : option) as SelectOption;

/**
 * Creates a text field for the select component
 * @param config - Select configuration
 * @returns Function that enhances a component with text field functionality
 */
export const withTextField =
  (config: WideConfig) =>
  <C extends object>(
    component: C,
  ): C & Required<Pick<BaseComponent, "element" | "textField">> => {
    // Get option text from value if provided
    let initialText = "";
    if (config.value) {
      const option = findOption(config.options || [], config.value);
      if (option) {
        initialText = option.text;
      }
    }

    // The field's own triangle, not SELECT_ICONS.DROPDOWN. Resolved once, here.
    const dropdownIcon = getIcon("expand-more",
      '<svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 0 24 24" width="24px" fill="currentColor"><path d="M0 0h24v24H0V0z" fill="none"/><path d="M7 10l5 5 5-5H7z"/></svg>');

    // The field is the TextField component's own variant and rendering:
    // filled (Expressive filled, the default), outlined (Expressive outlined),
    // or baseline (the baseline filled field). Select adds only the dropdown
    // arrow and popup behaviour, never a second set of field styles.
    const textField = composeTextField(
      {
        class: processClassNames((config as BaseComponentConfig).className || ""),
        label: config.label,
        variant: config.variant || "filled",
        density: config.density || "default",
        value: initialText,
        name: config.name,
        disabled: config.disabled,
        required: config.required,
        supportingText: config.supportingText,
        error: config.error,
        trailingIcon: dropdownIcon,
        readonly: true, // Make readonly since selection happens via menu
        // A select's field is always one line: rows and suggestions are not
        // composed for it, and these two keys keep app-wide text-field
        // defaults from turning it into a textarea.
        multiline: false,
        type: "text",
      } as TextFieldConfig & { multiline?: boolean },
      // Select exposes textField: TextFieldComponent, so its optional setters
      // must keep reaching these features. Rows and suggestions are not
      // reachable from that API and stay out.
      withLeadingIcon as unknown as TextFieldFeature,
      withPrefixText as unknown as TextFieldFeature,
      withSuffixText as unknown as TextFieldFeature,
      withCounter as unknown as TextFieldFeature,
      // The text field's finishing step: an onTrailingClick handler is the
      // trailing listener registered at creation, before any later listener.
      (textField, baseConfig) => {
        if (baseConfig.onTrailingClick) textField.on("trailing", baseConfig.onTrailingClick);
        return textField;
      },
    );

    // Add select-specific class
    textField.element.classList.add(`${config.prefix || DEFAULT_PREFIX}-select`);

    // Prevent typing in the input while keeping normal focus/visual behavior
    if (textField.input) {
      if (config.ariaLabel) textField.input.setAttribute("aria-label", config.ariaLabel);
      // `input` is HTMLInputElement | HTMLTextAreaElement, and
      // addEventListener over a union falls back to the EventTarget
      // signature, which types the event as a plain Event. Annotating the
      // parameter `KeyboardEvent` was the previous answer and is unsound:
      // under strictFunctionTypes a listener that requires a KeyboardEvent
      // cannot be registered where any Event may arrive. Narrowing the
      // receiver to their common HTMLElement picks the typed overload
      // instead, so `e` is a KeyboardEvent because the event name says so.
      const input: HTMLElement = textField.input;
      input.addEventListener("keydown", (e) => {
        // Allow navigation keys to propagate (they're handled by the menu)
        const allowedKeys = [
          "Tab",
          "Escape",
          "ArrowDown",
          "ArrowUp",
          "ArrowLeft",
          "ArrowRight",
          "Enter",
          " ",
          "Home",
          "End",
        ];
        if (!allowedKeys.includes(e.key)) {
          e.preventDefault();
        }
      });

      // Prevent paste
      textField.input.addEventListener("paste", (e) => {
        e.preventDefault();
      });

      // Prevent cut
      textField.input.addEventListener("cut", (e) => {
        e.preventDefault();
      });
    }

    return {
      ...component,
      element: textField.element,
      textField,
    };
  };

/**
 * Whether menu item data is a select option. Callers can replace the menu
 * items through `config.menu`, so the data is not known to be one.
 */
const isSelectOption = (value: unknown): value is SelectableInput =>
  typeof value === "object" &&
  value !== null &&
  !("type" in value && (value as { type?: unknown }).type === "divider") &&
  "id" in value &&
  "text" in value;

/**
 * Recursively processes select options to create menu items
 * Ensures all items have proper data structure
 * @param options The options to process
 * @returns Properly structured menu items
 */
/**
 * A divider rather than an option.
 *
 * Written as a guard rather than inline: `"type" in option && ...` narrows the
 * branch it is true in, but leaves the union intact in the branch after it,
 * so every field read below would still see MenuDivider.
 */
const isDivider = (option: SelectOptionInput | MenuDivider): option is SelectDivider | MenuDivider =>
  typeof option === "object" && option !== null && "type" in option && option.type === "divider";

const processMenuItems = (
  options: Array<SelectOptionInput | MenuDivider>
): MenuContent[] => {
  return options.map((option): MenuContent => {
    if (isDivider(option)) {
      return option; // Just pass dividers through
    }

    // Create a basic menu item
    const menuItem: MenuItem = {
      id: option.id.toString(), // Convert to string to match MenuItem type
      text: option.text,
      icon: option.icon,
      disabled: option.disabled,
      hasSubmenu: false,
      data: option,
    };

    // If this option has a submenu, process those items recursively
    if (option.hasSubmenu && Array.isArray(option.submenu)) {
      menuItem.hasSubmenu = true;
      menuItem.submenu = processMenuItems(option.submenu) as MenuItem[];
    }

    return menuItem;
  });
};

/**
 * The field's keyboard focus ring and the input modality it follows: shown
 * only on keyboard focus, while the menu is closed, not disabled and not
 * baseline. Shared by listbox (combobox) and menu-button (submenu) selects.
 */
const setupKeyboardFocus = (
  textField: NonNullable<BaseComponent["textField"]>,
  menu: OnDemandMenu,
  prefix: string,
): {
  keyboard: () => boolean;
  onKey: () => void;
} => {
  const input = textField.input as HTMLInputElement;
  const field = textField.element;
  const keyboardFocusClass = `${prefix}-select--keyboard-focus`;
  const docModality = modalityFor(input);
  let keyboard = false;
  let pointer = false;
  let focused = false;
  let windowBlurred = false;
  let boundMenu: HTMLElement | null = null;
  const baseline = (): boolean =>
    Array.from(field.classList).some((name) => name.endsWith("-text-field--baseline"));
  const sync = (): void => {
    field.classList.toggle(
      keyboardFocusClass,
      focused && keyboard && !menu.isOpen() && !input.disabled && !baseline(),
    );
  };
  const markPointer = (): void => {
    pointer = true;
    keyboard = false;
    docModality.keyboard = false;
    sync();
  };
  const bindMenuPointer = (): void => {
    if (boundMenu === menu.element) return;
    boundMenu = menu.element;
    boundMenu.addEventListener("pointerdown", markPointer);
    boundMenu.addEventListener("mousedown", markPointer);
  };

  field.addEventListener("pointerdown", markPointer);
  field.addEventListener("mousedown", markPointer);
  field.addEventListener("click", () => {
    keyboard = false;
    sync();
  });
  input.addEventListener("focus", () => {
    if (windowBlurred) {
      windowBlurred = false;
      focused = true;
      sync();
      return;
    }
    focused = true;
    keyboard = !pointer && docModality.keyboard;
    pointer = false;
    sync();
  });
  // When the browser window itself blurs, the input stays activeElement: keep
  // `keyboard` so returning to the window preserves the pre-switch modality.
  input.addEventListener("blur", (e: FocusEvent) => {
    if (activeElementOf(input) === input) {
      windowBlurred = true;
      focused = false;
      sync();
      return;
    }
    windowBlurred = false;
    const next = e.relatedTarget as Node | null;
    const leaving = !field.contains(next) && !menu.element.contains(next);
    focused = false;
    keyboard = false;
    if (leaving) pointer = false;
    sync();
  });
  menu.on("open", () => {
    bindMenuPointer();
    sync();
  });
  menu.on("close", sync);
  menu.whenReady(bindMenuPointer);

  return {
    keyboard: () => keyboard,
    onKey: () => {
      pointer = false;
      keyboard = true;
      docModality.keyboard = true;
      sync();
    },
  };
};

/**
 * Makes the select's input a select-only combobox over the menu's listbox
 * (WAI-ARIA Authoring Practices, "Select-Only Combobox"). Focus never leaves
 * the input: the active option is marked with a class and named by
 * aria-activedescendant, and every key is handled here.
 */
const setupCombobox = (
  component: BaseComponent,
  textField: NonNullable<BaseComponent["textField"]>,
  menu: OnDemandMenu,
  state: { options: SelectOptionInput[]; selectedOption: SelectOption | null },
  choose: (option: SelectableInput, originalEvent?: Event) => void,
  prefix: string,
): void => {
  const input = textField.input as HTMLInputElement;
  const field = textField.element;
  const activeClass = `${prefix}-menu__item--active`;
  // The active option reached by a key, which draws the focus ring: focus
  // stays in the input, so :focus-visible cannot mark it, and a pointer
  // opening or a hover must not draw one.
  const keyboardClass = `${prefix}-menu__item--keyboard-active`;
  const ring = setupKeyboardFocus(textField, menu, prefix);
  const TYPEAHEAD_DELAY = 500;
  const PAGE = 10;

  input.setAttribute("role", "combobox");
  input.setAttribute("aria-haspopup", "listbox");
  input.setAttribute("aria-expanded", "false");

  let active: HTMLElement | null = null;
  // `open` fires before the menu is positioned, and `positioned` fires while
  // the menu is still `scaleY(0)`. `scrollIntoView` reads that collapsed box
  // and parks the option above the popup. The opening scroll uses the
  // option's layout position, which the scale does not move.
  let positioned = false;
  let pending: "selected" | "first" | "last" = "selected";
  let buffer = "";
  let lastTyped = 0;
  let connected = false;
  let queued: KeyboardEvent[] = [];

  const options = (): HTMLElement[] =>
    Array.from(menu.element.querySelectorAll<HTMLElement>('[role="option"]'));
  // An option that is not rendered (display: none, its own or an ancestor's)
  // cannot take focus either, so it is not a stop; a DOM without checkVisibility
  // keeps every option, which is how the listbox behaved before.
  const enabled = (): HTMLElement[] =>
    options().filter(
      (option) =>
        option.getAttribute("aria-disabled") !== "true" && option.checkVisibility?.() !== false,
    );
  const optionFor = (element: HTMLElement | null): SelectableInput | undefined =>
    element
      ? state.options.find(
          (option): option is SelectableInput =>
            !isDivider(option) && String(option.id) === element.getAttribute("data-id"),
        )
      : undefined;

  // The option's top inside the scrolling list. `offsetTop` is layout, so the
  // menu's opening scale does not change it. When the list is not the
  // option's offset parent, both are measured from the same ancestor and the
  // difference is the option's place in the list.
  const revealInList = (option: HTMLElement): void => {
    const list = option.closest<HTMLElement>('[role="listbox"]');
    if (!list) return;
    const top = option.offsetParent === list || option.offsetParent !== list.offsetParent
      ? option.offsetTop
      : option.offsetTop - list.offsetTop;
    const bottom = top + option.offsetHeight;
    const visible = list.clientHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + visible) list.scrollTop = bottom - visible;
  };

  const setActive = (element: HTMLElement | null, scroll = false): void => {
    active = element;
    options().forEach((option) => {
      option.classList.toggle(activeClass, option === element);
      option.classList.toggle(keyboardClass, option === element && ring.keyboard());
    });
    if (element) {
      input.setAttribute("aria-activedescendant", element.id);
      if (scroll) {
        if (positioned) element.scrollIntoView?.({ block: "nearest" });
        else revealInList(element);
      }
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  };

  // Where the active option starts when the listbox opens
  const placeActive = (): void => {
    const list = enabled();
    if (!list.length) {
      setActive(null);
      return;
    }
    if (pending === "first") setActive(list[0]);
    else if (pending === "last") setActive(list[list.length - 1]);
    else {
      const selectedId = state.selectedOption ? String(state.selectedOption.id) : null;
      const selected = list.find((option) => option.getAttribute("data-id") === selectedId);
      setActive(selectedId ? selected ?? null : list[0]);
    }
    // The listbox can arrive after the menu was positioned. Place it then
    // too; the `positioned` listener covers the ordinary open.
    if (positioned && active) revealInList(active);
  };

  const open = (start: "selected" | "first" | "last", event?: Event): void => {
    pending = start;
    menu.open(event, "keyboard");
  };

  const close = (event?: Event): void => {
    // A key that closes this opening ends its replay immediately.
    queued = [];
    // Focus is already on the input, and after Tab it has moved on
    menu.close(event, false);
  };

  // Select the active option and close
  const commit = (event?: Event): void => {
    const option = active && enabled().includes(active) ? optionFor(active) : undefined;
    if (option) choose(option, event);
    close(event);
  };

  const move = (index: number): void => {
    const list = enabled();
    if (!list.length) return;
    setActive(list[Math.max(0, Math.min(index, list.length - 1))], true);
  };

  // Typing moves to the next option starting with what was typed
  const typeahead = (key: string, time: number): boolean => {
    lastTyped = time;
    buffer += key.toLowerCase();
    const list = enabled();
    const start = active ? list.indexOf(active) + (buffer.length === 1 ? 1 : 0) : 0;
    const ordered = [...list.slice(start), ...list.slice(0, start)];
    const match = ordered.find((option) =>
      (option.textContent || "").trim().toLowerCase().startsWith(buffer),
    );
    if (match) setActive(match, true);
    return !!match;
  };

  // Establish the starting option before handling keys received during load.
  const connect = (): void => {
    if (connected || !menu.isOpen()) return;
    const list = menu.element.querySelector('[role="listbox"]');
    if (!list) return;
    connected = true;
    if (list.id) input.setAttribute("aria-controls", list.id);
    placeActive();
    const opening = queued;
    for (const event of opening) {
      if (queued !== opening) return;
      handleKeydown(event);
    }
    if (queued === opening) queued = [];
  };

  // The menu renders its listbox when it is created; until its chunk arrives
  // the stand-in has none, and whenReady places instead
  const place = (): void => {
    connect();
    if (menu.isOpen() && !connected) setTimeout(connect, 0);
  };

  menu.on("open", () => {
    positioned = false;
    input.setAttribute("aria-expanded", "true");
    place();
  });

  menu.on("positioned", () => {
    positioned = true;
    if (active) revealInList(active);
  });

  // The real menu replaces the stand-in when its chunk arrives: the listbox,
  // and not the placeholder, is what aria-controls and the active option name
  menu.whenReady(place);

  menu.on("close", () => {
    positioned = false;
    connected = false;
    queued = [];
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-controls");
    setActive(null);
    pending = "selected";
  });

  function handleKeydown(e: KeyboardEvent): void {
    if (input.disabled) return;
    // A key is the keyboard: whatever it does below, an option it marks is
    // keyboard-reached, and the pointer paths below clear this again.
    ring.onKey();
    const isOpen = menu.isOpen();
    const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (isOpen && !connected && (printable || /^(Arrow(Down|Up)|Page(Down|Up)|Home|End|Enter| )$/.test(e.key))) {
      e.preventDefault();
      queued.push(e);
      return;
    }
    // The interval follows the original key presses, including during replay.
    if (buffer && e.timeStamp - lastTyped >= TYPEAHEAD_DELAY) buffer = "";
    const list = enabled();
    const index = active ? list.indexOf(active) : -1;

    if (e.altKey && e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) open("selected", e);
      return;
    }
    if (e.altKey && e.key === "ArrowUp") {
      e.preventDefault();
      if (isOpen) commit(e);
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (!isOpen) open("selected", e);
        else move(index + 1);
        return;
      case "ArrowUp":
        e.preventDefault();
        if (!isOpen) open("selected", e);
        else move(index - 1);
        return;
      case "Home":
        e.preventDefault();
        if (!isOpen) open("first", e);
        else move(0);
        return;
      case "End":
        e.preventDefault();
        if (!isOpen) open("last", e);
        else move(list.length - 1);
        return;
      case "PageDown":
        if (!isOpen) return;
        e.preventDefault();
        move(index + PAGE);
        return;
      case "PageUp":
        if (!isOpen) return;
        e.preventDefault();
        move(index - PAGE);
        return;
      case "Enter":
        e.preventDefault();
        // A held Enter repeats. Only the first press opens or chooses; a
        // repeat must not choose and then reopen the listbox.
        if (e.repeat) return;
        if (isOpen) commit(e);
        else open("selected", e);
        return;
      case "Escape":
        if (!isOpen) return;
        e.preventDefault();
        close(e);
        return;
      case "Tab":
        if (connected) commit(e);
        else if (isOpen) close(e);
        return;
      default:
        break;
    }

    // Space selects, unless it continues a search already being typed
    if (e.key === " " && !buffer) {
      e.preventDefault();
      if (isOpen) commit(e);
      else open("selected", e);
      return;
    }

    if (printable) {
      e.preventDefault();
      if (!isOpen) open("selected", e);
      if (!menu.isOpen()) return;
      if (!connected) queued.push(e);
      else if (isOpen) typeahead(e.key, e.timeStamp);
      else {
        // A loaded listbox first opens on the selected option. Its opening
        // letter moves the active option in the next task, if still open.
        const opening = queued;
        setTimeout(() => {
          if (queued === opening) typeahead(e.key, e.timeStamp);
        }, 0);
      }
    }
  }
  input.addEventListener("keydown", handleKeydown);

  // A press anywhere on the field, its label or icon included, puts focus on
  // the combobox, as a native select does
  field.addEventListener("mousedown", (e: MouseEvent) => {
    if (input.disabled || menu.element.contains(e.target as Node) || e.target === input) return;
    e.preventDefault();
    input.focus();
  });

  // A press on the field opens or closes the listbox; a press inside the
  // listbox is the option's own
  field.addEventListener("click", (e: MouseEvent) => {
    if (input.disabled || menu.element.contains(e.target as Node)) return;
    if (menu.isOpen()) close(e);
    else open("selected", e);
  });

  // Focus leaving the select closes the listbox without choosing. A
  // top-layer listbox is beside the field rather than inside it. An open
  // listbox also closes on a window switch, as on any other focus loss; the
  // ring's focus handler keeps `keyboard` so the ring returns with the window.
  input.addEventListener("blur", (e: FocusEvent) => {
    if (activeElementOf(input) === input) {
      if (menu.isOpen()) close(e);
      return;
    }
    const next = e.relatedTarget as Node | null;
    const leaving = !field.contains(next) && !menu.element.contains(next);
    if (menu.isOpen() && (!connected || leaving)) close(e);
  });
};

/**
 * Creates a menu for the select component
 * @param config - Select configuration
 * @returns Function that enhances a component with menu functionality
 */
export const withMenu =
  (config: WideConfig, getComponent: () => SelectComponent) =>
  // Without a text field the component comes back without menu and select
  <C extends BaseComponent>(component: C): C & Pick<BaseComponent, typeof MENU | "select"> => {
    if (!component.textField) {
      console.warn("Cannot add menu: text field not found");
      return component;
    }
    const textField = component.textField;

    // Initialize state
    const state = {
      options: config.options || [],
      selectedOption: null as SelectOption | null,
    };

    // Find initial selected option
    if (config.value) {
      state.selectedOption = findOption(state.options, config.value) ?? null;
    }

    // Convert options to menu items with proper recursive processing
    const menuItems = processMenuItems(state.options);
    // The caller's own items replace the select's, as they did when the menu
    // was created with them (`menu` is typed without items, and spread into
    // the menu's configuration all the same)
    const initialItems = (config.menu as { items?: MenuContent[] } | undefined)?.items ?? menuItems;

    // A select whose options are flat is a WAI-ARIA select-only combobox: the
    // input keeps focus and owns the keyboard, and the popup is a listbox whose
    // active option the input points at. Options with submenus cannot live in a
    // listbox, so such a select stays a menu button.
    const listbox = !state.options.some((option) => !isDivider(option) && option.hasSubmenu);

    const prefix = config.prefix || DEFAULT_PREFIX;
    const menuClass = `${prefix}-select__menu`;
    // The popup follows the field: the baseline variant defaults to the
    // baseline menu (SurfaceContainer at Level2 with CornerExtraSmall, and the
    // baseline rows), and every other variant to the menu's expressive surface.
    // An explicit popupSurface wins over that default, and an explicit
    // menu.variant wins over both (the spread below comes after the default).
    // (Owner decision 2026-12-14: the former default, a baseline surface under
    // expressive items, was a hybrid no Material design has.)
    const explicitPopupSurface = config.popupSurface !== undefined;
    const baselineSurfaceFor = (fieldVariant: string | undefined): boolean =>
      explicitPopupSurface
        ? config.popupSurface === "baseline"
        : fieldVariant === "baseline";
    let baselineSurface = baselineSurfaceFor(config.variant);
    // The select shows a leading check unless the caller turns it off. A menu
    // on its own stays unmarked. menu-density is the menu's scale, not the
    // field's density. The menu option may carry the step as a string, so it
    // is read here and not spread through. The caller's class stays, and the
    // select cap is added beside it: the measurement clone copies that class.
    const {
      class: callerClass,
      density: _menuOptionDensity,
      selectedIndicator: menuOptionIndicator,
      ...menuRest
    } = (config.menu ?? {}) as NonNullable<WideConfig["menu"]> & { class?: string };
    const explicitMenuVariant = menuRest.variant !== undefined;
    const menuRootClassFor = (baseline: boolean, variant: MenuVariant | undefined): string =>
      [
        variant === "baseline" ? `${menuClass} ${menuClass}--baseline-surface` : menuClass,
        callerClass,
        `${prefix}-menu--select`,
      ].filter((name): name is string => !!name).join(" ");
    const menuVariant = menuRest.variant ?? (baselineSurface ? "baseline" : undefined);
    const menuRootClass = menuRootClassFor(baselineSurface, menuVariant);
    const menuDensity = menuDensityFor(config, config.density || "default");
    const selectedIndicator = menuOptionIndicator ?? config.selectedIndicator ?? "check";
    const pending = listbox
      ? null
      : createPendingMenuKeys(textField.input, (event: Event) => {
          menu.close(event, false);
        }, { getPopup: (): HTMLElement => menu.element });
    // One settings object, kept: a density set after creation and before the
    // first open is what the menu is created with.
    const menuSettings = {
      opener: component.textField,
      // Placed against the field, not the root: the supporting text row sits
      // under it
      positionTarget: component.textField.field,
      position: (config.placement || "bottom-start") as MenuPosition,
      width: "100%",
      class: menuRootClass,
      closeOnSelect: true,
      closeOnClickOutside: true,
      closeOnEscape: true,
      closeOnResize: true,
      offset: 0,
      container: component.element,
      ...(config.layer ? { layer: config.layer } : {}),
      ...(listbox ? { manualOpen: true, listbox: true, closeOnEscape: false } : {}),
      ...(pending ? { takePendingKeys: pending.take } : {}),
      // The baseline look is the rows too, not the surface alone; an
      // explicit menu variant is the caller's, and comes after it.
      ...(baselineSurface ? { variant: "baseline" as const } : {}),
      ...menuRest,
      selectedIndicator,
      ...(menuDensity === undefined ? {} : { density: menuDensity }),
      prepareSurface: compat?.select(component.element, config),
    };
    const menu = createOnDemandMenu(menuSettings, initialItems);
    if (pending) {
      menu.on("close", pending.take);
      const { destroy } = menu;
      menu.destroy = () => {
        pending.take();
        destroy();
      };
    }
    // The field's compact density carries into the menu; an explicit menu step
    // wins. Called by the API's setDensity, and read here for the first menu.
    const applyMenuDensity = (fieldDensity: string): void => {
      const step = menuDensityFor(config, fieldDensity);
      if (step === undefined) delete menuSettings.density;
      else menuSettings.density = step;
      const element = menu.element;
      if (step === -1 || step === -2 || step === -3) element.setAttribute("density", String(step));
      else element.removeAttribute("density");
    };

    // The popup default follows a live field-variant change too (the element's
    // variant attribute/property). An explicit popupSurface or menu.variant is
    // the caller's and stays fixed. Before the first open this changes the
    // settings the menu will be created with; once the menu exists it moves
    // the variant classes in place.
    const applyMenuVariant = (fieldVariant: string): void => {
      if (explicitPopupSurface || explicitMenuVariant) return;
      const baseline = baselineSurfaceFor(fieldVariant);
      if (baseline === baselineSurface) return;
      baselineSurface = baseline;
      menuSettings.variant = baseline ? "baseline" : "vertical";
      menuSettings.class = menuRootClassFor(baseline, baseline ? "baseline" : undefined);
      const syncClasses = (): void => {
        const element = menu.element;
        element.classList.toggle(`${prefix}-menu--vertical`, !baseline);
        element.classList.toggle(`${menuClass}--baseline-surface`, baseline);
        element.classList.toggle(`${prefix}-menu--vibrant`, !baseline && menuRest.color === "vibrant");
      };
      menu.whenReady(syncClasses);
    };

    // The pointer and the focus that precede a first open start the menu's
    // chunk, so it arrives with the gesture that opens the listbox
    const preload = (): void => menu.preload();
    textField.element.addEventListener("pointerdown", preload, { once: true, passive: true });
    textField.input.addEventListener("focus", preload, { once: true });

    // Selecting an option, by pointer or by key
    const choose = (input: SelectableInput, originalEvent?: Event) => {
      const option = plainOption(input);
      state.selectedOption = option;

      // Update text field
      textField.setValue(option.text);

      // Update the selected state in the menu
      menu.setSelected(option.id);

      // Emit change event
      if (component.emit) {
        component.emit("change", {
          select: getComponent(),
          value: state.selectedOption?.id || null,
          text: option.text,
          option,
          originalEvent,
        });
      }
    };

    // Handle menu selection
    menu.on("select", (event) => {
      // Safely access data properties with proper type checking
      if (!event.item || event.item.hasSubmenu) {
        return; // Skip processing for submenu items
      }

      // Safely extract the option data and validate it
      const option = event.item.data;
      if (!isSelectOption(option)) {
        console.warn(
          "Invalid menu selection: missing required data properties",
        );
        return;
      }

      choose(option, event.originalEvent);
    });

    if (listbox) {
      setupCombobox(component, textField, menu, state, choose, config.prefix || DEFAULT_PREFIX);
    } else {
      const ring = setupKeyboardFocus(textField, menu, config.prefix || DEFAULT_PREFIX);
      // Add keyboard event listener for text field (menu-button selects only)
      textField.element.addEventListener("keydown", (e) => {
        if (textField.input.disabled) return;
        ring.onKey();

        // Handle keyboard-based open
        if (
          (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") &&
          !menu.isOpen()
        ) {
          e.preventDefault();

          // Open menu with keyboard interaction. The open event is emitted from
          // the menu's own open handler below, for every way of opening.
          pending?.start();
          menu.open(e, "keyboard");
        } else if (e.key === "Escape" && menu.isOpen()) {
          e.preventDefault();
          menu.close(e);
        }
      });
    }

    // Update text field styling when menu opens/closes
    menu.on("open", () => {
      // open was emitted only on the keyboard path, so opening by click or by
      // open() reported nothing, while close fired for every path. Emit it here,
      // beside close, so each opening is reported exactly once.
      if (component.emit) {
        component.emit("open", {
          select: getComponent(),
          originalEvent: null,
        });
      }

      // Add open class to the select component
      textField.element.classList.add(
        `${config.prefix || DEFAULT_PREFIX}-select--open`,
      );

      // Add focused class to the text field
      const PREFIX = config.prefix || DEFAULT_PREFIX;
      textField.element.classList.add(`${PREFIX}-text-field--focused`);

      // If using the filled variant, we need to add focus styles
      if (
        textField.element.classList.contains(
          `${PREFIX}-text-field--filled`,
        )
      ) {
        textField.element.classList.add(
          `${PREFIX}-text-field--filled-focused`,
        );
      }
    });

    menu.on("close", (event) => {
      // Remove open class from the select component
      textField.element.classList.remove(
        `${config.prefix || DEFAULT_PREFIX}-select--open`,
      );

      // Let focus restoration happen naturally via the anchor component
      // Just update styling based on actual focus state with a small delay
      setTimeout(() => {
        const PREFIX = config.prefix || DEFAULT_PREFIX;
        const active = activeElementOf(textField.element);
        const isFocused =
          active === textField.input || textField.element.contains(active);

        // Update styling based on actual focus state
        if (isFocused) {
          textField.element.classList.add(
            `${PREFIX}-text-field--focused`,
          );
          if (
            textField.element.classList.contains(
              `${PREFIX}-text-field--filled`,
            )
          ) {
            textField.element.classList.add(
              `${PREFIX}-text-field--filled-focused`,
            );
          }
        } else {
          textField.element.classList.remove(
            `${PREFIX}-text-field--focused`,
          );
          if (
            textField.element.classList.contains(
              `${PREFIX}-text-field--filled`,
            )
          ) {
            textField.element.classList.remove(
              `${PREFIX}-text-field--filled-focused`,
            );
          }
        }
      }, 10);

      // Emit close event
      if (component.emit) {
        component.emit("close", {
          select: getComponent(),
          originalEvent: event.originalEvent,
        });
      }
    });

    // Handle special case for showing selected item in menu
    const markSelectedMenuItem = () => {
      if (!state.selectedOption) return;
      menu.setSelected(state.selectedOption.id);
    };

    // Mark selected item when menu opens
    menu.on("open", () => {
      setTimeout(markSelectedMenuItem, 50);
    });

    // Expose select API
    return {
      ...component,
      [MENU]: menu,
      // The menu's density follows the field's, and an explicit step wins.
      selectMenuDensity: applyMenuDensity,
      // The popup's variant follows the field's variant unless the caller set one.
      selectMenuVariant: applyMenuVariant,

      // Select controller
      select: {
        getValue: () => state.selectedOption?.id || null,

        setValue: (value) => {
          // Handle null/undefined/empty string as clear
          if (value === null || value === undefined || value === "") {
            state.selectedOption = null;
            textField.setValue("");
            menu.setSelected(null);
            return component;
          }

          const option = findOption(state.options, value);
          if (option && "text" in option) {
            state.selectedOption = option;
            textField.setValue(option.text);
            menu.setSelected(option.id);
            return component;
          }

          // A value no option carries clears the selection, the same as
          // native `<select>` setting selectedIndex = -1. This used to keep
          // the previous selection and say nothing, so a typo left the select
          // showing a value the caller had not asked for. Silently,
          // as native `<select>`: a programmatic change emits no `change`.
          state.selectedOption = null;
          textField.setValue("");
          menu.setSelected(null);
          warnUnknownValue("select", value);
          return component;
        },

        clear: () => {
          state.selectedOption = null;
          textField.setValue("");
          menu.setSelected(null);
          return component;
        },

        getText: () => state.selectedOption?.text || "",

        getSelectedOption: () => state.selectedOption,

        getOptions: () => cloneOptions(state.options),

        setOptions: (options) => {
          state.options = options;

          const menuItems = processMenuItems(options);
          menu.setItems(menuItems);

          // If previously selected option is no longer available, clear selection
          const selected = state.selectedOption;
          if (
            selected &&
            !findOption(options, selected.id)
          ) {
            state.selectedOption = null;
            textField.setValue("");
          }

          return component;
        },

        open: (
          event?: Event,
          interactionType: "mouse" | "keyboard" = "mouse",
        ) => {
          if (interactionType === "keyboard" && !menu.isOpen()) pending?.start();
          menu.open(event, interactionType);
          return component;
        },

        close: (event?: Event) => {
          menu.close(event);
          return component;
        },

        isOpen: () => menu.isOpen(),
      },
    };
  };
