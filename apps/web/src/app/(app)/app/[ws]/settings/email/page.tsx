import { CheckCircle2, CircleSlash, Info } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/panel/page-header";
import { CopyField } from "@/components/settings/copy-field";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { env } from "@/lib/env";
import { mailWebhookPath } from "@/lib/mail-provider";
import { getSettingsContext } from "../_lib/guard";
import { TestEmailButton } from "./test-email-button";

export async function generateMetadata() {
  const t = await getTranslations("settings.email");
  return { title: t("title") };
}

const code = (chunks: React.ReactNode) => (
  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[12px] text-fg">{chunks}</code>
);

function Row({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[180px_1fr] sm:gap-4">
      <dt className="text-[13px] text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  );
}

/**
 * The instance's email setup, read-only: it comes from environment variables shared by every
 * workspace, so admins of any workspace can check it (and send themselves a test) but not change it.
 * No secret is shown: only the provider, the sender, and whether each part is configured.
 */
export default async function EmailSettingsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const { workspace, session } = await getSettingsContext(ws);
  const t = await getTranslations("settings.email");
  const provider = env.mailProvider;
  const webhookPath = mailWebhookPath(provider);
  const webhookOn =
    (provider === "mailgun" && Boolean(env.MAILGUN_WEBHOOK_SIGNING_KEY)) ||
    (provider === "ses" && env.SES_EVENTS_TOPIC_ARN.length > 0);
  const yesNo = (on: boolean, yes: string, no: string) => (
    <Badge tone={on ? "success" : "neutral"}>
      {on ? <CheckCircle2 className="size-3.5" /> : <CircleSlash className="size-3.5" />}
      {on ? yes : no}
    </Badge>
  );

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid gap-6">
        <Card>
          <CardHeader title={t("statusTitle")} description={t("statusDescription")} />
          <CardBody className="py-1">
            <dl className="divide-y divide-border">
              <Row label={t("enabled")}>
                {yesNo(env.emailEnabled, t("enabledYes"), t("enabledNo"))}
                {env.emailEnabled ? null : (
                  <p className="mt-1.5 text-[13px] text-fg-muted">
                    {t.rich("enabledNoHint", { code })}
                  </p>
                )}
              </Row>
              <Row label={t("provider")}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{t(`providers.${provider}`)}</span>
                  <Badge>
                    {env.mailProviderExplicit ? t("providerExplicit") : t("providerInferred")}
                  </Badge>
                </div>
                <p className="mt-1.5 text-[13px] text-fg-muted">
                  {t.rich(`providerHint.${provider}`, { code })}
                </p>
              </Row>
              <Row label={t("from")}>
                <span className="break-all font-mono text-[13px]">{env.MAIL_FROM}</span>
              </Row>
              {provider === "ses" ? (
                <Row label={t("sesConfigurationSet")}>
                  <span className="font-mono text-[13px]">{env.SES_CONFIGURATION_SET ?? "—"}</span>
                </Row>
              ) : null}
              <Row label={t("feedback")}>
                {yesNo(
                  webhookOn,
                  t("feedbackOn"),
                  webhookPath ? t("feedbackOff") : t("feedbackNone"),
                )}
              </Row>
            </dl>
          </CardBody>
          <CardFooter className="justify-between">
            <p className="text-[13px] text-fg-muted">
              {t("testHint", { email: session.user.email })}
            </p>
            <TestEmailButton wsSlug={workspace.slug} disabled={!env.emailEnabled} />
          </CardFooter>
        </Card>

        {webhookPath ? (
          <Card>
            <CardHeader
              title={t("webhookTitle")}
              description={t.rich(`webhookDescription.${provider}`, { code })}
            />
            <CardBody>
              <CopyField value={`${env.APP_URL}${webhookPath}`} aria-label={t("webhookTitle")} />
            </CardBody>
          </Card>
        ) : null}

        <Card>
          <CardBody className="flex items-start gap-3">
            <Info className="mt-0.5 size-5 shrink-0 text-fg-muted" />
            <div className="grid gap-1 text-[13px] text-fg-muted">
              <p className="text-sm font-medium text-fg">{t("instanceTitle")}</p>
              <p>{t.rich("instanceBody", { code })}</p>
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
