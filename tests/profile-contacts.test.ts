import assert from "node:assert/strict";
import { test } from "node:test";
import { createClientSchema } from "../src/lib/validators";
import { MAX_PROFILE_CONTACTS, primaryProfileContact, profileContacts } from "../src/lib/profile-contact";
import { applyContactScan, newContactDraft, prepareProfileContacts, removeContactDraft } from "../src/lib/profile-contact-draft";

const common = { mode: "NEW_COMPANY", companyName: "One Company", service: "Ad Films" };
const person = (name: string, phone = "+91 9876543210") => ({ name, phone, email: "", jobTitle: "", whatsappNumber: "" });

test("multiple-contact input validates primary indexes, duplicates and contact limits; legacy records remain valid", () => {
  const people = [person("Owner"), person("Purchase Manager")];
  const parsed = createClientSchema.parse({ ...common, contacts: people, primaryContactIndex: 1, ownerId: "peer" });
  assert.equal(primaryProfileContact(parsed)?.name, "Purchase Manager");
  assert.equal(profileContacts(parsed).length, 2, "Different people can share one company phone");
  assert.equal("ownerId" in parsed, false);
  assert.equal(createClientSchema.safeParse({ ...common, contacts: people, primaryContactIndex: 2 }).success, false);
  assert.equal(createClientSchema.safeParse({ ...common, contacts: people, primaryContactIndex: -1 }).success, false);
  assert.equal(createClientSchema.safeParse({ ...common, contacts: people, primaryContactIndex: 0.5 }).success, false);
  assert.equal(createClientSchema.safeParse({ ...common, contacts: [], primaryContactIndex: 0 }).success, false);
  assert.equal(createClientSchema.safeParse({ ...common, contacts: [person("Owner"), person("Owner", "9876543210")] }).success, false);
  assert.equal(createClientSchema.safeParse({ ...common, contacts: Array.from({ length: MAX_PROFILE_CONTACTS + 1 }, (_, i) => person(`Person ${i}`)) }).success, false);
  assert.equal(createClientSchema.safeParse({ ...common, contacts: [{ name: "", phone: "9876543210" }] }).success, false);
  assert.equal(primaryProfileContact(createClientSchema.parse({ ...common, contact: person("Legacy Person") }))?.name, "Legacy Person");
  assert.deepEqual(profileContacts(createClientSchema.parse(common)), []);
  assert.equal(primaryProfileContact({ contacts: [], contact: person("Ignored legacy alias") }), null);
});

test("contact-specific scans only update their target; stable IDs preserve primary selection after removal", () => {
  const first = { ...newContactDraft(), ...person("Owner"), id: "first" };
  const second = { ...newContactDraft(), ...person("Purchase"), id: "second" };
  const third = { ...newContactDraft(), ...person("Accounts"), id: "third" };
  const scanned = applyContactScan([first, second, third], second.id, {
    contactName: "Priya", email: "priya@example.com", phone: "9123456789", companyName: "Different Company", quotedAmount: "9000",
  });
  assert.deepEqual(scanned[0], first); assert.deepEqual(scanned[2], third);
  assert.equal(scanned[1].name, "Priya"); assert.equal(scanned[1].email, "priya@example.com");
  assert.equal(scanned[1].id, "second"); assert.equal("companyName" in scanned[1], false);
  const removedFirst = removeContactDraft(scanned, "second", "first");
  assert.equal(removedFirst.primaryId, "second");
  assert.equal(prepareProfileContacts(removedFirst.contacts, removedFirst.primaryId).primaryContactIndex, 0);
  const removedPrimary = removeContactDraft(removedFirst.contacts, "second", "second");
  assert.equal(removedPrimary.primaryId, "third");
  assert.equal(prepareProfileContacts(removedPrimary.contacts, removedPrimary.primaryId).contacts[0].name, "Accounts");
  const removedAll = removeContactDraft(removedPrimary.contacts, "third", "third");
  assert.deepEqual(prepareProfileContacts(removedAll.contacts, removedAll.primaryId), { contacts: [] });
});

test("blank optional drafts do not create contacts and cannot hide an invalid primary or partial contact", () => {
  const blank = newContactDraft();
  const filled = { ...newContactDraft(), ...person("Ramesh") };
  assert.deepEqual(prepareProfileContacts([blank], blank.id), { contacts: [] });
  assert.equal(prepareProfileContacts([blank, filled], filled.id).primaryContactIndex, 0);
  assert.throws(() => prepareProfileContacts([blank, filled], blank.id), /primary contact/);
  assert.throws(() => prepareProfileContacts([{ ...filled, name: "" }], filled.id), /Contact 1/);
  assert.throws(() => prepareProfileContacts([filled, { ...filled, id: "duplicate" }], filled.id), /duplicate/);
});
