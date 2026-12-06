"use client";
import { Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionRunner } from "@/components/settings/use-action";
import { Button } from "@/components/ui/button";
import { sendTestEmailAction } from "./actions";

export function TestEmailButton({ wsSlug, disabled }: { wsSlug: string; disabled: boolean }) {
  const t = useTranslations("settings.email");
  const { pending, run } = useActionRunner();
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      disabled={disabled || pending}
      onClick={() =>
        run(() => sendTestEmailAction(wsSlug), {
          success: t("testSent"),
        })
      }
    >
      <Send />
      {pending ? t("testSending") : t("testButton")}
    </Button>
  );
}
