/**
 * TEKA-V2-P03 family pilot entry list (server-rendered), in the Phase 01 « Qui joue ? » composition
 * (ul.child-list > li.child-pick > .child-card). Only the ACTIVE children this adult may read in the
 * displayed household (listChildren already hides non-granted children from a caregiver, with no
 * count of the others); only the preferred name and the access.
 *
 * No grade is shown: the pilot grade is the V2 placement read on the child's page, and the V1
 * level would be misleading here. Each card is exactly ONE link (the e2e suite marks it by pathname).
 */
import Link from "next/link";
import "@/components/v2/pilot-phase01/phase01.css";
import type { ChildAccess } from "@/shared/contracts/children";
import { FAMILY_COPY as C, GRADE_LABEL_FR } from "./copy";
import { OriginalIcon } from "./original";
import f from "./pilot-family.module.css";

export type PilotChildEntry = { id: string; preferredName: string; access: ChildAccess; href: string; grade?: "PS" | "MS" | "GS" | null };

const ACCESS_LABEL: Record<ChildAccess, string> = { owner: C.accessOwner, record: C.accessRecord, read: C.accessRead };

function initialOf(name: string): string {
  return (Array.from(name)[0] ?? "?").toLocaleUpperCase("fr-FR");
}

/**
 * Async server component: the portraits are read server-side (dynamic import, the page has already passed
 * canUseV2Foundations()). A missing / unusable asset keeps the initial; no art changes no link.
 */
export async function PilotChildList({ entries }: { entries: PilotChildEntry[] }) {
  const { loadChooserArt } = await import("./chooser-art");
  const art = await loadChooserArt();
  return (
    <ul className="child-list" role="list" aria-label={C.entryChildrenHeading}>
      {entries.map((c, i) => {
        const portrait = art.portraits.length > 0 ? (art.portraits[i % art.portraits.length] ?? null) : null;
        return (
          <li key={c.id} className="child-pick">
            <Link className={`child-card ${f.cardLink}`} href={c.href}>
              {portrait ? (
                <img className={`child-card__avatar ${f.portrait}`}src={portrait.src} alt="" draggable={false} />
              ) : (
                <span className={`child-card__avatar ${f.initial}`} aria-hidden="true">
                  {initialOf(c.preferredName)}
                </span>
              )}
              <span className="child-card__name">{c.preferredName}</span>
              <span className="child-card__grade">{c.grade ? GRADE_LABEL_FR[c.grade] : c.grade === null ? C.gradeToChoose : ACCESS_LABEL[c.access]}</span>
              <span className="child-card__go">
                <OriginalIcon name="play" />
                {C.entryOpenVisible}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
