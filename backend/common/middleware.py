from django.conf import settings
from django.http import JsonResponse

SAFE_METHODS = {"GET", "HEAD", "OPTIONS", "TRACE"}


class TrustedOriginMiddleware:
    """Reject unsafe browser requests that come from an untrusted Origin.

    Server-to-server calls from the Next.js BFF do not send an Origin header and
    are authenticated with a Bearer JWT, so they are not affected.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.method not in SAFE_METHODS:
            origin = request.META.get("HTTP_ORIGIN")
            if origin:
                trusted = set(getattr(settings, "CSRF_TRUSTED_ORIGINS", []))
                if origin not in trusted:
                    return JsonResponse(
                        {"detail": "طلب غير موثوق المصدر."},
                        status=403,
                    )
        return self.get_response(request)
