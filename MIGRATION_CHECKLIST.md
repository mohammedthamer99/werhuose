# قائمة مهام الترحيل — Supabase → Django + PostgreSQL

> **الحالة العامة:** التحليل مكتمل — المرحلة 1 مكتملة، والمرحلة 2 مكتملة محلياً، والمرحلة 3 قيد التنفيذ ومحجوبة بانتظار تصدير Supabase حقيقي.
> **قاعدة:** لا تُعلَّم أي مهمة منجزة إلا بعد اختبارها فعلياً.
> **الرموز:** `[ ]` لم تبدأ · `[~]` قيد التنفيذ · `[x]` منجزة ومختبرة · `[!]` محجوبة/تحتاج قرار.

---

## المرحلة 0 — النسخ الاحتياطي وخط الأساس

- [x] إنشاء نسخة كاملة من مجلد المشروع (ZIP) قبل أي تعديل.
- [x] `git init` محلي (اختياري) لعمل نقطة رجوع.
- [ ] تصدير مخطط Supabase (`pg_dump --schema-only`).
- [ ] تصدير بيانات Supabase (`pg_dump --data-only` أو SQL).
- [ ] تصدير `auth.users` (id, email, encrypted_password, created_at, raw_user_meta_data) إن أمكن.
- [ ] تسجيل أعداد السجلات المرجعية: profiles, companies, pallets, pieces, activity_logs.
- [ ] التحقق من إمكانية استعادة النسخة في بيئة معزولة.
- [x] التوقيع على قرارات القسم 13 في `PROJECT_ANALYSIS.md`.

**معيار الإنجاز:** نسخة قابلة للاستعادة + أعداد مرجعية موثقة.

---

## المرحلة 1 — Scaffold الـ Backend

- [x] إنشاء `backend/` و`config/` و`apps/` و`common/`.
- [x] `requirements.txt` بإصدارات مثبتة (Django, DRF, SimpleJWT, Channels, channels-redis, psycopg, django-cors-headers, drf-spectacular, pytest-django). أُضيف `requirements.lock.txt`.
- [x] إعداد `config/settings/base.py`, `dev.py`, `prod.py`.
- [x] إعداد `config/urls.py`, `config/asgi.py`, `config/wsgi.py`.
- [x] إعداد `common/` (permissions, pagination, exception handler, normalization).
- [x] إعداد `.env.example` جديد (DB, Redis, JWT, CORS, secrets).
- [x] إضافة `GET /api/health/`.
- [x] التحقق: `manage.py check`, `manage.py runserver`, `/api/health/` = 200.

**معيار الإنجاز:** خادم يعمل محلياً وhealthcheck ناجح.

**ملاحظات التنفيذ:**
- Python 3.11.14 (النظام الافتراضي 3.9.6 لا يدعم Django 5.2).
- Docker Desktop كان غير مستقر؛ استُخدم Colima.
- PostgreSQL 17 على المنفذ `5434` لأن `5432` و`5433` محجوزان.
- `10` اختبارات ناجحة (health + normalization + permissions).
- نُفّذ `migrate` لاحقاً في المرحلة 2 بعد إنشاء النماذج.
- تم التحقق من `manage.py check` و`runserver` و`uvicorn` و`/api/health/`.

---

## المرحلة 2 — Models + Migrations

- [x] `accounts.User` (UUID PK, email unique, password, flags, timestamps) + `accounts.Profile` منفصل (full_name, role) بعلاقة OneToOne ونفس UUID.
- [x] `Company` (UUID, name, timestamps, unique lower(trim(name))).
- [x] `Pallet` (كل الحقول + القيود + الفهارس).
- [x] `Piece` (كل الحقول + القيود + الفهارس).
- [x] `ActivityLog` (كل الحقول + الفهارس).
- [x] enums (`user_role`, `pallet_status`) بشكل متوافق: `TextChoices` + CheckConstraints بدلاً من PostgreSQL enum.
- [x] `location_code` كـ GeneratedField.
- [x] `search_text` كـ GeneratedField + دالة `ar_normalize`.
- [x] تفعيل `pg_trgm` وفهارس GIN.
- [x] قيود `pallets_row_check`, `pallets_position_check`, `pallets_level_check`.
- [x] قيود `pallets_location_unique`, `pallets_location_code_unique`.
- [x] العلاقات: companies→pallets/pieces RESTRICT، activity SET NULL، created_by/updated_by SET NULL.
- [x] `legacy_key` unique where not null (UNIQUE يسمح بتكرار NULL).
- [x] إنشاء migrations وتشغيلها على قاعدة فارغة.
- [x] مقارنة المخطط الناتج مع `supabase/schema.sql` (أسماء/أنواع/قيود/فهارس).
- [x] اختبارات النماذج والقيود والأعمدة المولّدة والفهارس والعلاقات.

