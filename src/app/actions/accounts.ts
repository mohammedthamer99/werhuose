"use server";

import { getActionUser } from "@/lib/auth";
import {
  authEmailForUsername,
  canActorGrantPermissions,
  canAssignRole,
  canManageAccount,
  getEffectivePermissions,
  hasPermission,
  isAdminRole,
  normalizeStoredPermissions,
  ACCOUNT_EMAIL_DOMAIN,
  type PermissionKey,
} from "@/lib/permissions";
import { revalidateAccounts } from "@/lib/revalidate";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDbError } from "@/lib/utils";
import {
  createAccountSchema,
  resetAccountPasswordSchema,
  setAccountActiveSchema,
  updateAccountPermissionsSchema,
  updateAccountSchema,
} from "@/lib/validations/user";
import type { ActionResult, SessionUser } from "@/types/domain";
import type { UserRole } from "@/types/database.types";

type AdminClient = ReturnType<typeof createAdminClient>;

type TargetProfile = {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  permissions: string[];
  auth_email: string | null;
};

type ActorCheck =
  | { ok: true; actor: SessionUser }
  | { ok: false; error: string };

async function requireAccountActor(
  permission: PermissionKey,
): Promise<ActorCheck> {
  const actor = await getActionUser();
  if (!actor) return { ok: false, error: "انتهت الجلسة، أعد تسجيل الدخول" };
  if (!isAdminRole(actor.role)) {
    return { ok: false, error: "إدارة الحسابات متاحة للمديرين فقط" };
  }
  if (!hasPermission(actor, permission)) {
    return { ok: false, error: "ليس لديك صلاحية لتنفيذ هذه العملية" };
  }
  return { ok: true, actor };
}

async function loadTarget(
  admin: AdminClient,
  id: string,
): Promise<TargetProfile | null> {
  const { data, error } = await admin
    .from("profiles")
    .select("id, username, full_name, role, is_active, permissions, auth_email")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

function actorRules(actor: SessionUser) {
  return {
    id: actor.id,
    role: actor.role,
    permissions: actor.permissions,
  };
}

function targetRules(target: TargetProfile) {
  return {
    id: target.id,
    role: target.role,
    permissions: getEffectivePermissions(target.role, target.permissions),
  };
}

function isInternalAuthEmail(authEmail: string | null): boolean {
  return Boolean(authEmail && authEmail.endsWith(`@${ACCOUNT_EMAIL_DOMAIN}`));
}

async function writeAudit(
  admin: AdminClient,
  actor: SessionUser,
  action:
    | "account_create"
    | "account_edit"
    | "account_permissions"
    | "account_disable"
    | "account_enable"
    | "account_password_reset",
  target: { id: string; username: string; full_name: string; role: UserRole },
  metadata: Record<string, unknown> = {},
) {
  const { error } = await admin.from("activity_logs").insert({
    action_type: action,
    item_name: target.full_name || target.username,
    user_id: actor.id,
    metadata: {
      target_user_id: target.id,
      target_username: target.username,
      target_role: target.role,
      ...metadata,
    },
  });
  if (error) {
    console.error("account audit log error:", error);
  }
}

function friendlyAccountError(error: unknown, fallback: string): string {
  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";
  const rawMessage =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message)
      : "";
  if (
    code === "23505" ||
    rawMessage.toLowerCase().includes("already been registered") ||
    rawMessage.toLowerCase().includes("duplicate")
  ) {
    return "اسم المستخدم مستخدم مسبقاً";
  }
  return formatDbError(error, fallback);
}

