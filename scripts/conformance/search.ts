import type { SearchComponent, SearchConfig, SearchVariant } from "../../src/components/search/types";
import type { Case } from "./measure";
import { fieldProperties,interaction,part,runFieldFixture,type ReadState } from "./field-fixture";

// The catalogue calls the collapsed field `bar` and the open field `view`.
// The component's own variant is contained or divided, so a probe case stores
// the catalogue axis in `variant` and the mount maps that back to contained.
type ProbeVariant = "bar" | "view";
type Data={variant:SearchVariant|ProbeVariant; view:"bar"|"docked"|"fullscreen"; direction:"ltr"|"rtl"; state:ReadState; avatar?:boolean; clickable?:boolean; empty?:boolean; noActions?:boolean; intrinsic?:boolean; dockedContent?:"short"|"tall"};

const mount:Case["mount"]=(mtrl,host,data)=>{
  const {variant,view,direction,state,avatar,clickable,empty,noActions,intrinsic,dockedContent}=data as Data;
  const appearance: SearchVariant = variant === "divided" ? "divided" : "contained";
  const page=window as Window & {conformanceSearch?:SearchComponent};
  page.conformanceSearch?.destroy();
  document.documentElement.dir=direction;
  host.style.width="420px";
  host.style.display="block";
  const icon='<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';
  // The view probe must not paint a suggestion's second line. That span is the
  // sidecar's supporting-text, and it is not the header token.
  const suggestions = dockedContent
    ? Array.from({ length: dockedContent === "short" ? 1 : 20 }, (_, index) => ({ text: `Result ${index + 1}` }))
    : [{text:"Today",icon,...(variant==="view"?{}:{supportingText:"Recent item"}),group:"Recent"},{text:"Saved",icon,group:"Recent"},{text:"All",icon,group:"Browse"}];
  const create=mtrl.createSearch as unknown as (config:SearchConfig)=>SearchComponent;
  const search=create({
    variant:appearance,viewMode:view==="fullscreen"?"fullscreen":"docked",
    disabled:state==="disabled", expandOnFocus:false,collapseOnBlur:false, fullWidth:!intrinsic, placeholder:"Search records",
    value:empty?"":"Notes",showClearButton:!empty&&!noActions,
    leadingIcon:icon,trailingItems:noActions?[]:[{id:"profile",content:avatar?"<span>A</span>":icon,type:avatar?"avatar":"icon",ariaLabel:"Profile",...(avatar&&clickable?{onClick:()=>{}}:{})}],
    suggestions,
  });
  page.conformanceSearch=search;
  host.append(search.element);
  if(view!=="bar") search.expand();
  // Opening the view focuses the input on the next frame, so a rest reading of
  // that input never matches. Register the release after expand, and only for
  // the catalogue view probe: the existing docked cases stay focused.
  if(variant==="view"){
    const field=search.element.querySelector<HTMLInputElement>(".mtrl-search__input");
    requestAnimationFrame(()=>{ field?.blur(); });
  }
  const input=search.element.querySelector<HTMLInputElement>(".mtrl-search__input");
  if(!input || input.disabled!==(state==="disabled") || search.isExpanded()!==(view!=="bar")) throw new Error("Search did not mount with the expected state");
};

const input=".mtrl-search__input";
const search=".mtrl-search";
const bar=".mtrl-search__container";
const parts = [
  part("input",input),part("root",search),part("header",bar),part("surface",".mtrl-search__surface"),part("backdrop",".mtrl-search__surface","::backdrop"),
  part("label",input,"::placeholder"),part("inputWrap",".mtrl-search__input-wrapper"),
  part("leading",".mtrl-search__leading-icon"),part("leadingGlyph",".mtrl-search__leading-icon svg"),
  part("trailing",".mtrl-search__trailing-icon"),part("trailingGlyph",".mtrl-search__trailing-icon svg"),
  part("clear",".mtrl-search__clear-button"),part("clearGlyph",".mtrl-search__clear-button svg"),
  part("avatar",".mtrl-search__avatar"),part("avatarGlyph",".mtrl-search__avatar > *"),
  part("divider",".mtrl-search__divider"),part("results",".mtrl-search__content"),
  part("suggestions",".mtrl-search__suggestions"),part("suggestion",".mtrl-search__suggestion-item"),
  part("suggestionIcon",".mtrl-search__suggestion-icon"),part("suggestionText",".mtrl-search__suggestion-text"),
  part("suggestionSupporting",".mtrl-search__suggestion-supporting"),
];

