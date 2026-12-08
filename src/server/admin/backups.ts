/**
 * TEKA-V2-P07C Superadmin « Sauvegardes et restauration »: READ-ONLY status of the receipts the ops tooling already
 * writes (docs/v2-phase07b1/ops/scripts/backup-rehearsal.sh): one directory per run named
 * backup-rehearsal-<UTC stamp>, holding `exit` (one receipt line), `head.txt` (the commit), `steps.tsv`
 * (name, expected exit, actual exit, PASS / FAIL) and `logs/vA.json`, `logs/vB.json` (the backup tool's own one-line
 * JSON verify results). Nothing else is opened: never `private/`, never a dump, a key or an object.
 *
 * The directory comes ONLY from TEKA_SUPERADMIN_BACKUP_EVIDENCE (absolute, set by the local operator for the fixture
 * console; unset = « not configured »). Each file is a regular, non-symlink file read with a byte bound; anything
 * malformed is reported as « illisible », never echoed. No path is returned to the page (run names only).
 */
import { constants as FS } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import path from "node:path";

export const BACKUP_EVIDENCE_ENV = "TEKA_SUPERADMIN_BACKUP_EVIDENCE";
const RUN_RE = /^backup-rehearsal-(\d{8}T\d{6}Z)$/;
const EXIT_RE = /^rehearsal exit=(\d{1,3}) failed-steps(?:=([a-z0-9,_-]*))? at=(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z) steps=(\d{1,4})\s*$/;
const MAX_RUNS = 10;

export type VerifySummary = { ok: boolean; deep: boolean; objectsChecked: number; problemCount: number; snapshots: number };
export type BackupRun = {
  name: string;
  stamp: string;
  receipt: { exit: number; failedSteps: string[]; at: string; steps: number } | null;
  commit: string | null;
  steps: { total: number; passed: number; failed: number } | null;
  verify: VerifySummary[];
};
export type BackupStatus = { state: "not_configured" } | { state: "unreadable" } | { state: "ok"; runs: BackupRun[] };

async function readSmall(dir: string, rel: string, max: number): Promise<string | null> {
  const p = path.join(dir, rel);
  try {
    const st = await lstat(p);
    if (!st.isFile() || st.size > max) return null;
    const fh = await open(p, FS.O_RDONLY | FS.O_NOFOLLOW);
    try {
      const buf = Buffer.alloc(Math.min(st.size, max));
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      return buf.subarray(0, bytesRead).toString("utf8");
    } finally {
      await fh.close();
    }
  } catch {
    return null;
  }
}

export function parseReceipt(text: string | null): BackupRun["receipt"] {
  const m = text ? EXIT_RE.exec(text.trim()) : null;
  if (!m) return null;
  return { exit: Number(m[1]), failedSteps: m[2] ? m[2].split(",").filter(Boolean).slice(0, 50) : [], at: m[3]!, steps: Number(m[4]) };
}

export function parseSteps(text: string | null): BackupRun["steps"] {
  if (text === null) return null;
  let passed = 0;
  let failed = 0;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const cols = line.split("\t");
    if (cols.length !== 4 || !/^[a-z0-9-]{1,80}$/.test(cols[0]!)) return null;
    if (cols[3] === "PASS") passed++;
    else failed++;
  }
  return { total: passed + failed, passed, failed };
}

export function parseVerify(text: string | null): VerifySummary | null {
  if (text === null) return null;
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    if (v.cmd !== "verify" || typeof v.ok !== "boolean") return null;
    return {
      ok: v.ok,
      deep: v.deep === true,
      objectsChecked: typeof v.objectsChecked === "number" ? v.objectsChecked : 0,
      problemCount: typeof v.problemCount === "number" ? v.problemCount : 0,
      snapshots: Array.isArray(v.snapshots) ? v.snapshots.length : 0,
    };
  } catch {
    return null;
  }
}

export async function backupStatus(env: Readonly<Record<string, string | undefined>> = process.env): Promise<BackupStatus> {
  const root = env[BACKUP_EVIDENCE_ENV];
  if (!root) return { state: "not_configured" };
  if (!path.isAbsolute(root) || path.normalize(root) !== root || root.length > 1024) return { state: "unreadable" };
  let names: string[];
  try {
    const st = await lstat(root);
    if (!st.isDirectory()) return { state: "unreadable" };
    names = (await readdir(root)).filter((n) => RUN_RE.test(n));
  } catch {
    return { state: "unreadable" };
  }
  names.sort().reverse();
  const runs: BackupRun[] = [];
  for (const name of names.slice(0, MAX_RUNS)) {
    const dir = path.join(root, name);
    try {
      if (!(await lstat(dir)).isDirectory()) continue;
    } catch {
      continue;
    }
    const head = (await readSmall(dir, "head.txt", 128))?.trim() ?? null;
    const verify = [parseVerify(await readSmall(dir, "logs/vA.json", 65536)), parseVerify(await readSmall(dir, "logs/vB.json", 65536))].filter((v): v is VerifySummary => v !== null);
    runs.push({
      name,
      stamp: RUN_RE.exec(name)![1]!,
      receipt: parseReceipt(await readSmall(dir, "exit", 512)),
      commit: head && /^[0-9a-f]{40}$/.test(head) ? head : null,
      steps: parseSteps(await readSmall(dir, "steps.tsv", 65536)),
      verify,
    });
  }
  return { state: "ok", runs };
}
