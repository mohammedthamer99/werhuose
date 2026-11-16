# Backend — Django + DRF

المرحلة الحالية: **Phase 1 — Scaffold** فقط. لا توجد Models أو Migrations أو بيانات بعد.

## المتطلبات

- Python 3.11 أو أحدث (تم استخدام 3.11.14).
- Docker (تم استخدام Colima لأن Docker Desktop غير مستقر على الجهاز).
- PostgreSQL 17 داخل Docker.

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

## ASGI

```bash
cd backend
.venv/bin/uvicorn config.asgi:application --host 127.0.0.1 --port 8000
```

## ملاحظات مهمة

- **لا تشغّل** `python manage.py migrate` على قاعدة التطوير قبل إنشاء `accounts.User` المخصص في Phase 2. عدد الـ migrations غير المطبقة حالياً 30 وهذا متوقع.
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

## المرحلة التالية

Phase 2 — Models + Migrations، وأولها `accounts.User` قبل أي `migrate`.
