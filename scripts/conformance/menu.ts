import type { MenuComponent, MenuConfig, MenuContent } from "../../src/components/menu/types";
import { fixtureEngine, type Case } from "./measure";
import { fieldProperties, interaction, part, runFieldFixture, type ReadState } from "./field-fixture";

type Config = {
  variant: "baseline" | "vertical" | "horizontal";
  color: "standard" | "vibrant";
  direction: "ltr" | "rtl";
  state: ReadState;
  selected?: boolean;
  grouped?: boolean;
  compact?: boolean;
  top?: boolean;
  submenu?: boolean;
  firstItemSupportingText?: boolean;
  group?: "menu-item";
  scope?: "supporting" | "submenu" | "with-leading-icon" | "with-trailing-icon";
  toggle?: true;
  focusIndicator?: true;
  ownedIconButton?: true;
  sectionLabel?: true;
  iconOnly?: true;
  trailingIcon?: true;
};

const mount: Case["mount"] = (mtrl,host,data) => {
  const {variant,color,direction,state,selected,grouped,compact,top,firstItemSupportingText,focusIndicator,ownedIconButton,sectionLabel,iconOnly,trailingIcon} = data as Config;
  const page = window as Window & { conformanceMenu?:MenuComponent };
  page.conformanceMenu?.destroy();
  document.documentElement.dir = direction;
  host.style.width = "400px";
  const icon='<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';
  const items:MenuContent[] = iconOnly
    ? [
        {id:"a",text:"",icon},
        {id:"b",text:"",icon},
        {id:"c",text:"",icon},
      ]
    : [
        ...(sectionLabel ? [{type:"section-label" as const,text:"Actions"}] : []),
        {id:"a",text:"First",icon,trailingIcon:trailingIcon?icon:undefined,shortcut:"⌘A",disabled:state==="disabled",supportingText:firstItemSupportingText?"Extra context":undefined},
        {id:"b",text:"Second",icon,supportingText:"Extra context"},
        {id:"c",text:"Third",icon},
        grouped ? {type:"gap"} : {type:"divider"},
        {id:"d",text:"Fourth",icon,hasSubmenu:true, submenu:[{id:"child",text:"Child"}]},
        {id:"e",text:"Last",icon},
      ];
  const create=mtrl.createMenu as unknown as (config:MenuConfig)=>MenuComponent;
  if (ownedIconButton) {
    const openerMount = document.createElement("div");
    openerMount.id = "menu-opener-mount";
    host.append(openerMount);
    page.conformanceMenu = create({
      opener: { kind: "icon-button", mount: openerMount, icon, label: "Actions", selected, disabled: state === "disabled" },
      variant, color, items, width: "240px", offset: 8, layer: top ? "top" : undefined,
    });
    return;
  }
  const opener = document.createElement("button");
  opener.id="menu-opener";
  opener.textContent="Actions";
  host.append(opener);
  // The focus driver Tabs into an already-open menu. Use its manual-open
  // mode so the opener's own blur dismissal does not close it during entry.
  const focusOptions = focusIndicator ? { manualOpen: true, closeOnEscape: false } : {};
  const menu=create({opener,variant,color,items,...(variant==="horizontal"?{}:{width:"240px"}),offset:8,dense:compact,openSubmenuOnHover:true,layer:top?"top":undefined,...focusOptions});
  page.conformanceMenu=menu;
  if (selected) menu.setSelected("a");
  if (focusIndicator) {
    // The pointer-open path floats focus to the surface. Start the Tab
    // drive at the opener instead, without focusing the measured item.
    menu.element.addEventListener("focus", () => opener.focus(), { once: true });
  }
  if (state!=="focus" || focusIndicator) menu.open(undefined,"mouse");
};

