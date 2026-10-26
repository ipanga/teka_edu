import { handleAuthRequest } from "@/server/auth/http";
import { getAuth } from "@/server/auth/instance";
import { getEnv } from "@/server/config/env";
import { getDb } from "@/server/db/client";

export const dynamic = "force-dynamic";

function handle(req: Request): Promise<Response> {
  return handleAuthRequest(req, { auth: getAuth(), db: getDb(), appOrigin: getEnv().appOrigin });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;
export const HEAD = handle;