const cases:Case[]=[];
for(const variant of ["contained","divided"] as const) {
  const base:Data={variant,view:"bar",direction:"ltr",state:"rest",empty:true};
  const add=(id:string,config:Data,scheme:"light"|"dark"="light",density=0)=>{
    cases.push({
      id:`${variant}/${id}`,mount,config,scheme,density,properties:fieldProperties,before:config.view==="bar"?0:380,
      state:config.state,focusTarget:config.state==="focus"?input:undefined,
      parts:[...parts,...interaction("verifiedState",input,config.state)],
    });
  };
  for(const scheme of ["light","dark"] as const) {
    for(const state of ["rest","hover","focus","pressed","disabled"] as const) add(`bar/${scheme}/${state}`,{...base,state},scheme);
    for(const view of ["docked","fullscreen"] as const) add(`${view}/${scheme}/rest`,{...base,view,empty:false},scheme);
  }
  add("bar/light/avatar",{...base,avatar:true});
  add("bar/light/no-actions",{...base,noActions:true});
  add("bar/light/intrinsic",{...base,intrinsic:true});
  add("bar/light/populated",{...base,empty:false});
  for(const density of [-1,-2,-3]) add(`bar/density/${density}`,base,"light",density);
  add("bar/rtl",{...base,direction:"rtl"});
  add("docked/rtl",{...base,view:"docked",direction:"rtl",empty:false});
  add("docked/light/focus",{...base,view:"docked",empty:false,state:"focus"});
  if (variant === "contained") {
    for (const dockedContent of ["short", "tall"] as const) {
      add(`docked/light/${dockedContent}-content`, {...base, view:"docked", dockedContent});
      cases.at(-1)!.viewport = { width: 960, height: 600 };
    }
  }
  if (variant === "contained") cases.push({
    id: "contained/bar/light/avatar-focus", mount,
    config: {...base, avatar: true, clickable: true, state: "focus"},
    state: "focus", focusTarget: ".mtrl-search__avatar", properties: fieldProperties,
    parts: [...parts, part("verifiedState", ".mtrl-search__avatar:focus-visible")],
  });
}

// The catalogue names the input `input-text`. The stylesheet names it `input`.
// The open view's container colour is the header fill; the docked surface
// itself is transparent. Supporting text is not mounted: the placeholder is a
// different element, and a suggestion's second line is not the header token.
const supportingTextGap = {
  part: "supporting-text",
  reason: "The field paints the input and its placeholder, and mounts no supporting-text element.",
  disposition: "literal" as const,
};
const stateLayerGap = {
  part: "state-layer",
  reason: "The bar recolours its container on hover and focus, and paints no separate state-layer element.",
  disposition: "literal" as const,
};
const probe = (id: string, config: Data, extra: ReturnType<typeof part>[], declaredGaps: Case["declaredGaps"]) => {
  cases.push({
    id, mount, config, scheme: "light", properties: fieldProperties,
    before: config.view === "bar" ? 0 : 380, state: config.state,
    parts: [...parts, ...extra, ...interaction("verifiedState", input, config.state)],
    declaredGaps,
  });
};
const barProbe: Data = { variant: "bar", view: "bar", direction: "ltr", state: "rest", empty: true };
const inputText = part("input-text", input);
probe("probe/bar/rest", barProbe, [inputText], [supportingTextGap]);
probe("probe/bar/hover", { ...barProbe, state: "hover" }, [], [stateLayerGap]);
probe("probe/bar/pressed", { ...barProbe, state: "pressed" }, [], [stateLayerGap]);
probe("probe/view/rest", { variant: "view", view: "docked", direction: "ltr", state: "rest", empty: false },
  [inputText, part("container", bar)], [supportingTextGap]);

await runFieldFixture("search",cases,id=>["root","header","input","surface","leading","leadingGlyph",...(id.includes("/docked/")||id.includes("/fullscreen/")?["results","suggestion","suggestionText"]:[])]);
