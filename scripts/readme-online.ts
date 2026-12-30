// scripts/readme-online.ts
/**
 * The `--online` fetch of one README link.
 *
 * md3.io, and its subdomains such as next.md3.io, are fetched with the header
 * User-Agent `floor-check/readme`, so our own checks can be told from readers.
 * Every other host is fetched as before: the link as written, `redirect:
 * "manual"`, and no extra header.
 *
 * An md3.io page is fetched once. Status and text are cached by the URL
 * without the anchor, so two links that name different anchors of one page
 * share the request. The caller still checks each anchor against that text.
 */

export const README_CHECK_USER_AGENT = "floor-check/readme";

export type ReadmeOnlineFetch = (
  url: string,
  init: { redirect: "manual"; headers?: { "User-Agent": string } },
) => Promise<Response>;

export type OnlineLinkResult = {
  status: string;
  error: boolean;
  headers: Headers | null;
  text: string;
};

/** True for md3.io and a subdomain of it, including next.md3.io. */
export function isMd3Link(link: string): boolean {
  try {
    const host = new URL(link).hostname.toLowerCase();
    return host === "md3.io" || host.endsWith(".md3.io");
  } catch {
    return false;
  }
}

/** The request URL of an md3.io page: the link with its anchor removed. */
export function md3PageUrl(link: string): string {
  const hash = link.indexOf("#");
  return hash === -1 ? link : link.slice(0, hash);
}

/**
 * Whether an md3.io link's anchor is present. Same rule as before: only a
 * `https://md3.io/` link with an anchor, a 200, and a body is checked, and the
 * page must contain `id="<anchor>"`.
 */
export function md3AnchorFound(link: string, result: OnlineLinkResult): boolean {
  const anchor = link.startsWith("https://md3.io/") ? link.split("#")[1] : undefined;
  return anchor === undefined || result.error || result.status !== "200"
    || result.text.includes(`id="${anchor}"`);
}

/**
 * Fetch one online link. Pass the same function for every link of one run so
 * md3.io pages are reused. `sleep` defaults to the 5 s wait used on 429 and 503.
 */
export function createReadmeOnlineFetch(
  fetchLink: ReadmeOnlineFetch = (url, init) => fetch(url, init),
  sleep: (ms: number) => Promise<void> = (ms) => Bun.sleep(ms),
): (link: string) => Promise<OnlineLinkResult> {
  const pages = new Map<string, OnlineLinkResult>();

  return async (link: string): Promise<OnlineLinkResult> => {
    const md3 = isMd3Link(link);
    const url = md3 ? md3PageUrl(link) : link;
    const cached = md3 ? pages.get(url) : undefined;
    if (cached) return cached;

    const init = md3
      ? { redirect: "manual" as const, headers: { "User-Agent": README_CHECK_USER_AGENT } }
      : { redirect: "manual" as const };

    // GitHub answers 429 or 503 to a burst of requests: ask those once more.
    let response = await fetchLink(url, init).catch((error: Error) => error);
    if (!(response instanceof Error) && [429, 503].includes(response.status)) {
      await sleep(5_000);
      response = await fetchLink(url, init).catch((error: Error) => error);
    }

    const result: OnlineLinkResult = response instanceof Error
      ? { status: response.message, error: true, headers: null, text: "" }
      : {
        status: String(response.status),
        error: false,
        headers: response.headers,
        // The body is kept for every md3.io page so a later anchor of it can
        // be checked without fetching again. Other hosts are not read.
        text: md3 ? await response.text() : "",
      };
    if (md3) pages.set(url, result);
    return result;
  };
}
