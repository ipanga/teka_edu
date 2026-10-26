import Link from "next/link";

/** Leaf brand mark (same drawing as the Phase 2B prototypes). */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <circle cx="16" cy="16" r="15" fill="#254F43" />
      <path
        d="M16 24v-8.5M16 15.5c0-4 2.8-6.5 7-6.5 0 4.2-2.8 6.5-7 6.5ZM16 18c0-3.2-2.3-5.2-6-5.2 0 3.4 2.3 5.2 6 5.2Z"
        fill="none"
        stroke="#FAF8F2"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link className="brand" href={href} aria-label="Teka Edu, accueil">
      <BrandMark />
      <span className="brand-name" aria-hidden="true">
        Teka <em>Edu</em>
      </span>
    </Link>
  );
}
