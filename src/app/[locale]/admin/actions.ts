"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import { ZodError } from "zod";
import { PropertyRuleError } from "@/domain/listing-rules";
import { getSessionUser } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { reviewProperty } from "@/server/admin/review-service";
import { ListingError } from "@/server/listings/errors";

/** `error` is a key under admin.errors. */
export type AdminActionState = { error?: string; note?: string };

/**
 * Approves or rejects a property. The reviewer is always the signed-in admin; anyone else
 * (including anonymous callers) fails closed without a write. Redirect stays outside the try.
 */
export async function reviewPropertyAction(
  propertyId: string,
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const note = String(formData.get("note") ?? "");
  const user = await getSessionUser();
  if (!user || !user.isAdmin) return { error: "NOT_ADMIN", note };
  const decision = formData.get("decision");
  if (decision !== "APPROVE" && decision !== "REJECT") return { error: "INVALID", note };
  // ISO updatedAt of the property as the admin saw it; a mismatch fails with STALE.
  const seen = formData.get("updatedAt");
  let expectedUpdatedAt: Date | undefined;
  if (typeof seen === "string" && seen !== "") {
    expectedUpdatedAt = new Date(seen);
    if (Number.isNaN(expectedUpdatedAt.getTime())) return { error: "INVALID", note };
  }

  try {
    await reviewProperty(prisma, user.id, propertyId, decision, note, expectedUpdatedAt);
  } catch (e) {
    if (e instanceof ListingError || e instanceof PropertyRuleError) return { error: e.code, note };
    if (e instanceof ZodError) return { error: "INVALID", note };
    console.error("Review action failed:", e instanceof Error ? e.message : "unknown error");
    return { error: "UNKNOWN", note };
  }
  refresh();
  redirect(`/${await getLocale()}/admin/reviews`);
}
