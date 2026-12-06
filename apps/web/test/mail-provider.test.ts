import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { mailWebhookPath, resolveMailProvider } from "@/lib/mail-provider";

vi.mock("server-only", () => ({}));
// The Mailgun route answers before touching the database in every case below.
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/env", async (importOriginal) => {
  const { env } = await importOriginal<typeof import("@/lib/env")>();
  return { env: { ...env, mailProvider: "mailgun", MAILGUN_WEBHOOK_SIGNING_KEY: "key" } };
});

const ARN = "arn:aws:sns:eu-west-1:123456789012:featherlog-ses-events";
const base = { SMTP_URL: "smtp://u:p@smtp.example.com:587", SES_EVENTS_TOPIC_ARN: [] };

describe("resolveMailProvider", () => {
  it("infers the provider from the other variables when MAIL_PROVIDER is unset", () => {
    expect(resolveMailProvider(base)).toMatchObject({
      provider: "smtp",
      explicit: false,
      errors: [],
      warnings: [],
    });
    expect(resolveMailProvider({ ...base, MAILGUN_WEBHOOK_SIGNING_KEY: "k" })).toMatchObject({
      provider: "mailgun",
      errors: [],
      warnings: [],
    });
    expect(
      resolveMailProvider({ ...base, SES_CONFIGURATION_SET: "fl", SES_EVENTS_TOPIC_ARN: [ARN] }),
    ).toMatchObject({ provider: "ses", errors: [], warnings: [] });
  });

  it("prefers SES over Mailgun when both are set, as before, and says Mailgun's key is ignored", () => {
    const r = resolveMailProvider({
      ...base,
      SES_CONFIGURATION_SET: "fl",
      SES_EVENTS_TOPIC_ARN: [ARN],
      MAILGUN_WEBHOOK_SIGNING_KEY: "k",
    });
    expect(r.provider).toBe("ses");
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual(["MAILGUN_WEBHOOK_SIGNING_KEY ignored: the mail provider is ses"]);
  });

  it("keeps an inferred SES without topics working, with a warning", () => {
    const r = resolveMailProvider({ ...base, SES_CONFIGURATION_SET: "fl" });
    expect(r.provider).toBe("ses");
    expect(r.errors).toEqual([]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain("SES_EVENTS_TOPIC_ARN is not set");
  });

  it("uses MAIL_PROVIDER when set and refuses a provider without its variables", () => {
    expect(resolveMailProvider({ ...base, MAIL_PROVIDER: "ses" }).errors).toEqual([
      "MAIL_PROVIDER=ses requires SES_CONFIGURATION_SET",
      "MAIL_PROVIDER=ses requires SES_EVENTS_TOPIC_ARN",
    ]);
    expect(
      resolveMailProvider({ ...base, MAIL_PROVIDER: "ses", SES_CONFIGURATION_SET: "fl" }).errors,
    ).toEqual(["MAIL_PROVIDER=ses requires SES_EVENTS_TOPIC_ARN"]);
    expect(resolveMailProvider({ ...base, MAIL_PROVIDER: "mailgun" }).errors).toEqual([
      "MAIL_PROVIDER=mailgun requires MAILGUN_WEBHOOK_SIGNING_KEY",
    ]);
    expect(resolveMailProvider({ ...base, MAIL_PROVIDER: "smtp" })).toMatchObject({
      provider: "smtp",
      explicit: true,
      errors: [],
    });
  });

  it("lets MAIL_PROVIDER=smtp opt out of a provider whose variables are still set", () => {
    const r = resolveMailProvider({
      ...base,
      MAIL_PROVIDER: "smtp",
      SES_CONFIGURATION_SET: "fl",
      SES_EVENTS_TOPIC_ARN: [ARN],
      MAILGUN_WEBHOOK_SIGNING_KEY: "k",
    });
    expect(r.provider).toBe("smtp");
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([
      "SES_CONFIGURATION_SET, SES_EVENTS_TOPIC_ARN, MAILGUN_WEBHOOK_SIGNING_KEY ignored: the mail provider is smtp",
    ]);
  });

  it("warns when a provider is chosen but SMTP_URL is not set", () => {
    const r = resolveMailProvider({
      SES_EVENTS_TOPIC_ARN: [],
      MAIL_PROVIDER: "mailgun",
      MAILGUN_WEBHOOK_SIGNING_KEY: "k",
    });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([
      "mail provider is mailgun but SMTP_URL is not set: no email is sent",
    ]);
    // Plain SMTP without SMTP_URL is the documented "email off" setup: nothing to warn about.
    expect(resolveMailProvider({ SES_EVENTS_TOPIC_ARN: [] }).warnings).toEqual([]);
  });

  it("names the webhook each provider posts its feedback to", () => {
    expect(mailWebhookPath("smtp")).toBeNull();
    expect(mailWebhookPath("mailgun")).toBe("/api/webhooks/mailgun");
    expect(mailWebhookPath("ses")).toBe("/api/webhooks/ses");
  });
});

describe("Mailgun webhook", async () => {
  const { env } = await import("@/lib/env");
  const { POST } = await import("@/app/api/webhooks/mailgun/route");
  const ts = String(Math.floor(Date.now() / 1000));
  const signature = (token: string) => ({
    timestamp: ts,
    token,
    signature: createHmac("sha256", "key")
      .update(ts + token)
      .digest("hex"),
  });
  const post = (body: unknown) =>
    POST(
      new Request("http://localhost/api/webhooks/mailgun", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );

  it("is on when the mail provider is mailgun", async () => {
    // A signed event Featherlog ignores: verified, then answered without touching the database.
    const res = await post({ signature: signature("t1"), "event-data": { event: "delivered" } });
    expect(res.status).toBe(200);
  });

  it("is off when the mail provider isn't mailgun, even with a signing key", async () => {
    const e = env as { mailProvider: string };
    const provider = e.mailProvider;
    for (const other of ["smtp", "ses"]) {
      e.mailProvider = other;
      try {
        const res = await post({ signature: signature(`t-${other}`), "event-data": {} });
        expect(res.status).toBe(404);
      } finally {
        e.mailProvider = provider;
      }
    }
  });
});
