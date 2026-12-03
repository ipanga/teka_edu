/**
 * TEKA-V2-P02-A curriculum cross-record rules (pure): reference integrity between the grade
 * registry, the release, its objectives and the prerequisite set; duplicate detection; grade
 * order of prerequisites; substantiation of entry-note edges; deterministic cycle detection and
 * topological order.
 */
import { edgeKey, type CurriculumObjective, type CurriculumRelease, type PrerequisiteEdge, type PrerequisiteSet } from "@/shared/contracts/v2/curriculum";
import { duplicatesOf } from "@/shared/contracts/v2/common";
import { findGrade, type GradeRegistry } from "@/shared/contracts/v2/grades";

export type CurriculumIssue = { code: string; ref: string };

type Edge = Pick<PrerequisiteEdge, "prerequisiteId" | "dependentId">;

/** Objectives with `prerequisiteIds` set from the explicit edges (sorted, unique). Inputs untouched. */
export function attachPrerequisites(objectives: readonly CurriculumObjective[], edges: readonly Edge[]): CurriculumObjective[] {
  const byDependent = new Map<string, Set<string>>();
  for (const e of edges) {
    const s = byDependent.get(e.dependentId) ?? new Set<string>();
    s.add(e.prerequisiteId);
    byDependent.set(e.dependentId, s);
  }
  return objectives.map((o) => ({ ...o, prerequisiteIds: [...(byDependent.get(o.id) ?? [])].sort() }));
}

/**
 * The first prerequisite cycle found (deterministic: nodes visited in id order), as a closed path
 * ["A", "B", "A"]; a self-edge gives ["A", "A"]. null when the graph is acyclic.
 */
export function findPrerequisiteCycle(edges: readonly Edge[]): string[] | null {
  const adj = new Map<string, string[]>();
  for (const e of edges) adj.set(e.prerequisiteId, [...(adj.get(e.prerequisiteId) ?? []), e.dependentId]);
  for (const list of adj.values()) list.sort();
  const state = new Map<string, "visiting" | "done">();
  for (const start of [...adj.keys()].sort()) {
    if (state.has(start)) continue;
    const stack: { node: string; next: number }[] = [{ node: start, next: 0 }];
    const path = [start];
    state.set(start, "visiting");
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const succ = (adj.get(top.node) ?? [])[top.next++];
      if (succ === undefined) {
        state.set(top.node, "done");
        stack.pop();
        path.pop();
        continue;
      }
      const s = state.get(succ);
      if (s === "visiting") return [...path.slice(path.indexOf(succ)), succ];
      if (s === undefined) {
        state.set(succ, "visiting");
        stack.push({ node: succ, next: 0 });
        path.push(succ);
      }
    }
  }
  return null;
}

/** Kahn topological order of `ids` (ties broken by id); null when the edges contain a cycle. */
export function topologicalObjectiveOrder(ids: readonly string[], edges: readonly Edge[]): string[] | null {
  const indegree = new Map(ids.map((id) => [id, 0]));
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    if (!indegree.has(e.prerequisiteId) || !indegree.has(e.dependentId)) continue;
    adj.set(e.prerequisiteId, [...(adj.get(e.prerequisiteId) ?? []), e.dependentId]);
    indegree.set(e.dependentId, indegree.get(e.dependentId)! + 1);
  }
  const ready = [...indegree].filter(([, d]) => d === 0).map(([id]) => id).sort();
  const order: string[] = [];
  while (ready.length > 0) {
    const id = ready.shift()!;
    order.push(id);
    for (const n of adj.get(id) ?? []) {
      const d = indegree.get(n)! - 1;
      indegree.set(n, d);
      if (d === 0) {
        ready.push(n);
        ready.sort();
      }
    }
  }
  return order.length === indegree.size ? order : null;
}

/** Whether a verbatim entry note names a family code as a whole token ("LAN.VOC" but not "LAN.VOCX"). */
export function entryNoteNamesFamily(note: string, family: string): boolean {
  const escaped = family.replace(/\./g, "\\.");
  return new RegExp(`(?:^|[^A-Z0-9.])${escaped}(?:$|[^A-Z0-9.])`).test(note);
}

