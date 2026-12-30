import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GROUPS } from "../../scripts/ci-checks";

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };

interface WorkflowStep {
  name?: string;
  uses?: string;
  if?: string;
  run?: string;
  with?: { browsers?: string };
}

const ci = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as {
  jobs: { browser: {
    container: { image: string };
    env: { PLAYWRIGHT_CONTAINER: string };
    steps: WorkflowStep[];
    strategy: { matrix: { include: { browsers: string }[] } };
  } };
};
const browser = ci.jobs.browser;

test("only native browser sets use the warmer and browser install action", async () => {
  const cache = YAML.parse(await Bun.file(".github/workflows/cache.yml").text()) as {
    jobs: { browsers: { steps: WorkflowStep[] } };
  };
  const action = "./.github/actions/browsers";
  // The matrix is computed by the changes job from scripts/ci-checks.ts.
  expect(String(browser.strategy.matrix.include)).toBe("${{ fromJSON(needs.changes.outputs.browser_matrix) }}");
  const native = GROUPS
    .map(row => row.browsers)
    .filter(browsers => !/\b(?:firefox|webkit)\b/.test(browsers));
  const warmed = cache.jobs.browsers.steps.find(step => step.uses === action)?.with?.browsers;
  expect(new Set(native)).toEqual(new Set(["chromium"]));
  expect(warmed).toBe("chromium");
  expect(browser.steps.find(step => step.uses === action)?.if).toBe("env.PLAYWRIGHT_CONTAINER != 'true'");
});

test("Firefox and WebKit use an immutable Playwright image", () => {
  const needsImage = "(contains(matrix.browsers, 'firefox') || contains(matrix.browsers, 'webkit'))";
  expect(browser.container.image).toStartWith(`\${{ ${needsImage} && '`);
  expect(browser.container.image).toMatch(/'mcr\.microsoft\.com\/playwright@sha256:[a-f0-9]{64}' \|\| '' \}\}$/);
  expect(browser.env.PLAYWRIGHT_CONTAINER).toBe(`\${{ ${needsImage} && 'true' || 'false' }}`);
});

