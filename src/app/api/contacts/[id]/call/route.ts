import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { assertLinkedWork } from "@/lib/work-access";
import { CALL_RESULTS } from "@/lib/contact-call-data";

type Context = { params: Promise<{ id: string }> };
const resultSchema = z.object({
  activityId: z.string().min(1).max(100),
  outcome: z.enum(CALL_RESULTS),
  remark: z.string().trim().max(2000),
}).strict();

async function handle(request: Request, context: Context, mode: "START" | "RESULT") {
  const { user, errorResponse } = await requireAuth("activities:write");
  if (errorResponse) return errorResponse;
  try {
    const { id } = await context.params;
    await assertLinkedWork(prisma, user, { contactId: id });
    if (mode === "START") {
      const contact = await prisma.contact.findUniqueOrThrow({ where: { id } });
      if (!contact.phone && !contact.whatsappNumber) throw new ApiError("This contact has no phone number.");
      const activity = await prisma.activity.create({ data: {
        type: "CALL", contactId: id, companyId: contact.companyId, staffId: user.id,
        summary: "Call button clicked; result pending.",
      } });
      return NextResponse.json({ activity }, { status: 201 });
    }

    const input = resultSchema.parse(await request.json());
    // A staff member can add results only to their own call record.
    const call = await prisma.activity.findFirst({ where: { id: input.activityId, contactId: id, type: "CALL", staffId: user.id } });
    if (!call) throw new ApiError("Your call record was not found.", 404);
    const activity = await prisma.activity.update({ where: { id: call.id }, data: {
      outcome: input.outcome, summary: input.remark || "No remark added.",
    } });
    return NextResponse.json({ activity });
  } catch (error) { return handleApiError(error); }
}
async function POSTHandler(request: Request, context: Context) { return handle(request, context, "START"); }
async function PATCHHandler(request: Request, context: Context) { return handle(request, context, "RESULT"); }

export const POST = withRealtime("contacts", POSTHandler);
export const PATCH = withRealtime("contacts", PATCHHandler);
