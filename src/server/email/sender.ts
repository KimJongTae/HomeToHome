import type { PrismaClient } from "@/generated/prisma/client";
import { createConsoleTransport } from "./console-sender";
import { createResendTransport } from "./resend-sender";

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Short machine-readable kind stored in EmailLog, e.g. "MAGIC_LINK". */
  kind: string;
  userId?: string;
  bookingId?: string;
};

export interface EmailSender {
  send(msg: EmailMessage): Promise<void>;
}

/** Delivers one message. Returns the EmailLog result string on success, throws on failure. */
export type EmailTransport = {
  deliver(msg: EmailMessage): Promise<"SENT" | "LOGGED">;
};

/**
 * Wraps a transport so every attempt is recorded in EmailLog ("SENT" / "LOGGED" / "FAILED").
 * A failed delivery is logged and rethrown; a failed log write never hides the delivery result.
 */
export function withEmailLog(db: PrismaClient, transport: EmailTransport): EmailSender {
  async function log(msg: EmailMessage, result: string, error?: string) {
    try {
      await db.emailLog.create({
        data: {
          to: msg.to,
          kind: msg.kind,
          result,
          error: error ?? null,
          userId: msg.userId ?? null,
          bookingId: msg.bookingId ?? null,
        },
      });
    } catch (e) {
      console.error("[email] failed to write EmailLog", e);
    }
  }

  return {
    async send(msg) {
      let result: "SENT" | "LOGGED";
      try {
        result = await transport.deliver(msg);
      } catch (e) {
        await log(msg, "FAILED", e instanceof Error ? e.message : String(e));
        throw e;
      }
      await log(msg, result);
    },
  };
}

/** Resend when RESEND_API_KEY is set, otherwise the console transport. Both log to EmailLog. */
export function getEmailSender(db: PrismaClient): EmailSender {
  const apiKey = process.env.RESEND_API_KEY;
  const transport = apiKey
    ? createResendTransport(apiKey, process.env.EMAIL_FROM ?? "hometohome <onboarding@resend.dev>")
    : createConsoleTransport();
  return withEmailLog(db, transport);
}
