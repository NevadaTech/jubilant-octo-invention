"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Button } from "@/ui/components/button";
import { Input } from "@/ui/components/input";
import { Label } from "@/ui/components/label";
import { ProductSearchSelect } from "@/modules/inventory/presentation/components/shared/product-search-select";
import { useCompanyStore } from "@/modules/companies/infrastructure/store/company.store";
import type { ComboItemFormData } from "@/modules/inventory/presentation/schemas/combo.schema";

let lastRowId = 0;

/** Combo items have no id of their own, so each row gets one for its key. */
function createRowId(): string {
  lastRowId += 1;
  return `combo-item-row-${lastRowId}`;
}

/** Keeps one row id per item when the parent changes the list length. */
function fitRowIds(rowIds: string[], length: number): string[] {
  if (rowIds.length === length) return rowIds;
  if (rowIds.length > length) return rowIds.slice(0, length);
  return [
    ...rowIds,
    ...Array.from({ length: length - rowIds.length }, createRowId),
  ];
}

interface ComboItemSelectorProps {
  items: ComboItemFormData[];
  onChange: (items: ComboItemFormData[]) => void;
  disabled?: boolean;
  error?: string;
}

export function ComboItemSelector({
  items,
  onChange,
  disabled = false,
  error,
}: ComboItemSelectorProps) {
  const t = useTranslations("inventory.combos");
  const selectedCompanyId = useCompanyStore((s) => s.selectedCompanyId);
  const [rowIds, setRowIds] = useState<string[]>(() =>
    fitRowIds([], items.length),
  );
  const currentRowIds = fitRowIds(rowIds, items.length);
  if (currentRowIds !== rowIds) {
    setRowIds(currentRowIds);
  }

  const handleProductChange = (index: number, productId: string) => {
    const updated = [...items];
    updated[index] = { ...updated[index], productId };
    onChange(updated);
  };

  const handleQuantityChange = (index: number, quantity: number) => {
    const updated = [...items];
    updated[index] = { ...updated[index], quantity };
    onChange(updated);
  };

  const handleAddRow = () => {
    setRowIds([...currentRowIds, createRowId()]);
    onChange([...items, { productId: "", quantity: 1 }]);
  };

  const handleRemoveRow = (index: number) => {
    if (items.length <= 1) return;
    setRowIds(currentRowIds.filter((_, i) => i !== index));
    const updated = items.filter((_, i) => i !== index);
    onChange(updated);
  };

  return (
    <div className="space-y-3">
      <Label>{t("fields.items")} *</Label>

      <div className="space-y-2">
        {items.map((item, index) => (
          <div
            key={currentRowIds[index]}
            className="flex items-end gap-3 rounded-lg border border-border p-3"
          >
            <div className="flex-1">
              <ProductSearchSelect
                value={item.productId}
                onValueChange={(val) => handleProductChange(index, val)}
                companyId={selectedCompanyId ?? undefined}
                placeholder={t("form.selectProduct")}
                searchPlaceholder={t("form.searchProduct")}
                emptyMessage={t("form.noProducts")}
                disabled={disabled}
              />
            </div>

            <div className="w-24 space-y-1">
              <Label
                htmlFor={`combo-qty-${index}`}
                className="text-xs font-semibold text-muted-foreground"
              >
                {t("fields.quantity")}
              </Label>
              <Input
                id={`combo-qty-${index}`}
                type="number"
                min={1}
                step={1}
                placeholder={t("fields.quantity")}
                value={item.quantity}
                onChange={(e) =>
                  handleQuantityChange(
                    index,
                    Math.max(1, parseInt(e.target.value, 10) || 1),
                  )
                }
                className="h-10"
                disabled={disabled}
              />
            </div>

            <Button
              type="button"
              variant="ghost"
              className="text-destructive"
              onClick={() => handleRemoveRow(index)}
              disabled={disabled || items.length <= 1}
            >
              {t("form.removeItem")}
            </Button>
          </div>
        ))}
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleAddRow}
        disabled={disabled}
      >
        <Plus className="mr-2 h-4 w-4" />
        {t("form.addItem")}
      </Button>
    </div>
  );
}
