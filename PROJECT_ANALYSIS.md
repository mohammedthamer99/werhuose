# تحليل المشروع وخطة نقل الـ Backend من Supabase إلى Django + PostgreSQL

> **حالة المستند:** تحليل فقط — لم يتم تعديل أي كود أو بيانات.
> **تاريخ التحليل:** 2026-11-17
> **نطاق التحليل:** كامل مستودع المشروع الحالي (Next.js + Supabase) في `werhuose/`.

---

## ملخص تنفيذي

المشروع تطبيق إدارة مستودع عربي (RTL) مبني على **Next.js 16 App Router** مع **Supabase** كخدمة قاعدة بيانات ومصادقة.

أهم ما اكتُشف:

1. **جميع عمليات قاعدة البيانات تتم على الخادم فقط** (Server Components + Server Actions). المتصفح لا يتصل بقاعدة البيانات مباشرة إلا في مكان واحد: اشتراك Realtime واحد في `RealtimeRefresh`.
2. Supabase مستخدم في: **Authentication (دخول/خروج فقط)**، **PostgreSQL (5 جداول)**، **RPC (3 دوال أساسية)**، **Triggers**، **RLS**، **Realtime (3 جداول)**.
3. **لا يوجد** استخدام لـ Storage أو Edge Functions أو Views أو OAuth أو تسجيل ذاتي أو استعادة كلمة مرور أو تحقق بريد.
4. لا توجد إدارة حالة عالمية (Redux/Zustand). الحالة الخادمية تُقرأ في Server Components ويُحدَّثها `router.refresh()`، والحالة المحلية عبر `useState`، والنماذج عبر `react-hook-form` + `zod`.
5. **أكبر خطر** في النقل هو كلمات مرور مستخدمي Supabase (bcrypt داخل `auth.users`) — لا يمكن افتراض إمكانية تصديرها أو التحقق منها، وتحتاج خطة صريحة.
6. يوجد **اعتماد قوي على سلوك PostgreSQL** يجب الحفاظ عليه: أعمدة مولّدة (`location_code` و`search_text`)، دالة تطبيع عربي (`ar_normalize`)، فهارس trigram، قيود مركّبة، و triggers تسجيل الحركات.

**الخلاصة المعمارية الموصى بها:** الاحتفاظ بـ Next.js كما هو، وتحويل **Server Actions/Services** إلى طبقة HTTP تستدعي Django REST API، مع تخزين JWT في **HttpOnly Cookies** عبر Next (نمط BFF)، وتحويل Realtime إلى **Django Channels WebSocket** عبر ticket قصير العمر. هذا أقل تغيير ممكن وأقل خطراً على الواجهة والتصميم.

---

## 1. وصف البنية الحالية

### 1.1 التقنيات والإصدارات (من `package.json` و`tsconfig.json`)

| التقنية | الإصدار |
|---|---|
| Next.js | `16.4.6` (App Router، ملف `src/proxy.ts` بدل `middleware.ts`) |
| React | `19.3.0` |
| React DOM | `19.3.0` |
| TypeScript | `^5` |
| Tailwind CSS | `4.3.3` (+ `@tailwindcss/turbopack`) |
| Zod | `^4.6.7` |
| react-hook-form | `^7.92.0` |
| @hookform/resolvers | `^7.0.6` |
| lucide-react | `^1.73.0` |
| clsx / tailwind-merge | `^2.1.1` / `^3.7.0` |
| @supabase/ssr | `^0.12.7` |
| @supabase/supabase-js | `^2.119.0` |
| ESLint | `^9` + `eslint-config-next 16.4.6` |

### 1.2 بنية الملفات الحالية

```
werhuose/
├── src/
│   ├── app/
│   │   ├── (auth)/login/page.tsx
│   │   ├── (dashboard)/
│   │   │   ├── layout.tsx, loading.tsx, error.tsx
│   │   │   ├── dashboard/, inventory/, pallets/, pieces/,
│   │   │   │   companies/, activity-log/, reports/,
│   │   │   │   warehouse-map/, settings/
│   │   ├── actions/   (auth, companies, migration, pallets, pieces, reports, users)
│   │   ├── layout.tsx, page.tsx, globals.css
│   ├── components/    (layout, ui, dashboard, inventory, pallets, pieces, companies, activity-log, reports, settings, warehouse-map)
│   ├── lib/
│   │   ├── supabase/ (env, client, server, admin)
│   │   ├── auth.ts, revalidate.ts, constants.ts, locations.ts,
│   │   │   utils.ts, validations/, migration/legacy.ts, ...
│   ├── services/      (activity-log, companies, dashboard, migration, pallets, pieces, profiles, reports)
│   ├── types/         (database.types.ts, domain.ts)
│   └── proxy.ts
├── supabase/ (schema.sql, config.toml)
├── public/, next.config.ts, tsconfig.json, package.json, .env.example
```

### 1.3 نمط تدفق البيانات الحالي

```
Server Component (صفحة)
   └── services/*.service.ts
          └── lib/supabase/server.ts → Supabase (PostgREST + RLS)

Client Component (نموذج/زر)
   └── Server Action (src/app/actions/*.ts)
          ├── lib/auth.ts (getSessionUser عبر Supabase Auth)
          └── lib/supabase/server.ts → Supabase
                └── بعد النجاح: revalidatePath + router.refresh()

RealtimeRefresh (Client)
   └── lib/supabase/client.ts → Supabase Realtime channel
          └── router.refresh() بعد debounce
```

### 1.4 إدارة الحالة

- **لا توجد مكتبة حالة عالمية.**
- حالة الخادم: Server Components + `cache()` في `getSessionUser` + `revalidatePath`.
- حالة العميل: `useState`/`useTransition` محلياً.
- النماذج: `react-hook-form` + `zod` (تحقق مزدوج في العميل وServer Actions).
- الثيم: `localStorage` (`mustawadi-theme`) + class على `<html>`.
- التوجيه: App Router، RTL، خط Tajawal، صفحات محمية عبر `proxy.ts` + `requireUser`/`requireAdmin`.

### 1.5 ما لا يستخدمه المشروع

- لا Supabase Storage / Buckets.
- لا Supabase Edge Functions.
- لا Supabase Views.
- لا OAuth / Magic Link / OTP.
- لا تسجيل ذاتي (Sign-up) من الواجهة.
- لا استعادة كلمة مرور أو تغيير كلمة مرور من الواجهة.
- لا تحقق بريد إلكتروني فعلي (`enable_confirmations = false` محلياً).

---

## 2. خدمات Supabase المستخدمة فعلياً

