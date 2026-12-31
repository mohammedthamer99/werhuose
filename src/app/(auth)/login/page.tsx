import { ClipboardCheck, LockKeyhole, ShieldCheck, Warehouse } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { LoginForm } from "@/components/layout/login-form";
import { getSessionUser } from "@/lib/auth";
import { isAdminAuthConfigured } from "@/lib/auth/config";
import { landingPathFor } from "@/lib/permissions";
import { APP_NAME } from "@/lib/constants";

export const metadata: Metadata = { title: "تسجيل الدخول" };

export default async function LoginPage() {
  await connection();
  const user = await getSessionUser();
  if (user) redirect(landingPathFor(user));

  const configured = isAdminAuthConfigured();

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-page px-4 py-10">
      <div className="pointer-events-none absolute -top-28 right-1/4 size-96 rounded-full bg-brand/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 left-1/4 size-96 rounded-full bg-purple/10 blur-3xl" />

      <div className="relative grid w-full max-w-4xl overflow-hidden rounded-3xl border border-line bg-card shadow-xl lg:grid-cols-[1fr_1.05fr]">
        <section className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-brand to-[#1a4fb8] p-8 text-white lg:flex">
          <div className="absolute -left-16 -top-16 size-56 rounded-full bg-white/10 blur-2xl" />
          <div className="absolute -bottom-20 -right-10 size-64 rounded-full bg-white/10 blur-2xl" />

          <div className="relative">
            <div className="flex items-center gap-3">
              <div className="flex size-11 items-center justify-center rounded-2xl bg-white/15 backdrop-blur">
                <Warehouse className="size-6" />
              </div>
              <div className="leading-tight">
                <p className="text-base font-extrabold">{APP_NAME}</p>
                <p className="text-[11px] text-white/75">إدارة المستودع</p>
              </div>
            </div>

            <h1 className="mt-10 text-3xl font-extrabold leading-tight">
              دخول آمن إلى
              <br />
              مساحة عمل المستودع
            </h1>
            <p className="mt-3 max-w-xs text-sm leading-7 text-white/80">
              هذه المساحة مخصصة لمالك المستودع فقط، ويتم الدخول إليها برمز PIN
              سري مكوّن من 6 أرقام.
            </p>
          </div>

          <ul className="relative mt-10 space-y-3 text-xs font-medium text-white/90">
            <li className="flex items-center gap-2.5">
              <span className="flex size-7 items-center justify-center rounded-lg bg-white/15">
                <ShieldCheck className="size-4" />
              </span>
              رمز PIN سري ومخزن بصيغة مشفرة على الخادم
            </li>
            <li className="flex items-center gap-2.5">
              <span className="flex size-7 items-center justify-center rounded-lg bg-white/15">
                <ClipboardCheck className="size-4" />
              </span>
              جلسة دخول محمية لمدة 12 ساعة
            </li>
            <li className="flex items-center gap-2.5">
              <span className="flex size-7 items-center justify-center rounded-lg bg-white/15">
                <LockKeyhole className="size-4" />
              </span>
              حماية ضد المحاولات المتكررة
            </li>
          </ul>
        </section>

        <section className="flex flex-col justify-center p-6 sm:p-10">
          <div className="mb-7 flex items-center gap-3 lg:hidden">
            <div className="flex size-10 items-center justify-center rounded-xl bg-brand text-white">
              <Warehouse className="size-5" />
            </div>
            <div className="leading-tight">
              <p className="text-sm font-extrabold text-ink">{APP_NAME}</p>
              <p className="text-[10px] text-muted">إدارة المستودع</p>
            </div>
          </div>

          <div className="mb-6">
            <h2 className="text-xl font-extrabold text-ink">تسجيل الدخول</h2>
            <p className="mt-1 text-xs leading-6 text-muted">
              أدخل رمز PIN المكوّن من 6 أرقام للدخول إلى لوحة التحكم.
            </p>
          </div>

          {!configured ? (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-warn/25 bg-warn-soft px-3 py-2.5 text-xs font-medium leading-5 text-warn"
            >
              لم يتم إعداد بيانات الدخول بعد. تأكد من وجود
              <span className="mx-1 font-mono" dir="ltr">
                ADMIN_PIN_HASH
              </span>
              و
              <span className="mx-1 font-mono" dir="ltr">
                AUTH_IP_HASH_SECRET
              </span>
              وبيانات اتصال Supabase على الخادم، ثم أعد تشغيل الخدمة.
            </div>
          ) : null}

          <LoginForm />
        </section>
      </div>
    </main>
  );
}
