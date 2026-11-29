> [English](./architecture.md) | **[Español](./architecture.es.md)**

# Arquitectura del Frontend

## Tabla de Contenidos

- [Vision General](#vision-general)
- [Clean / Hexagonal Architecture](#clean--hexagonal-architecture)
- [Capas de la Arquitectura](#capas-de-la-arquitectura)
- [Estado y Datos](#estado-y-datos)
- [Flujo de Autenticacion](#flujo-de-autenticacion)
- [Inyeccion de Dependencias](#inyeccion-de-dependencias)
- [Internacionalizacion](#internacionalizacion)
- [Sistema de Permisos (RBAC)](#sistema-de-permisos-rbac)
- [Routing y Middleware](#routing-y-middleware)
- [Componentes UI](#componentes-ui)
- [Registros de Decisiones de Arquitectura](#registros-de-decisiones-de-arquitectura)

---

## Vision General

El frontend sigue tres principios arquitectonicos fundamentales:

1. **Screaming Architecture**: La estructura de carpetas refleja el dominio del negocio, no el framework
2. **Clean Architecture**: Separacion de capas con dependencias hacia adentro
3. **Hexagonal Architecture (Ports & Adapters)**: El dominio en el centro, adaptadores para la infraestructura

```
+---------------------------------------------------------------+
|                      PRESENTATION LAYER                         |
|   Components, Hooks (React Query), Schemas (Zod)               |
+-----------------------------------------------------------------+
|                      INFRASTRUCTURE LAYER                       |
|   API Adapters (Axios), Zustand Stores, TokenService            |
+-----------------------------------------------------------------+
|                      APPLICATION LAYER                          |
|   DTOs, Mappers (API <-> Domain), Use Cases, Ports              |
+-----------------------------------------------------------------+
|                        DOMAIN LAYER                             |
|   Entities, Value Objects, Workflow Services, Permissions       |
+-----------------------------------------------------------------+
```

Las dependencias **siempre apuntan hacia adentro**: Presentation -> Infrastructure -> Application -> Domain.

---

## Clean / Hexagonal Architecture

### Estructura de un Modulo

Cada modulo de negocio en `src/modules/` sigue la misma estructura:

```
modules/{nombre}/
├── domain/
│   ├── entities/              # Entidades de dominio
│   │   └── {name}.entity.ts   # Extiende Entity<string> de @/shared/domain
│   ├── services/              # Servicios de dominio (ej: WorkflowService)
│   ├── value-objects/         # Objetos de valor inmutables
│   └── ports/                 # Interfaces que definen lo que el dominio necesita
│       └── {name}-repository.port.ts
│
├── application/
│   ├── dto/                   # Data Transfer Objects
│   │   ├── {name}.dto.ts      # DTOs de respuesta de la API
│   │   └── {name}-filters.dto.ts
│   ├── mappers/               # Conversion entre capas
│   │   └── {name}.mapper.ts   # toDomain(), toApi(), fromApiRaw()
│   ├── use-cases/             # Logica de negocio (opcional en frontend)
│   └── ports/                 # Puertos de repositorio con PaginatedResult<T>
│
├── infrastructure/
│   ├── adapters/              # Implementacion de los puertos
│   │   └── {name}-api.adapter.ts  # Usa apiClient (Axios)
│   ├── store/                 # Estado local del modulo (Zustand)
│   │   └── {name}.store.ts
│   └── services/              # Servicios tecnicos (ej: TokenService)
│
└── presentation/
    ├── hooks/                 # React Query hooks
    │   └── use-{names}.ts     # useProducts(), useCreateProduct(), etc.
    ├── schemas/               # Validacion de formularios
    │   └── {name}.schema.ts   # Zod schemas
    └── components/            # Componentes React
        ├── {name}-list.tsx
        ├── {name}-detail.tsx
        ├── {name}-form.tsx
        ├── {name}-filters.tsx
        └── index.ts           # Barrel export
```

### Flujo de Datos

```
Usuario interactua con Component
    |
Component usa Hook (useProducts)
    |
Hook llama al Adapter via React Query
    |
Adapter hace HTTP request con apiClient
    |
Adapter recibe respuesta API
    |
Mapper convierte DTO -> Entity de dominio
    |
Hook retorna Entity al Component
    |
Component renderiza la Entity
```

### Ejemplo Concreto: Listar Productos

```typescript
// 1. Domain Entity
class Product extends Entity<string> {
  constructor(props) { ... }
  get canDeactivate(): boolean { ... }
}

// 2. Port (Interface)
interface ProductRepositoryPort {
  getAll(filters): Promise<PaginatedResult<Product>>;
  getById(id: string): Promise<Product>;
}

// 3. Adapter (Implementation)
class ProductApiAdapter implements ProductRepositoryPort {
  async getAll(filters) {
    const response = await apiClient.get<ApiResponse>('/products', { params: filters });
    return {
      data: response.data.data.map(ProductMapper.toDomain),
      pagination: response.data.pagination,
    };
  }
}

// 4. Hook (Presentation)
function useProducts(filters) {
  return useQuery({
    queryKey: productKeys.list(filters),
    queryFn: () => productAdapter.getAll(filters),
  });
}

// 5. Component
function ProductList() {
  const { data, isLoading } = useProducts(filters);
  return <Table data={data?.data} />;
}
```

---

## Capas de la Arquitectura

### Domain Layer (`shared/domain/`)

Contiene las abstracciones base del sistema:

| Clase                      | Archivo                         | Proposito                               |
| -------------------------- | ------------------------------- | --------------------------------------- |
| `Entity<T>`                | `entities/entity.ts`            | Clase base con `id`, `equals()`         |
| `AggregateRoot<T>`         | `entities/aggregate-root.ts`    | Extiende Entity, para agregados         |
| `ValueObject<T>`           | `value-objects/value-object.ts` | Objetos inmutables, igualdad por valor  |
| `WorkflowService<TStatus>` | `services/workflow.service.ts`  | Maquina de estados para transiciones    |
| `PERMISSIONS`              | `permissions.ts`                | Constantes de permisos + mapeo de rutas |

### Application Layer

Cada modulo define sus propios DTOs, mappers y puertos:

- **DTOs**: Representan la estructura de datos de la API
- **Mappers**: Convierten entre DTO de API y Entity de dominio
- **Ports**: Interfaces que definen las operaciones disponibles
- **PaginatedResult<T>**: Definido localmente en cada puerto (no compartido)

```typescript
// Cada port define su propio PaginatedResult
interface PaginatedResult<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
```

### Infrastructure Layer

**API Adapters**: Implementan los puertos usando `apiClient` (Axios singleton):

```typescript
// apiClient llama al proxy BFF del mismo origen (baseURL: /api/proxy) y agrega:
// - X-Organization-Slug
// - X-Organization-ID
// - X-User-ID
// Nunca envia Authorization: el proxy lo agrega del lado del servidor.
const apiClient = new AxiosHttpClient();
```

**Proxy BFF de la API** (`src/app/api/proxy/[...path]/route.ts`, nucleo en `src/shared/infrastructure/http/api-proxy.ts`): `/api/proxy/<path>` lee la cookie HttpOnly `nevada_access_token` y reenvia la request a `${NEXT_PUBLIC_API_URL}/<path>` (el valor validado `env.NEXT_PUBLIC_API_URL` de `src/config/env.ts`, que tambien usan las rutas BFF de auth y `server-fetch.ts`) con `Authorization: Bearer <token>`. Solo reenvia headers permitidos (`Accept`, `Accept-Language`, `Content-Type`, `X-Organization-Slug`, `X-Organization-ID`, `X-User-ID`, `X-API-Version`) y devuelve el status, body, `Content-Type` y `Content-Disposition` del backend; toda respuesta del proxy lleva `Cache-Control: private, no-store` (se ignora el valor del backend; la regla de cache inmutable de `vercel.json` excluye `/api/`). Responde 403 a POST/PUT/PATCH/DELETE sin header `Origin` del mismo origen (CSRF), 400 a rutas inseguras, 401 si falta la cookie y 502 si el backend no responde. Un redirect del backend (300/301/302/303/307/308) responde 502 `{ success: false, message: "Unexpected upstream redirect" }` y nunca reenvia el `Location`. La llamada al backend se aborta tras `API_PROXY_TIMEOUT_MS` (solo servidor, default 30000) o, para rutas `reports/...`, `API_PROXY_EXPORT_TIMEOUT_MS` (default 55000, por debajo del `maxDuration` de 60 s de la ruta), y responde 504 `{ success: false, message: "Upstream timeout" }`. Los server components siguen usando `server-fetch.ts`, que lee la cookie directamente. Si la variable solo-servidor `BFF_SHARED_SECRET` esta definida, el proxy y las rutas BFF de auth envian ademas `X-Client-IP` (desde `x-forwarded-for`/`x-real-ip` de la plataforma) y `X-BFF-Secret`, para que el backend limite por la IP real del usuario y no por la IP de salida de Vercel; las copias de esos headers que mande el navegador nunca se reenvian.

**Rutas BFF de auth** (`src/app/api/auth/{login,refresh,logout}`, guards en `src/app/api/auth/request-guards.ts`): las tres responden 403 sin header `Origin` del mismo origen, sin llamar al backend ni tocar cookies. Login ademas responde 415 si el `Content-Type` no es `application/json` (bloquea el login CSRF por formulario) y 400 si el body no valida (slug de organizacion sin caracteres de control, formato de email, password no vacio). Login valida la respuesta exitosa del backend (`accessToken`, `refreshToken`, `accessTokenExpiresAt`, `refreshTokenExpiresAt`) antes de crear cookies; si no, responde 502 `{ success: false, message: "Invalid authentication response" }` sin cookies. Un error de login del backend se devuelve con su status pero solo con sus campos `success`, `message`, `error` y `statusCode`. Las tres rutas abortan la llamada al backend tras `API_PROXY_TIMEOUT_MS` y responden 504 `{ success: false, message: "Upstream timeout" }`: un timeout de refresh conserva las cookies (el navegador lo trata como transitorio, igual que el 503) y un timeout de logout las borra igual. Refresh borra las cookies (marcador de sesion incluido) solo si el backend responde 401/403 o la request no trae cookie de refresh (401 `No refresh token`); rate limit, 5xx, errores de red y bodies que no son JSON responden 503 y conservan la sesion. Un 409 `refresh_token_rotated` del backend (otra pestaña ya roto el token dentro de la ventana de gracia) responde 409 y conserva las cookies. En el navegador todo refresh pasa por `refreshSession()` (`src/modules/authentication/infrastructure/services/session-refresh.ts`), usado por el cliente axios y por `hydrate`: los llamados concurrentes de una pestaña comparten una sola request y la Web Locks API (`nevada-auth-refresh`) serializa los refresh entre pestañas; un 409 reintenta la request original.

Las subidas de archivos (importaciones, imagenes de productos) se limitan a 4 MB en el frontend porque Vercel limita el body de las funciones a ~4.5 MB.

**Zustand Stores**: Estado local de cada modulo (filtros, modals):

```typescript
const useInventoryStore = create<InventoryStore>((set) => ({
  productFilters: { page: 1, limit: 10 },
  setProductFilters: (filters) => set({ productFilters: filters }),
  isFormOpen: false,
  openForm: () => set({ isFormOpen: true }),
}));
```

### Presentation Layer

**React Query Hooks**: Patron de query key factory:

```typescript
const productKeys = {
  all: ["products"] as const,
  lists: () => [...productKeys.all, "list"] as const,
  list: (filters: ProductFilters) => [...productKeys.lists(), filters] as const,
  details: () => [...productKeys.all, "detail"] as const,
  detail: (id: string) => [...productKeys.details(), id] as const,
};
```

**Zod Schemas**: Validacion de formularios:

```typescript
const productSchema = z.object({
  name: z.string().min(1, t("validation.required")),
  sku: z.string().min(1),
  price: z.number().positive(),
});
```

---

## Estado y Datos

### Arquitectura de Estado

El sistema usa una **separacion clara** entre server state y client state:

```
+---------------------------------------------+
|                SERVER STATE                  |
|          (TanStack React Query)              |
|                                              |
|  - Datos de la API (productos, ventas, etc.) |
|  - Cache automatico (staleTime: 60s)         |
|  - Invalidacion selectiva por query keys     |
|  - Refetch en background                     |
|  - Optimistic updates                        |
+---------------------------------------------+

+---------------------------------------------+
|                CLIENT STATE                  |
|               (Zustand)                      |
|                                              |
|  - Filtros de busqueda                       |
|  - Estado de modals/forms                    |
|  - Preferencias de UI                        |
|  - Auth store (usuario, tokens)              |
+---------------------------------------------+
```

### Configuracion de Query Client

```typescript
// src/app/[locale]/providers.tsx
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000, // 1 minuto
      refetchOnWindowFocus: false, // No refetch al volver a la ventana
    },
  },
});
```

### Patron de Invalidacion

```typescript
// Despues de crear un producto, invalida la lista
const createProduct = useMutation({
  mutationFn: (data) => adapter.create(data),
  onSuccess: () => {
    queryClient.invalidateQueries({ queryKey: productKeys.lists() });
  },
});
```

---

## Flujo de Autenticacion

### Login

```
1. Usuario ingresa org slug + email + password
2. useLogin() -> authRepository.login()
3. BFF /api/auth/login guarda ambos tokens en cookies HttpOnly y retorna
   { accessTokenExpiresAt, user } (sin tokens)
4. TokenService guarda usuario, organizacion y expiracion en localStorage
5. useAuthStore.login() -> actualiza user + isAuthenticated
6. Router redirige a /dashboard (o callbackUrl)
```

### Hidratacion de Sesion (al cargar la app)

```
1. AuthHydration component -> useAuthStore.hydrate()
2. Verificar si la sesion guardada (expiracion + usuario) es valida
3. Si el token expira pronto (<60s), hacer refresh
4. GET /users/me para obtener usuario actual
5. isHydrated = true (desbloquea las rutas)
```

Si la expiracion guardada vencio (o falta) pero hay un usuario guardado, `hydrate` llama al `refreshSession()` compartido en lugar de cerrar la sesion: `refreshed`/`rotated` mantienen al usuario autenticado, `expired` borra la sesion (deslogueado) y `unavailable` mantiene al usuario logueado para que el proximo 401 reintente el refresh. Sin usuario guardado queda deslogueado sin hacer refresh.

### Renovacion Automatica de Token (en 401)

```
1. Request recibe 401
2. Interceptor de AxiosHttpClient detecta el 401
3. POST /api/auth/refresh (BFF) con la cookie HttpOnly de refresh
4. El BFF rota ambas cookies HttpOnly; solo se guarda la nueva expiracion
5. Reintenta la request original
6. Si multiples 401s simultaneos, comparten un solo refresh
```

### Logout / Expiracion

```
1. Token expira o refresh falla
2. Interceptor emite evento 'auth:session-expired'
3. AuthHydration escucha el evento
4. forceLogout() -> limpia datos de sesion + redirige a /login
5. Toast: "Tu sesion ha expirado"
```

### TokenService

```typescript
// src/modules/authentication/infrastructure/services/token.service.ts
class TokenService {
  static setExpiresAt(expiresAt: string): void;
  static isTokenAboutToExpire(thresholdMs?: number): boolean;
  static clearSession(): void;
  static clearLegacyAccessToken(): void;
  static setUser(user: StoredUser): void;
  static getUser(): StoredUser | null;
  static setOrganizationSlug(slug: string): void;
  static setOrganizationId(orgId: string): void;
}
```

Almacenamiento de tokens:

- **Cookies HttpOnly**: access y refresh token, creadas por las rutas BFF. El access token (`nevada_access_token`, `path: "/"`) lo leen del lado del servidor el proxy de la API, `server-fetch.ts` y el `proxy.ts` de Next.js; el refresh token (`nevada_refresh_token`, `path: "/api/auth"`) solo se envia a las rutas BFF de auth. Al crearla o borrarla tambien se borra cualquier copia heredada con `path: "/"`
- **Marcador de sesion** (`nevada_session=1`, HttpOnly, `Secure` en produccion, `SameSite=Lax`, `path: "/"`): no lleva ninguna credencial; solo le indica a `proxy.ts` que existe una sesion de refresh, ya que la cookie de refresh nunca se envia a las paginas. Vive lo mismo que el refresh token y se crea y borra junto con las cookies de auth (login, refresh exitoso, logout, refresh rechazado con 401/403 o enviado sin cookie de refresh); los fallos transitorios de refresh (503/504/409) no la tocan
- **localStorage**: solo usuario, organizacion y expiracion del token -- nunca un token (se elimina la clave heredada `nevada_access_token`)

---

## Inyeccion de Dependencias

El proyecto usa un **IoC Container manual** (sin framework de DI):

```typescript
// src/config/di/container.ts
interface Container {
  authRepository: AuthRepositoryPort;
  productRepository: ProductRepositoryPort;
  saleRepository: SaleRepositoryPort;
  // ... todos los repositorios
}

function createContainer(): Container {
  return {
    authRepository: new AuthApiAdapter(),
    productRepository: new ProductApiAdapter(),
    saleRepository: new SaleApiAdapter(),
  };
}

// Singleton global
let container: Container | null = null;
export function getContainer(): Container { ... }
```

### Uso en Componentes

```typescript
// Via React Context
const { productRepository } = useContainer();

// O directamente en hooks
const adapter = getContainer().productRepository;
```

### Testing

```typescript
// Mock-friendly: sobrescribir el container
setContainer({
  productRepository: mockProductRepository,
});
```

---

## Internacionalizacion

### Configuracion (next-intl)

```
src/i18n/
├── config.ts       # Locales: ['en', 'es'], default: 'en'
├── routing.ts      # Routing con prefix /en/, /es/
├── request.ts      # Server-side i18n
└── navigation.ts   # Link, useRouter con locale

src/lib/messages/
├── en.json         # ~2000+ keys en ingles
└── es.json         # ~2000+ keys en espanol
```

### Patron de Rutas

```
/en/dashboard/inventory/products  -> Ingles
/es/dashboard/inventory/products  -> Espanol
```

### Uso en Componentes

```typescript
// Client Component
const t = useTranslations('inventory.products');
return <h1>{t('title')}</h1>;

// Server Component (page.tsx)
const t = await getTranslations('inventory.products');
```

### Namespaces de Traduccion

| Namespace                | Contenido                            |
| ------------------------ | ------------------------------------ |
| `auth.*`                 | Login, sesion, errores de auth       |
| `common.*`               | Botones, acciones, estados genericos |
| `dashboard.*`            | Metricas, graficos                   |
| `inventory.products.*`   | UI de productos                      |
| `inventory.categories.*` | UI de categorias                     |
| `inventory.warehouses.*` | UI de bodegas                        |
| `inventory.stock.*`      | UI de stock                          |
| `inventory.movements.*`  | UI de movimientos                    |
| `inventory.transfers.*`  | UI de transferencias                 |
| `sales.*`                | UI de ventas                         |
| `returns.*`              | UI de devoluciones                   |
| `reports.*`              | UI de reportes                       |
| `users.*`                | UI de usuarios                       |
| `roles.*`                | UI de roles                          |
| `audit.*`                | UI de auditoria                      |
| `settings.*`             | UI de configuracion                  |

---

## Sistema de Permisos (RBAC)

### Formato de Permisos

```
MODULO:ACCION
```

Ejemplos: `PRODUCTS:CREATE`, `SALES:CONFIRM`, `REPORTS:VIEW`, `SETTINGS:MANAGE`

### Constantes

```typescript
// src/shared/domain/permissions.ts
export const PERMISSIONS = {
  PRODUCTS_CREATE: "PRODUCTS:CREATE",
  PRODUCTS_READ: "PRODUCTS:READ",
  PRODUCTS_UPDATE: "PRODUCTS:UPDATE",
  PRODUCTS_DELETE: "PRODUCTS:DELETE",
  SALES_CREATE: "SALES:CREATE",
  SALES_CONFIRM: "SALES:CONFIRM",
  // ... 80+ permisos
};

export const ROUTE_PERMISSIONS = {
  "/dashboard/inventory/products": PERMISSIONS.PRODUCTS_READ,
  "/dashboard/sales": PERMISSIONS.SALES_READ,
  // ...
};
```

### Hook

```typescript
const { hasPermission, hasAnyPermission } = usePermissions();

if (hasPermission(PERMISSIONS.PRODUCTS_CREATE)) {
  // Mostrar boton de crear
}
```

### Componentes de Control de Acceso

```typescript
// Ocultar/mostrar elementos de UI
<PermissionGate permission={PERMISSIONS.PRODUCTS_CREATE}>
  <Button>Crear Producto</Button>
</PermissionGate>

// Guardia a nivel de pagina (muestra AccessDenied si no tiene permiso)
<RequirePermission permission={PERMISSIONS.PRODUCTS_READ}>
  <ProductListPage />
</RequirePermission>
```

### Filtrado del Sidebar

Los items del sidebar tienen `requiredPermissions`:

```typescript
const navItems = [
  {
    label: "Productos",
    href: "/dashboard/inventory/products",
    requiredPermissions: [PERMISSIONS.PRODUCTS_READ],
  },
];
// Items sin permiso se ocultan automaticamente
```

---

## Routing y Middleware

### Next.js 16: proxy.ts (no middleware.ts)

Next.js 16 renombro `middleware.ts` a `proxy.ts`:

```typescript
// src/proxy.ts
export function proxy(request: NextRequest) {
  // 1. Manejo de i18n (next-intl)
  // 2. Verificacion de sesion en cookies para rutas protegidas
  // 3. Redireccion a /login si no autenticado
  // 4. Redireccion a /dashboard si ya autenticado y va a /login
  // 5. Redireccion a /change-password mientras nevada_must_change_pwd=1
}
```

Una request cuenta como autenticada si trae la cookie `nevada_access_token` **o** el marcador de sesion `nevada_session=1`. El marcador deja pasar a la pagina a un usuario cuyo access token vencio (con la sesion de refresh aun valida), donde `hydrate` o el proximo 401 renueva la sesion; sin ninguna de las dos cookies una ruta protegida redirige a `/<locale>/login?callbackUrl=<path>`. La misma regla decide la redireccion `/login` → `/dashboard`. El guard nunca lee la cookie de refresh ni valida el JWT: la autoridad es el 401 del backend que ve el proxy de la API.

### Estructura de Rutas

```
src/app/[locale]/
├── (auth)/              # Layout sin sidebar
│   └── login/page.tsx
└── (dashboard)/         # Layout con sidebar + header
    ├── layout.tsx       # DashboardShell (Sidebar + Header + Content)
    └── dashboard/
        ├── page.tsx     # Home con metricas
        └── {modulo}/
            ├── page.tsx         # Lista
            ├── new/page.tsx     # Crear
            └── [id]/
                ├── page.tsx     # Detalle
                └── edit/page.tsx # Editar
```

---

## Componentes UI

### Libreria de Componentes (`src/ui/`)

24 componentes reutilizables basados en Radix UI + Tailwind:

| Categoria      | Componentes                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| **Formulario** | Button, Input, Textarea, Label, FormField, CurrencyInput, Select, SearchableSelect, MultiSelect, Switch |
| **Datos**      | Table, TablePagination, Badge, SortableHeader                                                           |
| **Modals**     | Dialog, AlertDialog, ConfirmDeleteDialog                                                                |
| **Navegacion** | DropdownMenu, Tabs                                                                                      |
| **Feedback**   | Spinner, Skeleton                                                                                       |
| **Layout**     | Card, UserAvatar, PagePlaceholder                                                                       |

### Variantes de Badge

```typescript
// Disponibles: default, secondary, destructive, outline, success, warning, info, error
<Badge variant="success">Activo</Badge>
<Badge variant="destructive">Eliminado</Badge>
<Badge variant="warning">Pendiente</Badge>
```

### Patron cn() para clases condicionales

```typescript
import { cn } from '@/ui/lib/utils';

<div className={cn(
  'base-classes',
  isActive && 'active-classes',
  variant === 'primary' && 'primary-classes',
)} />
```

---

## Registros de Decisiones de Arquitectura

### ADR-1: PaginatedResult Local por Puerto

**Contexto**: Multiples modulos necesitan respuestas paginadas de la API, y la forma de la paginacion puede variar entre endpoints.

**Decision**: Cada archivo de puerto define su propia interfaz `PaginatedResult<T>` localmente en lugar de importar una compartida desde `@/shared/domain`.

**Justificacion**: Diferentes endpoints del backend pueden retornar metadatos de paginacion ligeramente distintos (por ejemplo, algunos incluyen `totalPages`, otros no; algunos envuelven datos en `{ success, message, data }`, otros en `{ data, pagination }`). Al mantener `PaginatedResult<T>` local en cada puerto, cada modulo puede adaptarse a su contrato de API especifico sin forzar un tipo unico para todos. Esto tambien evita acoplar modulos a un tipo compartido que requeriria cambios coordinados cuando un solo endpoint de la API evoluciona.

### ADR-2: Contenedor de Inyeccion de Dependencias Manual

**Contexto**: La aplicacion necesita desacoplar los hooks de presentacion de los adaptadores de infraestructura para testabilidad y flexibilidad.

**Decision**: Usar un contenedor IoC escrito a mano (`src/config/di/container.ts`) en lugar de un framework de DI como InversifyJS o tsyringe.

**Justificacion**: Los frameworks de DI para frontend agregan overhead en tiempo de ejecucion (reflect-metadata, decoradores) e incrementan el tamano del bundle. La cantidad de servicios inyectables en este proyecto (aproximadamente un adaptador de repositorio por modulo) es lo suficientemente pequena como para que un objeto TypeScript plano con cableado explicito sea suficiente. El contenedor manual es completamente type-safe sin decoradores, trivialmente mockeable en tests via `setContainer()`, y no tiene dependencias adicionales.

### ADR-3: proxy.ts en Lugar de middleware.ts (Next.js 16)

**Contexto**: Next.js 16 introdujo un cambio de ruptura que renombra el punto de entrada del edge middleware de `middleware.ts` / `middleware()` a `proxy.ts` / `proxy()`.

**Decision**: El proyecto usa `src/proxy.ts` exportando `export function proxy(request: NextRequest)` y no debe renombrarse a `middleware.ts`.

**Justificacion**: Este es un requisito obligatorio del framework en Next.js 16. El archivo maneja el enrutamiento i18n (via next-intl), verificaciones de autenticacion basadas en tokens en rutas protegidas, y redirecciones de login/dashboard. Renombrarlo a `middleware.ts` causaria que la funcion edge sea silenciosamente ignorada en tiempo de ejecucion, rompiendo las guardias de autenticacion y la deteccion de locale.

### ADR-4: Cookies HttpOnly para Almacenamiento de Tokens

**Contexto**: La aplicacion necesita almacenar tokens JWT de acceso y refresco de forma segura en el navegador.

**Decision**: Los tokens se almacenan en cookies HttpOnly, Secure, SameSite=Lax a traves de rutas BFF (Backend-for-Frontend) de la API (`src/app/api/auth/{login,refresh,logout}/route.ts`). El `TokenService` en localStorage solo almacena datos no sensibles (perfil de usuario, informacion de organizacion, timestamp de expiracion del token) -- nunca los tokens en si mismos. Las llamadas a la API desde el navegador pasan por el proxy BFF del mismo origen (`/api/proxy/<path>`), que agrega `Authorization: Bearer` del lado del servidor.

**Justificacion**: Las cookies HttpOnly son inaccesibles para JavaScript, lo cual elimina el vector mas comun de robo de tokens por XSS. El flag `Secure` asegura que las cookies solo se envien sobre HTTPS. `SameSite=Lax` junto con el chequeo de `Origin` del mismo origen en las requests mutantes del proxy y en las rutas BFF de auth (con login solo JSON) mitiga ataques CSRF. El patron BFF mantiene el intercambio de tokens del lado del servidor para que los tokens crudos nunca aparezcan en el codigo del lado del cliente. Este enfoque es recomendado por OWASP para SPAs que se comunican con su propio backend.
