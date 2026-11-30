"use client";

import { Eye, EyeOff, Loader2, LockKeyhole, Mail } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { loginAction, type LoginState } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="h-11 w-full" disabled={pending}>
      {pending ? <Loader2 className="size-4 animate-spin" /> : null}
      {pending ? "جارٍ تسجيل الدخول…" : "تسجيل الدخول"}
    </Button>
  );
}

export function LoginForm({
  next,
  resetSucceeded = false,
}: {
  next?: string;
  resetSucceeded?: boolean;
}) {
  const [state, formAction] = useActionState<LoginState, FormData>(
    loginAction,
    {},
  );
  const [showPassword, setShowPassword] = useState(false);

  return (
    <form action={formAction} className="space-y-4">
      {next ? <input type="hidden" name="next" value={next} /> : null}

      {resetSucceeded ? (
        <div
          role="status"
          className="rounded-xl border border-success/25 bg-success-soft px-3 py-2.5 text-xs font-medium leading-5 text-success"
        >
          تم تعيين كلمة المرور بنجاح. سجّل الدخول بكلمة المرور الجديدة.
        </div>
      ) : null}

      <div>
        <Label htmlFor="email">البريد الإلكتروني</Label>
        <div className="relative">
          <Mail className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="name@company.com"
            defaultValue={state.email}
            required
            dir="ltr"
            className="pr-9 text-left"
          />
        </div>
      </div>

      <div>
        <Label htmlFor="password">كلمة المرور</Label>
        <div className="relative">
          <LockKeyhole className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="••••••••"
            required
            dir="ltr"
            className="pl-10 pr-9 text-left"
          />
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            className="absolute left-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition hover:bg-elevated hover:text-ink"
            aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
          >
            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      </div>

      {state.error ? (
        <div
          role="alert"
          className="rounded-xl border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs font-medium leading-5 text-danger"
        >
          {state.error}
        </div>
      ) : null}

      <SubmitButton />

      <div className="text-center">
        <Link
          href="/reset-password"
          className="text-[11px] font-semibold text-brand hover:underline"
        >
          نسيت كلمة المرور؟
        </Link>
      </div>

      <p className="text-center text-[11px] leading-5 text-muted">
        لا يوجد تسجيل ذاتي. يتم إنشاء الحسابات من قِبل مدير النظام فقط.
      </p>
    </form>
  );
}
