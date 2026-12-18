import { mkdir, open } from "node:fs/promises";
import { dirname } from "node:path";

export const runnerRetryBudget = ".cache/ci-retry-used";

export const screenshotFailureExit = 86;
const screenshotFailure = /^(?:page\.screenshot: )?Protocol error \(Page\.captureScreenshot\): Unable to capture screenshot$/;

export class RetryableRunnerError extends Error {
  constructor(
    public readonly signature: "artifact ECONNRESET" | "artifact HTTP 5xx" | "Page.captureScreenshot",
    cause: unknown,
    public readonly backoffMs = 0,
  ) {
    super(signature, { cause });
  }
}

export function screenshotError(error: unknown): unknown {
  if (error instanceof Error && screenshotFailure.test(error.message.split("\n", 1)[0])) {
    return new RetryableRunnerError("Page.captureScreenshot", error);
  }
  return error;
}

export async function withRunnerRetry<T>(
  budget: string,
  operation: (attempt: number) => Promise<T>,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
): Promise<T> {
  try {
    return await operation(1);
  } catch (error) {
    if (!(error instanceof RetryableRunnerError)) throw error;
    try {
      await mkdir(dirname(budget), { recursive: true });
      const claim = await open(budget, "wx");
      await claim.close();
    } catch (claimError) {
      if ((claimError as NodeJS.ErrnoException).code === "EEXIST") throw error;
      throw claimError;
    }
    console.error(error);
    console.log(`::warning::Retrying once after ${error.signature}`);
    if (error.backoffMs > 0) await wait(error.backoffMs);
    return operation(2);
  }
}
