"use server";
import { AppError, assertCan } from "@featherlog/core";
import { getTranslations } from "next-intl/server";
import { runAction } from "@/lib/actions";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { mailer } from "@/lib/mailer";
import { getWorkspaceContext } from "@/lib/session";

/** Last test email per user: one every 30 seconds is plenty to check the setup. */
const lastSent = new Map<string, number>();
const GAP_MS = 30_000;

/**
 * Sends a test email to the signed-in owner/admin, through the instance's SMTP_URL with the same
 * provider headers as any other email, and reports the SMTP error if it fails.
 */
export async function sendTestEmailAction(ws: string) {
  const { ctx, session } = await getWorkspaceContext(ws);
  const t = await getTranslations("settings.email");
  return runAction(async () => {
    assertCan(ctx, "settings:write");
    if (!env.emailEnabled) throw new AppError("precondition_failed", t("enabledNo"));
    const userId = session.user.id;
    const now = Date.now();
    for (const [id, at] of lastSent) if (now - at > GAP_MS) lastSent.delete(id);
    if (lastSent.has(userId)) throw new AppError("rate_limited", t("testTooSoon"));
    lastSent.set(userId, now);
    const body = t("testBody", { provider: t(`providers.${env.mailProvider}`), url: env.APP_URL });
    try {
      await mailer.send({
        to: session.user.email,
        subject: t("testSubject"),
        text: body,
        html: `<p>${escapeHtml(body)}</p>`,
      });
    } catch (err) {
      logger.warn({ err }, "test email failed");
      const reason = String((err as Error)?.message ?? err).slice(0, 300);
      throw new AppError("precondition_failed", t("testFailed", { reason }));
    }
  });
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
