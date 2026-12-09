import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAuth } from "@/server/auth/auth";
import type { EmailMessage, EmailSender } from "@/server/email/sender";
import { db } from "./setup";

function captureSender() {
  const sent: EmailMessage[] = [];
  const sender: EmailSender = {
    async send(msg) {
      sent.push(msg);
    },
  };
  return { sent, sender };
}

const headers = () => new Headers({ "user-agent": "vitest" });

/** Requests a magic link and returns the token from the captured email. */
async function requestLink(
  auth: ReturnType<typeof createAuth>,
  sent: EmailMessage[],
  email: string,
  callbackURL = "/en",
) {
  const before = sent.length;
  await auth.api.signInMagicLink({ body: { email, callbackURL }, headers: headers() });
  expect(sent.length).toBe(before + 1);
  const msg = sent.at(-1)!;
  expect(msg.html).toContain("/api/auth/magic-link/verify?token=");
  // The plain-text body carries the raw link; follow it like a browser would.
  const link = new URL(/https?:\/\/\S+/.exec(msg.text)![0]);
  expect(link.pathname).toBe("/api/auth/magic-link/verify");
  expect(link.searchParams.get("callbackURL")).toBe(callbackURL);
  const token = link.searchParams.get("token");
  expect(token).toBeTruthy();
  return { msg, token: token!, callbackURL };
}

/** Opens the emailed link: verifies the token and expects a redirect to the callback URL. */
async function verify(
  auth: ReturnType<typeof createAuth>,
  link: { token: string; callbackURL: string },
) {
  const res = await auth.api.magicLinkVerify({
    query: { token: link.token, callbackURL: link.callbackURL },
    headers: headers(),
    asResponse: true,
  });
  expect(res.status).toBe(302);
  return res;
}

describe("Better Auth magic link", () => {
  const savedAdmins = process.env.ADMIN_EMAILS;

  beforeEach(() => {
    process.env.ADMIN_EMAILS = "boss@example.com";
  });

  afterEach(() => {
    if (savedAdmins === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = savedAdmins;
  });

  it("signs up an admin email as isAdmin and creates a session", async () => {
    const { sent, sender } = captureSender();
    const auth = createAuth(db, { emailSender: sender });

    const link = await requestLink(auth, sent, "boss@example.com");
    const { msg } = link;
    expect(msg.to).toBe("boss@example.com");
    expect(msg.kind).toBe("MAGIC_LINK");
    expect(msg.subject).toBe("Sign in to hometohome");

    await verify(auth, link);

    const user = await db.user.findUniqueOrThrow({ where: { email: "boss@example.com" } });
    expect(user.isAdmin).toBe(true);
    expect(user.emailVerified).toBe(true);
    expect(user.locale).toBe("en");
    expect(await db.session.count({ where: { userId: user.id } })).toBe(1);
  });

  it("signs up a non-admin email as isAdmin=false, using the request locale", async () => {
    const { sent, sender } = captureSender();
    const auth = createAuth(db, { emailSender: sender });

    const link = await requestLink(auth, sent, "guest@example.com", "/ko/search");
    const { msg } = link;
    expect(msg.subject).toBe("hometohome 로그인");
    await verify(auth, link);

    const user = await db.user.findUniqueOrThrow({ where: { email: "guest@example.com" } });
    expect(user.isAdmin).toBe(false);
    expect(user.locale).toBe("ko");
    expect(await db.session.count({ where: { userId: user.id } })).toBe(1);
  });

  it("uses the stored user locale for the subject of an existing user", async () => {
    await db.user.create({ data: { email: "kim@example.com", locale: "ko", emailVerified: true } });
    const { sent, sender } = captureSender();
    const auth = createAuth(db, { emailSender: sender });

    const { msg } = await requestLink(auth, sent, "kim@example.com", "/en");
    expect(msg.subject).toBe("hometohome 로그인");
    expect(msg.userId).toBeTruthy();
  });

  it("promotes an existing user to admin on the next sign-in after ADMIN_EMAILS changes", async () => {
    const { sent, sender } = captureSender();
    const auth = createAuth(db, { emailSender: sender });

    const first = await requestLink(auth, sent, "late@example.com");
    await verify(auth, first);
    expect((await db.user.findUniqueOrThrow({ where: { email: "late@example.com" } })).isAdmin)
      .toBe(false);

    process.env.ADMIN_EMAILS = "boss@example.com, Late@Example.com";
    const second = await requestLink(auth, sent, "late@example.com");
    await verify(auth, second);

    const user = await db.user.findUniqueOrThrow({ where: { email: "late@example.com" } });
    expect(user.isAdmin).toBe(true);
    expect(await db.session.count({ where: { userId: user.id } })).toBe(2);
  });

  it("rejects a token that was already used", async () => {
    const { sent, sender } = captureSender();
    const auth = createAuth(db, { emailSender: sender });
    const link = await requestLink(auth, sent, "guest@example.com");
    await verify(auth, link);
    // A reused token redirects back with ?error=INVALID_TOKEN and creates no session.
    const res = await verify(auth, link);
    expect(res.headers.get("location")).toContain("error=INVALID_TOKEN");
    expect(await db.session.count()).toBe(1);
  });
});
