"use client";

/**
 * TEKA-V2-P03 one reviewed illustration, or a calm text fallback when it is not resolved.
 * `decorative` (alt="") is used only inside a control whose accessible name already says it.
 */
import type { MediaRef } from "@/shared/contracts/v2/media";
import { useIllustration } from "./PilotContext";
import styles from "./pilot.module.css";

export function PilotImage({ image, fallbackFr, decorative = false, className }: { image: MediaRef; fallbackFr: string; decorative?: boolean; className?: string }) {
  const asset = useIllustration(image);
  if (!asset) {
    return (
      <span className={[styles.imageFallback, className ?? ""].join(" ")} aria-hidden={decorative ? true : undefined}>
        {fallbackFr}
      </span>
    );
  }
  return (
    <img
      className={[styles.image, className ?? ""].join(" ")}
      src={asset.src}
      alt={decorative ? "" : asset.altFr}
      width={asset.widthPx}
      height={asset.heightPx}
      draggable={false}
      decoding="async"
    />
  );
}
