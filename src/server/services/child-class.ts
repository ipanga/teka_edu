/**
 * TEKA-V2-P07B1 (TD-1): the CANONICAL class of a child, for every screen and every journey (V1 or V2, V2 on or off).
 *
 * A child enrolled through V2 has its class in the sidecar teka_v2.child_grade_enrollment (PS, MS or GS). Its V1
 * public.child_enrollment.level is a legacy value: V1 knows PS and GS only, so a V2 Moyenne section child carries a V1
 * placeholder « PS », and a class changed in V2 never changes the V1 row (src/server/v2/application/enrollment.ts). The
 * rule is therefore: the open V2 enrollment, when there is one, IS the child's class; the V1 level is shown only for a
 * child that has no open V2 enrollment. This holds whether or not V2 is switched on for the deployment or the household
 * (a fallback or a rollback to the V1 screens never shows a Moyenne section child as Petite section).
 *
 * This module is deliberately NOT a V2 module: it imports nothing from src/server/v2, ignores the V2 feature flags and
 * toggles, and asks the catalog first, so a database without migration 0024 (or a role without access to teka_v2) simply
 * has no V2 class (V1 behaviour unchanged). Reads run as teka_app inside the caller's request-context transaction: the
 * sidecar's own RLS (readable, non-archived child of an active household the adult belongs to) decides what is returned.
 * No DB migration is needed and the V1 schema is unchanged (README § TD-1).
 */
import { sql } from "drizzle-orm";
import type { ContextTx } from "../db/context";
import { CLASS_LABEL_FR } from "@/shared/class-labels";

export type V2Grade = "PS" | "MS" | "GS";
/** TEKA-V2-P07D1: one spelling for V1 and V2 (src/shared/class-labels.ts). */
export const V2_GRADE_LABEL: Readonly<Record<V2Grade, string>> = CLASS_LABEL_FR;
const V1_LABEL: Record<string, string> = { PS: CLASS_LABEL_FR.PS, GS: CLASS_LABEL_FR.GS };

export type ChildClasses = {
  /** The open V2 class of each readable, non-archived child that has one. */
  byChild: Map<string, { grade: V2Grade; academicYearId: string }>;
  /**
   * Whether any V2 enrollment (open or closed) of this household is readable. An ARCHIVED child's sidecar is not
   * readable (0024 policy), so for a household that uses V2 an archived child's V1 level may be a placeholder: it is
   * not shown as a class (see classLabel).
   */
  v2Household: boolean;
};

export const NO_CLASSES: ChildClasses = { byChild: new Map(), v2Household: false };
const EMPTY = NO_CLASSES;

function isGrade(v: unknown): v is V2Grade {
  return v === "PS" || v === "MS" || v === "GS";
}

/*
 * Per request transaction memo (TD-14, 07-B.1): the catalog answer and each household's classes (childClassesOf, used
 * by page loaders only) are read once per transaction. childV2Class is NEVER memoized: the V1 learning facts re-read it
 * « as a new request would » after a lock wait (learning.ts authorizeRecord), when a concurrent class change may have
 * committed (07-C review M1). The catalog answer cannot change within a transaction.
 */
const readableMemo = new WeakMap<ContextTx, Promise<boolean>>();
const classesMemo = new WeakMap<ContextTx, Map<string, Promise<ChildClasses>>>();

/** The sidecar is present and readable by this role (asked through the catalog: never a 3F000 / 42P01 / 42501 abort). */
function sidecarReadable(tx: ContextTx): Promise<boolean> {
  let m = readableMemo.get(tx);
  if (!m) {
    m = readSidecarReadable(tx);
    readableMemo.set(tx, m);
    m.catch(() => readableMemo.delete(tx));
  }
  return m;
}

async function readSidecarReadable(tx: ContextTx): Promise<boolean> {
  const r = await tx.execute<{ ok: boolean }>(sql`
    select coalesce((
      select case when has_schema_privilege(n.oid, 'USAGE')
                  then to_regclass('teka_v2.child_grade_enrollment') is not null
                       and has_table_privilege(to_regclass('teka_v2.child_grade_enrollment'), 'SELECT')
                  else false end
        from pg_catalog.pg_namespace n where n.nspname = 'teka_v2'), false) as ok`);
  return r.rows[0]?.ok === true;
}

