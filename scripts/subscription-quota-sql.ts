import { planLimits } from "../src/lib/subscription-limits";

// Predicates use a row alias so inserts, reopens, and existing usage agree.
const resources = {
  User: 'r."archivedAt" IS NULL',
  DataRecord: "TRUE",
  Campaign: "r.status IN ('PLANNED','IN_PROGRESS')",
  CampaignMember: "TRUE",
  Lead: "r.status NOT IN ('CONVERTED','UNQUALIFIED')",
  Enquiry: "r.stage NOT IN ('WON','LOST','REPEAT')",
  Client: "TRUE",
  FollowUp: "r.status IN ('PENDING','SNOOZED')",
  StaffTask: "r.status <> 'COMPLETED'",
} as const;

export function subscriptionQuotaSql() {
  return Object.entries(resources).map(([name, predicate]) => {
    const key = name as keyof typeof resources;
    const campaign = key === "CampaignMember";
    const applies = (alias: string) => predicate.replaceAll("r.", alias + ".");
    const fn = "crm_limit_" + name.toLowerCase();
    return `
CREATE OR REPLACE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE plan text; maximum integer; used bigint;
BEGIN
  IF NOT (${applies("NEW")}) THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (${applies("OLD")}) AND OLD."organizationId" = NEW."organizationId"
      ${campaign ? 'AND OLD."campaignId" = NEW."campaignId"' : ""} THEN RETURN NEW; END IF;
  END IF;
  SELECT "subscriptionPlan" INTO STRICT plan FROM "Organization" WHERE id = NEW."organizationId" FOR NO KEY UPDATE;
  IF plan = 'team' THEN RETURN NEW; END IF;
  maximum := CASE WHEN plan = 'plus' THEN ${planLimits.plus[key]} ELSE ${planLimits.starter[key]} END;
  SELECT count(*) INTO used FROM "${name}" r WHERE r."organizationId" = NEW."organizationId" AND (${predicate})
    ${campaign ? 'AND r."campaignId" = NEW."campaignId"' : ""};
  IF used > maximum THEN RAISE EXCEPTION 'CRM_PLAN_LIMIT|%|${name}|', plan; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS crm_subscription_limit ON "${name}";
CREATE TRIGGER crm_subscription_limit AFTER INSERT OR UPDATE ON "${name}" FOR EACH ROW EXECUTE FUNCTION ${fn}();
`;
  }).join("\n");
}
