const form = document.querySelector("#choices");
const frame = document.querySelector("#stage");
const compare = document.querySelector("#compare");
const manifest = await fetch("./builds.json")
  .then(response => response.ok ? response.json() : null)
  .catch(() => null);
const builds = manifest ?? {};
if (!manifest) {
  document.querySelector("#build-list-unavailable").hidden = false;
  form.inert = true;
}
const defaults = { build: builds.throw ? "throw" : "next", curve: "B", landing: "compose", engineLanding: "B", layout: "multi-browse", items: "8", dir: "ltr", productLoop: "0", productCurve: "built" };
const labels = {
  build: { throw: "Throw candidates", next: "Today’s next", engine: "Engine prototype", "engine-product": "Engine, product option" },
  landing: { platform: "Platform", compose: "Compose" },
  layout: { "multi-browse": "multi-browse", uncontained: "uncontained", hero: "hero", "hero-center": "centered hero", "full-screen": "full-screen" },
};
const commits = Object.fromEntries(Object.entries(builds).map(([name, commit]) => [name, commit?.slice(0, 9)]));
if (!builds.throw) document.querySelector('option[value="throw"]').disabled = true;
const select = key => form.elements.namedItem(key);
const productMotion = Boolean(builds["engine-product"]);
function addProductControl(title, name, options) {
  const label = document.createElement("label");
  const control = document.createElement("select");
  control.name = name;
  control.append(...options.map(([value, text]) => new Option(text, value)));
  label.append(title, control);
  select("layout").closest("label").before(label);
  return label;
}
const productControls = [
  addProductControl("Loop", "productLoop", [["0", "Off"], ["1", "On"]]),
  addProductControl("Toward a stop", "productCurve", [["built", "As built"], ["hybrid", "Hybrid (test only)"]]),
];
function paramsFor(settings) {
  const params = new URLSearchParams(settings);
  if (settings.build !== "engine-product" || !productMotion) {
    params.delete("productLoop");
    params.delete("productCurve");
  }
  return params;
}
function stageCurveMatches(controller, settings) {
  return settings.build !== "engine-product" ||
    (controller?.productCurve ?? "built") === (productMotion ? settings.productCurve : "built");
}
const productOption = new Option(labels.build["engine-product"], "engine-product");
productOption.disabled = !builds["engine-product"];
select("build").add(productOption);
const standardCounts = [...select("items").options].map(option => option.value);
const productCounts = ["1", "3", "5", ...standardCounts, "10000"];
const itemOptions = productCounts.map(value => new Option(value, value));
select("items").replaceChildren(...itemOptions);
const fromURL = () => {
  const query = new URLSearchParams(location.search);
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => {
    const choice = query.get(key);
    return [key, [...select(key).options].some(opt => opt.value === choice && (key === "items" || !opt.disabled)) ? choice : fallback];
  }));
};
let active = fromURL();
let last;
let pendingAnchor;
let loadedBuild;
function readAnchor() {
  try { return frame.contentWindow?.carouselStage?.snapshot?.(); }
  catch { return undefined; }
}
function results({ duration, peak, landing, note } = {}) {
  document.querySelector("#duration").textContent = duration ?? "—";
  document.querySelector("#peak").textContent = peak ?? "—";
  document.querySelector("#landing-result").textContent = landing ?? "—";
  document.querySelector("#measure-note").textContent = note ?? "Drag to measure a release. Reduced motion follows your device.";
}
function apply(next, mode, anchor = readAnchor()) {
  if (!manifest) return;
  const before = active;
  const product = next.build === "engine-product";
  for (const option of itemOptions) option.hidden = option.disabled = !product && !standardCounts.includes(option.value);
  active = !product && !standardCounts.includes(next.items) ? { ...next, items: defaults.items } : next;
  for (const [k,v] of Object.entries(active)) select(k).value = v;
  for (const label of productControls) label.hidden = !product || !productMotion;
  select("curve").disabled = active.build !== "throw";
  select("landing").disabled = active.build !== "throw" || active.layout !== "multi-browse";
  select("layout").disabled = active.build === "engine";
  document.querySelector("#engine-landing").hidden = active.build !== "engine";
  const spoken = active.build === "throw"
    ? `${active.curve}, ${labels.landing[active.landing]}${active.layout === "multi-browse" ? "" : " (multi-browse only)"}, ${labels.layout[active.layout]}`
    : active.build === "engine" ? `Engine, landing ${active.engineLanding}` : `${labels.build[active.build]}, ${labels.layout[active.layout]}`;
  document.querySelector("#choice").textContent = spoken;
  document.querySelector("#commit").textContent = commits[active.build] ?? "unknown";
  document.querySelector("#options-note").textContent = active.build === "engine"
    ? "The prototype uses its own layout and A/B landing rules."
    : product ? "This build uses the windowed carousel engine and shows how many slides it mounts."
    : active.build === "next"
      ? (builds.throw ? "This build uses its built-in release. The curve and landing switches apply to the throw candidates."
        : "This build uses its built-in release. Add a local throw build to enable the experimental curve and landing switches.")
      : "The curve switch and multi-browse landing are test options. B slows steadily at or below your hand’s speed for a throw. B2 adds a 2 s limit. C uses Compose’s spring.";
  compare.disabled = !last;
  compare.title = last ? `Switch to ${labels.build[last.build]}` : "Change a choice first";
  if (mode === "push") history.pushState(null, "", `?${paramsFor(active)}`);
  if (mode === "replace") history.replaceState(null, "", `?${paramsFor(active)}`);
  const rebuild = loadedBuild !== active.build || !stageCurveMatches(frame.contentWindow?.carouselStage, active);
  const controller = frame.contentWindow?.carouselStage;
  if (rebuild || controller?.build !== active.build) {
    pendingAnchor = anchor;
    loadedBuild = active.build;
    frame.toggleAttribute("data-engine", active.build === "engine");
    const route = active.build === "engine" ? "./engine.html" : "./stage.html";
    frame.src = `${route}?${paramsFor(active)}`;
    results();
  } else {
    controller.configure(active, anchor);
    if (Object.keys(active).some(key => before[key] !== active[key])) results();
  }
}
form.addEventListener("submit", event => event.preventDefault());
form.addEventListener("change", event => {
  if (event.target.tagName !== "SELECT") return;
  last = active;
  apply(Object.fromEntries(Object.keys(defaults).map(key => [key, select(key).value])), "push");
});
compare.addEventListener("click", () => {
  const next = last;
  if (!next) return;
  last = active;
  apply(next, "push");
});
window.addEventListener("popstate", () => {
  last = active;
  apply(fromURL());
});
window.addEventListener("message", event => {
  if (event.source !== frame.contentWindow || event.origin !== location.origin) return;
  if (event.data?.type === "stage-ready" && event.data.build === active.build && stageCurveMatches(frame.contentWindow.carouselStage, active)) {
    frame.contentWindow.carouselStage?.configure(active, pendingAnchor);
    pendingAnchor = undefined;
  }
  if (event.data?.type === "stage-result" && event.data.build === active.build && stageCurveMatches(frame.contentWindow.carouselStage, active)) results(event.data);
});
apply(active, "replace");
