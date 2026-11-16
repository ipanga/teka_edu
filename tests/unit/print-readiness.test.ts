/**
 * PRINT-IMAGES-01: « Imprimer (A4) » requests and awaits the lesson illustrations (bounded) before it
 * prints; a failing or late image is reported instead of silently printing an incomplete sheet, and
 * the next click asks for it again. The actual click path is exercised in real Chrome by the private
 * browser regression (october-print-fix/harness); these are the DOM-free rules of the helper.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PrintButton } from "@/components/editorial/PrintButton";
import { imageReady, preparePrintImages, PRINT_IMAGE_WAIT_MS, type PrintImage } from "@/components/editorial/print-readiness";

/** Stand-in for an <img>: `loading="lazy"` not yet requested until it turns eager or its src is set. */
class FakeImg extends EventTarget {
  complete = false;
  naturalWidth = 0;
  requests = 0;
  decodes = 0;
  listeners = 0;
  #loading: "lazy" | "eager";
  #src = "/api/v1/editorial/media/x";
  constructor(loading: "lazy" | "eager", ready = false) {
    super();
    this.#loading = loading;
    if (ready) Object.assign(this, { complete: true, naturalWidth: 960 });
  }
  get loading() {
    return this.#loading;
  }
  set loading(v: "lazy" | "eager") {
    if (this.#loading === "lazy" && v === "eager" && !this.complete) this.requests += 1;
    this.#loading = v;
  }
  get src() {
    return this.#src;
  }
  set src(v: string) {
    this.#src = v;
    this.requests += 1;
    this.complete = false;
  }
  decode() {
    this.decodes += 1;
    return Promise.resolve();
  }
  override addEventListener(...a: Parameters<EventTarget["addEventListener"]>) {
    this.listeners += 1;
    super.addEventListener(...a);
  }
  override removeEventListener(...a: Parameters<EventTarget["removeEventListener"]>) {
    this.listeners -= 1;
    super.removeEventListener(...a);
  }
  arrive() {
    Object.assign(this, { complete: true, naturalWidth: 960 });
    this.dispatchEvent(new Event("load"));
  }
  fail() {
    Object.assign(this, { complete: true, naturalWidth: 0 });
    this.dispatchEvent(new Event("error"));
  }
}
const asImgs = (...i: FakeImg[]) => i as unknown as PrintImage[];
const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => vi.useRealTimers());

