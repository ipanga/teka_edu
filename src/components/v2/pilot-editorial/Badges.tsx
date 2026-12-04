/**
 * Validation badges of a pilot draft / edition. Truthful labels: media "available" means the pinned bytes are listed
 * in the fixture manifest for a PRIVATE evaluation only; no human approval of any media exists in the pilot.
 */
export type PilotBadgesView = {
  contract: string;
  objectives: string;
  calendar: string;
  route: string;
  media: string;
  mediaEligibility: string;
  humanMediaApproval: string;
};

const LABEL: Record<string, Record<string, [string, "ok" | "ko" | "muted"]>> = {
  contract: { valid: ["Contrat teka-v2-pilot/1 valide", "ok"], invalid: ["Contrat teka-v2-pilot/1 non valide", "ko"] },
  objectives: { found: ["Objectifs trouvés dans la version publiée", "ok"], missing: ["Objectif(s) introuvable(s) pour ce niveau", "ko"], unchecked: ["Objectifs non vérifiés", "muted"] },
  calendar: { eligible: ["Jour de classe de septembre éligible", "ok"], ineligible: ["Date non éligible", "ko"], unreadable: ["Calendrier illisible ou non publié", "ko"] },
  route: { free: ["Itinéraire libre côté Phase 02", "ok"], phase02_occupied: ["Itinéraire occupé par une leçon Phase 02", "ko"], unchecked: ["Itinéraire non vérifié", "muted"] },
  media: {
    available_private_evaluation: ["Médias disponibles pour l’évaluation privée (fixture)", "ok"],
    missing: ["Médias manquants ou différents du manifeste", "ko"],
    index_unavailable: ["Manifeste média indisponible", "ko"],
    unchecked: ["Médias non vérifiés", "muted"],
  },
};

const PILL: Record<"ok" | "ko" | "muted", string> = { ok: "pill pill-success", ko: "pill pill-danger", muted: "pill pill-muted" };

export function PilotBadges({ badges }: { badges: PilotBadgesView }) {
  const keys = ["contract", "objectives", "calendar", "route", "media"] as const;
  return (
    <ul className="row list-plain" aria-label="Contrôles automatiques">
      {keys.map((k) => {
        const [text, tone] = LABEL[k]?.[badges[k]] ?? [`${k} : ${badges[k]}`, "muted" as const];
        return (
          <li key={k}>
            <span className={PILL[tone]}>{text}</span>
          </li>
        );
      })}
      <li>
        <span className="pill pill-muted">Aucune approbation humaine des médias (portée {badges.mediaEligibility})</span>
      </li>
    </ul>
  );
}

export function IssueList({ issues }: { issues: { field: string; code: string }[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="small" aria-label="Points à corriger">
      {issues.map((i, n) => (
        <li key={`${i.field}:${i.code}:${n}`}>
          <code>{i.field}</code> · <code>{i.code}</code>
        </li>
      ))}
    </ul>
  );
}
