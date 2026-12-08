import { z } from "zod";
import { followUpDetailsSchema } from "./follow-up-details";
import { ApiError } from "./api-helpers";
import { parseIstDateTime } from "./timezone";

export function followUpDetailsData(input: z.infer<typeof followUpDetailsSchema>, dueAt: Date) {
  const endsAt = input.endsAt ? parseIstDateTime(input.endsAt) : null;
  if (endsAt && (Number.isNaN(endsAt.getTime()) || endsAt <= dueAt)) throw new ApiError("End time must be after the follow-up time.");
  return { type: input.type, purpose: input.purpose, purposeOther: input.purpose === "OTHER" ? input.purposeOther!.trim() : null,
    expectedClosingDate: input.expectedClosingDate || null,
    location: input.location || null, endsAt, timezone: input.timezone, contactTimezone: input.contactTimezone || null };
}
