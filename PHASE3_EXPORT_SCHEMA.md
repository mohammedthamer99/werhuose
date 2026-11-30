# Phase 3 — Schema تصدير البيانات

هذا الملف يحدد الصيغة الدقيقة التي يقبلها:

```bash
backend/.venv/bin/python backend/manage.py import_legacy_data --source ... --users ...
```

## قواعد السلامة

- لا تُنفَّذ أي كتابة على Supabase الإنتاجية.
- لا يُستورد إلا إلى PostgreSQL محلية فارغة.
- لا تُحذف أو تُستبدل سجلات موجودة.
- تُحفظ UUIDs والعلاقات والتواريخ والأدوار.
- لا تُستورد الأعمدة المولّدة `location_code` و`search_text`؛ تُحسب محلياً.
- ملفات البيانات الحساسة تُوضع فقط داخل `backups/` المحلي غير المتتبع في Git.
- لا تُوضع كلمات المرور أو الـ hashes أو DSN أو المفاتيح في Git.

## المسار 1 — JSON مباشر

### ملف واحد

```text
export.json
```

### مجلد

```text
export-dir/
  users.json
  profiles.json
  companies.json
  pallets.json
  pieces.json
  activity_logs.json
```

الأسماء البديلة المقبولة:

- `users.json` أو `auth_users.json` أو `auth.users.json`
- `activity_logs.json` أو `activity.json`

### الشكل الأعلى

```json
{
  "version": 2,
  "source": "supabase",
  "data_kind": "production",
  "exported_at": "2026-01-15T10:30:00+00:00",
  "users": [],
  "profiles": [],
  "companies": [],
  "pallets": [],
  "pieces": [],
  "activity_logs": []
}
```

`exported_at` اختياري لكنه مطلوب في التقرير عندما يتوفر.

`data_kind` اختياري. القيمة `sample` تجعل التقرير يوضح أن البيانات تجريبية وليست تصديراً حقيقياً من Supabase. ملف `fixtures/legacy_sample.json` يستخدم `"data_kind": "sample"`.

## جدول `auth.users` → المفتاح `users`

يُقبل أيضاً `auth_users` أو `auth.users`.

| الحقل | إلزامي | النوع | ملاحظات |
|---|---|---|---|
| `id` | نعم | UUID | يُحفظ كما هو |
| `email` | نعم | string | يُحفظ كما هو |
| `encrypted_password` | نعم عملياً | string | bcrypt hash من Supabase. يُقبل أيضاً `password` أو `password_hash` |
| `created_at` | لا | ISO datetime | إن غاب يُستخدم وقت الاستيراد مع تحذير |
| `updated_at` | لا | ISO datetime | إن غاب يُستخدم `created_at` |
| `last_sign_in_at` | لا | ISO datetime | يُقبل أيضاً `last_login` |
| `is_active` | لا | boolean | الافتراضي `true` |
| `is_staff` | لا | boolean | الافتراضي `false`؛ لا يوجد عادة في Supabase |
| `is_superuser` | لا | boolean | الافتراضي `false`؛ لا يوجد عادة في Supabase |
| `raw_user_meta_data` | لا | object | يُحفظ في التصدير لكنه غير مستخدم حالياً في الاستيراد |

ملاحظات كلمات المرور:

- لا تُرسل كلمات المرور الأصلية؛ فقط `encrypted_password`.
- الصيغ المدعومة للتحقق: `$2a$`, `$2b$`, `$2y$`.
- لا تُعاد كلمات المرور ولا تُنشأ جديدة ولا تُغيَّر الـ hashes.
- التحقق الفعلي من كلمة مرور مستخدم يحتاج كلمة مرور اختبار معروفة؛ وجود hash لا يكفي لإثبات أن كلمة المرور معروفة.

## جدول `public.profiles` → المفتاح `profiles`

| الحقل | إلزامي | النوع | ملاحظات |
|---|---|---|---|
| `id` | نعم | UUID | يجب أن يساوي `users.id` |
| `full_name` | لا | string | الافتراضي `""` |
| `role` | لا | string | `admin` أو `employee`؛ الافتراضي `employee` |
| `created_at` | لا | ISO datetime | إن غاب يُستخدم `created_at` للمستخدم |
| `updated_at` | لا | ISO datetime | إن غاب يُستخدم `created_at` مع تحذير |

