// The browser checks import modules from dist/ at run time. The static job
// type-checks without a build, so point the built module names at the source
// that produces them; the paths live in browser-checks/tsconfig.typecheck.json.
declare module "*/dist/ssr/index.js" {
  export * from "material/ssr";
}

declare module "*/dist/elements/index.js" {
  export * from "material/elements";
}

declare module "*/dist/elements/css/*.js" {}

declare module "*/dist/elements/define.js" {
  export * from "material/elements/define";
}

declare module "*/dist/elements/styles.js" {
  export * from "material/elements/styles";
}

declare module "*/dist/components/navigation-rail/index.js" {
  export { default } from "material/components/navigation-rail";
  export * from "material/components/navigation-rail";
}

declare module "*/dist/components/extended-fab/index.js" {
  export { default } from "material/components/extended-fab";
  export * from "material/components/extended-fab";
}

declare module "*/dist/components/fab/index.js" {
  export { default } from "material/components/fab";
  export * from "material/components/fab";
}

declare module "*/dist/components/text-field/index.js" {
  export { default } from "material/components/text-field";
  export * from "material/components/text-field";
}

declare module "*/dist/elements/navigation-rail.js" {
  export * from "material/elements/navigation-rail";
}

declare module "*/dist/elements/extended-fab.js" {
  export * from "material/elements/extended-fab";
}

declare module "*/dist/elements/fab.js" {
  export * from "material/elements/fab";
}

declare module "*/dist/elements/text-field.js" {
  export * from "material/elements/text-field";
}

declare module "*/dist/core/config.js" {
  export * from "material/core/config";
}

declare module "*/dist/core/config/global.js" {
  export * from "material/core/config/global";
}

declare module "*/dist/core/dom/html.js" {
  export * from "material/core/dom/html";
}

declare module "*/dist/core/dom/shadow-host.js" {
  export * from "material/core/dom/shadow-host";
}

declare module "*/dist/core/utils/warn.js" {
  export * from "material/core/utils/warn";
}
