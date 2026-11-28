import axios, {
  AxiosInstance,
  AxiosRequestConfig,
  InternalAxiosRequestConfig,
} from "axios";
import { env } from "@/config/env";
import { TokenService } from "@/modules/authentication/infrastructure/services/token.service";
import { refreshSession } from "@/modules/authentication/infrastructure/services/session-refresh";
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
   * Refreshes through the shared `refreshSession` (one request per tab, Web
   * Locks across tabs). Returns true when the request can be replayed: either
   * this call refreshed, or another tab already rotated the token (409). Only
   * an invalid refresh token (401/403) ends the session; transient failures
   * keep it so a backend restart or rate limit does not log the user out.
   */
  private async performRefresh(): Promise<boolean> {
    const outcome = await refreshSession();

    if (outcome === "refreshed" || outcome === "rotated") {
      return true;
    }

    if (outcome === "expired") {
      TokenService.clearSession();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("auth:session-expired"));
      }
    }

    return false;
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
