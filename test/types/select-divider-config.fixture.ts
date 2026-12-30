// test/types/select-divider-config.fixture.ts
//
// Select dividers are opt-in: a caller that never uses them keeps today's
// SelectOption-only types for config, component and setOptions, while a caller
// whose options hold a divider gets the wider entry type, nested submenus
// included. Compiled under strict mode by `bun run tooling:check` via
// test/types/tsconfig.json.
import { createSelect } from "../../src";
import type { SelectComponent, SelectConfig, SelectOption, SelectOptionInput } from "../../src/components/select";

declare const config: SelectConfig;
const options: SelectOption[] = config.options ?? [];
const enabled = config.options?.filter((option) => !option.disabled);
void options;
void enabled;

declare const select: SelectComponent;
const adapter: SelectComponent["setOptions"] = (newOptions: SelectOption[]) => {
  void newOptions;
  return select;
};
void adapter;

const plain = createSelect({
  options: [
    { id: "small", text: "Small" },
    { id: "large", text: "Large" },
  ],
});
const plainComponent: SelectComponent = plain;
plain.setOptions([{ id: "medium", text: "Medium", disabled: true }]);
// @ts-expect-error a caller with no dividers keeps the SelectOption-only signature
plain.setOptions([{ type: "divider" }]);
void plainComponent;

const withDividers = createSelect({
  options: [
    { id: "small", text: "Small" },
    { type: "divider" },
    {
      id: "more",
      text: "More",
      hasSubmenu: true,
      submenu: [
        { id: "one", text: "One" },
        { type: "divider" },
        { id: "two", text: "Two" },
      ],
    },
  ],
});
withDividers.setOptions([
  { id: "a", text: "A" },
  { type: "divider", id: "size-group-separator" },
  { id: "b", text: "B" },
]);

const nestedOnly = createSelect({
  options: [
    {
      id: "more",
      text: "More",
      hasSubmenu: true,
      submenu: [
        { id: "one", text: "One" },
        { type: "divider" },
        { id: "two", text: "Two" },
      ],
    },
    { id: "plain", text: "Plain" },
  ],
});
nestedOnly.setOptions([
  {
    id: "more",
    text: "More",
    hasSubmenu: true,
    submenu: [{ type: "divider" }, { id: "one", text: "One" }],
  },
]);

const explicitConfig: SelectConfig<SelectOptionInput> = {
  options: [
    { id: "small", text: "Small" },
    { type: "divider" },
    { id: "large", text: "Large" },
  ],
};
const explicit = createSelect(explicitConfig);
explicit.setOptions([{ type: "divider" }, { id: "medium", text: "Medium" }]);

type FactoryConfig = Parameters<typeof createSelect>[0];
declare const factoryConfig: FactoryConfig;
const factoryOptions: SelectOption[] | undefined = factoryConfig.options;
void factoryOptions;
const factoryDivider: FactoryConfig = {
  // @ts-expect-error the reflected factory parameter does not opt into dividers
  options: [{ type: "divider" }],
};
void factoryDivider;

const plainParent: SelectOption = {
  id: "parent",
  text: "Parent",
  hasSubmenu: true,
  // @ts-expect-error SelectOption recurses over plain options only
  submenu: [{ type: "divider" }],
};
void plainParent;

const plainNestedConfig: SelectConfig = {
  options: [{
    id: "parent",
    text: "Parent",
    hasSubmenu: true,
    submenu: [{
      id: "child",
      text: "Child",
      hasSubmenu: true,
      // @ts-expect-error a plain config rejects dividers even at a deeper level
      submenu: [{ type: "divider" }],
    }],
  }],
};
void plainNestedConfig;
