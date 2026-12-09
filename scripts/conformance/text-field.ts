import type { MenuComponent, MenuConfig } from "../../src/components/menu/types";
import type { TextFieldComponent, TextFieldConfig } from "../../src/components/text-field/types";
import type { Case } from "./measure";
import { fieldProperties, interaction, part, runFieldFixture, type ReadState } from "./field-fixture";

type Data = { variant:"filled"|"outlined"; direction:"ltr"|"rtl"; state:ReadState; error?:boolean; compact?:boolean; populated?:boolean; multiline?:boolean; decorative?:boolean; withoutIcons?:boolean; withoutAffixes?:boolean; labelWidth?:string; scope?:"popup"|"populated"; group?:"menu-item"; toggle?:boolean; selected?:boolean; paintedLabel?:boolean };

const mount: Case["mount"] = (mtrl,host,data) => {
  const {variant,direction,state,error,compact,populated,multiline,decorative,withoutIcons,withoutAffixes,labelWidth,scope,selected,paintedLabel} = data as Data;
  const page = window as Window & { fieldPopup?: MenuComponent };
  page.fieldPopup?.destroy();
  document.documentElement.dir = direction;
  host.style.width = "360px";
  host.style.display = "block";
  const icon = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';
  const create = mtrl.createTextField as unknown as (config:TextFieldConfig)=>TextFieldComponent;
  const field = create({
    variant, type:multiline?"multiline":"text", density:compact?"compact":"default",
    ...(scope === "popup"
      ? { ariaLabel: "Email address" }
      : { label: "Email address", supportingText: "Enter a valid address" }),
    placeholder:"name@example.com", error, disabled:state==="disabled", value:populated?"example@site.com":undefined,
    ...(!withoutIcons && { leadingIcon:icon, trailingIcon:icon, trailingIconLabel:decorative?undefined:"Clear" }),
    ...(!withoutAffixes && { prefixText:"+", suffixText:".com" }),
    maxLength:30, required:true,
  });
  host.append(field.element);
  if (labelWidth) {
    const label = field.element.querySelector<HTMLElement>(".mtrl-text-field__label");
    if (!label) throw new Error("Missing label for notch measurement");
    label.style.width = labelWidth;
  }
  const input = field.element.querySelector<HTMLInputElement|HTMLTextAreaElement>(".mtrl-text-field__input");
  if (!input || input.disabled !== (state==="disabled") || !input.required) throw new Error("Incorrect field state");
  if (paintedLabel) {
    // The outlined label's transform scales the painted type. Computed font-size
    // stays the resting size, so copy the scaled size and line height onto a
    // part the matrix can read without changing the label other rows measure.
    const label = field.element.querySelector<HTMLElement>(".mtrl-text-field__label");
    if (!label) throw new Error("Missing label for painted metrics");
    const style = getComputedStyle(label);
    const matrix = new DOMMatrixReadOnly(style.transform);
    const scale = Math.hypot(matrix.a, matrix.b);
    const size = Number.parseFloat(style.fontSize);
    const line = Number.parseFloat(style.lineHeight);
    if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(size) || !Number.isFinite(line)) {
      throw new Error("Outlined label scale is not measurable");
    }
    const probe = document.createElement("span");
    probe.dataset.paintedLabel = "";
    probe.textContent = label.textContent;
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = `position:absolute;inset:auto;visibility:hidden;pointer-events:none;font-size:${size * scale}px;line-height:${line * scale}px`;
    host.append(probe);
  }
  if (scope === "popup") {
    // Fixture composition: an editable TextField anchors the stock Menu.
    const createMenu = mtrl.createMenu as unknown as (config: MenuConfig) => MenuComponent;
    const menu = createMenu({
      opener: input, variant: "vertical", width: "240px",
      items: [
        { id: "suggestion", text: "example@site.com" },
        { type: "divider" },
        { id: "another", text: "example@sample.org", hasSubmenu: true, submenu: [{ id: "child", text: "Child" }] },
      ],
    });
    if (selected) menu.setSelected("suggestion");
    menu.open(undefined, "mouse");
    page.fieldPopup = menu;
  }
};

