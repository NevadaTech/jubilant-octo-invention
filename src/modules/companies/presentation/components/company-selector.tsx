"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  SearchableSelect,
  type SearchableSelectOption,
} from "@/ui/components/searchable-select";
import { useDebounce } from "@/shared/presentation/hooks";
import { useCompanies } from "@/modules/companies/presentation/hooks/use-companies";

const ALL_VALUE = "__all__";
const SEARCH_DEBOUNCE_MS = 300;

interface CompanySelectorProps {
  value?: string;
  onChange: (value: string | undefined) => void;
  placeholder?: string;
  disabled?: boolean;
  allowClear?: boolean;
}

/** Company picker with server-side search over active companies. */
export function CompanySelector({
  value,
  onChange,
  placeholder,
  disabled,
  allowClear = false,
}: CompanySelectorProps) {
  const t = useTranslations("inventory.companies");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, SEARCH_DEBOUNCE_MS);
  const { data, isLoading } = useCompanies({
    isActive: true,
    limit: 100,
    search: debouncedSearch || undefined,
  });

  const options = useMemo<SearchableSelectOption[]>(() => {
    const companyOptions = (data?.data ?? []).map((company) => ({
      value: company.id,
      label: `${company.name} (${company.code})`,
    }));
    return allowClear
      ? [{ value: ALL_VALUE, label: t("selector.all") }, ...companyOptions]
      : companyOptions;
  }, [data, allowClear, t]);

  return (
    <SearchableSelect
      options={options}
      value={value || ""}
      onValueChange={(v) => onChange(v === ALL_VALUE ? undefined : v)}
      onSearchChange={setSearch}
      placeholder={placeholder || t("selector.placeholder")}
      searchPlaceholder={t("selector.search")}
      emptyMessage={t("selector.empty")}
      disabled={disabled || (isLoading && !debouncedSearch)}
    />
  );
}
