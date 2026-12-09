/**
 * API DTOs for Warehouses.
 *
 * NEV-154 pilot: these types are derived from the generated OpenAPI contract
 * types (src/shared/infrastructure/api), not written by hand, so a backend
 * contract change that touches a field this module reads breaks type-check.
 * Where the client and the contract disagree, the deviation is spelled out
 * below instead of hidden; each one is drift to fix in the contract or here.
 */
import type {
  ApiRequestBody,
  ApiResponseBody,
} from "@/shared/infrastructure/api";
import type { Pagination } from "@/shared/application/dto/pagination.dto";

type ContractWarehouse = ApiResponseBody<
  "/inventory/warehouses/{id}",
  "get",
  200
>["data"];

/** A warehouse as the API returns it. */
export type WarehouseApiDto = Omit<ContractWarehouse, "address"> & {
  /**
   * Drift: the contract (and the backend) return `WarehouseAddressDto`, an
   * object; this client reads a string and maps anything else to null.
   */
  address?: ContractWarehouse["address"] | string | null;
  /**
   * Contract gap: GET /inventory/warehouses/{id} returns these, but the
   * contract's WarehouseResponseDto does not declare them.
   */
  statusChangedBy?: string | null;
  statusChangedAt?: string | null;
};

/** The warehouse fields WarehouseMapper reads and writes. */
export type WarehouseResponseDto = Pick<
  WarehouseApiDto,
  | "id"
  | "code"
  | "name"
  | "address"
  | "isActive"
  | "createdAt"
  | "updatedAt"
  | "statusChangedBy"
  | "statusChangedAt"
>;

/** Envelope of GET /inventory/warehouses. */
export type WarehouseListResponseDto = Omit<
  ApiResponseBody<"/inventory/warehouses", "get", 200>,
  "data" | "pagination"
> & {
  data: WarehouseApiDto[];
  /** Contract gap: the contract types `pagination` as an empty object. */
  pagination: Pagination;
};

/** Envelope of GET and PUT /inventory/warehouses/{id}. */
export type WarehouseDetailResponseDto = Omit<
  ApiResponseBody<"/inventory/warehouses/{id}", "get", 200>,
  "data"
> & { data: WarehouseApiDto };

/** Envelope of POST /inventory/warehouses. */
export type CreateWarehouseResponseDto = Omit<
  ApiResponseBody<"/inventory/warehouses", "post", 201>,
  "data"
> & { data: WarehouseApiDto };

/**
 * Drift: the contract's `address` is `AddressDto` (an object with street,
 * city, state, zipCode and country); the warehouse form sends a string.
 */
type ClientAddress = { address?: string };

/** Body of POST /inventory/warehouses. */
export type CreateWarehouseDto = Omit<
  ApiRequestBody<"/inventory/warehouses", "post">,
  "address"
> &
  ClientAddress;

/** Body of PUT /inventory/warehouses/{id}. */
export type UpdateWarehouseDto = Omit<
  ApiRequestBody<"/inventory/warehouses/{id}", "put">,
  "address"
> &
  ClientAddress & {
    /**
     * Drift: the contract's UpdateWarehouseDto has no `code` (the backend
     * does not update it); the warehouse form still sends it.
     */
    code?: string;
  };

export interface WarehouseFilters {
  search?: string;
  statuses?: string[];
  page?: number;
  limit?: number;
  sortBy?: "name" | "code" | "isActive" | "createdAt" | "updatedAt";
  sortOrder?: "asc" | "desc";
}
