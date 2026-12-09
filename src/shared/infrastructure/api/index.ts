/**
 * NEV-154: TypeScript types generated from the backend OpenAPI contract.
 *
 * `openapi.json` is a committed snapshot of improved-parakeet's
 * docs/api/openapi.json and `schema.d.ts` is generated from it; neither is
 * edited by hand (see README.md, "API contract types"). Adapters derive their
 * wire types from these helpers so a contract change breaks type-check.
 */
import type { components, paths } from "./schema";

export type { components, paths };

/** Every named schema in the contract (`components.schemas`). */
export type ApiSchemas = components["schemas"];

/** A path of the contract, for example "/inventory/warehouses/{id}". */
export type ApiPath = keyof paths;

type HttpMethod = "get" | "put" | "post" | "delete" | "patch";

/** The HTTP methods the contract defines for a path. */
export type ApiMethod<P extends ApiPath> = {
  [M in HttpMethod]: paths[P][M] extends undefined ? never : M;
}[HttpMethod];

type JsonContent<T> = T extends {
  content: { "application/json": infer Body };
}
  ? Body
  : never;

type Operation<P extends ApiPath, M extends ApiMethod<P>> = NonNullable<
  paths[P][M]
>;

/** JSON body of the `S` response of `M P`; `never` when the contract has none. */
export type ApiResponseBody<
  P extends ApiPath,
  M extends ApiMethod<P>,
  S extends keyof Operation<P, M>["responses"],
> = JsonContent<Operation<P, M>["responses"][S]>;

/** JSON request body of `M P`; `never` when the contract has none. */
export type ApiRequestBody<P extends ApiPath, M extends ApiMethod<P>> =
  Operation<P, M> extends { requestBody?: infer Body }
    ? JsonContent<NonNullable<Body>>
    : never;
