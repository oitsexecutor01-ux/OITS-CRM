import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateStaffSalary,
  formatSalaryRate,
  parseSalaryStore,
  type SalaryProfile,
} from "../src/lib/salary";

test("calculates Date-wise (DAILY) salary from present, leave, and half-day counts", () => {
  const result = calculateStaffSalary(
    { salaryType: "DAILY", baseAmount: 100, workingDaysPerMonth: 26, allowances: 200, deductions: 50 },
    { presentDays: 10, approvedLeaveDays: 2, halfDays: 1, totalWorkedMinutes: 4800 },
  );
  assert.equal(result.payableDays, 12.5);
  assert.equal(result.earnedBase, 1250);
  assert.equal(result.netPay, 1400);
});

test("calculates Hour-wise (HOURLY) salary from worked minutes", () => {
  const result = calculateStaffSalary(
    { salaryType: "HOURLY", baseAmount: 100, workingDaysPerMonth: 26, allowances: 0, deductions: 0 },
    { presentDays: 2, approvedLeaveDays: 0, halfDays: 0, totalWorkedMinutes: 600 },
    { extraBonus: 150, extraDeduction: 50 },
  );
  assert.equal(result.workedHours, 10);
  assert.equal(result.earnedBase, 1000);
  assert.equal(result.netPay, 1100);
});

test("calculates Monthly salary with proration and formats salary rate", () => {
  const profile: SalaryProfile = {
    userId: "u1",
    salaryType: "MONTHLY",
    baseAmount: 26000,
    workingDaysPerMonth: 26,
    workingHoursPerDay: 8,
    allowances: 1000,
    deductions: 500,
    updatedAt: "2026-12-31T00:00:00.000Z",
  };
  assert.equal(formatSalaryRate(profile), "₹26,000 / mo");
  const result = calculateStaffSalary(profile, {
    presentDays: 20,
    approvedLeaveDays: 2,
    halfDays: 0,
    totalWorkedMinutes: 9600,
  });
  assert.equal(result.earnedBase, 22000);
  assert.equal(result.absentDeduction, 4000);
  assert.equal(result.netPay, 22500);
});

test("parses salary store with reset metadata and invalid JSON fallback", () => {
  const store = parseSalaryStore(
    JSON.stringify({
      profiles: { u1: { userId: "u1", salaryType: "DAILY", baseAmount: 100 } },
      resetAt: "2026-12-31T05:00:00.000Z",
      resetDate: "2026-12-31",
    }),
  );
  assert.equal(store.profiles.u1.baseAmount, 100);
  assert.equal(store.resetDate, "2026-12-31");
  assert.deepEqual(parseSalaryStore("invalid"), { profiles: {}, resetAt: null, resetDate: null });
});
