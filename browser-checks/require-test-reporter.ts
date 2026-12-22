import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter";

/** Project and case filters can match only skipped tests. */
export default class RequireTestReporter implements Reporter {
  private ranTest = false;

  onTestEnd(_test: TestCase, result: TestResult): void {
    if (result.status !== "skipped") this.ranTest = true;
  }

  async onEnd(result: FullResult): Promise<{ status: "failed" } | undefined> {
    if (result.status !== "passed" || this.ranTest || process.argv.includes("--list")) return;
    console.error("Playwright selected no tests that ran.");
    return { status: "failed" };
  }

  printsToStdio(): boolean {
    return true;
  }
}
