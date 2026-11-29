"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/ui/components/card";
import { Badge } from "@/ui/components/badge";
import { Switch } from "@/ui/components/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/ui/components/alert-dialog";
import { useOrgSettings } from "@/shared/presentation/hooks/use-org-settings";
import { useAuth } from "@/modules/authentication/presentation/hooks/use-auth";
import { useToggleMultiCompany } from "@/modules/settings/presentation/hooks/use-toggle-multi-company";

const MULTI_COMPANY_ADMIN_ROLES = ["ADMIN", "SYSTEM_ADMIN"];

export function MultiCompanyToggle() {
  const t = useTranslations("settings");
  const { multiCompanyEnabled } = useOrgSettings();
  const { user } = useAuth();
  const isAdmin = MULTI_COMPANY_ADMIN_ROLES.some((role) => user?.hasRole(role));

  return (
    <Card className="max-w-[560px] rounded-xl">
      <CardHeader>
        <CardTitle className="text-lg">{t("multiCompany.title")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t("multiCompany.description")}
        </p>
        {isAdmin ? (
          <MultiCompanySwitch enabled={multiCompanyEnabled} />
        ) : (
          <div className="flex items-center gap-3">
            <Badge variant={multiCompanyEnabled ? "success" : "secondary"}>
              {multiCompanyEnabled
                ? t("multiCompany.enabled")
                : t("multiCompany.disabled")}
            </Badge>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function MultiCompanySwitch({ enabled }: { enabled: boolean }) {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const toggle = useToggleMultiCompany();
  const [requested, setRequested] = useState<boolean | null>(null);

  // While the request is in flight the switch shows the requested value;
  // otherwise it mirrors the org settings, so a failure reverts it.
  const checked =
    toggle.isPending && toggle.variables !== undefined
      ? toggle.variables
      : enabled;

  const handleConfirm = () => {
    if (requested === null) return;
    toggle.mutate(requested);
    setRequested(null);
  };

  return (
    <>
      <div className="flex items-center gap-3">
        <Switch
          role="switch"
          aria-label={t("multiCompany.switchLabel")}
          checked={checked}
          disabled={toggle.isPending}
          onCheckedChange={(value) => setRequested(value)}
        />
        <span className="text-sm" aria-hidden="true">
          {t("multiCompany.switchLabel")}
        </span>
      </div>

      <AlertDialog
        open={requested !== null}
        onOpenChange={(open) => {
          if (!open) setRequested(null);
        }}
      >
        <AlertDialogContent className="shadow-none">
          <AlertDialogHeader className="text-left">
            <AlertDialogTitle>
              {requested
                ? t("multiCompany.confirmEnableTitle")
                : t("multiCompany.confirmDisableTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {requested
                ? t("multiCompany.confirmEnableDescription")
                : t("multiCompany.confirmDisableDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirm}>
              {t("multiCompany.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