const menu=".mtrl-menu:not(.mtrl-menu--submenu)";
const item=".mtrl-menu__item[data-id='a']";
const parts = [
  part("item",item),part("root",menu),part("opener","#menu-opener"),part("childMenu",".mtrl-menu--submenu"),
  part("layer",item,"::before"),part("pressedLayer",`${item} > .mtrl-ripple > .mtrl-ripple-wave`),part("trailingCheck",item,"::after"),part("selectedMark",`${item} .mtrl-menu__item-checkmark`),
  part("icon",`${item} .mtrl-menu__item-icon`),part("label",`${item} .mtrl-menu__item-text`),
  part("iconSvg",`${item} .mtrl-menu__item-icon svg`),part("itemSupport",`${item} .mtrl-menu__item-supporting`),
  part("shortcut",`${item} .mtrl-menu__item-shortcut`),
  part("support",".mtrl-menu__item[data-id='b'] .mtrl-menu__item-supporting"),
  part("second",".mtrl-menu__item[data-id='b']"),part("third",".mtrl-menu__item[data-id='c']"),part("last",".mtrl-menu__item[data-id='e']"),
  part("submenu",".mtrl-menu__item[data-id='d']"),part("divider",".mtrl-menu__divider"),part("group",".mtrl-menu__group"),part("secondGroup",".mtrl-menu__group:nth-child(2)"),
  part("groupList",".mtrl-menu__group > ul"),
  part("submenuArrow",".mtrl-menu__item[data-id='d']","::after"),
  part("submenuLayer",".mtrl-menu__item[data-id='d']","::before"),
  part("sectionLabel",".mtrl-menu__section-label"),
];

const cases:Case[]=[];
// The menu transfers focus asynchronously. Tab gives the opener visible focus before it opens.
const tabKey = fixtureEngine() === "webkit" ? "Alt+Tab" : "Tab";
for (const [name,variant,color,grouped] of [
  ["baseline","baseline","standard",false],["standard","vertical","standard",false],
  ["vibrant","vertical","vibrant",false],["segmented","vertical","standard",true],
] as const) {
  const base:Config={variant,color,grouped,direction:"ltr",state:"rest"};
  const add=(id:string,config:Config,scheme:"light"|"dark"="light",density=0)=>{
    const state=config.state;
    const check=config.submenu ? [part("verifiedState",".mtrl-menu--submenu .mtrl-menu__item")] :
      state==="disabled" ? [part("verifiedState",item+".mtrl-menu__item--disabled")] : interaction("verifiedState",item,state);
    cases.push({id:`${name}/${id}`,mount,config,scheme,density,before:300,
      state:state==="focus"?"rest":state,keys:state==="focus"?[tabKey,"ArrowDown"]:undefined,
      properties:[...fieldProperties,"maxWidth"],parts:config.submenu?[part("hoverTarget",".mtrl-menu__item[data-id='d']"),...parts,...check]:[...parts,...check],
    });
  };
  for (const scheme of ["light","dark"] as const) for (const selected of [false,true]) {
    for (const state of ["rest","hover","focus","pressed","disabled"] as const) {
      add(`${scheme}/${selected ? "selected":"unselected"}/${state}`,{...base,state,selected},scheme);
    }
  }
  if (name==="standard" || name==="vibrant") {
    for (const selected of [false,true]) {
      for (const state of ["rest","hover","focus","pressed","disabled"] as const) {
        add(`coverage/${selected?"selected":"unselected"}/${state}`,{...base,state,selected,firstItemSupportingText:true});
      }
    }
  }
  for (const density of [-1,-2,-3]) add(`density/${density}`,base,"light",density);
  add("rtl",{...base,direction:"rtl"});
  add("compact",{...base,compact:true});
  add("top-layer",{...base,top:true});
  if(variant==="vertical") add("submenu-active",{...base,state:"hover",submenu:true});
}
const proofBase: Config = { variant: "baseline", color: "standard", direction: "ltr", state: "rest" };
// #1136: the dedicated trailing icon slot, on the measured item, one family
// per variant. The unselected-disabled and selected-disabled contexts stay
// separate cases: the pin gives the standard mappings on-surface and
// on-tertiary-container there, the vibrant one on-tertiary-container.
const trailingIconParts = [
  part("trailingIcon",`${item} .mtrl-menu__item-trailing-icon`),
  part("trailingIconSvg",`${item} .mtrl-menu__item-trailing-icon svg`),
];
for (const [name,variant,color] of [
  ["baseline","baseline","standard"],["standard","vertical","standard"],["vibrant","vertical","vibrant"],
] as const) {
  for (const selected of [false,true]) {
    for (const state of ["rest","hover","focus","pressed","disabled"] as const) {
      // A menu item is an li with aria-disabled, so the disabled state is
      // verified by its class, as the shared cases' own check does
      const check = state==="disabled"
        ? [part("verifiedState",item+".mtrl-menu__item--disabled")]
        : interaction("verifiedState",item,state);
      cases.push({
        id:`trailing-icon/${name}/${selected?"selected":"unselected"}/${state}`,
        mount,
        config:{variant,color,direction:"ltr",state,selected,trailingIcon:true},
        scheme:"light",density:0,before:300,
        state:state==="focus"?"rest":state,keys:state==="focus"?[tabKey,"ArrowDown"]:undefined,
        properties:[...fieldProperties,"maxWidth"],
        parts:[...parts,...trailingIconParts,...check],
      });
    }
  }
}
const proofParts = [part("root", menu), part("opener", "#menu-opener"), part("item", item),
  part("icon", `${item} .mtrl-menu__item-icon`), part("label", `${item} .mtrl-menu__item-text`),
  part("divider", ".mtrl-menu__divider")];
