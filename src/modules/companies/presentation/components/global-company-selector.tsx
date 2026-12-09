"use client";

import { useTranslations } from "next-intl";
import { Building2, ChevronDown, Check } from "lucide-react";
import { Button } from "@/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/ui/components/dropdown-menu";
import { useCompanies } from "@/modules/companies/presentation/hooks/use-companies";
import { useCompanyStore } from "@/modules/companies/infrastructure/store/company.store";
import { useOrgSettings } from "@/shared/presentation/hooks/use-org-settings";

export function GlobalCompanySelector({
  compact = false,
}: {
  compact?: boolean;
}) {
  const t = useTranslations("inventory.companies");
  const tNav = useTranslations("navigation");
  const { multiCompanyEnabled } = useOrgSettings();
  const selectedCompanyId = useCompanyStore((s) => s.selectedCompanyId);
  const setSelectedCompany = useCompanyStore((s) => s.setSelectedCompany);
  const { data, isLoading } = useCompanies({ isActive: true, limit: 100 });

  if (!multiCompanyEnabled) return null;

  const selectedCompany = data?.data.find((c) => c.id === selectedCompanyId);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2">
        {compact ? null : (
          <span className="text-xs font-semibold text-muted-foreground">
            {tNav("company")}
          </span>
        )}
        <Button
          variant="outline"
          disabled
          data-company-selector=""
          className={compact ? "h-9 max-w-[148px] px-2" : "min-w-[180px]"}
        >
          <Building2 className="mr-2 h-4 w-4" aria-hidden="true" />
          {t("selector.loading")}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {compact ? null : (
        <span className="text-xs font-semibold text-muted-foreground">
          {tNav("company")}
        </span>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            data-company-selector=""
            className={
              compact
                ? "h-9 max-w-[148px] justify-between px-2"
                : "min-w-[180px] justify-between"
            }
          >
            <span className="flex min-w-0 items-center">
              <Building2 className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {selectedCompany ? selectedCompany.name : t("selector.all")}
              </span>
            </span>
            <ChevronDown
              className="ml-2 h-4 w-4 opacity-50"
              aria-hidden="true"
            />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[220px]">
          <DropdownMenuItem onClick={() => setSelectedCompany(null)}>
            <Check
              className={`mr-2 h-4 w-4 ${selectedCompanyId === null ? "opacity-100" : "opacity-0"}`}
            />
            {t("selector.all")}
          </DropdownMenuItem>
          {data?.data.map((company) => (
            <DropdownMenuItem
              key={company.id}
              onClick={() => setSelectedCompany(company.id)}
            >
              <Check
                className={`mr-2 h-4 w-4 ${selectedCompanyId === company.id ? "opacity-100" : "opacity-0"}`}
              />
              {company.name}
              <span className="ml-auto text-xs text-muted-foreground">
                {company.code}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
