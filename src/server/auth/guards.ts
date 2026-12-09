export type SessionUser = {
  id: string;
  email: string;
  name: string | null;
  locale: string;
  isHost: boolean;
  isAdmin: boolean;
};

export type AuthzCode = "UNAUTHENTICATED" | "FORBIDDEN";

export class AuthzError extends Error {
  readonly code: AuthzCode;

  constructor(code: AuthzCode, message: string = code) {
    super(message);
    this.name = "AuthzError";
    this.code = code;
  }
}

export type AccessLevel = "user" | "host" | "admin";

/**
 * Pure authorization check. Returns the user when it satisfies `need`;
 * throws AuthzError("UNAUTHENTICATED") for no user and AuthzError("FORBIDDEN")
 * when the role is missing. Admin does not imply host and vice versa.
 */
export function authorize(user: SessionUser | null, need: AccessLevel): SessionUser {
  if (!user) throw new AuthzError("UNAUTHENTICATED");
  if (need === "host" && !user.isHost) throw new AuthzError("FORBIDDEN", "host role required");
  if (need === "admin" && !user.isAdmin) throw new AuthzError("FORBIDDEN", "admin role required");
  return user;
}
