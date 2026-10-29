"use client";

import { useId, useState } from "react";
import type { ShownIllustration } from "@/shared/illustrations";

/**
 * Phase 3D.3 (Root finding D3-DROPPED-ILLUSTRATION-REFERENCES): EVERY illustration of one place
 * (the lesson as a whole, or one activity) is reachable, each with the alt text of its OWN
 * revision-bound descriptor. The accepted contract allows several different images at one place.
 * - One image: exactly the accepted single figure (task first, whole uncropped scene, no creator
 *   caption on parent screens).
 * - Several: a small manual gallery shows one whole scene at a time with « précédente » /
 *   « suivante » buttons and a polite position status; no autoplay, no cropping, no caption. Every
 *   image is in the HTML (the others hidden on screen), and the print view shows them all.
 * A plain <img>: no image optimisation, no public copy; the private endpoint answers no-store.
 */
export function LessonFigures({ list, label }: { list: readonly ShownIllustration[]; label: string }) {
  const [shown, setShown] = useState(0);
  const id = useId();
  if (list.length === 0) return null;
  if (list.length === 1) return <Figure ill={list[0]!} />;
  const at = Math.min(shown, list.length - 1);
  return (
    <div className="lesson-gallery" role="group" aria-roledescription="galerie" aria-label={label}>
      <div id={id}>
        {list.map((ill, i) => (
          <div key={`${ill.src}:${i}`} className={i === at ? "lesson-gallery-item" : "lesson-gallery-item is-off"}>
            <Figure ill={ill} eager />
          </div>
        ))}
      </div>
      <div className="lesson-gallery-nav">
        {/* Never disabled (a disabled focused button would drop the keyboard focus): it wraps around. */}
        <button type="button" className="btn btn-quiet btn-sm" aria-controls={id} onClick={() => setShown((at - 1 + list.length) % list.length)}>
          Illustration précédente
        </button>
        <p className="small muted" role="status">
          Illustration {at + 1} sur {list.length}
        </p>
        <button type="button" className="btn btn-quiet btn-sm" aria-controls={id} onClick={() => setShown((at + 1) % list.length)}>
          Illustration suivante
        </button>
      </div>
    </div>
  );
}

function Figure({ ill, eager = false }: { ill: ShownIllustration; eager?: boolean }) {
  return (
    <figure className="lesson-figure">
      {/* Gallery images load eagerly: a hidden lazy image would be missing from the print view. */}
      <img src={ill.src} alt={ill.alt} width={ill.width} height={ill.height} loading={eager ? "eager" : "lazy"} decoding="async" />
    </figure>
  );
}
