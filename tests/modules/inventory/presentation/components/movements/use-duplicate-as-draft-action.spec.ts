import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const mockPush = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

let mockSelectedCompanyId: string | null = "co-1";
vi.mock("@/modules/companies/infrastructure/store/company.store", () => ({
  useCompanyStore: (
    selector: (s: { selectedCompanyId: string | null }) => unknown,
  ) => selector({ selectedCompanyId: mockSelectedCompanyId }),
}));

const mockMutateAsync = vi.fn();
vi.mock("@/modules/inventory/presentation/hooks/use-movements", () => ({
  useDuplicateMovementAsDraft: () => ({
    isPending: false,
    mutateAsync: mockMutateAsync,
  }),
}));

import { useDuplicateAsDraftAction } from "@/modules/inventory/presentation/components/movements/use-duplicate-as-draft-action";

function movement(overrides: { isVoid?: boolean; type?: string } = {}) {
  return { id: "m-void", isVoid: true, type: "IN", ...overrides } as never;
}

describe("useDuplicateAsDraftAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectedCompanyId = "co-1";
  });

  it("Given a voided entry and an active company Then it can be duplicated", () => {
    const { result } = renderHook(() => useDuplicateAsDraftAction(movement()));

    expect(result.current.canDuplicate).toBe(true);
  });

  it.each(["IN", "OUT", "ADJUST_IN", "ADJUST_OUT"])(
    "Given a voided %s movement Then it can be duplicated",
    (type) => {
      const { result } = renderHook(() =>
        useDuplicateAsDraftAction(movement({ type })),
      );

      expect(result.current.canDuplicate).toBe(true);
    },
  );

  it("Given a movement that is not voided Then it cannot be duplicated", () => {
    const { result } = renderHook(() =>
      useDuplicateAsDraftAction(movement({ isVoid: false })),
    );

    expect(result.current.canDuplicate).toBe(false);
  });

  it("Given a voided transfer Then it cannot be duplicated (the form does not handle transfers)", () => {
    const { result } = renderHook(() =>
      useDuplicateAsDraftAction(movement({ type: "TRANSFER_IN" })),
    );

    expect(result.current.canDuplicate).toBe(false);
  });

  it("Given no active company Then it cannot be duplicated", () => {
    mockSelectedCompanyId = null;

    const { result } = renderHook(() => useDuplicateAsDraftAction(movement()));

    expect(result.current.canDuplicate).toBe(false);
  });

  it("When duplicating Then it creates the draft and opens it for editing", async () => {
    mockMutateAsync.mockResolvedValueOnce({ id: "m-new" });
    const { result } = renderHook(() => useDuplicateAsDraftAction(movement()));

    await act(async () => {
      await result.current.duplicate();
    });

    expect(mockMutateAsync).toHaveBeenCalledWith({
      movementId: "m-void",
      companyId: "co-1",
    });
    expect(mockPush).toHaveBeenCalledWith(
      "/dashboard/inventory/movements/m-new/edit",
    );
  });

  it("When duplicating fails Then it stays on the page", async () => {
    mockMutateAsync.mockRejectedValueOnce(new Error("fail"));
    const { result } = renderHook(() => useDuplicateAsDraftAction(movement()));

    await act(async () => {
      await result.current.duplicate();
    });

    expect(mockPush).not.toHaveBeenCalled();
  });
});