test("the Playwright version check rejects a mismatched container before browsers launch", () => {
  const step = browser.steps.find(step => step.name === "Check Playwright container version");
  expect(step?.if).toBe("env.PLAYWRIGHT_CONTAINER == 'true'");
  if (!step?.run) throw new Error("Missing Playwright version check");
  const scratch = mkdtempSync(join(tmpdir(), "browser-container-version-"));
  try {
    const pkg = join(scratch, "node_modules", "playwright");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ version: "1.63.1" }));
    for (const driverVersion of ["1.63.1", "1.63.0"]) {
      writeFileSync(join(scratch, ".docker-info"), JSON.stringify({ driverVersion }));
      const result = Bun.spawnSync(["bash", "-c", step.run], {
        cwd: scratch,
        env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: scratch },
        stderr: "pipe",
      });
      if (driverVersion === "1.63.1") {
        expect(result.exitCode, result.stderr.toString()).toBe(0);
      } else {
        expect(result.exitCode).toBe(1);
        expect(result.stderr.toString()).toContain("container is 1.63.0, but bun.lock installs 1.63.1");
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

// Run the cache path with an isolated home. Intercept every privileged command
// and stop at the mirror boundary, before it can read the host's apt archives.
function cachedInstall(installStatus: number, verifyStatus = 0, cacheKey = "v2-playwright-packages-test-key") {
  const home = mkdtempSync(join(tmpdir(), "browser-cache-"));
  const ghOutput = join(home, "gh-output");
  writeFileSync(ghOutput, "");
  try {
    const cache = join(home, ".cache/playwright-packages");
    mkdirSync(cache, { recursive: true });
    for (const name of ["libasound2-data", "libasound2t64"]) writeFileSync(join(cache, name + ".deb"), "");
    const result = Bun.spawnSync(["bash", "-c", `
      source .github/actions/browsers/install-deps.sh
      sudo() {
        case "$1" in
          tee) cat >/dev/null ;;
          apt-get) [[ $2 == clean ]] ;;
          *) echo "cache $*"; return "$INSTALL_STATUS" ;;
        esac
      }
      node() { echo "verify $*"; return "$VERIFY_STATUS"; }
      install_from_mirror() { echo mirror; exit 0; }
      main
    `], {
      env: {
        ...process.env, HOME: home, RUNNER_TEMP: home, BROWSERS: "chromium", CACHED: "true",
        CACHE_KEY: cacheKey, GITHUB_OUTPUT: ghOutput,
        INSTALL_STATUS: String(installStatus), VERIFY_STATUS: String(verifyStatus),
      },
      stderr: "pipe",
    });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    const outFile = readFileSync(ghOutput, "utf8");
    return `${result.stdout.toString()}\n${outFile}`.replaceAll(cache, "<cache>").replaceAll(home, "<tmp>");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

test("a cache hit solves paired upgrades together offline without package removals", () => {
  const output = cachedInstall(0);
  const calls = output.split("\n").filter(line => line.startsWith("cache "));
  expect(calls).toHaveLength(1);
  expect(calls[0]).toContain("timeout --kill-after=15s 2m apt-get ");
  expect(calls[0]).toContain("--no-remove");
  expect(calls[0]).toContain("-o Dir::Etc::sourcelist= -o Dir::Etc::sourceparts= ");
  expect(calls[0]).toMatch(/-o Dir::State::lists=<tmp>\/playwright-lists\.[a-zA-Z0-9]+ /);
  expect(calls[0]).toContain("-o Dir::Cache::pkgcache= ");
  expect(calls[0]).toContain("-o Dir::Cache::srcpkgcache= ");
  expect(calls[0]).toEndWith("install <cache>/libasound2-data.deb <cache>/libasound2t64.deb");
  expect(output).toContain("verify node_modules/playwright/cli.js install-deps --dry-run chromium");
  expect(output.split("\n")).not.toContain("mirror");
});

test("an unsatisfiable cache or failed Playwright verification flags the poisoned key and uses the mirror", () => {
  const key = "v2-playwright-packages-Linux-X64-host-ubuntu24-20261220.1.0-deadbeef-1.66.1-chromium-0123456789abcdef";
  const incomplete = cachedInstall(100, 0, key);
  expect(incomplete).not.toContain("verify ");
  expect(incomplete.split("\n")).toContain("mirror");
  expect(incomplete).toContain(`Rejected system package cache key=${key}`);
  expect(incomplete).toContain("poisoned=true");
  expect(incomplete).toContain(`rejected_key=${key}`);
  const invalid = cachedInstall(0, 1, key);
  expect(invalid).toContain("verify ");
  expect(invalid.split("\n")).toContain("mirror");
  expect(invalid).toContain(`Rejected system package cache key=${key}`);
  expect(invalid).toContain("poisoned=true");
  expect(invalid).toContain(`rejected_key=${key}`);
});

interface PackageCacheStep {
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: { key: string; path: string; "lookup-only"?: boolean };
}

function packageCacheJob(
  cache: Map<string, readonly string[] | null>,
  keys: Record<string, string>,
  mirrorStatus = 0,
  failFirstDownload = false,
) {
  const { runs } = YAML.parse(readFileSync(".github/actions/browsers/action.yml", "utf8")) as {
    runs: { steps: PackageCacheStep[] };
  };
  const home = mkdtempSync(join(tmpdir(), "browser-cache-job-"));
  const outputs: Record<string, Record<string, string>> = { keys };
  const lookups: string[] = [];
  const downloads: string[] = [];
  const saves: string[] = [];
  let install = "";
  let status = 0;
  const value = (part: string): string | boolean => {
    const ref = /^steps\.([\w-]+)\.outputs\.([\w-]+)$/.exec(part);
    if (ref) return outputs[ref[1]]?.[ref[2]] ?? "";
    if (part === "!cancelled()") return true;
    if (part.startsWith("'") && part.endsWith("'")) return part.slice(1, -1);
    throw new Error(`Unsupported cache fixture expression: ${part}`);
  };
  const evaluate = (input: string) => {
    const expression = input.replace(/^\$\{\{\s*|\s*\}\}$/g, "");
    let result: string | boolean = false;
    for (const alternative of expression.split(" || ")) {
      result = true;
      for (const term of alternative.split(" && ")) {
        const comparison = /^(.*?) (==|!=) (.*?)$/.exec(term);
        result = comparison
          ? (value(comparison[1]) === value(comparison[3])) === (comparison[2] === "==")
          : value(term);
        if (!result) break;
      }
      if (result) break;
    }
    return result;
  };
  try {
    for (const step of runs.steps) {
      // GitHub applies an implicit success() unless a status function is present.
      if (status !== 0 && !step.if?.includes("!cancelled()")) continue;
      if (step.if && !evaluate(step.if)) continue;
      if (step.id === "clean-packages") {
        const cleaned = Bun.spawnSync(["bash", "-c", step.run!], { env: { ...process.env, HOME: home } });
        expect(cleaned.exitCode, "remove partial archives before the retry").toBe(0);
      } else if (step.id === "deps") {
        const out = join(home, "outputs");
        writeFileSync(out, "");
        const localApt = join(home, "apt");
        mkdirSync(localApt);
        const result = Bun.spawnSync(["bash", "-c", `
          source .github/actions/browsers/install-deps.sh
          sudo() {
            case "$1" in
              tee) cat >/dev/null ;;
              apt-get) [[ $2 == clean ]] && rm -f "$TEST_APT"/*.deb ;;
              *) echo offline; [[ $* != *poisoned.deb* ]] ;;
            esac
          }
          node() { echo verify; }
          install_from_mirror() {
            [[ ! -e "$HOME/.cache/playwright-packages/poisoned.deb" ]] || return 33
            echo mirror
            printf 'fresh archive\n' > "$TEST_APT/fresh.deb"
            return "$TEST_MIRROR_STATUS"
          }
          main "$TEST_APT"
        `], { env: {
          ...process.env, HOME: home, RUNNER_TEMP: home, BROWSERS: "chromium", GITHUB_OUTPUT: out,
          CACHED: String(evaluate(step.env!.CACHED)),
          CACHE_RESTORED: step.env!.CACHE_RESTORED ? String(evaluate(step.env!.CACHE_RESTORED)) : "true",
          CACHE_KEY: String(evaluate(step.env!.CACHE_KEY)),
          TEST_APT: localApt, TEST_MIRROR_STATUS: String(mirrorStatus),
        }, stderr: "pipe" });
        status = result.exitCode;
        install = result.stdout.toString();
        outputs.deps = Object.fromEntries(readFileSync(out, "utf8").trim().split("\n")
          .filter(Boolean).map(line => line.split("=")));
      } else if (step.with && step.with.path.startsWith("~/.cache/playwright-package")) {
        const key = String(evaluate(step.with.key));
        const path = join(home, step.with.path.slice(2));
        const marker = step.with.path.endsWith("-rejection");
        if (step.uses?.startsWith("actions/cache/restore@")) {
          const entry = cache.get(key);
          const restored = failFirstDownload && downloads.length === 0 ? null : entry;
          if (step.with["lookup-only"]) {
            lookups.push(key);
            outputs[step.id!] = { "cache-hit": entry !== undefined ? "true" : "" };
          } else {
            downloads.push(key);
            outputs[step.id!] = { "cache-hit": restored ? "true" : "" };
          }
          if (!step.with["lookup-only"] && entry !== undefined) {
            mkdirSync(path, { recursive: true });
            // An extraction failure can leave partial files on disk.
            for (const name of restored ?? ["poisoned.deb"]) writeFileSync(join(path, name), "");
          }
        } else if (step.uses?.startsWith("actions/cache/save@")) {
          expect(cache.has(key), "cache entries are immutable").toBe(false);
          cache.set(key, marker ? [readFileSync(path, "utf8").trim()] : readdirSync(path));
          saves.push(key);
        }
      }
    }
    return { status, install, lookups, downloads, saves };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

const recoveryKeys = {
  packages: "v2-original",
  packages_rejected: "v2-original-rejected",
  packages_rotated: "v2-rotated",
  packages_rotated_rejected: "v2-rotated-rejected",
};

test.each([
  ["invalid", ["poisoned.deb"], 0],
  ["failed extraction", null, 0],
  ["empty", [], 0],
  ["invalid and a failed mirror", ["poisoned.deb"], 100],
] as const)("%s exact hit rotates across jobs and only a clean mirror job refills the cache", (scenario, files, status) => {
  const k = recoveryKeys;
  const cache = new Map<string, readonly string[] | null>([[k.packages, files]]);
  const rejected = packageCacheJob(cache, k, status);
  const next = packageCacheJob(cache, k);
  expect(next.downloads).toEqual([]);
  expect(next.lookups).toEqual([k.packages_rejected, k.packages_rotated_rejected, k.packages_rotated]);
  expect(rejected.status, scenario).toBe(status);
  expect(rejected.install).toContain(`Rejected system package cache key=${k.packages}`);
  expect(rejected.install).toContain("mirror");
  expect(rejected.lookups).toEqual([k.packages_rejected, k.packages]);
  expect(rejected.downloads).toEqual(files === null ? [k.packages, k.packages] : [k.packages]);
  if (files === null || files.length === 0) expect(rejected.install.split("\n")).not.toContain("offline");
  expect(rejected.saves).toEqual([k.packages_rejected]);
  expect(cache.get(k.packages_rejected)).toEqual([k.packages]);
  expect(cache.get(k.packages)).toEqual(files);

  expect(next.status).toBe(0);
  expect(next.install).not.toContain("offline");
  expect(next.install).toContain("mirror");
  expect(next.saves).toEqual([k.packages_rotated]);
  expect(cache.get(k.packages_rotated)).toEqual(["fresh.deb"]);

  const warm = packageCacheJob(cache, k);
  expect(warm.status).toBe(0);
  expect(warm.lookups).toEqual(next.lookups);
  expect(warm.downloads).toEqual([k.packages_rotated]);
  expect(warm.install).toContain("installed from the cache");
  expect(warm.install.split("\n")).not.toContain("mirror");
  expect(warm.saves).toEqual([]);
});

test("a transient download failure retries the same exact entry without recording rejection", () => {
  const k = recoveryKeys;
  const cache = new Map<string, readonly string[] | null>([[k.packages, ["valid.deb"]]]);
  const result = packageCacheJob(cache, k, 0, true);
  expect(result.downloads).toEqual([k.packages, k.packages]);
  expect(result.install).toContain("installed from the cache");
  expect(result.install.split("\n")).not.toContain("mirror");
  expect(result.saves).toEqual([]);
});

test("a rejected rotated entry disables archive reads and writes for the exact identity", () => {
  const k = recoveryKeys;
  const cache = new Map<string, readonly string[] | null>([
    [k.packages_rejected, [k.packages]],
    [k.packages_rotated, ["poisoned.deb"]],
  ]);
  const rejected = packageCacheJob(cache, k);
  expect(rejected.install).toContain(`Rejected system package cache key=${k.packages_rotated}`);
  expect(rejected.saves).toEqual([k.packages_rotated_rejected]);
  const next = packageCacheJob(cache, k);
  expect(next.lookups).toEqual([k.packages_rejected, k.packages_rotated_rejected]);
  expect(next.install).toContain("mirror");
  expect(next.saves).toEqual([]);
});

const mirrorRepair = (updateStatus = 0, repairStatus = 0) => {
  const run = Bun.spawnSync(["bash", "-c", `
    source .github/actions/browsers/install-deps.sh
    sudo() {
      [[ $1 == DEBIAN_FRONTEND=noninteractive && $2 == timeout && $3 == --kill-after=15s && $4 == 2m ]] || return 99
      shift 4
      "$@"
    }
    dpkg() { printf 'dpkg %s\n' "$*"; return 1; }
    apt-get() {
      printf 'apt-get %s\n' "$*"
      if [[ $1 == update ]]; then return "$UPDATE_STATUS"; fi
      return "$REPAIR_STATUS"
    }
    export -f dpkg apt-get
    export UPDATE_STATUS=$1 REPAIR_STATUS=$2
    playwright=(echo playwright)
    browsers=(chromium)
    install_attempt 1 2m
  `, "bash", String(updateStatus), String(repairStatus)]);
  return { status: run.exitCode, calls: run.stdout.toString().trim().split("\n") };
};

test("the mirror refreshes apt before repair and forbids package removals", () => {
  expect(mirrorRepair()).toEqual({
    status: 0,
    calls: [
      "apt-get update",
      "dpkg --configure -a",
      "apt-get -y --no-remove -f install",
      "playwright install-deps chromium",
    ],
  });
});

test("a failed apt refresh or unsafe repair stops before Playwright", () => {
  expect(mirrorRepair(100)).toEqual({ status: 100, calls: ["apt-get update"] });
  expect(mirrorRepair(0, 100)).toEqual({
    status: 100,
    calls: ["apt-get update", "dpkg --configure -a", "apt-get -y --no-remove -f install"],
  });
});

// Isolate the retry from apt so outcomes are deterministic and no host packages change.
const mirrorWithRetry = (retry: string, ...outcomes: string[]) => {
  const run = Bun.spawnSync(["bash", "-c", `
    source .github/actions/browsers/install-deps.sh
    DEPS_TIMEOUT=23m
    DEPS_RETRY_TIMEOUT=$1
    shift
    statuses="$*"
    sleep() { echo "sleep $*"; }
    install_attempt() {
      local status
      echo "attempt $1 budget $2"
      read -r status statuses <<< "$statuses"
      return "$status"
    }
    install_from_mirror
  `, "bash", retry, ...outcomes]);
  return { status: run.exitCode, output: run.stdout.toString() };
};

const mirror = (...outcomes: string[]) => mirrorWithRetry("10m", ...outcomes);

test("main CI disables timed-out mirror retries but retries transient failures with backoff", () => {
  const timedOut = mirrorWithRetry("0", "124", "0");
  expect(timedOut.status).toBe(124);
  expect(timedOut.output).not.toContain("attempt 2");
  expect(browser.steps.find(step => step.uses === "./.github/actions/browsers")?.with?.["deps-retry-timeout"]).toBe("0");

  const recoveredAfterOne = mirrorWithRetry("0", "100", "0");
  expect(recoveredAfterOne.status).toBe(0);
  expect(recoveredAfterOne.output).toContain("exited 100");
  expect(recoveredAfterOne.output).toContain("retrying in 15s");
  expect(recoveredAfterOne.output).toContain("sleep 15");
  expect(recoveredAfterOne.output).toContain("attempt 2 budget 23m");
  expect(recoveredAfterOne.output).toContain("mirror attempt 2 succeeded");

  const recoveredAfterTwo = mirrorWithRetry("0", "100", "100", "0");
  expect(recoveredAfterTwo.status).toBe(0);
  expect(recoveredAfterTwo.output).toContain("sleep 15");
  expect(recoveredAfterTwo.output).toContain("sleep 30");
  expect(recoveredAfterTwo.output).toContain("mirror attempt 3 succeeded");

  const transientThenTimeout = mirrorWithRetry("0", "100", "124", "0");
  expect(transientThenTimeout.status).toBe(124);
  expect(transientThenTimeout.output).not.toContain("attempt 3");
});

test("a successful dependency install runs only once", () => {
  const result = mirror("0");
  expect(result.status).toBe(0);
  expect(result.output).toContain("mirror attempt 1 succeeded");
  expect(result.output).not.toContain("attempt 2");
});

test("a timed-out dependency install retries once", () => {
  const result = mirror("124", "0");
  expect(result.status).toBe(0);
  expect(result.output).toContain("exited 124");
  expect(result.output).toContain("attempt 1 budget 23m");
  expect(result.output).toContain("attempt 2 budget 10m");
  expect(result.output).toContain("mirror attempt 2 succeeded");
});

test("the HTTPS fallback preserves suites, security keys and other repositories", () => {
  const scratch = mkdtempSync(join(tmpdir(), "browser-apt-sources-"));
  try {
    const source = join(scratch, "original");
    const dest = join(scratch, "fallback");
    mkdirSync(join(source, "sources.list.d"), { recursive: true });
    const ubuntu = [
      "Types: deb",
      "URIs: mirror+file:/etc/apt/apt-mirrors.txt",
      "Suites: noble noble-updates noble-security",
      "Components: main universe",
      "Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg",
      "",
    ].join("\n");
    const cloud = "deb http://us-east-2.ec2.archive.ubuntu.com/ubuntu/ noble main\n";
    const other = "deb https://example.org/packages stable main\n";
    const sourceFile = join(source, "sources.list.d", "ubuntu.sources");
    writeFileSync(sourceFile, ubuntu);
    writeFileSync(join(source, "sources.list"), cloud);
    writeFileSync(join(source, "sources.list.d", "other.list"), other);

    const result = Bun.spawnSync(["bash", "-c",
      'source .github/actions/browsers/install-deps.sh; make_https_sources "$1" "$2"',
      "bash", source, dest], { stderr: "pipe" });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    const archive = "https://archive.ubuntu.com/ubuntu/";
    expect(readFileSync(join(dest, "sources.list"), "utf8")).toBe(`deb ${archive} noble main\n`);
    expect(readFileSync(join(dest, "sources.list.d", "ubuntu.sources"), "utf8"))
      .toBe(ubuntu.replace("mirror+file:/etc/apt/apt-mirrors.txt", archive));
    expect(readFileSync(join(dest, "sources.list.d", "other.list"), "utf8")).toBe(other);
    expect(readFileSync(sourceFile, "utf8")).toBe(ubuntu);
    expect(readFileSync(join(dest, "apt.conf"), "utf8")).toContain(`"${dest}/sources.list.d"`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("a second dependency install failure fails setup", () => {
  const result = mirror("124", "100");
  expect(result.status).toBe(100);
  expect(result.output).toContain("exited 100");
  expect(result.output).toContain("on its second attempt");
  expect(result.output).not.toContain("attempt 3");
});

test("repeated transient dependency install failures stop after three attempts", () => {
  const result = mirrorWithRetry("0", "100", "100", "100", "0");
  expect(result.status).toBe(100);
  expect(result.output).toContain("sleep 15");
  expect(result.output).toContain("sleep 30");
  expect(result.output).toContain("on attempt 3/3");
  expect(result.output).not.toContain("attempt 4");
});

test("preview verification in publish.yml retries Chromium setup with backoff", async () => {
  const publish = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as {
    jobs: { "preview-verify": { steps: WorkflowStep[] } };
  };
  const step = publish.jobs["preview-verify"].steps.find(entry => entry.name === "Verify the packed preview as a consumer");
  expect(step?.run).toContain("bunx playwright install --with-deps chromium");
  expect(step?.run).toContain("sleep");
});

test("browser and package cache keys include namespace, runner image, arch, and bun.lock hash, and skip on missing identity", async () => {
  const action = YAML.parse(await Bun.file(".github/actions/browsers/action.yml").text()) as {
    runs: { steps: Array<WorkflowStep & { id?: string; with?: Record<string, string> }> };
  };
  const keyStep = action.runs.steps.find(s => s.id === "keys");
  expect(keyStep?.run).toContain("scripts/ci-cache-keys.ts");

  // Browser and package cache steps must require exact hits (no restore-keys) and skip when key is empty.
  const browserCache = action.runs.steps.find(s => s.id === "browsers");
  const pkgRestore = action.runs.steps.find(s => s.id === "packages");
  const pkgSave = action.runs.steps.find(s => s.name === "Save system package cache");
  expect(browserCache?.with?.["restore-keys"]).toBeUndefined();
  expect(pkgRestore?.with?.["restore-keys"]).toBeUndefined();
  expect(browserCache?.if).toContain("steps.keys.outputs.browsers != ''");
  expect(pkgRestore?.if).toContain("steps.keys.outputs.packages != ''");
  expect(pkgSave?.if).toContain("steps.keys.outputs.packages != ''");

  // Shared key builder varies on lockfile alone, image alone, arch alone, and skips on missing identity.
  const { buildBrowserCacheKeys, buildBunStoreCacheKey } = await import("../../scripts/ci-cache-keys");
  const base = {
    runnerOs: "Linux",
    runnerArch: "X64",
    imageOs: "ubuntu24",
    imageVersion: "20261220.1.0",
    lockHash: "a".repeat(64),
    playwrightVersion: "1.66.1",
    registryDigest: "b".repeat(64),
    browsers: ["chromium"],
  };
  const k1 = buildBrowserCacheKeys(base);
  const kLock = buildBrowserCacheKeys({ ...base, lockHash: "c".repeat(64) });
  const kImg = buildBrowserCacheKeys({ ...base, imageVersion: "20261221.1.0" });
  const kArch = buildBrowserCacheKeys({ ...base, runnerArch: "ARM64" });
  const kOrder1 = buildBrowserCacheKeys({ ...base, browsers: ["webkit", "chromium"] });
  const kOrder2 = buildBrowserCacheKeys({ ...base, browsers: ["chromium", "webkit", "chromium"] });

  expect(k1).not.toBeNull();
  expect(k1!.browsers).toStartWith("v2-playwright-browsers-");
  expect(k1!.packages).toStartWith("v2-playwright-packages-");
  expect(k1!.packages).not.toBe(kLock!.packages);
  expect(k1!.browsers).not.toBe(kLock!.browsers);
  expect(k1!.packages).not.toBe(kImg!.packages);
  expect(k1!.packages).not.toBe(kArch!.packages);
  expect(kOrder1).toEqual(kOrder2);
  for (const key of ["packagesRotated", "packagesRejected", "packagesRotatedRejected"] as const) {
    expect(k1![key]).not.toBe(kLock![key]);
    expect(k1![key]).not.toBe(kImg![key]);
    expect(k1![key]).not.toBe(kArch![key]);
    expect(kOrder1![key].startsWith(k1![key])).toBe(false);
  }
  const keys = Object.values(k1!);
  for (const key of keys) {
    expect(keys.filter(other => other.startsWith(key))).toEqual([key]);
  }
  // Chromium-only key must NEVER be a prefix of Chromium+WebKit key (GitHub primary-key prefix matching).
  expect(kOrder1!.packages.startsWith(k1!.packages)).toBe(false);
  expect(kOrder1!.browsers.startsWith(k1!.browsers)).toBe(false);

  // Missing or unknown identity skips cache access.
  expect(buildBrowserCacheKeys({ ...base, imageOs: "" })).toBeNull();
  expect(buildBrowserCacheKeys({ ...base, imageVersion: "unknown" })).toBeNull();
  expect(buildBrowserCacheKeys({ ...base, lockHash: "" })).toBeNull();

  // Bun store keys separate host (with image version) and container (with pinned digest).
  const hostStore = buildBunStoreCacheKey({
    mode: "host",
    runnerOs: "Linux",
    runnerArch: "X64",
    imageOs: "ubuntu24",
    imageVersion: "20261220.1.0",
    bunVersion: "1.4.5",
    lockHash: "a".repeat(64),
  });
  const containerStore = buildBunStoreCacheKey({
    mode: "container",
    runnerOs: "Linux",
    runnerArch: "X64",
    containerDigest: "bc6ab0d6",
    bunVersion: "1.4.5",
    lockHash: "a".repeat(64),
  });
  expect(hostStore).toStartWith("v2-bun-store-Linux-X64-host-ubuntu24-20261220.1.0-1.4.5-");
  expect(containerStore).toStartWith("v2-bun-store-Linux-X64-container-bc6ab0d6-1.4.5-");
  expect(hostStore).not.toBe(containerStore);
  expect(buildBunStoreCacheKey({
    mode: "host", runnerOs: "Linux", runnerArch: "X64", imageOs: "ubuntu24", imageVersion: "", bunVersion: "1.4.5", lockHash: "a".repeat(64),
  })).toBeNull();
});

test("every workflow and composite action routes actions/cache through scripts/ci-cache-keys.ts with missing-identity skips", async () => {
  const { readdirSync } = await import("node:fs");
  const workflowFiles = readdirSync(".github/workflows")
    .filter(f => f.endsWith(".yml") || f.endsWith(".yaml"))
    .map(f => `.github/workflows/${f}`);
  const actionFiles = readdirSync(".github/actions", { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => `.github/actions/${d.name}/action.yml`);

  type AnyStep = WorkflowStep & { id?: string; with?: Record<string, string> };

  // No workflow may call actions/cache directly; all caches go through the composite actions.
  for (const file of workflowFiles) {
    const parsed = YAML.parse(await Bun.file(file).text()) as {
      jobs?: Record<string, { container?: { image?: string }; steps?: AnyStep[] }>;
    };
    for (const [jobId, job] of Object.entries(parsed.jobs ?? {})) {
      for (const step of job.steps ?? []) {
        expect(step.uses ?? "", `${file} job ${jobId} must not call actions/cache directly`).not.toMatch(/^actions\/cache(?:\/|$|@)/);
      }
      // Container jobs using bun-store-cache must pass the full sha256 digest from their container image.
      const bunCacheStep = (job.steps ?? []).find(s => s.uses === "./.github/actions/bun-store-cache");
      const image = job.container?.image ?? "";
      const digestMatch = /sha256:[0-9a-f]{64}/.exec(image);
      if (bunCacheStep && digestMatch) {
        expect(bunCacheStep.with?.["container-digest"] ?? "", `${file} job ${jobId} container digest`).toContain(digestMatch[0]);
      }
    }
  }

  // Every composite action calling actions/cache must compute keys via scripts/ci-cache-keys.ts,
  // reference steps.keys.outputs.<name>, skip on empty key, and forbid restore-keys.
  let cacheStepCount = 0;
  for (const file of actionFiles) {
    const parsed = YAML.parse(await Bun.file(file).text()) as {
      runs?: { steps?: AnyStep[] };
    };
    const steps = parsed.runs?.steps ?? [];
    const cacheSteps = steps.filter(s => /^actions\/cache(?:\/|$|@)/.test(s.uses ?? ""));
    if (cacheSteps.length === 0) continue;
    const keyStep = steps.find(s => s.id === "keys");
    expect(keyStep?.run ?? "", `${file} must compute keys via scripts/ci-cache-keys.ts`).toContain("scripts/ci-cache-keys.ts");
    for (const step of cacheSteps) {
      cacheStepCount++;
      const key = step.with?.key ?? "";
      const m = /^\$\{\{\s*steps\.keys\.outputs\.([a-z0-9_]+)\s*\}\}$/.exec(key);
      expect(m, `${file} cache key must come from steps.keys.outputs.* (got ${JSON.stringify(key)})`).not.toBeNull();
      expect(step.if ?? "", `${file} cache step must skip when key is empty`).toContain(`steps.keys.outputs.${m![1]} != ''`);
      expect(step.with?.["restore-keys"], `${file} cache step must not use restore-keys`).toBeUndefined();
    }
  }
  expect(cacheStepCount).toBeGreaterThanOrEqual(4);
});

test("ci-cache-keys.ts CLI emits exact keys to GITHUB_OUTPUT and empty strings when identity is missing", () => {
  const scratch = mkdtempSync(join(tmpdir(), "ci-cache-keys-cli-"));
  try {
    mkdirSync(join(scratch, "node_modules", "playwright"), { recursive: true });
    mkdirSync(join(scratch, "node_modules", "playwright-core"), { recursive: true });
    writeFileSync(join(scratch, "package.json"), JSON.stringify({ name: "tmp" }));
    writeFileSync(join(scratch, "bun.lock"), "lock-v1\n");
    writeFileSync(join(scratch, "node_modules", "playwright", "package.json"), JSON.stringify({ version: "1.66.1" }));
    writeFileSync(join(scratch, "node_modules", "playwright-core", "package.json"), JSON.stringify({ version: "1.66.1" }));
    writeFileSync(join(scratch, "node_modules", "playwright-core", "browsers.json"), JSON.stringify({ browsers: [] }));
    const scriptPath = join(process.cwd(), "scripts", "ci-cache-keys.ts");

    const outOk = join(scratch, "out-ok");
    writeFileSync(outOk, "");
    const okRun = Bun.spawnSync(["node", scriptPath, "browsers"], {
      cwd: scratch,
      env: {
        ...process.env,
        GITHUB_OUTPUT: outOk,
        RUNNER_OS: "Linux",
        RUNNER_ARCH: "X64",
        ImageOS: "ubuntu24",
        ImageVersion: "20261220.1.0",
        BROWSERS: "chromium",
      },
      stderr: "pipe",
    });
    expect(okRun.exitCode, okRun.stderr.toString()).toBe(0);
    const okLines = readFileSync(outOk, "utf8");
    expect(okLines).toContain("browsers=v2-playwright-browsers-Linux-X64-host-ubuntu24-20261220.1.0-");
    expect(okLines).toContain("packages=v2-playwright-packages-Linux-X64-host-ubuntu24-20261220.1.0-");

    const outMissing = join(scratch, "out-missing");
    writeFileSync(outMissing, "");
    const missingRun = Bun.spawnSync(["node", scriptPath, "browsers"], {
      cwd: scratch,
      env: {
        ...process.env,
        GITHUB_OUTPUT: outMissing,
        RUNNER_OS: "Linux",
        RUNNER_ARCH: "X64",
        ImageOS: "ubuntu24",
        ImageVersion: "",
        BROWSERS: "chromium",
      },
      stderr: "pipe",
    });
    expect(missingRun.exitCode, missingRun.stderr.toString()).toBe(0);
    expect(readFileSync(outMissing, "utf8")).toBe(
      "browsers=\npackages=\npackages_rotated=\npackages_rejected=\npackages_rotated_rejected=\n",
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
