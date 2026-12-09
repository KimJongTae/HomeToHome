import { describe, expect, it } from "vitest";
import { registerEchoValues } from "./register-echo";

describe("registerEchoValues", () => {
  it("echoes phone, bank and holder but never the account number", () => {
    const fd = new FormData();
    fd.set("phone", "010-1234-5678");
    fd.set("bankName", "Test Bank");
    fd.set("accountNumber", "110-123-456789");
    fd.set("accountHolder", "Host");
    fd.set("$ACTION_ID_abc", "x");
    const v = registerEchoValues(fd);
    expect(v).toEqual({ phone: "010-1234-5678", bankName: "Test Bank", accountHolder: "Host" });
    expect(JSON.stringify(v)).not.toContain("456789");
  });

  it("uses empty strings for missing or non-text fields", () => {
    const fd = new FormData();
    fd.set("phone", new Blob(["x"]));
    expect(registerEchoValues(fd)).toEqual({ phone: "", bankName: "", accountHolder: "" });
  });
});
