#!/usr/bin/env bun
// scripts/check-readme.ts
/**
 * Build first. With --sizes, run size:check first for analysis/package-size.json.
 *
 * GitHub and npm display the same README.md. This checks it against the
 * packed package, the one createPackageFixture() installs:
 *
 * - every `typescript` and `tsx` block, and the module script of every `html`
 *   block, compiles under `--strict` against the package's own declarations;
 * - a fence marked `example: continues` compiles together with the one before it;
 *   the fences marked `example: run` are run by readme-browser:check, in Chromium
 *   (scripts/readme-blocks.ts has the marks);
 * - every `material/…` specifier, in a block or in inline code, resolves through
 *   the package's `exports` to a file the package ships, and every `dist/…` path
 *   named in inline code exists;
 * - every `createX` named in inline code is an export of `material` or of a
 *   `material/components/...` entry named in the same README;
 * - every `<m-…>` tag is an element or a declaration child the package defines,
 *   and each attribute written on it is one its spec declares;
 * - the install line is `npm install material`; the install section never names
 *   `material@next`, because next previews are not published to npm;
 * - the numbers between the `sizes` markers are what size:check measured,
 *   rounded to the 0.1 kB the table prints (the release pull request refreshes
 *   them);
 * - readability: no paragraph or list item over about four rendered lines, no
 *   sentence with more than two inline code spans (tables and fences apart);
 * - links: an anchor names a heading of the same file, other links use HTTPS,
 *   and a link
 *   to this repository's CHANGELOG.md on GitHub names one of its headings.
 *
 * With `--online` it also fetches every external link and fails on anything but
 * a 200, and on an md3.io anchor the fetched page has no heading for. md3.io
 * requests send User-Agent `floor-check/readme`, so our own checks can be told
 * from readers. A 403 from npmjs.com that carries its Cloudflare challenge is
 * unverifiable: reported, counted apart, and neither a pass nor a failure. CI
 * does not pass the flag: a pull request must not fail because another site is
 * down. Run it by hand when a link changes.
 *
 * Not checked here: `css` and `bash` blocks other than the install line, and the
 * prose. A reviewer reads those.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import * as sass from "sass";

import { createPackageFixture, run } from "./package-fixture";
import { FILES, headingSlugs, installSectionProblems, parse, readmeSentences, type Block } from "./readme-blocks";
import { classifyLink } from "./readme-links";
import { createReadmeOnlineFetch, md3AnchorFound } from "./readme-online";
import { README_SIZE_ROWS, formatReadmeSize, readmeSizeTable } from "./readme-sizes";

import { COMPONENTS } from "./size";

const REPOSITORY = "https://github.com/floor/material";
const online = process.argv.includes("--online");
// Links to md3.io pages that are written and not deployed yet, each listed whole,
// anchor included: `--online` accepts a 404 for one, or a page without its anchor,
// and says when it is live so the entry goes. Empty since md3.io's move to
// `material` 3 deployed (2026-10-02): every link resolves for real.
const PENDING: string[] = [];

const docs = await Promise.all(FILES.map(parse));
const failures: string[] = [];
const fail = (message: string): void => { failures.push(message); };

// ── The install line ──────────────────────────────────────────────
const manifest = await Bun.file("package.json").json() as { name: string; version: string };
// The package's name comes from the manifest, so the patterns below follow it.
const NAME = manifest.name;
/** A subpath of the package in inline code: `<name>/styles/base`. */
const SUBPATH = new RegExp(`^${NAME}/[\\w./-]+$`);
/** The package or one of its subpaths, imported in an example. */
const IMPORTED = new RegExp(`(?:from|import)\\s*\\(?\\s*['"](${NAME}(?:/[\\w./-]+)?)['"]`, "g");
/** The JSX entries have declarations and no module. */
const TYPES_ONLY = new RegExp(`^${NAME}/(?:react|solid)/jsx$`);
for (const doc of docs) {
  failures.push(...installSectionProblems(doc.file, doc.text));
}

