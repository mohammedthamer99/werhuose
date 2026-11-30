const DEFAULT_DJANGO_API_URL = "http://127.0.0.1:8000";
const REQUEST_TIMEOUT_MS = 10_000;

export type ApiFailure = {
  ok: false;
  status: number;
  message: string;
  fieldErrors?: Record<string, string[]>;
};

export type ApiSuccess<T> = {
  ok: true;
  status: number;
  data: T;
};

export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

export function getDjangoApiUrl(): string {
  const configured = process.env.DJANGO_API_URL?.trim();
  return (configured || DEFAULT_DJANGO_API_URL).replace(/\/+$/, "");
}

function normalizeFieldErrors(
  payload: unknown,
): Record<string, string[]> | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return undefined;
  }

  const fieldErrors: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (key === "detail") continue;
    if (Array.isArray(value)) {
      const messages = value.filter(
        (item): item is string => typeof item === "string",
      );
      if (messages.length > 0) fieldErrors[key] = messages;
    } else if (typeof value === "string") {
      fieldErrors[key] = [value];
    }
  }

  return Object.keys(fieldErrors).length > 0 ? fieldErrors : undefined;
}

function extractMessage(payload: unknown, status: number): string {
  if (typeof payload === "string" && payload.trim()) return payload;
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const detail = (payload as Record<string, unknown>).detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    if (Array.isArray(detail) && typeof detail[0] === "string") {
      return detail[0];
    }

    for (const value of Object.values(payload)) {
      if (Array.isArray(value) && typeof value[0] === "string") {
        return value[0];
      }
      if (typeof value === "string") return value;
    }
  }
  return `تعذر إتمام الطلب (${status}).`;
}

export async function djangoFormRequest<T>(
  path: string,
  formData: FormData,
  options: {
    token?: string | null;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {},
): Promise<ApiResult<T>> {
  const headers = new Headers({ Accept: "application/json" });
  if (options.token) headers.set("Authorization", `Bearer ${options.token}`);

  let response: Response;
  try {
    response = await fetch(`${getDjangoApiUrl()}${path}`, {
      method: "POST",
      headers,
      body: formData,
      cache: "no-store",
      signal:
        options.signal ??
        AbortSignal.timeout(options.timeoutMs ?? 30_000),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      message: "تعذر الاتصال بالخادم. تحقق من تشغيل الخادم وحاول مجدداً.",
    };
  }

  let payload: unknown = null;
  if (response.status !== 204) {
    const text = await response.text();
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }
  }

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: extractMessage(payload, response.status),
      fieldErrors: normalizeFieldErrors(payload),
    };
  }

  return {
    ok: true,
    status: response.status,
    data: payload as T,
  };
}

export async function djangoRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
    signal?: AbortSignal;
  } = {},
): Promise<ApiResult<T>> {
  const { method = "GET", body, token } = options;
  const headers = new Headers({ Accept: "application/json" });

  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${getDjangoApiUrl()}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: options.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      message: "تعذر الاتصال بالخادم. تحقق من تشغيل الخادم وحاول مجدداً.",
    };
  }

  let payload: unknown = null;
  if (response.status !== 204) {
    const text = await response.text();
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }
  }

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: extractMessage(payload, response.status),
      fieldErrors: normalizeFieldErrors(payload),
    };
  }

  return {
    ok: true,
    status: response.status,
    data: payload as T,
  };
}
