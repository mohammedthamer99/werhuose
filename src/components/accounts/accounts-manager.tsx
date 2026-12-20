"use client";

import {
  Eye,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  ShieldCheck,
  UserCheck,
  UserRound,
  UserX,
  UsersRound,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  createAccountAction,
  resetAccountPasswordAction,
  setAccountActiveAction,
  updateAccountPermissionsAction,
  updateAccountAction,
} from "@/app/actions/accounts";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  ALL_PERMISSIONS,
  PERMISSION_GROUPS,
  canAssignRole,
  canManageAccount,
  getEffectivePermissions,
  type PermissionKey,
} from "@/lib/permissions";
import { formatDate, formatDateTime } from "@/lib/utils";
import {
  ROLE_LABELS,
  type Profile,
  type SessionUser,
  type UserRole,
} from "@/types/domain";

type ModalState =
  | { type: "create" }
  | { type: "edit"; account: Profile }
  | { type: "permissions"; account: Profile }
  | { type: "password"; account: Profile }
  | { type: "details"; account: Profile }
  | null;

type CreateForm = {
  username: string;
  full_name: string;
  password: string;
  password_confirm: string;
  role: UserRole;
  is_active: boolean;
  permissions: PermissionKey[];
};

const EMPTY_CREATE_FORM: CreateForm = {
  username: "",
  full_name: "",
  password: "",
  password_confirm: "",
  role: "employee",
  is_active: true,
  permissions: [],
};

const ROLE_TONES: Record<UserRole, BadgeTone> = {
  super_admin: "purple",
  admin: "brand",
  employee: "neutral",
};

function roleOptions(actorRole: UserRole): UserRole[] {
  return (Object.keys(ROLE_LABELS) as UserRole[]).filter((role) =>
    canAssignRole(actorRole, role),
  );
}

function togglePermission(
  permissions: PermissionKey[],
  permission: PermissionKey,
): PermissionKey[] {
  return permissions.includes(permission)
    ? permissions.filter((item) => item !== permission)
    : [...permissions, permission];
}

