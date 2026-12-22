export const PACKAGE_JOB_CHECKS: readonly string[] = [
  "dist-modules:check",
  "syntax:check",
  "typescale-defaults:check",
  "elements-css:check",
  "tooling:check",
  "tokens:catalogue:check",
  "classes:check",
  "ssr-comments:check",
  "ssr-consumer:check",
  "size:check",
  "styles-package:check",
  "readme:check",
  "notice:check",
  "docs-imports:check",
  "declaration-docs:check",
  "declaration-exports:check",
  "size",
  "adapters:size",
];

/** Checks the package set runs. */
export const PACKAGE_CHECKS: ReadonlySet<string> = new Set([
  ...PACKAGE_JOB_CHECKS,
  "combined-stylesheet-pins:check",
  "release-sync:check",
]);
