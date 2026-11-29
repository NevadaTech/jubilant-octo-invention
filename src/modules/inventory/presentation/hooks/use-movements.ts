"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { getContainer } from "@/config/di/container";
import { getApiErrorMessage } from "@/shared/presentation/utils/get-api-error-message";
import type {
  StockMovementFilters,
  CreateStockMovementDto,
  UpdateStockMovementDto,
} from "@/modules/inventory/application/dto/stock-movement.dto";
import { stockKeys } from "./stock.keys";
import { movementKeys } from "./movement.keys";
import { productKeys } from "./product.keys";
import { dashboardKeys } from "@/modules/dashboard/presentation/hooks/dashboard.keys";

export { movementKeys } from "./movement.keys";

const STALE_TIME = 2 * 60 * 1000; // 2 minutes

export function useMovements(filters?: StockMovementFilters) {
  return useQuery({
    queryKey: movementKeys.list(filters),
    queryFn: () => getContainer().movementRepository.findAll(filters),
    staleTime: STALE_TIME,
  });
}

export function useMovement(id: string) {
  return useQuery({
    queryKey: movementKeys.detail(id),
    queryFn: () => getContainer().movementRepository.findById(id),
    staleTime: STALE_TIME,
    enabled: Boolean(id),
  });
}

export function useCreateMovement() {
  const queryClient = useQueryClient();
  const t = useTranslations("inventory.movements");
  const tErrors = useTranslations("apiErrors");

  return useMutation({
    mutationFn: (data: CreateStockMovementDto) =>
      getContainer().movementRepository.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: movementKeys.lists() });
      toast.success(t("messages.created"));
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, tErrors));
    },
  });
}

export function useUpdateMovement() {
  const queryClient = useQueryClient();
  const t = useTranslations("inventory.movements");
  const tErrors = useTranslations("apiErrors");

  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateStockMovementDto }) =>
      getContainer().movementRepository.update(id, data),
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: movementKeys.lists() });
      queryClient.invalidateQueries({ queryKey: movementKeys.detail(id) });
      toast.success(t("messages.updated"));
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, tErrors));
    },
  });
}

export function useDeleteMovement() {
  const queryClient = useQueryClient();
  const t = useTranslations("inventory.movements");
  const tErrors = useTranslations("apiErrors");

  return useMutation({
    mutationFn: (id: string) => getContainer().movementRepository.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: movementKeys.lists() });
      toast.success(t("messages.deleted"));
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, tErrors));
    },
  });
}

export function usePostMovement() {
  const queryClient = useQueryClient();
  const t = useTranslations("inventory.movements");
  const tErrors = useTranslations("apiErrors");

  return useMutation({
    mutationFn: (id: string) => getContainer().movementRepository.post(id),
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: movementKeys.lists() });
      queryClient.invalidateQueries({ queryKey: movementKeys.detail(id) });
      // Also invalidate stock queries since posting affects stock levels
      queryClient.invalidateQueries({ queryKey: stockKeys.lists() });
      queryClient.invalidateQueries({ queryKey: productKeys.all });
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
      toast.success(t("messages.posted"));
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, tErrors));
    },
  });
}

/**
 * "Duplicate as draft" for a voided movement: VOID is final (posting it again
 * would hide why stock moved), so a correction is a new DRAFT with the same
 * type, warehouse, contact, reference and lines, editable before posting. The
 * voided movement is not touched; the draft's note records where it came from.
 */
export function useDuplicateMovementAsDraft() {
  const queryClient = useQueryClient();
  const t = useTranslations("inventory.movements");
  const tErrors = useTranslations("apiErrors");

  return useMutation({
    mutationFn: async ({
      movementId,
      companyId,
    }: {
      movementId: string;
      companyId: string;
    }) => {
      const repository = getContainer().movementRepository;
      const source = await repository.findById(movementId);
      if (!source?.isVoid) {
        throw new Error(t("messages.duplicateOnlyVoid"));
      }
      const originNote = t("messages.duplicatedNote", {
        reference: source.reference || source.id,
      });
      const dto: CreateStockMovementDto = {
        companyId,
        warehouseId: source.warehouseId,
        type: source.type,
        contactId: source.contactId ?? undefined,
        reference: source.reference ?? undefined,
        reason: source.reason ?? undefined,
        note: source.note ? `${originNote}\n${source.note}` : originNote,
        lines: source.lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          unitCost: line.unitCost ?? undefined,
        })),
      };
      return repository.create(dto);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: movementKeys.lists() });
      toast.success(t("messages.duplicated"));
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, tErrors));
    },
  });
}

export function useVoidMovement() {
  const queryClient = useQueryClient();
  const t = useTranslations("inventory.movements");
  const tErrors = useTranslations("apiErrors");

  return useMutation({
    mutationFn: (id: string) => getContainer().movementRepository.void(id),
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: movementKeys.lists() });
      queryClient.invalidateQueries({ queryKey: movementKeys.detail(id) });
      // Also invalidate stock queries since voiding reverses stock changes
      queryClient.invalidateQueries({ queryKey: stockKeys.lists() });
      queryClient.invalidateQueries({ queryKey: productKeys.all });
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
      toast.success(t("messages.voided"));
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, tErrors));
    },
  });
}
