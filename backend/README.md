# Backend — Django + DRF

المرحلة الحالية: **Phase 2 مكتملة** (Models + Migrations)، و**Phase 3 مكتملة تجريبياً** باستخدام Legacy Sample Dataset، و**Phase 4 مكتملة** (Authentication + Permissions + Admin). لا توجد بيانات إنتاج أو تصدير Supabase حقيقي.

## المتطلبات

- Python 3.11 أو أحدث (تم استخدام 3.11.14).
- Docker (تم استخدام Colima لأن Docker Desktop غير مستقر على الجهاز).
- PostgreSQL 17 داخل Docker.
- Tesseract OCR 5+ مع حزمة اللغة العربية (`ara`) والإنجليزية (`eng`) لميزة مسح الدواء بالكاميرا.

على macOS:

```bash
brew install tesseract tesseract-lang
```

على Debian/Ubuntu:

```bash
sudo apt install tesseract-ocr tesseract-ocr-ara tesseract-ocr-eng
```

إذا كان Tesseract في مسار غير افتراضي، اضبط `TESSERACT_CMD` في `.env`. ويمكن تغيير لغات القراءة عبر `TESSERACT_LANGS` (الافتراضي `ara+eng`).

## المنافذ

| الخدمة | المنفذ |
|---|---|
| PostgreSQL (Docker) | `5434` |
| Django / ASGI | `8000` |
| Next.js | `3000` |

المنفذ `5432` مستخدم بواسطة PostgreSQL محلي وحاوية `pharma_wms_db`، والمنفذ `5433` محجوز على مستوى Docker؛ لذلك اختير `5434`.

## التشغيل

```bash
colima start
docker context use colima
docker compose up -d
docker compose ps
```

```bash
cd backend
python3.11 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements-dev.txt
cp .env.example .env
.venv/bin/python manage.py check
.venv/bin/python manage.py runserver 127.0.0.1:8000
```

فحص الصحة:

```bash
curl http://127.0.0.1:8000/api/health/
```

النتيجة المتوقعة:

```json
{"status":"ok","database":"ok","service":"mustawadi-backend","version":"1.0.0"}
```

## الاختبارات

```bash
cd backend
.venv/bin/pytest -q
```

النتيجة الحالية: `150 passed`.

## استيراد بيانات Supabase (Phase 3)

### Legacy Sample Dataset

لا توجد بيانات إنتاج حالياً. للتحقق من مسار الترحيل كاملاً يستخدم المشروع:

```text
fixtures/legacy_sample.json
```

يحتوي على `auth.users` وProfiles وشركات ومنصات وقطع وسجلات حركات عربية مترابطة، وجميع UUIDs ثابتة. نفّذ Dry run ثم الاستيراد الفعلي إلى قاعدة تطوير محلية فارغة:

```bash
cd backend
.venv/bin/python manage.py import_legacy_data \
  --source ../fixtures/legacy_sample.json
.venv/bin/python manage.py import_legacy_data \
  --source ../fixtures/legacy_sample.json --commit
```

النتيجة التجريبية محفوظة في [`../DATA_MIGRATION_REPORT.md`](../DATA_MIGRATION_REPORT.md)، وتوضح صراحة أن البيانات تجريبية وليست تصديراً حقيقياً من Supabase.

### تصدير Supabase الحقيقي

الأداة تقبل JSON Export فقط، وتعمل افتراضياً كـ Dry run. لا تُقرأ ملفات SQL/Dump مباشرة؛ استوردها إلى قاعدة staging ثم صدّر الجداول إلى JSON:

```bash
.venv/bin/python manage.py import_legacy_data \
  --source /path/to/export.json \
  --users /path/to/auth_users.json
```

بعد مراجعة الأعداد والتحذيرات:

```bash
.venv/bin/python manage.py import_legacy_data \
  --source /path/to/export.json \
  --users /path/to/auth_users.json \
  --commit
```

الشروط: PostgreSQL محلية فقط، قاعدة الهدف فارغة، حفظ UUIDs والعلاقات، نسخ `encrypted_password` كما هو، ورفض الاستبدال أو الحذف. يُنشأ `DATA_MIGRATION_REPORT.md` بعد استيراد ناجح؛ التقرير الحالي يخص Sample Dataset فقط.

راجع Schema الكامل في [`../PHASE3_EXPORT_SCHEMA.md`](../PHASE3_EXPORT_SCHEMA.md).

### Dump → Staging → JSON

لا تستورد الـ Dump مباشرة إلى قاعدة الهدف. أنشئ قاعدة staging محلية منفصلة، استعد الـ Dump إليها، ثم:

```bash
cd backend
STAGING_DATABASE_URL="postgresql://werhuose:werhuose_dev_password@127.0.0.1:5434/werhuose_staging" \
.venv/bin/python manage.py export_staging_json
```

الأداة تقرأ staging داخل معاملة `READ ONLY`، ترفض أي مضيف غير محلي، وترفض استخدام اسم قاعدة الهدف نفسه، وتكتب فقط داخل `backups/phase3/`.

حالة كلمات المرور: صيغ bcrypt `$2a$` و`$2b$` و`$2y$` مدعومة في `User.check_password` ومختبرة محلياً؛ لا تُغيَّر أي كلمة مرور.

## ASGI

```bash
cd backend
.venv/bin/uvicorn config.asgi:application --host 127.0.0.1 --port 8000
```

## ملاحظات مهمة

- تم إنشاء `accounts.User` و`accounts.Profile` وبقية نماذج المستودع، وتطبيق migrations المرحلة 2 على قاعدة التطوير المحلية.
- اختبارات pytest تنشئ قاعدة اختبار مؤقتة ثم تحذفها، ولا تمس قاعدة التطوير.
- `.env` و`.venv` و`backups/` غير متتبعة في Git.
- بيانات `.env` الحالية تطويرية فقط؛ الإنتاج يتطلب `DJANGO_SECRET_KEY` و`DJANGO_ALLOWED_HOSTS` حقيقيين.
- `config/settings/prod.py` يرفض العمل بدون هذين المتغيرين.

## بنية المشروع

```text
backend/
  manage.py
  requirements.txt
  requirements-dev.txt
  requirements.lock.txt
  pytest.ini
  config/
    asgi.py
    wsgi.py
    urls.py
    settings/
      base.py
      dev.py
      prod.py
  apps/
    accounts/
    warehouse/
  common/
    exceptions.py
    normalization.py
    pagination.py
    permissions.py
    views.py
```

## حالة Phase 3

اكتمل التحقق باستخدام `fixtures/legacy_sample.json` على قاعدة تطوير محلية فارغة: Dry run ثم استيراد فعلي، مع التحقق من الأعداد وUUIDs والعلاقات والأدوار والتواريخ والأعمدة المولّدة وعدم تكرار Profiles، واختبار التراجع الكامل عند الفشل ورفض إعادة الاستيراد إلى قاعدة غير فارغة.

لا توجد بيانات إنتاج. عند توفر تصدير Supabase حقيقي (JSON + `auth.users`) يُعاد المسار نفسه على قاعدة فارغة، ثم يُحدَّث `DATA_MIGRATION_REPORT.md`.