يُقبل `user_id` بدلاً من `id` إذا كانا متطابقين. يجب أن يكون لكل مستخدم Profile واحد فقط.

## جدول `public.companies` → المفتاح `companies`

| الحقل | إلزامي | النوع | ملاحظات |
|---|---|---|---|
| `id` | نعم | UUID | يُحفظ كما هو |
| `name` | نعم | string | لا يكون فارغاً بعد trim |
| `created_at` | لا | ISO datetime | إن غاب يُستخدم وقت الاستيراد |
| `updated_at` | لا | ISO datetime | إن غاب يُستخدم `created_at` |

اسم الشركة فريد بعد `lower(btrim(name))`.

## جدول `public.pallets` → المفتاح `pallets`

| الحقل | إلزامي | النوع | ملاحظات |
|---|---|---|---|
| `id` | نعم | UUID | يُحفظ كما هو |
| `row_code` | نعم | string | `A B C D E F G H J K` |
| `position_number` | نعم | integer | 1..54 |
| `level_number` | نعم | integer | 1..5؛ الصفان `A` و`H` حتى 4 فقط |
| `company_id` | لا | UUID | يجب أن توجد في `companies` |
| `item_name` | نعم | string | لا يكون فارغاً بعد trim |
| `batch_code` | لا | string | |
| `quantity` | لا | number | `numeric(14,2)` وغير سالب |
| `status` | لا | string | `normal` أو `hold` أو `ret`؛ الافتراضي `normal` |
| `expiry_date` | لا | date | `YYYY-MM-DD` |
| `legacy_key` | لا | string | فريد إن كان غير NULL |
| `metadata` | لا | object | الافتراضي `{}` |
| `created_at` | لا | ISO datetime | |
| `updated_at` | لا | ISO datetime | |
| `created_by` | لا | UUID | Profile UUID؛ يُقبل `created_by_id` |
| `updated_by` | لا | UUID | Profile UUID؛ يُقبل `updated_by_id` |
| `location_code` | لا | string | عمود مولّد؛ لا يُستورد ويُقارن فقط |
| `search_text` | لا | string | عمود مولّد؛ لا يُستورد ويُقارن فقط |

الموقع `(row_code, position_number, level_number)` فريد. لا يجوز تكرار الموقع.

## جدول `public.pieces` → المفتاح `pieces`

| الحقل | إلزامي | النوع | ملاحظات |
|---|---|---|---|
| `id` | نعم | UUID | يُحفظ كما هو |
| `company_id` | لا | UUID | يجب أن توجد في `companies` |
| `item_name` | نعم | string | لا يكون فارغاً بعد trim |
| `batch_code` | لا | string | |
| `quantity` | لا | number | `numeric(14,2)` وغير سالب |
| `storage_location` | لا | string | |
| `expiry_date` | لا | date | `YYYY-MM-DD` |
| `legacy_key` | لا | string | فريد إن كان غير NULL |
| `metadata` | لا | object | الافتراضي `{}` |
| `created_at` | لا | ISO datetime | |
| `updated_at` | لا | ISO datetime | |
| `created_by` | لا | UUID | Profile UUID |
| `updated_by` | لا | UUID | Profile UUID |
| `search_text` | لا | string | عمود مولّد؛ لا يُستورد ويُقارن فقط |

## جدول `public.activity_logs` → المفتاح `activity_logs`

| الحقل | إلزامي | النوع | ملاحظات |
|---|---|---|---|
| `id` | نعم | UUID | يُحفظ كما هو |
| `action_type` | نعم | string | لا يكون فارغاً |
| `item_name` | لا | string | |
| `company_id` | لا | UUID | يجب أن توجد في `companies` |
| `batch_code` | لا | string | |
| `quantity` | لا | number | `numeric(14,2)` |
| `remaining_quantity` | لا | number | `numeric(14,2)` |
| `source_location` | لا | string | |
| `destination_location` | لا | string | |
| `user_id` | لا | UUID | Profile UUID |
| `metadata` | لا | object | الافتراضي `{}` |
| `legacy_key` | لا | string | فريد إن كان غير NULL |
| `created_at` | لا | ISO datetime | |

