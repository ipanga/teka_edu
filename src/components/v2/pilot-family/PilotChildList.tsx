/**
 * TEKA-V2-P03 family pilot entry list (server-rendered). Only the ACTIVE children this adult may
 * read in the displayed household (listChildren already hides non-granted children from a
 * caregiver, with no count of the others); only the preferred name and the access.
 *
 * No grade is shown: the pilot grade is the V2 placement chosen on the child's page, and the V1
 * level would be misleading here. The access is stated once when every child shares it, per card
 * otherwise. Each card has exactly ONE link (the e2e suite marks it by pathname); its hit area
 * covers the whole card through a pseudo-element.
 */
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import type { ChildAccess } from "@/shared/contracts/children";
import type { ChooserArtImage } from "./chooser-art";
import { FAMILY_COPY as C } from "./copy";
import f from "./pilot-family.module.css";

export type PilotChildEntry = { id: string; preferredName: string; access: ChildAccess; href: string };

const ACCESS_LABEL: Record<ChildAccess, string> = { owner: C.accessOwner, record: C.accessRecord, read: C.accessRead };
const ACCESS_ALL: Record<ChildAccess, string> = { owner: C.accessAllOwner, record: C.accessAllRecord, read: C.accessAllRead };
const TONES = ["sky", "sun", "mint"] as const;

function initialOf(name: string): string {
  return (Array.from(name)[0] ?? "?").toLocaleUpperCase("fr-FR");
}

/** A decorative, bounded artwork (verified local bytes as a data: URL; alt="" since the card names the child). */
function Art({ img }: { img: ChooserArtImage }) {
  return <img src={img.src} alt="" width={img.widthPx} height={img.heightPx} draggable={false} decoding="async" />;
}

/**
 * Async server component: the chooser artwork is read server-side (dynamic import, the page has already passed
 * canUseV2Foundations()). A missing / unusable asset keeps the initial in that portrait; no art changes no link.
 */
export async function PilotChildList({ entries }: { entries: PilotChildEntry[] }) {
  const { loadChooserArt } = await import("./chooser-art");
  const art = await loadChooserArt();
  const first = entries[0]?.access;
  const shared = first !== undefined && entries.every((c) => c.access === first) ? first : null;
  return (
    <section className={f.chooser} aria-labelledby="pilot-children-h">
      <div className={f.chooserHead}>
        {art.garden ? (
          <span aria-hidden="true">
            <Art img={art.garden} />
          </span>
        ) : null}
        <h2 id="pilot-children-h">{C.entryChildrenHeading}</h2>
        {shared ? <p className={f.accessNote}>{entries.length === 1 ? `${ACCESS_LABEL[shared]}.` : ACCESS_ALL[shared]}</p> : null}
      </div>
      <ul className={f.cards} role="list">
        {entries.map((c, i) => {
          const portrait = art.portraits.length > 0 ? (art.portraits[i % art.portraits.length] ?? null) : null;
          return (
            <li key={c.id} className={f.card} data-tone={TONES[i % TONES.length]}>
              <span className={f.portrait} aria-hidden="true">
                {portrait ? <Art img={portrait} /> : <span className={f.initial}>{initialOf(c.preferredName)}</span>}
              </span>
              <div className={f.cardBody}>
                <h3 className={f.cardName}>{c.preferredName}</h3>
                {shared ? null : <p className={f.cardAccess}>{ACCESS_LABEL[c.access]}</p>}
                <Link className={f.cardGo} href={c.href} aria-label={C.entryOpen(c.preferredName)}>
                  {C.entryOpenVisible}
                  <Icon name="sprout" />
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