**معيار الإنجاز:** مخطط مطابق وظيفياً + migrations نظيفة.

**ملاحظات التنفيذ:**
- `apps/accounts/migrations/0001_initial.py` و`apps/warehouse/migrations/0001_initial.py` أُنشئتا وطُبقتا بنجاح.
- `makemigrations --check --dry-run` = `No changes detected`.
- `pytest` = `34 passed` (منها 24 اختباراً جديداً للنماذج).
- الفروق المقصودة عن Supabase: لا توجد PostgreSQL enums (استُخدم `varchar` + check)، لا توجد triggers لـ `updated_at` أو سجل الحركات، لا توجد RLS، ولا default `auth.uid()` لحقلي `created_by`/`updated_by`. هذه مسؤولية طبقة الخدمات/Middleware في المراحل التالية.
- `created_at`/`updated_at` يستخدمان `statement_timestamp()` في PostgreSQL بدلاً من `now()`؛ الفرق طفيف، و`updated_at` يُحدَّث حالياً عبر ORM (`auto_now`).
- دالة `ar_normalize` وفهارس `pg_trgm` موجودة ومختبرة. `pgcrypto` غير مطلوب على PostgreSQL 17 لأن `gen_random_uuid()` مدمجة.

---

## المرحلة 3 — استيراد البيانات

- [x] Management command لاستيراد النسخة القديمة (JSON) مع منطق `legacy.ts` — الأداة تدعم JSON v2 وتصدير الجداول، ولا تستورد `legacy.ts` مباشرة.
- [~] مسار Dump/CSV → staging → JSON — أُضيف `export_staging_json`، لكنه لم يُجرَّب على Dump حقيقي بعد.
- [x] استيراد المستخدمين مع الحفاظ على UUIDs والبريد — نُفّذ على `fixtures/legacy_sample.json`.
- [x] استيراد companies ثم pallets/pieces ثم activity_logs — نُفّذ على Sample Dataset بالترتيب الآمن.
- [x] الحفاظ على `created_at`, `updated_at`, `legacy_key`, `metadata` — متحقق على Sample Dataset.
- [x] تعطيل تسجيل الحركات أثناء الاستيراد — تم فصل إشارة إنشاء `Profile`؛ لا توجد triggers للحركات في القاعدة الجديدة.
- [x] التحقق من الأعداد قبل/بعد — الأعداد متطابقة على Sample Dataset.
- [x] التحقق من Foreign Keys اليتيمة (يجب صفر) — صفر على Sample Dataset.
- [x] مقارنة عينات عشوائية (10+ سجلات لكل جدول) — تمت مقارنة كل السجلات المستوردة، وليس عينات فقط.
- [x] اختبار تطبيع البحث العربي — يعمل على نصوص عربية تجريبية، والأعمدة المولّدة بلا اختلافات.
- [x] توثيق أي سجل لم يُستورد وسببه — `DATA_MIGRATION_REPORT.md` يوضح 0 مرفوض.
- [x] التحقق من توافق bcrypt — `$2a$`, `$2b$`, `$2y$` مدعومة ومختبرة محلياً دون تغيير أي hash.