| الخدمة | مستخدمة؟ | التفاصيل | الملفات |
|---|---|---|---|
| Authentication | **نعم** | `getUser`, `signInWithPassword`, `signOut`, `admin.createUser`, `admin.deleteUser` | `src/lib/auth.ts`, `src/proxy.ts`, `src/app/actions/auth.ts`, `src/app/actions/users.ts` |
| PostgreSQL Database | **نعم** | 5 جداول: `profiles`, `companies`, `pallets`, `pieces`, `activity_logs` | `src/services/*`, `src/app/actions/*`, `supabase/schema.sql` |
| Tables / Views | جداول فقط | لا توجد Views | — |
| Foreign Keys / Relations | **نعم** | `profiles.id → auth.users.id`، `pallets.company_id → companies.id`، `pallets.created_by/updated_by → profiles.id`، `pieces.company_id → companies.id`، `activity_logs.company_id/user_id` | `schema.sql` |
| Functions / RPC | **نعم** | `withdraw_quantity`, `move_pallet`, `dashboard_stats` (تستدعيها الواجهة). دوال مساعدة: `is_admin`, `current_user_role`, `ar_normalize`, `handle_new_user`, `set_updated_at`, `log_*_change` | `src/app/actions/pallets.ts`, `src/services/dashboard.service.ts`, `schema.sql` |
| Triggers | **نعم** | `updated_at`، إنشاء profile بعد مستخدم جديد، وتسجيل الحركات على `pallets`/`pieces`/`companies` | `schema.sql` |
| Database Migrations | جزئي | ملف واحد `supabase/schema.sql` قابل لإعادة التنفيذ. لا يوجد مجلد migrations رسمي | `supabase/schema.sql` |
| Row Level Security (RLS) | **نعم** | مفعّلة على الجداول الخمسة، مع سياسات مبنية على `is_admin()` و`auth.uid()` | `schema.sql` |
| Storage / Buckets | **لا** | — | — |
| Realtime Subscriptions | **نعم** | قناة واحدة `warehouse-live` تراقب `pallets`, `pieces`, `companies` بحدث `*` | `src/components/ui/realtime-refresh.tsx` |
| Edge Functions | **لا** | — | — |
| Admin Operations | **نعم** | إنشاء/حذف مستخدم بكلمات مرور، وتعديل `profiles.role`، وتصدير/استيراد نسخ احتياطية بـ service role | `src/app/actions/users.ts`, `src/services/migration.service.ts`, `src/lib/supabase/admin.ts` |

### 2.1 نتائج البحث النصي المطلوبة

| النمط | النتيجة |
|---|---|
| `createClient` | `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts`, `src/services/*`, `src/app/actions/*` |
| `createServerClient` | `src/lib/supabase/server.ts`, `src/proxy.ts` |
| `createBrowserClient` | `src/lib/supabase/client.ts` |
| `supabase.from` | جميع ملفات `src/services/*` و`src/app/actions/{pallets,pieces,companies,users}.ts` |
| `supabase.auth` | `src/lib/auth.ts`, `src/proxy.ts`, `src/app/actions/auth.ts`, `src/app/actions/users.ts` |
| `supabase.storage` | **لا يوجد** |
| `supabase.channel` | `src/components/ui/realtime-refresh.tsx` |
| `supabase.rpc` | `src/services/dashboard.service.ts`, `src/app/actions/pallets.ts` |
| `supabase.functions` | **لا يوجد** |

---

## 3. مخطط قاعدة البيانات الحالي

### 3.1 Enums

| النوع | القيم |
|---|---|
| `public.user_role` | `admin`, `employee` |
| `public.pallet_status` | `normal`, `hold`, `ret` |

### 3.2 الجداول

#### `public.profiles`

| العمود | النوع | Null | Default | ملاحظات |
|---|---|---|---|---|
| `id` | `uuid` | لا | — | PK، FK → `auth.users(id)` ON DELETE CASCADE |
| `full_name` | `text` | لا | `''` | |
| `role` | `user_role` | لا | `employee` | |
| `created_at` | `timestamptz` | لا | `now()` | |
| `updated_at` | `timestamptz` | لا | `now()` | |

> **ملاحظة:** البريد الإلكتروني وكلمة المرور موجودان في `auth.users` وليس في `profiles`.

#### `public.companies`

| العمود | النوع | Null | Default | ملاحظات |
|---|---|---|---|---|
| `id` | `uuid` | لا | `gen_random_uuid()` | PK |
| `name` | `text` | لا | — | `length(btrim(name)) > 0` |
| `created_at` | `timestamptz` | لا | `now()` | |
| `updated_at` | `timestamptz` | لا | `now()` | |

فهرس فريد: `companies_name_unique` على `(lower(btrim(name)))`.

#### `public.pallets`

| العمود | النوع | Null | Default | ملاحظات |
|---|---|---|---|---|
| `id` | `uuid` | لا | `gen_random_uuid()` | PK |
| `row_code` | `text` | لا | — | CHECK ضمن `A B C D E F G H J K` |
| `position_number` | `smallint` | لا | — | CHECK 1..54 |
| `level_number` | `smallint` | لا | — | CHECK حسب الصف: A/H → 1..4، غيرها 1..5 |
| `location_code` | `text` | — | مولّد مخزّن | `row_code-position-level` بصيغة `A-01-01` |
| `company_id` | `uuid` | نعم | — | FK → `companies(id)` ON DELETE RESTRICT |
| `item_name` | `text` | لا | — | `length(btrim(item_name)) > 0` |
| `batch_code` | `text` | نعم | — | |
| `quantity` | `numeric(14,2)` | نعم | — | CHECK `>= 0` |
| `status` | `pallet_status` | لا | `normal` | |
| `expiry_date` | `date` | نعم | — | |
| `legacy_key` | `text` | نعم | — | UNIQUE |
| `metadata` | `jsonb` | لا | `{}` | |
| `search_text` | `text` | — | مولّد مخزّن | `ar_normalize(item_name + ' ' + batch_code)` |
| `created_at` | `timestamptz` | لا | `now()` | |
| `updated_at` | `timestamptz` | لا | `now()` | |
| `created_by` | `uuid` | نعم | `auth.uid()` | FK → `profiles(id)` ON DELETE SET NULL |
| `updated_by` | `uuid` | نعم | `auth.uid()` | FK → `profiles(id)` ON DELETE SET NULL |

قيود إضافية:
- `pallets_row_check`, `pallets_position_check`, `pallets_level_check`
- `pallets_location_unique (row_code, position_number, level_number)`
- `pallets_location_code_unique (location_code)`

#### `public.pieces`

