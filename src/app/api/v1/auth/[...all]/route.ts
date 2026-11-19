import { handleAuthRequest } from "@/server/auth/http";
import { getAuthBase } from "@/server/auth/instance";
import { getEnv } from "@/server/config/env";
import { productionIngress } from "@/server/config/production";

export const dynamic = "force-dynamic";

function handle(req: Request): Promise<Response> {
  const env = getEnv();
  const production = env.production;
  // Production only: an untrusted request is refused before any transaction, rate-limit row or mail, and a trusted
  // one is rate-limited on the client from the tested edge contract. Local / test / ci keep the fixed bucket.
  const ingress = production ? (h: Headers) => productionIngress(h, production.edgeProofDigest) : undefined;
  return handleAuthRequest(req, { base: getAuthBase(), ingress });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;
export const HEAD = handle;
