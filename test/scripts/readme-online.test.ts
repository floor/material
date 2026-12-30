// test/scripts/readme-online.test.ts
/**
 * The `--online` README fetch, with the network replaced by a stub.
 *
 * md3.io and next.md3.io carry User-Agent `floor-check/readme`; every other
 * host keeps the previous request. Two anchors of one md3.io page share one
 * request, and an anchor the page does not contain still fails.
 */

import { describe, expect, test } from "bun:test";

import {
  README_CHECK_USER_AGENT,
  createReadmeOnlineFetch,
  md3AnchorFound,
  type ReadmeOnlineFetch,
} from "../../scripts/readme-online";

type Call = { url: string; userAgent: string | null; redirect: string | undefined };

function stub(pages: Record<string, string>): { calls: Call[]; fetchLink: ReadmeOnlineFetch } {
  const calls: Call[] = [];
  const fetchLink: ReadmeOnlineFetch = async (url, init) => {
    const headers = new Headers(init.headers);
    calls.push({
      url,
      userAgent: headers.get("User-Agent"),
      redirect: init.redirect,
    });
    const body = pages[url];
    return new Response(body ?? "", { status: body === undefined ? 404 : 200 });
  };
  return { calls, fetchLink };
}

describe("readme online fetch", () => {
  test("sends the check User-Agent only to md3.io and next.md3.io", async () => {
    const { calls, fetchLink } = stub({
      "https://md3.io/docs/theming/": "<h2 id=\"contrast\">Contrast</h2>",
      "https://next.md3.io/docs/theming/": "<h2 id=\"contrast\">Contrast</h2>",
      "https://github.com/floor/material": "readme",
    });
    const fetchOnlineLink = createReadmeOnlineFetch(fetchLink);

    await fetchOnlineLink("https://md3.io/docs/theming/#contrast");
    await fetchOnlineLink("https://next.md3.io/docs/theming/#contrast");
    await fetchOnlineLink("https://github.com/floor/material");

    expect(calls.map(call => call.userAgent)).toEqual([
      README_CHECK_USER_AGENT,
      README_CHECK_USER_AGENT,
      null,
    ]);
    expect(calls.map(call => call.redirect)).toEqual(["manual", "manual", "manual"]);
    expect(calls[2]?.url).toBe("https://github.com/floor/material");
  });

  test("fetches one md3.io page once for two anchors", async () => {
    const { calls, fetchLink } = stub({
      "https://md3.io/docs/theming/": "<h2 id=\"contrast\">Contrast</h2><h2 id=\"density\">Density</h2>",
    });
    const fetchOnlineLink = createReadmeOnlineFetch(fetchLink);

    const first = await fetchOnlineLink("https://md3.io/docs/theming/#contrast");
    const second = await fetchOnlineLink("https://md3.io/docs/theming/#density");

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://md3.io/docs/theming/");
    expect(md3AnchorFound("https://md3.io/docs/theming/#contrast", first)).toBe(true);
    expect(md3AnchorFound("https://md3.io/docs/theming/#density", second)).toBe(true);
  });

  test("a missing md3.io anchor still fails", async () => {
    const { calls, fetchLink } = stub({
      "https://md3.io/docs/theming/": "<h2 id=\"contrast\">Contrast</h2>",
    });
    const fetchOnlineLink = createReadmeOnlineFetch(fetchLink);
    const link = "https://md3.io/docs/theming/#missing";
    const fetched = await fetchOnlineLink(link);

    expect(calls).toHaveLength(1);
    expect(fetched.status).toBe("200");
    expect(md3AnchorFound(link, fetched)).toBe(false);
  });
});