| العمود | النوع | Null | Default | ملاحظات |
|---|---|---|---|---|
| `id` | `uuid` | لا | `gen_random_uuid()` | PK |
| `company_id` | `uuid` | نعم | — | FK → `companies(id)` ON DELETE RESTRICT |
| `item_name` | `text` | لا | — | `length(btrim(item_name)) > 0` |
| `batch_code` | `text` | نعم | — | |
| `quantity` | `numeric(14,2)` | نعم | — | CHECK `>= 0` |
| `storage_location` | `text` | نعم | — | |
| `expiry_date` | `date` | نعم | — | |
| `legacy_key` | `text` | نعم | — | UNIQUE |
| `metadata` | `jsonb` | لا | `{}` | |
| `search_text` | `text` | — | مولّد مخزّن | `ar_normalize(item_name + ' ' + batch_code + ' ' + storage_location)` |
| `created_at` | `timestamptz` | لا | `now()` | |
| `updated_at` | `timestamptz` | لا | `now()` | |
| `created_by` | `uuid` | نعم | `auth.uid()` | FK → `profiles(id)` ON DELETE SET NULL |
| `updated_by` | `uuid` | نعم | `auth.uid()` | FK → `profiles(id)` ON DELETE SET NULL |

#### `public.activity_logs`

| العمود | النوع | Null | Default | ملاحظات |
|---|---|---|---|---|
| `id` | `uuid` | لا | `gen_random_uuid()` | PK |
| `action_type` | `text` | لا | — | |
| `item_name` | `text` | نعم | — | |
| `company_id` | `uuid` | نعم | — | FK → `companies(id)` ON DELETE SET NULL |
| `batch_code` | `text` | نعم | — | |
| `quantity` | `numeric(14,2)` | نعم | — | |
| `remaining_quantity` | `numeric(14,2)` | نعم | — | |
| `source_location` | `text` | نعم | — | |
| `destination_location` | `text` | نعم | — | |
| `user_id` | `uuid` | نعم | — | FK → `profiles(id)` ON DELETE SET NULL |
| `metadata` | `jsonb` | لا | `{}` | |
| `legacy_key` | `text` | نعم | — | UNIQUE |
| `created_at` | `timestamptz` | لا | `now()` | |

#### العلاقات

```
auth.users 1 ─── 1 profiles
companies 1 ─── * pallets        (ON DELETE RESTRICT)
companies 1 ─── * pieces         (ON DELETE RESTRICT)
companies 1 ─── * activity_logs  (ON DELETE SET NULL)
profiles  1 ─── * pallets.created_by / updated_by (SET NULL)
profiles  1 ─── * pieces.created_by / updated_by  (SET NULL)
profiles  1 ─── * activity_logs.user_id           (SET NULL)
```

### 3.3 الفهارس

| الجدول | الفهرس |
|---|---|
| `companies` | فريد على `lower(btrim(name))` |
| `pallets` | `company_id`, `status`, `expiry_date`, `(row_code, level_number)` |
| `pallets` | GIN trigram على `item_name`, `batch_code`, `location_code`, `search_text` |
| `pieces` | `company_id`, `expiry_date` |
| `pieces` | GIN trigram على `item_name`, `batch_code`, `search_text` |
| `activity_logs` | `created_at DESC`, `user_id`, `company_id`, `action_type` |
| `activity_logs` | GIN trigram على `item_name` |

### 3.4 سياسات RLS

| الجدول | العملية | السياسة |
|---|---|---|
| `profiles` | SELECT | أي مستخدم مصادق |
| `profiles` | UPDATE | المدير فقط (`is_admin()`) |
| `companies` | SELECT / INSERT | أي مستخدم مصادق |
| `companies` | UPDATE / DELETE | المدير فقط |
| `pallets` | SELECT / INSERT / UPDATE / DELETE | أي مستخدم مصادق |
| `pieces` | SELECT / INSERT / UPDATE | أي مستخدم مصادق |
| `pieces` | DELETE | المدير فقط |
| `activity_logs` | SELECT | المدير فقط |
| `activity_logs` | INSERT/UPDATE/DELETE | **لا سياسات** — الكتابة فقط عبر triggers (security definer) أو service role |

### 3.5 الدوال والـ Triggers

| الاسم | النوع | الدور |
|---|---|---|
| `ar_normalize(text)` | SQL immutable | تطبيع عربي: uppercase + `أإآ→ا`, `ى→ي`, `ة→ه`, حذف التشكيل |
| `is_admin()` | SQL security definer | هل المستخدم الحالي admin |
| `current_user_role()` | SQL security definer | دور المستخدم الحالي |
| `handle_new_user()` | trigger | إنشاء `profiles` تلقائياً بعد `auth.users` |
| `set_updated_at()` | trigger | تحديث `updated_at` و`updated_by` |
| `log_pallet_change()` | trigger | تسجيل `pallet_in`/`pallet_edit`/`pallet_out` |
| `log_piece_change()` | trigger | تسجيل `piece_in`/`piece_edit`/`piece_delete` |
| `log_company_change()` | trigger | تسجيل `company_in`/`company_edit`/`company_delete` |
| `withdraw_quantity(p_location, p_quantity)` | RPC security definer | سحب كمية ذرياً + حذف الباليت عند الصفر + تسجيل الحركة |
| `move_pallet(p_source, p_row, p_position, p_level)` | RPC security definer | نقل باليت ذرياً مع التحقق من الموقع + تسجيل |
| `dashboard_stats()` | RPC security invoker | إحصاءات لوحة التحكم (مع احترام RLS) |

> `dashboard_stats` تحتوي على قيمة ثابتة `2592` للمواقع الفارغة. العدد الفعلي محسوب في الواجهة أيضاً (`TOTAL_LOCATIONS` = 2×54×4 + 8×54×5 = 2592).

---

## 4. تحليل Authentication

### 4.1 السيناريوهات الحالية

| السيناريو | الحالة الحالية | التفاصيل |
|---|---|---|
| تسجيل حساب جديد (Sign-up) | **غير متاح للعامة** | لا واجهة. المدير ينشئ الحساب من صفحة الإعدادات عبر service role مع `email_confirm: true`. |
| تسجيل الدخول | موجود | `loginAction` → `signInWithPassword`. رسائل خطأ عربية مخصصة. |
| تسجيل الخروج | موجود | `logoutAction` → `signOut` ثم `/login`. |
| استعادة كلمة المرور | **غير موجود** | لا صفحة `forgot-password` ولا endpoint. |
| تغيير كلمة المرور | **غير موجود** | لا واجهة. |
| التحقق من البريد | **معطّل** | `enable_confirmations = false`، والمستخدمون يُنشؤون مؤكدين. |
| إدارة الجلسات | Supabase SSR Cookies | `@supabase/ssr` يخزن الجلسة في Cookies، و`proxy.ts` يجدّدها ويحمي المسارات. |
| صلاحيات المستخدمين | `profiles.role` | `admin` / `employee`. |
| صفحات محمية | كل `/dashboard/*` | `requireUser` + `proxy.ts`. |
| صفحات المدير | `/activity-log`, `/reports`, `/settings` | `requireAdmin` + إخفاء عناصر القائمة. |

### 4.2 العمليات التي تتطلب صلاحيات خاصة