**ملاحظات التنفيذ:**
- أُضيف `backend/apps/warehouse/importing.py` وأمر `import_legacy_data` مع `--source`, `--users`, `--commit`, `--report`؛ الوضع الافتراضي Dry run.
- الأداة ترفض التشغيل على قاعدة غير محلية، وترفض قاعدة هدف غير فارغة، وتستورد داخل transaction واحدة مع تراجع كامل عند فشل التحقق.
- نُفّذ Dry run ثم استيراد فعلي إلى قاعدة التطوير المحلية الفارغة باستخدام `fixtures/legacy_sample.json`: 3 users، 3 Profiles، 2 companies، 4 pallets، 4 pieces، 8 activity_logs.
- تم اختبار importer وstaging وbcrypt وrollback وإعادة الاستيراد؛ المجموع الكلي الآن `51 passed`.
- أُضيف `User.role` كخاصية قراءة فقط تعكس `profile.role`، وأُضيف دعم التحقق من bcrypt raw في `User.check_password`.
- أُضيف `PHASE3_EXPORT_SCHEMA.md` يحدد Schema التصدير والحقول الإلزامية والاختيارية ومسار Dump → Staging → JSON.
- أُضيف `export_staging_json` للقراءة فقط من staging محلي، مع رفض أي مضيف غير محلي ورفض قاعدة الهدف.
- `DATA_MIGRATION_REPORT.md` أُنشئ بنتيجة PASS، ويوضح أن البيانات تجريبية وليست تصديراً حقيقياً من Supabase.
- لم يُنفّذ استيراد إنتاجي حقيقي؛ لا توجد بيانات Supabase محلية صالحة.
- `bcrypt` أُضيف إلى المتطلبات؛ لا تُعدَّل كلمات المرور أو الـ hashes.

**معيار الإنجاز (Sample):** أعداد متطابقة + صفر FK يتيم + صفر اختلافات + تراجع كامل عند الفشل + رفض قاعدة غير فارغة. تحقق.

---

## المرحلة 4 — Authentication + Permissions + Admin

- [ ] SimpleJWT: access قصير، refresh مع rotation + blacklist.
- [ ] `POST /api/auth/login/` مع رسائل خطأ عربية.
- [ ] `POST /api/auth/refresh/`.
- [ ] `POST /api/auth/logout/` (blacklist).
- [ ] `GET /api/auth/me/`.
- [ ] `POST /api/auth/password/change/`.
- [ ] `POST /api/auth/password/reset/` + confirm (حسب الحاجة).
- [~] دعم bcrypt raw من Supabase مضاف في `User.check_password`؛ يلزم اختبار login endpoint في هذه المرحلة.
- [ ] Rate limiting على login/reset.
- [ ] Permissions: IsAuthenticated / IsAdmin.
- [ ] Django Admin: users, companies, pallets, pieces, logs + بحث/تصفية/علاقات.
- [ ] تقييد وصول Django Admin.
- [ ] سجل العمليات الإدارية (LogEntry) مفعّل.
- [ ] اختبارات: login/logout/refresh/permissions/self-protection.

**معيار الإنجاز:** كل سيناريوهات المصادقة والصلاحيات تعمل باختبارات.

---

## المرحلة 5 — API + Services (بدائل RPC)

- [ ] ViewSets + Serializers + Filters + Pagination للجداول.
- [ ] `GET /api/companies/` + `with-usage` + CRUD + منع حذف المرتبطة.
- [ ] `GET /api/pallets/` مع كل الفلاتر والترتيب.
- [ ] `GET /api/pallets/by-location/{code}/`.
- [ ] `GET /api/pallets/expiring/`.
- [ ] `GET /api/pallets/index/`.
- [ ] `POST /api/pallets/withdraw/` (ذرّي + رسائل مطابقة).
- [ ] `POST /api/pallets/{id}/move/` (ذرّي + تحقق المواقع).
- [ ] `DELETE /api/pallets/{id}/` (إخلاء).
- [ ] `GET/POST /api/pieces/` + `DELETE` admin + `expiring`.
- [ ] `GET /api/activity-logs/` + `recent` (admin).
- [ ] `GET /api/dashboard/stats/`.
- [ ] تسجيل الحركات في Service Layer بنفس `action_type` و`metadata`.
- [ ] تقارير CSV (`inventory`, `pieces`, `activity`, `companies`, `expiring`).
- [ ] Endpoints إدارية للترحيل/النسخ الاحتياطي.
- [ ] توثيق OpenAPI (drf-spectacular) اختياري.
- [ ] اختبارات CRUD/RPC/Filters/Reports.

