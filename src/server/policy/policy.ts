import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";

export type Policy = {
  defaultCommissionRateBps: number;
  fullRefundDaysBeforeCheckIn: number;
};

type Db = PrismaClient | Prisma.TransactionClient;

const DEFAULT_COMMISSION_RATE = "0.1000";
const DEFAULT_FULL_REFUND_DAYS = 30;

async function ensurePolicyRow(db: Db) {
  // upsert with an empty update is a no-op when the row exists and tolerates a concurrent first call.
  return db.policySetting.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      defaultCommissionRate: DEFAULT_COMMISSION_RATE,
      fullRefundDaysBeforeCheckIn: DEFAULT_FULL_REFUND_DAYS,
    },
  });
}

/** Platform policy (single row, id=1); created with defaults (10%, 30 days) on first use. */
export async function getPolicy(db: Db): Promise<Policy> {
  const row = await ensurePolicyRow(db);
  return {
    defaultCommissionRateBps: Math.round(Number(row.defaultCommissionRate) * 10000),
    fullRefundDaysBeforeCheckIn: row.fullRefundDaysBeforeCheckIn,
  };
}

/** The host's own commission rate if set, otherwise the policy default. */
export async function resolveCommissionRate(
  db: Db,
  hostProfileId: string,
): Promise<Prisma.Decimal> {
  const host = await db.hostProfile.findUniqueOrThrow({
    where: { id: hostProfileId },
    select: { commissionRate: true },
  });
  if (host.commissionRate !== null) return host.commissionRate;
  return (await ensurePolicyRow(db)).defaultCommissionRate;
}
