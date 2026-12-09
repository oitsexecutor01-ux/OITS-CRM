import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { assertLinkedWork } from "@/lib/work-access";
import { CALL_RESULTS } from "@/lib/contact-call-data";
import { syncContactCall } from "@/lib/contact-call-sheets";

type Context = { params: Promise<{ id: string }> };
export const maxDuration = 300;
const resultSchema = z.object({
  activityId: z.string().min(1).max(100),
  outcome: z.enum(CALL_RESULTS),
  remark: z.string().trim().max(2000),
}).strict();

async function handle(request: Request, context: Context, mode: "START" | "RESULT" | "RETRY") {
  const { user, errorResponse } = await requireAuth("activities:write");
  if (errorResponse) return errorResponse;
  try {
    const { id } = await context.params;
    await assertLinkedWork(prisma, user, { contactId: id });
    const contact = await prisma.contact.findUniqueOrThrow({ where: { id } });
    let activity;
    if (mode === "START") {
      if (!contact.phone && !contact.whatsappNumber) throw new ApiError("This contact has no phone number.");
      activity = await prisma.activity.create({ data: {
        type: "CALL", contactId: id, companyId: contact.companyId, staffId: user.id,
        summary: "Call button clicked; result pending.",
      } });
    } else if (mode === "RESULT") {
      const input = resultSchema.parse(await request.json());
      // A staff member can add results only to their own call record.
      const call = await prisma.activity.findFirst({ where: { id: input.activityId, contactId: id, type: "CALL", staffId: user.id } });
      if (!call) throw new ApiError("Your call record was not found.", 404);
      activity = await prisma.activity.update({ where: { id: call.id }, data: {
        outcome: input.outcome, summary: input.remark || "No remark added.",
      } });
    } else {
      activity = await prisma.activity.findFirst({ where: { contactId: id, type: "CALL" }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }] });
      if (!activity) throw new ApiError("No call record to sync.", 404);
    }
    const sheet = await syncContactCall(id);
    return NextResponse.json({ activity, sheet }, { status: mode === "START" ? 201 : 200 });
  } catch (error) { return handleApiError(error); }
}
async function POSTHandler(request: Request, context: Context) { return handle(request, context, "START"); }
async function PATCHHandler(request: Request, context: Context) { return handle(request, context, "RESULT"); }
async function PUTHandler(request: Request, context: Context) { return handle(request, context, "RETRY"); }

export const POST = withRealtime("contacts", POSTHandler);
export const PATCH = withRealtime("contacts", PATCHHandler);
export const PUT = withRealtime("contacts", PUTHandler);
