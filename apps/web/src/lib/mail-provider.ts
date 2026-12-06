/**
 * Which email provider this instance sends through, and so which headers its emails carry and
 * which webhook takes its bounces and complaints. Sending itself is plain SMTP (SMTP_URL) for every
 * provider; only the feedback loop is provider-specific. Pure: env.ts and the tests call it.
 */

export const MAIL_PROVIDERS = ["smtp", "mailgun", "ses"] as const;
export type MailProvider = (typeof MAIL_PROVIDERS)[number];

export type MailProviderInput = {
  MAIL_PROVIDER?: MailProvider;
  SMTP_URL?: string;
  MAILGUN_WEBHOOK_SIGNING_KEY?: string;
  SES_CONFIGURATION_SET?: string;
  SES_EVENTS_TOPIC_ARN: string[];
};

export type MailProviderResolution = {
  provider: MailProvider;
  /** True when MAIL_PROVIDER was set; false when it was inferred from the other variables. */
  explicit: boolean;
  /** Configuration that can't work: env.ts refuses to start with any of these. */
  errors: string[];
  /** Configuration that works but probably isn't what was meant: logged at startup. */
  warnings: string[];
};

/**
 * MAIL_PROVIDER, or, when it isn't set, the provider the other variables point at (as before it
 * existed): `ses` with SES_CONFIGURATION_SET, `mailgun` with MAILGUN_WEBHOOK_SIGNING_KEY, `smtp`
 * otherwise. An explicit provider needs its own variables; another provider's variables are ignored.
 */
export function resolveMailProvider(input: MailProviderInput): MailProviderResolution {
  const hasSes = Boolean(input.SES_CONFIGURATION_SET);
  const hasSesTopics = input.SES_EVENTS_TOPIC_ARN.length > 0;
  const hasMailgun = Boolean(input.MAILGUN_WEBHOOK_SIGNING_KEY);
  const explicit = input.MAIL_PROVIDER !== undefined;
  const provider: MailProvider =
    input.MAIL_PROVIDER ?? (hasSes ? "ses" : hasMailgun ? "mailgun" : "smtp");
  const errors: string[] = [];
  const warnings: string[] = [];

  if (provider === "ses") {
    if (!hasSes) errors.push("MAIL_PROVIDER=ses requires SES_CONFIGURATION_SET");
    if (!hasSesTopics) {
      // Inferred SES without topics sent fine before MAIL_PROVIDER existed: keep it working.
      if (explicit) errors.push("MAIL_PROVIDER=ses requires SES_EVENTS_TOPIC_ARN");
      else
        warnings.push(
          "SES_EVENTS_TOPIC_ARN is not set: /api/webhooks/ses is off, so SES bounces and complaints are not recorded",
        );
    }
  }
  if (provider === "mailgun" && !hasMailgun)
    errors.push("MAIL_PROVIDER=mailgun requires MAILGUN_WEBHOOK_SIGNING_KEY");

  const ignored = [
    provider !== "ses" && hasSes && "SES_CONFIGURATION_SET",
    provider !== "ses" && hasSesTopics && "SES_EVENTS_TOPIC_ARN",
    provider !== "mailgun" && hasMailgun && "MAILGUN_WEBHOOK_SIGNING_KEY",
  ].filter((v): v is string => Boolean(v));
  if (ignored.length)
    warnings.push(`${ignored.join(", ")} ignored: the mail provider is ${provider}`);

  if (provider !== "smtp" && !input.SMTP_URL)
    warnings.push(`mail provider is ${provider} but SMTP_URL is not set: no email is sent`);

  return { provider, explicit, errors, warnings };
}

/** The path that takes a provider's bounces and complaints, or null for plain SMTP (none). */
export function mailWebhookPath(provider: MailProvider): string | null {
  if (provider === "mailgun") return "/api/webhooks/mailgun";
  if (provider === "ses") return "/api/webhooks/ses";
  return null;
}
