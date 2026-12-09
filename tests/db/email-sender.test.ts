import { afterEach, describe, expect, it, vi } from "vitest";
import { getEmailSender, withEmailLog } from "@/server/email/sender";
import { db } from "./setup";

const msg = { to: "a@example.com", subject: "s", html: "<p>h</p>", text: "t", kind: "TEST" };

describe("email senders log to EmailLog", () => {
  const savedKey = process.env.RESEND_API_KEY;
  afterEach(() => {
    if (savedKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = savedKey;
    vi.restoreAllMocks();
  });

  it("uses the console sender without RESEND_API_KEY and records LOGGED", async () => {
    delete process.env.RESEND_API_KEY;
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await getEmailSender(db).send(msg);
    expect(info).toHaveBeenCalledOnce();
    const logs = await db.emailLog.findMany();
    expect(logs).toMatchObject([{ to: "a@example.com", kind: "TEST", result: "LOGGED", error: null }]);
  });

  it("records FAILED with the error and rethrows when delivery fails", async () => {
    const sender = withEmailLog(db, {
      name: "console",
      deliver: async () => {
        throw new Error("boom");
      },
    });
    await expect(sender.send(msg)).rejects.toThrow("boom");
    expect(await db.emailLog.findMany()).toMatchObject([{ result: "FAILED", error: "boom" }]);
  });
});
