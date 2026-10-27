import { handleAuthRequest } from "@/server/auth/http";
import { getAuthBase } from "@/server/auth/instance";

export const dynamic = "force-dynamic";

function handle(req: Request): Promise<Response> {
  return handleAuthRequest(req, { base: getAuthBase() });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;
export const HEAD = handle;