**معيار الإنجاز:** كل عمليات الواجهة الحالية لها endpoint مكافئ ومختبر.

---

## المرحلة 6 — Realtime (Channels)

- [ ] إعداد `channels` + `channels_redis` في ASGI.
- [ ] `WarehouseConsumer` + Group `warehouse`.
- [ ] مصادقة WebSocket عبر ticket قصير العمر.
- [ ] رفض غير المصادق.
- [ ] بث الأحداث من Services بعد `transaction.on_commit`.
- [ ] أحداث `pallets`, `pieces`, `companies`.
- [ ] اختبارات `WebsocketCommunicator`: اتصال/رفض/استقبال/انقطاع.
- [ ] عدم استخدام `InMemoryChannelLayer` في الإنتاج.

**معيار الإنجاز:** حدث من عميل يصل لعميل آخر، ورفض غير المصادق.

---

## المرحلة 7 — استبدال Supabase في Next.js

- [ ] إنشاء `src/lib/api/server.ts` (fetch + JWT + refresh + error mapping).
- [ ] إنشاء `src/lib/api/auth.ts`.
- [ ] إنشاء `src/lib/api/companies.ts`.
- [ ] إنشاء `src/lib/api/pallets.ts`.
- [ ] إنشاء `src/lib/api/pieces.ts`.
- [ ] إنشاء `src/lib/api/activity.ts`.
- [ ] إنشاء `src/lib/api/users.ts`.
- [ ] إنشاء `src/lib/api/reports.ts`.
- [ ] إنشاء `src/lib/websocket/`.
- [ ] تحويل `src/services/*` لاستدعاء Django مع نفس التوقيعات.
- [ ] تحويل `src/app/actions/*` مع الحفاظ على `ActionResult`.
- [ ] تحويل `src/lib/auth.ts` إلى JWT/Cookies.
- [ ] تحويل `src/proxy.ts` لتجديد الجلسة وحماية المسارات.
- [ ] تحويل `loginAction`/`logoutAction` إلى Django + HttpOnly Cookies.
- [ ] تحويل `users.ts` إلى API الإداري.
- [ ] تحويل `migration.ts` إلى endpoints الإدارية.
- [ ] تحويل `RealtimeRefresh` إلى WebSocket مع reconnect + debounce 700ms.
- [ ] تحديث `login/page.tsx`, `settings/page.tsx`, `setup-notice.tsx`.
- [ ] استبدال `database.types.ts` بأنواع API.
- [ ] تحديث `package.json` (إزالة Supabase).
- [ ] تحديث `.env.example`.
- [ ] التحقق: لا يوجد `supabase` في `src/`.

**معيار الإنجاز:** كل الصفحات تعمل بنفس السلوك والتصميم.

---

## المرحلة 8 — إزالة Supabase نهائياً

- [ ] حذف `@supabase/*` من `package.json` و`package-lock.json`.
- [ ] حذف `src/lib/supabase/`.
- [ ] أرشفة `supabase/schema.sql` في الوثائق ثم حذف `supabase/`.
- [ ] التحقق: `rg -i "supabase" src package.json .env.example` = صفر (عدا الوثائق التاريخية).
- [ ] `npm install` نظيف.
- [ ] `npm run build` ناجح.
- [ ] `npm run lint` ناجح.
- [ ] `npx tsc --noEmit` ناجح.

**معيار الإنجاز:** بناء وlint وtypecheck ناجحة بدون Supabase.

---

## المرحلة 9 — الاختبارات

### Backend
- [ ] اختبارات Models والقيود.
- [ ] اختبارات Auth (login/logout/refresh/expiry).
- [ ] اختبارات Permissions (admin/employee/anon).
- [ ] اختبارات CRUD.
- [ ] اختبارات withdraw/move (نجاح/فشل/حدود).
- [ ] اختبارات dashboard stats.
- [ ] اختبارات التقارير CSV.
- [ ] اختبارات الترحيل (preview/import/idempotency).
- [ ] اختبارات WebSocket.
- [ ] اختبارات الأمان السلبية.

