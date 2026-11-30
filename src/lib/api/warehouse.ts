import { getAccessToken } from "@/lib/auth";
import {
  djangoFormRequest,
  djangoRequest,
  getDjangoApiUrl,
  type ApiResult,
} from "./server";

export type DownloadedFile = {
  base64: string;
  filename: string;
  contentType: string;
};

export async function warehouseRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
  } = {},
): Promise<ApiResult<T>> {
  const token = await getAccessToken();
  return djangoRequest<T>(path, { ...options, token });
}

export async function warehouseUpload<T>(
  path: string,
  formData: FormData,
): Promise<ApiResult<T>> {
  const token = await getAccessToken();
  return djangoFormRequest<T>(path, formData, { token });
}

export async function warehouseData<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
  } = {},
): Promise<T> {
  const result = await warehouseRequest<T>(path, options);
  if (!result.ok) throw new Error(result.message);
  return result.data;
}

export async function warehouseFile(path: string): Promise<DownloadedFile> {
  const token = await getAccessToken();
  const headers = new Headers({ Accept: "application/octet-stream" });
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${getDjangoApiUrl()}${path}`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new Error(
      "تعذر الاتصال بالخادم. تحقق من تشغيل الخادم وحاول مجدداً.",
    );
  }

  if (!response.ok) {
    const text = await response.text();
    let message = `تعذر إتمام الطلب (${response.status}).`;
    if (text) {
      try {
        const payload = JSON.parse(text) as { detail?: unknown };
        if (
          typeof payload.detail === "string" &&
          payload.detail.trim()
        ) {
          message = payload.detail;
        }
      } catch {
        message = text.slice(0, 200);
      }
    }
    throw new Error(message);
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(index, index + chunkSize),
    );
  }

  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);

  return {
    base64: btoa(binary),
    filename: match?.[1] ?? "inventory.xlsx",
    contentType:
      response.headers.get("Content-Type") ?? "application/octet-stream",
  };
}

export function buildQuery(
  params: Record<string, string | number | undefined | null>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}
