import { describe, expect, test } from "bun:test";
import { fetchComposeToken } from "../../scripts/conformance/matrix-reference";

describe("fetchComposeToken retries", () => {
  test("retries HTTP 503 with growing pauses and succeeds on the third attempt", async () => {
    let calls = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        calls += 1;
        if (calls < 3) return new Response("service unavailable", { status: 503 });
        return new Response("object ColorLightTokens {}", { status: 200 });
      },
    });
    const delays: number[] = [];
    try {
      const bytes = await fetchComposeToken(`${server.url}ColorLightTokens.kt`, "ColorLightTokens.kt", {
        attempts: 3,
        baseDelayMs: 50,
        sleep: async (ms) => { delays.push(ms); },
      });
      expect(new TextDecoder().decode(bytes)).toBe("object ColorLightTokens {}");
      expect(calls).toBe(3);
      expect(delays).toEqual([50, 100]);
    } finally {
      server.stop(true);
    }
  });

  test("retries HTTP 429 and succeeds on retry", async () => {
    let calls = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        calls += 1;
        if (calls === 1) return new Response("rate limited", { status: 429 });
        return new Response("object ElevationTokens {}", { status: 200 });
      },
    });
    const delays: number[] = [];
    try {
      const bytes = await fetchComposeToken(`${server.url}ElevationTokens.kt`, "ElevationTokens.kt", {
        attempts: 3,
        baseDelayMs: 25,
        sleep: async (ms) => { delays.push(ms); },
      });
      expect(new TextDecoder().decode(bytes)).toBe("object ElevationTokens {}");
      expect(calls).toBe(2);
      expect(delays).toEqual([25]);
    } finally {
      server.stop(true);
    }
  });

  test("reports the clear last HTTP error after exhausting 3 tries on 5xx", async () => {
    let calls = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        calls += 1;
        return new Response("bad gateway", { status: calls === 3 ? 503 : 502 });
      },
    });
    const delays: number[] = [];
    try {
      await expect(
        fetchComposeToken(`${server.url}ShapeTokens.kt`, "ShapeTokens.kt", {
          attempts: 3,
          baseDelayMs: 10,
          sleep: async (ms) => { delays.push(ms); },
        }),
      ).rejects.toThrow("Compose token fetch for ShapeTokens.kt returned HTTP 503 (attempt 3/3)");
      expect(calls).toBe(3);
      expect(delays).toEqual([10, 20]);
    } finally {
      server.stop(true);
    }
  });

  test("does not retry non-retryable HTTP 404", async () => {
    let calls = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        calls += 1;
        return new Response("not found", { status: 404 });
      },
    });
    const delays: number[] = [];
    try {
      await expect(
        fetchComposeToken(`${server.url}MissingTokens.kt`, "MissingTokens.kt", {
          attempts: 3,
          baseDelayMs: 10,
          sleep: async (ms) => { delays.push(ms); },
        }),
      ).rejects.toThrow("Compose token fetch for MissingTokens.kt returned HTTP 404 (attempt 1/3)");
      expect(calls).toBe(1);
      expect(delays).toEqual([]);
    } finally {
      server.stop(true);
    }
  });

  test("retries network errors with growing pauses and surfaces the final error", async () => {
    // Bind and immediately stop a server to obtain an unused local port that refuses connections.
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () => new Response("ok"),
    });
    const url = `${server.url}PaletteTokens.kt`;
    server.stop(true);

    const delays: number[] = [];
    await expect(
      fetchComposeToken(url, "PaletteTokens.kt", {
        attempts: 3,
        baseDelayMs: 15,
        sleep: async (ms) => { delays.push(ms); },
      }),
    ).rejects.toThrow(/Compose token fetch for PaletteTokens\.kt failed \(attempt 3\/3\):/);
    expect(delays).toEqual([15, 30]);
  });
});
