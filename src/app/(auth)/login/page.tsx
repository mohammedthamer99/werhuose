import { Boxes, MapPinned, ScanSearch } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/layout/login-form";
import { Logo } from "@/components/layout/logo";
import { getSessionUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "تسجيل الدخول",
};

const features = [
  {
    icon: Boxes,
    title: "مخزون مركزي",
    description: "باليتات وقطع ومواقع محدثة لجميع الموظفين.",
  },
  {
    icon: MapPinned,
    title: "خريطة المستودع",
    description: "اعرف الموقع الفارغ والمشغول بنظرة واحدة.",
  },
  {
    icon: ScanSearch,
    title: "بحث سريع",
    description: "ابحث بالمادة أو الشركة أو الباتش أو الموقع.",
  },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string }>;
}) {
  const user = await getSessionUser();
  if (user) redirect("/dashboard");

  const params = await searchParams;
  const nextPath = typeof params.next === "string" ? params.next : undefined;
  const resetSucceeded = params.reset === "1";

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-brand p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -left-32 -top-32 size-96 rounded-full bg-white/10" />
        <div className="absolute -bottom-40 -right-24 size-[28rem] rounded-full bg-white/10" />
        <div className="relative">
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-2xl bg-white/15 backdrop-blur">
              <Boxes className="size-6" />
            </div>
            <div>
              <p className="text-lg font-extrabold">مستودعي</p>
              <p className="text-xs text-white/70">إدارة المستودع والباليتات</p>
            </div>
          </div>

          <h1 className="mt-14 max-w-md text-3xl font-extrabold leading-snug">
            كل موقع وباليت وقطعة… واضحة أمام فريقك في لحظة.
          </h1>
          <p className="mt-3 max-w-md text-sm leading-7 text-white/75">
            نظام واحد مركزي بدل الملفات المحلية، مع سجل كامل لكل حركة ومن قام بها.
          </p>

          <div className="mt-10 space-y-4">
            {features.map((feature) => (
              <div key={feature.title} className="flex items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
                  <feature.icon className="size-4.5" />
                </div>
                <div>
                  <p className="text-sm font-bold">{feature.title}</p>
                  <p className="text-xs leading-5 text-white/70">
                    {feature.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="relative text-[11px] text-white/55">
          بيانات مركزية ومزامنة بين جميع الأجهزة داخل المستودع.
        </p>
      </div>

      <div className="flex items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>

          <div className="mb-6">
            <h2 className="text-2xl font-bold text-ink">مرحباً بعودتك</h2>
            <p className="mt-1 text-sm text-muted">
              سجّل الدخول للمتابعة إلى مساحة العمل.
            </p>
          </div>

          <LoginForm next={nextPath} resetSucceeded={resetSucceeded} />
        </div>
      </div>
    </div>
  );
}