| العملية | الصلاحية |
|---|---|
| تعديل/حذف شركة | admin |
| حذف قطعة | admin |
| إنشاء/حذف مستخدم، تغيير الدور | admin |
| عرض سجل العمليات | admin |
| تصدير التقارير | admin |
| استيراد/تصدير النسخ الاحتياطية | admin |
| إضافة/تعديل باليتات وقطع وشركات | أي مستخدم مصادق |
| سحب/نقل/إخلاء باليت | أي مستخدم مصادق |

### 4.3 نقاط يجب الحفاظ عليها

- **عدم وجود تسجيل ذاتي**: يجب أن يبقى إنشاء المستخدمين مقصوراً على المدير.
- رسائل الخطأ العربية الحالية (`البريد الإلكتروني أو كلمة المرور غير صحيحة`, `انتهت الجلسة، أعد تسجيل الدخول`, ...).
- إعادة التوجيه: غير المصادق → `/login` مع `next`، والمصادق على `/login` → `/dashboard`.
- حماية Server Actions: كل action يتحقق من المستخدم والدور داخل الخادم (وليس إخفاء الأزرار فقط).

---

## 5. تحليل Realtime

### 5.1 الوضع الحالي

- المكوّن: `src/components/ui/realtime-refresh.tsx` يُركّب داخل `AppShell`.
- القناة: `"warehouse-live"`.
- الأحداث: `postgres_changes` بحدث `*` على schema `public` للجداول:
  - `pallets`
  - `pieces`
  - `companies`
- السلوك: عند أي تغيير → `setTimeout(700ms)` ثم `router.refresh()` (debounce).
- الفشل: صامت (try/catch) — التطبيق يعمل بدون Realtime.
- لا توجد فلاتر صفية ولا صلاحيات إضافية: كل مستخدم مصادق يستقبل تغييرات كل الجداول الثلاثة.

### 5.2 المطلوب في Django

- WebSocket Consumer واحد على مسار مثل `/ws/warehouse/`.
- Group واحد `warehouse` (لأن السلوك الحالي عام لكل المستخدمين المصادقين).
- التحقق من هوية المستخدم قبل الانضمام (ticket قصير العمر أو JWT).
- بث حدث `{ "type": "warehouse.changed", "table": "pallets" }` عند أي create/update/delete.
- العميل يعيد الاتصال تلقائياً مع backoff، ويستخدم نفس debounce 700ms.
- في الإنتاج: `channels_redis` + Redis، وليس `InMemoryChannelLayer`.

---

## 6. تحليل الصلاحيات (مصفوفة)

| الصفحة/العملية | زائر | employee | admin |
|---|---|---|---|
| `/login` | ✅ | ↪ `/dashboard` | ↪ `/dashboard` |
| `/dashboard` | ↪ `/login` | ✅ | ✅ |
| `/inventory` | ↪ `/login` | ✅ | ✅ |
| `/pallets` | ↪ `/login` | ✅ | ✅ |
| `/warehouse-map` | ↪ `/login` | ✅ | ✅ |
| `/pieces` | ↪ `/login` | ✅ | ✅ |
| `/companies` | ↪ `/login` | ✅ (إضافة فقط) | ✅ كامل |
| `/activity-log` | ↪ `/login` | ↪ `/dashboard` | ✅ |
| `/reports` | ↪ `/login` | ↪ `/dashboard` | ✅ |
| `/settings` | ↪ `/login` | ↪ `/dashboard` | ✅ |
| إضافة باليت/قطعة | ❌ | ✅ | ✅ |
| تعديل باليت/قطعة | ❌ | ✅ | ✅ |
| سحب/نقل/إخلاء باليت | ❌ | ✅ | ✅ |
| حذف قطعة | ❌ | ❌ | ✅ |
| تعديل/حذف شركة | ❌ | ❌ | ✅ |
| إدارة المستخدمين | ❌ | ❌ | ✅ |
| عرض السجل/التقارير | ❌ | ❌ | ✅ |
| الترحيل/النسخ الاحتياطي | ❌ | ❌ | ✅ |

> في Django يجب تطبيق هذه المصفوفة في طبقة API (Permissions/Viewsets)، وليس في الواجهة فقط.

---

## 7. جميع الملفات التي تعتمد على Supabase

### 7.1 اعتماد مباشر (imports)

| الملف | الاستخدام |
|---|---|
| `src/lib/supabase/env.ts` | قراءة متغيرات البيئة |
| `src/lib/supabase/server.ts` | `createServerClient` (Server Components/Actions) |
| `src/lib/supabase/client.ts` | `createBrowserClient` (Realtime فقط) |
| `src/lib/supabase/admin.ts` | service role (إدارة المستخدمين والترحيل) |
| `src/proxy.ts` | تجديد الجلسة وحماية المسارات |
| `src/lib/auth.ts` | `auth.getUser` + قراءة `profiles` |
| `src/services/activity-log.service.ts` | `from("activity_logs")`, `from("companies")`, `from("profiles")` |
| `src/services/companies.service.ts` | `from("companies")`, `from("pallets")`, `from("pieces")` |
| `src/services/dashboard.service.ts` | `rpc("dashboard_stats")` |
| `src/services/migration.service.ts` | admin client: قراءة/كتابة كل الجداول |
| `src/services/pallets.service.ts` | `from("pallets")` |
| `src/services/pieces.service.ts` | `from("pieces")`, `from("pallets")`, `from("companies")` |
| `src/services/profiles.service.ts` | `from("profiles")` |
| `src/app/actions/auth.ts` | `auth.signInWithPassword`, `auth.signOut` |
| `src/app/actions/companies.ts` | CRUD شركات + عدّ الارتباطات |
| `src/app/actions/migration.ts` | `isSupabaseConfigured` + خدمات الترحيل |
| `src/app/actions/pallets.ts` | CRUD + `rpc("withdraw_quantity")` + `rpc("move_pallet")` |
| `src/app/actions/pieces.ts` | CRUD قطع |
| `src/app/actions/users.ts` | `admin.auth.admin.createUser/deleteUser` + `profiles` |
| `src/components/ui/realtime-refresh.tsx` | `channel("warehouse-live")` |
| `src/app/(auth)/login/page.tsx` | `isSupabaseConfigured` |
| `src/app/(dashboard)/settings/page.tsx` | `isSupabaseConfigured` |
| `src/components/layout/setup-notice.tsx` | نص إعداد Supabase |
| `src/types/database.types.ts` | أنواع مولّدة بشكل Supabase (Row/Insert/Update/Enums/Functions) |
| `package.json` | `@supabase/ssr`, `@supabase/supabase-js` |
| `.env.example` | متغيرات Supabase |
| `supabase/schema.sql`, `supabase/config.toml` | المخطط والإعداد |

### 7.2 اعتماد غير مباشر

