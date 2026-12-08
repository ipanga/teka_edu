/**
 * TEKA-V2-P07B: switch between the children of the displayed household on a per-child family page (large pills, the
 * current child marked with aria-current). Plain links: the page is re-read on the server for the chosen child.
 */
import Link from "next/link";
import { GRADE_LABEL_FR } from "@/components/v2/pilot-family/copy";
import { familyHref } from "@/shared/links";
import type { V2Sibling } from "@/server/pages/v2-family";

export function SiblingSwitch({ siblings, selectedId, path, householdId, extra = "" }: { siblings: V2Sibling[]; selectedId: string | null; path: string; householdId: string; extra?: string }) {
  if (siblings.length < 2) return null;
  return (
    <nav className="v2-siblings" aria-label="Choisir l’enfant">
      {siblings.map((c) => (
        <Link key={c.id} className="v2-sibling" href={familyHref(`${path}?enfant=${c.id}${extra}`, householdId)} aria-current={c.id === selectedId ? "page" : undefined}>
          <span className="v2-sibling__name">{c.name}</span>
          <span className="v2-sibling__grade">{c.grade ? GRADE_LABEL_FR[c.grade] : "Classe à choisir"}</span>
        </Link>
      ))}
    </nav>
  );
}
