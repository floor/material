// Commands run outside the browser groups. Keep multiplicity here because
// build and matrix provenance each run twice. ci-commands.test.ts compares
// these names to the commands parsed from the workflow.
export const NON_GROUP_COMMANDS = [
  // static
  "ts:check", "lint", "test:naming", "test:types", "ids:check", "public-names:check", "prefix:check", "commit-messages:check", "changelog:check", "name:check", "matrix:provenance",
  // tests
  "bun test",
  // build, and the checks that read the built package
  "build", "dist-modules:check", "syntax:check", "typescale-defaults:check", "elements-css:check", "tokens:catalogue:check", "tooling:check", "classes:check", "ssr-comments:check", "ssr-consumer:check", "declaration-docs:check", "declaration-exports:check", "size:check", "readme:check", "notice:check", "docs-imports:check", "styles-package:check", "size",
  "adapters:size", "size:report",
  // on a release candidate only
  "combined-stylesheet-pins:check", "matrix:provenance",
  // the catalogue identity gate builds the merge base beside this tree, so
  // `build` runs a second time there (the step no-ops before it reaches the
  // build when no catalogue input changed)
  "build", "catalogue:identity:check",
  "comparators:check",
  "ssr-worker:check",
  // The nightly conformance step.
  "conformance-firefox:check",
  "conformance-rtl:check",
  // On the nightly run only.
  "matrix:determinism",
  "release-sync:check",
];

// Commands that are local convenience wrappers around scripts already verified
// by GROUPS (e.g. split into :a/:b or per-engine) or by `bun test`.
export const COVERED_ALIASES: Readonly<Record<string, string>> = {
  "carousel-behaviour-keys:check": "carousel-behaviour-keys-firefox:check + carousel-behaviour-keys-webkit:check (GROUPS)",
  "carousel-layout-padding:check": "carousel-layout-padding-chromium:check + both WebKit directions (GROUPS)",
  "carousel-layout-padding-webkit:check": "carousel-layout-padding-webkit-ltr:check + carousel-layout-padding-webkit-rtl:check (GROUPS)",
  "elements:check": "elements:check:a + elements:check:b (GROUPS)",
  "heap-budgets:check": "heap-budgets:check:a + heap-budgets:check:b + heap-budgets:check:c + heap-budgets:check:d (GROUPS)",
  "keyboard-focus:check": "core:check (GROUPS)",
  "pins:check": "pins:update --check (test/build/pins-update.test.ts)",
  "references:check": "matrix:check via scripts/check-matrix-references.ts (GROUPS)",
  "ssr:check": "ssr:check:a + ssr:check:b (GROUPS)",
  "ssr-parity:check": "ssr:check:a via scripts/check-ssr.ts (GROUPS)",
  "ssr-security:check": "ssr:check:a + ssr:check:b via scripts/check-ssr.ts (GROUPS)",
  "component-exports:check": "test/component-exports.test.ts (bun test)",
  "root-exports:check": "test/root-exports.test.ts (bun test)",
  "type-shapes:check": "test/type-shapes.test.ts (bun test)",
};

export const isCheckCommand = (name: string): boolean =>
  name.endsWith(":check") || name.includes(":check:") || name.startsWith("check:") || name.endsWith(":floor");
