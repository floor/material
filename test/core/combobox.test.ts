import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { connectCombobox } from "../../src/core/combobox";

function fixture(filter?: (item: string, query: string) => boolean) {
  const { window } = new JSDOM("<input><div id=list></div><div id=status></div>");
  const doc = window.document;
  const input = doc.querySelector("input")!;
  const list = doc.getElementById("list")!;
  const status = doc.getElementById("status")!;
  const commits: string[] = [];
  const combo = connectCombobox({
    input, list, status, filter,
    items: ["Apple", "Apricot", "Pear", "<b>Banana</b>"],
    text: item => item,
    disabled: item => item === "Apple",
    commit: item => commits.push(item),
    show: () => { list.hidden = false; },
    hide: () => { list.hidden = true; },
  });
  const key = (key: string) => input.dispatchEvent(new window.KeyboardEvent("keydown", { key, cancelable: true }));
  const edit = (value: string) => {
    input.value = value;
    input.dispatchEvent(new window.Event("input"));
  };
  input.focus();
  return { input, list, status, key, edit, commits, combo, window };
}

test("filters in order, preserves matching nodes and skips disabled options", () => {
  const { input, list, edit, key, commits } = fixture();
  const apricot = list.children[1];
  expect(list.querySelector("b")).toBeNull();
  edit("AP");
  expect(list.children).toHaveLength(2);
  expect(list.children[1]).toBe(apricot);
  expect(key("ArrowDown")).toBe(false);
  expect(input.getAttribute("aria-activedescendant")).toBe(apricot.id);
  for (const editKey of ["Home", "End", "ArrowLeft", "ArrowRight"]) expect(key(editKey)).toBe(true);
  expect(key("Enter")).toBe(false);
  expect(commits).toEqual(["Apricot"]);
  expect(list.hidden).toBe(true);
  expect(input.hasAttribute("aria-activedescendant")).toBe(false);
  expect(key("Enter")).toBe(true);
});

test("custom filtering, empty results and dismissal preserve free text", () => {
  const { input, list, edit, key, commits, status } = fixture((item, query) => item.endsWith(query));
  edit("ear");
  expect(list.textContent).toBe("Pear");
  key("ArrowUp");
  expect(key("Tab")).toBe(true);
  expect(commits).toEqual([]);
  expect(input.value).toBe("ear");
  edit("other");
  expect(status.textContent).toBe("No results");
  expect(list.children).toHaveLength(0);
  expect(key("Escape")).toBe(false);
  expect(input.value).toBe("other");
});

test("composition, replacement and teardown cannot commit a stale result", () => {
  const { window, input, edit, key, commits, combo } = fixture();
  key("ArrowDown");
  input.dispatchEvent(new window.CompositionEvent("compositionstart"));
  edit("pe");
  expect(key("Enter")).toBe(true);
  input.dispatchEvent(new window.CompositionEvent("compositionend"));
  key("ArrowDown");
  input.value = "replacement";
  key("Enter");
  combo.destroy();
  edit("ap");
  expect(key("ArrowDown")).toBe(true);
  expect(commits).toEqual([]);
});
