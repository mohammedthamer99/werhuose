import { ShieldOff } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { logoutAction } from "@/app/actions/auth";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { landingPathFor } from "@/lib/permissions";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "غير مصرح" };

export default async function ForbiddenPage() {
  const user = await requireUser();
  const startPath = landingPathFor(user);

  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <div className="w-full max-w-md rounded-3xl border border-line bg-card p-8 text-center shadow-xs">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-warn-soft text-warn">
          <ShieldOff className="size-7" />
        </div>
        <h1 className="mt-5 text-xl font-extrabold text-ink">
          لا تملك صلاحية الوصول
        </h1>
        <p className="mt-2 text-xs leading-6 text-muted">
          مرحباً {user.full_name}، حسابك لا يملك الصلاحية المطلوبة لهذه الصفحة.
          تواصل مع مدير النظام لمنحك الصلاحية المناسبة.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {startPath !== "/forbidden" ? (
            <Link
              href={startPath}
              className={cn(buttonVariants({ variant: "primary", size: "sm" }))}
            >
              العودة للبداية
            </Link>
          ) : null}
          <form action={logoutAction}>
            <button
              type="submit"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              تسجيل الخروج
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
