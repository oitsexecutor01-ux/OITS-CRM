import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/api-helpers";
import { workflowContext } from "@/lib/workflow-work";
import { WORKFLOW_STEPS } from "@/lib/workflow-calendar";
export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const query = new URL(request.url).searchParams;
    const step = z.enum(WORKFLOW_STEPS).parse(query.get("step"));
    const id = z.string().min(1).parse(query.get("id"));
    return NextResponse.json(await workflowContext(prisma, user, step, id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
