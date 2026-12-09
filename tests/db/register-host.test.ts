import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptAccountNumber } from "@/server/crypto/account-number";
import { getHostProfileId, registerHost } from "@/server/host/register-host";
import { db } from "./setup";

const key = randomBytes(32).toString("base64");
const input = {
  phone: "+82 10-1234-5678",
  bankName: "Kookmin",
  accountNumber: "1101-2345-5678",
  accountHolder: "Kim Host",
};

async function makeUser() {
  return db.user.create({ data: { email: `u-${crypto.randomUUID()}@example.com` } });
}

describe("registerHost", () => {
  it("stores the account encrypted, strips hyphens and flags the user as host", async () => {
    const user = await makeUser();
    const { hostProfileId } = await registerHost(db, user.id, input, key);
    const profile = await db.hostProfile.findUniqueOrThrow({ where: { id: hostProfileId } });
    expect(profile.accountNumberEnc).not.toBeNull();
    expect(profile.accountNumberEnc).not.toContain("110123455678");
    expect(decryptAccountNumber(profile.accountNumberEnc!, key)).toBe("110123455678");
    expect(profile.phone).toBe(input.phone);
    expect(profile.bankName).toBe("Kookmin");
    expect(profile.accountHolder).toBe("Kim Host");
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).isHost).toBe(true);
    expect(await getHostProfileId(db, user.id)).toBe(hostProfileId);
  });

  it("is an upsert: a second call updates the single profile", async () => {
    const user = await makeUser();
    const first = await registerHost(db, user.id, input, key);
    const second = await registerHost(db, user.id, { ...input, bankName: "Shinhan", accountNumber: "99999999" }, key);
    expect(second.hostProfileId).toBe(first.hostProfileId);
    expect(await db.hostProfile.count()).toBe(1);
    const profile = await db.hostProfile.findUniqueOrThrow({ where: { userId: user.id } });
    expect(profile.bankName).toBe("Shinhan");
    expect(decryptAccountNumber(profile.accountNumberEnc!, key)).toBe("99999999");
  });

  it("rejects invalid input with a zod error and writes nothing", async () => {
    const user = await makeUser();
    const bad = [
      { ...input, phone: "abc" },
      { ...input, phone: "123" },
      { ...input, bankName: "" },
      { ...input, accountNumber: "1234567" },
      { ...input, accountNumber: "12-34-ab-5678" },
      { ...input, accountHolder: "" },
    ];
    for (const b of bad) {
      await expect(registerHost(db, user.id, b, key)).rejects.toMatchObject({ name: "ZodError" });
    }
    expect(await db.hostProfile.count()).toBe(0);
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).isHost).toBe(false);
  });

  it("getHostProfileId returns null for a non-host", async () => {
    const user = await makeUser();
    expect(await getHostProfileId(db, user.id)).toBeNull();
  });
});
