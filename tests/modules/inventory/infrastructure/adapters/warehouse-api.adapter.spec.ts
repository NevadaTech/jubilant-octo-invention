import { readFileSync } from "node:fs";
import path from "node:path";
import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("@/shared/infrastructure/http", () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

import { apiClient } from "@/shared/infrastructure/http";
import { WarehouseApiAdapter } from "@/modules/inventory/infrastructure/adapters/warehouse-api.adapter";
import { Warehouse } from "@/modules/inventory/domain/entities/warehouse.entity";
import type {
  CreateWarehouseDto,
  CreateWarehouseResponseDto,
  UpdateWarehouseDto,
  WarehouseApiDto,
  WarehouseDetailResponseDto,
  WarehouseListResponseDto,
} from "@/modules/inventory/application/dto/warehouse.dto";

// NEV-154 pilot: the fixtures follow the generated contract types (the real
// response envelope, orgId, description, the address object) and the real
// WarehouseMapper runs, so these tests cover what the adapter gets from the
// API, not a hand-written approximation of it.

const contractWarehouse = {
  id: "wh-001",
  code: "WH-MAIN",
  name: "Main Warehouse",
  description: "Main warehouse for inventory storage",
  address: { street: "123 Main St", city: "Bogotá", country: "Colombia" },
  isActive: true,
  orgId: "org-001",
  createdAt: "2025-01-15T10:00:00.000Z",
  updatedAt: "2025-01-16T12:00:00.000Z",
} satisfies WarehouseApiDto;

const envelope = {
  success: true,
  message: "Warehouse retrieved successfully",
  timestamp: "2025-01-16T12:00:00.000Z",
};

const mockPagination = {
  page: 1,
  limit: 20,
  total: 1,
  totalPages: 1,
};

function ok<T>(data: T, status = 200) {
  return { data, status, headers: {} };
}

function listResponse(
  data: WarehouseApiDto[],
  pagination = mockPagination,
): WarehouseListResponseDto {
  return { ...envelope, data, pagination };
}

function detailResponse(data: WarehouseApiDto): WarehouseDetailResponseDto {
  return { ...envelope, data };
}

function expectMapped(result: Warehouse | null, source: WarehouseApiDto) {
  expect(result).toBeInstanceOf(Warehouse);
  expect(result?.id).toBe(source.id);
  expect(result?.code).toBe(source.code);
  expect(result?.name).toBe(source.name);
  expect(result?.isActive).toBe(source.isActive);
  expect(result?.createdAt).toEqual(new Date(source.createdAt));
  expect(result?.updatedAt).toEqual(new Date(source.updatedAt));
}

describe("WarehouseApiAdapter", () => {
  let adapter: WarehouseApiAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new WarehouseApiAdapter();
  });

  describe("findAll", () => {
    it("Given: no filters When: findAll is called Then: should GET /inventory/warehouses with empty params and map each warehouse", async () => {
      vi.mocked(apiClient.get).mockResolvedValue(
        ok(listResponse([contractWarehouse])),
      );

      const result = await adapter.findAll();

      expect(apiClient.get).toHaveBeenCalledWith("/inventory/warehouses", {
        params: {},
      });
      expect(result.data).toHaveLength(1);
      expectMapped(result.data[0], contractWarehouse);
      expect(result.pagination).toEqual(mockPagination);
    });

    it("Given: search and pagination filters When: findAll is called Then: should pass query params correctly", async () => {
      vi.mocked(apiClient.get).mockResolvedValue(
        ok(listResponse([], { page: 2, limit: 10, total: 0, totalPages: 0 })),
      );

      await adapter.findAll({ search: "main", page: 2, limit: 10 });

      expect(apiClient.get).toHaveBeenCalledWith("/inventory/warehouses", {
        params: { search: "main", page: 2, limit: 10 },
      });
    });

    it("Given: statuses filter with single ACTIVE status When: findAll is called Then: should set isActive=true", async () => {
      vi.mocked(apiClient.get).mockResolvedValue(ok(listResponse([])));

      await adapter.findAll({ statuses: ["ACTIVE"] });

      expect(apiClient.get).toHaveBeenCalledWith("/inventory/warehouses", {
        params: { isActive: true },
      });
    });
  });

  describe("findById", () => {
    it("Given: a valid warehouse ID When: findById is called Then: should return the mapped warehouse", async () => {
      vi.mocked(apiClient.get).mockResolvedValue(
        ok(detailResponse(contractWarehouse)),
      );

      const result = await adapter.findById("wh-001");

      expect(apiClient.get).toHaveBeenCalledWith(
        "/inventory/warehouses/wh-001",
      );
      expectMapped(result, contractWarehouse);
    });

    it("Given: the contract's address object When: findById maps it Then: the address is null (drift: the client reads a string)", async () => {
      vi.mocked(apiClient.get).mockResolvedValue(
        ok(detailResponse(contractWarehouse)),
      );

      const result = await adapter.findById("wh-001");

      expect(result?.address).toBeNull();
    });

    it("Given: a string address and the status fields the contract omits When: findById maps them Then: they reach the entity", async () => {
      vi.mocked(apiClient.get).mockResolvedValue(
        ok(
          detailResponse({
            ...contractWarehouse,
            address: "Cra 45 #26-85, Bogotá",
            statusChangedBy: "Ana Pérez",
            statusChangedAt: "2025-01-16T12:00:00.000Z",
          }),
        ),
      );

      const result = await adapter.findById("wh-001");

      expect(result?.address).toBe("Cra 45 #26-85, Bogotá");
      expect(result?.statusChangedBy).toBe("Ana Pérez");
      expect(result?.statusChangedAt).toBe("2025-01-16T12:00:00.000Z");
    });

    it("Given: a non-existent warehouse ID When: findById is called Then: should return null on 404", async () => {
      vi.mocked(apiClient.get).mockRejectedValue({
        response: { status: 404 },
      });

      const result = await adapter.findById("non-existent");

      expect(result).toBeNull();
    });

    it("Given: an API error other than 404 When: findById is called Then: should rethrow the error", async () => {
      const serverError = new Error("Server Error");
      vi.mocked(apiClient.get).mockRejectedValue(serverError);

      await expect(adapter.findById("wh-001")).rejects.toThrow("Server Error");
    });
  });

  describe("create", () => {
    it("Given: valid create data When: create is called Then: should POST it unchanged and return the mapped warehouse", async () => {
      const created: CreateWarehouseResponseDto = {
        ...envelope,
        message: "Warehouse created successfully",
        data: contractWarehouse,
      };
      vi.mocked(apiClient.post).mockResolvedValue(ok(created, 201));

      const createDto: CreateWarehouseDto = {
        code: "WH-MAIN",
        name: "Main Warehouse",
        address: "123 Main St",
      };
      const result = await adapter.create(createDto);

      expect(apiClient.post).toHaveBeenCalledWith(
        "/inventory/warehouses",
        createDto,
      );
      expectMapped(result, contractWarehouse);
    });
  });

  describe("update", () => {
    it("Given: valid update data When: update is called Then: should PUT it unchanged and return the mapped warehouse", async () => {
      const updated = { ...contractWarehouse, name: "Updated Warehouse" };
      vi.mocked(apiClient.put).mockResolvedValue(ok(detailResponse(updated)));

      const updateDto: UpdateWarehouseDto = { name: "Updated Warehouse" };
      const result = await adapter.update("wh-001", updateDto);

      expect(apiClient.put).toHaveBeenCalledWith(
        "/inventory/warehouses/wh-001",
        updateDto,
      );
      expectMapped(result, updated);
    });
  });
});

