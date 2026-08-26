/**
 * Mail transport abstraction. No real SMTP provider is wired yet — the
 * console implementation logs the exact message that *would* be sent.
 * This is a documented Phase 3 limitation: verification/reset links are
 * visible in API logs during development instead of arriving by email.
 */
export interface SendMailInput {
  to: string;
  subject: string;
  body: string;
}

export interface Mailer {
  send(input: SendMailInput): Promise<void>;
}
