import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { normalizeCompanyName } from "../src/lib/validators";

const prisma = new PrismaClient();

async function main() {
  const seedPassword = process.env.SEED_PASSWORD;
  if (process.env.NODE_ENV === "production" && (!seedPassword || seedPassword.length < 12)) {
    throw new Error("Set SEED_PASSWORD to at least 12 characters before seeding production.");
  }
  const passwordHash = await bcrypt.hash(seedPassword || "OitsCrm@123", 10);

  const founder = await prisma.user.upsert({
    where: { email: "founder@oits.in" },
    update: {},
    create: {
      name: "Aarav Mehta",
      email: "founder@oits.in",
      passwordHash,
      role: "FOUNDER_ADMIN", isOwner: true, manageTeam: true,
    },
  });

  const manager = await prisma.user.upsert({
    where: { email: "manager@oits.in" },
    update: {},
    create: {
      name: "Priya Nair",
      email: "manager@oits.in",
      passwordHash,
      role: "SALES_MANAGER",
    },
  });

  const sales = await prisma.user.upsert({
    where: { email: "sales@oits.in" },
    update: {},
    create: {
      name: "Rohan Sharma",
      email: "sales@oits.in",
      passwordHash,
      role: "SALES_STAFF",
    },
  });

  const delivery = await prisma.user.upsert({
    where: { email: "delivery@oits.in" },
    update: {},
    create: {
      name: "Sneha Iyer",
      email: "delivery@oits.in",
      passwordHash,
      role: "DELIVERY_STAFF",
    },
  });

  // Seed sample companies if none exist
  const existingCompanies = await prisma.company.count();
  if (existingCompanies === 0) {
    const apex = await prisma.company.create({
      data: {
        name: "Apex Manufacturing Pvt Ltd",
        normalizedName: normalizeCompanyName("Apex Manufacturing Pvt Ltd"),
        industry: "Manufacturing",
        city: "Pune",
        website: "https://apexmfg.in",
        source: "Referral",
        tags: ["Enterprise", "B2B", "ERP"],
        assignedStaffId: manager.id,
        contacts: {
          create: [
            {
              name: "Vikram Joshi",
              jobTitle: "VP Operations",
              phone: "+91 98200 11223",
              whatsappNumber: "+91 98200 11223",
              email: "vikram@apexmfg.in",
              preferredChannel: "WHATSAPP",
              consentStatus: "OPTED_IN",
              isPrimary: true,
            },
            {
              name: "Neha Kulkarni",
              jobTitle: "IT Manager",
              phone: "+91 98200 44556",
              email: "neha@apexmfg.in",
              preferredChannel: "EMAIL",
              consentStatus: "OPTED_IN",
              isPrimary: false,
            },
          ],
        },
      },
      include: { contacts: true },
    });

    const nova = await prisma.company.create({
      data: {
        name: "Nova Health Clinics",
        normalizedName: normalizeCompanyName("Nova Health Clinics"),
        industry: "Healthcare",
        city: "Bengaluru",
        website: "https://novahealth.in",
        source: "Website",
        tags: ["Healthcare", "Multi-branch"],
        assignedStaffId: sales.id,
        contacts: {
          create: [
            {
              name: "Dr. Kavita Rao",
              jobTitle: "Medical Director",
              phone: "+91 98450 22334",
              whatsappNumber: "+91 98450 22334",
              email: "kavita@novahealth.in",
              preferredChannel: "PHONE",
              consentStatus: "OPTED_IN",
              isPrimary: true,
            },
          ],
        },
      },
      include: { contacts: true },
    });

    const enq1 = await prisma.enquiry.create({
      data: {
        title: "Custom CRM & Lead Portal",
        service: "CRM Implementation",
        requirement: "Multi-branch lead capture, WhatsApp follow-up tracking, and sales pipeline reporting.",
        quotedAmount: 450000,
        currency: "INR",
        stage: "PROPOSAL_SENT",
        expectedDecisionDate: new Date(Date.now() + 14 * 86400000),
        notes: "Shared 2-phase milestone proposal.",
        companyId: apex.id,
        contactId: apex.contacts[0].id,
        ownerId: manager.id,
      },
    });

    const enq2 = await prisma.enquiry.create({
      data: {
        title: "Patient Appointment & Telehealth Web App",
        service: "Web Application",
        requirement: "Booking portal with automated reminders and doctor slot management.",
        quotedAmount: 320000,
        currency: "INR",
        stage: "WON",
        expectedDecisionDate: new Date(Date.now() - 2 * 86400000),
        notes: "Approved by board; ready for client onboarding.",
        companyId: nova.id,
        contactId: nova.contacts[0].id,
        ownerId: sales.id,
      },
    });

    await prisma.lead.createMany({
      data: [
        {
          companyName: "GreenLeaf Logistics",
          contactName: "Suresh Menon",
          jobTitle: "Head of Growth",
          phone: "+91 98111 77889",
          whatsappNumber: "+91 98111 77889",
          email: "suresh@greenleaf.co.in",
          city: "Chennai",
          industry: "Logistics",
          source: "LinkedIn",
          status: "CONTACTED",
          notes: "Interested in fleet dispatch dashboard.",
          lastOutreachAt: new Date(),
          assignedStaffId: sales.id,
        },
        {
          companyName: "BrightEdge EdTech",
          contactName: "Ananya Verma",
          jobTitle: "Founder",
          phone: "+91 97111 33445",
          email: "ananya@brightedge.in",
          city: "Delhi",
          industry: "Education",
          source: "Website",
          status: "NEW",
          notes: "Requested callback for student portal.",
          assignedStaffId: sales.id,
        },
      ],
    });

    await prisma.activity.createMany({
      data: [
        {
          type: "CALL",
          summary: "Initial discovery call with Vikram regarding ERP & CRM integration.",
          outcome: "Qualified requirement, requested formal quote.",
          staffId: manager.id,
          companyId: apex.id,
          contactId: apex.contacts[0].id,
          enquiryId: enq1.id,
        },
        {
          type: "EMAIL",
          summary: "Sent detailed CRM proposal and timeline PDF.",
          outcome: "Awaiting feedback from finance team.",
          staffId: manager.id,
          companyId: apex.id,
          contactId: apex.contacts[0].id,
          enquiryId: enq1.id,
        },
        {
          type: "MEETING",
          summary: "Final scope walkthrough with Dr. Kavita Rao.",
          outcome: "Deal approved and marked Won.",
          staffId: sales.id,
          companyId: nova.id,
          contactId: nova.contacts[0].id,
          enquiryId: enq2.id,
        },
      ],
    });

    console.log("Seeded users:", founder.email, manager.email, sales.email, delivery.email);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
