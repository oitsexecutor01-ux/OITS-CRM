import { z } from "zod";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { WORKFLOW_STEPS } from "@/lib/workflow-calendar";
import { recordDataStatuses } from "@/lib/record-data-status-server";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth("leads:read");
  if (errorResponse) return errorResponse;
  try {
    const references = z.array(z.object({ step: z.enum(WORKFLOW_STEPS), id: z.string().min(1).max(128) }).strict()).max(200).parse(await request.json());
    return NextResponse.json({ statuses: await recordDataStatuses(user, references) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
