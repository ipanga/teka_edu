import { handleAuthRequest } from "@/server/auth/http";
import { getAuthBase } from "@/server/auth/instance";
import { getEnv } from "@/server/config/env";
import { productionClientBucket } from "@/server/config/production";

export const dynamic = "force-dynamic";

function handle(req: Request): Promise<Response> {
  const env = getEnv();
  const production = env.production;
  // Production only: the client bucket comes from the tested edge contract; local / test / ci keep the fixed bucket.
  const clientBucket = production ? (h: Headers) => productionClientBucket(h, production.edgeProofDigest) : undefined;
  return handleAuthRequest(req, { base: getAuthBase(), clientBucket });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;
export const HEAD = handle;
