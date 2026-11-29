"use client";

import { useCallback } from "react";
import { useRouter } from "@/i18n/navigation";
import { useCompanyStore } from "@/modules/companies/infrastructure/store/company.store";
import { useDuplicateMovementAsDraft } from "@/modules/inventory/presentation/hooks/use-movements";
import type { StockMovement } from "@/modules/inventory/domain/entities/stock-movement.entity";

/** Types the movement form can edit; transfers are created elsewhere. */
const DUPLICABLE_TYPES = new Set(["IN", "OUT", "ADJUST_IN", "ADJUST_OUT"]);

/**
 * "Duplicate as draft" for a voided movement (list and detail): creates the
 * draft in the active company and opens it for editing before posting.
 */
export function useDuplicateAsDraftAction(
  movement: Pick<StockMovement, "id" | "isVoid" | "type">,
) {
  const router = useRouter();
  const companyId = useCompanyStore((s) => s.selectedCompanyId);
  const duplicateMovement = useDuplicateMovementAsDraft();

  const canDuplicate =
    movement.isVoid &&
    DUPLICABLE_TYPES.has(movement.type) &&
    Boolean(companyId);

  const duplicate = useCallback(async () => {
    if (!companyId) return;
    try {
      const draft = await duplicateMovement.mutateAsync({
        movementId: movement.id,
        companyId,
      });
      router.push(`/dashboard/inventory/movements/${draft.id}/edit`);
    } catch {
      // The mutation already shows the error toast.
    }
  }, [companyId, duplicateMovement, movement.id, router]);

  return { canDuplicate, duplicate, isPending: duplicateMovement.isPending };
}
