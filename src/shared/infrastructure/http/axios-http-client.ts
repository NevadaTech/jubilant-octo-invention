import axios, {
  AxiosInstance,
  AxiosRequestConfig,
  InternalAxiosRequestConfig,
} from "axios";
import { env } from "@/config/env";
import { TokenService } from "@/modules/authentication/infrastructure/services/token.service";
import type {
  HttpClientPort,
  HttpClientConfig,
  HttpRequestConfig,
  HttpResponse,
} from "@/shared/application/ports/http-client.port";

/** Same-origin BFF proxy that attaches the access token server-side. */
const BFF_PROXY_BASE_URL = "/api/proxy";

/**
 * Axios HTTP Client Adapter
 * Requests go to the same-origin BFF proxy (`/api/proxy`), which reads the
 * HttpOnly access-token cookie and forwards to the backend with a Bearer
 * header. JavaScript never sees the token. Organization headers are still
 * injected from client-side storage.
 */
export class AxiosHttpClient implements HttpClientPort {
  private readonly instance: AxiosInstance;
  private refreshPromise: Promise<boolean> | null = null;

  constructor(config?: HttpClientConfig) {
    this.instance = axios.create({
      baseURL: config?.baseURL ?? BFF_PROXY_BASE_URL,
      timeout: config?.timeout ?? env.NEXT_PUBLIC_API_TIMEOUT,
      withCredentials: true,
      headers: {
        "Content-Type": "application/json",
        ...config?.headers,
      },
    });

    TokenService.clearLegacyAccessToken();
    this.setupInterceptors();
  }

  private setupInterceptors(): void {
    // Request interceptor — add org headers (auth is added by the BFF proxy)
    this.instance.interceptors.request.use(
      (config: InternalAxiosRequestConfig) => {
        const organizationSlug = TokenService.getOrganizationSlug();
        const organizationId = TokenService.getOrganizationId();
        const user = TokenService.getUser();

        if (organizationSlug) {
          config.headers["X-Organization-Slug"] = organizationSlug;
        }

        if (organizationId) {
          config.headers["X-Organization-ID"] = organizationId;
        }

        if (user?.id) {
          config.headers["X-User-ID"] = user.id;
        }

        // Let axios auto-detect Content-Type for FormData (multipart/form-data)
        if (
          typeof FormData !== "undefined" &&
          config.data instanceof FormData
        ) {
          delete config.headers["Content-Type"];
        }

        return config;
      },
      (error) => Promise.reject(error),
    );

    // Response interceptor — handle 401 with BFF refresh
    this.instance.interceptors.response.use(
      (response) => response,
      async (error) => {
        const originalRequest = error.config as AxiosRequestConfig & {
          _retry?: boolean;
        };

        // Skip refresh logic for auth endpoints to avoid loops
        const isAuthEndpoint = originalRequest.url?.startsWith("/auth/");

        if (
          error.response?.status === 401 &&
          !originalRequest._retry &&
          !isAuthEndpoint
        ) {
          originalRequest._retry = true;

          const refreshed = await this.performRefresh();

          if (refreshed) {
            // Retry — cookie is updated server-side, just replay the request
            return this.instance(originalRequest);
          }

          return Promise.reject(error);
        }

        return Promise.reject(error);
      },
    );
  }

  /**
   * Performs token refresh via BFF with concurrency protection.
   * Returns true if refresh succeeded, false otherwise. Only a 401/403 from
   * the BFF ends the session; a transient failure (503, offline) keeps it so
   * the user is not logged out by a backend restart or rate limit.
   */
  private async performRefresh(): Promise<boolean> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    const refresh = (async () => {
      try {
        const organizationSlug = TokenService.getOrganizationSlug();

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (organizationSlug) {
          headers["X-Organization-Slug"] = organizationSlug;
        }

        const refreshResponse = await fetch("/api/auth/refresh", {
          method: "POST",
          headers,
          credentials: "include",
        });

        if (refreshResponse.ok) {
          // The refreshed token is already in the HttpOnly cookie.
          const result = await refreshResponse.json();
          if (result.data?.accessTokenExpiresAt) {
            TokenService.setExpiresAt(result.data.accessTokenExpiresAt);
          }
          return true;
        }

        if (refreshResponse.status === 401 || refreshResponse.status === 403) {
          TokenService.clearSession();

          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("auth:session-expired"));
          }
        }

        return false;
      } catch {
        // Offline or BFF unreachable: transient, keep the session.
        return false;
      }
    })();

    this.refreshPromise = refresh;

    void refresh.then((refreshed) => {
      if (!refreshed) {
        // Never reuse a failure: the next 401 must try again.
        this.refreshPromise = null;
        return;
      }
      // Share a success briefly so a burst of 401s replays without refreshing.
      setTimeout(() => {
        if (this.refreshPromise === refresh) this.refreshPromise = null;
      }, 10_000);
    });

    return refresh;
  }

  private toHttpResponse<T>(response: {
    data: T;
    status: number;
    headers: Record<string, unknown>;
  }): HttpResponse<T> {
    return {
      data: response.data,
      status: response.status,
      headers: response.headers as Record<string, string>,
    };
  }

  async get<T>(
    url: string,
    config?: HttpRequestConfig,
  ): Promise<HttpResponse<T>> {
    const response = await this.instance.get<T>(url, config);
    return this.toHttpResponse(response);
  }

  async post<T>(
    url: string,
    data?: unknown,
    config?: HttpRequestConfig,
  ): Promise<HttpResponse<T>> {
    const response = await this.instance.post<T>(url, data, config);
    return this.toHttpResponse(response);
  }

  async put<T>(
    url: string,
    data?: unknown,
    config?: HttpRequestConfig,
  ): Promise<HttpResponse<T>> {
    const response = await this.instance.put<T>(url, data, config);
    return this.toHttpResponse(response);
  }

  async patch<T>(
    url: string,
    data?: unknown,
    config?: HttpRequestConfig,
  ): Promise<HttpResponse<T>> {
    const response = await this.instance.patch<T>(url, data, config);
    return this.toHttpResponse(response);
  }

  async delete<T>(
    url: string,
    config?: HttpRequestConfig,
  ): Promise<HttpResponse<T>> {
    const response = await this.instance.delete<T>(url, config);
    return this.toHttpResponse(response);
  }
}

// Singleton instance for easy use
export const apiClient = new AxiosHttpClient();
