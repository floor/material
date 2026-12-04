#!/usr/bin/env bun
// scripts/serve-test-pages.ts — the component test pages' one command.
//
// Serves the built library at /dist/ and the test pages at /test/pages/,
// and answers /__commit with the commit dist was built from. A component
// page then loads the build the same way the Sound slider does:
// ../../../../dist/ from test/pages/components/<name>/. Requires
// `bun run build` first.
import { resolve } from "node:path";
import { stat } from "node:fs/promises";

const root = resolve(import.meta.dir, "..");
const pages = resolve(root, "test/pages");
const dist = resolve(root, "dist");
const enginePage = "test/pages/components/carousel/engine/";
const engineSource = resolve(root, enginePage);
const throwDist = resolve(root, "tmp/carousel-engine-builds/throw");
const hasProductEngine = () => Bun.file(resolve(dist, "components/carousel/windowed-engine.js")).exists();
const engineStart = process.argv.includes("--engine");
const hasCarouselBuild = async (directory: string) =>
  await Bun.file(resolve(directory, "styles.css")).exists() &&
  await Bun.file(resolve(directory, "components/carousel/index.js")).exists();
if (engineStart && (!(await hasCarouselBuild(dist)) || !(await hasProductEngine()))) {
  const build = Bun.spawn([process.execPath, "run", "build"], { cwd: root, stdout: "inherit", stderr: "inherit" });
  const result = await build.exited;
  if (result !== 0) process.exit(result);
}

// Build provenance comes from dist, since the checkout may have moved.
async function buildCommit(directory: string): Promise<string | null> {
  try {
    const catalogue = JSON.parse(await Bun.file(resolve(directory, "tokens/catalogue.json")).text());
    return typeof catalogue.sourceCommit === "string" && catalogue.sourceCommit ? catalogue.sourceCommit : null;
  } catch { return null; }
}
const distCommit = buildCommit(dist);
const headSha = distCommit.then(commit => commit?.slice(0, 8) ?? "unknown");

const types = new Map([
  ["html", "text/html; charset=utf-8"], ["css", "text/css"], ["js", "text/javascript"],
  ["mjs", "text/javascript"], ["json", "application/json"], ["svg", "image/svg+xml"],
  ["png", "image/png"], ["woff2", "font/woff2"],
]);

const inside = (file: string, base: string) => file === base || file.startsWith(`${base}/`);

const serveFile = async (file: string): Promise<Response | null> => {
  try {
    if (!(await stat(file)).isFile()) return null;
  } catch { return null; }
  const ext = file.slice(file.lastIndexOf(".") + 1);
  return new Response(Bun.file(file), { headers: { "Content-Type": types.get(ext) ?? "application/octet-stream" } });
};

const serveUnder = async (base: string, relative: string): Promise<Response | null> => {
  const file = resolve(base, relative);
  if (!inside(file, base)) return null;
  const served = await serveFile(file);
  if (served) return served;
  const index = resolve(file, "index.html");
  if (!inside(index, base)) return null;
  return serveFile(index);
};

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/+/, "");
    if (path === "__commit") return new Response(await headSha, { headers: { "Content-Type": "text/plain" } });
    if (path === `${enginePage}builds.json`) {
      const [haveThrow, haveEngine] = await Promise.all([hasCarouselBuild(throwDist), hasProductEngine()]);
      return Response.json({
        next: await distCommit,
        throw: haveThrow ? await buildCommit(throwDist) : null,
        "engine-product": haveEngine ? await distCommit : null,
        engine: (await Bun.file(resolve(engineSource, "engine-version.txt")).text()).trim(),
      }, { headers: { "Cache-Control": "no-store" } });
    }
    if (path === `${enginePage}engine-stage.js`) {
      const bundle = await Bun.build({
        entrypoints: [resolve(engineSource, "engine-stage.ts")], target: "browser",
      });
      return bundle.success
        ? new Response(bundle.outputs[0], { headers: { "Content-Type": "text/javascript; charset=utf-8" } })
        : new Response("Could not bundle the carousel engine prototype.", { status: 500 });
    }
    if (path.startsWith(`${enginePage}slide/`)) {
      const slide = /^(\d{1,3})\.svg$/.exec(path.slice(`${enginePage}slide/`.length));
      if (slide) {
        const index = Number(slide[1]);
        const hue = index * 47 % 360;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="320"><rect width="560" height="320" fill="hsl(${hue} 55% 78%)"/><text x="280" y="180" font-family="sans-serif" font-size="72" text-anchor="middle" fill="hsl(${hue} 45% 25%)">${index + 1}</text></svg>`;
        return new Response(svg, { headers: { "Content-Type": "image/svg+xml" } });
      }
    }
    const throwPath = `${enginePage}builds/throw/`;
    if (path.startsWith(throwPath)) {
      const served = await serveUnder(throwDist, path.slice(throwPath.length));
      if (served) return served;
    }
    // These examples also import a local framework peer.
    if (path === "test/pages/components/solid-forms/example.js" || path === "test/pages/components/scaffold/solid-example.js") {
      const bundle = await Bun.build({ entrypoints: [resolve(root, path)], target: "browser" });
      return bundle.success
        ? new Response(bundle.outputs[0], { headers: { "Content-Type": "text/javascript; charset=utf-8" } })
        : new Response("Build the package and install development dependencies before opening this framework example.", { status: 500 });
    }
    // The index is the test-pages directory. `/` opens it.
    if (path === "" || path === "test/pages") return Response.redirect(`${url.origin}/test/pages/${url.search}`, 308);
    // A directory route without its slash makes the browser resolve relative
    // references one level up; redirect it to the trailing-slash form when a
    // page is what it resolves to (and never the server's own /__commit).
    if (path.startsWith("test/pages/") && !path.endsWith("/") && !path.includes(".")) {
      const index = resolve(pages, path.slice("test/pages/".length), "index.html");
      if (inside(index, pages)) {
        const exists = await stat(index).then((entry) => entry.isFile()).catch(() => false);
        if (exists) return Response.redirect(`${url.origin}/${path}/${url.search}`, 308);
      }
    }
    // Only the test pages and the built library are served — the checkout
    // itself is not reachable.
    if (path.startsWith("test/pages/")) {
      const served = await serveUnder(pages, path.slice("test/pages/".length));
      if (served) return served;
    }
    if (path.startsWith("dist/")) {
      const served = await serveUnder(dist, path.slice("dist/".length));
      if (served) return served;
    }
    return new Response("not found", { status: 404 });
  },
});

if (engineStart) console.log(`carousel engine on http://127.0.0.1:${server.port}/${enginePage}`);
console.log(`test pages on http://127.0.0.1:${server.port}/test/pages/ (commit ${await headSha}) — dist must be built: bun run build`);
