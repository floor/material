// scripts/ci-cache-keys.ts
//
// Shared CI cache-key builder for the warmer and all consumers (Item 5, #2174).
// Uses only Node built-ins so it runs identically under Node 22+ and Bun.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

export const CACHE_KEY_NAMESPACE = "v2";

const HEX64 = /^[0-9a-f]{64}$/;

const isValidIdentity = (value: string | undefined): value is string => {
  const trimmed = value?.trim();
  return Boolean(trimmed && trimmed.toLowerCase() !== "unknown");
};

const normalizeEngines = (browsers: readonly string[]): string[] =>
  [...new Set(browsers.map((b) => b.trim()).filter(Boolean))].sort();

export interface BrowserCacheKeyInput {
  runnerOs: string;
  runnerArch: string;
  imageOs: string;
  imageVersion: string;
  lockHash: string;
  playwrightVersion: string;
  registryDigest: string;
  browsers: readonly string[];
}

export interface BrowserCacheKeys {
  browsers: string;
  packages: string;
  packagesRotated: string;
  packagesRejected: string;
  packagesRotatedRejected: string;
}

/**
 * Build exact cache keys for Playwright browser binaries and Ubuntu system
 * packages. Returns `null` if any required identity is missing or unknown so
 * callers skip cache access rather than restoring or poisoning a shared key.
 */
export function buildBrowserCacheKeys(input: BrowserCacheKeyInput): BrowserCacheKeys | null {
  if (
    !isValidIdentity(input.runnerOs) ||
    !isValidIdentity(input.runnerArch) ||
    !isValidIdentity(input.imageOs) ||
    !isValidIdentity(input.imageVersion) ||
    !HEX64.test(input.lockHash) ||
    !isValidIdentity(input.playwrightVersion) ||
    !HEX64.test(input.registryDigest)
  ) {
    return null;
  }
  const engines = normalizeEngines(input.browsers);
  if (engines.length === 0) return null;
  const engineSet = engines.join("-");
  // Fixed-width digest of the canonical engine set prevents GitHub Actions
  // primary-key prefix matching (e.g. `chromium` matching `chromium-webkit`).
  const engineDigest = createHash("sha256").update(engines.join(",")).digest("hex").slice(0, 16);
  const host = `${input.runnerOs}-${input.runnerArch}-host-${input.imageOs}-${input.imageVersion}`;
  const suffix = `${input.lockHash}-${input.playwrightVersion}-${engineSet}-${engineDigest}`;
  return {
    browsers: `${CACHE_KEY_NAMESPACE}-playwright-browsers-${host}-${suffix}-${input.registryDigest}`,
    packages: `${CACHE_KEY_NAMESPACE}-playwright-packages-${host}-${suffix}`,
    packagesRotated: `${CACHE_KEY_NAMESPACE}-playwright-packages-rotated-${host}-${suffix}`,
    packagesRejected: `${CACHE_KEY_NAMESPACE}-playwright-packages-rejected-${host}-${suffix}`,
    packagesRotatedRejected: `${CACHE_KEY_NAMESPACE}-playwright-packages-rotated-rejected-${host}-${suffix}`,
  };
}

export type BunStoreCacheKeyInput =
  | {
    mode: "host";
    runnerOs: string;
    runnerArch: string;
    imageOs: string;
    imageVersion: string;
    bunVersion: string;
    lockHash: string;
  }
  | {
    mode: "container";
    runnerOs: string;
    runnerArch: string;
    containerDigest: string;
    bunVersion: string;
    lockHash: string;
  };

/**
 * Build an exact cache key for the Bun package store, separating host runners
 * (with exact runner image and version) from pinned CI containers (with their
 * pinned digest). Returns `null` if any required identity is missing.
 */
export function buildBunStoreCacheKey(input: BunStoreCacheKeyInput): string | null {
  if (
    !isValidIdentity(input.runnerOs) ||
    !isValidIdentity(input.runnerArch) ||
    !isValidIdentity(input.bunVersion) ||
    !HEX64.test(input.lockHash)
  ) {
    return null;
  }
  if (input.mode === "host") {
    if (!isValidIdentity(input.imageOs) || !isValidIdentity(input.imageVersion)) return null;
    return `${CACHE_KEY_NAMESPACE}-bun-store-${input.runnerOs}-${input.runnerArch}-host-${input.imageOs}-${input.imageVersion}-${input.bunVersion}-${input.lockHash}`;
  }
  if (!isValidIdentity(input.containerDigest)) return null;
  return `${CACHE_KEY_NAMESPACE}-bun-store-${input.runnerOs}-${input.runnerArch}-container-${input.containerDigest}-${input.bunVersion}-${input.lockHash}`;
}

export function sha256File(filePath: string): string | null {
  if (!existsSync(filePath)) return null;
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function writeOutput(lines: readonly string[]): void {
  const outputPath = process.env.GITHUB_OUTPUT;
  const text = `${lines.join("\n")}\n`;
  if (outputPath) appendFileSync(outputPath, text);
  else process.stdout.write(text);
}

const invokedDirectly = process.argv[1]?.endsWith("ci-cache-keys.ts");
if (invokedDirectly) {
  const mode = process.argv[2];
  const cwd = process.cwd();
  const lockHash = sha256File(join(cwd, "bun.lock")) ?? "";
  if (mode === "browsers") {
    const req = createRequire(join(cwd, "package.json"));
    const pwPkg = req("./node_modules/playwright/package.json") as { version?: string };
    const pwCorePkgPath = req.resolve("playwright-core/package.json");
    const registryDigest = sha256File(join(dirname(pwCorePkgPath), "browsers.json")) ?? "";
    const keys = buildBrowserCacheKeys({
      runnerOs: process.env.RUNNER_OS ?? "",
      runnerArch: process.env.RUNNER_ARCH ?? "",
      imageOs: process.env.ImageOS ?? "",
      imageVersion: process.env.ImageVersion ?? "",
      lockHash,
      playwrightVersion: pwPkg.version ?? "",
      registryDigest,
      browsers: (process.env.BROWSERS ?? "").split(/\s+/).filter(Boolean),
    });
    writeOutput([
      `browsers=${keys?.browsers ?? ""}`,
      `packages=${keys?.packages ?? ""}`,
      `packages_rotated=${keys?.packagesRotated ?? ""}`,
      `packages_rejected=${keys?.packagesRejected ?? ""}`,
      `packages_rotated_rejected=${keys?.packagesRotatedRejected ?? ""}`,
    ]);
  } else if (mode === "bun-store") {
    const containerDigest = process.env.CONTAINER_DIGEST ?? "";
    const key = containerDigest
      ? buildBunStoreCacheKey({
        mode: "container",
        runnerOs: process.env.RUNNER_OS ?? "",
        runnerArch: process.env.RUNNER_ARCH ?? "",
        containerDigest,
        bunVersion: process.env.BUN_VERSION ?? "",
        lockHash,
      })
      : buildBunStoreCacheKey({
        mode: "host",
        runnerOs: process.env.RUNNER_OS ?? "",
        runnerArch: process.env.RUNNER_ARCH ?? "",
        imageOs: process.env.ImageOS ?? "",
        imageVersion: process.env.ImageVersion ?? "",
        bunVersion: process.env.BUN_VERSION ?? "",
        lockHash,
      });
    writeOutput([`key=${key ?? ""}`]);
  } else {
    console.error("Usage: node scripts/ci-cache-keys.ts <browsers|bun-store>");
    process.exit(2);
  }
}
