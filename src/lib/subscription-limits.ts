export const planLimits = {
  starter: { User: 3, DataRecord: 50, Campaign: 10, CampaignMember: 50, Lead: 30, Enquiry: 20, Client: 10, FollowUp: 30, StaffTask: 30, audio: 60, video: 30 },
  plus: { User: 10, DataRecord: 500, Campaign: 30, CampaignMember: 250, Lead: 300, Enquiry: 200, Client: 100, FollowUp: 300, StaffTask: 300, audio: 300, video: 150 },
} as const;

export type LimitedPlan = keyof typeof planLimits;
export const quotaLabels = {
  User: "users", DataRecord: "Data records", Campaign: "active campaigns", CampaignMember: "records per campaign",
  Lead: "active leads", Enquiry: "active enquiries", Client: "clients", FollowUp: "pending follow-ups", StaffTask: "open staff tasks",
  audio: "voice minutes this month", video: "video minutes this month",
};

export function quotaNotice(plan: LimitedPlan, resource: keyof typeof quotaLabels) {
  const nextPlan = plan === "starter" ? "Plus" : "Team";
  const current = plan === "starter" ? "Starter" : "Plus";
  return { code: "SUBSCRIPTION_LIMIT", nextPlan, error: `${current} limit reached · ${planLimits[plan][resource]} ${quotaLabels[resource]}. Upgrade to ${nextPlan} for more capacity.` };
}

export function quotaFeatures(plan: LimitedPlan) {
  const q = planLimits[plan];
  return [
    `1 company workspace and up to ${q.User} users`,
    `${q.DataRecord} Data records`,
    `${q.Campaign} active campaigns, up to ${q.CampaignMember} records each`,
    `${q.Lead} active leads, ${q.Enquiry} active enquiries, and ${q.Client} clients`,
    `${q.FollowUp} pending follow-ups and ${q.StaffTask} open staff tasks`,
    `1-to-1 voice calls · ${q.audio} min/month`,
    `1-to-1 video calls · ${q.video} min/month`,
  ];
}
