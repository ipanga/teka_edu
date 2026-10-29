/**
 * Hydration readiness regressions (Phase 3D readiness correction, tests/e2e/hydration.spec.ts).
 *
 * - `chunkBarrier(page)`: a controlled release barrier for the page's JavaScript chunks. While
 *   armed, every chunk request of the NEXT document is HELD (never answered differently, never
 *   failed); `release()` lets each one continue to the real server unchanged. A test thus sees the
 *   server-rendered HTML before React has attached any handler, then lets the real page hydrate.
 * - `nativeSubmissions(page, value)`: records every main-frame navigation that is not a plain GET
 *   without a query (a native form submission), as its method, the NAMES of its query keys and
 *   whether `value` appears in its URL or body, and ABORTS it in the browser: no such request is
 *   ever sent to the server. `value` must be a registered, non-credential sentinel.
 * Both are page routes: Playwright disables the HTTP cache of that page (every chunk is fetched).
 */
import type { Page } from "@playwright/test";

const CHUNK = /\/_next\/static\/chunks\/.+\.js(\?.*)?$/;

export type ChunkBarrier = { arm: () => void; release: () => void; held: () => number };

export async function chunkBarrier(page: Page): Promise<ChunkBarrier> {
  let armed = false;
  let held = 0;
  let open: () => void = () => {};
  let gate = Promise.resolve();
  await page.route(CHUNK, async (route) => {
    if (!armed) return route.fallback();
    held++;
    await gate;
    // The page may have navigated away meanwhile: the held request is then simply dropped.
    await route.fallback().catch(() => undefined);
  });
  return {
    arm: () => {
      gate = new Promise<void>((r) => (open = r));
      armed = true;
    },
    release: () => {
      armed = false;
      open();
    },
    held: () => held,
  };
}

export type NativeSubmission = { method: string; queryKeys: string[]; valueInUrl: boolean; valueInBody: boolean };

export async function nativeSubmissions(page: Page, value: string): Promise<{ list: () => NativeSubmission[] }> {
  const seen: NativeSubmission[] = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (!req.isNavigationRequest() || req.frame() !== page.mainFrame() || (req.method() === "GET" && url.search === "")) return route.fallback();
    seen.push({ method: req.method(), queryKeys: [...url.searchParams.keys()].sort(), valueInUrl: req.url().includes(value), valueInBody: (req.postData() ?? "").includes(value) });
    await route.abort("blockedbyclient");
  });
  return { list: () => [...seen] };
}
