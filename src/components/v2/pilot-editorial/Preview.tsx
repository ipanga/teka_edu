/**
 * Text preview of a stored pilot edition: every French text and the configuration of each activity, plus the pinned
 * media references (no bytes: the private media route is child-scoped). A content that no longer parses is shown as
 * raw JSON only.
 */
import { pilotLesson, type PilotActivity } from "@/shared/contracts/v2/pilot";

const KIND_FR: Record<PilotActivity["kind"], string> = {
  listen_and_choose: "Écouter et choisir",
  sort_by_group: "Trier par groupe",
  compare_quantities: "Comparer des quantités",
  order_sequence: "Mettre en ordre",
  build_collection: "Construire une collection",
  match_equal_sets: "Trouver autant",
  guided_practice: "Pratique guidée (sans correction)",
};

function config(a: PilotActivity): string {
  switch (a.kind) {
    case "listen_and_choose":
      return `Choix : ${a.params.choices.map((c) => (c.key === a.params.correctKey ? `${c.labelFr} (bonne réponse)` : c.labelFr)).join(" · ")}`;
    case "sort_by_group":
      return `Groupes : ${a.params.groups.map((g) => g.labelFr).join(" · ")} — Éléments : ${a.params.items.map((i) => `${i.labelFr} → ${i.groupKey}`).join(" · ")}`;
    case "compare_quantities":
      return `Cible : ${a.params.target === "most" ? "le plus" : "le moins"} — ${a.params.groups.map((g) => `${g.labelFr} (${g.quantity})`).join(" · ")}`;
    case "order_sequence":
      return `Ordre attendu : ${a.params.items.map((i) => i.labelFr).join(" → ")} — Ordre proposé : ${a.params.startOrder.join(" · ")}`;
    case "build_collection":
      return `Jeton : ${a.params.token.labelFr} (${a.params.supply} disponibles) — Cibles : ${a.params.targets.map((t) => `${t.labelFr} (${t.count})`).join(" · ")} — Nombres à l’écran : ${a.params.showNumbers ? "oui" : "non"}${a.params.model ? ` — Modèle visible : ${a.params.model.quantity}` : ""}`;
    case "match_equal_sets":
      return `Modèle : ${a.params.model.labelFr} (${a.params.model.quantity}) — Groupes : ${a.params.groups.map((g) => `${g.labelFr} (${g.quantity}${g.quantity === a.params.model.quantity ? ", bonne réponse" : ""})`).join(" · ")}`;
    case "guided_practice":
      return `Étapes : ${a.params.steps.map((s) => s.labelFr).join(" → ")} — Pour l’adulte : ${a.params.adultPromptFr}`;
  }
}

export function PilotPreview({ content }: { content: unknown }) {
  const parsed = pilotLesson.safeParse(content);
  if (!parsed.success) {
    return (
      <section className="card stack" aria-labelledby="prev-h">
        <h2 id="prev-h">Aperçu indisponible (contenu non valide)</h2>
        <pre className="mono small">{JSON.stringify(content, null, 2)}</pre>
      </section>
    );
  }
  const l = parsed.data;
  return (
    <section className="card stack" aria-labelledby="prev-h">
      <h2 id="prev-h">Aperçu : {l.titleFr}</h2>
      <p className="small">{l.parentSummaryFr}</p>
      <p className="small muted">Objectifs : {l.objectiveIds.join(", ")}</p>
      <ol className="stack">
        {l.activities.map((a) => (
          <li key={a.key} className="stack">
            <p>
              <strong>{KIND_FR[a.kind]}</strong> · <code>{a.key}</code> · {a.objectiveId}
            </p>
            <dl className="ed-facts-grid small">
              <dt>Introduction</dt>
              <dd>{a.introFr}</dd>
              <dt>Consigne</dt>
              <dd>{a.promptFr}</dd>
              <dt>Aide</dt>
              <dd>{a.helpFr}</dd>
              <dt>{a.kind === "guided_practice" ? "Fin de la pratique" : "Bravo"}</dt>
              <dd>{a.positiveFr}</dd>
              <dt>{a.kind === "guided_practice" ? "Réessayer (non utilisé)" : "Réessayer"}</dt>
              <dd>{a.retryFr}</dd>
              <dt>Configuration</dt>
              <dd>{config(a)}</dd>
              <dt>Audio épinglé</dt>
              <dd>
                <code>
                  {[a.introAudio, a.promptAudio, a.helpAudio, a.positiveAudio, a.retryAudio].map((m) => `${m.mediaId}@${m.version}`).join(" · ")}
                </code>
              </dd>
            </dl>
          </li>
        ))}
      </ol>
    </section>
  );
}
