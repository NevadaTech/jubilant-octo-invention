"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  SearchableSelect,
  type SearchableSelectOption,
} from "@/ui/components/searchable-select";
import { useDebounce } from "@/shared/presentation/hooks";
import {
  useBrand,
  useBrands,
} from "@/modules/brands/presentation/hooks/use-brands";

const ALL_VALUE = "__all__";
const SEARCH_DEBOUNCE_MS = 300;

interface BrandSelectorProps {
  value?: string;
  onChange: (value: string | undefined) => void;
  placeholder?: string;
  disabled?: boolean;
  allowClear?: boolean;
}

/**
 * Brand picker with server-side search: typing queries the API, so every
 * active brand can be found even when there are more than one page (100).
 */
export function BrandSelector({
  value,
  onChange,
  placeholder,
  disabled,
  allowClear = false,
}: BrandSelectorProps) {
  const t = useTranslations("inventory.brands");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, SEARCH_DEBOUNCE_MS);
  const { data, isLoading } = useBrands({
    isActive: true,
    limit: 100,
    search: debouncedSearch || undefined,
  });

  const brands = useMemo(() => data?.data ?? [], [data]);
  const isSelectedLoaded = brands.some((brand) => brand.id === value);
  // The selected brand may be outside the loaded page: fetch just its name.
  const { data: selectedBrand } = useBrand(
    value && !isSelectedLoaded ? value : "",
  );

  const options = useMemo<SearchableSelectOption[]>(() => {
    const brandOptions = brands.map((brand) => ({
      value: brand.id,
      label: brand.name,
    }));
    return allowClear
      ? [{ value: ALL_VALUE, label: t("selector.all") }, ...brandOptions]
      : brandOptions;
  }, [brands, allowClear, t]);

  return (
    <SearchableSelect
      options={options}
      value={value || ""}
      onValueChange={(v) => onChange(v === ALL_VALUE ? undefined : v)}
      onSearchChange={setSearch}
      selectedLabel={selectedBrand?.name}
      placeholder={placeholder || t("selector.placeholder")}
      searchPlaceholder={t("selector.search")}
      emptyMessage={t("selector.empty")}
      disabled={disabled || (isLoading && !debouncedSearch)}
    />
  );
}
