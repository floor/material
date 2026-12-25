import { describe, expect, test } from "bun:test";
import type { Browser, BrowserContext, Page, Response } from "@playwright/test";
import config from "../../playwright.config";
import {
  DEFAULT_ACTION_TIMEOUT,
  DEFAULT_NAVIGATION_TIMEOUT,
  guardBrowser,
  guardContext,
  guardPage,
} from "../../browser-checks/fixtures";

function fakePage(status: number | null, url = "http://127.0.0.1:12345/?test") {
  const timeouts = { nav: 0, action: 0 };
  const page = {
    setDefaultNavigationTimeout(ms: number) { timeouts.nav = ms; },
    setDefaultTimeout(ms: number) { timeouts.action = ms; },
    async goto(target: string) {
      if (status === null) return null;
      return { status: () => status, url: () => target || url } as unknown as Response;
    },
  } as unknown as Page;
  return { page, timeouts };
}

describe("browser-checks fail-fast server error guard (#2079)", () => {
  test("playwright.config.ts caps navigationTimeout and actionTimeout well under the 30-min lane timeout", () => {
    expect(config.projects?.length).toBeGreaterThan(0);
    for (const project of config.projects ?? []) {
      expect(project.use?.navigationTimeout).toBe(DEFAULT_NAVIGATION_TIMEOUT);
      expect(project.use?.actionTimeout).toBe(DEFAULT_ACTION_TIMEOUT);
      expect(project.use?.navigationTimeout).toBeLessThan(config.timeout ?? 1_800_000);
      expect(project.use?.actionTimeout).toBeLessThan(config.timeout ?? 1_800_000);
    }
  });

  test("guardPage sets 30 s default timeouts and rejects immediately on 5xx responses", async () => {
    const { page, timeouts } = fakePage(500);
    guardPage(page);
    expect(timeouts.nav).toBe(DEFAULT_NAVIGATION_TIMEOUT);
    expect(timeouts.action).toBe(DEFAULT_ACTION_TIMEOUT);
    await expect(page.goto("http://127.0.0.1:4321/?selection-semantics"))
      .rejects.toThrow("Server error 500 for http://127.0.0.1:4321/?selection-semantics");
  });

  test("guardPage allows 200, 404, and null responses through unchanged", async () => {
    for (const status of [200, 404, null] as const) {
      const { page } = fakePage(status);
      guardPage(page);
      const res = await page.goto("http://127.0.0.1:4321/ok");
      expect(res ? res.status() : null).toBe(status);
    }
  });

  test("guardBrowser and guardContext guard pages created via newPage and newContext", async () => {
    const direct = fakePage(500);
    const viaContext = fakePage(503);
    const ctx = {
      newPage: async () => viaContext.page,
      pages: () => [viaContext.page],
      browser: () => null,
    } as unknown as BrowserContext;
    const browser = {
      newPage: async () => direct.page,
      newContext: async () => ctx,
    } as unknown as Browser;

    const guardedBrowser = guardBrowser(browser);
    const p1 = await guardedBrowser.newPage();
    expect(direct.timeouts.nav).toBe(DEFAULT_NAVIGATION_TIMEOUT);
    await expect(p1.goto("http://127.0.0.1/fail")).rejects.toThrow("Server error 500");

    const guardedCtx = await guardedBrowser.newContext();
    const p2 = await guardedCtx.newPage();
    expect(viaContext.timeouts.action).toBe(DEFAULT_ACTION_TIMEOUT);
    await expect(p2.goto("http://127.0.0.1/fail")).rejects.toThrow("Server error 503");

    const standaloneCtx = guardContext(ctx);
    expect(standaloneCtx.pages().length).toBe(1);
  });
});
