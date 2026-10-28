import { editorialHandler } from "@/server/editorial/routes";

export const dynamic = "force-dynamic";

/**
 * Phase 3D.2: the editorial API. Disabled by default (the Phase 3B reserved staff-area answers,
 * unchanged); real routes only in the explicit fixture mode (src/server/editorial/config.ts).
 */
export const GET = editorialHandler;
export const POST = editorialHandler;
export const PUT = editorialHandler;
export const PATCH = editorialHandler;
export const DELETE = editorialHandler;
