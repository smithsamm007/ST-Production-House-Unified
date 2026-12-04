export type BackendMode = "checking" | "postgres" | "demo" | "offline";

export interface ApiCallResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
  networkError: boolean;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

let cachedCsrfToken: string | null = null;

export function setOwnerCsrfToken(token: string | null | undefined): void {
  cachedCsrfToken = typeof token === "string" && token.length > 0 ? token : null;
}

export function clearOwnerCsrfToken(): void {
  cachedCsrfToken = null;
}

export function getCachedOwnerCsrfToken(): string | null {
  return cachedCsrfToken;
}

export function isJsonResponse(res: Response): boolean {
  const contentType = res.headers.get("content-type") ?? "";
  return contentType.toLowerCase().includes("application/json");
}

export async function getOwnerCsrfToken(
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  if (cachedCsrfToken) return cachedCsrfToken;
  try {
    const res = await fetchImpl("/api/auth/me", { credentials: "same-origin" });
    if (!res.ok || !isJsonResponse(res)) return null;
    const data = (await res.json().catch(() => null)) as {
      csrfToken?: unknown;
    } | null;
    if (typeof data?.csrfToken === "string" && data.csrfToken.length > 0) {
      cachedCsrfToken = data.csrfToken;
      return cachedCsrfToken;
    }
    return null;
  } catch {
    return null;
  }
}

export async function probeBackendHealth(
  fetchImpl: typeof fetch = fetch
): Promise<{ mode: Exclude<BackendMode, "checking">; rawStorage: string | null }> {
  try {
    const res = await fetchImpl("/api/health", { credentials: "same-origin" });
    if (!res.ok || !isJsonResponse(res)) {
      return { mode: "offline", rawStorage: null };
    }
    const data = (await res.json().catch(() => null)) as {
      storage?: unknown;
      isDemoStorage?: unknown;
    } | null;
    if (!data || typeof data.storage !== "string") {
      return { mode: "offline", rawStorage: null };
    }
    if (data.storage === "postgres") {
      return { mode: "postgres", rawStorage: "postgres" };
    }
    if (data.storage === "demo" || data.isDemoStorage === true) {
      return { mode: "demo", rawStorage: data.storage };
    }
    return { mode: "offline", rawStorage: data.storage };
  } catch {
    return { mode: "offline", rawStorage: null };
  }
}

export async function ownerApiRequest<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    skipCsrf?: boolean;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<ApiCallResult<T>> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const method = (options.method ?? "GET").toUpperCase();
  const headers: Record<string, string> = {};

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (MUTATING_METHODS.has(method) && !options.skipCsrf) {
    const csrfToken = await getOwnerCsrfToken(fetchImpl);
    if (csrfToken) {
      headers["x-csrf-token"] = csrfToken;
    }
  }

  try {
    const res = await fetchImpl(path, {
      method,
      credentials: "same-origin",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    if (!isJsonResponse(res)) {
      return {
        ok: false,
        status: res.status || 0,
        data: null,
        error: "API_NON_JSON_RESPONSE",
        networkError: true,
      };
    }

    const parsed = (await res.json().catch(() => null)) as
      | (T & { error?: unknown; code?: unknown; message?: unknown })
      | null;

    if (!res.ok) {
      const errCode =
        typeof parsed?.error === "string"
          ? parsed.error
          : typeof parsed?.code === "string"
          ? parsed.code
          : `HTTP_${res.status}`;
      return {
        ok: false,
        status: res.status,
        data: parsed,
        error: errCode,
        networkError: false,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: parsed,
      error: null,
      networkError: false,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      error: "BACKEND_UNREACHABLE",
      networkError: true,
    };
  }
}

export function formatOwnerAuthError(code: string | null): string {
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "Invalid email or password.";
    case "EMAIL_AND_PASSWORD_REQUIRED":
      return "Email and password are required.";
    case "ACCOUNT_TEMPORARILY_LOCKED":
      return "Account temporarily locked after repeated failed attempts. Wait before retrying.";
    case "MFA_ASSURANCE_REQUIRED":
      return "Multi-factor verification required to access this control plane.";
    case "INVALID_TOTP_CODE":
      return "Invalid 6-digit authenticator code.";
    case "REPLAYED_TOTP_CODE_REJECTED":
      return "That TOTP code was already used. Wait for the next code.";
    case "OWNER_BOOTSTRAP_ALREADY_COMPLETED":
      return "First Owner account is already registered. Sign in with your Owner credentials.";
    case "PASSWORD_TOO_SHORT":
    case "PASSWORD_COMPLEXITY_INSUFFICIENT":
    case "PASSWORD_IS_COMMON_OR_COMPROMISED":
      return `Password rejected by policy (${code}). Use at least 12 strong characters.`;
    case "STORAGE_NOT_CONFIGURED":
      return "Control plane database storage is not configured on this server.";
    case "TOO_MANY_REQUESTS_TRY_AGAIN_LATER":
      return "Too many login attempts. Please wait a minute and retry.";
    case "BACKEND_UNREACHABLE":
    case "API_NON_JSON_RESPONSE":
      return "ST Production House API server is not reachable from this origin.";
    default:
      return code ? `Authentication failed (${code}).` : "Authentication failed.";
  }
}
