import type { SearchComponent, SearchConfig, SearchVariant } from "../../src/components/search/types";
import assert from "node:assert/strict";
import { settle } from "../browser-settle";
import { fieldProperties,interaction,part,type ReadState } from "./field-fixture";
import { createConformanceHarness, fixtureEngine, selectFixtureCases, type Case, type Harness, type CaseResult } from "./measure";
import { colourThemes, matrixSeed } from "./matrix-colours";
import { driveState } from "./state-driver";

type Data={searchVariant:SearchVariant; variant:"bar"|"view"; scope?:"avatar"|"fullscreen"; view:"bar"|"docked"|"fullscreen"; direction:"ltr"|"rtl"; state:ReadState; avatar?:boolean; clickable?:boolean; empty?:boolean; noActions?:boolean; intrinsic?:boolean; dockedContent?:"short"|"tall"; blurOnRest?:boolean; trailingPair?:boolean};

const mount:Case["mount"]=(mtrl,host,data)=>{
  const {searchVariant,view,direction,state,avatar,clickable,empty,noActions,intrinsic,dockedContent,blurOnRest,trailingPair}=data as Data;
  const page=window as Window & {conformanceSearch?:SearchComponent};
  page.conformanceSearch?.destroy();
  document.documentElement.dir=direction;
  host.style.width="420px";
  host.style.display="block";
  const icon='<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';
  const suggestions = dockedContent
    ? Array.from({ length: dockedContent === "short" ? 1 : 20 }, (_, index) => ({ text: `Result ${index + 1}` }))
    : [{text:"Today",icon,supportingText:"Recent item",group:"Recent"},{text:"Saved",icon,group:"Recent"},{text:"All",icon,group:"Browse"}];
  const create=mtrl.createSearch as unknown as (config:SearchConfig)=>SearchComponent;
  const search=create({
    variant:searchVariant,viewMode:view==="fullscreen"?"fullscreen":"docked",
    disabled:state==="disabled", expandOnFocus:false,collapseOnBlur:false, fullWidth:!intrinsic, placeholder:"Search records",
    value:empty?"":"Notes",showClearButton:!empty&&!noActions,
    leadingIcon:icon,trailingItems:noActions?[]:[
      {id:"profile",content:avatar?"<span>A</span>":icon,type:avatar?"avatar":"icon",ariaLabel:"Profile",...(avatar&&clickable?{onClick:()=>{}}:{})},
      ...(trailingPair?[{id:"filter",content:icon,type:"icon" as const,ariaLabel:"Filter"}]:[]),
    ],
    suggestions,
  });
  page.conformanceSearch=search;
  host.append(search.element);
  if(view!=="bar") search.expand();
  const input=search.element.querySelector<HTMLInputElement>(".mtrl-search__input");
  if(!input || input.disabled!==(state==="disabled") || search.isExpanded()!==(view!=="bar")) throw new Error("Search did not mount with the expected state");
  if (blurOnRest) {
    const deepActive = (): Element | null => {
      let el: Element | null = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return el;
    };
    if (view === "bar") {
      const active = deepActive();
      if (active instanceof HTMLElement && search.element.contains(active)) active.blur();
    } else {
      delete search.element.dataset.restFocusSettled;
      const deadline = performance.now() + 2000;
      let blurred = false;
      let previous: Element | null | undefined;
      let equalFrames = 0;
      const fail = (message: string) => {
        setTimeout(() => { throw new Error(message); }, 0);
      };
      const poll = () => {
        if (!search.isExpanded()) {
          fail("Search collapsed before rest focus settled");
          return;
        }
        const active = deepActive();
        if (!blurred) {
          if (active === input) {
            input.blur();
            blurred = true;
            previous = undefined;
            equalFrames = 0;
          } else if (performance.now() >= deadline) {
            fail("Search expanded rest focus never landed on input before deadline");
            return;
          }
          requestAnimationFrame(poll);
          return;
        }
        if (active === input || (active instanceof Node && search.element.contains(active))) {
          if (active instanceof HTMLElement) active.blur();
          previous = undefined;
          equalFrames = 0;
        } else if (previous !== undefined && active === previous) {
          equalFrames += 1;
          if (equalFrames >= 2) {
            search.element.dataset.restFocusSettled = "true";
            return;
          }
        } else {
          previous = active;
          equalFrames = 1;
        }
        if (performance.now() >= deadline) {
          fail("Search post-blur activeElement did not stabilize across two consecutive frames before deadline");
          return;
        }
        requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    }
  }
};

const input=".mtrl-search__input";
const search=".mtrl-search";
const bar=".mtrl-search__container";
const parts = [
  part("input",input),part("root",search),part("header",bar),part("container",bar),part("state-layer",bar),
  part("surface",".mtrl-search__surface"),part("backdrop",".mtrl-search__surface","::backdrop"),
  part("label",input,"::placeholder"),part("supporting-text",input,"::placeholder"),part("input-text",input),
  part("inputWrap",".mtrl-search__input-wrapper"),
  part("leading",".mtrl-search__leading-icon"),part("leadingGlyph",".mtrl-search__leading-icon svg"),part("leading-icon",".mtrl-search__leading-icon svg"),
  part("trailing",".mtrl-search__trailing-icon"),part("trailingGlyph",".mtrl-search__trailing-icon svg"),part("trailing-icon",".mtrl-search__trailing-icon svg"),
  part("clear",".mtrl-search__clear-button"),part("clearGlyph",".mtrl-search__clear-button svg"),
  part("avatar",".mtrl-search__avatar"),part("avatarGlyph",".mtrl-search__avatar > *"),
  part("divider",".mtrl-search__divider"),part("results",".mtrl-search__content"),
  part("suggestions",".mtrl-search__suggestions"),part("suggestion",".mtrl-search__suggestion-item"),
  part("suggestionIcon",".mtrl-search__suggestion-icon"),part("suggestionText",".mtrl-search__suggestion-text"),
  part("suggestionSupporting",".mtrl-search__suggestion-supporting"),
];

const surfaceTintGap = {
  part: "surface-tint-layer",
  reason: "The search bar and view paint their tonal surface directly without a separate surface-tint layer.",
  disposition: "literal" as const,
};
const supportingTextGap = {
  part: "supporting-text",
  reason: "The bar and view header have no supporting-text element; the label part is the input placeholder, and a suggestion's supporting line is a different element.",
  disposition: "literal" as const,
};
const stateLayerGap = {
  part: "state-layer",
  reason: "The bar mixes the state colour into the container background, so there is no separate state-layer element to read.",
  disposition: "literal" as const,
};

const cases:Case[]=[];
for(const searchVariant of ["contained","divided"] as const) {
  const base:Data={searchVariant,variant:"bar",view:"bar",direction:"ltr",state:"rest",empty:true};
  const add=(id:string,config:Data,scheme:"light"|"dark"="light",density=0)=>{
    const probeVariant:Data["variant"] = config.view === "bar" ? "bar" : "view";
    const probeScope:Data["scope"] = config.view === "fullscreen" ? "fullscreen" : config.avatar ? "avatar" : undefined;
    const fullConfig:Data = {
      ...config,
      variant: probeVariant,
      ...(probeScope ? { scope: probeScope } : {}),
      ...(config.state === "rest" ? { blurOnRest: true } : {}),
    };
    const restSettled = config.state === "rest" && config.view !== "bar"
      ? [part("verifiedState", `${search}[data-rest-focus-settled="true"] ${input}[aria-expanded="true"]`)]
      : interaction("verifiedState", input, config.state);
    cases.push({
      id:`${searchVariant}/${id}`,mount,config:fullConfig,scheme,density,properties:fieldProperties,before:config.view==="bar"?0:380,
      state:config.state,focusTarget:config.state==="focus"?input:undefined,
      parts:[...parts,...restSettled],
      ...((config.state === "rest" || config.state === "hover" || config.state === "pressed") ? {
        declaredGaps: [
          ...(config.state === "rest" ? [surfaceTintGap, supportingTextGap] : []),
          ...(config.state === "hover" || config.state === "pressed" ? [stateLayerGap] : []),
        ],
      } : {}),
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
  add("docked/light/hover",{...base,view:"docked",empty:false,state:"hover"});
  add("docked/light/focus",{...base,view:"docked",empty:false,state:"focus"});
  add("docked/light/pressed",{...base,view:"docked",empty:false,state:"pressed"});
  if (searchVariant === "contained") {
    for (const dockedContent of ["short", "tall"] as const) {
      add(`docked/light/${dockedContent}-content`, {...base, view:"docked", dockedContent});
      cases.at(-1)!.viewport = { width: 960, height: 600 };
    }
  }
  if (searchVariant === "contained") cases.push({
    id: "contained/bar/light/avatar-focus", mount,
    config: {...base, scope: "avatar", avatar: true, clickable: true, state: "focus"},
    state: "focus", focusTarget: ".mtrl-search__avatar", properties: fieldProperties,
    parts: [...parts, part("verifiedState", ".mtrl-search__avatar:focus-visible")],
  });
}

// Probe cases for the catalogue's bar/view axes. The bar's input-text family
// and the open view's header input and container colour had no landed case
// with a measured witness. The view probe releases the expand focus and waits
// for it to settle, as the landed rest views do.
const probe = (id: string, config: Data, extras: ReturnType<typeof part>[], declaredGaps?: Case["declaredGaps"]) => {
  cases.push({
    id, mount, config, scheme: "light", properties: fieldProperties,
    before: config.view === "bar" ? 0 : 380, state: config.state,
    parts: [...parts, ...extras, ...interaction("verifiedState", input, config.state)],
    ...(declaredGaps ? { declaredGaps } : {}),
  });
};
const barProbe: Data = { searchVariant: "contained", variant: "bar", view: "bar", direction: "ltr", state: "rest", empty: true, blurOnRest: true };
const viewProbe: Data = { searchVariant: "contained", variant: "view", view: "docked", direction: "ltr", state: "rest", empty: false, blurOnRest: true };
probe("probe/bar/rest", barProbe, [], [surfaceTintGap, supportingTextGap]);
probe("probe/bar/hover", { ...barProbe, state: "hover", blurOnRest: false }, [], [stateLayerGap]);
probe("probe/bar/pressed", { ...barProbe, state: "pressed", blurOnRest: false }, [], [stateLayerGap]);
probe("probe/bar/trailing-pair", {
  ...barProbe,
  trailingPair: true,
}, [part("trailingNext", ".mtrl-search__trailing > :nth-child(2)")], [surfaceTintGap, supportingTextGap]);
probe("probe/view/rest", viewProbe, [], [surfaceTintGap, supportingTextGap]);
probe("probe/view/empty", { ...viewProbe, empty: true }, [], [surfaceTintGap, supportingTextGap]);
// At a half-channel sRGB blend, CSSOM decimal serialization can round to
// either side of the midpoint even when the displayed pixel is identical.
async function readBarBackground(harness: Harness, testCase: Case, row: CaseResult): Promise<void> {
  const page = harness.page;
  const themes = row.themes;
  if (!themes) return;
  for (const theme of colourThemes) {
    await page.goto(harness.url);
    await page.waitForFunction(() => Object.hasOwn(window, "mtrl"));
    if (theme === "seed") {
      await page.evaluate(async (seed) => {
        const path = "/__theme.js";
        const { applyScheme, createScheme } = await import(path);
        applyScheme(createScheme(seed), document.documentElement);
      }, matrixSeed);
    }
    await harness.measure([{
      ...testCase, id: `paint/${testCase.id}`, state: "rest", scheme: theme === "dark" ? "dark" : "light",
      parts: testCase.parts.filter(({ name }) => name !== "verifiedState"),
    }]);
    const measured = themes[theme].container!;
    measured.style.paintedBackgroundColor = await driveState(page, {
      id: testCase.id, state: row.state, probe: { target: { selector: input } },
    }, async () => {
      const container = page.locator(bar);
      await settle(page, { read: () => container.evaluate(element => getComputedStyle(element).backgroundColor) });
      assert.equal(await container.evaluate(element => getComputedStyle(element).backgroundColor),
        measured.style.backgroundColor, `${testCase.id} (${theme}): captured paint state changed`);
      const box = await container.boundingBox();
      assert.ok(box && box.width > 24 && box.height > 24, `${testCase.id}: missing surface to sample`);
      // The top centre of the bar is inside the background above its text and
      // between the leading and trailing controls.
      const png = await page.screenshot({
        scale: "css", clip: { x: Math.floor(box.x + box.width / 2), y: Math.floor(box.y) + 4, width: 3, height: 3 },
      });
      return page.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 3;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, 3, 3).data;
        const [r, g, b, a] = pixels;
        if (a !== 255 || pixels.some((channel, index) => channel !== pixels[index % 4])) {
          throw new Error("The sampled Search bar background is not a single opaque paint");
        }
        return `rgb(${r}, ${g}, ${b})`;
      }, png.toString("base64"));
    });
  }
}

const engine = fixtureEngine();
const picked = selectFixtureCases(cases);
const widthOption = process.argv.find(arg => arg.startsWith("--viewport-width="));
const width = widthOption ? Number(widthOption.slice("--viewport-width=".length)) : undefined;
assert.ok(width === undefined || (Number.isInteger(width) && width > 0), "Viewport width must be a positive integer");
const harness = await createConformanceHarness({ component: "search", engine, viewport: width ? { width, height: 600 } : undefined });
harness.page.setDefaultTimeout(6500);
const errors: string[] = [];
harness.page.on("pageerror", error => errors.push(error.message));
try {
  if (process.argv.includes("--reduced-motion")) await harness.page.emulateMedia({ reducedMotion: "reduce" });
  const rows = await harness.measure(picked);
  for (const [index, row] of rows.entries()) {
    const required = ["root", "header", "input", "surface", "leading", "leadingGlyph"];
    if (row.id.includes("/docked/") || row.id.includes("/fullscreen/")) required.push("results", "suggestion", "suggestionText");
    for (const name of required) {
      const item = row.parts[name];
      assert.ok(item && item.rect.width > 0 && item.rect.height > 0, `${row.id}: missing ${name} box`);
    }
    if (Object.hasOwn(row.parts, "verifiedState")) assert.ok(row.parts.verifiedState, `${row.id}: interaction did not land`);
    if (row.id === "probe/bar/rest" || row.id === "probe/bar/pressed") await readBarBackground(harness, picked[index]!, row);
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ source: harness.source, engine, rows }, null, 2));
} finally { await harness.close(); }
