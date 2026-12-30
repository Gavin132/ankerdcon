import axios from "axios";
import { env } from "../../config/env";
import { useAuthStore } from "../../store/auth.store";
import { toastReadOnly } from "../../store/toast.store";
import { isViewerMode, READ_ONLY_MESSAGE, viewerMayRequest } from "../viewerMode";
import { useUploadProgressStore } from "../../store/uploadProgress.store";

// ── Typed error class ──────────────────────────────────────────────

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }
  get isForbidden(): boolean {
    return this.status === 403;
  }
  get isNotFound(): boolean {
    return this.status === 404;
  }
  get isConflict(): boolean {
    return this.status === 409;
  }
}

// ── HTTP client ────────────────────────────────────────────────────

/**
 * How long any request may take before it is given up on. axios has no limit
 * of its own, so on a bad connection — or when the server is stuck — a button
 * would sit on its spinner indefinitely. Cloudflare in front of the server
 * gives up after 100 s anyway (a 524), so waiting longer than this never helps.
 */
export const REQUEST_TIMEOUT_MS = 30_000;
/**
 * A read gives up sooner: when the server is off or the home network is down, the person is waiting on a spinner
 * for the whole timeout (and a retry after it). Fifteen seconds is long even for a slow phone connection, and
 * the call can simply be tried again; a change (POST, PUT) keeps the longer limit.
 */
export const GET_TIMEOUT_MS = 15_000;
/** Uploads carry a photo over what may be a poor connection, so they get longer. */
export const UPLOAD_TIMEOUT_MS = 60_000;
/** A video from a phone can be tens of MB; Cloudflare itself allows a request 100 s. */
export const VIDEO_UPLOAD_TIMEOUT_MS = 100_000;

/** The backend's "this account may not use the app" 403 (not on the whitelist, deactivated),
 * as opposed to a 403 about one action. See `_no_access` in backend/app/dependencies.py. */
function isAccessDenied(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 403 && error.response.headers?.["x-access"] === "denied";
}

export const apiClient = axios.create({
  baseURL: env.API_BASE_URL,
  timeout: REQUEST_TIMEOUT_MS,
});

apiClient.interceptors.request.use((config) => {
  // A read-only member's change is not even sent: the backend would refuse it anyway, and this way
  // they are told why, once, instead of getting each screen's own idea of what went wrong.
  if (isViewerMode() && !viewerMayRequest(config.method ?? "get", config.url ?? "")) {
    toastReadOnly(READ_ONLY_MESSAGE);
    return Promise.reject(new ApiError(403, READ_ONLY_MESSAGE));
  }
  const token = useAuthStore.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  // Only the default is shortened: a call that set its own limit (an upload, a zip with none) keeps it.
  if ((config.method ?? "get").toLowerCase() === "get" && config.timeout === REQUEST_TIMEOUT_MS) {
    config.timeout = GET_TIMEOUT_MS;
  }
  // A request that carries a file reports how far it is, for the bar at the top of the app (UploadProgress), besides
  // whatever the caller does with it itself.
  if (typeof FormData !== "undefined" && config.data instanceof FormData) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    (config as { uploadId?: string }).uploadId = id;
    const own = config.onUploadProgress;
    config.onUploadProgress = (event) => {
      own?.(event);
      if (event.total) useUploadProgressStore.getState().update(id, event.loaded, event.total);
    };
  }
  return config;
});

// However an upload ends, its bar goes: answered, refused or given up on. Registered before the refresh logic below, so a
// request that is sent again after a token refresh starts a bar of its own.
function finishUpload(config: unknown) {
  const id = (config as { uploadId?: string } | undefined)?.uploadId;
  if (id) useUploadProgressStore.getState().finish(id);
}
apiClient.interceptors.response.use(
  (response) => {
    finishUpload(response.config);
    return response;
  },
  (error) => {
    finishUpload(error?.config);
    return Promise.reject(error);
  },
);

/**
 * Why the server refused, in its own words (Dutch), or "" when it gave no reason meant for people: no answer at all, a
 * gateway's page, or the list of fields of a malformed request. Every screen then says what did not work (`errorText`).
 */
async function serverReason(data: unknown): Promise<string> {
  let body = data;
  // A download that is refused still arrives as a file.
  if (typeof Blob !== "undefined" && body instanceof Blob) {
    try {
      body = JSON.parse(await body.text());
    } catch {
      return "";
    }
  }
  const { detail, message } = (body ?? {}) as { detail?: unknown; message?: unknown };
  return typeof detail === "string" ? detail : typeof message === "string" ? message : "";
}

// ── Token Refresh Variables ────────────────────────────────────────

let isRefreshing = false;
let failedQueue: { resolve: (token: string | null) => void; reject: (error: unknown) => void }[] = [];

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// ── Response Interceptor ───────────────────────────────────────────

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // 1. Intercept 401 Unauthorized for silent token refresh
    if (axios.isAxiosError(error) && error.response?.status === 401 && !originalRequest._retry) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return apiClient(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const outcome = await useAuthStore.getState().refreshAccessToken();

        if ("token" in outcome) {
          originalRequest.headers.Authorization = `Bearer ${outcome.token}`;
          processQueue(null, outcome.token);
          return apiClient(originalRequest);
        }
        // `dead` already signed the user out inside the store. `retry` means we
        // simply couldn't reach the auth server — the session stands, so this
        // one request fails and the next attempt (a refetch, or the user
        // pulling the screen again) picks up where it left off. Signing out
        // here is what used to boot people off the app on bad reception.
        processQueue(new Error("retry" in outcome ? "Kon niet vernieuwen" : "Session expired"), null);
      } catch (refreshError) {
        processQueue(refreshError, null);
      } finally {
        isRefreshing = false;
      }
    }

    // 2. On an access-denied 403, retry once after a short delay before treating as forbidden.
    //    Guards against transient backend/DB blips that briefly fail the allowlist check.
    //    Only the backend's "this account may not use the app" 403 counts (marked with
    //    X-Access: denied); a 403 that says "not your meal" or "admins only" is an
    //    ordinary error and must not sign anyone out.
    if (
      axios.isAxiosError(error) &&
      isAccessDenied(error) &&
      !originalRequest._retry403 &&
      useAuthStore.getState().isAuthenticated
    ) {
      originalRequest._retry403 = true;
      await new Promise<void>((resolve) => setTimeout(resolve, 500));
      try {
        return await apiClient(originalRequest);
      } catch {
        // falls through to standard error handling below
      }
    }

    // 3. Your standard API Error formatting and 403 handling
    if (axios.isAxiosError(error)) {
      const status = error.response?.status ?? 0;
      const message = await serverReason(error.response?.data);

      if (isAccessDenied(error) && useAuthStore.getState().isAuthenticated) {
        useAuthStore.getState().setForbidden();
      }

      return Promise.reject(new ApiError(status, message));
    }

    return Promise.reject(error);
  }
);