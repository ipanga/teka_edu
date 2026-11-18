import { getEnv } from "./config/env";
import { getDbHandle } from "./db/client";

const SHA = /^[0-9a-f]{40}$/;

/** The release commit baked into the image (Dockerfile ARG TEKA_RELEASE_SHA); "unknown" when absent or malformed. */
export function releaseSha(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const v = env.TEKA_RELEASE_SHA;
  return v && SHA.test(v) ? v : "unknown";
}

export const READINESS_TIMEOUT_MS = 2_000;

/** True when the configuration validates and `select 1` answers within the budget. Never throws, never logs details. */
export async function checkReadiness(timeoutMs = READINESS_TIMEOUT_MS): Promise<boolean> {
  try {
    getEnv();
    const { pool } = getDbHandle();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    const probe = pool.query<{ ok: number }>("select 1 as ok").then(
      (r) => r.rows[0]?.ok === 1,
      () => false,
    );
    const ok = await Promise.race([probe, timeout]);
    if (timer) clearTimeout(timer);
    return ok;
  } catch {
    return false;
  }
}
