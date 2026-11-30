import { djangoRequest, type ApiResult } from "./server";

export type DjangoRole = "admin" | "employee";

export type DjangoUser = {
  id: string;
  email: string;
  full_name: string;
  role: DjangoRole;
  is_active: boolean;
  is_staff?: boolean;
  is_superuser?: boolean;
  last_login?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type AdminUser = {
  id: string;
  email: string;
  full_name: string;
  role: DjangoRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type LoginPayload = {
  access: string;
  refresh: string;
  user: DjangoUser;
};

export type RefreshPayload = {
  access: string;
  refresh: string;
};

export function loginWithDjango(
  email: string,
  password: string,
): Promise<ApiResult<LoginPayload>> {
  return djangoRequest<LoginPayload>("/api/auth/login/", {
    method: "POST",
    body: { email, password },
  });
}

export function refreshWithDjango(
  refresh: string,
): Promise<ApiResult<RefreshPayload>> {
  return djangoRequest<RefreshPayload>("/api/auth/refresh/", {
    method: "POST",
    body: { refresh },
  });
}

export async function fetchMe(access: string): Promise<DjangoUser | null> {
  const result = await djangoRequest<DjangoUser>("/api/auth/me/", {
    token: access,
  });
  return result.ok ? result.data : null;
}

export async function logoutWithDjango(
  access: string,
  refresh: string,
): Promise<void> {
  await djangoRequest<{ detail: string }>("/api/auth/logout/", {
    method: "POST",
    token: access,
    body: { refresh },
  });
}

export function logoutAllWithDjango(
  access: string,
): Promise<ApiResult<{ detail: string; revoked: number }>> {
  return djangoRequest<{ detail: string; revoked: number }>(
    "/api/auth/logout-all/",
    {
      method: "POST",
      token: access,
    },
  );
}

export function listUsers(access: string): Promise<ApiResult<AdminUser[]>> {
  return djangoRequest<AdminUser[]>("/api/auth/users/", { token: access });
}

export function createUser(
  access: string,
  payload: {
    full_name: string;
    email: string;
    password: string;
    role: DjangoRole;
  },
): Promise<ApiResult<AdminUser>> {
  return djangoRequest<AdminUser>("/api/auth/users/", {
    method: "POST",
    token: access,
    body: payload,
  });
}

export function updateUser(
  access: string,
  id: string,
  payload: {
    full_name?: string;
    role?: DjangoRole;
    is_active?: boolean;
  },
): Promise<ApiResult<AdminUser>> {
  return djangoRequest<AdminUser>(`/api/auth/users/${id}/`, {
    method: "PATCH",
    token: access,
    body: payload,
  });
}

export function deleteUser(
  access: string,
  id: string,
): Promise<ApiResult<null>> {
  return djangoRequest<null>(`/api/auth/users/${id}/`, {
    method: "DELETE",
    token: access,
  });
}

export function requestPasswordReset(
  email: string,
): Promise<ApiResult<{ detail: string }>> {
  return djangoRequest<{ detail: string }>("/api/auth/password/reset/", {
    method: "POST",
    body: { email },
  });
}

export function confirmPasswordReset(payload: {
  uid: string;
  token: string;
  new_password: string;
}): Promise<ApiResult<{ detail: string }>> {
  return djangoRequest<{ detail: string }>(
    "/api/auth/password/reset/confirm/",
    {
      method: "POST",
      body: payload,
    },
  );
}
