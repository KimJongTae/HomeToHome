import { redirect } from "next/navigation";
import { requireUser, type SessionUser } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { getHostProfileId } from "./register-host";

/**
 * For host pages: anonymous users go to sign-in, signed-in non-hosts to host registration.
 * Call inside a Suspense boundary (reads the session).
 */
export async function requireHostPage(
  locale: string,
): Promise<{ user: SessionUser; hostProfileId: string }> {
  const user = await requireUser();
  const hostProfileId = user.isHost ? await getHostProfileId(prisma, user.id) : null;
  if (!hostProfileId) redirect(`/${locale}/host/register`);
  return { user, hostProfileId };
}