/** The canonical classes of a household's readable children (one query after the catalog check; once per transaction). */
export function childClassesOf(tx: ContextTx, householdId: string): Promise<ChildClasses> {
  let byHousehold = classesMemo.get(tx);
  if (!byHousehold) {
    byHousehold = new Map();
    classesMemo.set(tx, byHousehold);
  }
  let m = byHousehold.get(householdId);
  if (!m) {
    m = readChildClasses(tx, householdId);
    byHousehold.set(householdId, m);
    const map = byHousehold;
    m.catch(() => map.delete(householdId));
  }
  return m;
}

async function readChildClasses(tx: ContextTx, householdId: string): Promise<ChildClasses> {
  if (!(await sidecarReadable(tx))) return EMPTY;
  const r = await tx.execute<{ child_id: string; grade_code: string; academic_year_id: string; open: boolean }>(sql`
    select e.child_id::text as child_id, e.grade_code, e.academic_year_id, (e.closed_at is null) as open
      from teka_v2.child_grade_enrollment e
     where e.household_id = ${householdId}::uuid`);
  const byChild = new Map<string, { grade: V2Grade; academicYearId: string }>();
  for (const row of r.rows) if (row.open && isGrade(row.grade_code)) byChild.set(row.child_id, { grade: row.grade_code, academicYearId: row.academic_year_id });
  return { byChild, v2Household: r.rows.length > 0 };
}

/** The open V2 class of one child (null: none readable, or no sidecar). Always a fresh statement (see the memo note). */
export async function childV2Class(tx: ContextTx, householdId: string, childId: string): Promise<{ grade: V2Grade; academicYearId: string } | null> {
  if (!(await sidecarReadable(tx))) return null;
  const r = await tx.execute<{ grade_code: string; academic_year_id: string }>(sql`
    select e.grade_code, e.academic_year_id
      from teka_v2.child_grade_enrollment e
     where e.household_id = ${householdId}::uuid and e.child_id = ${childId}::uuid and e.closed_at is null
     limit 1`);
  const row = r.rows[0];
  return row && isGrade(row.grade_code) ? { grade: row.grade_code, academicYearId: row.academic_year_id } : null;
}

export const ARCHIVED_CLASS_HIDDEN = "Classe non affichée (profil archivé)";

/**
 * The class label of a child for any screen: the open V2 class, else (archived child of a V2 household) a neutral
 * label, else the V1 level, else « Sans inscription ».
 */
export function classLabel(classes: ChildClasses, child: { id: string; archived: boolean; v1Level: string | null }): string {
  const v2 = classes.byChild.get(child.id);
  if (v2) return V2_GRADE_LABEL[v2.grade];
  if (child.archived && classes.v2Household) return ARCHIVED_CLASS_HIDDEN;
  return child.v1Level ? (V1_LABEL[child.v1Level] ?? "Sans inscription") : "Sans inscription";
}

/**
 * The V1 learning screens and services must not serve the V1 level's lessons to a child whose canonical class is
 * another one (a V2 Moyenne section child holds a V1 placeholder « PS »; a class changed in V2 leaves the V1 row as it
 * was). True when the child's open V2 class differs from its V1 level.
 */
export function v1LevelSuperseded(v2: { grade: V2Grade } | null | undefined, v1Level: string | null): boolean {
  return v2 !== null && v2 !== undefined && v2.grade !== v1Level;
}

/** The neutral V1 message for such a child (the V1 screens show it instead of lessons of the wrong class). */
export function managedByV2Message(name: string, grade: V2Grade): string {
  return `La classe de ${name} (${V2_GRADE_LABEL[grade]}) est gérée par la nouvelle version de Teka. Les leçons de l’ancienne version ne sont pas proposées pour cette classe.`;
}