- `src/services/reports.service.ts` يعتمد على خدمات تستخدم Supabase.
- `src/app/actions/reports.ts` يعتمد على `reports.service`.
- كل الصفحات والمكونات التي تقرأ بيانات عبر `services/*` تتأثر تلقائياً عند استبدال طبقة الخدمة.
- `src/components/settings/migration-tool.tsx` يعتمد على action الترحيل.
- `src/components/settings/users-manager.tsx` يعتمد على actions المستخدمين.

---

## 8. خريطة ربط الخدمات القديمة بالجديدة

| Supabase (قديم) | Django/PostgreSQL (جديد) |
|---|---|
| `lib/supabase/server.createClient()` | `backend` REST API عبر `lib/api/server.ts` (server-only fetch) |
| `lib/supabase/admin.createAdminClient()` | Endpoints إدارية محمية بـ `IsAdminUser` + service layer |
| `auth.signInWithPassword` | `POST /api/auth/login/` (SimpleJWT) |
| `auth.signOut` | `POST /api/auth/logout/` (blacklist refresh) |
| `auth.getUser` | `GET /api/auth/me/` |
| `from("profiles").select` | `GET /api/auth/me/`, `GET /api/users/` |
| `from("companies").select/insert/update/delete` | `GET/POST /api/companies/`, `PATCH/DELETE /api/companies/{id}/` |
| `from("pallets").select/insert/update/delete` | `GET/POST /api/pallets/`, `PATCH/DELETE /api/pallets/{id}/` |
| `from("pieces").select/insert/update/delete` | `GET/POST /api/pieces/`, `PATCH/DELETE /api/pieces/{id}/` |
| `from("activity_logs").select` | `GET /api/activity-logs/` (admin) |
| `rpc("dashboard_stats")` | `GET /api/dashboard/stats/` |
| `rpc("withdraw_quantity")` | `POST /api/pallets/withdraw/` |
| `rpc("move_pallet")` | `POST /api/pallets/{id}/move/` |
| `channel("warehouse-live")` + postgres_changes | `WS /ws/warehouse/?ticket=...` + `channels_redis` |
| `storage.*` | **غير مستخدم — لا حاجة** |
| `functions.*` | **غير مستخدم — لا حاجة** |
| `supabase/schema.sql` | Django Models + Migrations + RunSQL للدوال/الفهارس |
| RLS Policies | DRF Permissions + QuerySet scoping في الخدمات |
| Triggers تسجيل الحركات | Django Service Layer (`transaction.atomic`) + استدعاء `log_activity` |
| `auth.users` | `accounts.User` (UUID PK، email، password، role، full_name) |
| `profiles` | نفس جدول المستخدم `accounts.User` أو جدول `profiles` مرتبط 1:1 |

### 8.1 تصميم API مقترح (مختصر)

```
POST   /api/auth/login/
POST   /api/auth/refresh/
POST   /api/auth/logout/
GET    /api/auth/me/
POST   /api/auth/password/change/
POST   /api/auth/password/reset/
POST   /api/auth/password/reset/confirm/

GET    /api/users/                    (admin)
POST   /api/users/                    (admin)
PATCH  /api/users/{id}/               (admin)
DELETE /api/users/{id}/               (admin)

GET    /api/companies/
POST   /api/companies/
GET    /api/companies/with-usage/
PATCH  /api/companies/{id}/           (admin)
DELETE /api/companies/{id}/           (admin)

GET    /api/pallets/
POST   /api/pallets/
GET    /api/pallets/{id}/
PATCH  /api/pallets/{id}/
DELETE /api/pallets/{id}/
GET    /api/pallets/by-location/{code}/
GET    /api/pallets/expiring/
GET    /api/pallets/index/
POST   /api/pallets/withdraw/
POST   /api/pallets/{id}/move/

GET    /api/pieces/
POST   /api/pieces/
PATCH  /api/pieces/{id}/
DELETE /api/pieces/{id}/              (admin)
GET    /api/pieces/expiring/

GET    /api/activity-logs/            (admin)
GET    /api/activity-logs/recent/     (admin)

GET    /api/dashboard/stats/
GET    /api/reports/{kind}/           (CSV، admin)
POST   /api/admin/migration/preview/  (admin)
POST   /api/admin/migration/import/   (admin)
GET    /api/admin/backup/             (admin)

WS     /ws/warehouse/?ticket=...
```

---

## 9. المخاطر والمشاكل المحتملة

