// The element used to add show and hide with Object.assign, which put every
// component into dictionary mode. This pins the top-level object as fast.
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("an upgraded fab menu keeps a fast component", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fab-menu-shape-"));
  try {
    const built = await Bun.build({
      entrypoints: [join(import.meta.dir, "fab-menu-shape-entry.ts")],
      target: "node",
      format: "esm",
      outdir: dir,
    });
    if (!built.success) throw new AggregateError(built.logs, "shape bundle failed");
    const proc = Bun.spawn({
      cmd: [
        "node",
        "--allow-natives-syntax",
        join(import.meta.dir, "fab-menu-shape-run.js"),
        join(dir, "fab-menu-shape-entry.js"),
      ],
      cwd: join(import.meta.dir, "../.."),
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code !== 0) throw new Error(stderr || stdout);
    const result = JSON.parse(stdout) as {
      fast: number;
      dictionary: number;
      count: number;
      controls: [boolean, boolean];
      opened: boolean;
    };
    expect(result.controls).toEqual([true, false]);
    expect(result.count).toBe(200);
    expect(result.opened).toBe(true);
    expect(result.dictionary).toBe(0);
    expect(result.fast).toBe(200);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
