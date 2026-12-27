import type { TextFieldComponent, TextFieldConfig } from "../../src/components/text-field/types";
import type { Case } from "./measure";
import {
  textFieldBaselineCases,
  textFieldBaselineSuffix,
  textFieldBaselineVariantCases,
  textFieldBaselineVariantSuffix,
} from "./text-field-baseline";
import { fieldProperties, interaction, part, runFieldFixture, type ReadState } from "./field-fixture";

type Data = { variant:"filled"|"outlined"|"baseline"; direction:"ltr"|"rtl"; state:ReadState; error?:boolean; compact?:boolean; populated?:boolean; multiline?:boolean; decorative?:boolean; withoutIcons?:boolean; withoutAffixes?:boolean; labelWidth?:string; scope?:"populated"; paintedLabel?:boolean; focusOffset?:boolean; compatCss?:string; suggestions?:boolean };

const mount: Case["mount"] = (mtrl,host,data) => {
  const {variant,direction,state,error,compact,populated,multiline,decorative,withoutIcons,withoutAffixes,labelWidth,paintedLabel,focusOffset,compatCss,suggestions} = data as Data;
  host.removeAttribute("data-material-compat");
  if (compatCss !== undefined) {
    if (!compatCss) throw new Error("Build the 3.16 stylesheet before measuring Text Field Baseline");
    host.setAttribute("data-material-compat", "3.16");
    const sheet = document.createElement("style");
    sheet.textContent = compatCss;
    host.append(sheet);
  }
  document.documentElement.dir = direction;
  host.style.width = "360px";
  host.style.display = "block";
  const icon = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';
  const create = mtrl.createTextField as unknown as (config:TextFieldConfig)=>TextFieldComponent;
  const field = create({
    variant, type:multiline?"multiline":"text", density:compact?"compact":"default",
    label: "Email address", supportingText: "Enter a valid address",
    placeholder:"name@example.com", error, disabled:state==="disabled", value:populated?"example@site.com":undefined,
    ...(!withoutIcons && { leadingIcon:icon, trailingIcon:icon, trailingIconLabel:decorative?undefined:"Clear" }),
    ...(!withoutAffixes && { prefixText:"+", suffixText:".com" }),
    maxLength:30, required:true,
    suggestions: suggestions ? ["One", "Two"] : undefined,
  });
  host.append(field.element);
  if (suggestions) field.input.focus();
  if (labelWidth) {
    const label = field.element.querySelector<HTMLElement>(".mtrl-text-field__label");
    if (!label) throw new Error("Missing label for notch measurement");
    label.style.width = labelWidth;
  }
  const input = field.element.querySelector<HTMLInputElement|HTMLTextAreaElement>(".mtrl-text-field__input");
  if (!input || input.disabled !== (state==="disabled") || !input.required) throw new Error("Incorrect field state");
  if (paintedLabel) {
    // The floated label's transform scales the painted type. Computed font-size
    // stays the resting size, so copy the scaled size, line height and tracking
    // along with the actual label's weight and family onto a part the matrix
    // can read without changing the label other rows measure.
    const label = field.element.querySelector<HTMLElement>(".mtrl-text-field__label");
    if (!label) throw new Error("Missing label for painted metrics");
    const style = getComputedStyle(label);
    const matrix = new DOMMatrixReadOnly(style.transform);
    const scale = Math.hypot(matrix.a, matrix.b);
    const size = Number.parseFloat(style.fontSize);
    const line = Number.parseFloat(style.lineHeight);
    const tracking = style.letterSpacing === "normal" ? 0 : Number.parseFloat(style.letterSpacing);
    if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(size) || !Number.isFinite(line) || !Number.isFinite(tracking)) {
      throw new Error("Populated label scale is not measurable");
    }
    const probe = document.createElement("span");
    probe.dataset.paintedLabel = "";
    probe.textContent = label.textContent;
    probe.setAttribute("aria-hidden", "true");
    const painted = (value: number) => Math.round(value * scale * 1000) / 1000;
    probe.style.cssText = `position:absolute;inset:auto;visibility:hidden;pointer-events:none;font-family:${style.fontFamily};font-weight:${style.fontWeight};font-size:${painted(size)}px;line-height:${painted(line)}px;letter-spacing:${painted(tracking)}px`;
    host.append(probe);
  }
  if (focusOffset) {
    // Outlined focus draws its indicator as an inward border on the outline
    // rather than a CSS outline. Measure the signed distance from the field's
    // outer top edge to the painted inner top edge of the straight top border:
    // Expressive paints one continuous ring on the notch segment (2px focus),
    // the 3.16 baseline routes the notched three-segment trailing border
    // (3px focus). A flush inward border yields the negative border width.
    const probe = document.createElement("span");
    probe.dataset.focusOffset = "";
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:absolute;inset:auto;width:1px;height:1px;visibility:hidden;pointer-events:none;outline:0 solid transparent";
    host.append(probe);
    const sync = () => {
      if (!field.element.isConnected) return;
      const fieldEl = field.element.querySelector<HTMLElement>(".mtrl-text-field__field");
      const trailing = field.element.querySelector<HTMLElement>(".mtrl-text-field__outline-trailing");
      const ring = field.element.querySelector<HTMLElement>(".mtrl-text-field__outline-notch");
      const segment = trailing && getComputedStyle(trailing).display !== "none" ? trailing : ring;
      if (!fieldEl || !segment) throw new Error("Missing field or outline ring segment for focus offset");
      const fieldRect = fieldEl.getBoundingClientRect();
      const segRect = segment.getBoundingClientRect();
      const borderTop = Number.parseFloat(getComputedStyle(segment).borderTopWidth);
      if (!Number.isFinite(borderTop) || borderTop <= 0) return;
      const signedOffset = Math.round((fieldRect.top - (segRect.top + borderTop)) * 100) / 100;
      probe.style.outlineOffset = `${signedOffset}px`;
    };
    sync();
    input.addEventListener("focus", () => {
      sync();
      requestAnimationFrame(sync);
    });
    new MutationObserver(sync).observe(field.element, { attributes: true, attributeFilter: ["class"] });
  }
};

