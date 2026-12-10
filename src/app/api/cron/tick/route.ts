import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { getBookingDeps } from "@/server/bookings/deps";
import { prisma } from "@/server/db";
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
  const { notifier } = getBookingDeps();
  const result = await runScheduledTick(prisma, new Date(), { notifier });
  return Response.json(result);
}
