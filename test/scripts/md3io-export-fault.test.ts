import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

// The md3.io exporter must fail the whole export when one component's token
// generator fails. A quiet not-yet-measured would still reconcile with the
// denominator, so the sums cannot catch it; the guard is tested here without
// the exporter's data dependencies.
const guardDir = resolve(import.meta.dir, "../../scripts/conformance/md3io");

function runPython(source: string) {
  const proc = Bun.spawnSync(["python3", "-I", "-c", source], {
    cwd: resolve(guardDir, "../../.."),
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
}

const importGuard = `import sys; sys.path.insert(0, ${JSON.stringify(guardDir)}); from generator_guard import classify, generator_failure`;

describe("md3.io exporter generator guard", () => {
  test("a failed generator call fails the export and names the component", () => {
    const { code, out } = runPython(`${importGuard}
import contextlib, io
def run(cid):
    if cid == "badge":
        raise RuntimeError("injected generator failure")
    return {"rows": []}
buf = io.StringIO()
try:
    with contextlib.redirect_stderr(buf):
        classify(["menu", "badge", "card"], run)
except SystemExit as exit_:
    assert exit_.code == 3, exit_.code
    assert "badge" in buf.getvalue(), buf.getvalue()
    print(buf.getvalue().strip())
    raise SystemExit(0)
raise SystemExit(9)`);
    expect(code).toBe(0);
    expect(out).toContain("token-generator failed for badge");
  });

  test("a clean run classifies all four states", () => {
    const { code, out } = runPython(`${importGuard}
def run(cid):
    return {"manual": [{"token": "t.manual", "reason": "r"}], "notMeasurable": [{"token": "t.nm", "reason": "r"}],
            "superseded": [{"token": "t.super", "reason": ""}], "rows": [{"m3Token": "t.row", "key": "k"}]}
print(classify(["badge"], run)["t.row"]["state"], classify(["badge"], run)["t.manual"]["state"])`);
    expect(code).toBe(0);
    expect(out.trim()).toBe("measured-planned not-yet-measured");
  });
});