function PermissionPicker({
  role,
  value,
  allowed,
  onChange,
}: {
  role: UserRole;
  value: PermissionKey[];
  allowed: readonly PermissionKey[];
  onChange: (permissions: PermissionKey[]) => void;
}) {
  const allowedSet = new Set(allowed);
  const isSuperAdmin = role === "super_admin";
  const effectiveValue = isSuperAdmin ? ALL_PERMISSIONS : value;

  return (
    <div className="space-y-3">
      {isSuperAdmin ? (
        <div className="rounded-xl border border-purple/25 bg-purple-soft px-3 py-2.5 text-xs font-medium leading-5 text-purple">
          حساب مدير النظام يمتلك جميع الصلاحيات تلقائياً ولا يمكن تقييدها.
        </div>
      ) : null}

      {PERMISSION_GROUPS.map((group) => {
        const allowedOperations = group.operations.filter((operation) =>
          allowedSet.has(operation.key),
        );
        const groupChecked =
          allowedOperations.length > 0 &&
          allowedOperations.every((operation) =>
            effectiveValue.includes(operation.key),
          );
        const groupDisabled = isSuperAdmin || allowedOperations.length === 0;

        return (
          <div
            key={group.key}
            className="overflow-hidden rounded-xl border border-line"
          >
            <label className="flex cursor-pointer items-start gap-2.5 border-b border-line bg-elevated/60 px-3 py-2.5">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-brand"
                checked={groupChecked}
                disabled={groupDisabled}
                onChange={() => {
                  if (groupChecked) {
                    onChange(
                      value.filter(
                        (permission) =>
                          !allowedOperations.some(
                            (operation) => operation.key === permission,
                          ),
                      ),
                    );
                  } else {
                    onChange(
                      Array.from(
                        new Set([
                          ...value,
                          ...allowedOperations.map((operation) => operation.key),
                        ]),
                      ),
                    );
                  }
                }}
              />
              <span className="min-w-0">
                <span className="block text-xs font-bold text-ink">
                  {group.label}
                </span>
                <span className="block text-[10px] leading-4 text-muted">
                  {group.description}
                </span>
              </span>
            </label>
            <div className="grid gap-2 px-3 py-3 sm:grid-cols-2">
              {group.operations.map((operation) => {
                const disabled =
                  isSuperAdmin || !allowedSet.has(operation.key);
                return (
                  <label
                    key={operation.key}
                    className={
                      disabled
                        ? "flex items-start gap-2 text-[11px] leading-5 text-muted/60"
                        : "flex items-start gap-2 text-[11px] leading-5 text-ink"
                    }
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 accent-brand"
                      checked={effectiveValue.includes(operation.key)}
                      disabled={disabled}
                      onChange={() =>
                        onChange(togglePermission(value, operation.key))
                      }
                    />
                    <span>{operation.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="rounded-xl border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs font-medium leading-5 text-danger">
      {message}
    </p>
  );
}

export function AccountsManager({
  accounts,
  actor,
  canCreate,
  canEdit,
  canPermissions,
  canDisable,
  canResetPassword,
}: {
  accounts: Profile[];
  actor: SessionUser;
  canCreate: boolean;
  canEdit: boolean;
  canPermissions: boolean;
  canDisable: boolean;
  canResetPassword: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [modal, setModal] = useState<ModalState>(null);
  const [createForm, setCreateForm] = useState<CreateForm>(EMPTY_CREATE_FORM);
  const [editForm, setEditForm] = useState({ username: "", full_name: "" });
  const [permissionsForm, setPermissionsForm] = useState<{
    role: UserRole;
    permissions: PermissionKey[];
  }>({ role: "employee", permissions: [] });
  const [passwordForm, setPasswordForm] = useState({
    password: "",
    password_confirm: "",
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<Profile | null>(null);
  const [toggling, setToggling] = useState(false);

  const availableRoles = roleOptions(actor.role);
  const actorAllowedPermissions =
    actor.role === "super_admin" ? ALL_PERMISSIONS : actor.permissions;

  const actorRules = {
    id: actor.id,
    role: actor.role,
    permissions: actor.permissions,
  };

  const canManage = (account: Profile) =>
    canManageAccount(actorRules, {
      id: account.id,
      role: account.role,
      permissions: getEffectivePermissions(
        account.role,
        account.permissions,
      ),
    });

  const closeModal = () => {
    setModal(null);
    setFormError(null);
    setSaving(false);
  };

  const openCreate = () => {
    const defaultRole = availableRoles.includes("employee")
      ? "employee"
      : availableRoles[0] ?? "employee";
    setCreateForm({ ...EMPTY_CREATE_FORM, role: defaultRole });
    setFormError(null);
    setModal({ type: "create" });
  };

  const openEdit = (account: Profile) => {
    setEditForm({
      username: account.username,
      full_name: account.full_name,
    });
    setFormError(null);
    setModal({ type: "edit", account });
  };

  const openPermissions = (account: Profile) => {
    setPermissionsForm({
      role: account.role,
      permissions: getEffectivePermissions(
        account.role,
        account.permissions,
      ),
    });
    setFormError(null);
    setModal({ type: "permissions", account });
  };

  const openPassword = (account: Profile) => {
    setPasswordForm({ password: "", password_confirm: "" });
    setFormError(null);
    setModal({ type: "password", account });
  };

  const handleCreate = async () => {
    setSaving(true);
    setFormError(null);
    const result = await createAccountAction(createForm);
    setSaving(false);
    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    toast({ title: result.message ?? "تم إنشاء الحساب", variant: "success" });
    closeModal();
    router.refresh();
  };

  const handleEdit = async () => {
    if (!modal || modal.type !== "edit") return;
    setSaving(true);
    setFormError(null);
    const result = await updateAccountAction({
      id: modal.account.id,
      ...editForm,
    });
    setSaving(false);
    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    toast({ title: result.message ?? "تم التحديث", variant: "success" });
    closeModal();
    router.refresh();
  };

  const handlePermissions = async () => {
    if (!modal || modal.type !== "permissions") return;
    setSaving(true);
    setFormError(null);
    const result = await updateAccountPermissionsAction({
      id: modal.account.id,
      role: permissionsForm.role,
      permissions:
        permissionsForm.role === "super_admin"
          ? []
          : permissionsForm.permissions,
    });
    setSaving(false);
    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    toast({ title: result.message ?? "تم التحديث", variant: "success" });
    closeModal();
    router.refresh();
  };

  const handlePassword = async () => {
    if (!modal || modal.type !== "password") return;
    if (passwordForm.password !== passwordForm.password_confirm) {
      setFormError("كلمتا المرور غير متطابقتين");
      return;
    }
    setSaving(true);
    setFormError(null);
    const result = await resetAccountPasswordAction({
      id: modal.account.id,
      ...passwordForm,
    });
    setSaving(false);
    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    toast({ title: result.message ?? "تمت إعادة تعيين كلمة المرور", variant: "success" });
    closeModal();
    router.refresh();
  };

  const handleToggleActive = async () => {
    if (!toggleTarget) return;
    setToggling(true);
    const result = await setAccountActiveAction({
      id: toggleTarget.id,
      is_active: !toggleTarget.is_active,
    });
    setToggling(false);
    if (!result.ok) {
      toast({
        title: "تعذر تحديث حالة الحساب",
        description: result.message,
        variant: "error",
      });
      return;
    }
    toast({ title: result.message ?? "تم التحديث", variant: "success" });
    setToggleTarget(null);
    router.refresh();
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
        <p className="text-xs text-muted">
          {accounts.length} حساب · تُطبَّق الصلاحيات على الصفحات والعمليات
          وقاعدة البيانات.
        </p>
        {canCreate ? (
          <Button size="sm" onClick={openCreate}>
            <Plus className="size-4" />
            حساب جديد
          </Button>
        ) : null}
      </div>

      <ul className="divide-y divide-line">
        {accounts.map((account) => {
          const isSelf = account.id === actor.id;
          const manageable = canManage(account);
          const targetEffective = getEffectivePermissions(
            account.role,
            account.permissions,
          );
          const canEditTarget = canEdit && (isSelf || manageable);
          const canPermissionsTarget =
            canPermissions && !isSelf && manageable;
          const canDisableTarget = canDisable && !isSelf && manageable;
          const canResetTarget =
            canResetPassword && !isSelf && manageable;
          const isProtected = !isSelf && !manageable;

          return (
            <li
              key={account.id}
              className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-5"
            >
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-elevated text-muted">
                {account.role === "super_admin" ? (
                  <ShieldCheck className="size-5 text-purple" />
                ) : account.role === "admin" ? (
                  <ShieldCheck className="size-5 text-brand" />
                ) : (
                  <UserRound className="size-5" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate text-sm font-bold text-ink">
                    {account.full_name}
                  </p>
                  {isSelf ? (
                    <Badge tone="brand">أنت</Badge>
                  ) : null}
                  {isProtected ? (
                    <Badge tone="warn">محمي</Badge>
                  ) : null}
                  {!account.is_active ? (
                    <Badge tone="danger">معطّل</Badge>
                  ) : null}
                </div>
                <p className="mt-0.5 text-[11px] text-muted" dir="ltr">
                  @{account.username}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted">
                  <Badge tone={ROLE_TONES[account.role]}>
                    {ROLE_LABELS[account.role]}
                  </Badge>
                  <span>
                    {account.permissions.length > 0 ||
                    account.role === "super_admin"
                      ? `${targetEffective.length} صلاحية`
                      : "بدون صلاحيات"}
                  </span>
                  <span>·</span>
                  <span>
                    آخر دخول:{" "}
                    {account.last_login_at
                      ? formatDateTime(account.last_login_at)
                      : "لم يسجل بعد"}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  onClick={() => setModal({ type: "details", account })}
                  aria-label="عرض تفاصيل الحساب"
                  title="عرض التفاصيل"
                >
                  <Eye className="size-3.5" />
                </Button>
                {canEditTarget ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    onClick={() => openEdit(account)}
                    aria-label="تعديل بيانات الحساب"
                    title="تعديل البيانات"
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                ) : null}
                {canPermissionsTarget ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    onClick={() => openPermissions(account)}
                    aria-label="إدارة صلاحيات الحساب"
                    title="إدارة الصلاحيات"
                  >
                    <ShieldCheck className="size-3.5" />
                  </Button>
                ) : null}
                {canResetTarget ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    onClick={() => openPassword(account)}
                    aria-label="إعادة تعيين كلمة المرور"
                    title="إعادة تعيين كلمة المرور"
                  >
                    <KeyRound className="size-3.5" />
                  </Button>
                ) : null}
                {canDisableTarget ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className={
                      account.is_active
                        ? "size-8 text-danger hover:bg-danger-soft"
                        : "size-8 text-success hover:bg-success-soft"
                    }
                    onClick={() => setToggleTarget(account)}
                    aria-label={
                      account.is_active ? "تعطيل الحساب" : "تفعيل الحساب"
                    }
                    title={account.is_active ? "تعطيل الحساب" : "تفعيل الحساب"}
                  >
                    {account.is_active ? (
                      <UserX className="size-3.5" />
                    ) : (
                      <UserCheck className="size-3.5" />
                    )}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <Dialog
        open={modal?.type === "create"}
        onClose={closeModal}
        title="إنشاء حساب جديد"
        description="حدّد اسم الدخول والصلاحيات. يتم إنشاء الحساب جاهزاً للدخول فوراً."
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={closeModal} disabled={saving}>
              إلغاء
            </Button>
            <Button onClick={handleCreate} disabled={saving}>
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Plus className="size-4" />
              )}
              إنشاء الحساب
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="اسم المستخدم" hint="أحرف إنجليزية صغيرة وأرقام و . _ -">
              <Input
                dir="ltr"
                value={createForm.username}
                onChange={(event) =>
                  setCreateForm({
                    ...createForm,
                    username: event.target.value.toLowerCase(),
                  })
                }
                placeholder="employee1"
                autoComplete="off"
                className="text-left"
              />
            </Field>
            <Field label="الاسم الكامل">
              <Input
                value={createForm.full_name}
                onChange={(event) =>
                  setCreateForm({
                    ...createForm,
                    full_name: event.target.value,
                  })
                }
                placeholder="مثال: محمد أحمد"
              />
            </Field>
            <Field label="كلمة المرور" hint="8 أحرف على الأقل">
              <Input
                type="password"
                dir="ltr"
                value={createForm.password}
                onChange={(event) =>
                  setCreateForm({
                    ...createForm,
                    password: event.target.value,
                  })
                }
                placeholder="••••••••"
                autoComplete="new-password"
                className="text-left"
              />
            </Field>
            <Field label="تأكيد كلمة المرور">
              <Input
                type="password"
                dir="ltr"
                value={createForm.password_confirm}
                onChange={(event) =>
                  setCreateForm({
                    ...createForm,
                    password_confirm: event.target.value,
                  })
                }
                placeholder="••••••••"
                autoComplete="new-password"
                className="text-left"
              />
            </Field>
            <Field label="الدور">
              <Select
                value={createForm.role}
                onChange={(event) => {
                  const role = event.target.value as UserRole;
                  setCreateForm({
                    ...createForm,
                    role,
                    permissions:
                      role === "super_admin" ? [] : createForm.permissions,
                  });
                }}
              >
                {availableRoles.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="حالة الحساب">
              <Select
                value={createForm.is_active ? "active" : "inactive"}
                onChange={(event) =>
                  setCreateForm({
                    ...createForm,
                    is_active: event.target.value === "active",
                  })
                }
              >
                <option value="active">مفعّل</option>
                <option value="inactive">معطّل</option>
              </Select>
            </Field>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold text-ink">الصلاحيات</p>
            <PermissionPicker
              role={createForm.role}
              value={createForm.permissions}
              allowed={actorAllowedPermissions}
              onChange={(permissions) =>
                setCreateForm({ ...createForm, permissions })
              }
            />
          </div>

          <FormError message={formError} />
        </div>
      </Dialog>

      <Dialog
        open={modal?.type === "edit"}
        onClose={closeModal}
        title="تعديل بيانات الحساب"
        description="يمكن تغيير اسم الدخول والاسم الكامل. الصلاحيات تُعدَّل من إدارة الصلاحيات."
        footer={
          <>
            <Button variant="outline" onClick={closeModal} disabled={saving}>
              إلغاء
            </Button>
            <Button onClick={handleEdit} disabled={saving}>
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Pencil className="size-4" />
              )}
              حفظ التغييرات
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="اسم المستخدم" hint="أحرف إنجليزية صغيرة وأرقام و . _ -">
            <Input
              dir="ltr"
              value={editForm.username}
              onChange={(event) =>
                setEditForm({
                  ...editForm,
                  username: event.target.value.toLowerCase(),
                })
              }
              className="text-left"
            />
          </Field>
          <Field label="الاسم الكامل">
            <Input
              value={editForm.full_name}
              onChange={(event) =>
                setEditForm({ ...editForm, full_name: event.target.value })
              }
            />
          </Field>
          <FormError message={formError} />
        </div>
      </Dialog>

      <Dialog
        open={modal?.type === "permissions"}
        onClose={closeModal}
        title="إدارة الدور والصلاحيات"
        description="اختر الدور والعمليات المسموحة. لا يمكن منح صلاحيات تتجاوز صلاحيات حسابك."
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={closeModal} disabled={saving}>
              إلغاء
            </Button>
            <Button onClick={handlePermissions} disabled={saving}>
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ShieldCheck className="size-4" />
              )}
              حفظ الصلاحيات
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="الدور">
            <Select
              value={permissionsForm.role}
              onChange={(event) => {
                const role = event.target.value as UserRole;
                setPermissionsForm({
                  ...permissionsForm,
                  role,
                  permissions:
                    role === "super_admin"
                      ? []
                      : permissionsForm.permissions,
                });
              }}
            >
              {availableRoles.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </Select>
          </Field>
          <PermissionPicker
            role={permissionsForm.role}
            value={permissionsForm.permissions}
            allowed={actorAllowedPermissions}
            onChange={(permissions) =>
              setPermissionsForm({ ...permissionsForm, permissions })
            }
          />
          <FormError message={formError} />
        </div>
      </Dialog>

      <Dialog
        open={modal?.type === "password"}
        onClose={closeModal}
        title="إعادة تعيين كلمة المرور"
        description={
          modal?.type === "password"
            ? `تعيين كلمة مرور جديدة للحساب «${modal.account.full_name}».`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" onClick={closeModal} disabled={saving}>
              إلغاء
            </Button>
            <Button onClick={handlePassword} disabled={saving}>
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <KeyRound className="size-4" />
              )}
              تعيين كلمة المرور
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="كلمة المرور الجديدة" hint="8 أحرف على الأقل">
            <Input
              type="password"
              dir="ltr"
              value={passwordForm.password}
              onChange={(event) =>
                setPasswordForm({
                  ...passwordForm,
                  password: event.target.value,
                })
              }
              autoComplete="new-password"
              className="text-left"
            />
          </Field>
          <Field label="تأكيد كلمة المرور">
            <Input
              type="password"
              dir="ltr"
              value={passwordForm.password_confirm}
              onChange={(event) =>
                setPasswordForm({
                  ...passwordForm,
                  password_confirm: event.target.value,
                })
              }
              autoComplete="new-password"
              className="text-left"
            />
          </Field>
          <FormError message={formError} />
        </div>
      </Dialog>

      <Dialog
        open={modal?.type === "details"}
        onClose={closeModal}
        title="تفاصيل الحساب"
        size="lg"
        footer={
          <Button variant="outline" onClick={closeModal}>
            إغلاق
          </Button>
        }
      >
        {modal?.type === "details" ? (
          <AccountDetails account={modal.account} actor={actor} />
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => {
          if (!toggling) setToggleTarget(null);
        }}
        onConfirm={handleToggleActive}
        title={toggleTarget?.is_active ? "تعطيل الحساب" : "تفعيل الحساب"}
        description={
          toggleTarget
            ? toggleTarget.is_active
              ? `سيمنع الحساب «${toggleTarget.full_name}» من تسجيل الدخول فوراً، مع الاحتفاظ بجميع بياناته.`
              : `سيعود الحساب «${toggleTarget.full_name}» قادراً على تسجيل الدخول حسب صلاحياته الحالية.`
            : undefined
        }
        confirmLabel={toggleTarget?.is_active ? "تعطيل الحساب" : "تفعيل الحساب"}
        destructive={Boolean(toggleTarget?.is_active)}
        loading={toggling}
      />
    </>
  );
}

function AccountDetails({
  account,
  actor,
}: {
  account: Profile;
  actor: SessionUser;
}) {
  const permissions = getEffectivePermissions(
    account.role,
    account.permissions,
  );
  const isSelf = account.id === actor.id;
  const manageable = canManageAccount(
    {
      id: actor.id,
      role: actor.role,
      permissions: actor.permissions,
    },
    {
      id: account.id,
      role: account.role,
      permissions,
    },
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-elevated/60 p-4">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-card text-brand shadow-xs">
          <UsersRound className="size-6" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-bold text-ink">
              {account.full_name}
            </p>
            <Badge tone={ROLE_TONES[account.role]}>
              {ROLE_LABELS[account.role]}
            </Badge>
            <Badge tone={account.is_active ? "success" : "danger"}>
              {account.is_active ? "مفعّل" : "معطّل"}
            </Badge>
            {isSelf ? <Badge tone="brand">أنت</Badge> : null}
            {!isSelf && !manageable ? (
              <Badge tone="warn">محمي</Badge>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-muted" dir="ltr">
            @{account.username}
          </p>
        </div>
      </div>

      <dl className="grid gap-2 text-xs sm:grid-cols-2">
        <div className="rounded-xl border border-line p-3">
          <dt className="text-muted">تاريخ الإنشاء</dt>
          <dd className="mt-1 font-semibold text-ink">
            {formatDate(account.created_at)}
          </dd>
        </div>
        <div className="rounded-xl border border-line p-3">
          <dt className="text-muted">آخر دخول</dt>
          <dd className="mt-1 font-semibold text-ink">
            {account.last_login_at
              ? formatDateTime(account.last_login_at)
              : "لم يسجل الدخول بعد"}
          </dd>
        </div>
        <div className="rounded-xl border border-line p-3">
          <dt className="text-muted">آخر تحديث</dt>
          <dd className="mt-1 font-semibold text-ink">
            {formatDateTime(account.updated_at)}
          </dd>
        </div>
        <div className="rounded-xl border border-line p-3">
          <dt className="text-muted">عدد الصلاحيات الفعلية</dt>
          <dd className="mt-1 font-semibold text-ink">
            {permissions.length} صلاحية
          </dd>
        </div>
      </dl>

      <div>
        <p className="mb-2 text-xs font-bold text-ink">الصلاحيات الفعلية</p>
        <div className="space-y-2">
          {PERMISSION_GROUPS.map((group) => {
            const granted = group.operations.filter((operation) =>
              permissions.includes(operation.key),
            );
            return (
              <div
                key={group.key}
                className="rounded-xl border border-line px-3 py-2.5"
              >
                <p className="text-[11px] font-bold text-ink">{group.label}</p>
                {granted.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {granted.map((operation) => (
                      <Badge key={operation.key} tone="neutral">
                        {operation.label}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-[10px] text-muted">لا توجد صلاحيات</p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
