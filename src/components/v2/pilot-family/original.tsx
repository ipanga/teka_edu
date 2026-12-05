/**
 * Phase 01 prototype markup shared by the chooser and the child screens (prototypes/v2-phase01
 * app/js/lib/dom.js and ui/mascot.js): same icon geometry, same DOM classes. No client state.
 */
import type { ReactNode } from "react";
import { Icon as AppIcon } from "@/components/ui/Icon";

export type OriginalIconName = "play" | "sound" | "mute" | "people" | "back" | "restart" | "check" | "books" | "mouse";

const stroke = (d: string, strokeWidth: number) => (
  <path d={d} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
);

const SHAPES: Record<OriginalIconName, ReactNode> = {
  play: <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />,
  sound: (
    <>
      <path d="M4 9h3l5-4v14l-5-4H4Z" />
      {stroke("M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12", 2.2)}
    </>
  ),
  mute: (
    <>
      <path d="M4 9h3l5-4v14l-5-4H4Z" />
      {stroke("M16 9l5 6M21 9l-5 6", 2.4)}
    </>
  ),
  people: (
    <>
      <circle cx="8" cy="8" r="3.2" />
      <circle cx="16.5" cy="9" r="2.6" />
      <path d="M2.5 19.5c.6-3.6 3-5.5 5.5-5.5s4.9 1.9 5.5 5.5ZM14 19.5c.3-2.4 1.3-4.6 3-4.6 2 0 3.6 1.7 4 4.6Z" />
    </>
  ),
  back: stroke("M19 12H7M12 6l-6 6 6 6", 3),
  restart: (
    <>
      {stroke("M5 12a7 7 0 1 0 2.1-5", 2.4)}
      {stroke("M5 3.5V8h4.5", 2.4)}
    </>
  ),
  check: stroke("m5 12.5 4.5 4.5L19 7.5", 3.2),
  books: (
    <>
      <rect x="3" y="5" width="4.5" height="15" rx="1" />
      <rect x="9" y="3" width="4.5" height="17" rx="1" />
      <path d="m15.2 5.6 4.2-1.2 3.6 14.4-4.2 1.1Z" />
    </>
  ),
  mouse: (
    <>
      <rect x="6.5" y="3" width="11" height="18" rx="5.5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      {stroke("M12 3v6.5M6.5 9.5h11", 2.2)}
    </>
  ),
};

export function OriginalIcon({ name, className = "icon" }: { name: OriginalIconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true" focusable="false">
      {SHAPES[name]}
    </svg>
  );
}

/** Oka (decorative) and its speech bubble. Without a mascot image the figure keeps a neutral sprout mark. */
export function Mascot({ src, text }: { src: string | null; text: string }) {
  return (
    <div className="mascot mascot--lg" data-pose="wave">
      <div className="mascot__figure" aria-hidden="true">
        {src ? <img className="mascot__base" src={src} alt="" draggable={false} /> : <AppIcon name="sprout" />}
      </div>
      <p className="bubble">{text}</p>
    </div>
  );
}

export function Brand({ mascotSrc }: { mascotSrc: string | null }) {
  return (
    <span className="brand">
      {mascotSrc ? <img src={mascotSrc} alt="" draggable={false} /> : null}
      Teka <b>Edu</b>
    </span>
  );
}
