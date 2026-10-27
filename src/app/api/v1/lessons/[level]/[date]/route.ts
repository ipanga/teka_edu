import { json } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { learningAbort } from "@/server/learning/http";
import { publishedLesson } from "@/server/services/learning";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/lessons/{level}/{date}: the CURRENT published, accepted, hash-bound revision of
 * that lesson for a signed-in adult; otherwise 404 lesson_not_available (an annual slot alone
 * is never a lesson). Fictional fixture content is served only by a strictly disposable
 * database, with its data-derived provenance notice.
 */
export async function GET(req: Request, { params }: { params: Promise<{ level: string; date: string }> }): Promise<Response> {
  const { level, date } = await params;
  return withActor(req, async (_actor, ctx) => json(200, await publishedLesson(ctx.tx, level, date)), { abort: learningAbort });
}
