"use server";

import { getLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { getAccountEncKey, decryptAccountNumber } from "@/server/crypto/account-number";
import { hostRegistrationSchema, registerHost } from "@/server/host/register-host";
import { registerEchoValues, type RegisterEchoValues } from "@/server/host/register-echo";

export type RegisterHostState = {
  error?: "invalid" | "failed";
  fields?: string[];
  /** Submitted values echoed on failure. Never contains the account number. */
  values?: RegisterEchoValues;
};

export async function registerHostAction(
  _prev: RegisterHostState,
  formData: FormData,
): Promise<RegisterHostState> {
  const user = await requireUser();
  const values = registerEchoValues(formData);
  const raw = {
    phone: String(formData.get("phone") ?? ""),
    bankName: String(formData.get("bankName") ?? ""),
    accountNumber: String(formData.get("accountNumber") ?? "").trim(),
    accountHolder: String(formData.get("accountHolder") ?? ""),
  };

  // Registered hosts see only a masked number; leaving it untouched keeps the stored one.
  if (raw.accountNumber === "" || /^\*+\d{0,4}$/.test(raw.accountNumber)) {
    const profile = await prisma.hostProfile.findUnique({
      where: { userId: user.id },
      select: { accountNumberEnc: true },
    });
    if (!profile?.accountNumberEnc) return { error: "invalid", fields: ["accountNumber"], values };
    const key = getAccountEncKey();
    raw.accountNumber = decryptAccountNumber(profile.accountNumberEnc, key);
  }

  const parsed = hostRegistrationSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      error: "invalid",
      fields: [...new Set(parsed.error.issues.map((i) => String(i.path[0])))],
      values,
    };
  }
  try {
    await registerHost(prisma, user.id, raw, getAccountEncKey());
  } catch {
    return { error: "failed", values };
  }
  redirect(`/${await getLocale()}/host/properties`);
}
