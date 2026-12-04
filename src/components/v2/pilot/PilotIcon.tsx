/**
 * TEKA-V2-P03 child player icons: simple, large shapes a child recognises without reading.
 * Always decorative (aria-hidden): the control around them carries the French accessible name.
 */

/** Native Phase 01 geometry (prototype app/js/lib/dom.js). Each shape carries its own fill or stroke. */
const ORIGINAL_ICONS = {
  play: <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" />,
  home: (
    <>
      <path d="M3.5 11.5 12 4l8.5 7.5" fill="none" stroke="currentColor" strokeWidth={2.4} />
      <path d="M6 10.5V20h4.5v-5h3v5H18v-9.5" fill="currentColor" />
    </>
  ),
  mute: (
    <>
      <path d="M4 9h3l5-4v14l-5-4H4Z" fill="currentColor" />
      <path d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" strokeWidth={2.4} />
    </>
  ),
  // Named "sound" in the prototype.
  speaker: (
    <>
      <path d="M4 9h3l5-4v14l-5-4H4Z" fill="currentColor" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth={2.2} />
    </>
  ),
  books: (
    <g fill="currentColor">
      <rect x={3} y={5} width={4.5} height={15} rx={1} />
      <rect x={9} y={3} width={4.5} height={17} rx={1} />
      <path d="m15.2 5.6 4.2-1.2 3.6 14.4-4.2 1.1Z" />
    </g>
  ),
  pause: (
    <>
      <rect x={6} y={5} width={4.2} height={14} rx={1.4} fill="currentColor" />
      <rect x={13.8} y={5} width={4.2} height={14} rx={1.4} fill="currentColor" />
    </>
  ),
  replay: (
    <>
      <path d="M4 11V9a3 3 0 0 1 3-3h9" fill="none" stroke="currentColor" strokeWidth={2.4} />
      <path d="M14 3l3 3-3 3" fill="none" stroke="currentColor" strokeWidth={2.4} />
      <path d="M9 12.5 13 10v9l-4-2.5H7v-4Z" fill="currentColor" />
      <path d="M15.5 12.5a3 3 0 0 1 0 4" fill="none" stroke="currentColor" strokeWidth={2} />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth={3.2} />,
  next: <path d="M5 12h12M12 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth={3} />,
} as const;

/** Phase 03 additions with no prototype counterpart: outline only, stroked by their wrapping group. */
const SUPPLEMENTAL_ICONS = {
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.8-2.4 2.2-2.4 3.8" />
      <path d="M12 17.2v.2" />
    </>
  ),
  retry: (
    <>
      <path d="M4.5 12a7.5 7.5 0 0 1 13-5.1L20 9.5" />
      <path d="M20 4.5v5h-5" />
      <path d="M19.5 12a7.5 7.5 0 0 1-13 5.1L4 14.5" />
      <path d="M4 19.5v-5h5" />
    </>
  ),
  sprout: (
    <>
      <path d="M12 21v-9" />
      <path d="M12 12c0-4 3-6.5 7.5-6.5 0 4.5-3 6.5-7.5 6.5Z" />
      <path d="M12 14.5C12 11 9.5 9 5 9c0 3.8 2.6 5.5 7 5.5Z" />
    </>
  ),
  basket: (
    <>
      <path d="M3.5 10h17l-2 9.5h-13z" />
      <path d="M8 10 11 4.5M16 10l-3-5.5" />
    </>
  ),
  tray: (
    <>
      <path d="M3.5 13.5h5l1.5 2.5h4l1.5-2.5h5" />
      <path d="M5.5 6h13l2 7.5v5h-17v-5z" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.3v.2" />
    </>
  ),
} as const;

export type PilotIconName = keyof typeof ORIGINAL_ICONS | keyof typeof SUPPLEMENTAL_ICONS;

export function PilotIcon({ name, className }: { name: PilotIconName; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {name in ORIGINAL_ICONS ? (
        ORIGINAL_ICONS[name as keyof typeof ORIGINAL_ICONS]
      ) : (
        <g fill="none" stroke="currentColor" strokeWidth={2}>
          {SUPPLEMENTAL_ICONS[name as keyof typeof SUPPLEMENTAL_ICONS]}
        </g>
      )}
    </svg>
  );
}
