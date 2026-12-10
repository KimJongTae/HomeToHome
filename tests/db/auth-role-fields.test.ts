import { describe, expect, it } from "vitest";
import { createAuth } from "@/server/auth/auth";
import type { EmailMessage, EmailSender } from "@/server/email/sender";
import { db } from "./setup";

/** Better Auth either rejects forbidden fields (APIError) or drops them; both are fine. */
async function rejectedOrIgnored(call: Promise<unknown>) {
  try {
    await call;
  } catch (e) {
    expect((e as { name?: string }).name).toBe("APIError");
  }
}

// Plan 2 carry-over: isHost / isAdmin are input:false and must never be settable by clients.
// Email+password sign-up is not enabled, so the reachable paths are magic-link sign-up and updateUser.
describe("Better Auth role fields cannot be set by clients", () => {
  it("ignores isHost/isAdmin supplied to magic-link sign-in and updateUser", async () => {
    const sent: EmailMessage[] = [];
    const sender: EmailSender = {
      async send(m) {
        sent.push(m);
      },
    };
    const auth = createAuth(db, { emailSender: sender });
    const headers = new Headers({ "user-agent": "vitest" });

    await rejectedOrIgnored(
      auth.api.signInMagicLink({
        body: { email: "sneaky@example.com", callbackURL: "/en", isHost: true, isAdmin: true } as never,
        headers,
      }),
    );
    // The role fields must not be able to block or alter a normal sign-up either.
    await auth.api.signInMagicLink({
      body: { email: "sneaky@example.com", callbackURL: "/en" },
      headers,
    });
    const link = new URL(/https?:\/\/\S+/.exec(sent.at(-1)!.text)![0]);
    const res = await auth.api.magicLinkVerify({
      query: { token: link.searchParams.get("token")!, callbackURL: "/en" },
      headers,
      asResponse: true,
    });
    expect(res.status).toBe(302);

    const created = await db.user.findUniqueOrThrow({ where: { email: "sneaky@example.com" } });
    expect(created.isHost).toBe(false);
    expect(created.isAdmin).toBe(false);

    const cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    const authed = new Headers({ cookie, "user-agent": "vitest" });
    await rejectedOrIgnored(
      auth.api.updateUser({
        body: { name: "Sneaky", isHost: true, isAdmin: true } as never,
        headers: authed,
      }),
    );
    // A legitimate update still works.
    await auth.api.updateUser({ body: { name: "Sneaky" }, headers: authed });

    const after = await db.user.findUniqueOrThrow({ where: { email: "sneaky@example.com" } });
    expect(after.name).toBe("Sneaky");
    expect(after.isHost).toBe(false);
    expect(after.isAdmin).toBe(false);
  });
});
