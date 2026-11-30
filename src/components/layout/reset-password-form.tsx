"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import {
  confirmPasswordResetAction,
  requestPasswordResetAction,
  type PasswordResetState,
} from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="h-11 w-full" disabled={pending}>
      {pending ? <Loader2 className="size-4 animate-spin" /> : null}
      {pending ? "جارٍ التنفيذ…" : label}
    </Button>
  );
}

function Feedback({ state }: { state: PasswordResetState }) {
  if (state.error) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs font-medium leading-5 text-danger"
      >
        {state.error}
      </div>
    );
  }
  if (state.success) {
    return (
      <div
        role="status"
        className="rounded-xl border border-success/25 bg-success-soft px-3 py-2.5 text-xs font-medium leading-5 text-success"
      >
        {state.success}
      </div>
    );
  }
  return null;
}

export function ResetPasswordForm({
  uid,
  token,
}: {
  uid?: string;
  token?: string;
}) {
  const isConfirm = Boolean(uid && token);
  const [requestState, requestAction] = useActionState<
    PasswordResetState,
    FormData
  >(requestPasswordResetAction, {});
  const [confirmState, confirmAction] = useActionState<
    PasswordResetState,
    FormData
  >(confirmPasswordResetAction, {});

  if (isConfirm) {
    return (
      <form action={confirmAction} className="space-y-4">
        <input type="hidden" name="uid" value={uid} />
        <input type="hidden" name="token" value={token} />

        <div>
          <Label htmlFor="new_password">كلمة المرور الجديدة</Label>
          <Input
            id="new_password"
            name="new_password"
            type="password"
            autoComplete="new-password"
            dir="ltr"
            className="text-left"
            required
          />
        </div>

        <div>
          <Label htmlFor="confirm_password">تأكيد كلمة المرور</Label>
          <Input
            id="confirm_password"
            name="confirm_password"
            type="password"
            autoComplete="new-password"
            dir="ltr"
            className="text-left"
            required
          />
        </div>

        <Feedback state={confirmState} />
        <SubmitButton label="تعيين كلمة المرور" />

        <p className="text-center text-[11px] text-muted">
          <Link href="/login" className="font-semibold text-brand hover:underline">
            العودة لتسجيل الدخول
          </Link>
        </p>
      </form>
    );
  }

  return (
    <form action={requestAction} className="space-y-4">
      <div>
        <Label htmlFor="email">البريد الإلكتروني</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="name@company.com"
          defaultValue={requestState.email}
          dir="ltr"
          className="text-left"
          required
        />
      </div>

      <Feedback state={requestState} />
      <SubmitButton label="إرسال رابط إعادة التعيين" />

      <p className="text-center text-[11px] text-muted">
        <Link href="/login" className="font-semibold text-brand hover:underline">
          العودة لتسجيل الدخول
        </Link>
      </p>
    </form>
  );
}