export async function createAccountAction(
  values: unknown,
): Promise<ActionResult<{ id: string }>> {
  const auth = await requireAccountActor("accounts.create");
  if (!auth.ok) return { ok: false, message: auth.error };
  const { actor } = auth;

  const parsed = createAccountSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات الحساب غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }
  const input = parsed.data;

  if (!canAssignRole(actor.role, input.role)) {
    return { ok: false, message: "لا يمكنك إنشاء حساب بهذا الدور" };
  }

  const storedPermissions = normalizeStoredPermissions(
    input.role,
    input.permissions,
  );
  if (!canActorGrantPermissions(actor, storedPermissions)) {
    return {
      ok: false,
      message: "لا يمكنك منح صلاحيات تتجاوز صلاحياتك",
    };
  }

  try {
    const admin = createAdminClient();
    const { data: existingUsername } = await admin
      .from("profiles")
      .select("id")
      .eq("username", input.username)
      .maybeSingle();
    if (existingUsername) {
      return { ok: false, message: "اسم المستخدم مستخدم مسبقاً" };
    }

    const authEmail = authEmailForUsername(input.username);
    const { data: existingEmail } = await admin
      .from("profiles")
      .select("id")
      .eq("auth_email", authEmail)
      .maybeSingle();
    if (existingEmail) {
      return { ok: false, message: "اسم المستخدم مستخدم مسبقاً" };
    }

    const { data: authData, error: authError } =
      await admin.auth.admin.createUser({
        email: authEmail,
        password: input.password,
        email_confirm: true,
        user_metadata: {
          full_name: input.full_name,
          username: input.username,
        },
      });
    if (authError) throw authError;
    if (!authData.user) {
      return { ok: false, message: "لم يتم إنشاء الحساب، حاول مرة أخرى" };
    }

    const newUserId = authData.user.id;
    const now = new Date().toISOString();
    const { error: profileError } = await admin
      .from("profiles")
      .update({
        username: input.username,
        auth_email: authEmail,
        full_name: input.full_name,
        role: input.role,
        is_active: input.is_active,
        permissions: storedPermissions,
        created_by: actor.id,
        updated_by: actor.id,
        updated_at: now,
      })
      .eq("id", newUserId);

    if (profileError) {
      await admin.auth.admin.deleteUser(newUserId).catch(() => undefined);
      throw profileError;
    }

    await writeAudit(
      admin,
      actor,
      "account_create",
      {
        id: newUserId,
        username: input.username,
        full_name: input.full_name,
        role: input.role,
      },
      {
        is_active: input.is_active,
        permissions: storedPermissions,
      },
    );

    revalidateAccounts();
    return {
      ok: true,
      message: "تم إنشاء الحساب بنجاح",
      data: { id: newUserId },
    };
  } catch (error) {
    return {
      ok: false,
      message: friendlyAccountError(error, "تعذر إنشاء الحساب"),
    };
  }
}

export async function updateAccountAction(
  values: unknown,
): Promise<ActionResult> {
  const auth = await requireAccountActor("accounts.edit");
  if (!auth.ok) return { ok: false, message: auth.error };
  const { actor } = auth;

  const parsed = updateAccountSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات الحساب غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }
  const input = parsed.data;
  const isSelf = input.id === actor.id;

  try {
    const admin = createAdminClient();
    const target = await loadTarget(admin, input.id);
    if (!target) return { ok: false, message: "الحساب غير موجود" };

    if (!isSelf && !canManageAccount(actorRules(actor), targetRules(target))) {
      return { ok: false, message: "لا يمكنك تعديل هذا الحساب" };
    }

    if (input.username !== target.username) {
      const { data: existingUsername } = await admin
        .from("profiles")
        .select("id")
        .eq("username", input.username)
        .neq("id", target.id)
        .maybeSingle();
      if (existingUsername) {
        return { ok: false, message: "اسم المستخدم مستخدم مسبقاً" };
      }
    }

    const now = new Date().toISOString();
    const nextAuthEmail =
      isInternalAuthEmail(target.auth_email) && input.username !== target.username
        ? authEmailForUsername(input.username)
        : target.auth_email;

    if (nextAuthEmail && nextAuthEmail !== target.auth_email) {
      const { data: existingEmail } = await admin
        .from("profiles")
        .select("id")
        .eq("auth_email", nextAuthEmail)
        .neq("id", target.id)
        .maybeSingle();
      if (existingEmail) {
        return { ok: false, message: "اسم المستخدم مستخدم مسبقاً" };
      }

      const { error: authUpdateError } = await admin.auth.admin.updateUserById(
        target.id,
        {
          email: nextAuthEmail,
          email_confirm: true,
        },
      );
      if (authUpdateError) throw authUpdateError;
    }

    const { error: profileError } = await admin
      .from("profiles")
      .update({
        username: input.username,
        full_name: input.full_name,
        auth_email: nextAuthEmail,
        updated_by: actor.id,
        updated_at: now,
      })
      .eq("id", target.id);

    if (profileError) {
      if (nextAuthEmail !== target.auth_email && target.auth_email) {
        await admin.auth.admin
          .updateUserById(target.id, {
            email: target.auth_email,
            email_confirm: true,
          })
          .catch(() => undefined);
      }
      throw profileError;
    }

    await writeAudit(admin, actor, "account_edit", {
      id: target.id,
      username: input.username,
      full_name: input.full_name,
      role: target.role,
    }, {
      previous_username: target.username,
      previous_full_name: target.full_name,
    });

    revalidateAccounts();
    return { ok: true, message: "تم تحديث بيانات الحساب" };
  } catch (error) {
    return {
      ok: false,
      message: friendlyAccountError(error, "تعذر تحديث بيانات الحساب"),
    };
  }
}

