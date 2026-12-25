import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
function cachedInstall(installStatus: number, verifyStatus = 0) {
  const home = mkdtempSync(join(tmpdir(), "browser-cache-"));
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
        INSTALL_STATUS: String(installStatus), VERIFY_STATUS: String(verifyStatus),
      },
      stderr: "pipe",
    });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    return result.stdout.toString().replaceAll(cache, "<cache>").replaceAll(home, "<tmp>");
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

test("an unsatisfiable cache or failed Playwright verification still uses the mirror", () => {
  const incomplete = cachedInstall(100);
  expect(incomplete).not.toContain("verify ");
  expect(incomplete.split("\n")).toContain("mirror");
  const invalid = cachedInstall(0, 1);
  expect(invalid).toContain("verify ");
  expect(invalid.split("\n")).toContain("mirror");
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
