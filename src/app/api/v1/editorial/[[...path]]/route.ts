import { staffApiHandler } from "@/server/http/staff-api";

export const dynamic = "force-dynamic";

const handler = staffApiHandler("pedagogie");
export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