export async function updateAccountPermissionsAction(
  values: unknown,
): Promise<ActionResult> {
  const auth = await requireAccountActor("accounts.permissions");
  if (!auth.ok) return { ok: false, message: auth.error };
  const { actor } = auth;

  const parsed = updateAccountPermissionsSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات الصلاحيات غير صحيحة",
    };
  }
  const input = parsed.data;

  if (input.id === actor.id) {
    return {
      ok: false,
      message: "لا يمكنك تعديل دورك أو صلاحياتك بنفسك",
    };
  }

  try {
    const admin = createAdminClient();
    const target = await loadTarget(admin, input.id);
    if (!target) return { ok: false, message: "الحساب غير موجود" };

    if (!canManageAccount(actorRules(actor), targetRules(target))) {
      return { ok: false, message: "لا يمكنك تعديل هذا الحساب" };
    }
    if (!canAssignRole(actor.role, input.role)) {
      return { ok: false, message: "لا يمكنك تعيين هذا الدور" };
    }

    const storedPermissions = normalizeStoredPermissions(
      input.role,
      input.permissions,
    );
    if (!canActorGrantPermissions(actor, storedPermissions)) {
      return {
        ok: false,
        message: "لا يمكنك منح صلاحيات تتجاوز صلاحياتك",
      };
    }

    const now = new Date().toISOString();
    const { error } = await admin
      .from("profiles")
      .update({
        role: input.role,
        permissions: storedPermissions,
        updated_by: actor.id,
        updated_at: now,
      })
      .eq("id", target.id);
    if (error) throw error;

    await writeAudit(
      admin,
      actor,
      "account_permissions",
      {
        id: target.id,
        username: target.username,
        full_name: target.full_name,
        role: input.role,
      },
      {
        previous_role: target.role,
        previous_permissions: getEffectivePermissions(
          target.role,
          target.permissions,
        ),
        permissions: getEffectivePermissions(input.role, storedPermissions),
      },
    );

    revalidateAccounts();
    return { ok: true, message: "تم تحديث الدور والصلاحيات" };
  } catch (error) {
    return {
      ok: false,
      message: friendlyAccountError(error, "تعذر تحديث الصلاحيات"),
    };
  }
}

export async function resetAccountPasswordAction(
  values: unknown,
): Promise<ActionResult> {
  const auth = await requireAccountActor("accounts.reset_password");
  if (!auth.ok) return { ok: false, message: auth.error };
  const { actor } = auth;

  const parsed = resetAccountPasswordSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "بيانات كلمة المرور غير صحيحة",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }
  const input = parsed.data;

  if (input.id === actor.id) {
    return { ok: false, message: "لا يمكنك إعادة تعيين كلمة مرورك من هنا" };
  }

  try {
    const admin = createAdminClient();
    const target = await loadTarget(admin, input.id);
    if (!target) return { ok: false, message: "الحساب غير موجود" };

    if (!canManageAccount(actorRules(actor), targetRules(target))) {
      return { ok: false, message: "لا يمكنك تعديل هذا الحساب" };
    }

    const { error } = await admin.auth.admin.updateUserById(target.id, {
      password: input.password,
    });
    if (error) throw error;

    await admin
      .from("profiles")
      .update({ updated_by: actor.id, updated_at: new Date().toISOString() })
      .eq("id", target.id);

    await writeAudit(admin, actor, "account_password_reset", {
      id: target.id,
      username: target.username,
      full_name: target.full_name,
      role: target.role,
    });

    revalidateAccounts();
    return { ok: true, message: "تمت إعادة تعيين كلمة المرور" };
  } catch (error) {
    return {
      ok: false,
      message: formatDbError(error, "تعذر إعادة تعيين كلمة المرور"),
    };
  }
}

export async function setAccountActiveAction(
  values: unknown,
): Promise<ActionResult> {
  const auth = await requireAccountActor("accounts.disable");
  if (!auth.ok) return { ok: false, message: auth.error };
  const { actor } = auth;

  const parsed = setAccountActiveSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, message: "بيانات الحساب غير صحيحة" };
  }
  const input = parsed.data;

  if (input.id === actor.id) {
    return { ok: false, message: "لا يمكنك تعطيل حسابك بنفسك" };
  }

  try {
    const admin = createAdminClient();
    const target = await loadTarget(admin, input.id);
    if (!target) return { ok: false, message: "الحساب غير موجود" };

    if (!canManageAccount(actorRules(actor), targetRules(target))) {
      return { ok: false, message: "لا يمكنك تعديل حالة هذا الحساب" };
    }
    if (target.is_active === input.is_active) {
      return {
        ok: true,
        message: input.is_active ? "الحساب مفعّل بالفعل" : "الحساب معطّل بالفعل",
      };
    }

    const { error: authError } = await admin.auth.admin.updateUserById(
      target.id,
      {
        ban_duration: input.is_active ? "none" : "876000h",
      },
    );
    if (authError) throw authError;

    const { error } = await admin
      .from("profiles")
      .update({
        is_active: input.is_active,
        updated_by: actor.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", target.id);
    if (error) throw error;

    await writeAudit(
      admin,
      actor,
      input.is_active ? "account_enable" : "account_disable",
      {
        id: target.id,
        username: target.username,
        full_name: target.full_name,
        role: target.role,
      },
    );

    revalidateAccounts();
    return {
      ok: true,
      message: input.is_active ? "تم تفعيل الحساب" : "تم تعطيل الحساب",
    };
  } catch (error) {
    return {
      ok: false,
      message: formatDbError(error, "تعذر تحديث حالة الحساب"),
    };
  }
}