describe("PRINT-IMAGES-01 print readiness", () => {
  it("a lesson with no image, or with every image loaded, is ready at once (no request, no listener)", async () => {
    await expect(preparePrintImages([])).resolves.toBe(true);
    const done = new FakeImg("lazy", true);
    await expect(preparePrintImages(asImgs(done))).resolves.toBe(true);
    expect(done.requests).toBe(0);
    expect(done.listeners).toBe(0);
    expect(done.loading).toBe("lazy");
  });

  it("a broken image (complete, no pixels) is not ready", () => {
    expect(imageReady({ complete: true, naturalWidth: 0 } as PrintImage)).toBe(false);
    expect(imageReady({ complete: false, naturalWidth: 0 } as PrintImage)).toBe(false);
    expect(imageReady({ complete: true, naturalWidth: 1 } as PrintImage)).toBe(true);
  });

  it("a below-the-fold lazy figure is requested (made eager) and the print waits for its load and decode", async () => {
    const img = new FakeImg("lazy");
    let result: boolean | null = null;
    void preparePrintImages(asImgs(img)).then((r) => (result = r));
    expect(img.loading).toBe("eager");
    expect(img.requests).toBe(1);
    await flush();
    expect(result).toBeNull(); // still waiting: nothing would be printed yet
    img.arrive();
    await flush();
    expect(result).toBe(true);
    expect(img.decodes).toBe(1);
    expect(img.listeners).toBe(0);
  });

  it("waits for EVERY pending image (gallery / several figures), and an already loaded one is not touched", async () => {
    const a = new FakeImg("lazy");
    const b = new FakeImg("eager");
    const c = new FakeImg("eager", true);
    let result: boolean | null = null;
    void preparePrintImages(asImgs(a, b, c)).then((r) => (result = r));
    a.arrive();
    await flush();
    expect(result).toBeNull();
    b.arrive();
    await flush();
    expect(result).toBe(true);
    expect(c.requests + c.decodes).toBe(0);
  });

  it("an image that fails reports `false` at once; the next attempt requests it again and can succeed", async () => {
    const img = new FakeImg("lazy");
    const first = preparePrintImages(asImgs(img));
    img.fail();
    await expect(first).resolves.toBe(false);
    expect(img.listeners).toBe(0);
    const second = preparePrintImages(asImgs(img));
    expect(img.requests).toBe(2); // eager on the first click, src set again on the retry
    img.arrive();
    await expect(second).resolves.toBe(true);
  });

  it("the wait is bounded: an image that never arrives reports `false` after PRINT_IMAGE_WAIT_MS, listeners removed", async () => {
    vi.useFakeTimers();
    const img = new FakeImg("lazy");
    let result: boolean | null = null;
    void preparePrintImages(asImgs(img)).then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(PRINT_IMAGE_WAIT_MS - 1);
    expect(result).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toBe(false);
    expect(img.listeners).toBe(0);
    expect(PRINT_IMAGE_WAIT_MS).toBeLessThanOrEqual(20_000);
  });

  it("a still-loading (stalled) image is awaited again, not restarted, and a late arrival makes the next attempt succeed", async () => {
    vi.useFakeTimers();
    const img = new FakeImg("lazy");
    const first = preparePrintImages(asImgs(img), 1_000);
    expect(img.requests).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(first).resolves.toBe(false);
    const again = preparePrintImages(asImgs(img), 1_000);
    expect(img.requests).toBe(1);
    img.arrive();
    await expect(again).resolves.toBe(true);
    await expect(preparePrintImages(asImgs(img), 1_000)).resolves.toBe(true);
  });

  it("a lazy image that already failed (scrolled into view earlier) is requested again on the first attempt", async () => {
    const img = new FakeImg("lazy");
    Object.assign(img, { complete: true, naturalWidth: 0 });
    const p = preparePrintImages(asImgs(img));
    expect(img.loading).toBe("eager");
    expect(img.requests).toBe(1);
    img.arrive();
    await expect(p).resolves.toBe(true);
  });

  it("leaving the lesson while waiting (abort) settles `false` at once, removes every listener and the timer; a late load changes nothing", async () => {
    vi.useFakeTimers();
    const img = new FakeImg("lazy");
    const controller = new AbortController();
    let result: boolean | null = null;
    void preparePrintImages(asImgs(img), PRINT_IMAGE_WAIT_MS, controller.signal).then((r) => (result = r));
    expect(img.listeners).toBe(2);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toBe(false);
    expect(img.listeners).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    img.arrive();
    await vi.advanceTimersByTimeAsync(PRINT_IMAGE_WAIT_MS);
    expect(result).toBe(false);
  });

  it("an already aborted signal resolves `false` without requesting any image", async () => {
    const img = new FakeImg("lazy");
    const controller = new AbortController();
    controller.abort();
    await expect(preparePrintImages(asImgs(img), PRINT_IMAGE_WAIT_MS, controller.signal)).resolves.toBe(false);
    expect(img.requests).toBe(0);
    expect(img.loading).toBe("lazy");
  });

  it("the button's server markup is unchanged from f03bd9c (same class, icon and label; no message)", () => {
    const html = renderToStaticMarkup(createElement(PrintButton));
    expect(html).toMatch(/^<button type="button" class="btn btn-secondary"><svg class="icon"[^>]*>.*<\/svg>Imprimer \(A4\)<\/button>$/);
    expect(html).not.toContain("aria-busy");
    expect(html).not.toContain('role="alert"');
  });
});