/**
 * Why an edge is not substantiated, or null. For basis "entry_note_family_reference": the edge
 * quotes the dependent's entry note exactly, that note names the prerequisite's family, both are in
 * the same grade, and the prerequisite is introduced in a strictly earlier month.
 */
export function edgeSubstantiationIssue(edge: PrerequisiteEdge, byId: ReadonlyMap<string, CurriculumObjective>): string | null {
  const pre = byId.get(edge.prerequisiteId);
  const dep = byId.get(edge.dependentId);
  if (!pre || !dep) return null; // reported as a reference issue
  if (edge.entryNote !== dep.entryNote) return "entry_note_not_verbatim";
  if (edge.basis !== "entry_note_family_reference") return null;
  if (pre.grade !== dep.grade) return "cross_grade_entry_note_edge";
  if (!entryNoteNamesFamily(dep.entryNote, pre.family)) return "entry_note_does_not_name_family";
  if (!(pre.progression.introduce < dep.progression.introduce)) return "prerequisite_not_introduced_earlier";
  return null;
}

export type CurriculumInput = {
  grades: GradeRegistry;
  release: CurriculumRelease;
  objectives: readonly CurriculumObjective[];
  prerequisites: PrerequisiteSet;
};

/** Every cross-record issue of a curriculum release (empty = consistent). */
export function checkCurriculumIntegrity({ grades, release, objectives, prerequisites }: CurriculumInput): CurriculumIssue[] {
  const issues: CurriculumIssue[] = [];
  const add = (code: string, ref: string) => issues.push({ code, ref });

  for (const g of release.gradeCodes) if (!findGrade(grades, g)) add("unknown_grade", `release:${g}`);
  const sources = new Map(release.sources.map((s) => [s.key, s]));

  for (const id of duplicatesOf(objectives.map((o) => o.id))) add("duplicate_objective_id", id);
  const byId = new Map(objectives.map((o) => [o.id, o]));

  for (const o of objectives) {
    if (o.releaseId !== release.releaseId) add("release_mismatch", o.id);
    const grade = findGrade(grades, o.grade);
    if (!grade) add("unknown_grade", o.id);
    else if (grade.developmentalBand !== o.developmentalBand) add("band_mismatch", o.id);
    if (!release.gradeCodes.includes(o.grade)) add("grade_not_in_release", o.id);
    const src = sources.get(o.citation.sourceKey);
    if (!src) add("unknown_source", o.id);
    else if (src.citationVersion !== o.citation.citationVersion) add("citation_version_mismatch", o.id);
    for (const m of Object.values(o.progression)) {
      if (m < release.window.start || m > release.window.end) {
        add("month_outside_window", `${o.id}:${m}`);
        break;
      }
    }
  }

  if (prerequisites.releaseId !== release.releaseId) add("release_mismatch", "prerequisites");
  for (const k of duplicatesOf(prerequisites.edges.map(edgeKey))) add("duplicate_edge", k);
  for (const e of prerequisites.edges) {
    const key = edgeKey(e);
    if (e.prerequisiteId === e.dependentId) add("self_edge", key);
    const pre = byId.get(e.prerequisiteId);
    const dep = byId.get(e.dependentId);
    if (!pre) add("unknown_prerequisite", key);
    if (!dep) add("unknown_dependent", key);
    if (pre && dep) {
      const gp = findGrade(grades, pre.grade);
      const gd = findGrade(grades, dep.grade);
      if (gp && gd && gp.ordinal > gd.ordinal) add("prerequisite_in_later_grade", key);
      const why = edgeSubstantiationIssue(e, byId);
      if (why) add(`unsubstantiated_edge:${why}`, key);
    }
  }

  // Objectives must carry exactly the explicit edges (never ids parsed from notes).
  const expected = new Map(attachPrerequisites(objectives, prerequisites.edges).map((o) => [o.id, o.prerequisiteIds.join(",")]));
  for (const o of objectives) if ([...o.prerequisiteIds].sort().join(",") !== expected.get(o.id)) add("prerequisite_ids_not_from_edges", o.id);

  const cycle = findPrerequisiteCycle(prerequisites.edges);
  if (cycle) add("prerequisite_cycle", cycle.join(" -> "));
  return issues;
}
