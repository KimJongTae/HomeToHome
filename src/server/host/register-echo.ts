/** Host-registration fields that may be echoed back to the form after a failed submit. */
export type RegisterEchoValues = { phone: string; bankName: string; accountHolder: string };

const ECHOED = ["phone", "bankName", "accountHolder"] as const;

/**
 * Allow-listed echo of the submitted registration form. The account number is never
 * included: it must not travel back to the client in the action state.
 */
export function registerEchoValues(fd: FormData): RegisterEchoValues {
  const text = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" ? v : "";
  };
  const out = {} as RegisterEchoValues;
  for (const k of ECHOED) out[k] = text(k);
  return out;
}