const input=".mtrl-text-field__input";
const field=".mtrl-text-field__field";
// The Expressive outlined field draws its container as one continuous ring on
// the notch element; the legacy 3.16 opt-in and baseline routing keep the
// three segments, with the leading segment as the outline part.
const outlineSelector = (variant: "filled" | "outlined", legacy = false): string =>
  variant === "outlined" && !legacy ? ".mtrl-text-field__outline-notch" : ".mtrl-text-field__outline-leading";
const partsFor = (variant: "filled" | "outlined", legacy = false) => [
  part("input",input), part("field",field), part("root",".mtrl-text-field"),
  part("indicator",field,"::before"), part("label",".mtrl-text-field__label"),
  part("placeholder",input,"::placeholder"),part("outline",outlineSelector(variant, legacy)),
  part("outlineEnd",".mtrl-text-field__outline-trailing"),part("notch",".mtrl-text-field__outline-notch"),
  part("helper",".mtrl-text-field__helper"),part("counter",".mtrl-text-field__counter"),part("support",".mtrl-text-field__supporting"),
  part("leading",".mtrl-text-field__leading-icon"),part("leadingIcon",".mtrl-text-field__leading-icon svg"),
  part("trailing",".mtrl-text-field__trailing-icon"),part("trailingTarget",".mtrl-text-field__trailing-icon","::after"),part("trailingIcon",".mtrl-text-field__trailing-icon svg"),
  part("prefix",".mtrl-text-field__prefix"),part("suffix",".mtrl-text-field__suffix"),part("required",".mtrl-text-field__required"),
];
const cases: Case[] = [];
for (const variant of ["filled","outlined"] as const) {
  const base:Data = {variant,direction:"ltr",state:"rest"};
  const parts = partsFor(variant);
  const add = (id:string, config:Data, scheme:"light"|"dark"="light",density=0) => cases.push({
    id:`${variant}/${id}`,mount,config,scheme,density,state:config.state,
    focusTarget:config.state==="focus"?input:undefined,
    properties:[...fieldProperties,"webkitTextFillColor"],
    parts:[...parts,...interaction("verifiedState",input,config.state)],
  });
  cases.push({
    id: `${variant}/suggestions`, mount, config: { ...base, suggestions: true },
    keys: ["ArrowDown"], properties: fieldProperties,
    parts: [...parts, part("suggestions", ".mtrl-text-field__suggestions"),
      part("verifiedState", '.mtrl-text-field__suggestions [aria-selected="true"]')],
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
    const withFocusOffset = variant === "outlined" && state === "focus";
    cases.push({
      id: `${variant}/coverage/${state}`,
      mount,
      config: { ...base, state, populated: true, ...(withFocusOffset && { focusOffset: true }) },
      scheme: "light",
      density: 0,
      state,
      focusTarget: state === "focus" ? input : undefined,
      properties: [...fieldProperties, "webkitTextFillColor"],
      parts: [...parts, ...(withFocusOffset ? [part("focusOffset", "[data-focus-offset]")] : []), ...interaction("verifiedState", input, state)],
    });
    if (state!=="disabled") add(`coverage/error-${state}`,{...base,state,error:true,populated:true});
  }
  add("coverage/no-icons",{
    ...base,withoutIcons:true,withoutAffixes:true,populated:true,
    // A fractional box exercises notch rounding independently of platform font metrics.
    labelWidth:variant==="outlined"?"120.625px":undefined,
  });
  add("coverage/with-icons",{...base,withoutAffixes:true,populated:true});
  cases.push({
    id: `${variant}/coverage/populated-label`,
    mount,
    config: { ...base, populated: true, paintedLabel: true },
    properties: fieldProperties,
    parts: [...parts, part("paintedLabel", "[data-painted-label]")],
  });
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
const paintProperties = [...fieldProperties, "backgroundImage", "content"];
for (const variant of ["filled", "outlined"] as const) {
  const base: Data = { variant, direction: "ltr", state: "rest" };
  const parts = partsFor(variant);
  const namedFieldParts = [
    ...parts, part("supporting-text", ".mtrl-text-field__helper"),
    part("label-text", ".mtrl-text-field__label"),
    part("container", variant === "filled" ? input : outlineSelector(variant)),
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
  if (variant === "outlined") {
    for (const error of [false, true]) cases.push({
      id: `outlined/probe/hover-paint/${error ? "error" : "normal"}`, mount, state: "hover",
      config: { ...base, state: "hover", error },
      properties: paintProperties,
      // The Expressive outlined field paints the on-surface 8% hover layer
      // on the input over the transparent container; the error-hover pair
      // draws no normal hover layer.
      parts: [...namedFieldParts, part("state-layer", input), ...interaction("verifiedState", input, "hover")],
      stateProbe: { target: { selector: input } },
    });
  }
}

const compatFile = Bun.file(new URL("../../dist/compat/3.16.css", import.meta.url));
const compatCss = await compatFile.exists() ? await compatFile.text() : "";
const defaultCases = new Map(cases.map(item => [item.id, item]));
for (const id of textFieldBaselineCases) {
  const original = defaultCases.get(id);
  if (!original) throw new Error(`Missing Text Field Baseline source fixture: ${id}`);
  // The 3.16 opt-in keeps the legacy three-segment outline: measure its
  // leading segment and container where the default expressive fixture
  // measures the continuous ring.
  const legacyParts = (original.parts ?? []).map(item =>
    item.name === "outline" || (item.name === "container" && item.selector === ".mtrl-text-field__outline-notch")
      ? { ...item, selector: ".mtrl-text-field__outline-leading" }
      : item);
  cases.push({ ...original, id: id + textFieldBaselineSuffix, config: { ...(original.config as Data), compatCss }, parts: legacyParts });
}
for (const id of textFieldBaselineVariantCases) {
  const original = defaultCases.get(id);
  if (!original) throw new Error(`Missing Text Field Baseline variant source fixture: ${id}`);
  cases.push({
    ...original,
    id: id + textFieldBaselineVariantSuffix,
    config: { ...(original.config as Data), variant: "baseline" },
  });
}

await runFieldFixture("text-field", cases, caseId => {
  const id = caseId.endsWith(textFieldBaselineSuffix)
    ? caseId.slice(0, -textFieldBaselineSuffix.length)
    : caseId.endsWith(textFieldBaselineVariantSuffix)
      ? caseId.slice(0, -textFieldBaselineVariantSuffix.length)
      : caseId;
  return [
    "root", "field", "input", "label", "helper",
    ...(id.endsWith("/suggestions") ? ["suggestions", "verifiedState"] : []),
    ...(id.endsWith("/no-icons") ? [] : ["leadingIcon", "trailingIcon"]),
    ...(id.startsWith("outlined") ? ["outline", "notch"] : []),
    ...(id.endsWith("/populated-label") ? ["paintedLabel"] : []),
    ...(id === "outlined/coverage/focus" ? ["focusOffset"] : []),
  ];
}, true);
