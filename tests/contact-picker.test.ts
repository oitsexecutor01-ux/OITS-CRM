import assert from "node:assert/strict";
import { test } from "node:test";
import { mapPickedContactToScanValues, parseVCardContact } from "../src/lib/contact-picker";

test("parses vCard contact details including name, org, phone, and email", () => {
  const vcf = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    "FN:Arun Kumar",
    "ORG:Sivan Tech;Sales",
    "TEL;TYPE=CELL:+91 98765 43210",
    "EMAIL;TYPE=INTERNET:arun@sivantech.in",
    "END:VCARD",
  ].join("\n");

  const parsed = parseVCardContact(vcf);
  assert.equal(parsed.name, "Arun Kumar");
  assert.equal(parsed.org, "Sivan Tech");
  assert.equal(parsed.phone, "+91 98765 43210");
  assert.equal(parsed.email, "arun@sivantech.in");
});

test("maps picked contact fields only to allowed form scan fields", () => {
  const mapped = mapPickedContactToScanValues(
    {
      name: "Arun Kumar",
      org: "Sivan Tech",
      phone: "9876543210",
      email: "arun@sivantech.in",
    },
    ["contactName", "phone", "whatsappNumber", "email"],
  );
  assert.deepEqual(mapped, {
    contactName: "Arun Kumar",
    phone: "9876543210",
    whatsappNumber: "9876543210",
    email: "arun@sivantech.in",
  });
});
