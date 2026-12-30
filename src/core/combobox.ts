import { PREFIX } from "./config";
import { isImeComposing } from "./dom/ime";
/** Editable, single-selection listbox. The host owns the input value and popup layout. */
export interface ComboboxOptions<T> {
  input: HTMLInputElement;
  list: HTMLElement;
  status: HTMLElement;
  items: readonly T[];
  text: (item: T) => string;
  disabled: (item: T) => boolean;
  filter?: (item: T, query: string) => boolean;
  commit: (item: T) => void;
  show: () => void;
  hide: () => void;
}

const limit = 50;
let sequence = 0;

export function connectCombobox<T>(options: ComboboxOptions<T>) {
  const { input, list, status, items, text, disabled, filter, commit, show, hide } = options;
  const labels = items.map(text);
  const folded = filter ? [] : labels.map(label => label.toLowerCase());
  const id = list.id = `${PREFIX}-options-${++sequence}`;
  list.setAttribute("role", "listbox");
  status.setAttribute("role", "status");
  const rows = new Map<number, HTMLElement>();
  let visible: number[] = [];
  let active = -1;
  let open = false;
  let composing = false;
  let committing = false;
  let completedQuery = "";

  function highlight(index: number) {
    if (active >= 0) rows.get(active)?.setAttribute("aria-selected", "false");
    active = index;
    if (index < 0) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    const row = rows.get(index)!;
    row.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", row.id);
    row.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }

  function close() {
    if (!open) return;
    open = false;
    highlight(-1);
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-controls");
    status.textContent = "";
    hide();
  }

  function update() {
    if (committing || composing || input.disabled || input.readOnly || !input.matches(":focus")) return;
    const query = input.value;
    completedQuery = query;
    const lower = query.toLowerCase();
    const next: number[] = [];
    let count = 0;
    for (let i = 0; i < items.length; i++) {
      if (filter ? filter(items[i], query) : folded[i].includes(lower)) {
        if (++count <= limit) next.push(i);
      }
    }
    highlight(-1);
    if (!open) {
      show();
      open = true;
      input.setAttribute("aria-expanded", "true");
      input.setAttribute("aria-controls", id);
    }
    // Keep at most one window of rows. Retain the same nodes across overlapping queries.
    const keep = new Set(next);
    for (const [index, row] of rows) if (!keep.has(index)) {
      row.remove();
      rows.delete(index);
    }
    let before = list.firstElementChild;
    for (const index of next) {
      let row = rows.get(index);
      if (!row) {
        row = list.ownerDocument.createElement("div");
        row.id = `${id}-${index}`;
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", "false");
        if (disabled(items[index])) row.setAttribute("aria-disabled", "true");
        row.textContent = labels[index];
        rows.set(index, row);
      }
      if (row === before) before = before.nextElementSibling;
      else list.insertBefore(row, before);
    }
    visible = next;
    list.scrollTop = 0;
    const message = count > limit ? `Showing ${limit} of ${count}, type to narrow`
      : count ? `${count} result${count === 1 ? "" : "s"}` : "No results";
    if (message !== status.textContent) status.textContent = message;
    status.toggleAttribute("data-brief", count > 0 && count <= limit);
  }

  function accept(index: number) {
    if (input.value !== completedQuery) return close();
    if (!open || composing || input.disabled || input.readOnly || index < 0 || disabled(items[index])) return;
    close();
    committing = true;
    try { commit(items[index]); } finally { committing = false; }
  }

  function move(direction: -1 | 1) {
    if (!open) update();
    if (!open) return;
    const start = active < 0 && direction < 0 ? visible.length : visible.indexOf(active);
    for (let at = start + direction; at >= 0 && at < visible.length; at += direction) {
      if (!disabled(items[visible[at]])) return highlight(visible[at]);
    }
  }

  function key(event: KeyboardEvent) {
    if (composing || isImeComposing(event) || event.defaultPrevented ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || input.readOnly || input.disabled) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (open && completedQuery !== input.value) update();
      move(event.key === "ArrowDown" ? 1 : -1);
    } else if (open && event.key === "Enter" && active >= 0) {
      event.preventDefault();
      accept(active);
    } else if (open && event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Tab" || event.key === "Enter") close();
  }

  const events = new input.ownerDocument.defaultView!.AbortController();
  const { signal } = events;
  input.addEventListener("keydown", key, { signal });
  input.addEventListener("focus", update, { signal });
  input.addEventListener("click", () => { if (!open) update(); }, { signal });
  input.addEventListener("input", event => { if (!isImeComposing(event as InputEvent)) update(); }, { signal });
  input.addEventListener("blur", close, { signal });
  input.addEventListener("compositionstart", () => { composing = true; close(); }, { signal });
  input.addEventListener("compositionend", () => { composing = false; update(); }, { signal });
  list.addEventListener("mousedown", event => event.preventDefault(), { signal });
  list.addEventListener("click", event => {
    for (const [index, row] of rows) if (row === event.target) return accept(index);
  }, { signal });
  return { update, close, move, destroy() { events.abort(); close(); } };
}