const input=".mtrl-text-field__input";
const field=".mtrl-text-field__field";
const parts = [
  part("input",input), part("field",field), part("root",".mtrl-text-field"),
  part("indicator",field,"::before"), part("label",".mtrl-text-field__label"),
  part("placeholder",input,"::placeholder"),part("outline",".mtrl-text-field__outline-leading"),
  part("outlineEnd",".mtrl-text-field__outline-trailing"),part("notch",".mtrl-text-field__outline-notch"),
  part("helper",".mtrl-text-field__helper"),part("counter",".mtrl-text-field__counter"),part("support",".mtrl-text-field__supporting"),
  part("leading",".mtrl-text-field__leading-icon"),part("leadingIcon",".mtrl-text-field__leading-icon svg"),
  part("trailing",".mtrl-text-field__trailing-icon"),part("trailingTarget",".mtrl-text-field__trailing-icon","::after"),part("trailingIcon",".mtrl-text-field__trailing-icon svg"),
  part("prefix",".mtrl-text-field__prefix"),part("suffix",".mtrl-text-field__suffix"),part("required",".mtrl-text-field__required"),
];
const cases: Case[] = [];
for (const variant of ["filled","outlined"] as const) {
  const base:Data = {variant,direction:"ltr",state:"rest"};
  const add = (id:string, config:Data, scheme:"light"|"dark"="light",density=0) => cases.push({
    id:`${variant}/${id}`,mount,config,scheme,density,state:config.state,
    focusTarget:config.state==="focus"?input:undefined,
    properties:[...fieldProperties,"webkitTextFillColor"],
    parts:[...parts,...interaction("verifiedState",input,config.state)],
  });
  for (const scheme of ["light","dark"] as const) {
    for (const state of ["rest","hover","focus","disabled"] as const) {
      add(`${scheme}/${state}`,{...base,state},scheme);
      if (state!=="disabled") add(`${scheme}/error-${state}`,{...base,state,error:true},scheme);
    }
    add(`${scheme}/populated`,{...base,populated:true},scheme);
  }
  // A populated input exposes the painted text in each interaction state.
  for (const state of ["rest","hover","focus","disabled"] as const) {
    add(`coverage/${state}`,{...base,state,populated:true});
    if (state!=="disabled") add(`coverage/error-${state}`,{...base,state,error:true,populated:true});
  }
  add("coverage/no-icons",{
    ...base,withoutIcons:true,withoutAffixes:true,populated:true,
    // A fractional box exercises notch rounding independently of platform font metrics.
    labelWidth:variant==="outlined"?"120.625px":undefined,
  });
  add("coverage/with-icons",{...base,withoutAffixes:true,populated:true});
  if (variant === "outlined") {
    cases.push({
      id: "outlined/coverage/populated-label",
      mount,
      config: { ...base, populated: true, paintedLabel: true },
      properties: fieldProperties,
      parts: [...parts, part("paintedLabel", "[data-painted-label]")],
    });
  }
  if (variant === "filled") {
    cases.push({
      id: "filled/target/no-icons",
      mount,
      config: { ...base, withoutIcons: true, withoutAffixes: true },
      parts: [{ ...part("input", input), centredHitHeight: true }, ...parts.slice(1)],
    });
  }
  for (const density of [-1,-2,-3]) add(`density/${density}`,base,"light",density);
  add("compact",{...base,compact:true});
  add("rtl",{...base,direction:"rtl"});
  add("multiline",{...base,multiline:true,populated:true});
  add("decorative",{...base,decorative:true});
  const target=".mtrl-text-field__trailing-icon--button";
  cases.push({
    id:`${variant}/trailing-focus`,mount,config:base,state:"focus",focusTarget:target,
    properties:fieldProperties,parts:[...parts,part("verifiedState",target+":focus-visible")],
  });
}
const popup = ".mtrl-menu:not(.mtrl-menu--submenu)";
const suggestion = `${popup} .mtrl-menu__item[data-id="suggestion"]`;
const paintProperties = [...fieldProperties, "backgroundImage", "content"];
for (const variant of ["filled", "outlined"] as const) {
  const base: Data = { variant, direction: "ltr", state: "rest" };
  const namedFieldParts = [
    ...parts, part("supporting-text", ".mtrl-text-field__helper"),
    part("label-text", ".mtrl-text-field__label"),
    part("container", variant === "filled" ? input : ".mtrl-text-field__outline-leading"),
  ];
  cases.push({
    id: `${variant}/probe/field rest`, mount, config: base, properties: fieldProperties, parts: namedFieldParts,
  });
  cases.push({
    id: `${variant}/probe/populated`, mount, config: { ...base, populated: true, scope: "populated" },
    properties: fieldProperties, parts: namedFieldParts,
  });
  if (variant === "filled") {
    for (const error of [false, true]) cases.push({
      id: `${variant}/probe/${error ? "error-" : ""}hover`, mount, state: "hover",
      config: { ...base, state: "hover", error },
      // The layer is a gradient drawn on the actual input.
      properties: [...fieldProperties, "backgroundImage"],
      parts: [...namedFieldParts, part("state-layer", input)],
      stateProbe: { target: { selector: input } },
    });
  }
  for (const group of [undefined, "menu-item"] as const) {
    for (const selected of group ? [undefined, true] as const : [undefined] as const) {
      const row = group ? suggestion : popup;
      cases.push({
        id: `${variant}/probe/popup${group ? "/item" : ""}${selected ? "/selected" : ""}`,
        mount, config: { ...base, scope: "popup", group, ...(selected && { toggle: true, selected }) },
        properties: fieldProperties, parts: [
          part("input", input), part("popup", popup), part("container", row),
          ...(group
            ? [part("label-text", `${suggestion} .mtrl-menu__item-text`)]
            : [
                part("divider", `${popup} .mtrl-menu__divider`),
                part("submenuArrow", `${popup} .mtrl-menu__item[data-id="another"]`, "::after"),
              ]),
        ],
        stateProbe: {
          target: { selector: input },
          marker: { selector: selected ? `${suggestion}.mtrl-menu__item--selected` : popup, document: true },
        },
      });
    }
  }
  cases.push({
    id: `${variant}/probe/popup-tint/rest`, mount, config: { ...base, scope: "popup" },
    properties: paintProperties,
    parts: [
      part("input", input), part("popup", popup), part("container", popup),
      part("popupBefore", popup, "::before"), part("popupAfter", popup, "::after"),
    ],
    stateProbe: { target: { selector: input }, marker: { selector: popup, document: true } },
    declaredGaps: [{
      part: "surface-tint-layer",
      reason: "The suggestion menu paints its surface fill and elevation directly, with no separate tint layer.",
      disposition: "literal",
    }],
  });
  if (variant === "outlined") {
    for (const error of [false, true]) cases.push({
      id: `outlined/probe/hover-paint/${error ? "error" : "normal"}`, mount, state: "hover",
      config: { ...base, state: "hover", error },
      properties: paintProperties,
      parts: [...namedFieldParts, part("fieldAfter", field, "::after"), ...interaction("verifiedState", input, "hover")],
      stateProbe: { target: { selector: input } },
      declaredGaps: [{
        part: "state-layer",
        reason: "The outlined field keeps a transparent input and paints hover through outline and label colours. It draws no hover state layer.",
        disposition: "literal",
      }],
    });
  }
}

await runFieldFixture("text-field", cases, id => {
  if (id.includes("/probe/popup")) {
    return ["input", "popup", "container", ...(id.includes("/item") ? ["label-text"] : [])];
  }
  return ["root", "field", "input", "label", "helper",
    ...(id.endsWith("/no-icons") ? [] : ["leadingIcon", "trailingIcon"]),
    ...(id.startsWith("outlined") ? ["outline", "notch"] : []),
    ...(id.endsWith("/populated-label") ? ["paintedLabel"] : []),
  ];
}, true);