// ── The sizes ─────────────────────────────────────────────────────
// Each row of the table, in order, and the size:check measurement it states.
// A README number is a claim: a row passes only when it equals the measurement
// rounded to the 0.1 kB the table prints — the function below, which the failure
// message formats with too. The release pull request refreshes the table
// (CONTRIBUTING.md).
if (process.argv.includes("--sizes")) {
  const measuredFile = Bun.file("analysis/package-size.json");
  assert(await measuredFile.exists(), "analysis/package-size.json is missing: run `bun run size:check` first");
  const measured = await measuredFile.json() as { sizes: Record<string, { gzip: number }> };
  for (const doc of docs) {
    const table = readmeSizeTable(doc.text);
    if (!table) { fail(`${doc.file}: no <!-- sizes --> table`); continue; }
    const stated = [...table.matchAll(/\| ([\d.]+) kB \|$/gm)].map(match => Number(match[1]));
    if (stated.length !== README_SIZE_ROWS.length) { fail(`${doc.file}: the sizes table has ${stated.length} rows, expected ${README_SIZE_ROWS.length}`); continue; }
    README_SIZE_ROWS.forEach((key, index) => {
      const bytes = measured.sizes[key].gzip;
      const printed = formatReadmeSize(bytes);
      if (stated[index] !== Number(printed)) {
        fail(`${doc.file}: sizes row ${index + 1} (${key}) says ${stated[index]} kB; size:check measured ${bytes} bytes, ${printed} kB`);
      }
    });
  }
}

