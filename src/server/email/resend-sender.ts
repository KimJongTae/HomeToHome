import { Resend } from "resend";
import type { EmailTransport } from "./sender";

export function createResendTransport(apiKey: string, from: string): EmailTransport {
  const resend = new Resend(apiKey);
  return {
    name: "resend",
    async deliver(msg) {
      const { error } = await resend.emails.send({
        from,
        to: msg.to,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
      });
      if (error) throw new Error(`Resend: ${error.name}: ${error.message}`);
      return "SENT";
    },
  };
}
