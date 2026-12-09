import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { encryptAccountNumber } from "@/server/crypto/account-number";

export const hostRegistrationSchema = z.object({
  phone: z.string().trim().min(7).max(20).regex(/^[0-9+\-\s]+$/),
  bankName: z.string().trim().min(1).max(50),
  accountNumber: z
    .string()
    .trim()
    .regex(/^[0-9-]+$/)
    .transform((s) => s.replaceAll("-", ""))
    .pipe(z.string().min(8).max(20)),
  accountHolder: z.string().trim().min(1).max(50),
});

export type HostRegistrationInput = {
  phone: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
};

/** Validates, then flags the user as host and upserts the HostProfile in one transaction. */
export async function registerHost(
  db: PrismaClient,
  userId: string,
  input: HostRegistrationInput,
  keyB64: string,
): Promise<{ hostProfileId: string }> {
  const data = hostRegistrationSchema.parse(input);
  const fields = {
    phone: data.phone,
    bankName: data.bankName,
    accountNumberEnc: encryptAccountNumber(data.accountNumber, keyB64),
    accountHolder: data.accountHolder,
  };
  return db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { isHost: true } });
    const profile = await tx.hostProfile.upsert({
      where: { userId },
      create: { userId, ...fields },
      update: fields,
      select: { id: true },
    });
    return { hostProfileId: profile.id };
  });
}

/** The user's HostProfile id, or null when they have not registered as a host. */
export async function getHostProfileId(db: PrismaClient, userId: string): Promise<string | null> {
  const profile = await db.hostProfile.findUnique({ where: { userId }, select: { id: true } });
  return profile?.id ?? null;
}
