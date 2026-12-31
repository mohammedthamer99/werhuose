"use client";

import { Loader2, LockKeyhole } from "lucide-react";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { loginAction, type LoginState } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const PIN_LENGTH = 6;

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="h-11 w-full" disabled={pending}>
      {pending ? <Loader2 className="size-4 animate-spin" /> : null}
      {pending ? "جارٍ التحقق…" : "دخول"}
    </Button>
  );
}

export function LoginForm() {
  const [state, formAction] = useActionState<LoginState, FormData>(
    loginAction,
    {},
  );
  const [pin, setPin] = useState("");

  return (
    <form action={formAction} className="space-y-4">
      <div>
        <Label htmlFor="pin">رمز PIN</Label>
        <div className="relative">
          <LockKeyhole className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input
            id="pin"
            name="pin"
            type="password"
            value={pin}
            onChange={(event) => {
              setPin(event.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH));
            }}
            inputMode="numeric"
            pattern="[0-9]{6}"
            minLength={PIN_LENGTH}
            maxLength={PIN_LENGTH}
            autoComplete="one-time-code"
            autoFocus
            required
            dir="ltr"
            aria-describedby="pin-hint"
            placeholder="••••••"
            className="h-12 pr-9 pl-9 text-center text-lg tracking-[0.45em]"
          />
        </div>
        <p id="pin-hint" className="mt-1.5 text-[11px] leading-5 text-muted">
          رمز مكوّن من 6 أرقام. تُعرض المحاولات كنقاط مخفية.
        </p>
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

      <p className="text-center text-[11px] leading-5 text-muted">
        لا يوجد تسجيل ذاتي. تُدار بيانات الدخول من إعدادات الخادم.
      </p>
    </form>
  );
}