| # | الخطر | الشدة | التفصيل | التخفيف المقترح |
|---|---|---|---|---|
| 1 | **كلمات مرور Supabase** | عالية | Supabase Auth يخزن bcrypt في `auth.users.encrypted_password`، وهو غير موجود في `profiles`. لا يمكن افتراض الوصول إليه أو تطابق الخوارزمية. | خطة مزدوجة: (أ) إن توفر dump لـ `auth.users`، استيراد hash كـ `bcrypt$...` مع hasher مخصص والتحقق عبر bcrypt ثم إعادة التشفير عند أول دخول. (ب) إن لم يتوفر، إنشاء كلمات مرور عشوائية غير قابلة للاستخدام وإجبار إعادة التعيين للمستخدمين. توثيق القرار. |
| 2 | **الحفاظ على UUIDs** | عالية | جميع العلاقات تعتمد على UUID. تغييرها يكسر البيانات. | Custom User بخاصية UUID PK، واستيراد كل IDs كما هي. |
| 3 | **الأعمدة المولّدة** | متوسطة | `location_code` و`search_text` stored generated. Django لا ينشئها تلقائياً قبل 5.0. | استخدام `GeneratedField` (Django ≥5.0) أو `RunSQL` لإنشاء الأعمدة والدوال، مع إبقاء الحقول `editable=False`. |
| 4 | **تطبيع البحث العربي** | متوسطة | البحث يعتمد على `ar_normalize` و`search_text`. اختلاف التطبيع يغيّر النتائج. | نقل نفس دالة `ar_normalize` إلى PostgreSQL، أو تطبيع الاستعلام بنفس المنطق في Python + فلترة `search_text`. اختبارات توازي. |
| 5 | **فهارس trigram** | متوسطة | `pg_trgm` ضروري للأداء. | تفعيل الإضافة في migration أولى + `GinIndex(OpClass(..., name="gin_trgm_ops"))`. |
| 6 | **Triggers تسجيل الحركات** | عالية | تعتمد على `auth.uid()` وعلى `app.skip_activity_log`. النقل الخاطئ يسبب تكرار السجلات أو فقدانها. | تنفيذ التسجيل في Service Layer مع actor صريح، و`transaction.atomic`، وتعطيله أثناء الاستيراد الجماعي. اختبارات تطابق. |
| 7 | **ازدواجية التسجيل** | عالية | إذا نُقلت triggers إلى DB وأيضاً Service Layer، ستتكرر الحركات. | اختيار مصدر واحد للحقيقة: Service Layer فقط، أو DB triggers فقط. الموصى به Service Layer. |
| 8 | **RLS → API Permissions** | عالية | إزالة RLS تعني أن أي endpoint غير محمي قد يكشف بيانات. | مراجعة كل ViewSet، استخدام `permission_classes`، و`get_queryset` مقيّد، واختبارات صلاحيات سلبية. |
| 9 | **الوقت والمناطق الزمنية** | متوسطة | `timestamptz` و`date`، والواجهة تستخدم `todayISO`. | `USE_TZ=True`، `TIME_ZONE="UTC"`، وإرجاع ISO 8601. اختبار حدود اليوم. |
| 10 | **الدقة العددية** | متوسطة | `numeric(14,2)` مقابل `Decimal` في Django. | `DecimalField(max_digits=14, decimal_places=2)` وتحويل دقيق في JSON (string أو number متسق). |
| 11 | **JWT + Cookies + CSRF** | عالية | Next Server Actions + Django API. Cookies HttpOnly تحتاج CSRF وحماية Origin. | BFF على Next، Cookies `HttpOnly; Secure; SameSite=Lax`، والتحقق من Origin في Django، وعدم استخدام `SessionAuthentication` في API. |
| 12 | **مصادقة WebSocket** | عالية | المتصفح لا يستطيع قراءة HttpOnly Cookie عبر نطاق Django. | إصدار ticket قصير العمر من Next (يقرأ الكوكي) ويُستخدم مرة واحدة للاتصال بـ WS. |
| 13 | **CORS** | متوسطة | Next وDjango على نطاقات مختلفة. | قائمة بيضاء صريحة، وعدم `allow_all` في الإنتاج. |
| 14 | **البحث بالشركة** | منخفضة | يعتمد على `ilike` وأسماء عربية. | نفس سلوك `icontains`/`ilike` مع تطبيع. |
| 15 | **الترحيل الجماعي** | متوسطة | ملفات JSON القديمة قد تحتوي قيماً شاذة (كميات/تواريخ/حالات). | إعادة استخدام منطق `legacy.ts` في Python مع تقرير أخطاء/تحذيرات مطابق. |
| 16 | **القيمة الثابتة 2592** | منخفضة | موجودة في DB وفي الواجهة. | توحيدها في إعداد واحد ومصدر واحد للحقيقة. |
| 17 | **إزالة Supabase** | متوسطة | أي import متبقٍ يكسر البناء. | مرحلة تحقق نهائية: `rg "supabase"` = صفر، وإزالة الحزم، وبناء/اختبار كامل. |
| 18 | **الاستضافة المجانية** | عالية | لا توجد استضافة مجانية موثوقة ودائمة لـ Django ASGI + Redis + PostgreSQL. | توثيق صريح + خيار Oracle Always Free (مع مخاطر reclaim) أو خدمات مجانية منفصلة مع قيودها. |
| 19 | **النسخ الاحتياطي** | عالية | فقدان البيانات أثناء النقل. | نسخة كاملة قبل البدء، والتحقق من العدّ والعلاقات، وعدم حذف Supabase. |
| 20 | **تغيير بنية المجلدات** | متوسطة | نقل Next.js إلى `frontend/` قد يكسر المسارات/الأوامر. | إما الإبقاء على الجذر، أو نقل منظم مع تحديث كل المسارات والوثائق وDocker. قرار مطلوب. |

---

## 10. خطة تنفيذ تفصيلية

> **قاعدة:** كل مرحلة تُختبر قبل الانتقال للتالية. لا تُحذف Supabase قبل نجاح المرحلة 9.

### المرحلة 0 — النسخ الاحتياطي وخط الأساس
- تصدير مخطط + بيانات Supabase كاملة (`pg_dump` أو SQL).
- تصدير `auth.users` (id, email, encrypted_password, created_at) إن أمكن.
- تسجيل أعداد السجلات الحالية لكل جدول.
- إنشاء نسخة من المشروع الحالي (ZIP أو git init محلي) قبل أي تعديل.
- **معيار القبول:** نسخة قابلة للاستعادة + أعداد مرجعية موثقة.

### المرحلة 1 — Scaffold الـ Backend
- إنشاء `backend/` مع Django + DRF + SimpleJWT + Channels + psycopg + channels_redis + django-cors-headers + drf-spectacular (توثيق اختياري).
- `config/settings/` (base/dev/prod)، `config/asgi.py`, `config/urls.py`.
- `common/` (permissions, pagination, exceptions, normalization).
- `requirements.txt` بإصدارات مثبتة.
- `.env.example` جديد.
- **معيار القبول:** `manage.py check` و`runserver` يعملان، و`/api/health/` يرجع 200.

### المرحلة 2 — Models + Migrations
- `accounts.User` (UUID, email, password, full_name, role, flags, timestamps).
- `Company`, `Pallet`, `Piece`, `ActivityLog`.
- Enums كـ TextChoices + CheckConstraints (أو DB enums عبر RunSQL).
- Generated columns + `ar_normalize` + `pg_trgm`.
- الفهارس والقيود والعلاقات.
- **معيار القبول:** migrations تعمل على قاعدة فارغة، وفحص المخطط يطابق الجدول الأصلي (أسماء/أنواع/قيود).

### المرحلة 3 — استيراد البيانات
- Management command `import_legacy` (JSON) و`import_supabase` (dump/CSV).
- الحفاظ على IDs، وترتيب الاستيراد: users → companies → pallets/pieces → activity_logs.
- تعطيل تسجيل الحركات أثناء الاستيراد.
- تقرير عدّ ومقارنة قبل/بعد + كشف FK المفقودة.
- **معيار القبول:** أعداد متطابقة، صفر FK يتيم، عينات عشوائية مطابقة.

### المرحلة 4 — Authentication + Permissions + Admin
- SimpleJWT (access قصير، refresh مع rotation + blacklist).
- Endpoints login/refresh/logout/me/change-password/reset.
- Custom User + Django Admin منظم (بحث/تصفية/علاقات/سجل إداري).
- Permissions: `IsAuthenticated`, `IsAdmin`, ومصفوفة الصلاحيات أعلاه.
- Rate limiting لنقاط الدخول.
- **معيار القبول:** سيناريوهات الدخول/الخروج/التجديد/الصلاحيات تعمل باختبارات.

### المرحلة 5 — API + Services (بدائل RPC)
- ViewSets + Serializers + Filters + Pagination.
- `withdraw_quantity` و`move_pallet` كخدمات ذرية (`select_for_update`) مع نفس رسائل الخطأ والتحقق.
- `dashboard_stats` كاستعلام تجميعي.
- تسجيل الحركات في Service Layer بنفس `action_type` و`metadata`.
- تقارير CSV.
- ترحيل/نسخ احتياطي عبر endpoints إدارية.
- **معيار القبول:** كل عمليات الواجهة الحالية لها endpoint مكافئ + اختبارات CRUD/RPC.

