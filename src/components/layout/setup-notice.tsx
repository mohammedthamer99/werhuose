import { Database, KeyRound, TerminalSquare } from "lucide-react";

export function SetupNotice() {
  return (
    <div className="rounded-2xl border border-warn/30 bg-warn-soft/60 p-4 text-sm leading-6 text-ink">
      <p className="mb-2 flex items-center gap-2 font-bold">
        <Database className="size-4 text-warn" />
        إعداد Supabase مطلوب
      </p>
      <ol className="list-inside list-decimal space-y-1.5 text-xs text-muted">
        <li>أنشئ مشروعاً في Supabase ثم نفّذ ملف <code className="rounded bg-card px-1 py-0.5 font-mono" dir="ltr">supabase/schema.sql</code>.</li>
        <li>
          <span className="inline-flex items-center gap-1">
            <KeyRound className="size-3.5" />
            أضف المتغيرات في <code className="rounded bg-card px-1 py-0.5 font-mono" dir="ltr">.env.local</code>:
          </span>
          <pre className="mt-1.5 overflow-x-auto rounded-lg bg-card p-2 font-mono text-[11px] leading-5" dir="ltr">
{`NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...`}
          </pre>
        </li>
        <li className="inline-flex items-center gap-1">
          <TerminalSquare className="size-3.5" />
          أنشئ أول مستخدم من لوحة Supabase ثم رقّه إلى مدير عبر SQL الموضح في نهاية الملف.
        </li>
      </ol>
    </div>
  );
}
