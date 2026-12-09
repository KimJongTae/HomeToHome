import type { EmailTransport } from "./sender";

/** Development fallback: prints the plain-text body (which carries any links) to the server log. */
export function createConsoleTransport(): EmailTransport {
  return {
    name: "console",
    async deliver(msg) {
      console.info(
        `[email:console] to=${msg.to} kind=${msg.kind} subject=${JSON.stringify(msg.subject)}\n${msg.text}`,
      );
      return "LOGGED";
    },
  };
}
