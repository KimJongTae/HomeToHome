import { describe, expect, it } from "vitest";
import { AuthzError, authorize } from "./guards";
import type { SessionUser } from "./guards";

const u: SessionUser = {
  id: "1", email: "e", name: null, locale: "en", isHost: false, isAdmin: false,
};

describe("authorize", () => {
  it("rejects anonymous users with UNAUTHENTICATED", () => {
    expect(() => authorize(null, "user")).toThrow(
      expect.objectContaining({ code: "UNAUTHENTICATED" }),
    );
    expect(() => authorize(null, "admin")).toThrow(AuthzError);
  });

  it("returns the user when any signed-in user is enough", () => {
    expect(authorize(u, "user")).toBe(u);
  });

  it("requires isHost for host", () => {
    expect(() => authorize(u, "host")).toThrow(
      expect.objectContaining({ code: "FORBIDDEN" }),
    );
    expect(authorize({ ...u, isHost: true }, "host").isHost).toBe(true);
  });

  it("requires isAdmin for admin (host is not enough)", () => {
    expect(() => authorize({ ...u, isHost: true }, "admin")).toThrow(
      expect.objectContaining({ code: "FORBIDDEN" }),
    );
    expect(authorize({ ...u, isAdmin: true }, "admin").isAdmin).toBe(true);
  });
});