// ── Readability ───────────────────────────────────────────────────
// Two rules a script can hold, of the four the README follows (the other two are
// a reviewer's: what reads as a specification lives on md3.io with a link, and
// three or more parallel items are a list or a table):
//
// - a paragraph or a list item is at most about four rendered lines: 440
//   characters of the text as rendered (GitHub's README column holds about 110);
// - a sentence has at most two inline code spans.
//
// Tables, fences, headings and comments are not prose.
const MAX_PARAGRAPH = 440;
const MAX_SPANS = 2;
for (const doc of docs) {
  const units = doc.prose.split(/\n{2,}/).flatMap(paragraph => /^- /m.test(paragraph) ? paragraph.split(/\n(?=- )/) : [paragraph])
    .map(unit => unit.trim()).filter(unit => unit && !/^(?:#|\||<!--)/.test(unit));
  for (const unit of units) {
    const rendered = unit.replace(/\]\([^)]*\)/g, "]").replace(/[`*[\]]/g, "").replace(/\s+/g, " ");
    const start = `${doc.file}: "${rendered.slice(0, 50)}…"`;
    if (rendered.length > MAX_PARAGRAPH) fail(`${start} is ${rendered.length} characters as rendered: over ${MAX_PARAGRAPH}, about four lines`);
    for (const { text, codeSpans } of readmeSentences(unit)) {
      if (codeSpans > MAX_SPANS) fail(`${start} has a sentence with ${codeSpans} code spans, more than ${MAX_SPANS}: "${text.slice(0, 70)}…"`);
    }
  }
}

// ── Links ─────────────────────────────────────────────────────────
const changelogSlugs = headingSlugs(await Bun.file("CHANGELOG.md").text());
const external = new Set<string>();
for (const doc of docs) {
  for (const link of doc.links) {
    if (link.startsWith("#")) {
      if (!doc.slugs.has(link.slice(1))) fail(`${doc.file}: ${link} names no heading of the file`);
    } else if (/^https:\/\//.test(link)) {
      external.add(link);
      const anchor = link.startsWith(`${REPOSITORY}/blob/main/CHANGELOG.md#`) ? link.split("#")[1] : undefined;
      if (anchor !== undefined && !changelogSlugs.has(anchor)) fail(`${doc.file}: ${link} names no heading of CHANGELOG.md`);
      const path = new RegExp(`^${REPOSITORY}/blob/main/([^#]+)`).exec(link)?.[1];
      if (path && !existsSync(path)) fail(`${doc.file}: ${link} names no file of the repository`);
    } else {
      fail(`${doc.file}: ${link} must be an absolute HTTPS link or a heading in this file`);
    }
  }
}
// Links npm's Cloudflare challenge answered: neither a pass nor a failure.
// Each is reported where it is fetched, and counted apart in the summary.
let unverifiable = 0;
if (online) {
  const fetchOnlineLink = createReadmeOnlineFetch();
  for (const link of [...external].sort()) {
    const fetched = await fetchOnlineLink(link);
    const status = fetched.status;
    // npm answers a burst with Cloudflare's challenge: a 403 that says nothing
    // about the link. It is unverifiable — reported, counted apart, not failed.
    if (!fetched.error && fetched.headers && classifyLink(link, Number(status), fetched.headers) === "unverifiable") {
      unverifiable += 1;
      console.log(`${status}  ${link}  (unverifiable: npm's Cloudflare challenge)`);
      continue;
    }
    const pending = PENDING.includes(link);
    const anchor = link.startsWith("https://md3.io/") ? link.split("#")[1] : undefined;
    // An md3.io link with an anchor names a heading of the page it fetched.
    const found = md3AnchorFound(link, fetched);
    console.log(`${status}  ${link}${found ? "" : "  (no such anchor in the page)"}`);
    if (pending) {
      const live = status === "200" && found;
      console.log(`      ${live ? "now live: remove it from PENDING" : "not deployed yet, as PENDING says"}`);
      if (!live && status !== "404" && status !== "200") fail(`${link} answered ${status}`);
    } else if (status !== "200") fail(`${link} answered ${status}`);
    else if (!found) fail(`${link}: the page has no heading with the anchor #${anchor}`);
  }
}

// ── The packed package ────────────────────────────────────────────
const fixture = await createPackageFixture();
const { directory, installed } = fixture;
try {
  const published = await Bun.file(join(installed, "package.json")).json() as {
    dependencies?: Record<string, string>;
    exports: Record<string, unknown>;
    peerDependencies: Record<string, string>;
    peerDependenciesMeta: Record<string, { optional?: boolean }>;
  };
  // "Zero dependencies", and every framework an optional peer.
  assert.deepEqual(published.dependencies ?? {}, {}, "The package has dependencies: README.md says it has none");
  for (const peer of Object.keys(published.peerDependencies)) {
    assert(published.peerDependenciesMeta[peer]?.optional, `${peer} is not an optional peer: README.md says each framework is`);
  }
  // solid-js 2 drops solid-js/web, which material/solid imports.
  assert.equal(published.peerDependencies["solid-js"], ">=1.8 <2");
  // "the 37 components": the components `bun run size` measures (scripts/size.ts),
  // one `./components/<name>` entry each. A rootless entry ships at its subpath
  // but not from the root, so it has no root-import size budget and is not one
  // of the measured components the number counts.
  const measured = COMPONENTS.map(component => `./components/${component.name}`);
  for (const key of measured) assert(Object.hasOwn(published.exports, key), `${key} is measured by bun run size but the package does not export it`);
  const components = COMPONENTS.length;
  for (const doc of docs) {
    for (const match of doc.prose.matchAll(/\bthe (\d+) components\b/g)) {
      if (Number(match[1]) !== components) fail(`${doc.file}: "${match[0]}"; the package measures ${components}`);
    }
  }

  // What the package itself says it exports, elements and declaration children.
  const probe = join(directory, "probe.mjs");
  await writeFile(probe, `
    import * as root from 'material';
    import { elements, declarations } from 'material/elements';
    import { existsSync } from 'node:fs';
    import { fileURLToPath } from 'node:url';
    const specifiers = JSON.parse(process.argv[2]);
    const resolved = {};
    for (const specifier of specifiers) {
      try {
        const url = import.meta.resolve(specifier);
        resolved[specifier] = existsSync(fileURLToPath(url)) ? 'ok' : 'resolves to a file the package does not ship';
      } catch (error) {
        resolved[specifier] = error.code ?? String(error);
      }
    }
    const attributes = spec => Object.keys(spec.attributes ?? {});
    const componentPrefix = ${JSON.stringify(NAME + "/components/")};
    const componentExports = {};
    for (const specifier of specifiers) {
      if (specifier.startsWith(componentPrefix) && /^[\\w./-]+$/.test(specifier.slice(componentPrefix.length)) && resolved[specifier] === 'ok') {
        try { componentExports[specifier] = Object.keys(await import(specifier)); } catch {}
      }
    }
    console.log(JSON.stringify({
      root: Object.keys(root),
      resolved,
      componentExports,
      tags: Object.fromEntries([
        ...Object.values(elements).map(entry => [entry.spec.name, attributes(entry.spec)]),
        ...Object.values(declarations).map(spec => [spec.name, attributes(spec)]),
      ]),
    }));
  `);

  const scripts: { block: Block; code: string; tsx: boolean }[] = [];
  const specifiers = new Set<string>();
  const tags: { where: string; tag: string; attributes: string[] }[] = [];
  const collectTags = (where: string, markup: string): void => {
    for (const match of markup.matchAll(/<m-([a-z-]+)((?:\s+[a-z-]+(?:="[^"]*")?)*)\s*\/?>/g)) {
      tags.push({ where, tag: match[1], attributes: [...match[2].matchAll(/\s([a-z-]+)/g)].map(attribute => attribute[1]) });
    }
  };
  for (const doc of docs) {
    for (const block of doc.blocks) {
      const where = `${block.file}:${block.line}`;
      if (block.lang === "scss") {
        try {
          sass.compileString(block.code, {
            loadPaths: [join(directory, "node_modules")], logger: sass.Logger.silent,
          });
        } catch (error) {
          fail(`${where}: Sass example does not compile against the packed package: ${error}`);
        }
      }
      if (["typescript", "ts", "tsx"].includes(block.lang)) {
        const previous = doc.blocks[doc.blocks.indexOf(block) - 1];
        scripts.push({ block, code: block.continues ? `${previous.code}\n${block.code}` : block.code, tsx: block.lang === "tsx" });
      }
      if (block.lang === "html") {
        collectTags(where, block.code);
        for (const match of block.code.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)) scripts.push({ block, code: match[1], tsx: false });
      }
      if (block.lang === "tsx") collectTags(where, block.code);
    }
    for (const span of doc.spans) {
      if (SUBPATH.test(span)) specifiers.add(span);
      if (/^dist\/[\w./-]+$/.test(span) && !existsSync(join(installed, span))) fail(`${doc.file}: \`${span}\` is not in the package`);
      collectTags(doc.file, span);
    }
  }
  for (const { code } of scripts) {
    for (const match of code.matchAll(IMPORTED)) specifiers.add(match[1]);
  }
  const report = JSON.parse(await run(["node", probe, JSON.stringify([...specifiers].sort())], directory)) as {
    root: string[]; resolved: Record<string, string>; componentExports: Record<string, string[]>; tags: Record<string, string[]>;
  };
  for (const [specifier, result] of Object.entries(report.resolved)) {
    // Types only: nothing to load, and the compile below reads it.
    if (TYPES_ONLY.test(specifier)) continue;
    if (result !== "ok") fail(`\`${specifier}\`: ${result}`);
  }
  // Rootless components are imported from their own subpath, for example
  // createScaffold from material/components/scaffold, and may be named once
  // that subpath is named in the README.
  const componentExports = new Set(Object.values(report.componentExports).flat());
  for (const doc of docs) {
    for (const span of doc.spans) {
      if (/^create[A-Z]\w*$/.test(span) && !report.root.includes(span) && !componentExports.has(span)) {
        fail(`${doc.file}: \`${span}\` is not an export of the package root`);
      }
    }
  }
  // Attributes every element takes: HTML's own, and the form attributes a
  // form-associated host reads.
  const GLOBAL = /^(?:id|class|slot|style|hidden|name|disabled|required|aria-[a-z]+|data-[a-z-]+)$/;
  for (const { where, tag, attributes } of tags) {
    const declared = report.tags[tag];
    if (!declared) { fail(`${where}: <m-${tag}> is not an element or a declaration child of the package`); continue; }
    for (const attribute of attributes) {
      if (!declared.includes(attribute) && !GLOBAL.test(attribute)) fail(`${where}: <m-${tag}> declares no \`${attribute}\` attribute`);
    }
  }

  // Compile every script against the packed declarations, as an app does.
  await mkdir(join(directory, "node_modules/@types"), { recursive: true });
  for (const name of ["react", "react-dom", "@types/react", "@types/react-dom", "csstype", "vue", "svelte", "solid-js"]) {
    await symlink(resolve("node_modules", name), join(directory, "node_modules", name), "dir").catch(() => {});
  }
  // What an example imports and this repository does not install: the reader's sanitizer. And
  // Trusted Types, which the DOM library of the installed TypeScript (5.8) does
  // not declare (an app gets them from @types/trusted-types or a later library).
  await writeFile(join(directory, "ambient.d.ts"), `
    declare module 'dompurify' { const DOMPurify: { sanitize(html: string): string }; export default DOMPurify; }
    interface Window {
      trustedTypes: {
        createPolicy(name: string, rules: { createHTML(html: string): string }): { createHTML(html: string): { toString(): string } };
      };
    }
  `);
  const names: string[] = [];
  for (const [index, script] of scripts.entries()) {
    const name = `example-${index}-${script.block.file.replace(/\W/g, "-")}-${script.block.line}.${script.tsx ? "tsx" : "ts"}`;
    await writeFile(join(directory, name), `${script.code}\nexport {};\n`);
    names.push(name);
  }
  const tsc = Bun.spawnSync([
    resolve("node_modules/.bin/tsc"), "--noEmit", "--strict", "--skipLibCheck", "--moduleResolution", "bundler",
    "--module", "esnext", "--target", "es2022", "--lib", "es2022,dom,dom.iterable", "--jsx", "react-jsx",
    "ambient.d.ts", ...names,
  ], { cwd: directory, stdout: "pipe", stderr: "pipe" });
  if (tsc.exitCode !== 0) fail(`The examples do not compile against the packed package (example-<n>-<file>-<line>):\n${tsc.stdout}${tsc.stderr}`);

  console.log(`${FILES.join(" and ")}: ${scripts.length} scripts compiled, ${specifiers.size} specifiers resolved, ` +
    `${tags.length} tags checked, ${docs.reduce((count, doc) => count + doc.links.length, 0)} links` +
    `${online ? ` (${external.size} fetched${unverifiable ? `, ${unverifiable} unverifiable` : ""})` : ""}`);
} finally {
  await fixture.cleanup();
}

if (failures.length) {
  console.error(`\n${failures.length} README ${failures.length === 1 ? "failure" : "failures"}:\n`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
