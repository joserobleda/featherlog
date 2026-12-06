import { env } from "@/lib/env";
import type { MailProvider } from "@/lib/mail-provider";
import { MAILGUN_VARIABLES_HEADER, mailgunVariables } from "./mailgun";
import { SES_CONFIGURATION_SET_HEADER, SES_TAGS_HEADER, sesMessageTags } from "./ses";

type Ids = { workspaceId: string; subscriberId: string; newsletterId: string };

/**
 * Provider headers that bring a newsletter email's bounces and complaints back to its subscriber,
 * for the instance's MAIL_PROVIDER: SES message tags (SES strips them before delivery), Mailgun's
 * variables, or none for plain SMTP.
 */
export function newsletterProviderHeaders(
  ids: Ids,
  provider: MailProvider = env.mailProvider,
): Record<string, string> {
  if (provider === "ses") return { [SES_TAGS_HEADER]: sesMessageTags(ids) };
  if (provider === "mailgun") return { [MAILGUN_VARIABLES_HEADER]: mailgunVariables(ids) };
  return {};
}

/**
 * The headers every email goes out with: its own, plus `X-SES-CONFIGURATION-SET` through SES, so
 * SES applies that configuration set (events, suppression). Other providers add nothing.
 */
export function outgoingHeaders(
  headers: Record<string, string> | undefined,
  provider: MailProvider = env.mailProvider,
  sesConfigurationSet = env.SES_CONFIGURATION_SET,
): Record<string, string> | undefined {
  if (provider !== "ses" || !sesConfigurationSet) return headers;
  return { ...headers, [SES_CONFIGURATION_SET_HEADER]: sesConfigurationSet };
}
