"""Request-scoped directory permission, shared by nested room/chat serializers.

Fail closed outside a request. ContextVar tokens are reset even on errors, so
concurrent visitors cannot inherit a verified member's access.
"""
from contextvars import ContextVar
from accounts.university import can_view_directory

_directory_access = ContextVar("campus_directory_access", default=None)


def directory_allowed():
    permission = _directory_access.get()
    return bool(permission and permission())


class CampusAccessMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        # Evaluate after DRF authentication has resolved the request's user.
        token = _directory_access.set(lambda: can_view_directory(request.user))
        try:
            return self.get_response(request)
        finally:
            _directory_access.reset(token)
