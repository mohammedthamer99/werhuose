import type { Metadata } from "next";
import { Logo } from "@/components/layout/logo";
import { ResetPasswordForm } from "@/components/layout/reset-password-form";

export const metadata: Metadata = {
  title: "إعادة تعيين كلمة المرور",
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ uid?: string; token?: string }>;
}) {
  const params = await searchParams;
  const uid = typeof params.uid === "string" ? params.uid : undefined;
  const token = typeof params.token === "string" ? params.token : undefined;

  return (
    <div className="flex min-h-dvh items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8">
          <Logo />
        </div>

        <div className="mb-6">
          <h1 className="text-2xl font-bold text-ink">
            {uid && token ? "تعيين كلمة مرور جديدة" : "استعادة كلمة المرور"}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {uid && token
              ? "اختر كلمة مرور جديدة لحسابك."
              : "أدخل بريدك الإلكتروني وسنرسل لك رابط إعادة التعيين إن كان الحساب مسجلاً."}
          </p>
        </div>

        <ResetPasswordForm uid={uid} token={token} />
      </div>
    </div>
  );
}
