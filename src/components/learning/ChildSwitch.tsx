import Link from "next/link";
import { ChildAvatar } from "@/components/children/ChildAvatar";
import { LEVEL_LABEL, type ChildSummary } from "@/shared/contracts/children";
import { familyHref } from "@/shared/links";

/**
 * Child switch of the learning pages: links to the SAME page for each readable child of the
 * selected child's household (authorised on the server). A client navigation does NOT by itself
 * unmount client state, so every client island of these pages is keyed by the child (and its
 * resource: session, lesson, period): the switch remounts them, drafts and pending intents are
 * dropped, and a late answer of the previous child is ignored (useAlive, usePagedHistory scope).
 */
/** `labels`: the canonical class label of each sibling (TEKA-V2-P07B1, TD-1); the V1 level only when absent. */
export function ChildSwitch({
  siblings,
  current,
  href,
  householdId,
  labels,
}: {
  siblings: ChildSummary[];
  current: string;
  href: (childId: string) => string;
  householdId: string;
  labels?: Record<string, string>;
}) {
  if (siblings.length < 2) return null;
  return (
    <nav aria-label="Changer d’enfant">
      <ul className="kid-nav">
        {siblings.map((s) => (
          <li key={s.id}>
            <Link href={familyHref(href(s.id), householdId)} aria-current={s.id === current ? "page" : undefined}>
              <ChildAvatar name={s.preferredName} level={s.activeEnrollment?.level ?? null} size="xs" />
              {s.preferredName}
              <span className="sr-only">, {labels?.[s.id] ?? (s.activeEnrollment ? LEVEL_LABEL[s.activeEnrollment.level] : "sans inscription")}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