const label = part("label-text", `${item} .mtrl-menu__item-text`);
const supporting = part("supporting-text", `${item} .mtrl-menu__item-supporting`);
const trailingText = part("trailing-supporting-text", `${item} .mtrl-menu__item-shortcut`);
const submenuItem = ".mtrl-menu__item[data-id='d']";
const focusedItem = `${item}:focus-visible`;
for (const variant of ["baseline", "vertical"] as const) {
  cases.push({
    id: `probe-gap/${variant}/focus-indicator`,
    mount,
    config: { ...proofBase, variant, group: "menu-item", state: "focus", focusIndicator: true } satisfies Config,
    state: "focus",
    before: 300,
    stateProbe: { target: { selector: item, document: true } },
    parts: [...proofParts, part("container", focusedItem), part("verifiedState", focusedItem)],
  });
}
cases.push(
  {
    id: "probe-gap/surface/rest",
    mount,
    config: proofBase,
    before: 300,
    parts: [part("interactionTarget", item), ...proofParts],
    declaredGaps: [{
      part: "surface-tint-layer",
      reason: "The menu paints the surface-container fill on its root and applies a box shadow for elevation. It has no separate tint layer.",
      disposition: "fixture-gap",
    }],
  },
  { id: "probe-gap/item/typography", mount, config: { ...proofBase, group: "menu-item", firstItemSupportingText: true },
    before: 300, parts: [part("interactionTarget", item), ...proofParts, label, trailingText] },
  { id: "probe-gap/item/supporting", mount, config: { ...proofBase, group: "menu-item", scope: "supporting", firstItemSupportingText: true },
    before: 300, parts: [part("interactionTarget", item), ...proofParts, supporting] },
  { id: "probe-gap/submenu/rest", mount, config: { ...proofBase, scope: "submenu" },
    before: 300, parts: [part("interactionTarget", submenuItem), ...proofParts, part("chevron", submenuItem, "::after")] },
  { id: "probe-gap/item/selected-with-leading-icon", mount,
    config: { ...proofBase, group: "menu-item", scope: "with-leading-icon", selected: true, toggle: true },
    before: 300, stateProbe: { target: { selector: item, document: true }, selection: "selected",
      selectionMarker: { selector: `${item}.mtrl-menu__item--selected`, document: true } },
    parts: [...proofParts, part("trailing-icon", item, "::after")] },
);
const ownedOpener = ".mtrl-menu__opener--icon-button";
const ownedOpenerParts = [
  part("openerButton", ownedOpener),
  part("openerIcon", `${ownedOpener} .mtrl-menu__opener-icon`),
  part("openerLayer", ownedOpener, "::before"),
];
for (const color of ["standard", "vibrant"] as const) {
  for (const selected of [false, true]) {
    for (const state of ["rest", "hover", "focus", "pressed", "disabled"] as const) {
      cases.push({
        id: `owned-icon-button/${color}/${selected ? "selected" : "unselected"}/${state}`,
        mount,
        config: { variant: "vertical", color, direction: "ltr", state, selected, ownedIconButton: true },
        scheme: "light",
        density: 0,
        before: 300,
        state: state === "rest" || state === "disabled" ? state : state,
        ...(state === "hover" || state === "focus" || state === "pressed"
          ? { stateProbe: { target: { selector: ownedOpener, document: true } } }
          : {}),
        properties: [...fieldProperties, "maxWidth"],
        parts: [...ownedOpenerParts, ...interaction("verifiedState", ownedOpener, state)],
      });
    }
  }
}
for (const color of ["standard", "vibrant"] as const) {
  cases.push({
    id: `section-label/${color}/rest`,
    mount,
    config: { variant: "vertical", color, direction: "ltr", state: "rest", sectionLabel: true },
    scheme: "light",
    density: 0,
    before: 300,
    state: "rest",
    properties: [...fieldProperties, "maxWidth"],
    parts,
  });
}
for (const selected of [false, true]) {
  for (const state of ["rest", "hover", "focus", "pressed"] as const) {
    cases.push({
      id: `horizontal/${selected ? "selected" : "unselected"}/${state}`,
      mount,
      config: { variant: "horizontal", color: "standard", direction: "ltr", state, selected },
      scheme: "light",
      density: 0,
      before: 300,
      state: state === "focus" ? "rest" : state,
      keys: state === "focus" ? [tabKey, "ArrowDown"] : undefined,
      properties: [...fieldProperties, "maxWidth"],
      parts: [...parts, ...interaction("verifiedState", item, state)],
    });
  }
}
for (const selected of [false, true]) {
  cases.push({
    id: `horizontal-icon-only/${selected ? "selected" : "unselected"}/rest`,
    mount,
    config: { variant: "horizontal", color: "standard", direction: "ltr", state: "rest", selected, iconOnly: true },
    scheme: "light",
    density: 0,
    before: 300,
    state: "rest",
    properties: [...fieldProperties, "maxWidth"],
    parts,
  });
}
await runFieldFixture("menu",cases,id=>id.startsWith("owned-icon-button/")
  ? ["openerButton", "openerIcon"]
  : id.startsWith("section-label/")
    ? ["root", "opener", "item", "icon", "label", "divider", "sectionLabel"]
    : id.startsWith("horizontal-icon-only/")
      ? ["root", "opener", "item", "second", "icon"]
      : id.startsWith("horizontal/")
        ? ["root", "opener", "item", "icon", "label"]
        : ["root","opener","item","icon","label",...(id.startsWith("segmented")?["group","secondGroup"]:["divider"]),...(id.endsWith("submenu-active")?["childMenu"]:[]),
  ...(id === "probe-gap/item/typography" ? ["label-text", "trailing-supporting-text"] : []),
  ...(id === "probe-gap/item/supporting" ? ["supporting-text"] : []),
  ...(id === "probe-gap/submenu/rest" ? ["chevron"] : []),
  ...(id.endsWith("/focus-indicator") ? ["container"] : []),
  ...(id === "probe-gap/item/selected-with-leading-icon" ? ["trailing-icon"] : []),
  ...(id.startsWith("trailing-icon/") ? ["trailingIcon", "trailingIconSvg"] : [])]);