كل سجلات سجل الحركة تُستورد؛ لا يوجد حذف أو تجاهل صامت.

## أنواع القيم

- UUID: string بصيغة UUID.
- التواريخ: ISO 8601 مع timezone، مثال `2026-01-15T10:30:00+00:00`.
- التواريخ فقط: `YYYY-MM-DD`.
- الأرقام: JSON number أو string عشري؛ يحوّلها المستورد إلى `Decimal`.
- JSONB: object أو array أو scalar صالح.
- لا تُستخدم `NaN` أو `Infinity`.

## المسار 2 — PostgreSQL Dump → Staging → JSON

### 1) إنشاء قاعدة staging محلية

لا تستخدم قاعدة الهدف `werhuose`. أنشئ قاعدة منفصلة داخل نفس PostgreSQL المحلي:

```bash
docker exec -it werhuose-postgres createdb -U werhuose werhuose_staging
```

### 2) استعادة الـ Dump إلى staging فقط

ملف custom format:

```bash
pg_restore \
  --no-owner \
  --no-privileges \
  --dbname="postgresql://werhuose:werhuose_dev_password@127.0.0.1:5434/werhuose_staging" \
  /path/to/supabase.dump
```

ملف SQL عادي:

```bash
psql \
  "postgresql://werhuose:werhuose_dev_password@127.0.0.1:5434/werhuose_staging" \
  -f /path/to/supabase.sql
```

ممنوع:

- `pg_restore --clean` على قاعدة الهدف.
- استعادة الـ dump إلى قاعدة `werhuose`.
- أي اتصال كتابة بـ Supabase.

يجب أن يحتوي الـ dump أو التصدير على schema `auth` وجدول `auth.users`. إذا لم يتضمنا `auth.users`، صدّر المستخدمين من Supabase بصلاحية قراءة فقط إلى ملف منفصل واستخدم `--users`.

### 3) تصدير staging إلى JSON

```bash
cd backend
STAGING_DATABASE_URL="postgresql://werhuose:werhuose_dev_password@127.0.0.1:5434/werhuose_staging" \
.venv/bin/python manage.py export_staging_json
```

أو:

```bash
.venv/bin/python manage.py export_staging_json \
  --dsn "postgresql://werhuose:werhuose_dev_password@127.0.0.1:5434/werhuose_staging" \
  --output /absolute/path/under/backups/phase3/export-20260115
```

الأداة:

- تقرأ فقط داخل معاملة `READ ONLY`.
- ترفض أي مضيف غير `localhost` أو `127.0.0.1` أو `::1`.
- ترفض أن يكون اسم قاعدة staging هو نفس اسم قاعدة الهدف.
- تكتب فقط داخل `backups/phase3/` غير المتتبع في Git.
- تنتج `export.json` و`manifest.json` مع الأعداد.

### 4) التحقق قبل الاستيراد

```bash
cd backend
.venv/bin/python manage.py import_legacy_data \
  --source /path/to/backups/phase3/export-.../export.json
```

هذا Dry run. لا كتابة. راجع:

- عدد كل جدول.
- التحذيرات.
- أي أخطاء UUID أو علاقات أو قيم إلزامية.

ثم فقط بعد المراجعة:

```bash
.venv/bin/python manage.py import_legacy_data \
  --source /path/to/backups/phase3/export-.../export.json \
  --commit
```

## التحقق من كلمات المرور

- Supabase يستخدم bcrypt raw (`$2a$`, `$2b$`, `$2y$`).
- المشروع يدعم التحقق من هذه الصيغ في `User.check_password`.
- التبعية `bcrypt` مضافة إلى `requirements.txt`.
- اختبارات المشروع تتحقق من صيغ bcrypt الثلاث دون تغيير أي hash.
- لا يمكن إثبات كلمة مرور مستخدم فعلي دون كلمة مرور اختبار معروفة؛ التقرير سيذكر حالة التنسيقات ولا يدّعي معرفة كلمات المرور.
