import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { prisma } from "@/server/db";
import { getEmailSender } from "@/server/email/sender";
import { createEmailNotifierFromEnv } from "@/server/notifications/notifier";
import { runScheduledTick } from "@/server/scheduler/tick";

function bearerMatches(header: string | null, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header ?? "");
  // timingSafeEqual requires equal lengths; a length mismatch leaks only the length.
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(req: Request) {
  await connection(); // never prerendered or cached
  if (process.env.NODE_ENV === "production") {
    const secret = process.env.CRON_SECRET;
    if (!secret) return Response.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
    if (!bearerMatches(req.headers.get("authorization"), secret)) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }
  }
  const notifier = createEmailNotifierFromEnv(prisma, getEmailSender(prisma));
  const result = await runScheduledTick(prisma, new Date(), { notifier });
  return Response.json(result);
}