### المرحلة 6 — Realtime (Channels)
- `WarehouseConsumer` + Group `warehouse` + مصادقة ticket.
- بث الأحداث من Services بعد commit (`transaction.on_commit`).
- `channels_redis` في الإنتاج.
- **معيار القبول:** إنشاء/تعديل/حذف من عميل يصل كحدث لعميل آخر، ورفض غير المصادق.

### المرحلة 7 — استبدال Supabase في Next.js
- `lib/api/server.ts` (fetch + JWT + refresh + error mapping).
- `lib/api/auth.ts`, `lib/api/companies.ts`, `lib/api/pallets.ts`, `lib/api/pieces.ts`, `lib/api/activity.ts`, `lib/api/users.ts`, `lib/api/reports.ts`, `lib/websocket/`.
- تحويل `services/*` و`actions/*` لاستدعاء Django مع الحفاظ على نفس الواجهات (`ActionResult`, `Paginated`).
- تحويل `lib/auth.ts` و`proxy.ts` إلى JWT/HttpOnly cookies.
- تحويل `RealtimeRefresh` إلى WebSocket.
- تحديث login/settings/setup notice.
- إزالة كل imports واستبدال `database.types.ts` بأنواع API.
- **معيار القبول:** كل الصفحات تعمل بنفس السلوك والتصميم، و`rg "supabase" src` = صفر.

### المرحلة 8 — إزالة Supabase نهائياً
- حذف `@supabase/*` من `package.json` و`node_modules`.
- حذف `src/lib/supabase/` و`supabase/` بعد أرشفة `schema.sql` في الوثائق.
- تحديث `.env.example` و`.gitignore`.
- **معيار القبول:** `npm run build` + `npm run lint` + `tsc --noEmit` ناجحة.

### المرحلة 9 — الاختبارات
- Backend: models، auth، permissions، CRUD، RPC، reports، migration، WS.
- Frontend: تكامل login/CRUD/realtime (يدوي أو Playwright).
- اختبارات أمان سلبية (employee يحاول admin ops).
- **معيار القبول:** كل الاختبارات خضراء + مقارنة سلوك مع النسخة الأصلية.

### المرحلة 10 — Docker + Deployment
- `backend/Dockerfile` (ASGI/Gunicorn/Uvicorn).
- `docker-compose.yml`: postgres, redis, backend, (frontend اختياري).
- `docker/nginx` أو Caddy للـ WebSocket/HTTPS.
- متغيرات بيئة، healthchecks، volumes.
- **معيار القبول:** `docker compose up` يعمل من الصفر + migrations + superuser + WS.

### المرحلة 11 — التوثيق
- `README.md`, `API_DOCUMENTATION.md`, `DATABASE_SCHEMA.md`, `DEPLOYMENT.md`, `MIGRATION_REPORT.md`.
- **معيار القبول:** شخص جديد يستطيع التشغيل والنشر باتباع الوثائق.

### المرحلة 12 — القبول النهائي
- التحقق من جميع الوظائف، عدم وجود أخطاء console/network، وعدم وجود اعتماد على Supabase.
- توثيق أي انحراف سلوكي متعمد.

---

## 11. قائمة الوظائف التي يجب اختبارها بعد النقل

### Authentication
- [ ] تسجيل دخول صحيح.
- [ ] تسجيل دخول ببريد خاطئ / كلمة مرور خاطئة (رسالة عربية).
- [ ] تسجيل خروج.
- [ ] تجديد Access Token تلقائياً.
- [ ] رفض Refresh Token منتهٍ/ملغى.
- [ ] منع الوصول لصفحات المحمية بدون جلسة.
- [ ] إعادة توجيه المصادق من `/login` إلى `/dashboard`.
- [ ] إنشاء مستخدم من المدير.
- [ ] حذف مستخدم.
- [ ] تغيير الدور.
- [ ] منع المستخدم من تغيير دوره/حذف نفسه.
- [ ] تغيير كلمة المرور واستعادة كلمة المرور (إن نُفذت).

### Permissions
- [ ] employee لا يستطيع حذف قطعة.
- [ ] employee لا يستطيع تعديل/حذف شركة.
- [ ] employee لا يصل `/activity-log`, `/reports`, `/settings`.
- [ ] employee لا يصل endpoints الإدارية مباشرة (اختبار API).
- [ ] admin يستطيع كل ما سبق.

### CRUD
- [ ] إضافة/تعديل باليت.
- [ ] منع ازدواج الموقع.
- [ ] التحقق من حدود الصف/الموقع/الدور.
- [ ] سحب كمية كاملة وجزئية.
- [ ] منع سحب أكبر من المتوفر.
- [ ] نقل باليت لموقع فارغ.
- [ ] منع النقل لموقع مشغول/نفس الموقع.
- [ ] إخلاء باليت.
- [ ] إضافة/تعديل/حذف قطعة.
- [ ] إضافة/تعديل/حذف شركة.
- [ ] منع حذف شركة مرتبطة بسجلات.
- [ ] تنبيه تكرار المادة/الباتش.
- [ ] التحقق من الكميات السالبة والتواريخ غير الصحيحة.

### Data & Relations
- [ ] العدّ الكلي لكل جدول بعد الترحيل.
- [ ] سلامة Foreign Keys.
- [ ] الحفاظ على UUIDs.
- [ ] الحفاظ على `created_at`/`updated_at` و`legacy_key`.
- [ ] تطابق البحث العربي (`أ/ا`, `ى/ي`, `ة/ه`, التشكيل).
- [ ] تطابق فلاتر الانتهاء (`expired`, `soon30`, `soon7`, `none`).
- [ ] تطابق الترتيب (`location`, `expiry`, `updated`, `item`).
- [ ] تطابق تقارير CSV (المحتوى والترتيب).
- [ ] تطابق `dashboard_stats` (occupied/empty/quantities/expiry counts).

### Realtime
- [ ] اتصال WebSocket لمستخدم مصادق.
- [ ] رفض اتصال غير مصادق.
- [ ] وصول حدث إنشاء/تعديل/حذف باليت.
- [ ] وصول حدث تغيير قطعة/شركة.
- [ ] تحديث الواجهة بعد الحدث.
- [ ] إعادة الاتصال بعد انقطاع الشبكة.
- [ ] عدم استقبال أحداث بعد تسجيل الخروج.
- [ ] عدم تسريب أحداث لمستخدم غير مصرح.

### Frontend Integration
- [ ] جميع الصفحات تُحمّل بنفس التصميم.
- [ ] Loading/Error/Empty states.
- [ ] الفلاتر والترقيم.
- [ ] النماذج والأخطاء.
- [ ] الثيم (فاتح/داكن).
- [ ] RTL والخط.
- [ ] لا أخطاء console/hydration.
- [ ] `npm run build` و`npm run lint` ناجحان.

