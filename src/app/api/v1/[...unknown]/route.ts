import { problem } from "@/server/http/problem";

export const dynamic = "force-dynamic";

/** Unknown /api/v1 paths: a JSON 404 (never an HTML page, never a fallback). */
function notFound(): Response {
  return problem(404, "not_found");
}

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
