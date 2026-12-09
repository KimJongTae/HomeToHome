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
  name: "console" | "resend";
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

type EmailEnv = Partial<Record<"NODE_ENV" | "RESEND_API_KEY" | "EMAIL_FROM", string>>;

/**
 * Resend when RESEND_API_KEY is set. The console transport (which prints sign-in links)
 * is a dev/test fallback only: in production a missing RESEND_API_KEY or EMAIL_FROM
 * is a configuration error.
 */
export function selectEmailTransport(env: EmailEnv): EmailTransport {
  if (env.NODE_ENV === "production") {
    const missing = (["RESEND_API_KEY", "EMAIL_FROM"] as const).filter((k) => !env[k]);
    if (missing.length > 0) {
      throw new Error(
        `Email is not configured: set ${missing.join(" and ")} (the console email fallback is disabled in production).`,
      );
    }
  }
  if (env.RESEND_API_KEY) {
    return createResendTransport(env.RESEND_API_KEY, env.EMAIL_FROM ?? "hometohome <onboarding@resend.dev>");
  }
  return createConsoleTransport();
}

/**
 * Selected transport wrapped with EmailLog recording. Selection is deferred to the first
 * send so `next build` (NODE_ENV=production, no email secrets) can import auth.ts;
 * a misconfigured production server fails on its first email with the error above.
 */
export function getEmailSender(db: PrismaClient): EmailSender {
  let sender: EmailSender | undefined;
  return {
    send(msg) {
      sender ??= withEmailLog(db, selectEmailTransport(process.env));
      return sender.send(msg);
    },
  };
}