### Security
- [ ] لا أسرار في المتصفح.
- [ ] Cookies HttpOnly/Secure.
- [ ] CSRF/Origin.
- [ ] CORS مقيّد.
- [ ] Rate limiting على تسجيل الدخول.
- [ ] حماية Django Admin.
- [ ] منع SQL Injection (ORM).
- [ ] HTTPS/HSTS في الإنتاج.
- [ ] عدم كشف بيانات مستخدم لآخر.

---

## 12. الاستضافة المجانية — نتائج التحقق (نوفمبر 2026)

> **تحذير صريح:** لا توجد اليوم استضافة مجانية **دائمة وموثوقة** تجمع Django ASGI + WebSockets + PostgreSQL + Redis للإنتاج. ما يلي حقائق موثقة، وليست توصية نهائية.

| الخدمة | ما تقدمه مجاناً | القيود الحرجة | الحكم |
|---|---|---|---|
| **Vercel Hobby** (Next.js) | نشر Next.js + نطاق | **للاستخدام الشخصي/غير التجاري فقط** حسب Terms §4. تُوقَف/تُزال المشاريع التجارية. حدود: 100GB نقل، 1M استدعاء دالة، 4 ساعات CPU نشط. | مناسب فقط إن كان المشروع غير تجاري. |
| **Render Free** | Web Service + PostgreSQL + Redis | Web Service ينام بعد 15 دقيقة بدون حركة (بما فيها WebSocket) ويستغرق ~دقيقة للاستيقاظ؛ 750 ساعة/شهر؛ **قاعدة PostgreSQL المجانية تنتهي بعد 30 يوماً** ثم تُحذف بعد 14 يوم سماح؛ لا نسخ احتياطي؛ Redis في الذاكرة. | **غير مناسب للإنتاج**. |
| **Koyeb** | كان يقدم free web service 512MB | **أوقف خطة Starter للمستخدمين الجدد في فبراير 2026** (انضمامه لـ Mistral)؛ الموجودون فقط يحتفظون بها. | **غير متاح للمشاريع الجديدة**. |
| **Neon** | PostgreSQL دائم مجاني | 1GB/project، 100 CU-hour/شهر، scale-to-zero بعد 5 دقائق، 5GB نقل/شهر. لا كارت مطلوب. | **مرشح جيد لقاعدة البيانات** (لا ينام بشكل يمنع الاتصال، يستيقظ بسرعة). |
| **Upstash Redis** | 250MB، 500K أمر/شهر، 10GB نقل | Free DB واحدة، pub/sub عبر TCP (يدعمه Channels)، تُؤرشف بعد 30 يوم خمول (مع نسخة احتياطية). | **مرشح جيد لـ Redis** لحركة منخفضة. |
| **Oracle Cloud Always Free** | VM ARM: **2 OCPU / 12GB RAM**، 200GB block، شبكة | قد لا تتوفر السعة في منطقتك (out of host capacity)؛ **قد تُستعاد الموارد الخاملة** إذا كان استخدام CPU/الشبكة/الذاكرة أقل من 20% لمدة 7 أيام؛ يتطلب بطاقة للتحقق. | **الأفضل لاستضافة كاملة ذاتية** (Django + Postgres + Redis + Next) لكن مع مخاطر إعادة الاستحواذ. |
| **PythonAnywhere Free** | Python | **لا يدعم ASGI/WebSockets** في الخطة المجانية. | غير مناسب. |
| **Supabase Free** | Postgres/Auth/Realtime | الهدف هو إزالة Supabase؛ ولا يُنصح بالاعتماد عليه. | مستبعد. |

### توصيات النشر (بحسب الأولوية)

1. **إن كان المشروع غير تجاري:** Vercel Hobby للواجهة + Neon (DB) + Upstash (Redis) + خدمة Python تدعم ASGI وWebSockets. لكن الخدمة الثالثة إما مدفوعة أو غير موثوقة مجاناً.
2. **الحل $0 الكامل (موصى به تقنياً):** Oracle Cloud Always Free VM واحدة تشغّل Docker Compose: Next.js + Django (Uvicorn/Gunicorn) + PostgreSQL + Redis + Caddy/Nginx. تجنب مشاكل CORS/Vercel/Hobby، لكن اقبل مخاطر السعة وإعادة الاستحواذ، وضع نسخاً احتياطية خارجية دورية.
3. **الأنسب للإنتاج الفعلي:** استضافة مدفوعة صغيرة (VPS ~$5/شهر) أو Render/Railway مدفوع + Neon. توثيق ذلك بصراحة بدل الادعاء بمجانية دائمة.

> **ممنوع:** تفعيل أي خدمة مدفوعة أو تجربة تنتهي باشتراك تلقائي دون موافقة صريحة.

---

## 13. قرارات مطلوبة قبل التنفيذ

1. **بنية المجلدات:** نقل Next.js إلى `frontend/` (كما في المخطط المطلوب) أم إبقاؤه في الجذر وإضافة `backend/` فقط؟ (توصية: نقل منظم مع نسخة احتياطية، لأن المشروع ليس git repo حالياً).
2. **نمط المصادقة:** Next BFF + HttpOnly Cookies (توصية) أم الاتصال المباشر من المتصفح إلى Django مع JWT في الذاكرة؟
3. **كلمات المرور:** هل يتوفر dump لـ `auth.users` (مع `encrypted_password`)؟ إن لا، سنعتمد إعادة تعيين إجبارية.
4. **Realtime:** WebSocket عبر ticket (توصية) أم Polling مؤقت كحل أبسط؟
5. **الاستضافة:** Oracle Always Free VM (كل شيء ذاتياً) أم Vercel + Neon + Upstash (إن كان غير تجاري)؟
6. **الترحيل:** هل ننفّذ استيراد البيانات الآن أم نجهّز الأوامر ونترك التشغيل لك بعد توفير النسخة الاحتياطية؟

---

## 14. الملفات المرجعية في المشروع

- مخطط قاعدة البيانات: `supabase/schema.sql`
- إعداد Supabase المحلي: `supabase/config.toml`
- طبقة الوصول: `src/lib/supabase/*`
- منطق الأعمال الحالي: `src/app/actions/*` و`src/services/*`
- الأنواع: `src/types/database.types.ts` و`src/types/domain.ts`
- Realtime: `src/components/ui/realtime-refresh.tsx`
- الحماية: `src/proxy.ts` و`src/lib/auth.ts`
- التحقق: `src/lib/validations/*`
- الترحيل القديم: `src/lib/migration/legacy.ts` و`src/services/migration.service.ts`

---

**نهاية تقرير التحليل. لا يبدأ التنفيذ قبل اعتماد هذا التقرير والقرارات في القسم 13.**
