"use client";

import { Loader2, Plus, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  createUserAction,
  deleteUserAction,
  updateUserRoleAction,
} from "@/app/actions/users";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { ROLE_LABELS, type Profile, type UserRole } from "@/types/domain";
import { formatDate } from "@/lib/utils";

type CreateForm = {
  full_name: string;
  email: string;
  password: string;
  role: UserRole;
};

const emptyForm: CreateForm = {
  full_name: "",
  email: "",
  password: "",
  role: "employee",
};

export function UsersManager({
  users,
  currentUserId,
  csrfToken,
}: {
  users: Profile[];
  currentUserId: string;
  csrfToken: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CreateForm>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Profile | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const resetForm = () => {
    setForm(emptyForm);
    setFormError(null);
  };

  const handleCreate = async () => {
    setFormError(null);
    setCreating(true);
    const result = await createUserAction({ ...form, csrfToken });
    setCreating(false);
    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    toast({ title: result.message ?? "تم إنشاء الحساب", variant: "success" });
    setOpen(false);
    resetForm();
    router.refresh();
  };

  const changeRole = async (profile: Profile, role: UserRole) => {
    setPendingId(profile.id);
    const result = await updateUserRoleAction({
      id: profile.id,
      role,
      csrfToken,
    });
    setPendingId(null);
    if (!result.ok) {
      toast({ title: "تعذر التحديث", description: result.message, variant: "error" });
      return;
    }
    toast({ title: result.message ?? "تم التحديث", variant: "success" });
    router.refresh();
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    const result = await deleteUserAction(deleting.id, csrfToken);
    setDeleteLoading(false);
    if (!result.ok) {
      toast({ title: "تعذر الحذف", description: result.message, variant: "error" });
      return;
    }
    toast({ title: result.message ?? "تم الحذف", variant: "success" });
    setDeleting(null);
    router.refresh();
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <p className="text-xs text-muted">
          {users.length} مستخدم · المدير يرى السجل والتقارير ويدير الحسابات.
        </p>
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus className="size-4" />
          مستخدم جديد
        </Button>
      </div>

      <ul className="divide-y divide-line">
        {users.map((profile) => {
          const isSelf = profile.id === currentUserId;
          const isAdmin = profile.role === "admin";
          return (
            <li key={profile.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-elevated text-muted">
                {isAdmin ? <ShieldCheck className="size-4 text-brand" /> : <UserRound className="size-4" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-ink">
                  {profile.full_name}
                  {isSelf ? (
                    <span className="ms-1.5 rounded-md bg-brand-soft px-1.5 py-0.5 text-[9px] font-bold text-brand">
                      أنت
                    </span>
                  ) : null}
                </p>
                <p className="mt-0.5 text-[10px] text-muted">
                  {ROLE_LABELS[profile.role]} · انضم {formatDate(profile.created_at)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Select
                  value={profile.role}
                  disabled={isSelf || pendingId === profile.id}
                  onChange={(event) =>
                    void changeRole(profile, event.target.value as UserRole)
                  }
                  className="h-8 w-28 text-xs"
                  aria-label={`دور ${profile.full_name}`}
                >
                  <option value="employee">موظف</option>
                  <option value="admin">مدير</option>
                </Select>
                {pendingId === profile.id ? (
                  <Loader2 className="size-4 animate-spin text-brand" />
                ) : null}
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-danger hover:bg-danger-soft"
                  disabled={isSelf}
                  onClick={() => setDeleting(profile)}
                  aria-label="حذف المستخدم"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          resetForm();
        }}
        title="إنشاء مستخدم جديد"
        description="يتم إنشاء الحساب مباشرة بصلاحية الدخول، دون حاجة لتفعيل بريد."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setOpen(false);
                resetForm();
              }}
              disabled={creating}
            >
              إلغاء
            </Button>
            <Button
              onClick={handleCreate}
              disabled={
                creating ||
                !form.full_name.trim() ||
                !form.email.trim() ||
                form.password.length < 8
              }
            >
              {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              إنشاء الحساب
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="الاسم الكامل">
            <Input
              value={form.full_name}
              onChange={(event) => setForm({ ...form, full_name: event.target.value })}
              placeholder="مثال: محمد أحمد"
            />
          </Field>
          <Field label="البريد الإلكتروني">
            <Input
              type="email"
              dir="ltr"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              placeholder="user@example.com"
            />
          </Field>
          <Field label="كلمة المرور" hint="8 أحرف على الأقل">
            <Input
              type="text"
              dir="ltr"
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              placeholder="••••••••"
            />
          </Field>
          <Field label="الصلاحية">
            <Select
              value={form.role}
              onChange={(event) =>
                setForm({ ...form, role: event.target.value as UserRole })
              }
            >
              <option value="employee">موظف</option>
              <option value="admin">مدير</option>
            </Select>
          </Field>
          {formError ? (
            <p className="rounded-lg bg-danger-soft px-3 py-2 text-xs font-semibold text-danger">
              {formError}
            </p>
          ) : null}
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        title="حذف المستخدم"
        description={
          deleting
            ? `سيتم حذف حساب «${deleting.full_name}» نهائياً مع إمكانية الدخول.`
            : undefined
        }
        confirmLabel="حذف الحساب"
        loading={deleteLoading}
      />
    </>
  );
}
