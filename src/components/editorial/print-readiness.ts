/**
 * PRINT-IMAGES-01: the lesson figures must be loaded before the A4 print is started. A single lesson
 * figure is `loading="lazy"` (LessonFigures, shared with the family view, unchanged). Below the fold it
 * has not been requested yet when « Imprimer (A4) » is clicked, and the print snapshot does not wait
 * for a lazy image, so the sheet showed an empty reserved frame. The editorial button now requests
 * every figure, waits for it (bounded) and only then prints; an image that fails or does not arrive
 * in time is reported to the user instead of being silently left out.
 */

/** The longest the A4 print waits for the lesson illustrations before it reports them unavailable. */
export const PRINT_IMAGE_WAIT_MS = 15_000;

/** The part of an <img> this readiness check uses (an HTMLImageElement in the browser). */
export type PrintImage = Pick<HTMLImageElement, "complete" | "naturalWidth" | "loading" | "src" | "decode" | "addEventListener" | "removeEventListener">;

/** Loaded with pixels: a broken image is `complete` too, but with no natural width. */
export const imageReady = (img: PrintImage): boolean => img.complete && img.naturalWidth > 0;

/**
 * Requests every image that is not ready (a lazy one becomes eager; a broken one is asked again; one
 * still loading is left to finish) and resolves `true` once all of them are loaded and decoded, or
 * `false` as soon as one fails or when `waitMs` has passed. Never rejects; every listener and the
 * timer are removed on settling. An aborted `signal` (the lesson was left while waiting) settles
 * `false` at once with the same cleanup; the caller then neither prints nor updates its state.
 */
export function preparePrintImages(imgs: readonly PrintImage[], waitMs: number = PRINT_IMAGE_WAIT_MS, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  const pending = imgs.filter((i) => !imageReady(i));
  if (pending.length === 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    let left = pending.length;
    let settled = false;
    const cleanups: (() => void)[] = [];
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const c of cleanups) c();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), waitMs);
    if (signal) {
      const onAbort = () => finish(false);
      signal.addEventListener("abort", onAbort, { once: true });
      cleanups.push(() => signal.removeEventListener("abort", onAbort));
    }
    for (const img of pending) {
      const onLoad = () => {
        // decode(): the pixels are ready for the print snapshot; a decode refusal leaves the final check to decide.
        void img
          .decode()
          .catch(() => undefined)
          .then(() => {
            left -= 1;
            if (left === 0) finish(pending.every(imageReady));
          });
      };
      const onError = () => finish(false);
      img.addEventListener("load", onLoad, { once: true });
      img.addEventListener("error", onError, { once: true });
      cleanups.push(() => {
        img.removeEventListener("load", onLoad);
        img.removeEventListener("error", onError);
      });
      if (img.loading === "lazy") img.loading = "eager"; // starts the request of a not-yet-requested lazy image
      if (img.complete) {
        // Complete but not ready = broken: setting src, even to the same URL, requests it again (retry).
        // (Chrome does not restart a request still in flight this way: a stalled one is simply awaited again.)
        const again = img.src;
        img.src = again;
      }
    }
  });
}