### Frontend
- [ ] تسجيل الدخول والخروج.
- [ ] جميع الصفحات والفلاتر والترقيم.
- [ ] النماذج والأخطاء.
- [ ] التحديث الفوري.
- [ ] إعادة الاتصال.
- [ ] RTL/الثيم/Loading/Error/Empty.
- [ ] `npm run build` + `npm run lint`.

**معيار الإنجاز:** كل الاختبارات خضراء + مقارنة سلوك مع النسخة الأصلية.

---

## المرحلة 10 — Docker + Deployment

- [ ] `backend/Dockerfile` (ASGI).
- [ ] `docker-compose.yml` (postgres, redis, backend, frontend اختياري).
- [ ] `docker/` (Caddy/Nginx + WebSocket + HTTPS).
- [ ] متغيرات بيئة الإنتاج.
- [ ] healthchecks وvolumes.
- [ ] تشغيل من الصفر: build → migrate → collectstatic → superuser → WS.
- [ ] توثيق قيود الخطة المجانية المختارة بصراحة.
- [ ] عدم تفعيل أي خدمة مدفوعة.

**معيار الإنجاز:** `docker compose up` يعمل من الصفر + WS.

---

## المرحلة 11 — التوثيق

- [ ] `README.md` (تشغيل، venv، DB، env، Django، Next، WS، Docker، migrations، superuser، tests، deploy).
- [ ] `API_DOCUMENTATION.md`.
- [ ] `DATABASE_SCHEMA.md`.
- [ ] `DEPLOYMENT.md` (بما فيه حدود الاستضافة المجانية).
- [ ] `MIGRATION_REPORT.md` (ما نُقل/ما لم يُنقل/السبب).
- [ ] `.env.example` محدّث.
- [ ] تحديث `PROJECT_ANALYSIS.md` بأي انحراف.

**معيار الإنجاز:** شخص جديد يستطيع التشغيل والنشر بالوثائق.

---

## المرحلة 12 — القبول النهائي

- [ ] جميع الوظائف الأصلية تعمل.
- [ ] لا اعتماد على Supabase.
- [ ] البيانات مطابقة ومكتملة.
- [ ] الصلاحيات مطبقة في الـ Backend.
- [ ] Realtime يعمل.
- [ ] الأمان مطبق (Cookies/CORS/CSRF/HTTPS/Rate limit/Admin).
- [ ] النسخ الاحتياطي والاستعادة موثقان ومختبران.
- [ ] لا أسرار في الكود أو المستودع.
- [ ] `PROJECT_ANALYSIS.md` و`MIGRATION_CHECKLIST.md` محدّثان.

**معيار الإنجاز:** توقيع القبول النهائي بعد مراجعة النتائج.

---

## المهام المحجوبة (تحتاج قرار/معلومة)

- [!] **كلمات المرور:** بحاجة إلى تأكيد توفر `auth.users.encrypted_password` أو اعتماد إعادة التعيين الإجبارية.
- [x] **بنية المجلدات:** تم اعتماد Next.js في الجذر + `backend/`.
- [x] **الاستضافة:** تم اعتماد Oracle Always Free أولاً مع نسخ احتياطي خارجي وتوثيق القيود.
- [!] **الترحيل الفعلي:** بحاجة إلى نسخة Supabase الاحتياطية قبل التنفيذ.
- [!] **نطاق البريد:** عنوان المرسل/SMTP لاستعادة كلمة المرور (إن أردنا تفعيلها فعلياً).

---

## سجل التقدم

| التاريخ | المرحلة | الحالة | ملاحظات |
|---|---|---|---|
| 2026-11-17 | التحليل | ✅ مكتمل | `PROJECT_ANALYSIS.md` |
| 2026-11-17 | Phase 0 | ✅ نسخة احتياطية + Git | `backups/werhuose-backup-20261117-012920.tar.gz` + commit `39215bb` |
| 2026-11-17 | Phase 1 | ✅ Scaffold + اختبارات | Django 5.2.19، DRF 3.16.1، PostgreSQL 17 على 5434، 10 اختبارات ناجحة |
| — | Phase 2 | ⏸️ بانتظار مراجعة | لن تبدأ قبل اعتماد نتائج Phase 1 |
