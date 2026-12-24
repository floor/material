import { relative, resolve } from "node:path";
import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter";

/** Project and case filters can match only skipped tests. */
export default class RequireTestReporter implements Reporter {
  private ranTest = false;
  private readonly pendingFiles = new Set(
    (JSON.parse(process.env.MTRL_PW_CHAIN ?? "[]") as string[]).map(file => resolve(file)),
  );

  onTestEnd(test: Pick<TestCase, "location">, result: Pick<TestResult, "status">): void {
    if (result.status === "skipped") return;
    this.ranTest = true;
    this.pendingFiles.delete(resolve(test.location.file));
  }

  async onEnd(result: Pick<FullResult, "status">): Promise<{ status: "failed" } | undefined> {
    if (result.status !== "passed" || process.argv.includes("--list")) return;
    if (this.pendingFiles.size) {
      console.error(`Playwright selected no tests that ran in: ${[...this.pendingFiles].map(file => relative(process.cwd(), file)).join(", ")}`);
      return { status: "failed" };
    }
    if (this.ranTest) return;
    console.error("Playwright selected no tests that ran.");
    return { status: "failed" };
  }

  printsToStdio(): boolean {
    return true;
  }
}
