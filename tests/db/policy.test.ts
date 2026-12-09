import { describe, expect, it } from "vitest";
import { getPolicy, resolveCommissionRate } from "@/server/policy/policy";
import { db, seedTwoHosts } from "./setup";

describe("getPolicy", () => {
  it("creates the default row on an empty database", async () => {
    expect(await db.policySetting.count()).toBe(0);
    expect(await getPolicy(db)).toEqual({
      defaultCommissionRateBps: 1000,
      fullRefundDaysBeforeCheckIn: 30,
    });
    expect(await db.policySetting.count()).toBe(1);
  });

  it("is idempotent", async () => {
    await getPolicy(db);
    await getPolicy(db);
    expect(await db.policySetting.count()).toBe(1);
  });

  it("returns stored values", async () => {
    await db.policySetting.create({
      data: { id: 1, defaultCommissionRate: "0.1250", fullRefundDaysBeforeCheckIn: 14 },
    });
    expect(await getPolicy(db)).toEqual({
      defaultCommissionRateBps: 1250,
      fullRefundDaysBeforeCheckIn: 14,
    });
  });
});

describe("resolveCommissionRate", () => {
  it("uses the host's own rate when set", async () => {
    const { hostA } = await seedTwoHosts();
    await db.hostProfile.update({
      where: { id: hostA.hostProfileId },
      data: { commissionRate: "0.0800" },
    });
    const rate = await resolveCommissionRate(db, hostA.hostProfileId);
    expect(rate.toFixed(4)).toBe("0.0800");
  });

  it("falls back to the policy default when the host has none", async () => {
    const { hostA } = await seedTwoHosts();
    await db.policySetting.create({ data: { id: 1, defaultCommissionRate: "0.1200" } });
    const rate = await resolveCommissionRate(db, hostA.hostProfileId);
    expect(rate.toFixed(4)).toBe("0.1200");
  });
});