// The adapter's types come from these operations; if the snapshot stops
// typing them, the generated types degrade silently, so pin them here.
describe("Warehouse contract coverage (openapi.json snapshot)", () => {
  type Schema = {
    $ref?: string;
    allOf?: Schema[];
    properties?: Record<string, Schema>;
    required?: string[];
  };
  type Operation = {
    requestBody?: { content?: Record<string, { schema?: Schema }> };
    responses: Record<
      string,
      { content?: Record<string, { schema?: Schema }> }
    >;
  };
  const spec = JSON.parse(
    readFileSync(
      path.resolve(
        __dirname,
        "../../../../../src/shared/infrastructure/api/openapi.json",
      ),
      "utf8",
    ),
  ) as {
    paths: Record<string, Record<string, Operation>>;
    components: { schemas: Record<string, Schema> };
  };
  const schemaName = (schema?: Schema) => schema?.$ref?.split("/").pop();
  const json = (content?: Record<string, { schema?: Schema }>) =>
    content?.["application/json"]?.schema;

  it.each([
    ["/inventory/warehouses", "get", "200", "GetWarehousesResponseDto"],
    ["/inventory/warehouses", "post", "201", "CreateWarehouseResponseDto"],
    ["/inventory/warehouses/{id}", "get", "200", "GetWarehouseResponseDto"],
    ["/inventory/warehouses/{id}", "put", "200", "GetWarehouseResponseDto"],
  ])(
    "Given: %s %s When: reading the snapshot Then: the %s response is %s",
    (route, method, status, expected) => {
      const operation = spec.paths[route][method];

      expect(schemaName(json(operation.responses[status].content))).toBe(
        expected,
      );
    },
  );

  it.each([
    ["/inventory/warehouses", "post", "CreateWarehouseDto"],
    ["/inventory/warehouses/{id}", "put", "UpdateWarehouseDto"],
  ])(
    "Given: %s %s When: reading the snapshot Then: the request body is %s",
    (route, method, expected) => {
      const operation = spec.paths[route][method];

      expect(schemaName(json(operation.requestBody?.content))).toBe(expected);
    },
  );

  it("Given: WarehouseResponseDto When: reading the snapshot Then: it requires every field the mapper reads except address", () => {
    const schema = spec.components.schemas.WarehouseResponseDto;

    expect(schema.required).toEqual(
      expect.arrayContaining([
        "id",
        "code",
        "name",
        "isActive",
        "createdAt",
        "updatedAt",
      ]),
    );
    expect(Object.keys(schema.properties ?? {})).toContain("address");
  });
});
