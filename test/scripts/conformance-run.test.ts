// test/scripts/conformance-run.test.ts
//
// The conformance runner refuses options it does not know (#1632): a flag a
// fixture never reads was silently ignored, so `--engine=webkit` ran
// Chromium and a proof could name the wrong browser.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const runConformance = async (args: string[]): Promise<{ exit: number; output: string }> => {
  const child = Bun.spawn({
    cmd: [process.execPath, join(import.meta.dir, "../../scripts/conformance/run.ts"), ...args],
    stdout: "pipe",
    stderr: "pipe",
  });
  const [output, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { exit: await child.exited, output: `${output}${err}` };
};

describe("conformance runner: unknown options are refused (#1632)", () => {
  test("--engine=webkit exits non-zero and names the valid engine flags", async () => {
    const { exit, output } = await runConformance(["card", "--engine=webkit"]);
    expect(exit).not.toBe(0);
    expect(output).toContain("Unknown option");
    expect(output).toContain("--engine=webkit");
    expect(output).toContain("--webkit");
    expect(output).toContain("--firefox");
  });

  test("a valid flag still reaches the fixture", async () => {
    // The pass-through proof: a case filter no fixture case matches errors
    // inside the fixture itself, so the run only fails once the flag has
    // been delivered.
    const { exit, output } = await runConformance(["card", "--case=no-such-case-zzz"]);
    expect(exit).not.toBe(0);
    expect(output).toContain("No case matches");
  });

  test("tokens refuses an unknown option and lists its own", async () => {
    const { exit, output } = await runConformance(["tokens", "slider", "--jsonx"]);
    expect(exit).not.toBe(0);
    expect(output).toContain("--json");
    expect(output).toContain("--only=<TokenFile,...>");
  });

  test("the matrix branch keeps its own strict error", async () => {
    const { exit, output } = await runConformance(["--matrix", "--nonsense"]);
    expect(exit).not.toBe(0);
    expect(output).toContain("The matrix accepts");
  });
});
